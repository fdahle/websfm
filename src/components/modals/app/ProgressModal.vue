<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { formatClock, remainingMessage } from '../../../utils/timeFormat.js'
import { t, tOr, tx } from '../../../composables/useI18n.js'
import { phaseUnit, stepStates } from '../../../core/runSteps.js'

const props = defineProps({
  title: { type: [String, Object], required: true },
  current: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  // A string or a message (core/i18n): workers report either.
  label: { type: [String, Object], default: '' },
  unit: { type: String, default: '' },
  // Authoritative, monotonic 0..1 bar value from usePipeline. `current`/`total`
  // remain the numeric readout only — they may re-count within a run.
  fraction: { type: Number, default: 0 },
  // The stage's current phase, when it names one (usePipeline progressPhase). The ETA
  // is measured afresh from each phase's first advance (see the estimator below).
  phase: { type: String, default: '' },
  // The run's steps and the ids that have reported (usePipeline progressSteps /
  // progressSeen): a list under the bar, the running step with its own count and bar.
  steps: { type: Array, default: () => [] },
  seen: { type: Array, default: () => [] },
  indeterminate: { type: Boolean, default: false },
  complete: { type: Boolean, default: false },
  cancelling: { type: Boolean, default: false },
  cancelable: { type: Boolean, default: false },
  // CSS selector of the element the card sits in, at its bottom right (the workspace):
  // the window stays usable around it, for reading and looking while the run works
  // (what would change the project waits, and says so where it is). No such element on
  // screen (no project open): a centred dialog over a dimmed window.
  dock: { type: String, default: '' },
  // The log console is closed: the card offers to open it.
  logClosed: { type: Boolean, default: false },
})
const labelText = computed(() => tx(props.label))
const emit = defineEmits(['cancel', 'show-log'])

// A bar that shows 100% while work is still running is what teaches users the bar
// lies, so in-flight progress is capped at 99% and only `complete` (set by
// usePipeline as it closes the modal) is allowed to fill it. Floor rather than
// round, for the same reason: never claim more progress than has happened.
const pct = computed(() => {
  if (props.complete) return 100
  return Math.min(99, Math.floor(props.fraction * 100))
})

// Sub-item progress for stages that emit a fractional `current` (dense Stage A ticks
// within an image's pyramid levels, fusion within a map's scanlines). The integer part
// is the item, the remainder is progress inside it — so a second thin bar comes free
// with no extra plumbing. Latched: a stage that never emits fractions never shows it.
const hasSubProgress = ref(false)
watch(
  () => props.current,
  (v) => {
    if (v > 0 && !Number.isInteger(v)) hasSubProgress.value = true
  },
)
const subPct = computed(() => Math.round((props.current - Math.floor(props.current)) * 100))

// The count readout is noise when there is nothing to count (the single-call product
// ops report 1/1); those stages carry the label alone.
const showCount = computed(() => props.total > 1)

// The step list, for a run of more than one step. The overall bar stays on top; the
// running step's own bar is its count (a stage counts afresh in each step: images,
// then maps), so it says how far this step is, where the overall bar says the run.
const stepRows = computed(() => (props.steps.length > 1 ? stepStates(props.steps, props.phase, props.seen) : []))
const stepPct = computed(() => (props.total > 1 ? Math.min(100, Math.floor((100 * props.current) / props.total)) : 0))
const STEP_MARK = { done: '✓', running: '●', todo: '○', skipped: '–' }
// A step that runs only when the run finds it needed (a repair of a split graph) is not
// promised while it is still to come.
const maybe = (s) => s.state === 'todo' && s.optional
const stepTitle = (s) => t(`progress.step.${maybe(s) ? 'maybe' : s.state}`)
const stepMark = (s) => (maybe(s) ? '◌' : STEP_MARK[s.state])
// The unit the current phase counts in: a step may count images inside a run of pairs.
const unitNow = computed(() => phaseUnit(props.steps, props.phase, props.unit))

// Built here rather than interpolated in the template: Vue's whitespace: 'condense'
// strips a leading whitespace-only text node inside an element, so the space before
// the unit in `<template v-if="unit"> {{ unit }}</template>` was silently dropped and
// rendered "1 / 3images".
const countText = computed(() =>
  t('progress.count', {
    done: Math.floor(props.current),
    total: props.total,
    unit: unitNow.value ? tOr(`progress.unit.${unitNow.value}`, unitNow.value) : 'none',
  }),
)

