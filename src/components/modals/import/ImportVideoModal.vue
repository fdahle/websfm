<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import AdvancedDisclosure from '../ui/AdvancedDisclosure.vue'
import WarnBox from '../ui/WarnBox.vue'
import { VIDEO_IMPORT_DEFAULTS } from '../../../core/defaults.user.js'
import { analysisTimes, intervalTimes, relativeSharpness, selectKeyframes } from '../../../core/io/videoFrames.js'
import { openVideoSource, analyzeVideo } from '../../../utils/videoSource.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { useLog } from '../../../composables/useLog.js'
import { t, txError } from '../../../composables/useI18n.js'

// Import ▸ Video: choose which frames of a video become images. The video is opened
// here to read its size, length and frame rate; the automatic mode also scans it
// (a few samples a second: sharpness + how far the view moved) so the dialog can say
// how many frames it will extract before anything is written. Changing the overlap,
// cap or blur gate re-plans from that scan instantly. Extract hands the planned
// times to the importer (useImportRouting ▸ onVideoImport), which re-reads only
// those frames at full size.
const props = defineProps({ file: { type: Object, required: true } })
const emit = defineEmits(['close', 'run'])
const { log } = useLog()

const settings = ref({ ...VIDEO_IMPORT_DEFAULTS })
const modes = computed(() => [
  { id: 'auto', label: t('importVideo.mode.auto') },
  { id: 'interval', label: t('importVideo.mode.interval') },
])
const units = computed(() => [
  { id: 'seconds', label: t('importVideo.unit.seconds') },
  { id: 'frames', label: t('importVideo.unit.frames') },
])
const formats = computed(() => [
  { id: 'jpeg', label: t('importVideo.format.jpeg') },
  { id: 'png', label: t('importVideo.format.png') },
])

const info = ref(null) // { duration, width, height, fps }
const openError = ref('')
let source = null

// ── Analysis (automatic mode) ─────────────────────────────────────────────────
const samples = shallowRef(null)
const analysing = ref(false)
const analysed = ref({ done: 0, total: 0 })
const analysisError = ref('')
let cancelAnalysis = false

// The analysis' record: what was scanned, how far the view travelled, what the tracker lost.
function logAnalysis(result, step, secs, fast, lost) {
  const travel = result.at(-1)?.travel.toFixed(2) ?? 0
  log(
    `Video analysis: ${props.file.name} — ${result.length.toLocaleString('en')} samples every ${step.toFixed(3)} s in ${secs} s; travel ${travel} frame widths; ${fast.toLocaleString('en')} moving faster than the tracker follows, ${lost.toLocaleString('en')} cut or lost`,
    'info',
    'Import',
  )
}

async function analyse() {
  if (!source || analysing.value) return
  analysing.value = true
  analysisError.value = ''
  cancelAnalysis = false
  const { step, times } = analysisTimes(info.value.duration, info.value.fps)
  analysed.value = { done: 0, total: times.length }
  const t0 = performance.now()
  try {
    const result = await analyzeVideo(source, times, {
      onProgress: (done, total) => {
        analysed.value = { done, total }
      },
      shouldCancel: () => cancelAnalysis,
    })
    if (result) {
      samples.value = result
      const fast = result.filter((s) => s.fast).length,
        lost = result.filter((s) => s.lost).length
      logAnalysis(result, step, ((performance.now() - t0) / 1000).toFixed(1), fast, lost)
    }
  } catch (err) {
    analysisError.value = txError(err)
  } finally {
    analysing.value = false
  }
}

function stopAnalysis() {
  cancelAnalysis = true
}

onMounted(async () => {
  try {
    source = await openVideoSource(props.file)
    info.value = { duration: source.duration, width: source.width, height: source.height, fps: source.fps }
    log(
      `Video: ${props.file.name} — ${source.width}×${source.height}, ${source.duration.toFixed(2)} s, ${source.fps ? `${source.fps} fps` : `frame rate unknown (this browser does not report presented frames)`}`,
      'info',
      'Import',
    )
    if (settings.value.mode === 'auto') analyse()
  } catch (err) {
    openError.value = txError(err)
    log(`Video import: ${props.file.name} — ${openError.value}`, 'error', 'Import')
  }
})
onBeforeUnmount(() => {
  cancelAnalysis = true
  source?.close()
  source = null
})
watch(
  () => settings.value.mode,
  (m) => {
    if (m === 'auto' && !samples.value) analyse()
  },
)

