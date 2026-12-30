<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { useSensorsStore } from '../../../stores/useSensorsStore.js'
import { RESEAU_DEFAULTS } from '../../../core/defaults.user.js'
import { reseauLattice, pairReseauHalves } from '../../../core/sfm/reseauDetect.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import ModalShell from '../ui/ModalShell.vue'
import { showToast } from '../../../composables/useToasts.js'
import { t, txError } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'
import { checkNumberFields } from '../../../utils/numberFields.js'

// Tools ▸ Images ▾ ▸ Detect reseau (SAT-5): find the reseau crosses in every scan of a
// sensor (useImagesStore.detectReseauForSensor) and apply the 'reseau' calibration, so
// reconstruction corrects each scan by its own crosses (core/sfm/ingest.js). Frames
// scanned in two halves (`<frame>_a` / `_b`) are instead stitched into one image each
// through their crosses (useImagesStore.stitchReseauHalvesForSensor).
const emit = defineEmits(['close'])

const imagesStore = useImagesStore()
const sensorsStore = useSensorsStore()
const { sensors } = storeToRefs(sensorsStore)

// A reseau needs the scan pitch: the sensors that have one.
const candidates = computed(() => sensors.value.filter((s) => Number(s.pixelSize) > 0))
const sensorId = ref(candidates.value[0]?.id ?? null)
const sensor = computed(() => candidates.value.find((s) => s.id === sensorId.value) ?? null)
const sensorImages = computed(() => imagesStore.images.filter((img) => img.sensorId === sensorId.value))

const settings = reactive({ ...RESEAU_DEFAULTS, filmWidthMm: 0, filmHeightMm: 0 })
// Film size from the first scan × the pitch, whenever the sensor changes.
watch(
  sensor,
  (s) => {
    const img = sensorImages.value.find((i) => i.meta?.width > 0)
    const pitch = Number(s?.pixelSize) || 0
    settings.filmWidthMm = img ? Math.round(img.meta.width * pitch * 10) / 10 : 0
    settings.filmHeightMm = img ? Math.round(img.meta.height * pitch * 10) / 10 : 0
  },
  { immediate: true },
)
const filmSizeText = computed(() => t('reseau.filmSizeValue', { w: settings.filmWidthMm, h: settings.filmHeightMm }))
const crossCount = computed(() => reseauLattice(settings).length)

// Whole frames, or half-frame pairs (offered, and chosen, when the scans pair up).
const halfPairs = computed(() => pairReseauHalves(sensorImages.value))
const mode = ref('whole')
watch(
  halfPairs,
  (p) => {
    mode.value = p.length ? 'halves' : 'whole'
  },
  { immediate: true },
)
const removeHalves = ref(true)
// The grid's numbers, as their inputs' min attributes (a blank or 0 spacing has no lattice).
const numbers = computed(() =>
  checkNumberFields(settings, {
    spacingMm: { label: t('reseau.spacing'), min: 0.1 },
    filmWidthMm: { label: t('reseau.filmWidth'), min: 1, when: mode.value === 'whole' },
    filmHeightMm: { label: t('reseau.filmHeight'), min: 1, when: mode.value === 'whole' },
    armMm: { label: t('reseau.arm'), min: 0.05 },
    widthMm: { label: t('reseau.lineWidth'), min: 0.001 },
  }),
)
const pairResults = ref(null)

const busy = ref(false)
const progress = ref({ done: 0, total: 0, name: '' })
const results = ref(null)
let cancel = false
// A run left behind by a dialog that closed anyway (the project switched) stops.
onBeforeUnmount(() => {
  cancel = true
})

async function run() {
  if (mode.value === 'halves') return runHalves()
  if (!sensor.value || busy.value) return
  busy.value = true
  cancel = false
  results.value = null
  pairResults.value = null
  try {
    const { calibration, perImage, cancelled } = await imagesStore.detectReseauForSensor({
      sensor: sensor.value,
      settings: { ...settings },
      onProgress: (done, total, name) => {
        progress.value = { done, total, name }
      },
      shouldCancel: () => cancel,
    })
    results.value = perImage
    if (cancelled) return
    const usable = perImage.filter((r) => r.affineRmsUm != null).length
    if (usable && calibration) {
      sensorsStore.setFiducialCalibration(sensor.value.id, calibration)
      showToast(t('reseau.toast.applied'), {
        detail: t('reseau.toast.appliedDetail', { usable, n: perImage.length }),
      })
    } else {
      showToast(t('reseau.toast.none'), {
        detail: t('reseau.toast.noneDetail'),
        kind: 'error',
        ms: 6000,
      })
    }
  } catch (err) {
    showToast(t('reseau.toast.failed'), { detail: txError(err), kind: 'error', ms: 6000 })
  } finally {
    busy.value = false
  }
}

