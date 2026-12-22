import type { I18nKitState } from '../state'
import { isDevEnv, isPlainObject } from './namespaceFormat'
import type { PluralVars } from '../composables/usePluralize'

export function getRawMessage(messages: Record<string, unknown>, key: string): string | undefined {
  const parts = key.split('.')
  let current: unknown = messages
  for (const part of parts) {
    if (!isPlainObject(current)) return undefined
    current = current[part]
  }
  return typeof current === 'string' ? current : undefined
}

export function namespaceForKey(key: string): string {
  const dot = key.indexOf('.')
  return dot === -1 ? '_root' : key.slice(0, dot)
}

function localeMessages(state: I18nKitState, locale: string): Record<string, unknown> {
  return (state.i18n.global.getLocaleMessage(locale) as Record<string, unknown>) ?? {}
}

function keyExists(state: I18nKitState, locale: string, key: string): boolean {
  if (getRawMessage(localeMessages(state, locale), key) !== undefined) return true
  const value = lookupUnknown(localeMessages(state, locale), key)
  return value !== undefined
}

function lookupUnknown(messages: Record<string, unknown>, key: string): unknown {
  const parts = key.split('.')
  let current: unknown = messages
  for (const part of parts) {
    if (!isPlainObject(current)) return undefined
    current = current[part]
  }
  return current
}

function loadedNamespaces(state: I18nKitState, locale: string): Set<string> {
  return state.loadedNamespaces.get(locale) ?? new Set()
}

function namespaceKnown(state: I18nKitState, locale: string, ns: string): boolean {
  const entry = state.options.locales[locale]
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false
  const namespaces = (entry as { namespaces?: Record<string, unknown> }).namespaces
  return !!namespaces && ns in namespaces
}

function keyOwnedByLoadedPackage(state: I18nKitState, locale: string, key: string): boolean {
  const loaded = loadedNamespaces(state, locale)
  if (keyExists(state, locale, key)) return true
  if (!key.includes('.')) {
    for (const ns of loaded) {
      if (keyExists(state, locale, `${ns}.${key}`) || keyExists(state, locale, key)) return true
    }
  }
  return false
}

/** Development diagnostics for missing keys and unloaded namespaces. */
export function warnMissingTranslation(state: I18nKitState, key: string): void {
  if (!isDevEnv()) return
  const locale = state.i18n.global.locale.value as string
  const entry = state.options.locales[locale]
  const hasNamespaces = !!entry && typeof entry === 'object' && !Array.isArray(entry)
    && !!(entry as { namespaces?: unknown }).namespaces

  if (!hasNamespaces) {
    if (!keyExists(state, locale, key) && !(state.options.fallbackLocale && keyExists(state, locale, key))) {
      const fallback = state.options.fallbackLocale
      if (!(fallback && keyExists(state, fallback, key))) {
        console.warn(`[vue-i18n-kit] Missing key "${key}" in locale "${locale}"`)
      }
    }
    return
  }

  const ns = namespaceForKey(key)
  const loaded = loadedNamespaces(state, locale)

  if (ns !== '_root' && namespaceKnown(state, locale, ns) && !loaded.has(ns)) {
    console.warn(`[vue-i18n-kit] Namespace "${ns}" is not loaded`)
    return
  }

  if (!key.includes('.')) {
    if (namespaceKnown(state, locale, '_root') && !loaded.has('_root') && !keyOwnedByLoadedPackage(state, locale, key)) {
      console.warn(`[vue-i18n-kit] Namespace "_root" is not loaded`)
      return
    }
  }

  if (!keyExists(state, locale, key)) {
    const fallback = state.options.fallbackLocale
    if (!(fallback && keyExists(state, fallback, key))) {
      console.warn(`[vue-i18n-kit] Missing key "${key}" in locale "${locale}"`)
    }
  }
}

export function translate(
  state: I18nKitState,
  key: string,
  params?: Record<string, unknown>,
): string {
  warnMissingTranslation(state, key)
  const t = state.i18n.global.t as (key: string, params?: Record<string, unknown>) => string
  return params ? t(key, params) : t(key)
}

export function translatePlural(
  state: I18nKitState,
  keyOrTemplate: string,
  vars: PluralVars,
  pluralizeIcu: (vars: PluralVars, template: string) => string,
): string {
  const locale = state.i18n.global.locale.value as string
  let template = getRawMessage(localeMessages(state, locale), keyOrTemplate)

  if (template === undefined && state.options.fallbackLocale) {
    template = getRawMessage(localeMessages(state, state.options.fallbackLocale), keyOrTemplate)
  }

  if (template === undefined && !keyOrTemplate.includes('{')) {
    warnMissingTranslation(state, keyOrTemplate)
  }

  return pluralizeIcu(vars, template ?? keyOrTemplate)
}
