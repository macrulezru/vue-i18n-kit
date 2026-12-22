import { useI18n } from 'vue-i18n'
import type { ComposerTranslation } from 'vue-i18n'
import { useI18nKitState } from '../state'
import { usePluralize } from './usePluralize'
import type { PluralVars } from './usePluralize'
import type { MessageKey } from '../types'
import { translate, translatePlural } from '../utils/translate'

export interface UseTReturn {
  /**
   * Translates a key with optional named-variable interpolation.
   * The key is looked up in the active locale's message file; falls back to
   * `fallbackLocale` when the key is missing.
   */
  t: (key: MessageKey, ...args: unknown[]) => ReturnType<ComposerTranslation>

  /**
   * Translates and pluralizes using ICU MessageFormat syntax.
   */
  tm: (keyOrTemplate: string, vars: PluralVars) => string
}

/**
 * Returns `t` for simple key-based translations and `tm` for ICU-pluralized translations.
 * Both methods are locale-reactive and automatically update when the active locale changes.
 */
export function useT(): UseTReturn {
  const { t: vueT } = useI18n()
  const state = useI18nKitState()
  const { pluralizeIcu } = usePluralize()

  function t(key: MessageKey, ...args: unknown[]): ReturnType<ComposerTranslation> {
    const params = args[0] && typeof args[0] === 'object' ? args[0] as Record<string, unknown> : undefined
    translate(state, String(key), params)
    return (vueT as (key: string, ...rest: unknown[]) => ReturnType<ComposerTranslation>)(String(key), ...args)
  }

  function tm(keyOrTemplate: string, vars: PluralVars): string {
    return translatePlural(state, keyOrTemplate, vars, pluralizeIcu)
  }

  return { t, tm }
}
