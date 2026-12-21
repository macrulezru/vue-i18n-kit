import { describe, it, expect } from 'vitest'
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import vueI18nKitNuxtModule from '../src/nuxt/module'
import { discoverNuxtLocales, nuxtLocalesPlugin } from '../src/nuxt/discover'
import { findProjectConfig, updateNuxtModule } from '../src/cli/commands/auto-config'

const TMP = join(import.meta.dirname, '__nuxt-module-tmp__')

function fakeNuxt(dev: boolean, rootDir = TMP) {
  const hooks: Array<(config: { plugins?: unknown[] }) => void> = []
  const nuxt = {
    options: {
      dev,
      rootDir,
      plugins: [] as Array<string | { src: string; mode?: 'all' | 'client' | 'server' }>,
      build: {} as { transpile?: string[] },
      runtimeConfig: { public: {} as Record<string, unknown> },
    },
    hook(_name: 'vite:extendConfig', fn: (config: { plugins?: unknown[] }) => void) {
      hooks.push(fn)
    },
  }
  return { nuxt, hooks }
}

function writeLocaleProject(): void {
  mkdirSync(join(TMP, 'locales'), { recursive: true })
  writeFileSync(join(TMP, 'locales', 'en.json'), '{"hello":"Hello"}\n')
  writeFileSync(join(TMP, 'locales', 'ru.json'), '{"hello":"Привет"}\n')
  writeFileSync(join(TMP, 'i18n-kit.config.json'), JSON.stringify({
    localesDir: 'locales',
    locales: [
      { code: 'en', path: 'locales/en.json', meta: { display: 'English' } },
      { code: 'ru', path: 'locales/ru.json', meta: { display: 'Русский' } },
    ],
  }))
}

describe('vue-i18n-kit/nuxt', () => {
  it('installs i18n, the check plugin, and the editor in development', async () => {
    writeLocaleProject()
    const { nuxt, hooks } = fakeNuxt(true)
    await vueI18nKitNuxtModule({}, nuxt)

    const sources = nuxt.options.plugins.map((plugin) => typeof plugin === 'string' ? plugin : plugin.src)
    expect(sources.some((src) => src.includes('i18n-plugin'))).toBe(true)
    expect(sources.some((src) => src.includes('inspect-plugin'))).toBe(true)
    expect(nuxt.options.runtimeConfig.public.i18nKit).toMatchObject({
      defaultLocale: 'en',
      persistLocale: true,
    })

    const config: { plugins?: unknown[] } = { plugins: [] }
    hooks[0](config)
    const names = (config.plugins ?? []).map((plugin) => (plugin as { name: string }).name)
    expect(names).toContain('vue-i18n-kit:nuxt-locales')
    expect(names).toContain('vue-i18n-kit:check')
    expect(names).toContain('vue-i18n-kit:dev')
    rmSync(TMP, { recursive: true, force: true })
  })

  it('keeps i18n and the check plugin in production, without the editor', async () => {
    writeLocaleProject()
    const { nuxt, hooks } = fakeNuxt(false)
    await vueI18nKitNuxtModule({}, nuxt)

    const sources = nuxt.options.plugins.map((plugin) => typeof plugin === 'string' ? plugin : plugin.src)
    expect(sources.some((src) => src.includes('i18n-plugin'))).toBe(true)
    expect(sources.some((src) => src.includes('inspect-plugin'))).toBe(false)

    const config: { plugins?: unknown[] } = { plugins: [] }
    hooks[0](config)
    const names = (config.plugins ?? []).map((plugin) => (plugin as { name: string }).name)
    expect(names).toContain('vue-i18n-kit:check')
    expect(names).not.toContain('vue-i18n-kit:dev')
    rmSync(TMP, { recursive: true, force: true })
  })

  it('respects autoInstall: false and devEditor: false', async () => {
    writeLocaleProject()
    const { nuxt, hooks } = fakeNuxt(true)
    await vueI18nKitNuxtModule({ autoInstall: false, devEditor: false }, nuxt)
    expect(nuxt.options.plugins).toHaveLength(0)
    const config: { plugins?: unknown[] } = { plugins: [] }
    hooks[0](config)
    const names = (config.plugins ?? []).map((plugin) => (plugin as { name: string }).name)
    expect(names).toEqual(['vue-i18n-kit:check'])
    rmSync(TMP, { recursive: true, force: true })
  })
})

describe('discoverNuxtLocales', () => {
  it('reads locale files from i18n-kit.config.json', () => {
    writeLocaleProject()
    const discovered = discoverNuxtLocales(TMP)
    expect(discovered.localesDir).toBe('locales')
    expect(discovered.defaultLocale).toBe('en')
    expect(discovered.locales.map((locale) => locale.code)).toEqual(['en', 'ru'])
    const code = nuxtLocalesPlugin(discovered.locales).load('\0virtual:vue-i18n-kit/locales')
    expect(code).toContain('locales/en.json')
    rmSync(TMP, { recursive: true, force: true })
  })
})

describe('findProjectConfig', () => {
  it('prefers nuxt.config when a vite config is also present', () => {
    mkdirSync(TMP, { recursive: true })
    writeFileSync(join(TMP, 'vite.config.ts'), 'export default {}\n')
    writeFileSync(join(TMP, 'nuxt.config.ts'), 'export default {}\n')
    expect(findProjectConfig(TMP)?.kind).toBe('nuxt')
    rmSync(TMP, { recursive: true, force: true })
  })
})

describe('updateNuxtModule', () => {
  it('inserts the module into an existing modules array', () => {
    mkdirSync(TMP, { recursive: true })
    const configPath = join(TMP, 'nuxt.config.ts')
    writeFileSync(configPath, `export default defineNuxtConfig({\n  modules: [\n    '@pinia/nuxt',\n  ],\n})\n`)
    updateNuxtModule(configPath)
    const updated = readFileSync(configPath, 'utf-8')
    expect(updated).toContain(`'vue-i18n-kit/nuxt'`)
    expect(updated).toContain(`'@pinia/nuxt'`)
    if (existsSync(TMP)) rmSync(TMP, { recursive: true })
  })

  it('creates a modules array when nuxt.config has none', () => {
    mkdirSync(TMP, { recursive: true })
    const configPath = join(TMP, 'nuxt.config.ts')
    writeFileSync(configPath, `export default defineNuxtConfig({\n  ssr: true,\n})\n`)
    updateNuxtModule(configPath)
    const updated = readFileSync(configPath, 'utf-8')
    expect(updated).toContain(`modules: ['vue-i18n-kit/nuxt']`)
    if (existsSync(TMP)) rmSync(TMP, { recursive: true })
  })
})
