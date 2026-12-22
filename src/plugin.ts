import { ref, computed, watch } from 'vue'
import type { App, Ref, ComputedRef } from 'vue'
import { createI18nInstance } from './createI18n'
import { I18N_KIT_KEY } from './state'
import type { I18nKitState } from './state'
import { loadLocale } from './utils/loadLocale'
import { mergeMessages } from './utils/mergeMessages'
import { loadPersistedLocale, saveLocale } from './utils/persistLocale'
import { extractMessages, extractMeta, extractNamespaces, extractEagerNamespaces } from './utils/localeEntry'
import {
  isDevEnv,
  mergeMessagesWithCollisions,
  normalizeNamespaceMessages,
} from './utils/namespaceFormat'
import { translate, translatePlural } from './utils/translate'
import { pluralizeIcuForLocale } from './composables/usePluralize'
import type { I18nPluginOptions, LocaleMessages, I18nPlugin, I18nService, LocaleInfo, MessageKey } from './types'
import type { PluralVars } from './composables/usePluralize'

const DEFAULT_STORAGE_KEY = 'vue3-i18n-locale'

function siblingNamespaceNames(state: I18nKitState, lang: string): string[] {
  const entry = state.options.locales[lang]
  const namespaces = entry ? extractNamespaces(entry) : undefined
  return namespaces ? Object.keys(namespaces) : []
}

/**
 * Loads a single namespace for a locale and merges its messages into the
 * i18n instance. Idempotent — no-op if already loaded.
 * Also loads the same package from `fallbackLocale` when that locale has it.
 * @internal — used by useNamespace composable
 */
export async function loadOneNamespace(
  state: I18nKitState,
  lang: string,
  ns: string,
): Promise<void> {
  await loadNamespaceForLocale(state, lang, ns)

  const fallback = state.options.fallbackLocale
  if (fallback && fallback !== lang) {
    const fallbackEntry = state.options.locales[fallback]
    const fallbackNamespaces = fallbackEntry ? extractNamespaces(fallbackEntry) : undefined
    if (fallbackNamespaces?.[ns]) {
      await loadNamespaceForLocale(state, fallback, ns)
    }
  }
}

async function loadNamespaceForLocale(
  state: I18nKitState,
  lang: string,
  ns: string,
): Promise<void> {
  const nsMap = state.loadedNamespaces.get(lang) ?? new Set<string>()
  if (nsMap.has(ns)) return

  const entry = state.options.locales[lang]
  if (!entry) return
  const namespaces = extractNamespaces(entry)
  const loader = namespaces?.[ns]
  if (!loader) {
    if (isDevEnv()) {
      console.warn(`[vue-i18n-kit] Namespace "${ns}" is not defined for locale "${lang}"`)
    }
    return
  }

  let nsMessages: LocaleMessages
  try {
    nsMessages = await loadLocale(loader)
  } catch (error) {
    throw error
  }

  const normalized = normalizeNamespaceMessages(
    ns,
    nsMessages,
    siblingNamespaceNames(state, lang),
  )

  const existing = (state.i18n.global.getLocaleMessage(lang) as Record<string, unknown>) ?? {}
  const owners = state.namespaceKeyOwners.get(lang) ?? new Map<string, string>()
  const { merged, collisions } = mergeMessagesWithCollisions(existing, normalized, ns, owners)
  if (isDevEnv()) {
    for (const collision of collisions) {
      console.warn(
        `[vue-i18n-kit] Scalar key "${collision.path}" overwritten by namespace "${collision.packages[1]}" (was "${collision.packages[0]}")`,
      )
    }
  }
  state.namespaceKeyOwners.set(lang, owners)
  state.i18n.global.setLocaleMessage(lang, merged as typeof existing)

  nsMap.add(ns)
  state.loadedNamespaces.set(lang, nsMap)
}

/**
 * Loads messages for a locale and registers them on the i18n instance.
 * When the locale uses namespaces, loads eager namespaces (all by default).
 * Accepts the per-app state explicitly so this function is SSR-safe.
 *
 * Throws if the locale is not registered in the plugin options.
 */
export async function setLocale(state: I18nKitState, lang: string): Promise<void> {
  const { options, i18n, isLoading, loadedLocales, storageKey } = state

  if (!options.locales[lang]) {
    throw new Error(
      `[vue-i18n-kit] Locale "${lang}" is not registered. Available locales: ${Object.keys(options.locales).join(', ')}`,
    )
  }

  isLoading.value = true

  try {
    const entry = options.locales[lang]
    const messageSource = extractMessages(entry)
    const namespaces = extractNamespaces(entry)

    // Load monolithic messages if present and not yet loaded
    if (messageSource && !loadedLocales.has(lang)) {
      const messages = await loadLocale(messageSource)
      i18n.global.setLocaleMessage(lang, await withBaseMessages(options, lang, messages))
      loadedLocales.add(lang)
    }

    // Load namespace messages
    if (namespaces) {
      const eager = extractEagerNamespaces(entry)
      // undefined → load all; [] → load none; string[] → load listed
      const toLoad = eager === undefined ? Object.keys(namespaces) : eager
      await Promise.all(toLoad.map(ns => loadOneNamespace(state, lang, ns)))

      // Mark locale as "base-loaded" even if it only has namespaces (no messages)
      if (!loadedLocales.has(lang)) loadedLocales.add(lang)
    }

    i18n.global.locale.value = lang

    if (options.persistLocale) {
      saveLocale(storageKey, lang)
    }

    for (const cb of state.localeChangeCallbacks) {
      cb(lang)
    }
  } finally {
    isLoading.value = false
  }
}

