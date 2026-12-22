import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { I18nKitConfig } from '../config/schema.js'
import { mergeMessages } from './mergeMessages.js'
import {
  classifyNamespaceFile,
  deleteNestedKey,
  flattenMessageKeys,
  hasNestedKey,
  inspectNamespaceFile,
  isPlainObject,
  normalizeNamespaceMessages,
  setNestedValue,
  wrapNamespaceFile,
  type NamespaceFormatIssue,
} from './namespaceFormat.js'

export type DictionaryMode = 'flat' | 'split'

export interface ResolvedDictionaryConfig {
  mode: DictionaryMode
  localesDir: string
  splitDir: string
  locales: string[]
  eagerNamespaces?: string[]
  compositeNamespaces: string[]
  warning?: string
}

export interface SplitLocalePackages {
  code: string
  dir: string
  files: Record<string, string>
}

export interface DictionaryReadResult {
  mode: DictionaryMode
  locales: Record<string, Record<string, unknown>>
  packages: Record<string, SplitLocalePackages>
  formatIssues: NamespaceFormatIssue[]
  warning?: string
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf-8')) as unknown
}

function listJsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((name) => name.endsWith('.json')).sort()
}

function listSplitLocales(splitDir: string): string[] {
  if (!existsSync(splitDir)) return []
  return readdirSync(splitDir)
    .filter((name) => {
      try { return statSync(join(splitDir, name)).isDirectory() } catch { return false }
    })
    .sort()
}

function hasFlatLocaleFiles(localesDir: string, codes: string[]): boolean {
  if (codes.length) return codes.some((code) => existsSync(join(localesDir, `${code}.json`)))
  return listJsonFiles(localesDir).length > 0
}

function hasSplitLocaleFiles(splitDir: string, codes: string[]): boolean {
  const locales = codes.length ? codes : listSplitLocales(splitDir)
  return locales.some((code) => listJsonFiles(join(splitDir, code)).length > 0)
}

export function resolveSplitDir(cwd: string, config: Partial<I18nKitConfig> | null, localesDir: string): string {
  if (config?.splitDir) return resolve(cwd, config.splitDir)
  return resolve(cwd, localesDir, 'split')
}

/**
 * Decide whether tools should read flat locale files or split packages.
 *
 * `dictionary` wins. `namespaces: true` without `dictionary` means split.
 * Otherwise: only split files → split; both present → flat with a warning.
 */
export function resolveDictionaryConfig(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
): ResolvedDictionaryConfig {
  const localesDirRel = config?.localesDir ?? 'src/locales'
  const localesDir = resolve(cwd, localesDirRel)
  const splitDir = resolveSplitDir(cwd, config, localesDirRel)
  const codes = (config?.locales ?? []).map((locale) => locale.code).filter(Boolean)
  const locales = codes.length
    ? codes
    : hasSplitLocaleFiles(splitDir, []) && !hasFlatLocaleFiles(localesDir, [])
      ? listSplitLocales(splitDir)
      : listJsonFiles(localesDir).map((file) => file.slice(0, -5))

  const compositeNamespaces = config?.compositeNamespaces ?? []
  const eagerNamespaces = config?.eagerNamespaces

  if (config?.dictionary === 'flat' || config?.dictionary === 'split') {
    return {
      mode: config.dictionary,
      localesDir,
      splitDir,
      locales,
      eagerNamespaces,
      compositeNamespaces,
    }
  }

  if (config?.namespaces === true) {
    return {
      mode: 'split',
      localesDir,
      splitDir,
      locales: locales.length ? locales : listSplitLocales(splitDir),
      eagerNamespaces,
      compositeNamespaces,
    }
  }

  const flat = hasFlatLocaleFiles(localesDir, codes)
  const split = hasSplitLocaleFiles(splitDir, codes)

  if (split && !flat) {
    return {
      mode: 'split',
      localesDir,
      splitDir,
      locales: locales.length ? locales : listSplitLocales(splitDir),
      eagerNamespaces,
      compositeNamespaces,
    }
  }

  const warning = flat && split
    ? '[vue-i18n-kit] Both flat locale files and split packages exist. Using flat dictionaries until "dictionary": "split" is set.'
    : undefined

  return {
    mode: 'flat',
    localesDir,
    splitDir,
    locales,
    eagerNamespaces,
    compositeNamespaces,
    warning,
  }
}