// ── Plan ──────────────────────────────────────────────────────────────────────
const numbers = computed(() => {
  const s = settings.value,
    auto = s.mode === 'auto'
  return checkNumberFields(s, {
    every: {
      label: t('importVideo.field.every'),
      min: s.unit === 'frames' ? 1 : 0.01,
      max: 3600,
      integer: s.unit === 'frames',
      when: !auto,
    },
    overlap: { label: t('importVideo.field.overlap'), min: 0, max: 99, when: auto },
    maxFrames: { label: t('importVideo.field.maxFrames'), min: 2, max: 5000, integer: true, when: auto },
    minSharpness: { label: t('importVideo.field.minSharpness'), min: 0, max: 1, when: auto },
    jpegQuality: { label: t('importVideo.field.jpegQuality'), min: 0.5, max: 1, when: s.format === 'jpeg' },
    maxDim: { label: t('importVideo.field.maxDim'), min: 0, max: 16384, integer: true },
  })
})

const selection = computed(() => {
  const s = settings.value
  if (s.mode !== 'auto' || !samples.value || !numbers.value.valid) return null
  return selectKeyframes(samples.value, { overlap: s.overlap, maxFrames: s.maxFrames, minSharpness: s.minSharpness })
})
const times = computed(() => {
  if (!info.value || !numbers.value.valid) return []
  const s = settings.value
  if (s.mode === 'auto') return selection.value?.times ?? []
  return intervalTimes(info.value.duration, { every: s.every, unit: s.unit, fps: info.value.fps })
})

const fmtTime = (secs) => {
  const m = Math.floor(secs / 60),
    sec = secs - 60 * m
  return m
    ? t('importVideo.minutes', { m, s: sec.toFixed(0).padStart(2, '0') })
    : t('importVideo.seconds', { s: Math.round(sec * 10) / 10 })
}
const infoLine = computed(() => {
  const i = info.value
  if (!i) return ''
  return t('importVideo.info', { w: i.width, h: i.height, time: fmtTime(i.duration), fps: i.fps || 'none' })
})
const planLine = computed(() => {
  if (!info.value) return ''
  const n = times.value.length
  if (settings.value.mode === 'auto') {
    if (analysing.value) return t('importVideo.scanning', analysed.value)
    const sel = selection.value
    if (!sel) return samples.value ? '' : t('importVideo.scanFirst')
    const capped = sel.overlap < settings.value.overlap
    return t('importVideo.planAuto', {
      n,
      capped: capped ? 'yes' : 'no',
      overlap: capped ? sel.overlap : settings.value.overlap,
      max: settings.value.maxFrames,
    })
  }
  return t('importVideo.planInterval', { n, avg: info.value.duration / Math.max(1, n) })
})
const notes = computed(() => {
  const sel = selection.value
  if (!sel || !samples.value) return []
  const out = []
  const share = sel.blurry / samples.value.length
  if (sel.blurry) out.push(t('importVideo.note.blurry', { pct: Math.round(share * 100) }))
  if (sel.blurryKept) out.push(t('importVideo.note.blurryKept', { n: sel.blurryKept }))
  if (sel.gaps) out.push(t('importVideo.note.gaps', { n: sel.gaps }))
  if (sel.travel < 0.3 && times.value.length < 5) out.push(t('importVideo.note.still'))
  return out
})
const tooMany = computed(() => times.value.length > 1000)

// A strip under the plan: travel over time (the line), blurry moments (red dots)
// and the planned frames (ticks).
const strip = computed(() => {
  const d = info.value?.duration
  if (!d) return null
  const W = 600,
    H = 44
  const x = (t) => (t / d) * W
  const ticks = times.value.map(x)
  if (settings.value.mode !== 'auto' || !samples.value) return { W, H, ticks, line: '', blur: [] }
  const total = samples.value.at(-1).travel || 1
  const line = samples.value
    .map((s) => `${x(s.t).toFixed(1)},${(H - 4 - (s.travel / total) * (H - 10)).toFixed(1)}`)
    .join(' ')
  const blur = []
  relativeSharpness(samples.value.map((s) => s.sharpness)).forEach((r, i) => {
    if (r < settings.value.minSharpness) blur.push(x(samples.value[i].t))
  })
  return { W, H, ticks, line, blur }
})

