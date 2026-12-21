import { describe, it, expect } from 'vitest'
import { renderDevOverlayModule } from '../src/vite-plugin/index'

const BUNDLE = `
const I18nInspect = {}
const vI18nInspect = {}
const DevOverlay = {}
export {
  _sfc_main as DevOverlay,
  _sfc_main$1 as I18nInspect,
  vI18nInspect
};
`

describe('renderDevOverlayModule', () => {
  it('re-exports inspect components for the Nuxt plugin', () => {
    const code = renderDevOverlayModule(BUNDLE, 'http://localhost:4173', '100vw')
    expect(code).toContain('export { DevOverlay, I18nInspect, vI18nInspect }')
    expect(code).toContain('const I18nInspect = _sfc_main$1')
  })

  it('does not touch window or document during SSR', () => {
    const code = renderDevOverlayModule(BUNDLE, 'http://localhost:4173', '100vw')
    expect(code).toContain("typeof window !== 'undefined' && typeof document !== 'undefined'")
    expect(code).toContain('if (__ik_isBrowser)')
    expect(code).not.toMatch(/^window\.__I18N_KIT_INSPECT_COMPONENT__/m)
  })
})
