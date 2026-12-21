import { describe, expect, it } from 'vitest'
import {
  deepMergeBase,
  inheritedKeys,
  stripInheritedKeys,
} from '../src/ui-server/localeEdit'

describe('locale edit helpers', () => {
  const base = {
    brand: { name: 'Acme' },
    home: { title: 'Home', subtitle: 'Shared' },
  }
  const project = {
    home: { title: 'Project home' },
  }

  it('merges base keys under project overrides', () => {
    expect(deepMergeBase(base, project)).toEqual({
      brand: { name: 'Acme' },
      home: { title: 'Project home', subtitle: 'Shared' },
    })
  })

  it('lists inherited keys that the project file does not override', () => {
    expect(inheritedKeys(base, project)).toEqual(['brand.name', 'home.subtitle'])
  })

  it('does not copy unchanged base keys into the project file', () => {
    const incoming = deepMergeBase(base, {
      home: { title: 'Edited home' },
    })
    expect(stripInheritedKeys(incoming, base, project)).toEqual({
      home: { title: 'Edited home' },
    })
  })

  it('keeps a project override even when it matches the base value', () => {
    const withSame = { home: { title: 'Home' } }
    const incoming = deepMergeBase(base, withSame)
    expect(stripInheritedKeys(incoming, base, withSame)).toEqual({
      home: { title: 'Home' },
    })
  })
})