/**
 * Creates the Vue plugin that sets up vue-i18n with lazy-loading support.
 *
 * Locales can be plain message objects, async loader functions, or
 * LocaleDefinition objects (messages + optional metadata + optional namespaces).
 */
export function createVueI18nPlugin<
  TMeta extends Record<string, unknown> = Record<string, unknown>,
>(options: I18nPluginOptions): I18nPlugin<TMeta> {
  const NOT_INSTALLED =
    '[vue-i18n-kit] Plugin is not installed yet. Call app.use(plugin) before using service.'

  let installedState: I18nKitState | null = null
  let availableLocalesComputed: ComputedRef<LocaleInfo<TMeta>[]> | null = null
  let resolveReady: () => void = () => {}
  let rejectReady: (error: unknown) => void = () => {}
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })

  const service: I18nService<TMeta> = {
    get locale() {
      if (!installedState) throw new Error(NOT_INSTALLED)
      return installedState.i18n.global.locale as Ref<string>
    },
    getLocale(): string {
      if (!installedState) throw new Error(NOT_INSTALLED)
      return String(installedState.i18n.global.locale.value ?? '')
    },
    t(key: MessageKey, params?: Record<string, unknown>): string {
      if (!installedState) throw new Error(NOT_INSTALLED)
      return translate(installedState, String(key), params)
    },
    tm(key: string, vars: PluralVars): string {
      if (!installedState) throw new Error(NOT_INSTALLED)
      const locale = String(installedState.i18n.global.locale.value ?? '')
      return translatePlural(installedState, key, vars, (pluralVars, template) =>
        pluralizeIcuForLocale(locale, pluralVars, template),
      )
    },
    get isLoading() {
      if (!installedState) throw new Error(NOT_INSTALLED)
      return installedState.isLoading
    },
    setLocale(lang: string): Promise<void> {
      if (!installedState) throw new Error(NOT_INSTALLED)
      return setLocale(installedState, lang)
    },
    get availableLocales() {
      if (!installedState || !availableLocalesComputed) throw new Error(NOT_INSTALLED)
      return availableLocalesComputed
    },
    onLocaleChange(callback: (lang: string) => void): () => void {
      if (!installedState) throw new Error(NOT_INSTALLED)
      installedState.localeChangeCallbacks.add(callback)
      return () => installedState?.localeChangeCallbacks.delete(callback)
    },
    loadNamespace(ns: string, locale?: string): Promise<void> {
      if (!installedState) throw new Error(NOT_INSTALLED)
      const lang = locale ?? (installedState.i18n.global.locale.value as string)
      return loadOneNamespace(installedState, lang, ns)
    },
    isNamespaceLoaded(ns: string, locale?: string): boolean {
      if (!installedState) return false
      const lang = locale ?? (installedState.i18n.global.locale.value as string)
      return installedState.loadedNamespaces.get(lang)?.has(ns) ?? false
    },
  }

  return {
    service,
    ready,
    install(app: App): void {
      const storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY

      // Determine the locale to restore — from localStorage or default
      const persistedLocale = options.persistLocale ? loadPersistedLocale(storageKey) : null
      const requestedLocale =
        persistedLocale && options.locales[persistedLocale] ? persistedLocale : options.defaultLocale

      const isLoading = ref(false)
      const loadedLocales = new Set<string>()
      const loadedNamespaces = new Map<string, Set<string>>()
      const namespaceKeyOwners = new Map<string, Map<string, string>>()
      const initialMessages: Record<string, LocaleMessages> = {}

      // Pre-load initial locale synchronously if messages are already an object
      const initialEntry = options.locales[requestedLocale]
      const initialMessages_ = initialEntry ? extractMessages(initialEntry) : undefined
      if (initialMessages_ && typeof initialMessages_ !== 'function') {
        initialMessages[requestedLocale] = mergeBaseSync(options, requestedLocale, initialMessages_ as LocaleMessages)
        loadedLocales.add(requestedLocale)
      }

      // Pre-load fallback locale synchronously so vue-i18n can use it immediately
      const { fallbackLocale } = options
      if (fallbackLocale && fallbackLocale !== requestedLocale) {
        const fallbackEntry = options.locales[fallbackLocale]
        const fallbackMessages_ = fallbackEntry ? extractMessages(fallbackEntry) : undefined
        if (fallbackMessages_ && typeof fallbackMessages_ !== 'function') {
          initialMessages[fallbackLocale] = mergeBaseSync(options, fallbackLocale, fallbackMessages_ as LocaleMessages)
          loadedLocales.add(fallbackLocale)
        }
      }

      const i18n = createI18nInstance(options, initialMessages, requestedLocale)

      // Provide per-app state — SSR-safe, no module-level singleton
      const localeChangeCallbacks = new Set<(lang: string) => void>()
      const state: I18nKitState = {
        i18n, options, isLoading, loadedLocales, loadedNamespaces, namespaceKeyOwners, storageKey, localeChangeCallbacks,
      }
      installedState = state
      availableLocalesComputed = computed<LocaleInfo<TMeta>[]>(() =>
        Object.entries(options.locales).map(([code, entry]) => ({
          code,
          meta: extractMeta(entry) as TMeta | undefined,
        })),
      )
      app.provide(I18N_KIT_KEY, state)
      app.use(i18n)

      const applyDocumentLocale = () => {
        if (typeof document === 'undefined') return
        const localeRef = i18n.global.locale as { value?: string } | string
        const code = typeof localeRef === 'string' ? localeRef : String(localeRef.value ?? '')
        const meta = extractMeta(options.locales[code] ?? {}) as { direction?: 'ltr' | 'rtl' } | undefined
        document.documentElement.lang = code
        if (meta?.direction) document.documentElement.dir = meta.direction
      }
      applyDocumentLocale()
      watch(() => {
        const localeRef = i18n.global.locale as { value?: string } | string
        return typeof localeRef === 'string' ? localeRef : localeRef.value
      }, applyDocumentLocale)

      // Async bootstrap: load the initial locale if it's a lazy function or has namespaces.
      // `ready` lets an async Nuxt plugin wait, so SSR does not render raw keys.
      const hasNamespaces = !!extractNamespaces(initialEntry ?? {})
      const needsLocaleLoad = typeof initialMessages_ === 'function' || (!initialMessages_ && hasNamespaces)
      const fallbackIsLazy = !!fallbackLocale
        && fallbackLocale !== requestedLocale
        && typeof extractMessages(options.locales[fallbackLocale] ?? {}) === 'function'
      const fallbackHasNamespaces = !!fallbackLocale
        && fallbackLocale !== requestedLocale
        && !!extractNamespaces(options.locales[fallbackLocale] ?? {})

      if (needsLocaleLoad || fallbackIsLazy || fallbackHasNamespaces) {
        isLoading.value = true
        const boot = needsLocaleLoad
          ? setLocale(state, requestedLocale)
          : Promise.resolve()
        boot
          .then(() => loadFallbackMessages(state))
          .then(() => {
            resolveReady()
          })
          .catch((error: unknown) => {
            rejectReady(error)
          })
          .finally(() => {
            isLoading.value = false
          })
      } else {
        resolveReady()
      }
    },
  }
}