// Elapsed-time timer. The modal is created fresh per run (v-if), so timing it
// from mount measures the run; the ticker just refreshes the display each second.
const startedAt = ref(0)
const now = ref(0)
let ticker = null

const elapsed = computed(() => formatClock((now.value - startedAt.value) / 1000))

// ── Docking: the card at the workspace's bottom right ─────────────────────────
// The card is not modal: the window around it stays usable during the run (the ribbon's
// reading commands, the 3D view, the Quality Report, help, the log), and what would
// change the project says to wait where it is (ribbonTabs.js RUN_SAFE_IDS, the
// sidebar's actions, the console's command line). It can be shrunk to a bar in the
// same corner, out of the way of what it covers.
const hole = ref(null) // { x, y, w, h } in viewport px: the docking element
let holeObserver = null
const rectOf = (el) => {
  const r = el?.getBoundingClientRect()
  return r && r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
}
function measureHole() {
  hole.value = rectOf(props.dock ? document.querySelector(props.dock) : null)
}
function watchHole() {
  holeObserver?.disconnect()
  holeObserver = null
  measureHole()
  const el = props.dock ? document.querySelector(props.dock) : null
  if (el && typeof ResizeObserver !== 'undefined') {
    holeObserver = new ResizeObserver(measureHole)
    holeObserver.observe(el)
  }
}
watch(
  () => props.dock,
  () => nextTick(watchHole),
)
const cardStyle = computed(() => {
  const h = hole.value
  if (!h) return null
  return { right: `${window.innerWidth - (h.x + h.w) + 16}px`, bottom: `${window.innerHeight - (h.y + h.h) + 16}px` }
})
// Shrunk to a bar (title, bar, percent): only where it docks, since a centred card is
// over a window that cannot be used meanwhile. Each run starts with the card open.
const minimized = ref(false)
const canMinimize = computed(() => !!hole.value)
watch(canMinimize, (v) => {
  if (!v) minimized.value = false
})

// ── ETA: cumulative mean anchored, EMA-reactive, display-smoothed ────────────
// Estimated in FRACTION space rather than item counts, so one estimator serves every
// stage — including sparse SfM, whose phases have no common unit (cameras registered,
// then BA passes, then track-filter rounds) and whose sub-runs re-count from zero.
// Progress rate per second is highly variable (match pairs rejected early finish in a
// fraction of the time a fully-verified pair takes), so a naive trailing window swings
// wildly. We blend two estimators: the cumulative mean rate (fraction ÷ elapsed) is a
// stable anchor that integrates over the variance, while an exponential moving average
// of the recent rate reacts when the workload shifts phase. Remaining fraction ÷ the
// blended rate is the raw estimate, eased into `smoothedEta` so the countdown glides.
const lastStamp = ref(0) // wall-clock of the most recent advance
const lastFraction = ref(0)
// Where the current phase's measurement began (its first advance, below). A stage in phases (fusion: plan, then the slab pass)
// gives each a fixed share of the bar, and the time a phase really takes varies with
// the data (four times the pixels at step 1, the same plan). The cumulative rate since
// the run started would carry the plan's rate into the slab pass, so it counts from
// the phase start instead; a stage with no phases has one, from the start.
const phaseAt = ref(0)
const phaseFraction = ref(0)
// The rate is measured from the phase's FIRST advance, not its start. The wait for the
// first result is start-up (workers loading WASM, the GPU compiling its shaders), paid
// once, not per item: on the example's detection the first image of each worker took
// 8–12 s and every later one 2 s, so a rate from the start put "6 minutes" on a 21 s run
// (on a cold browser, 20 minutes).
const anchored = ref(false)
const emaRate = ref(0) // exponential moving average of fraction per second
const smoothedEta = ref(null)
const EMA_ALPHA = 0.25 // weight of the newest sample in the EMA
const DISP_EASE = 0.25 // per-tick easing of the displayed value toward the raw ETA
// Below this the sample is unrepresentative: on a big batch the first items are
// systematically the expensive ones (exhaustive matching visits an image's overlapping
// neighbours first), and extrapolating them shows an ETA wrong by an order of
// magnitude — worse than no number at all.
const MIN_FRACTION = 0.02
// …or half of it once that many results are in: a long run of slow items (depth maps of
// a large block) is not kept waiting for a tenth of them.
const EARLY_FRACTION = 0.01
const EARLY_ADVANCES = 5
const MIN_ELAPSED_S = 3
let anchorAdvances = 0
// Count of genuine advances, not a rate — the overrun review below needs to tell
// "the model revised upward because the workload changed" from "the estimate is
// inflating because nothing is happening", and only an advance distinguishes them.
const advances = ref(0)
// A stall is evidence, and the EMA must hear it. The EMA is only fed by advances, so
// without this it holds the last (optimistic) rate for as long as the run is wedged,
// keeping half the blend pinned to a rate the run is no longer achieving. Folding in
// zero-rate samples on the tick decays it toward 0, which is exactly what "no progress
// for the last while" means; the cumulative rate still anchors the estimate.
const STALL_AFTER_S = 2

