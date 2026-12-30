// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useLog } from './useLog.js'
import { useUiSettings } from './useUiSettings.js'
import { showToast } from './useToasts.js'
import {
  runTabTitle,
  stageNotice,
  workflowNotice,
  stageErrorToast,
  progressFaviconSvg,
  chimeNotes,
  batteryNotice,
  BATTERY_AFTER_MS,
} from '../utils/runAttention.js'
import { t, tx } from './useI18n.js'
import { msg } from '../core/i18n/msg.js'

// A long run in a browser tab, for someone who has stopped watching it:
//   • a screen wake lock while a stage or workflow runs (Settings ▸ General), so the
//     display does not sleep mid-run. The browser drops it while the tab is hidden and
//     it is taken again when the tab comes back;
//   • the stage and its percent in the tab title, and "Waiting for you" while a
//     workflow is paused on a question;
//   • a desktop notification when a run of 30 s or more ends, or a workflow pauses,
//     while the tab is hidden (opt-in: it needs the browser's permission);
//   • a toast when a stage logged errors. A failing stage otherwise only closes its
//     progress bar, and the reason is a line in the console. Clicking it opens the console;
//   • a ring round the tab's icon that fills with the run's percent, and a badge on the
//     installed app's icon when a run ended while the tab was hidden (cleared on return);
//   • a soft chime when a long run ends while the tab is hidden (opt-in, no permission);
//   • a note, once a session, when a run has gone on for a while on battery power.
//
// Injected: usePipeline's progress state and lastRun, the workflow runner's running /
// pause / lastOutcome, and `openConsole()`.
export function useRunAttention({
  progressOpen,
  progressTitle,
  progressPercent,
  progressIndeterminate,
  lastRun,
  workflowRunning,
  workflowPause,
  workflowOutcome,
  openConsole,
}) {
  const { keepAwake, notifyWhenDone, chimeWhenDone } = useUiSettings()
  const busy = () => progressOpen.value || workflowRunning.value

  // ── Wake lock ──────────────────────────────────────────────────────────────
  let lock = null
  let requesting = false
  async function holdLock() {
    if (lock || requesting || !navigator.wakeLock || document.visibilityState !== 'visible') return
    requesting = true
    try {
      lock = await navigator.wakeLock.request('screen')
      lock.addEventListener('release', () => {
        lock = null
      })
      // The run may have ended while the request was pending.
      if (!(busy() && keepAwake.value)) releaseLock()
    } catch {
      // Refused (battery saver, a policy): the run goes on, the screen may sleep.
    } finally {
      requesting = false
    }
  }
  function releaseLock() {
    const held = lock
    lock = null
    held?.release().catch(() => {})
  }
  function syncLock() {
    if (busy() && keepAwake.value) holdLock()
    else releaseLock()
  }
  watch([progressOpen, workflowRunning, keepAwake], syncLock)

  // ── Tab title ──────────────────────────────────────────────────────────────
  let baseTitle = ''
  function syncTitle() {
    const run = progressOpen.value
      ? { title: progressTitle.value, percent: progressPercent.value, indeterminate: progressIndeterminate.value }
      : null
    const next = tx(runTabTitle(baseTitle, { run, waiting: !!workflowPause.value && workflowRunning.value }))
    if (document.title !== next) document.title = next
  }
  watch(
    [progressOpen, progressTitle, progressPercent, progressIndeterminate, workflowPause, workflowRunning],
    syncTitle,
  )

  // ── Tab icon ───────────────────────────────────────────────────────────────
  // The icon text is read once; until it arrives (or if it cannot be read) the icon
  // stays as it is. Every <link rel="icon"> points at the ring while a run goes, so the
  // browser cannot fall back to the PNG one, and gets its own href back after.
  let iconSvg = null
  let iconLinks = null
  let lastIconKey = ''
  function syncIcon() {
    if (!iconSvg) return
    iconLinks ??= [...document.querySelectorAll('link[rel="icon"]')].map((el) => ({
      el,
      href: el.getAttribute('href'),
      type: el.getAttribute('type'),
    }))
    const running = progressOpen.value
    const key = running ? `${progressIndeterminate.value ? 'i' : Math.min(99, Math.round(progressPercent.value))}` : ''
    if (key === lastIconKey) return
    lastIconKey = key
    if (!running) {
      for (const { el, href, type } of iconLinks) {
        el.setAttribute('href', href)
        if (type) el.setAttribute('type', type)
      }
      return
    }
    const svg = progressFaviconSvg(iconSvg, {
      percent: progressPercent.value,
      indeterminate: progressIndeterminate.value,
    })
    const href = `data:image/svg+xml,${encodeURIComponent(svg)}`
    for (const { el } of iconLinks) {
      el.setAttribute('type', 'image/svg+xml')
      el.setAttribute('href', href)
    }
  }
  watch([progressOpen, progressPercent, progressIndeterminate], syncIcon)
  async function loadIcon() {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}favicon.svg`)
      if (res.ok) iconSvg = await res.text()
      syncIcon()
    } catch {
      // Offline before the icon was cached: the plain icon stays.
    }
  }

  // ── App badge ──────────────────────────────────────────────────────────────
  // Only the installed app shows it; elsewhere the call does nothing.
  function setBadge(on) {
    try {
      const p = on ? navigator.setAppBadge?.() : navigator.clearAppBadge?.()
      p?.catch?.(() => {})
    } catch {
      // Not offered here.
    }
  }

  // ── Chime ──────────────────────────────────────────────────────────────────
  let audio = null
  function chime(notice, outcome) {
    if (!chimeWhenDone.value || document.visibilityState === 'visible') return
    const notes = chimeNotes(notice, outcome)
    const Ctx = window.AudioContext ?? window.webkitAudioContext
    if (!notes || !Ctx) return
    try {
      audio ??= new Ctx()
      audio.resume?.().catch(() => {})
      const t0 = audio.currentTime + 0.05
      for (const { hz, at, len } of notes) {
        const osc = audio.createOscillator()
        const gain = audio.createGain()
        osc.type = 'sine'
        osc.frequency.value = hz
        gain.gain.setValueAtTime(0, t0 + at)
        gain.gain.linearRampToValueAtTime(0.12, t0 + at + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len)
        osc.connect(gain).connect(audio.destination)
        osc.start(t0 + at)
        osc.stop(t0 + at + len + 0.05)
      }
    } catch {
      // The browser refused to play (no user gesture yet): stay quiet.
    }
  }

  // A run that ended while nobody looked: the notification, the chime and the badge.
  function ended(notice, outcome) {
    notify(notice)
    chime(notice, outcome)
    if (notice && document.visibilityState !== 'visible') setBadge(true)
  }

  // ── On battery ─────────────────────────────────────────────────────────────
  let batteryTold = false
  let batteryTimer = null
  function watchBattery(open) {
    clearTimeout(batteryTimer)
    if (!open || batteryTold || !navigator.getBattery) return
    const started = Date.now()
    batteryTimer = setTimeout(async () => {
      if (!progressOpen.value || batteryTold) return
      try {
        const notice = batteryNotice(await navigator.getBattery(), Date.now() - started)
        if (!notice) return
        batteryTold = true
        showToast(tx(notice.title), { detail: notice.detail ? tx(notice.detail) : '', kind: 'info', ms: 8000 })
      } catch {
        // No battery information: nothing to say.
      }
    }, BATTERY_AFTER_MS)
  }
  watch(progressOpen, watchBattery)

  // ── Errors logged during a stage ───────────────────────────────────────────
  const { entries, onLog } = useLog()
  let runErrors = []
  // Sync: a stage may log before a deferred watcher would run, and that line belongs to it.
  watch(
    progressOpen,
    (open) => {
      if (open) runErrors = []
    },
    { flush: 'sync' },
  )
  const stopListening = onLog(() => {
    if (!progressOpen.value) return
    const entry = entries.value[entries.value.length - 1]
    if (entry?.level === 'error') runErrors.push(entry.message)
  })

  // ── Notifications ──────────────────────────────────────────────────────────
  function notify(notice) {
    if (!notice || !notifyWhenDone.value || document.visibilityState === 'visible') return
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    try {
      const n = new Notification(tx(notice.title), { body: tx(notice.body), tag: 'websfm-run' })
      n.onclick = () => {
        window.focus()
        n.close()
      }
    } catch {
      // Some platforms only allow notifications from a service worker; skip.
    }
  }

  watch(lastRun, (run) => {
    const errors = runErrors
    runErrors = []
    const toast = stageErrorToast(run, errors)
    if (toast) {
      showToast(tx(toast.title), {
        detail: toast.detail,
        kind: 'error',
        ms: 10_000,
        onClick: openConsole,
        action: t('attention.openConsole'),
      })
    }
    // Inside a workflow, the workflow's own end is the one worth a notification.
    if (!workflowRunning.value)
      ended(stageNotice(run, errors), run?.ok && !run.cancelled && !errors.length ? 'ok' : 'not')
  })
  watch(workflowOutcome, (outcome) => ended(workflowNotice(outcome), outcome?.outcome === 'completed' ? 'ok' : 'not'))
  watch(workflowPause, (pause) => {
    if (pause && workflowRunning.value) notify({ title: msg('attention.workflowWaiting'), body: pause.message ?? '' })
  })

  function onVisibility() {
    if (document.visibilityState === 'visible') {
      syncLock()
      setBadge(false)
    }
  }
  onMounted(() => {
    baseTitle = document.title
    loadIcon()
    document.addEventListener('visibilitychange', onVisibility)
    syncLock()
    syncTitle()
  })
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibility)
    stopListening()
    releaseLock()
    clearTimeout(batteryTimer)
    for (const { el, href, type } of iconLinks ?? []) {
      el.setAttribute('href', href)
      if (type) el.setAttribute('type', type)
    }
    document.title = baseTitle
  })
}
