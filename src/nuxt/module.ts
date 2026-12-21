import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readConfig, resolveExtendsDir } from '../config/index'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { discoverNuxtLocales, nuxtLocalesPlugin } from './discover'
import type { I18nDevPluginOptions, VitePlugin } from '../vite-plugin/index'

export interface VueI18nKitNuxtOptions extends I18nDevPluginOptions {
  /**
   * Install vue-i18n-kit from `i18n-kit.config.json` (or `locales/`).
   * Set to `false` when the app already registers `createVueI18nPlugin` itself.
   * @default true
   */
  autoInstall?: boolean
  /** Startup locale. Defaults to `en` when that locale exists, otherwise the first locale. */
  defaultLocale?: string
  /** Locale used when a key is missing. Defaults to `defaultLocale`. */
  fallbackLocale?: string
  /**
   * Remember the selected locale in a cookie so SSR and the client match.
   * @default true
   */
  persistLocale?: boolean
  /** Cookie name. @default 'vue3-i18n-locale' */
  storageKey?: string
  /** Directory of locale JSON files, relative to the project root. */
  localesDir?: string
  /**
   * Run the locale completeness check during `nuxt dev` and `nuxt build`.
   * @default true
   */
  check?: boolean
  /** Fail `nuxt build` when a locale is missing keys. @default false */
  failOnMissing?: boolean
  /**
   * Enable the in-context translation editor during `nuxt dev`.
   * The editor is never registered in production builds.
   * @default true
   */
  devEditor?: boolean
}

interface NuxtModuleContext {
  options: {
    dev: boolean
    rootDir: string
    plugins: Array<string | { src: string; mode?: 'all' | 'client' | 'server' }>
    build: { transpile?: string[] }
    runtimeConfig: { public: Record<string, unknown> }
    i18nKit?: VueI18nKitNuxtOptions
  }
  hook: (name: 'vite:extendConfig', fn: (config: { plugins?: unknown[] }) => void) => void
}

const moduleDir = dirname(fileURLToPath(import.meta.url))

function resolveRuntime(file: string): string {
  const candidates = [
    join(moduleDir, 'runtime', `${file}.mjs`),
    join(moduleDir, 'runtime', `${file}.js`),
    join(moduleDir, 'runtime', `${file}.ts`),
  ]
  return candidates.find((path) => existsSync(path)) ?? candidates[0]
}

function registerPlugin(
  nuxt: NuxtModuleContext,
  src: string,
  mode: 'all' | 'client' | 'server' = 'all',
): void {
  const alreadyRegistered = nuxt.options.plugins.some((plugin) => {
    const current = typeof plugin === 'string' ? plugin : plugin.src
    return current === src
  })
  if (!alreadyRegistered) nuxt.options.plugins.push({ src, mode })
}

async function loadVitePlugins(): Promise<{
  vueI18nDevPlugin: (options?: I18nDevPluginOptions) => VitePlugin
  vueI18nCheckPlugin: (options?: { localesDir?: string; defaultLocale?: string; failOnMissing?: boolean; rules?: Record<string, unknown> }) => VitePlugin
  vueI18nNamespacePlugin: (options?: { dir?: string }) => VitePlugin
}> {
  const candidates = [
    join(moduleDir, '..', 'vite-plugin', 'index.mjs'),
    join(moduleDir, '..', 'vite-plugin', 'index.js'),
    join(moduleDir, '..', 'vite-plugin', 'index.ts'),
  ]
  const pluginPath = candidates.find((path) => existsSync(path))
  if (!pluginPath) {
    throw new Error('[vue-i18n-kit] Could not find the Vite plugin next to the Nuxt module')
  }
  const mod = await import(pathToFileURL(pluginPath).href)
  return {
    vueI18nDevPlugin: mod.vueI18nDevPlugin,
    vueI18nCheckPlugin: mod.vueI18nCheckPlugin,
    vueI18nNamespacePlugin: mod.vueI18nNamespacePlugin,
  }
}

function addVitePlugin(config: { plugins?: unknown[] }, plugin: { name: string }): void {
  config.plugins = config.plugins ?? []
  const alreadyAdded = config.plugins.some(
    (entry) =>
      typeof entry === 'object' &&
      entry !== null &&
      'name' in entry &&
      (entry as { name?: string }).name === plugin.name,
  )
  if (!alreadyAdded) config.plugins.push(plugin)
}

