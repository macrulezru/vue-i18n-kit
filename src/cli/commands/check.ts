import { existsSync } from 'node:fs'
import { compareLocales } from '../../utils/localeKeys.js'
import { mergeMessages } from '../../utils/mergeMessages.js'
import { findLocaleRuleIssues } from '../../utils/localeRules.js'
import { readConfig, resolveExtendsDir, readBaseLocales } from '../../config/index.js'
import { readDictionary, resolveDictionaryConfig } from '../../utils/dictionary.js'

export interface CheckOptions {
  dir: string
  defaultLocale?: string
  fail: boolean
}

export function runCheck(options: CheckOptions): void {
  const { fail } = options
  const cwd = process.cwd()
  const kit = readConfig(cwd)
  const resolved = resolveDictionaryConfig(cwd, kit ?? { localesDir: options.dir, locales: [] })

  if (resolved.mode === 'flat' && !existsSync(options.dir) && !existsSync(resolved.localesDir)) {
    console.error(`✗ Directory not found: ${options.dir}`)
    process.exit(1)
  }

  const dictionary = readDictionary(cwd, kit ?? {
    localesDir: options.dir,
    locales: [],
    dictionary: resolved.mode,
  })

  const locales = { ...dictionary.locales }
  const localeNames = Object.keys(locales).sort()

  if (localeNames.length === 0) {
    console.log('Nothing to check — no locale dictionaries found.')
    if (fail && dictionary.formatIssues.length) process.exit(1)
    return
  }

  const extendsDir = kit ? resolveExtendsDir(cwd, kit) : null
  if (extendsDir) {
    const baseLocales = readBaseLocales(extendsDir)
    for (const [code, messages] of Object.entries(locales)) {
      if (baseLocales[code]) locales[code] = mergeMessages(baseLocales[code], messages)
    }
  }

  const refLocale = options.defaultLocale ?? localeNames[0]
  const reference = locales[refLocale]

  if (!reference) {
    console.error(`✗ Reference locale "${refLocale}" not found.`)
    process.exit(1)
  }

  const others: Record<string, Record<string, unknown>> = {}
  for (const [name, msgs] of Object.entries(locales)) {
    if (name !== refLocale) others[name] = msgs
  }

  const mismatches = localeNames.length >= 2 ? compareLocales(reference, others) : []
  const ruleIssues = findLocaleRuleIssues(locales, refLocale, kit?.rules ?? {})
  const formatIssues = dictionary.formatIssues

  if (mismatches.length === 0 && ruleIssues.length === 0 && formatIssues.length === 0) {
    if (localeNames.length < 2) {
      console.log(`✓ Locale "${refLocale}" passed format and rule checks`)
    } else {
      console.log(`✓ All locales are complete (reference: ${refLocale})`)
    }
    return
  }

  if (formatIssues.length) {
    process.stderr.write(`\n✗ Package format errors (${formatIssues.length}):\n`)
    for (const issue of formatIssues) {
      process.stderr.write(`  ${issue.file}: ${issue.message}\n`)
    }
  }

  if (mismatches.length) {
    process.stderr.write(`\n✗ Incomplete translations (reference: "${refLocale}"):\n\n`)
    for (const m of mismatches) {
      process.stderr.write(`  Locale "${m.locale}":\n`)
      if (m.missing.length) {
        process.stderr.write(`    Missing keys (${m.missing.length}):\n`)
        m.missing.forEach((k) => process.stderr.write(`      - ${k}\n`))
      }
      if (m.extra.length) {
        process.stderr.write(`    Extra keys (${m.extra.length}):\n`)
        m.extra.forEach((k) => process.stderr.write(`      + ${k}\n`))
      }
    }
  }

  if (ruleIssues.length) {
    process.stderr.write(`\n⚠ Rule warnings (${ruleIssues.length}, reference: "${refLocale}"):\n`)
    for (const issue of ruleIssues) {
      process.stderr.write(`  ${issue.locale} ${issue.key}: ${issue.message}\n`)
    }
  }

  process.stderr.write('\n')

  if (fail && (mismatches.length || formatIssues.length)) process.exit(1)
}
