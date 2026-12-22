export interface LocaleInfo {
  code: string
  path: string
  meta?: Record<string, unknown>
}

export interface I18nKitRules {
  interpolationPatterns?: string[]
  lengthWarningFactor?: number
  warnOnHtmlTags?: boolean
  warnOnIcuErrors?: boolean
  warnOnDuplicateValues?: boolean
  minValueLength?: number
}

export interface I18nKitIgnore {
  prune?: string[]
  duplicates?: string[]
  unused?: string[]
  scanExclude?: string[]
}

export interface LocaleConfig {
  locales: LocaleInfo[]
  cwd?: string
  rules?: I18nKitRules
  ignore?: I18nKitIgnore
  lockedKeys?: string[]
  memoryEnabled?: boolean
  namespacesMode?: boolean
  dictionary?: 'flat' | 'split'
  packages?: Record<string, string[]>
  keyPackages?: Record<string, string>
}

export interface MemorySuggestion {
  target: string
  key: string
  similarity: number
}

export type LocaleMessages = Record<string, string>
export type LocaleData    = Record<string, LocaleMessages>
export type LocaleEntries = Record<string, string[]>

export function flattenKeys(obj: Record<string, unknown>, prefix = ''): LocaleMessages {
  const result: LocaleMessages = {}
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(result, flattenKeys(v as Record<string, unknown>, full))
    } else {
      result[full] = v != null ? String(v) : ''
    }
  }
  return result
}

export async function fetchConfig(): Promise<LocaleConfig> {
  return fetch('/api/config').then(r => r.json())
}

export async function fetchLocale(code: string): Promise<LocaleMessages> {
  const raw = await fetch(`/api/locale/${code}`).then(r => r.json())
  return flattenKeys(raw)
}

export async function fetchRawLocale(code: string): Promise<Record<string, unknown>> {
  return fetch(`/api/locale/${code}`).then(r => r.json())
}

export async function saveLocaleValue(
  code: string,
  key: string,
  value: string,
  revision?: string,
  namespace?: string,
): Promise<{ revision: string }> {
  const res = await fetch(`/api/locale/${encodeURIComponent(code)}/value`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, value, revision, namespace }),
  })
  if (res.status === 409) {
    throw new Error('Locale file changed since it was loaded')
  }
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `Failed to save "${key}"`)
  }
  return res.json() as Promise<{ revision: string }>
}

export async function fetchEntries(): Promise<LocaleEntries> {
  const res = await fetch('/api/entries')
  return res.ok ? res.json() : {}
}

export async function createKey(key: string, values: Record<string, string>, namespace?: string): Promise<void> {
  await fetch('/api/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, values, namespace }),
  })
}

export async function deleteKey(key: string): Promise<void> {
  await fetch(`/api/key/${encodeURIComponent(key)}`, { method: 'DELETE' })
}

export async function batchDeleteKeys(keys: string[]): Promise<void> {
  await fetch('/api/keys/batch-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys }),
  })
}

export async function renameKey(key: string, newKey: string): Promise<void> {
  await fetch(`/api/key/${encodeURIComponent(key)}/rename`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newKey }),
  })
}

export async function duplicateKey(key: string, newKey: string): Promise<void> {
  await fetch(`/api/key/${encodeURIComponent(key)}/duplicate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newKey }),
  })
}

export async function sortKeys(): Promise<void> {
  await fetch('/api/sort', { method: 'POST' })
}

export async function translateMissing(params: {
  values: string[]
  from: string
  to: string
  engine?: 'libretranslate' | 'deepl'
  /** LibreTranslate instance URL */
  apiUrl?: string
  /** LibreTranslate API key */
  apiKey?: string
  /** DeepL Auth Key */
  deeplKey?: string
  /** DeepL formality: default | more | less | prefer_more | prefer_less */
  formality?: string
}): Promise<string[]> {
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try { const d = await res.json() as { error?: string }; if (d.error) msg = d.error } catch { /* ignore */ }
    throw new Error(msg)
  }
  const data = await res.json() as { translations: string[] }
  return data.translations
}

export async function fetchNotes(): Promise<Record<string, string>> {
  const res = await fetch('/api/notes')
  return res.ok ? res.json() : {}
}

export async function saveNote(key: string, note: string): Promise<void> {
  await fetch(`/api/notes/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note }),
  })
}

export async function fetchGitStatus(): Promise<{ modified: string[] }> {
  const res = await fetch('/api/git/status')
  return res.ok ? res.json() : { modified: [] }
}

export async function exportXliff(locale: string): Promise<void> {
  const res = await fetch(`/api/export/xliff/${locale}`)
  if (!res.ok) throw new Error(await res.text())
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: `${locale}.xliff` })
  a.click(); URL.revokeObjectURL(url)
}

export async function exportPo(locale: string): Promise<void> {
  const res = await fetch(`/api/export/po/${locale}`)
  if (!res.ok) throw new Error(await res.text())
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: `${locale}.po` })
  a.click(); URL.revokeObjectURL(url)
}

export async function importTranslations(file: File): Promise<{ locale: string; updated: number }> {
  const content = await file.text()
  const res = await fetch('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, filename: file.name }),
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function fetchStale(): Promise<{ staleKeys: string[]; tracking: boolean }> {
  const res = await fetch('/api/stale')
  return res.ok ? res.json() : { staleKeys: [], tracking: false }
}

export async function markReviewed(keys: string[]): Promise<void> {
  await fetch('/api/stale/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys }),
  })
}

export async function addLocale(params: {
  code: string
  path: string
  display?: string
  flag?: string
}): Promise<void> {
  const res = await fetch('/api/locale/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  if (!res.ok) throw new Error(await res.text())
}

// ── Translation memory ────────────────────────────────────────────────────────

export async function fetchMemorySuggestions(
  source: string,
  from: string,
  to: string,
): Promise<MemorySuggestion[]> {
  const params = new URLSearchParams({ source, from, to })
  const res = await fetch(`/api/memory?${params}`)
  if (!res.ok) return []
  const data = await res.json() as { suggestions: MemorySuggestion[] }
  return data.suggestions ?? []
}

export async function saveMemoryEntry(params: {
  source: string
  sourceLocale: string
  target: string
  targetLocale: string
  key: string
}): Promise<void> {
  await fetch('/api/memory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
}

export async function clearMemory(): Promise<void> {
  await fetch('/api/memory', { method: 'DELETE' })
}

export function exportMemoryUrl(): string {
  return '/api/memory/export'
}
