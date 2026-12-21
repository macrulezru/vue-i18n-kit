/**
 * Registers the in-context editor on the Nuxt Vue app.
 *
 * Runs on both server and client so auto-wrapped `<I18nInspect>` nodes
 * hydrate to the same markup. The virtual module mounts `DevOverlay`
 * only in the browser.
 */
import { defineNuxtPlugin } from '#app'
import { I18nInspect, vI18nInspect } from 'virtual:vue-i18n-kit/dev-overlay'

export default defineNuxtPlugin({
  name: 'vue-i18n-kit:dev-inspect',
  enforce: 'pre',
  setup(nuxtApp) {
    if (I18nInspect) {
      nuxtApp.vueApp.component('I18nInspect', I18nInspect)
    }
    if (vI18nInspect) {
      nuxtApp.vueApp.directive('i18n-inspect', vI18nInspect)
    }
  },
})
