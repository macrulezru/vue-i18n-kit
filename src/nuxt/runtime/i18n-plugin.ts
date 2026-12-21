/**
 * Installs vue-i18n-kit on the Nuxt app and waits for the startup locale.
 *
 * The locale is restored from a cookie so the server and the client render
 * the same language. Lazy JSON is loaded before Nuxt continues, which keeps
 * SSR HTML and client hydration on the translated strings.
 */
import { defineNuxtPlugin, useCookie, useHead, useRuntimeConfig } from '#app'
import { createVueI18nPlugin } from 'vue-i18n-kit'
import { loadLocaleMessages } from 'virtual:vue-i18n-kit/locales'

interface NuxtI18nKitPublicConfig {
  defaultLocale: string
  fallbackLocale: string
  persistLocale: boolean
  storageKey: string
  locales: Record<string, Record<string, unknown> | undefined>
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

    const locales = Object.fromEntries(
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
