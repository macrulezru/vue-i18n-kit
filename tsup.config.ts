import { defineConfig } from 'tsup'

export default defineConfig([
  // ── Main library (browser/universal) ───────────────────────────────────────
  {
    entry: { index: 'src/index.ts', client: 'src/client.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    external: ['vue', 'vue-i18n'],
    treeshake: true,
  },

  // ── Vite plugin (Node.js, optional peer dep) ────────────────────────────────
  {
    entry: { 'vite-plugin/index': 'src/vite-plugin/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: false,
    platform: 'node',
    external: ['vite'],
    // shims: true provides __dirname / __filename / import.meta.url in both
    // ESM and CJS outputs — needed so vueI18nDevPlugin can locate the
    // pre-compiled dev-overlay bundle at dist/vite-plugin/dev-overlay/index.js
    shims: true,
  },

  // ── Config schema types (public, types-only — no runtime exports) ──────────
  {
    entry: { 'config/index': 'src/config/public.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: false,
    platform: 'node',
  },

  // ── Nuxt module (Node.js). Loads the built Vite plugin at runtime so
  // vueI18nDevPlugin keeps resolving the overlay bundle from dist/vite-plugin/.
  {
    entry: { 'nuxt/module': 'src/nuxt/module.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: false,
    platform: 'node',
    shims: true,
  },

  // ── Nuxt runtime plugin. `#app` and the overlay virtual module exist only
  // inside a Nuxt build, so they stay external and this entry emits no d.ts.
  {
    entry: {
      'nuxt/runtime/inspect-plugin': 'src/nuxt/runtime/inspect-plugin.ts',
      'nuxt/runtime/i18n-plugin': 'src/nuxt/runtime/i18n-plugin.ts',
    },
    format: ['esm'],
    dts: false,
    sourcemap: false,
    platform: 'neutral',
    external: ['#app', 'vue-i18n-kit', 'virtual:vue-i18n-kit/dev-overlay', 'virtual:vue-i18n-kit/locales', 'virtual:vue-i18n-namespaces'],
  },

  // ── CLI (Node.js executable, CJS only) ─────────────────────────────────────
  {
    entry: { 'cli/index': 'src/cli/index.ts' },
    format: ['cjs'],
    sourcemap: false,
    platform: 'node',
    banner: { js: '#!/usr/bin/env node' },
  },
])
