import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createApp, h } from 'vue'
import { createVueI18nPlugin } from '../src/plugin'
import { getState } from '../src/state'
import { runSplit } from '../src/cli/commands/split'
import { runMergeNs } from '../src/cli/commands/merge-ns'
import { runCheck } from '../src/cli/commands/check'
import { readDictionary, writeSplitKey, deleteSplitKey } from '../src/utils/dictionary'
import { classifyNamespaceFile, normalizeNamespaceMessages } from '../src/utils/namespaceFormat'
import { discoverNuxtLocales } from '../src/nuxt/discover'
import vueI18nKitNuxtModule from '../src/nuxt/module'

const TMP = join(import.meta.dirname, '__split-tmp__')

function write(path: string, data: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}

function writeSplitProject(): void {
  mkdirSync(TMP, { recursive: true })
  write(join(TMP, 'i18n-kit.config.json'), {
    version: 1,
    localesDir: 'locales',
    toolkitDir: '.i18n-kit',
    dictionary: 'split',
    namespaces: true,
    splitDir: 'locales/split',
    eagerNamespaces: ['chrome'],
    locales: [
      { code: 'ru', meta: { display: 'Русский' }, createdAt: '', updatedAt: '' },
      { code: 'en', meta: { display: 'English' }, createdAt: '', updatedAt: '' },
    ],
    integrations: { pluginAdded: false, lastUpdated: '' },
  })
  write(join(TMP, 'locales/split/ru/nav.json'), { nav: { constructor: 'Конструктор', library: 'Библиотека' } })
  write(join(TMP, 'locales/split/en/nav.json'), { nav: { constructor: 'Constructor', library: 'Library' } })
  write(join(TMP, 'locales/split/ru/chrome.json'), {
    app: { name: 'SmartPic' },
    nav: { constructor: 'Конструктор' },
    legal: { privacy: 'Конфиденциальность' },
  })
  write(join(TMP, 'locales/split/en/chrome.json'), {
    app: { name: 'SmartPic' },
    nav: { constructor: 'Constructor' },
    legal: { privacy: 'Privacy' },
  })
  write(join(TMP, 'locales/split/ru/legal.json'), { legal: { privacy: 'Политика', terms: 'Условия' } })
  write(join(TMP, 'locales/split/en/legal.json'), { legal: { privacy: 'Privacy policy', terms: 'Terms' } })
}

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true })
  mkdirSync(TMP, { recursive: true })
})

afterEach(() => {
  rmSync(TMP, { recursive: true, force: true })
})

describe('namespace format', () => {
  it('classifies wrapped, composite, and legacy files', () => {
    expect(classifyNamespaceFile('nav', { nav: { constructor: 'A' } })).toBe('wrapped')
    expect(classifyNamespaceFile('chrome', { app: { name: 'X' }, nav: { a: 'b' } }, ['nav', 'legal'])).toBe('composite')
    expect(classifyNamespaceFile('nav', { constructor: 'A', library: 'B' })).toBe('legacy')
  })

  it('legacy files still resolve to nav.constructor', () => {
    expect(normalizeNamespaceMessages('nav', { constructor: 'Конструктор' })).toEqual({
      nav: { constructor: 'Конструктор' },
    })
  })
})

