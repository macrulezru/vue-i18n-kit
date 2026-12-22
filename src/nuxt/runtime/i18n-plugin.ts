/**
 * Installs vue-i18n-kit on the Nuxt app and waits for the startup locale.
 *
 * Flat projects load `locales/<code>.json`. Split projects import
 * `virtual:vue-i18n-namespaces` and never pull the monolith JSON.
 *
 * The locale is restored from a cookie so the server and the client render
 * the same language. Lazy JSON is loaded before Nuxt continues.
 */
import { defineNuxtPlugin, useCookie, useHead, useRoute, useRouter, useRuntimeConfig } from '#app'
import { createVueI18nPlugin } from 'vue-i18n-kit'
import { loadLocaleMessages } from 'virtual:vue-i18n-kit/locales'
import { locales as namespaceLocales } from 'virtual:vue-i18n-namespaces'

interface NuxtI18nKitPublicConfig {
  defaultLocale: string
  fallbackLocale: string
  persistLocale: boolean
  storageKey: string
  dictionary: 'flat' | 'split'
  eagerNamespaces?: string[]
  routeNamespaces?: Record<string, string[]> | false
  locales: Record<string, Record<string, unknown> | undefined>
}

function matchRouteNamespaces(
  path: string,
  map: Record<string, string[]> | false | undefined,
): string[] {
  if (!map) return []
  if (map[path]) return map[path]
  const prefixes = Object.keys(map).sort((a, b) => b.length - a.length)
  for (const prefix of prefixes) {
    if (prefix !== '/' && (path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`))) {
      return map[prefix]
    }
  }
  return map['/'] ?? []
}

export default defineNuxtPlugin({
  name: 'vue-i18n-kit',
  enforce: 'pre',
  async setup(nuxtApp) {
    const config = useRuntimeConfig().public.i18nKit as NuxtI18nKitPublicConfig
    const cookie = useCookie<string | null>(config.storageKey, {
      sameSite: 'lax',
      path: '/',
    })

    const requested = cookie.value && config.locales[cookie.value]
      ? cookie.value
      : config.defaultLocale

    const locales = config.dictionary === 'split'
      ? Object.fromEntries(
        Object.keys(config.locales).map((code) => {
          const entry = namespaceLocales[code] ?? { namespaces: {} }
          return [
            code,
            {
              ...entry,
              eagerNamespaces: config.eagerNamespaces ?? entry.eagerNamespaces,
              meta: config.locales[code] ?? entry.meta,
            },
          ]
        }),
      )
      : Object.fromEntries(
        Object.keys(config.locales).map((code) => [
          code,
          {
            messages: () => loadLocaleMessages(code),
            meta: config.locales[code],
          },
        ]),
      )

    const plugin = createVueI18nPlugin({
      defaultLocale: requested,
      fallbackLocale: config.fallbackLocale,
      persistLocale: false,
      locales,
    })

    nuxtApp.vueApp.use(plugin)
    await plugin.ready

    const loadRoutePackages = async (path: string) => {
      const packages = matchRouteNamespaces(path, config.routeNamespaces)
      if (!packages.length) return
      await Promise.all(packages.map((ns) => plugin.service.loadNamespace(ns)))
    }

    if (config.dictionary === 'split' && config.routeNamespaces) {
      const route = useRoute()
      await loadRoutePackages(route.path)
      const router = useRouter()
      router.beforeEach(async (to) => {
        await loadRoutePackages(to.path)
      })
    }

    if (config.persistLocale) {
      if (!cookie.value) cookie.value = plugin.service.locale.value
      plugin.service.onLocaleChange((lang) => {
        cookie.value = lang
      })
    }

    useHead({
      htmlAttrs: {
        lang: plugin.service.locale,
        dir: () => {
          const meta = config.locales[plugin.service.locale.value] as { direction?: string } | undefined
          return meta?.direction === 'rtl' ? 'rtl' : 'ltr'
        },
      },
    })

    nuxtApp.provide('i18nKit', plugin.service)
  },
})
