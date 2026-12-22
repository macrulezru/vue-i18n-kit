import { ref, computed, watch, onServerPrefetch } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { useI18nKitState } from '../state'
import { loadOneNamespace } from '../plugin'

export interface UseNamespaceReturn {
  /** True while the namespace is being fetched */
  isLoading: Ref<boolean>
  /** True once the namespace has been successfully loaded for the locale that started the request */
  isLoaded: Ref<boolean>
  /**
   * True when every requested package is already in memory for the current locale.
   * Unlike `isLoaded`, this stays true across a locale switch if the new locale
   * already has the package loaded, so the UI does not have to flash.
   */
  isReady: ComputedRef<boolean>
}

/**
 * Lazily loads one or more namespaces for the currently active locale,
 * and re-loads them whenever the active locale changes.
 */
export function useNamespace(ns: string | string[]): UseNamespaceReturn {
  const namespaces = Array.isArray(ns) ? ns : [ns]
  const state = useI18nKitState()
  const isLoading = ref(false)
  const isLoaded = ref(false)

  const isReady = computed(() => {
    const lang = state.i18n.global.locale.value as string
    return namespaces.every((name) => state.loadedNamespaces.get(lang)?.has(name) ?? false)
  })

  async function load(lang: string) {
    isLoading.value = true
    isLoaded.value = false
    try {
      await Promise.all(namespaces.map(n => loadOneNamespace(state, lang, n)))
      isLoaded.value = true
    } finally {
      isLoading.value = false
    }
  }

  watch(
    () => state.i18n.global.locale.value as string,
    (lang) => { void load(lang) },
    { immediate: true },
  )

  onServerPrefetch(() => load(state.i18n.global.locale.value as string))

  return { isLoading, isLoaded, isReady }
}
