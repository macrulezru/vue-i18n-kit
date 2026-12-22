# Split dictionaries

`vue-i18n-kit` 0.5.1 can treat either a flat `locales/<code>.json` file or a folder of packages `locales/split/<code>/*.json` as the source of truth.

Application-specific route maps, slim chrome packages, and overlays stay in the app. The kit owns the file format, loading, merge, check, editor, and Nuxt/Vite hooks.

## Config

```json
{
  "localesDir": "locales",
  "dictionary": "split",
  "namespaces": true,
  "splitDir": "locales/split",
  "eagerNamespaces": ["chrome"],
  "locales": [
    { "code": "ru", "meta": { "display": "Русский" } }
  ]
}
```

| Field | Meaning |
|---|---|
| `dictionary` | `"flat"` (default, 0.5.0 compatible) or `"split"` |
| `namespaces` | Legacy flag. `true` without `dictionary` means `"split"` |
| `splitDir` | Package root. Default: `<localesDir>/split` |
| `eagerNamespaces` | Packages loaded on `setLocale`. Omitted in split mode: load every package |
| `locales[].path` | Flat mode: locale file. Split mode: optional flat export path |

If `dictionary` is omitted:

1. Flat files exist and `splitDir` does not → `flat`
2. Only `splitDir/<code>/*.json` exists → `split`
3. Both exist → `flat`, plus a warning that split stays derived until `"dictionary": "split"` is set

## Package format

The file name without `.json` is the package id for `loadNamespace('nav')`.

**Regular package** — one top-level key matching the file name:

```json
{
  "nav": {
    "constructor": "Конструктор"
  }
}
```

After load the key stays `nav.constructor`.

**Composite package** — several top-level keys, merged into the locale root as-is:

```json
{
  "app": { "name": "SmartPic" },
  "nav": { "constructor": "Конструктор" },
  "legal": { "privacy": "Конфиденциальность" }
}
```

**`_root.json`** stores scalar keys that lived at the root of a flat dictionary.

`split` writes the wrapper. `merge-ns` and the runtime still read the 0.5.0 inner format for this release, then wrap it. `check` reports that inner format as a package error so the project can re-run `split`.

Deep merge is unchanged: a slim `chrome` package and a full `legal.json` fill each other in. A later scalar on the same path replaces the earlier one. Development builds warn with the key path and both package names.

## Runtime

- `setLocale` loads `eagerNamespaces`. Other packages wait for `loadNamespace` / `useNamespace`.
- Reloading the same `(locale, ns)` is a no-op.
- A missing package is a no-op in production and a `console.warn` in development.
- Loader errors reject `setLocale`, `loadNamespace`, and `plugin.ready`.
- `loadNamespace('canvas', 'en')` also loads `canvas` from `fallbackLocale` when that package exists.
- `plugin.service.t` / `plugin.service.tm` work after `app.use(plugin)` without a component.
- `plugin.service.locale` is always `Ref<string>`. `plugin.service.getLocale()` returns the code.
- `useNamespace()` still resets `isLoaded` on locale change and also exposes `isReady` for the current locale.

Development warnings:

- missing key after the package is loaded → `Missing key "nav.foo" in locale "ru"`
- `t('canvas.save')` before `canvas` is loaded → `Namespace "canvas" is not loaded`

## Vue plugin persistence vs Nuxt

The Vue plugin keeps the locale in `localStorage` when `persistLocale` is true.

The Nuxt module stores the locale in a cookie (`storageKey`) and awaits `plugin.ready` before SSR continues. Do not mix the two stores in one app.

## Nuxt

In split mode the module:

1. Does not load the whole `locales/ru.json`
2. Imports `virtual:vue-i18n-namespaces`
3. Applies `eagerNamespaces` from config
4. Waits for `plugin.ready` before SSR
5. Writes the locale cookie named by `storageKey`

```ts
i18nKit: {
  autoInstall: true,
  defaultLocale: 'ru',
  fallbackLocale: 'ru',
  persistLocale: true,
  storageKey: 'pw-locale',
  eagerNamespaces: ['chrome'],
  routeNamespaces: false,
}
```

`defaultLocale` comes from the module option, otherwise the first locale in the kit config, otherwise the first discovered locale.

Optional route map:

```json
{
  "routeNamespaces": {
    "/": ["home", "nav"],
    "/constructor": ["canvas", "scene", "prompt"]
  }
}
```

The module loads those packages before the route renders. Exact paths and prefixes (`/constructor/...`) both match. Without a map the app loads packages itself.

`autoInstall: false` still lets the module provide check, editor, and the namespace plugin.

`i18nKit.autoImports: true` registers `useT` and `useLocale`.

Type the virtual module with:

```ts
import 'vue-i18n-kit/client'
```

## Migration from 0.5.0

Flat projects without `dictionary` keep the 0.5.0 behaviour.

To move a flat project to split:

```bash
vue-i18n-kit split
# set "dictionary": "split" in i18n-kit.config.json
vue-i18n-kit check
```

To write flat files again:

```bash
vue-i18n-kit merge-ns
# or
vue-i18n-kit export-flat
```

`split --keep-extra` leaves composite packages that are not top-level keys of the flat file.