// A new phase: its rate is unknown until it has advanced, so the estimate, the EMA and
// the promise all start again (the old promise was made about the old phase).
watch(
  () => props.phase,
  () => {
    phaseAt.value = Date.now()
    phaseFraction.value = props.fraction
    anchored.value = false
    lastStamp.value = 0
    emaRate.value = 0
    smoothedEta.value = null
    promiseEta = null
    overrunLatched.value = false
  },
)

watch(
  () => props.fraction,
  (val) => {
    // `fraction` is monotonic by construction in usePipeline, so there is no restart
    // branch here any more — a sub-run re-counting is invisible at this layer.
    if (!(val > lastFraction.value)) return
    advances.value++
    const stamp = Date.now()
    if (!anchored.value) {
      // The phase's first result: start-up ends here, the measured rate starts here.
      anchored.value = true
      anchorAdvances = advances.value
      phaseAt.value = stamp
      phaseFraction.value = val
    } else if (lastStamp.value) {
      const dt = (stamp - lastStamp.value) / 1000
      if (dt > 0) {
        const rate = (val - lastFraction.value) / dt
        emaRate.value = emaRate.value > 0 ? EMA_ALPHA * rate + (1 - EMA_ALPHA) * emaRate.value : rate
      }
    }
    lastStamp.value = stamp
    lastFraction.value = val
  },
)

const etaSeconds = computed(() => {
  // Depend on `now` so the countdown ticks down between advances.
  void now.value
  const elapsedS = (now.value - phaseAt.value) / 1000
  const f = props.fraction,
    f0 = phaseFraction.value
  if (props.indeterminate || f <= 0) return null
  const done = f - f0
  const enough =
    done >= MIN_FRACTION * (1 - f0) ||
    (done >= EARLY_FRACTION * (1 - f0) && advances.value - anchorAdvances >= EARLY_ADVANCES)
  if (!enough || elapsedS < MIN_ELAPSED_S || !lastStamp.value) return null
  if (f >= 1) return 0
  const cumRate = (f - f0) / elapsedS
  if (!(cumRate > 0)) return null
  // Blend the stable cumulative rate with the reactive EMA (equal weight once the EMA
  // has a sample; cumulative alone until then).
  const rate = emaRate.value > 0 ? 0.5 * cumRate + 0.5 * emaRate.value : cumRate
  return Math.max(0, (1 - f) / rate)
})

// Ease the displayed value toward the raw estimate so advances don't jolt it.
watch(etaSeconds, (v) => {
  if (v == null) {
    smoothedEta.value = null
    return
  }
  smoothedEta.value = smoothedEta.value == null ? v : smoothedEta.value + (v - smoothedEta.value) * DISP_EASE
})

// ── Overrun: the estimate is falsified, not "reached zero" ────────────────────
// This must NOT be derived from the estimate's value. `etaSeconds` is recomputed from
// the current rates every tick rather than counting down a fixed deadline, so a stalled
// run makes `cumRate = f/elapsed` fall and the estimate *rise* — it heals upward and
// only approaches zero as f → 1. A `smoothedEta < 1` test therefore essentially never
// fires, while `formatRemaining` floors everything under a minute at "less than a
// minute" and parks there indefinitely. That combination is the failure the user sees:
// a confident sub-minute promise, minutes of further work, and no acknowledgement.
//
// So the estimate is treated as a *promise*: when one is made we record what it claimed
// and when. Blowing past it (plus a grace) is an overrun, regardless of what the
// current estimate says.
const overrunLatched = ref(false)
let promiseEta = null // seconds the committed promise claimed
let promiseAt = 0 // wall-clock it was made
let promiseAdvances = 0 // `advances` at commit time
// A promise may be re-armed when the model genuinely revises upward by this much — a
// run entering a slower phase (registration → bundle adjustment) is new information,
// not a missed deadline.
const REARM_FACTOR = 2
// How long past a promise before calling it wrong: a quarter of what was promised, but
// never less than 30 s (a 40 s estimate must not be flagged at 41 s) and never more
// than 5 minutes (a two-hour estimate should not buy half an hour of silence).
const overrunGraceS = (etaS) => Math.min(300, Math.max(30, etaS * 0.25))