export function listNamespaceFiles(localeDir: string): string[] {
  return listJsonFiles(localeDir).map((file) => file.slice(0, -5))
}

export function readSplitLocale(
  splitDir: string,
  code: string,
  compositeNamespaces: string[] = [],
): {
  messages: Record<string, unknown>
  files: Record<string, string>
  issues: NamespaceFormatIssue[]
  packages: Record<string, Record<string, unknown>>
} {
  const localeDir = join(splitDir, code)
  const names = listNamespaceFiles(localeDir)
  const siblingNames = new Set(names)
  const files: Record<string, string> = {}
  const packages: Record<string, Record<string, unknown>> = {}
  const issues: NamespaceFormatIssue[] = []
  let messages: Record<string, unknown> = {}

  for (const ns of names) {
    const file = join(localeDir, `${ns}.json`)
    files[ns] = file
    let parsed: unknown
    try {
      parsed = readJson(file)
    } catch {
      issues.push({ file, namespace: ns, message: `Failed to parse ${ns}.json` })
      continue
    }
    issues.push(...inspectNamespaceFile(file, ns, parsed, siblingNames, compositeNamespaces))
    const normalized = normalizeNamespaceMessages(ns, parsed, siblingNames, compositeNamespaces)
    packages[ns] = isPlainObject(parsed) ? parsed : {}
    messages = mergeMessages(messages, normalized)
  }

  return { messages, files, issues, packages }
}

export function readFlatLocale(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {}
  const parsed = readJson(path)
  return isPlainObject(parsed) ? parsed : {}
}

/**
 * Read every locale through one path: flat JSON files or merged split packages.
 */
export function readDictionary(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
): DictionaryReadResult {
  const resolved = resolveDictionaryConfig(cwd, config)
  if (resolved.warning) console.warn(resolved.warning)

  const locales: Record<string, Record<string, unknown>> = {}
  const packages: Record<string, SplitLocalePackages> = {}
  const formatIssues: NamespaceFormatIssue[] = []

  if (resolved.mode === 'split') {
    const codes = resolved.locales.length ? resolved.locales : listSplitLocales(resolved.splitDir)
    for (const code of codes) {
      const split = readSplitLocale(resolved.splitDir, code, resolved.compositeNamespaces)
      locales[code] = split.messages
      packages[code] = { code, dir: join(resolved.splitDir, code), files: split.files }
      formatIssues.push(...split.issues)
    }
    return { mode: 'split', locales, packages, formatIssues, warning: resolved.warning }
  }

  const codes = resolved.locales.length
    ? resolved.locales
    : listJsonFiles(resolved.localesDir).map((file) => file.slice(0, -5))

  for (const locale of config?.locales ?? []) {
    const path = locale.path ? resolve(cwd, locale.path) : join(resolved.localesDir, `${locale.code}.json`)
    try {
      locales[locale.code] = existsSync(path) ? readFlatLocale(path) : {}
    } catch {
      locales[locale.code] = {}
    }
  }

  if (!config?.locales?.length) {
    for (const code of codes) {
      const path = join(resolved.localesDir, `${code}.json`)
      try {
        locales[code] = existsSync(path) ? readFlatLocale(path) : {}
      } catch {
        locales[code] = {}
      }
    }
  }

  return { mode: 'flat', locales, packages, formatIssues, warning: resolved.warning }
}

export function localeFilePath(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
  code: string,
): string {
  const locale = config?.locales?.find((entry) => entry.code === code)
  if (locale?.path) return resolve(cwd, locale.path)
  const localesDir = resolve(cwd, config?.localesDir ?? 'src/locales')
  return join(localesDir, `${code}.json`)
}

