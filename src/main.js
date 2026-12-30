// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Every dialog's fields, cards, tiles and tables, once for the whole app (each dialog's
// frame is ModalShell's modal.css). First, before any component's own styles, so a
// dialog's scoped rule of the same weight overrides it, as when each dialog included it.
import './components/modals/ui/dialog.css'
import { installModalFocus } from './utils/modalFocus.js'
import { installBrowserCoreIo } from './utils/installCoreIo.js'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import './style.css'
import { colResize } from './utils/resizableColumns.js'
import { registerServiceWorker, watchForStaleCode } from './composables/useAppUpdate.js'
import { onWorkerLoadError } from './workers/computeClient.js'
import { restoreKeptFlags } from './stores/tuningOverrides.js'
import { useLog } from './composables/useLog.js'
import { languageReady } from './composables/useI18n.js'

installBrowserCoreIo()
const disposeModalFocus = installModalFocus()
if (import.meta.hot) import.meta.hot.dispose(disposeModalFocus)

const app = createApp(App).use(createPinia()).directive('col-resize', colResize)
// An error no code caught still reaches the console's record, where a bug report finds
// it (the browser's devtools keep the stack), instead of the devtools alone.
const { log } = useLog()
const reason = (err) => String(err?.message ?? err ?? 'unknown error')
app.config.errorHandler = (err, _instance, info) => {
  console.error(err)
  log(`An action in the interface failed: ${reason(err)} (${info})`, 'error', 'System')
}
window.addEventListener('unhandledrejection', (e) => {
  log(`A background task failed: ${reason(e.reason)}`, 'warn', 'System')
})
// Mounted once the interface language's catalogue is in (English is built in).
languageReady.finally(() => {
  app.mount('#app')
  // Debug ▸ Flags kept in this browser ("Keep after reload"), checked and logged.
  restoreKeptFlags()
})

registerServiceWorker().catch((err) => console.warn('Service worker registration failed:', err))
watchForStaleCode({ onWorkerLoadError })