function commitPromise(etaS) {
  promiseEta = etaS
  promiseAt = Date.now()
  promiseAdvances = advances.value
  overrunLatched.value = false
}

// Declared after the easing watcher so it observes this tick's `smoothedEta`, not the
// previous one (watchers fire in creation order within a flush).
watch(now, () => {
  // Stall decay: fold a zero-rate sample into the EMA once the run goes quiet. Scaled
  // by the tick so the decay rate is wall-clock-based, not tick-count-based.
  if (emaRate.value > 0 && lastStamp.value && (Date.now() - lastStamp.value) / 1000 > STALL_AFTER_S) {
    emaRate.value *= Math.max(0, 1 - EMA_ALPHA * 0.25)
  }

  const v = smoothedEta.value
  if (v == null || props.complete || props.fraction >= 1) return
  if (promiseEta == null) {
    commitPromise(v)
    return
  }

  const overdueBy = (Date.now() - promiseAt) / 1000 - (promiseEta + overrunGraceS(promiseEta))
  if (overdueBy <= 0) {
    // Still within the promise: a large upward revision replaces it silently.
    if (v > promiseEta * REARM_FACTOR) commitPromise(v)
    return
  }
  // Overdue. Only a *fresh advance* may re-arm the promise, so a wedged run's
  // self-inflating estimate can't quietly paper over the miss it just made.
  if (advances.value > promiseAdvances && v > promiseEta * REARM_FACTOR) {
    commitPromise(v)
    return
  }
  overrunLatched.value = true
})

const overrun = computed(() => !props.complete && props.fraction < 1 && overrunLatched.value)

const etaText = computed(() => {
  if (props.complete || props.fraction >= 1) return null
  if (smoothedEta.value == null) return null
  if (overrun.value) return null
  // Coarse on purpose — the estimate does not justify second-level precision, and a
  // bucketed value stops the number twitching on every 250 ms tick.
  return tx(remainingMessage(smoothedEta.value))
})

// The bucketing above is not enough on its own: the eased estimate drifts across a
// bucket boundary continuously, so a run sitting near 4.5 minutes flips "4 minutes" /
// "5 minutes" every tick. Hold a shown value for at least this long before replacing
// it — the displayed number is then wrong by at most one bucket for a few seconds,
// which is far cheaper than a countdown that never stands still.
// The hold is against twitching between neighbouring buckets only: an estimate that has
// halved or doubled since it was shown is news, and replaces it at once (a held "20
// minutes" outlived a run that took 20 s).
const ETA_HOLD_MS = 15000
const ETA_NEWS_FACTOR = 2
const eta = ref(null)
let etaShownAt = 0
let etaShownSecs = 0

// Driven by the ticker as well as the estimate: a suppressed change must still land
// once the hold expires, and by then the candidate string may have stopped changing
// (so a watcher on the candidate alone would never fire again).
watch(
  () => [etaText.value, now.value],
  () => {
    const v = etaText.value
    // Appearing or disappearing is a state change, not a twitch — never delay it.
    if (v == null || eta.value == null) {
      if (v !== eta.value) {
        eta.value = v
        etaShownAt = Date.now()
        etaShownSecs = smoothedEta.value ?? 0
      }
      return
    }
    if (v === eta.value) return
    const secs = smoothedEta.value ?? 0
    const news = secs * ETA_NEWS_FACTOR < etaShownSecs || secs > etaShownSecs * ETA_NEWS_FACTOR
    if (!news && Date.now() - etaShownAt < ETA_HOLD_MS) return
    eta.value = v
    etaShownAt = Date.now()
    etaShownSecs = secs
  },
  { immediate: true },
)

onMounted(() => {
  startedAt.value = Date.now()
  now.value = startedAt.value
  phaseAt.value = startedAt.value
  ticker = setInterval(() => {
    now.value = Date.now()
  }, 250)
  watchHole()
  window.addEventListener('resize', measureHole)
})