function writeJson(path: string, data: Record<string, unknown>): void {
  mkdirSync(resolve(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n', 'utf-8')
}

function packageContainsKey(
  ns: string,
  raw: Record<string, unknown>,
  key: string,
  siblings: Set<string>,
  compositeNamespaces: string[],
): boolean {
  const normalized = normalizeNamespaceMessages(ns, raw, siblings, compositeNamespaces)
  return hasNestedKey(normalized, key)
}

/**
 * Choose the package file that owns `key`.
 * A dedicated package wins over a composite file that also contains the key.
 */
export function resolveKeyPackage(
  splitDir: string,
  code: string,
  key: string,
  preferredNamespace?: string,
  compositeNamespaces: string[] = [],
): { namespace: string; file: string; kind: ReturnType<typeof classifyNamespaceFile> } {
  const localeDir = join(splitDir, code)
  const names = listNamespaceFiles(localeDir)
  const siblings = new Set(names)
  const top = key.includes('.') ? key.slice(0, key.indexOf('.')) : '_root'

  if (preferredNamespace) {
    return {
      namespace: preferredNamespace,
      file: join(localeDir, `${preferredNamespace}.json`),
      kind: names.includes(preferredNamespace)
        ? classifyNamespaceFile(
          preferredNamespace,
          existsSync(join(localeDir, `${preferredNamespace}.json`))
            ? readJson(join(localeDir, `${preferredNamespace}.json`))
            : {},
          siblings,
          compositeNamespaces,
        )
        : preferredNamespace === '_root' ? 'root' : 'wrapped',
    }
  }

  if (names.includes(top)) {
    const file = join(localeDir, `${top}.json`)
    const raw = existsSync(file) ? readJson(file) : {}
    return {
      namespace: top,
      file,
      kind: classifyNamespaceFile(top, raw, siblings, compositeNamespaces),
    }
  }

  for (const ns of names) {
    const file = join(localeDir, `${ns}.json`)
    try {
      const raw = readJson(file)
      if (isPlainObject(raw) && packageContainsKey(ns, raw, key, siblings, compositeNamespaces)) {
        return {
          namespace: ns,
          file,
          kind: classifyNamespaceFile(ns, raw, siblings, compositeNamespaces),
        }
      }
    } catch { /* skip broken files */ }
  }

  const namespace = top
  return {
    namespace,
    file: join(localeDir, `${namespace}.json`),
    kind: namespace === '_root' ? 'root' : 'wrapped',
  }
}

function readPackageObject(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {}
  try {
    const parsed = readJson(file)
    return isPlainObject(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function toWritablePackage(
  namespace: string,
  raw: Record<string, unknown>,
  kind: ReturnType<typeof classifyNamespaceFile>,
): Record<string, unknown> {
  if (kind === 'legacy') return wrapNamespaceFile(namespace, raw)
  if (kind === 'wrapped' && !(namespace in raw)) return wrapNamespaceFile(namespace, raw)
  return { ...raw }
}

/** Write one translation key into the owning split package. */
export function writeSplitKey(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
  code: string,
  key: string,
  value: string,
  namespace?: string,
): { file: string; namespace: string } {
  const resolved = resolveDictionaryConfig(cwd, config)
  const target = resolveKeyPackage(
    resolved.splitDir,
    code,
    key,
    namespace,
    resolved.compositeNamespaces,
  )
  mkdirSync(join(resolved.splitDir, code), { recursive: true })

  const siblings = new Set(listNamespaceFiles(join(resolved.splitDir, code)))
  const raw = readPackageObject(target.file)
  const kind = existsSync(target.file)
    ? classifyNamespaceFile(target.namespace, raw, siblings, resolved.compositeNamespaces)
    : target.kind
  const writable = toWritablePackage(target.namespace, raw, kind)

  if (kind === 'composite' || kind === 'root' || target.namespace === '_root') {
    setNestedValue(writable, key, value)
  } else {
    const innerPath = key === target.namespace
      ? target.namespace
      : key.startsWith(`${target.namespace}.`)
        ? key
        : `${target.namespace}.${key}`
    setNestedValue(writable, innerPath, value)
  }

  writeJson(target.file, writable)
  return { file: target.file, namespace: target.namespace }
}

export function deleteSplitKey(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
  code: string,
  key: string,
): void {
  const resolved = resolveDictionaryConfig(cwd, config)
  const localeDir = join(resolved.splitDir, code)
  const names = listNamespaceFiles(localeDir)
  const siblings = new Set(names)

  for (const ns of names) {
    const file = join(localeDir, `${ns}.json`)
    const raw = readPackageObject(file)
    if (!packageContainsKey(ns, raw, key, siblings, resolved.compositeNamespaces)) continue
    const kind = classifyNamespaceFile(ns, raw, siblings, resolved.compositeNamespaces)
    const writable = toWritablePackage(ns, raw, kind)
    if (kind === 'composite' || kind === 'root' || ns === '_root') deleteNestedKey(writable, key)
    else deleteNestedKey(writable, key.startsWith(`${ns}.`) || key === ns ? key : `${ns}.${key}`)
    writeJson(file, writable)
  }
}

export function writeSplitLocaleMessages(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
  code: string,
  messages: Record<string, unknown>,
): void {
  const resolved = resolveDictionaryConfig(cwd, config)
  const localeDir = join(resolved.splitDir, code)
  mkdirSync(localeDir, { recursive: true })
  const existing = new Set(listNamespaceFiles(localeDir))
  const written = new Set<string>()

  const root: Record<string, unknown> = {}
  for (const [top, value] of Object.entries(messages)) {
    if (!isPlainObject(value)) {
      root[top] = value
      continue
    }
    const file = join(localeDir, `${top}.json`)
    if (existing.has(top)) {
      const raw = readPackageObject(file)
      const kind = classifyNamespaceFile(top, raw, existing, resolved.compositeNamespaces)
      if (kind === 'composite') {
        const next = { ...raw, [top]: value }
        writeJson(file, next)
        written.add(top)
        continue
      }
    }
    writeJson(file, wrapNamespaceFile(top, value))
    written.add(top)
  }

  if (Object.keys(root).length) {
    writeJson(join(localeDir, '_root.json'), root)
    written.add('_root')
  }

  for (const ns of existing) {
    if (!written.has(ns) && !resolved.compositeNamespaces.includes(ns)) {
      const raw = readPackageObject(join(localeDir, `${ns}.json`))
      const kind = classifyNamespaceFile(ns, raw, existing, resolved.compositeNamespaces)
      if (kind === 'composite') continue
    }
  }
}

export function packageRevisionPath(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
  code: string,
  key: string,
  namespace?: string,
): string {
  const resolved = resolveDictionaryConfig(cwd, config)
  if (resolved.mode !== 'split') return localeFilePath(cwd, config, code)
  return resolveKeyPackage(resolved.splitDir, code, key, namespace, resolved.compositeNamespaces).file
}

export function collectSplitWatchPaths(
  cwd: string,
  config: Partial<I18nKitConfig> | null,
): string[] {
  const resolved = resolveDictionaryConfig(cwd, config)
  if (resolved.mode !== 'split') {
    return resolved.locales.map((code) => localeFilePath(cwd, config, code))
  }
  const paths: string[] = [resolved.splitDir]
  for (const code of resolved.locales) {
    const dir = join(resolved.splitDir, code)
    paths.push(dir)
    for (const file of Object.values(readSplitLocale(resolved.splitDir, code, resolved.compositeNamespaces).files)) {
      paths.push(file)
    }
  }
  return paths
}

export function flattenLocaleValues(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (isPlainObject(value)) Object.assign(result, flattenLocaleValues(value, full))
    else result[full] = value != null ? String(value) : ''
  }
  return result
}

export { flattenMessageKeys }