/** Loads fallback messages without changing the active locale. */
async function loadFallbackMessages(state: I18nKitState): Promise<void> {
  const fallback = state.options.fallbackLocale
  if (!fallback) return
  const entry = state.options.locales[fallback]
  if (!entry) return

  const namespaces = extractNamespaces(entry)
  if (namespaces) {
    const active = state.i18n.global.locale.value as string
    const loaded = state.loadedNamespaces.get(active) ?? new Set<string>()
    const eager = extractEagerNamespaces(entry)
    const toLoad = loaded.size
      ? [...loaded]
      : (eager === undefined ? Object.keys(namespaces) : eager)
    await Promise.all(toLoad.map((ns) => loadNamespaceForLocale(state, fallback, ns)))
    if (!state.loadedLocales.has(fallback)) state.loadedLocales.add(fallback)
  }

  if (state.loadedLocales.has(fallback) && !namespaces) return
  const messageSource = extractMessages(entry)
  if (!messageSource) return
  if (state.loadedLocales.has(fallback) && namespaces) return
  const messages = await loadLocale(messageSource)
  state.i18n.global.setLocaleMessage(fallback, await withBaseMessages(state.options, fallback, messages))
  state.loadedLocales.add(fallback)
}

async function withBaseMessages(
  options: I18nPluginOptions,
  lang: string,
  messages: LocaleMessages,
): Promise<LocaleMessages> {
  const baseSource = options.baseLocales?.[lang]
  if (!baseSource) return messages
  const base = await loadLocale(baseSource)
  return mergeMessages(base as Record<string, unknown>, messages as Record<string, unknown>) as LocaleMessages
}

function mergeBaseSync(
  options: I18nPluginOptions,
  lang: string,
  messages: LocaleMessages,
): LocaleMessages {
  const baseSource = options.baseLocales?.[lang]
  if (!baseSource || typeof baseSource === 'function') return messages
  return mergeMessages(baseSource as Record<string, unknown>, messages as Record<string, unknown>) as LocaleMessages
}