onBeforeUnmount(() => {
  if (ticker) clearInterval(ticker)
  holeObserver?.disconnect()
  window.removeEventListener('resize', measureHole)
})
</script>

<template>
  <div class="overlay" :class="{ docked: !!hole }">
    <!-- Shrunk: a bar in the corner; a click opens the card again. -->
    <button
      v-if="minimized"
      class="run-pill"
      :style="cardStyle"
      :title="t('progress.restoreTitle')"
      :aria-label="t('progress.restore', { title: tx(title) })"
      @click="minimized = false"
    >
      <span class="pill-title">{{ tx(title) }}</span>
      <span class="pill-track">
        <span
          v-if="indeterminate && !complete"
          class="progress-fill indeterminate busy-motion"
          :class="{ cancelling }"
        ></span>
        <span v-else class="progress-fill" :class="{ cancelling, complete }" :style="{ width: pct + '%' }"></span>
      </span>
      <span class="pill-pct">{{ indeterminate && !complete ? '' : pct + '%' }}</span>
      <span v-if="eta" class="pill-eta">{{ eta }}</span>
    </button>
    <div
      v-else
      class="modal"
      :role="hole ? 'region' : 'dialog'"
      :aria-modal="hole ? null : 'true'"
      aria-labelledby="progress-title"
      :style="cardStyle"
    >
      <div class="card-head">
        <div id="progress-title" class="modal-title">{{ tx(title) }}</div>
        <button
          class="btn-minimize"
          :disabled="!canMinimize"
          :aria-label="t('progress.minimize')"
          :title="canMinimize ? t('progress.minimizeTitle') : t('progress.cantMinimize')"
          @click="minimized = true"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M3 12h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </button>
      </div>
      <div class="progress-row">
        <div class="progress-track">
          <div
            v-if="indeterminate && !complete"
            class="progress-fill indeterminate busy-motion"
            :class="{ cancelling }"
          ></div>
          <div v-else class="progress-fill" :class="{ cancelling, complete }" :style="{ width: pct + '%' }"></div>
        </div>
        <span class="progress-pct">{{ indeterminate && !complete ? '' : pct + '%' }}</span>
      </div>
      <!-- Sub-item bar: progress within the current image / depth map. -->
      <div v-if="hasSubProgress && !indeterminate && !complete" class="progress-track sub">
        <div class="progress-fill sub" :class="{ cancelling }" :style="{ width: subPct + '%' }"></div>
      </div>
      <!-- The phase label carries as much weight as the number: on a long dense run
           "Filtering depth maps (cross-view)" is more reassuring than "63%". -->
      <div v-if="label" class="progress-phase" :title="labelText">{{ labelText }}</div>
      <ol v-if="stepRows.length" class="steps" :aria-label="t('progress.steps')">
        <li v-for="s in stepRows" :key="s.id" class="step" :class="s.state" :title="stepTitle(s)">
          <span class="step-mark" aria-hidden="true">{{ stepMark(s) }}</span>
          <span class="step-label">{{ tx(s.label) }}</span>
          <template v-if="s.state === 'running' && showCount && !complete">
            <span class="step-count">{{ countText }}</span>
            <span class="step-track"><span class="step-fill" :style="{ width: stepPct + '%' }"></span></span>
          </template>
        </li>
      </ol>
      <div class="progress-sub">
        <span class="progress-count">
          <template v-if="showCount && !stepRows.length">{{ countText }} · </template>
          <span class="progress-time" :title="t('progress.elapsed')">⏱ {{ elapsed }}</span>
          <!-- The separator carries a literal &nbsp;: the whitespace between these two
               elements is a whitespace-only text node containing a newline, which Vue's
               whitespace: 'condense' removes outright, rendering "0:42· 4 minutes left".
               Same trap as countText above. -->
          <span v-if="eta" class="progress-time" :title="t('progress.eta')"
            >&nbsp;· {{ t('progress.left', { eta }) }}</span
          >
          <span v-else-if="overrun" class="progress-time" :title="t('progress.overrunTip')"
            >&nbsp;· {{ t('progress.overrun') }}</span
          >
        </span>
      </div>
      <div v-if="cancelable || logClosed" class="progress-actions">
        <button v-if="logClosed" class="btn-log" :title="t('progress.showLogTitle')" @click="emit('show-log')">
          {{ t('progress.showLog') }}
        </button>
        <button
          v-if="cancelable"
          class="btn-cancel"
          :disabled="cancelling"
          :title="cancelling ? t('progress.alreadyCancelling') : null"
          @click="emit('cancel')"
        >
          {{ cancelling ? t('progress.cancelling') : t('common.cancel') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 300;
}

.overlay.docked {
  background: transparent;
  pointer-events: none;
  display: block;
}

.overlay.docked .modal,
.overlay.docked .run-pill {
  position: fixed;
  pointer-events: auto;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
}

.card-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.card-head .modal-title {
  flex: 1;
  min-width: 0;
}
.btn-minimize {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin: -4px -6px -4px 0;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: none;
  color: var(--text-dim);
  cursor: pointer;
}
.btn-minimize:hover:not(:disabled) {
  background: var(--hover-bg);
  color: var(--text);
}
.btn-minimize:disabled {
  opacity: 0.4;
  cursor: default;
}

/* The shrunk card: one line in the corner, the whole of it a button. */
.run-pill {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 300px;
  max-width: 90vw;
  padding: 8px 12px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}
.run-pill:hover {
  border-color: var(--accent);
}
.pill-title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.pill-track {
  flex: 1 0 60px;
  height: 5px;
  background: var(--hover-bg);
  border-radius: 3px;
  overflow: hidden;
  display: block;
}
.pill-track .progress-fill {
  display: block;
}
.pill-pct,
.pill-eta {
  flex-shrink: 0;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}

.modal {
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 10px;
  width: 340px;
  max-width: 90vw;
  padding: 22px 24px 20px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.modal-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}

.progress-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.progress-track {
  flex: 1;
  height: 6px;
  background: var(--hover-bg);
  border-radius: 3px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--accent);
  border-radius: 3px;
  /* Ease-out rather than linear: the fill glides into each new value instead of
     stepping, which reads as faster for the same elapsed time. */
  transition: width 0.25s cubic-bezier(0.22, 1, 0.36, 1);
}

