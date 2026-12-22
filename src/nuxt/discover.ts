import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { resolveDictionaryConfig } from '../utils/dictionary'

export interface NuxtLocaleFile {
  code: string
  /** Absolute path to the locale JSON file. Empty in split mode. */
  file: string
  meta?: Record<string, unknown>
}

export interface DiscoveredNuxtLocales {
  localesDir: string
  defaultLocale: string
  locales: NuxtLocaleFile[]
  dictionary: 'flat' | 'split'
  splitDir: string
}

interface KitConfig {
  localesDir?: string
  dictionary?: 'flat' | 'split'
  namespaces?: boolean
  splitDir?: string
  locales?: Array<{ code: string; path?: string; meta?: Record<string, unknown> }>
}

/**
 * Finds locale JSON files for a Nuxt project.
 * Prefers `i18n-kit.config.json`, then `locales/`, then `src/locales/`.
 */
export function discoverNuxtLocales(rootDir: string, localesDirOption?: string): DiscoveredNuxtLocales {
  const config = readKitConfig(rootDir)
  const localesDir = localesDirOption
    ?? config?.localesDir
    ?? (existsSync(join(rootDir, 'locales')) ? 'locales' : 'src/locales')

  const resolved = resolveDictionaryConfig(rootDir, {
    ...(config ?? {}),
    localesDir,
    locales: (config?.locales ?? []).map((locale) => ({
      code: locale.code,
      path: locale.path,
      meta: { display: locale.code, ...(locale.meta ?? {}) },
      createdAt: '',
      updatedAt: '',
    })),
  })

  if (resolved.mode === 'split') {
    const codes = (config?.locales ?? []).map((locale) => locale.code).filter(Boolean)
    const discoveredCodes = codes.length
      ? codes
      : (existsSync(resolved.splitDir)
        ? readdirSync(resolved.splitDir).filter((name) => existsSync(join(resolved.splitDir, name)))
        : [])
    const locales = discoveredCodes.map((code) => ({
      code,
      file: '',
      meta: config?.locales?.find((locale) => locale.code === code)?.meta,
    }))
    const defaultLocale = locales[0]?.code ?? 'en'
    return {
      localesDir,
      defaultLocale,
      locales,
      dictionary: 'split',
      splitDir: resolved.splitDir,
    }
  }

  const fromConfig = (config?.locales ?? [])
    .filter((locale) => locale.code && locale.path)
    .map((locale) => ({
      code: locale.code,
      file: resolve(rootDir, locale.path as string),
      meta: locale.meta,
    }))
    .filter((locale) => existsSync(locale.file))

  const locales = fromConfig.length > 0 ? fromConfig : scanLocaleDir(rootDir, localesDir)
  const codes = locales.map((locale) => locale.code)
  const defaultLocale = codes[0] ?? 'en'

  return { localesDir, defaultLocale, locales, dictionary: 'flat', splitDir: resolved.splitDir }
}

function readKitConfig(rootDir: string): KitConfig | null {
  const path = join(rootDir, 'i18n-kit.config.json')
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as KitConfig
  } catch {
    return null
  }
}

function scanLocaleDir(rootDir: string, localesDir: string): NuxtLocaleFile[] {
  const dir = resolve(rootDir, localesDir)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({
      code: file.slice(0, -5),
      file: join(dir, file),
    }))
}

/** Vite plugin that exposes lazy locale loaders to the Nuxt runtime plugin. */
export function nuxtLocalesPlugin(
  locales: NuxtLocaleFile[],
  baseFiles: Record<string, string> = {},
): {
  name: string
  resolveId(id: string): string | undefined
  load(id: string): string | undefined
} {
  const virtualId = 'virtual:vue-i18n-kit/locales'
  const resolvedId = `\0${virtualId}`

  return {
    name: 'vue-i18n-kit:nuxt-locales',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    load(id) {
      if (id !== resolvedId) return
      const cases = locales.map((locale) => {
        const baseFile = baseFiles[locale.code]
        if (!baseFile) {
          return `    case ${JSON.stringify(locale.code)}: mod = await import(${JSON.stringify(locale.file)}); break`
        }
        return [
          `    case ${JSON.stringify(locale.code)}: {`,
          `      mod = await import(${JSON.stringify(locale.file)})`,
          `      const base = await import(${JSON.stringify(baseFile)})`,
          `      mod = { default: mergeMessages(base.default ?? base, mod.default ?? mod) }`,
          `      break`,
          `    }`,
        ].join('\n')
      }).join('\n')
      return [
        'function mergeMessages(base, project) {',
        '  const result = { ...base }',
        '  for (const [key, value] of Object.entries(project ?? {})) {',
        '    if (value && typeof value === "object" && !Array.isArray(value) && result[key] && typeof result[key] === "object" && !Array.isArray(result[key])) {',
        '      result[key] = mergeMessages(result[key], value)',
        '    } else {',
        '      result[key] = value',
        '    }',
        '  }',
        '  return result',
        '}',
        'export async function loadLocaleMessages(code) {',
        '  let mod',
        '  switch (code) {',
        cases,
        '    default: throw new Error("[vue-i18n-kit] Unknown locale: " + code)',
        '  }',
        '  return mod && mod.default ? mod.default : mod',
        '}',
        '',
      ].join('\n')
    },
  }
}