/**
 * Nuxt module for vue-i18n-kit.
 *
 * Installs the i18n plugin, waits for lazy locale files during SSR, persists
 * the locale in a cookie, checks locale files, and enables the in-context
 * editor during `nuxt dev`. Start the fullscreen editor together with the app
 * via `vue-i18n-kit dev`.
 *
 * @example
 * // nuxt.config.ts
 * export default defineNuxtConfig({
 *   modules: ['vue-i18n-kit/nuxt'],
 * })
 */
export default async function vueI18nKitNuxtModule(
  inlineOptions: VueI18nKitNuxtOptions = {},
  nuxt: NuxtModuleContext,
): Promise<void> {
  const options: VueI18nKitNuxtOptions = {
    autoInstall: true,
    persistLocale: true,
    check: true,
    devEditor: true,
    ...nuxt.options.i18nKit,
    ...inlineOptions,
  }

  const transpile = nuxt.options.build.transpile ?? []
  if (!transpile.includes('vue-i18n-kit')) transpile.push('vue-i18n-kit')
  nuxt.options.build.transpile = transpile

  const discovered = discoverNuxtLocales(nuxt.options.rootDir, options.localesDir)
  const defaultLocale = options.defaultLocale ?? discovered.defaultLocale
  const fallbackLocale = options.fallbackLocale ?? defaultLocale

  const vitePlugins: Array<{ name: string }> = []

  if (options.autoInstall !== false) {
    if (discovered.locales.length === 0) {
      console.warn('[vue-i18n-kit] No locale files found. Add JSON files or set i18nKit.localesDir.')
    } else {
      const localeMeta = Object.fromEntries(
        discovered.locales.map((locale) => [locale.code, locale.meta ?? { display: locale.code }]),
      )
      nuxt.options.runtimeConfig.public.i18nKit = {
        defaultLocale,
        fallbackLocale,
        persistLocale: options.persistLocale !== false,
        storageKey: options.storageKey ?? 'vue3-i18n-locale',
        locales: localeMeta,
      }
      registerPlugin(nuxt, resolveRuntime('i18n-plugin'))
      const kit = readConfig(nuxt.options.rootDir)
      const extendsDir = kit ? resolveExtendsDir(nuxt.options.rootDir, kit) : null
      const baseFiles: Record<string, string> = {}
      if (extendsDir) {
        for (const locale of discovered.locales) {
          const baseFile = join(extendsDir, `${locale.code}.json`)
          if (existsSync(baseFile)) baseFiles[locale.code] = baseFile
        }
      }
      vitePlugins.push(nuxtLocalesPlugin(discovered.locales, baseFiles))
    }
  }

  const vite = await loadVitePlugins()

  const kitConfig = readConfig(nuxt.options.rootDir)
  if (options.check !== false) {
    vitePlugins.push(vite.vueI18nCheckPlugin({
      localesDir: discovered.localesDir,
      defaultLocale,
      failOnMissing: options.failOnMissing === true,
      rules: kitConfig?.rules as Record<string, unknown> | undefined,
    }))
  }

  const splitDir = ['locales/split', 'src/locales/split'].find((dir) => existsSync(join(nuxt.options.rootDir, dir)))
  if (splitDir) vitePlugins.push(vite.vueI18nNamespacePlugin({ dir: splitDir }))

  if (nuxt.options.dev && options.devEditor !== false) {
    registerPlugin(nuxt, resolveRuntime('inspect-plugin'))
    vitePlugins.push(vite.vueI18nDevPlugin({
      uiUrl: options.uiUrl,
      autoWrap: options.autoWrap,
      wrapFunctions: options.wrapFunctions,
      iframeWidth: options.iframeWidth,
    }))
  }

  if (vitePlugins.length === 0) return

  nuxt.hook('vite:extendConfig', (config) => {
    for (const plugin of vitePlugins) addVitePlugin(config, plugin)
  })
}

vueI18nKitNuxtModule.meta = {
  name: 'vue-i18n-kit',
  configKey: 'i18nKit',
  compatibility: { nuxt: '>=3.0.0' },
}