/* The closing 100%: slower and deliberate, so the run visibly lands. */
.progress-fill.complete {
  transition: width 0.3s ease-out;
}

/* A cancelled run is not progressing — stop pretending it is. */
.progress-fill.cancelling {
  background: var(--text-dim);
  transition: none;
}

/* No countable work: a shuttle instead of a determinate fill frozen at 0%. */
.progress-fill.indeterminate {
  width: 35%;
  transition: none;
  animation: progress-shuttle 1.4s ease-in-out infinite;
}

@keyframes progress-shuttle {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(286%);
  } /* 100/35 — travels the full track */
}

/* Sub-item bar: thinner and dimmer, so it reads as subordinate to the main one. */
.progress-track.sub {
  height: 3px;
  margin-top: -6px;
}

.progress-fill.sub {
  background: var(--accent);
  opacity: 0.45;
}

.steps {
  list-style: none;
  margin: 8px 0 4px;
  padding: 0;
  display: grid;
  gap: 3px;
  font-size: 12px;
}
.step {
  display: grid;
  grid-template-columns: 14px 1fr auto;
  column-gap: 6px;
  align-items: center;
  color: var(--text-dim);
}
.step.running {
  color: var(--text);
}
.step.skipped .step-label {
  text-decoration: line-through;
  opacity: 0.6;
}
.step-mark {
  text-align: center;
}
.step.done .step-mark {
  color: var(--accent);
}
.step-count {
  font-variant-numeric: tabular-nums;
}
.step-track {
  grid-column: 2 / -1;
  height: 3px;
  border-radius: 2px;
  background: var(--panel-border);
  overflow: hidden;
}
.step-fill {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width 0.2s;
}
.progress-phase {
  font-size: 12px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: -4px;
}

.progress-pct {
  font-size: 12px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
  width: 34px;
  text-align: right;
  flex-shrink: 0;
}

.progress-sub {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.progress-count {
  font-size: 12px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.progress-time {
  color: var(--text-dim);
  white-space: nowrap;
}

.progress-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.btn-log,
.btn-cancel {
  background: none;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text-dim);
  font: inherit;
  font-size: 12px;
  padding: 4px 14px;
  cursor: pointer;
}

.btn-log:hover,
.btn-cancel:hover:not(:disabled) {
  background: var(--hover-bg);
  color: var(--text);
}

.btn-cancel:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