async function runHalves() {
  if (!sensor.value || busy.value) return
  busy.value = true
  cancel = false
  results.value = null
  pairResults.value = null
  try {
    const { pairs, stitched } = await imagesStore.stitchReseauHalvesForSensor({
      sensor: sensor.value,
      settings: { spacingMm: settings.spacingMm, armMm: settings.armMm, widthMm: settings.widthMm },
      removeHalves: removeHalves.value,
      onProgress: (done, total, name) => {
        progress.value = { done: Math.floor(done), total, name }
      },
      shouldCancel: () => cancel,
    })
    pairResults.value = pairs
    if (stitched.length) {
      showToast(t('reseau.toast.stitched', { n: stitched.length }), {
        detail: t('reseau.toast.stitchedDetail'),
      })
    } else {
      showToast(t('reseau.toast.noneStitched'), {
        detail: pairs[0]?.error ?? t('reseau.toast.seeLog'),
        kind: 'error',
        ms: 6000,
      })
    }
  } catch (err) {
    showToast(t('reseau.toast.stitchFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
  } finally {
    busy.value = false
  }
}

const um = (v) => (v == null ? '—' : t('reseau.um', { v }))
const busyTip = computed(() => (busy.value ? t('reseau.busy') : null))
const noPairsTip = computed(() => (halfPairs.value.length ? null : t('reseau.noPairs')))
const runReason = computed(() => {
  if (busy.value) return t('reseau.busy')
  if (!sensor.value) return t('reseau.reason.sensor')
  if (!sensorImages.value.length) return t('reseau.reason.noImages')
  if (!numbers.value.valid) return numbers.value.reason
  if (mode.value === 'whole' && !crossCount.value) return t('reseau.reason.noCrosses')
  return null
})
</script>

<template>
  <ModalShell :title="t('reseau.title')" width="560px" :dismissible="!busy" @close="emit('close')">
    <p v-if="!candidates.length" class="empty"><I18nText k="reseau.noSensor" /></p>
    <template v-else>
      <div class="grid">
        <label class="lbl" for="reseau-sensor"
          ><FieldHelp op="reseau" param="sensor">{{ t('reseau.sensor') }}</FieldHelp></label
        >
        <select
          id="reseau-sensor"
          v-model="sensorId"
          class="field-input field-select"
          :disabled="busy"
          :title="busyTip"
        >
          <option v-for="s in candidates" :key="s.id" :value="s.id">
            {{ t('reseau.sensorOption', { label: s.label, pitch: Number(s.pixelSize) }) }}
          </option>
        </select>

        <span class="lbl"
          ><FieldHelp op="reseau" param="mode">{{ t('reseau.mode') }}</FieldHelp></span
        >
        <span class="modes">
          <label :title="busyTip"
            ><input v-model="mode" type="radio" value="whole" :disabled="busy" :title="busyTip" />
            {{ t('reseau.whole') }}</label
          >
          <label :title="noPairsTip">
            <input
              v-model="mode"
              type="radio"
              value="halves"
              :disabled="busy || !halfPairs.length"
              :title="busyTip ?? noPairsTip"
            />
            {{ t('reseau.halves', { n: halfPairs.length }) }}
          </label>
        </span>

        <label class="lbl" for="reseau-spacing"
          ><FieldHelp
            op="reseau"
            param="spacingMm"
            :value="settings.spacingMm"
            :default-value="RESEAU_DEFAULTS.spacingMm"
            >{{ t('reseau.spacing') }}</FieldHelp
          ></label
        >
        <span
          ><input
            id="reseau-spacing"
            v-model.number="settings.spacingMm"
            :aria-invalid="numbers.bad.spacingMm"
            class="field-input short"
            type="number"
            min="0.1"
            step="0.5"
            :disabled="busy"
            :title="busyTip"
          />
          mm</span
        >

        <template v-if="mode === 'whole'">
          <label class="lbl" for="reseau-film-w"
            ><FieldHelp op="reseau" param="filmSize" :value="filmSizeText">{{ t('reseau.filmSize') }}</FieldHelp></label
          >
          <span>
            <input
              id="reseau-film-w"
              v-model.number="settings.filmWidthMm"
              :aria-invalid="numbers.bad.filmWidthMm"
              class="field-input short"
              type="number"
              min="1"
              step="1"
              :disabled="busy"
              :title="busyTip"
              :aria-label="t('reseau.filmWidth')"
            />
            ×
            <input
              v-model.number="settings.filmHeightMm"
              :aria-invalid="numbers.bad.filmHeightMm"
              class="field-input short"
              type="number"
              min="1"
              step="1"
              :disabled="busy"
              :title="busyTip"
              :aria-label="t('reseau.filmHeight')"
            />
            mm
          </span>
        </template>

        <label class="lbl" for="reseau-arm"
          ><FieldHelp op="reseau" param="armMm" :value="settings.armMm" :default-value="RESEAU_DEFAULTS.armMm">{{
            t('reseau.arm')
          }}</FieldHelp></label
        >
        <span
          ><input
            id="reseau-arm"
            v-model.number="settings.armMm"
            :aria-invalid="numbers.bad.armMm"
            class="field-input short"
            type="number"
            min="0.05"
            step="0.05"
            :disabled="busy"
            :title="busyTip"
          />
          mm</span
        >

        <label class="lbl" for="reseau-width"
          ><FieldHelp op="reseau" param="widthMm" :value="settings.widthMm" :default-value="RESEAU_DEFAULTS.widthMm">{{
            t('reseau.lineWidth')
          }}</FieldHelp></label
        >
        <span
          ><input
            id="reseau-width"
            v-model.number="settings.widthMm"
            :aria-invalid="numbers.bad.widthMm"
            class="field-input short"
            type="number"
            min="0.001"
            step="0.005"
            :disabled="busy"
            :title="busyTip"
          />
          mm</span
        >
      </div>
      <p v-if="mode === 'whole'" class="hint">
        {{ t('reseau.hintWhole', { crosses: crossCount, scans: sensorImages.length }) }}
      </p>
      <template v-else>
        <p class="hint">
          {{ t('reseau.hintHalves') }}
        </p>
        <label :title="busyTip" class="opt"
          ><input v-model="removeHalves" type="checkbox" :disabled="busy" :title="busyTip" />
          <FieldHelp op="reseau" param="removeHalves" :value="removeHalves" :default-value="true">{{
            t('reseau.removeHalves')
          }}</FieldHelp></label
        >
      </template>

      <div v-if="busy" class="status" role="status">
        {{
          t('reseau.status', {
            kind: mode === 'halves' ? 'frame' : 'scan',
            i: Math.min(progress.total, progress.done + 1),
            n: progress.total,
            hasName: progress.name ? 'yes' : 'no',
            name: progress.name,
          })
        }}
      </div>

      <table v-if="pairResults?.length" class="results">
        <thead>
          <tr>
            <th>{{ t('reseau.col.frame') }}</th>
            <th>{{ t('reseau.col.crosses') }}</th>
            <th>{{ t('reseau.col.lattice') }}</th>
            <th :title="t('reseau.col.sharedTip')">{{ t('reseau.col.shared') }}</th>
            <th :title="t('reseau.col.deformationPairTip')">{{ t('reseau.col.deformation') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in pairResults" :key="r.stem">
            <td>{{ r.stem }}</td>
            <td v-if="r.error" colspan="4" class="err">{{ r.error }}</td>
            <template v-else>
              <td>{{ t('reseau.sum', { a: r.crossesA, b: r.crossesB }) }}</td>
              <td>{{ t('reseau.grid', { columns: r.columns, rows: r.rows }) }}</td>
              <td :title="t('reseau.correlation', { ncc: r.ncc })">{{ r.shared }}</td>
              <td>{{ t('reseau.pairOf', { a: um(r.deformationUm[0]), b: um(r.deformationUm[1]) }) }}</td>
            </template>
          </tr>
        </tbody>
      </table>

      <table v-if="results?.length" class="results">
        <thead>
          <tr>
            <th>{{ t('reseau.col.scan') }}</th>
            <th>{{ t('reseau.col.crosses') }}</th>
            <th :title="t('reseau.col.deformationTip')">{{ t('reseau.col.deformation') }}</th>
            <th :title="t('reseau.col.leftTip')">{{ t('reseau.col.left') }}</th>
            <th>{{ t('reseau.col.outliers') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in results" :key="r.id">
            <td>{{ r.name }}</td>
            <td v-if="r.error" colspan="4" class="err">{{ r.error }}</td>
            <template v-else>
              <td>{{ t('reseau.found', { found: r.found, of: r.of }) }}</td>
              <td>{{ um(r.affineRmsUm) }}</td>
              <td>{{ um(r.rmsUm) }}</td>
              <td>{{ r.outliers ?? '—' }}</td>
            </template>
          </tr>
        </tbody>
      </table>
    </template>

    <template #footer>
      <button v-if="busy" class="btn" @click="cancel = true">{{ t('common.cancel') }}</button>
      <button v-else class="btn" @click="emit('close')">{{ t('common.close') }}</button>
      <button
        class="btn btn-primary"
        :disabled="busy || !sensor || !sensorImages.length || !numbers.valid || (mode === 'whole' && !crossCount)"
        :title="runReason"
        @click="run"
      >
        {{ mode === 'halves' ? t('reseau.stitch') : t('reseau.detect') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 12px;
  align-items: center;
  font-size: 12px;
}
.lbl {
  color: var(--text);
}
.short {
  width: 72px;
}
.modes {
  display: inline-flex;
  gap: 14px;
}
.modes label,
.opt {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}
.opt {
  margin-top: 8px;
}
.hint,
.status,
.empty {
  font-size: 12px;
  color: var(--text-dim);
  margin: 10px 0 0;
}
.results {
  width: 100%;
  margin-top: 12px;
  border-collapse: collapse;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.results th,
.results td {
  text-align: left;
  padding: 3px 6px;
  border-bottom: 1px solid var(--panel-border);
}
.results th {
  color: var(--text-dim);
  font-weight: 500;
}
.err {
  color: var(--danger, #d9534f);
}
</style>
