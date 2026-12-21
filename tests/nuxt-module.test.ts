import { describe, it, expect } from 'vitest'
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import vueI18nKitNuxtModule from '../src/nuxt/module'
import { updateNuxtModule } from '../src/cli/commands/auto-config'

const TMP = join(import.meta.dirname, '__nuxt-module-tmp__')

function fakeNuxt(dev: boolean) {
  const hooks: Array<(config: { plugins?: unknown[] }) => void> = []
  const nuxt = {
    options: {
      dev,
      plugins: [] as Array<string | { src: string; mode?: 'all' | 'client' | 'server' }>,
      build: {} as { transpile?: string[] },
    },
    hook(_name: 'vite:extendConfig', fn: (config: { plugins?: unknown[] }) => void) {
      hooks.push(fn)
    },
  }
  return { nuxt, hooks }
}

describe('vue-i18n-kit/nuxt', () => {
  it('registers the inspect plugin and dev Vite plugin in development', async () => {
    const { nuxt, hooks } = fakeNuxt(true)
    await vueI18nKitNuxtModule({}, nuxt)

    expect(nuxt.options.plugins).toHaveLength(1)
    const plugin = nuxt.options.plugins[0]
    expect(typeof plugin === 'object' && plugin.mode).toBe('all')
    expect(typeof plugin === 'object' && plugin.src).toMatch(/inspect-plugin\.(ts|mjs|js)$/)
    expect(nuxt.options.build.transpile).toContain('vue-i18n-kit')

    const config: { plugins?: unknown[] } = { plugins: [] }
    hooks[0](config)
    expect(config.plugins).toHaveLength(1)
    expect((config.plugins?.[0] as { name: string }).name).toBe('vue-i18n-kit:dev')
  })

  it('does nothing in production', async () => {
    const { nuxt, hooks } = fakeNuxt(false)
    await vueI18nKitNuxtModule({}, nuxt)
    expect(nuxt.options.plugins).toHaveLength(0)
    expect(hooks).toHaveLength(0)
  })

  it('respects devEditor: false', async () => {
    const { nuxt, hooks } = fakeNuxt(true)
    await vueI18nKitNuxtModule({ devEditor: false }, nuxt)
    expect(nuxt.options.plugins).toHaveLength(0)
    expect(hooks).toHaveLength(0)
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
