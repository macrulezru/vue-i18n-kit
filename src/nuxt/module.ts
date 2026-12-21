import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { I18nDevPluginOptions, VitePlugin } from '../vite-plugin/index'

export interface VueI18nKitNuxtOptions extends I18nDevPluginOptions {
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
    plugins: Array<string | { src: string; mode?: 'all' | 'client' | 'server' }>
    build: { transpile?: string[] }
    i18nKit?: VueI18nKitNuxtOptions
  }
  hook: (name: 'vite:extendConfig', fn: (config: { plugins?: unknown[] }) => void) => void
}

const moduleDir = dirname(fileURLToPath(import.meta.url))

function resolveInspectPlugin(): string {
  const candidates = [
    join(moduleDir, 'runtime', 'inspect-plugin.mjs'),
    join(moduleDir, 'runtime', 'inspect-plugin.js'),
    join(moduleDir, 'runtime', 'inspect-plugin.ts'),
  ]
  return candidates.find((path) => existsSync(path)) ?? candidates[0]
}

async function loadDevPlugin(): Promise<(options?: I18nDevPluginOptions) => VitePlugin> {
  const candidates = [
    join(moduleDir, '..', 'vite-plugin', 'index.mjs'),
    join(moduleDir, '..', 'vite-plugin', 'index.js'),
    join(moduleDir, '..', 'vite-plugin', 'index.ts'),
  ]
  const pluginPath = candidates.find((path) => existsSync(path))
  if (!pluginPath) {
    throw new Error('[vue-i18n-kit] Could not find vueI18nDevPlugin next to the Nuxt module')
  }
  const mod = await import(pathToFileURL(pluginPath).href)
  return mod.vueI18nDevPlugin as (options?: I18nDevPluginOptions) => VitePlugin
}

/**
 * Nuxt module that enables vue-i18n-kit's in-context translation editor.
 *
 * Nuxt renders HTML itself, so the Vite plugin's `transformIndexHtml` hook
 * never runs and user code never calls `createApp`. This module:
 * 1. Adds `vueI18nDevPlugin` to both the client and server Vite configs
 *    (template auto-wrap + the overlay virtual module).
 * 2. Registers a Nuxt plugin that installs `I18nInspect` and `v-i18n-inspect`
 *    on `nuxtApp.vueApp` during SSR and on the client.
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
    devEditor: true,
    ...nuxt.options.i18nKit,
    ...inlineOptions,
  }

  if (!nuxt.options.dev || options.devEditor === false) return

  const pluginSrc = resolveInspectPlugin()
  const alreadyRegistered = nuxt.options.plugins.some((plugin) => {
    const src = typeof plugin === 'string' ? plugin : plugin.src
    return src === pluginSrc
  })
  if (!alreadyRegistered) {
    nuxt.options.plugins.push({ src: pluginSrc, mode: 'all' })
  }

  const transpile = nuxt.options.build.transpile ?? []
  if (!transpile.includes('vue-i18n-kit')) transpile.push('vue-i18n-kit')
  nuxt.options.build.transpile = transpile

  const vueI18nDevPlugin = await loadDevPlugin()
  const devPlugin = vueI18nDevPlugin({
    uiUrl: options.uiUrl,
    autoWrap: options.autoWrap,
    wrapFunctions: options.wrapFunctions,
    iframeWidth: options.iframeWidth,
  })

  nuxt.hook('vite:extendConfig', (config) => {
    config.plugins = config.plugins ?? []
    const alreadyAdded = config.plugins.some(
      (plugin) =>
        typeof plugin === 'object' &&
        plugin !== null &&
        'name' in plugin &&
        (plugin as { name?: string }).name === 'vue-i18n-kit:dev',
    )
    if (!alreadyAdded) config.plugins.push(devPlugin)
  })
}

vueI18nKitNuxtModule.meta = {
  name: 'vue-i18n-kit',
  configKey: 'i18nKit',
  compatibility: { nuxt: '>=3.0.0' },
}