describe('split CLI and reader', () => {
  it('split writes a wrapper and merge-ns restores the key', () => {
    mkdirSync(join(TMP, 'locales'), { recursive: true })
    write(join(TMP, 'locales/ru.json'), { nav: { constructor: 'Конструктор' }, greeting: 'Привет' })
    runSplit({ dir: 'locales', out: 'locales/split', cwd: TMP })
    const nav = JSON.parse(readFileSync(join(TMP, 'locales/split/ru/nav.json'), 'utf-8'))
    expect(nav).toEqual({ nav: { constructor: 'Конструктор' } })
    runMergeNs({ dir: 'locales/split', out: 'locales', cwd: TMP })
    const flat = JSON.parse(readFileSync(join(TMP, 'locales/ru.json'), 'utf-8'))
    expect(flat.nav.constructor).toBe('Конструктор')
    expect(flat.greeting).toBe('Привет')
  })

  it('reads split packages and finds a missing key between locales', () => {
    writeSplitProject()
    write(join(TMP, 'locales/split/en/nav.json'), { nav: { constructor: 'Constructor' } })
    const dictionary = readDictionary(TMP, JSON.parse(readFileSync(join(TMP, 'i18n-kit.config.json'), 'utf-8')))
    expect(dictionary.mode).toBe('split')
    expect(dictionary.locales.ru.nav).toMatchObject({ constructor: 'Конструктор' })
    const cwd = process.cwd()
    process.chdir(TMP)
    const errors: string[] = []
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errors.push(String(chunk))
      return true
    })
    runCheck({ dir: 'locales', fail: false })
    spy.mockRestore()
    process.chdir(cwd)
    expect(errors.join('')).toContain('nav.library')
  })

  it('check on a single locale reports a broken package format', () => {
    mkdirSync(TMP, { recursive: true })
    write(join(TMP, 'i18n-kit.config.json'), {
      localesDir: 'locales',
      dictionary: 'split',
      locales: [{ code: 'ru', meta: { display: 'Русский' }, createdAt: '', updatedAt: '' }],
    })
    write(join(TMP, 'locales/split/ru/nav.json'), { constructor: 'Конструктор' })
    const cwd = process.cwd()
    process.chdir(TMP)
    const errors: string[] = []
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errors.push(String(chunk))
      return true
    })
    runCheck({ dir: 'locales', fail: false })
    spy.mockRestore()
    process.chdir(cwd)
    expect(errors.join('')).toMatch(/format|0\.5\.0|wrapper/i)
  })

  it('saving or pruning a key rewrites only the owning package', () => {
    writeSplitProject()
    const config = JSON.parse(readFileSync(join(TMP, 'i18n-kit.config.json'), 'utf-8'))
    const chromeBefore = readFileSync(join(TMP, 'locales/split/ru/chrome.json'), 'utf-8')
    writeSplitKey(TMP, config, 'ru', 'nav.constructor', 'Студия')
    expect(JSON.parse(readFileSync(join(TMP, 'locales/split/ru/nav.json'), 'utf-8')).nav.constructor).toBe('Студия')
    expect(readFileSync(join(TMP, 'locales/split/ru/chrome.json'), 'utf-8')).toBe(chromeBefore)
    deleteSplitKey(TMP, config, 'ru', 'nav.library')
    expect(JSON.parse(readFileSync(join(TMP, 'locales/split/ru/nav.json'), 'utf-8')).nav.library).toBeUndefined()
  })
})

describe('split runtime', () => {
  it('loads wrapped packages so t(nav.constructor) works', async () => {
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      locales: {
        ru: {
          namespaces: {
            nav: async () => ({ nav: { constructor: 'Конструктор' } }),
          },
        },
      },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    await plugin.ready
    expect(plugin.service.t('nav.constructor')).toBe('Конструктор')
  })

  it('loads a legacy inner file as nav.constructor', async () => {
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      locales: {
        ru: {
          namespaces: {
            nav: async () => ({ constructor: 'Конструктор' }),
          },
        },
      },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    await plugin.ready
    expect(plugin.service.t('nav.constructor')).toBe('Конструктор')
  })

  it('deep-merges composite chrome with legal', async () => {
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      locales: {
        ru: {
          eagerNamespaces: ['chrome', 'legal'],
          namespaces: {
            chrome: async () => ({
              app: { name: 'SmartPic' },
              legal: { privacy: 'Конфиденциальность' },
            }),
            legal: async () => ({ legal: { privacy: 'Политика', terms: 'Условия' } }),
          },
        },
      },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    await plugin.ready
    expect(plugin.service.t('legal.privacy')).toBe('Политика')
    expect(plugin.service.t('legal.terms')).toBe('Условия')
    expect(plugin.service.t('app.name')).toBe('SmartPic')
  })

  it('warns in development when a later package replaces a scalar', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      locales: {
        ru: {
          eagerNamespaces: ['chrome', 'nav'],
          namespaces: {
            chrome: async () => ({ nav: { constructor: 'A' } }),
            nav: async () => ({ nav: { constructor: 'B' } }),
          },
        },
      },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    await plugin.ready
    expect(warn.mock.calls.some((call) => String(call[0]).includes('nav.constructor'))).toBe(true)
    warn.mockRestore()
  })

  it('plugin.ready rejects when a loader throws', async () => {
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      locales: {
        ru: () => Promise.reject(new Error('boom')),
      },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    await expect(plugin.ready).rejects.toThrow('boom')
  })

  it('service.t works outside setup and locale is a ref', async () => {
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      locales: { ru: { hello: 'Привет' } },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    expect(plugin.service.t('hello')).toBe('Привет')
    expect(plugin.service.locale.value).toBe('ru')
    expect(plugin.service.getLocale()).toBe('ru')
  })

  it('loads the fallback namespace together with the active one', async () => {
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      fallbackLocale: 'en',
      locales: {
        ru: {
          eagerNamespaces: [],
          namespaces: {
            canvas: async () => ({ canvas: { save: 'Сохранить' } }),
          },
        },
        en: {
          eagerNamespaces: [],
          namespaces: {
            canvas: async () => ({ canvas: { save: 'Save' } }),
          },
        },
      },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    await plugin.ready
    await plugin.service.loadNamespace('canvas', 'ru')
    expect(plugin.service.isNamespaceLoaded('canvas', 'en')).toBe(true)
    const state = getState(app)
    expect((state.i18n.global.getLocaleMessage('en') as { canvas: { save: string } }).canvas.save).toBe('Save')
  })

  it('warns when t() is called before the namespace is loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const plugin = createVueI18nPlugin({
      defaultLocale: 'ru',
      locales: {
        ru: {
          eagerNamespaces: ['chrome'],
          namespaces: {
            chrome: async () => ({ app: { name: 'SmartPic' } }),
            canvas: async () => ({ canvas: { save: 'Сохранить' } }),
          },
        },
      },
    })
    const app = createApp({ render: () => h('div') })
    app.use(plugin)
    await plugin.ready
    plugin.service.t('canvas.save')
    expect(warn.mock.calls.some((call) => String(call[0]).includes('Namespace "canvas" is not loaded'))).toBe(true)
    warn.mockRestore()
  })
})

