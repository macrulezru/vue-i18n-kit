import { describe, expect, it } from 'vitest'
import { findLocaleRuleIssues } from '../src/utils/localeRules'

describe('findLocaleRuleIssues', () => {
  const locales = {
    en: { home: { title: 'Hello {name}', note: '<b>Hi</b>' } },
    ru: { home: { title: 'Привет', note: 'Hi', count: '{count, plural, one {#} }' } },
  }

  it('reports placeholder, tag, and ICU problems', () => {
    const issues = findLocaleRuleIssues(locales, 'en', { warnOnIcuErrors: true })
    expect(issues.map((issue) => issue.message)).toEqual([
      'placeholder mismatch',
      'HTML tag mismatch',
      'ICU missing "other" case',
    ])
  })
})