// A running scan only holds back the automatic plan; a fixed interval needs none.
const scanBlocks = computed(() => analysing.value && settings.value.mode === 'auto')
const canRun = computed(() => !!info.value && numbers.value.valid && times.value.length > 0 && !scanBlocks.value)
const runTitle = computed(() => {
  if (!info.value) return openError.value || t('importVideo.opening')
  if (!numbers.value.valid) return numbers.value.reason
  if (scanBlocks.value) return t('importVideo.waitScan')
  if (!times.value.length) return t('importVideo.noFrames')
  return ''
})

function run() {
  if (!canRun.value) return
  stopAnalysis()
  const s = settings.value
  emit('run', {
    file: props.file,
    times: [...times.value],
    duration: info.value.duration,
    fps: info.value.fps,
    settings: { ...s },
  })
}
</script>

<template>
  <ModalShell :title="t('importVideo.title')" width="560px" @close="emit('close')">
    <div class="filename">{{ file.name }}</div>
    <div v-if="info" class="field-hint">{{ infoLine }}</div>
    <WarnBox v-if="openError">{{ t('importVideo.cannotRead', { error: openError }) }}</WarnBox>
    <div v-else-if="!info" class="field-hint">{{ t('importVideo.opening') }}</div>

    <template v-if="info">
      <SettingsGroup :title="t('importVideo.frames')">
        <SettingsField :hint="settings.mode === 'auto' ? t('importVideo.hint.auto') : t('importVideo.hint.interval')">
          <template #label
            ><FieldHelp op="video-import" param="mode">{{ t('importVideo.field.mode') }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.mode" :options="modes" />
        </SettingsField>

        <template v-if="settings.mode === 'interval'">
          <SettingsField label-for="vid-every" :hint="t('importVideo.hint.every')">
            <template #label
              ><FieldHelp
                op="video-import"
                param="every"
                :value="settings.every"
                :default-value="VIDEO_IMPORT_DEFAULTS.every"
                >{{ t('importVideo.field.every') }}</FieldHelp
              ></template
            >
            <div class="input-row">
              <input
                id="vid-every"
                v-model.number="settings.every"
                :aria-invalid="numbers.bad.every"
                type="number"
                :min="settings.unit === 'frames' ? 1 : 0.01"
                max="3600"
                :step="settings.unit === 'frames' ? 1 : 0.1"
                class="field-input short"
              />
              <SegmentedControl v-model="settings.unit" :options="units" />
            </div>
            <span v-if="settings.unit === 'frames' && !info.fps" class="field-hint">{{
              t('importVideo.fpsUnknown')
            }}</span>
          </SettingsField>
        </template>

        <template v-else>
          <SettingsField label-for="vid-overlap" unit="%" :hint="t('importVideo.hint.overlap')">
            <template #label
              ><FieldHelp
                op="video-import"
                param="overlap"
                :value="settings.overlap"
                :default-value="VIDEO_IMPORT_DEFAULTS.overlap"
                >{{ t('importVideo.field.overlap') }}</FieldHelp
              ></template
            >
            <input
              id="vid-overlap"
              v-model.number="settings.overlap"
              :aria-invalid="numbers.bad.overlap"
              type="number"
              min="0"
              max="99"
              step="5"
              class="field-input short"
            />
          </SettingsField>
          <SettingsField label-for="vid-max" :hint="t('importVideo.hint.maxFrames')">
            <template #label
              ><FieldHelp
                op="video-import"
                param="maxFrames"
                :value="settings.maxFrames"
                :default-value="VIDEO_IMPORT_DEFAULTS.maxFrames"
                >{{ t('importVideo.field.maxFrames') }}</FieldHelp
              ></template
            >
            <input
              id="vid-max"
              v-model.number="settings.maxFrames"
              :aria-invalid="numbers.bad.maxFrames"
              type="number"
              min="2"
              max="5000"
              step="10"
              class="field-input short"
            />
          </SettingsField>
          <SettingsField
            label-for="vid-sharp"
            :unit="t('importVideo.sharpUnit')"
            :hint="t('importVideo.hint.minSharpness')"
          >
            <template #label
              ><FieldHelp
                op="video-import"
                param="minSharpness"
                :value="settings.minSharpness"
                :default-value="VIDEO_IMPORT_DEFAULTS.minSharpness"
                >{{ t('importVideo.field.minSharpness') }}</FieldHelp
              ></template
            >
            <input
              id="vid-sharp"
              v-model.number="settings.minSharpness"
              :aria-invalid="numbers.bad.minSharpness"
              type="number"
              min="0"
              max="1"
              step="0.05"
              class="field-input short"
            />
          </SettingsField>
        </template>
      </SettingsGroup>

      <div class="plan" data-testid="video-plan">
        <div class="plan-line">
          <span>{{ planLine }}</span>
          <button v-if="analysing" type="button" class="link-btn" @click="stopAnalysis">
            {{ t('importVideo.stopScan') }}
          </button>
          <button v-else-if="settings.mode === 'auto' && !samples" type="button" class="link-btn" @click="analyse">
            {{ t('importVideo.scan') }}
          </button>
        </div>
        <div v-if="analysing" class="bar">
          <div class="bar-fill" :style="{ width: `${(100 * analysed.done) / Math.max(1, analysed.total)}%` }" />
        </div>
        <svg
          v-if="strip && !analysing"
          class="strip"
          :viewBox="`0 0 ${strip.W} ${strip.H}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline v-if="strip.line" :points="strip.line" class="strip-line" />
          <circle v-for="(bx, i) in strip.blur" :key="`b${i}`" :cx="bx" :cy="strip.H - 3" r="1.6" class="strip-blur" />
          <line v-for="(tx, i) in strip.ticks" :key="`t${i}`" :x1="tx" :x2="tx" y1="0" y2="10" class="strip-tick" />
        </svg>
        <ul v-if="notes.length" class="notes">
          <li v-for="(n, i) in notes" :key="i">{{ n }}</li>
        </ul>
        <WarnBox v-if="analysisError">{{ t('importVideo.scanStopped', { error: analysisError }) }}</WarnBox>
        <WarnBox v-if="tooMany">
          {{ t('importVideo.tooMany', { n: times.length }) }}
        </WarnBox>
      </div>

      <AdvancedDisclosure :label="t('importVideo.output')">
        <SettingsField :hint="t('importVideo.hint.format')">
          <template #label
            ><FieldHelp op="video-import" param="format">{{ t('importVideo.field.format') }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.format" :options="formats" />
        </SettingsField>
        <SettingsField v-if="settings.format === 'jpeg'" label-for="vid-q">
          <template #label
            ><FieldHelp
              op="video-import"
              param="jpegQuality"
              :value="settings.jpegQuality"
              :default-value="VIDEO_IMPORT_DEFAULTS.jpegQuality"
              >{{ t('importVideo.field.jpegQuality') }}</FieldHelp
            ></template
          >
          <input
            id="vid-q"
            v-model.number="settings.jpegQuality"
            :aria-invalid="numbers.bad.jpegQuality"
            type="number"
            min="0.5"
            max="1"
            step="0.01"
            class="field-input short"
          />
        </SettingsField>
        <SettingsField label-for="vid-dim" unit="px" :hint="t('importVideo.hint.maxDim')">
          <template #label
            ><FieldHelp
              op="video-import"
              param="maxDim"
              :value="settings.maxDim"
              :default-value="VIDEO_IMPORT_DEFAULTS.maxDim"
              >{{ t('importVideo.field.maxDim') }}</FieldHelp
            ></template
          >
          <input
            id="vid-dim"
            v-model.number="settings.maxDim"
            :aria-invalid="numbers.bad.maxDim"
            type="number"
            min="0"
            max="16384"
            step="64"
            class="field-input short"
          />
        </SettingsField>
      </AdvancedDisclosure>
    </template>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!canRun" :title="runTitle" @click="run">
        {{ times.length ? t('importVideo.extractN', { n: times.length }) : t('importVideo.extract') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.filename {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  word-break: break-all;
}
.input-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.plan {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.plan-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: var(--text);
}
.link-btn {
  background: none;
  border: none;
  padding: 0;
  color: var(--accent);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}
.bar {
  height: 4px;
  border-radius: 2px;
  background: var(--panel-border);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.15s;
}
.strip {
  width: 100%;
  height: 44px;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
}
.strip-line {
  fill: none;
  stroke: var(--text-dim);
  stroke-width: 1.2;
  vector-effect: non-scaling-stroke;
}
.strip-tick {
  stroke: var(--accent);
  stroke-width: 1.2;
  vector-effect: non-scaling-stroke;
}
.strip-blur {
  fill: var(--danger);
}
.notes {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--text-dim);
}
</style>