describe('flat compatibility and Nuxt split', () => {
  it('keeps flat dictionaries when dictionary is omitted and flat files exist', () => {
    mkdirSync(join(TMP, 'locales'), { recursive: true })
    write(join(TMP, 'locales/ru.json'), { hello: 'Привет' })
    write(join(TMP, 'i18n-kit.config.json'), {
      localesDir: 'locales',
      locales: [{ code: 'ru', path: 'locales/ru.json', meta: { display: 'Русский' }, createdAt: '', updatedAt: '' }],
    })
    const dictionary = readDictionary(TMP, JSON.parse(readFileSync(join(TMP, 'i18n-kit.config.json'), 'utf-8')))
    expect(dictionary.mode).toBe('flat')
    expect(dictionary.locales.ru.hello).toBe('Привет')
  })

  it('Nuxt split discovery does not require a flat JSON file', async () => {
    writeSplitProject()
    const discovered = discoverNuxtLocales(TMP)
    expect(discovered.dictionary).toBe('split')
    expect(discovered.locales.map((locale) => locale.code).sort()).toEqual(['en', 'ru'])

    const hooks: Array<(config: { plugins?: unknown[] }) => void> = []
    const nuxt = {
      options: {
        dev: false,
        rootDir: TMP,
        plugins: [] as Array<string | { src: string }>,
        build: {},
        runtimeConfig: { public: {} as Record<string, unknown> },
      },
      hook(_name: string, fn: (config: { plugins?: unknown[] }) => void) {
        hooks.push(fn)
      },
    }
    await vueI18nKitNuxtModule({}, nuxt as never)
    const runtime = nuxt.options.runtimeConfig.public.i18nKit as { dictionary: string }
    expect(runtime.dictionary).toBe('split')
    const config: { plugins?: unknown[] } = { plugins: [] }
    hooks[0](config)
    const names = (config.plugins ?? []).map((plugin) => (plugin as { name: string }).name)
    expect(names).toContain('vue-i18n-kit:namespaces')
    const localesPlugin = (config.plugins ?? []).find((plugin) => (plugin as { name: string }).name === 'vue-i18n-kit:nuxt-locales') as {
      load(id: string): string
    }
    const generated = localesPlugin.load('\0virtual:vue-i18n-kit/locales')
    expect(generated).not.toContain('locales/ru.json')
    expect(existsSync(join(TMP, 'locales/ru.json'))).toBe(false)
  })
})
