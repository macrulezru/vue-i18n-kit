import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { sortObjectKeys, matchesAnyPattern } from '../../utils/sort.js'
import { readConfig, getLockedKeys } from '../../config/index.js'
import { readDictionary, resolveDictionaryConfig, writeSplitLocaleMessages, localeFilePath } from '../../utils/dictionary.js'

export interface MergeOptions {
  /** Source JSON file to merge from */
  source: string
  /** Locales directory */
  dir: string
  /** Only merge into this locale code; omit to merge into all */
  locale?: string
  /** Overwrite existing keys (default: false — only add missing keys) */
  overwrite?: boolean
  /** Preview changes without writing files */
  dry?: boolean
  /** Skip alphabetical sort of result (default: false — sort is applied) */
  noSort?: boolean
}

function deepMerge(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  overwrite: boolean,
  lockedPatterns: string[] = [],
  prefix = '',
): { merged: Record<string, unknown>; added: number; skipped: number } {
  let added = 0
  let skipped = 0

  function walk(t: Record<string, unknown>, s: Record<string, unknown>, pfx: string): void {
    for (const [k, v] of Object.entries(s)) {
      const fullKey = pfx ? `${pfx}.${k}` : k
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        if (typeof t[k] !== 'object' || t[k] === null) t[k] = {}
        walk(t[k] as Record<string, unknown>, v as Record<string, unknown>, fullKey)
      } else {
        if (lockedPatterns.length > 0 && matchesAnyPattern(fullKey, lockedPatterns) && k in t) {
          skipped++
          continue
        }
        if (k in t) {
          if (overwrite) { t[k] = v; added++ } else { skipped++ }
        } else {
          t[k] = v; added++
        }
      }
    }
  }

  const merged = JSON.parse(JSON.stringify(target)) as Record<string, unknown>
  walk(merged, source, prefix)
  return { merged, added, skipped }
}

export function runMerge(options: MergeOptions): void {
  const { source, dir, locale, overwrite = false, dry = false, noSort = false } = options

  // Locked keys from base config — never overwrite them even with --overwrite
  const config = readConfig(process.cwd())
  const lockedPatterns: string[] = config ? getLockedKeys(process.cwd(), config) : []

  const sourcePath = resolve(source)
  if (!existsSync(sourcePath)) {
    console.error(`✗ Source file not found: ${sourcePath}`)
    process.exit(1)
  }

  let sourceData: Record<string, unknown>
  try {
    sourceData = JSON.parse(readFileSync(sourcePath, 'utf-8')) as Record<string, unknown>
  } catch {
    console.error(`✗ Failed to parse: ${sourcePath}`)
    process.exit(1)
  }

  const preview = resolveDictionaryConfig(process.cwd(), config)
  if (preview.mode === 'flat' && !existsSync(dir)) {
    console.error(`✗ Locales directory not found: ${dir}`)
    process.exit(1)
  }

  const cwd = process.cwd()
  const resolved = resolveDictionaryConfig(cwd, config)
  const dictionary = readDictionary(cwd, config)
  const targets = locale
    ? [locale]
    : Object.keys(dictionary.locales)

  if (!targets.length) {
    console.log('Nothing to merge — no locale files found.')
    return
  }

  let anyChanged = false

  for (const code of targets) {
    const target = dictionary.locales[code] ?? {}
    const { merged, added, skipped } = deepMerge(target, sourceData, overwrite, lockedPatterns)

    if (added === 0 && skipped === 0) {
      console.log(`  ○ ${code}: nothing to merge`)
      continue
    }

    anyChanged = true
    const status = dry ? '[dry]' : ''
    console.log(`  ${dry ? '~' : '✓'} ${code}: +${added} added, ${skipped} skipped ${status}`)

    if (!dry) {
      const result = noSort ? merged : sortObjectKeys(merged)
      if (resolved.mode === 'split') writeSplitLocaleMessages(cwd, config, code, result)
      else writeFileSync(localeFilePath(cwd, config, code), JSON.stringify(result, null, 2) + '\n', 'utf-8')
    }
  }

  if (!anyChanged) {
    console.log('✓ All locales already up-to-date.')
  } else if (dry) {
    console.log('\nDry run — no files were written. Remove --dry to apply.')
  } else {
    console.log('\n✓ Merge complete.')
  }
}
