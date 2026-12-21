export interface LocaleRuleOptions {
  lengthWarningFactor?: number
  warnOnHtmlTags?: boolean
  warnOnIcuErrors?: boolean
  minValueLength?: number
}

export interface LocaleRuleIssue {
  locale: string
  key: string
  message: string
}

function flattenValues(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenValues(value as Record<string, unknown>, path))
    } else {
      result[path] = value != null ? String(value) : ''
    }
  }
  return result
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
}

function htmlTags(value: string): string[] {
  return [...value.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g)].map((match) => match[0]).sort()
}

function icuError(value: string): string | null {
  if (!value) return null
  const opens = (value.match(/\{/g) ?? []).length
  const closes = (value.match(/\}/g) ?? []).length
  if (opens !== closes) return 'unbalanced braces'
  if (/\{[^}]+,\s*(plural|select)/.test(value) && !value.includes('other {')) return 'missing "other" case'
  return null
}

/** Compare locale values against the reference locale using editor rules. */
export function findLocaleRuleIssues(
  locales: Record<string, Record<string, unknown>>,
  referenceLocale: string,
  rules: LocaleRuleOptions = {},
): LocaleRuleIssue[] {
  const reference = locales[referenceLocale]
  if (!reference) return []
  const referenceValues = flattenValues(reference)
  const issues: LocaleRuleIssue[] = []
  const lengthFactor = rules.lengthWarningFactor ?? 0
  const minLength = rules.minValueLength ?? 0

  for (const [locale, messages] of Object.entries(locales)) {
    if (locale === referenceLocale) continue
    const values = flattenValues(messages)
    for (const [key, value] of Object.entries(values)) {
      if (rules.warnOnIcuErrors !== false) {
        const error = icuError(value)
        if (error) issues.push({ locale, key, message: `ICU ${error}` })
      }
      const refValue = referenceValues[key]
      if (refValue === undefined || value === '') continue
      if (JSON.stringify(placeholders(refValue)) !== JSON.stringify(placeholders(value))) {
        issues.push({ locale, key, message: 'placeholder mismatch' })
      }
      if (rules.warnOnHtmlTags !== false && htmlTags(refValue).length) {
        if (JSON.stringify(htmlTags(refValue)) !== JSON.stringify(htmlTags(value))) {
          issues.push({ locale, key, message: 'HTML tag mismatch' })
        }
      }
      if (lengthFactor > 0 && refValue.length > 0 && value.length / refValue.length > lengthFactor) {
        issues.push({ locale, key, message: `longer than ${lengthFactor}× the reference` })
      }
      if (minLength > 0 && value.length < minLength) {
        issues.push({ locale, key, message: `shorter than ${minLength} characters` })
      }
    }
  }

  return issues
}
