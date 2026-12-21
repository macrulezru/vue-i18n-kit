import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildEntriesMap } from '../src/utils/scanner'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('buildEntriesMap', () => {
  it('applies brace include patterns such as src/**/*.{vue,ts}', () => {
    const root = mkdtempSync(join(tmpdir(), 'i18n-scan-'))
    roots.push(root)
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src', 'App.vue'), `<template>{{ t('home.title') }}</template>`)
    writeFileSync(join(root, 'other.ts'), `const label = t('other.key')`)

    const map = buildEntriesMap(root, [], ['src/**/*.{vue,ts}'])

    expect(map['home.title']).toEqual(['src/App.vue'])
    expect(map['other.key']).toBeUndefined()
  })
})
