<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { useSensorsStore } from '../../../stores/useSensorsStore.js'
import { PANORAMIC_DEFAULTS } from '../../../core/defaults.user.js'
import { panoramicSegments } from '../../../core/sfm/panoramic.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import SettingsField from '../ui/SettingsField.vue'
import { panoramicEffects } from '../../../core/stepEffects/panoramic.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { showToast } from '../../../composables/useToasts.js'
import { t, txError } from '../../../composables/useI18n.js'
import { holdDialogRun } from '../../../composables/useDialogBusy.js'
import { msg } from '../../../core/i18n/msg.js'

// Tools ▸ Images ▾ ▸ Split panoramic strips (plan-satellite ▸ group 2): every scan of a
// panoramic (optical-bar) sensor cut into segments, each an exact pinhole image of the
// film's cylinder (useImagesStore.splitPanoramicForSensor, core/sfm/panoramic.js), so
// reconstruction can treat them as frame cameras.
const emit = defineEmits(['close'])

const imagesStore = useImagesStore()
const sensorsStore = useSensorsStore()
const { sensors } = storeToRefs(sensorsStore)

const focalMmOf = (s) =>
  s.focalUnit === 'mm' && Number(s.focal) > 0 ? Number(s.focal) : (s.fiducialCalibration?.focalMm ?? 0)
// A split needs the scan pitch and the focal length in mm.
const candidates = computed(() =>
  sensors.value.filter((s) => Number(s.pixelSize) > 0 && focalMmOf(s) > 0 && !s.panoramicSegments),
)
// The longest scans first: a panoramic sensor's strips are far longer than they are high.
const aspectOf = (s) => {
  const img = imagesStore.images.find((i) => i.sensorId === s.id && i.meta?.width > 0)
  return img ? Math.max(img.meta.width, img.meta.height) / Math.min(img.meta.width, img.meta.height) : 0
}
const sensorId = ref([...candidates.value].sort((a, b) => aspectOf(b) - aspectOf(a))[0]?.id ?? null)
const sensor = computed(() => candidates.value.find((s) => s.id === sensorId.value) ?? null)
const strips = computed(() => imagesStore.images.filter((img) => img.sensorId === sensorId.value))

const settings = reactive({ ...PANORAMIC_DEFAULTS })

// What the first strip becomes, for the line under the fields.
const preview = computed(() => {
  const s = sensor.value,
    img = strips.value.find((i) => i.meta?.width > 0)
  if (!s || !img) return null
  try {
    const layout = panoramicSegments(
      { width: img.meta.width, height: img.meta.height, pitchMm: Number(s.pixelSize), focalMm: focalMmOf(s) },
      { segments: settings.segments, overlap: settings.overlapPct / 100 },
    )
    const seg = layout.segments[0]
    return {
      n: layout.segments.length,
      w: seg.width,
      h: seg.height,
      scanDeg: (layout.scanRad * 180) / Math.PI,
      segDeg: (2 * seg.halfRad * 180) / Math.PI,
      aspect: layout.length / layout.across,
    }
  } catch {
    return null
  }
})

// What each step does (core/stepEffects/panoramic.js).
const effects = computed(() => panoramicEffects(settings, { strips: strips.value.length, preview: preview.value }))
const numbers = computed(() =>
  checkNumberFields(settings, {
    segments: { label: t('panoramic.segments'), min: 0, integer: true },
    overlapPct: { label: t('panoramic.overlap'), min: 0, max: 50 },
  }),
)

const busy = ref(false)
const progress = ref({ done: 0, total: 0, name: '' })
const results = ref(null)
let cancel = false
// Closing is held while a split runs (Cancel stops it); a dialog closed anyway (the
// project switched) stops its split, so nothing is added or removed behind it.
onBeforeUnmount(() => {
  cancel = true
})

async function run() {
  if (!sensor.value || busy.value) return
  busy.value = true
  cancel = false
  results.value = null
  // The dialog's own run: the app is busy until it ends (useDialogBusy.js).
  const release = holdDialogRun(msg('panoramic.title'))
  try {
    const { strips: rows, images } = await imagesStore.splitPanoramicForSensor({
      sensor: sensor.value,
      settings: { segments: settings.segments, overlapPct: settings.overlapPct },
      removeStrips: settings.removeStrips,
      onProgress: (done, total, name) => {
        progress.value = { done: Math.floor(done), total, name }
      },
      shouldCancel: () => cancel,
    })
    results.value = rows
    if (images.length) {
      showToast(t('panoramic.toast.split', { n: images.length }), {
        detail: t('panoramic.toast.next'),
      })
    } else {
      showToast(t('panoramic.toast.none'), {
        detail: rows[0]?.error ?? t('panoramic.toast.seeLog'),
        kind: 'error',
        ms: 6000,
      })
    }
  } catch (err) {
    showToast(t('panoramic.toast.failed'), { detail: txError(err), kind: 'error', ms: 6000 })
  } finally {
    release()
    busy.value = false
  }
}
const busyTip = computed(() => (busy.value ? t('panoramic.wait') : null))
const runReason = computed(() => {
  if (busy.value) return t('panoramic.wait')
  if (!sensor.value) return t('panoramic.chooseGroup')
  if (!strips.value.length) return t('panoramic.noImages')
  return numbers.value.reason || null
})
</script>

<template>
  <ModalShell :title="t('panoramic.title')" width="540px" :dismissible="!busy" @close="emit('close')">
    <p v-if="!candidates.length" class="empty">{{ t('panoramic.noSensor') }}</p>
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SettingsField label-for="pan-sensor">
          <template #label
            ><FieldHelp op="panoramic" param="sensor">{{ t('panoramic.sensor') }}</FieldHelp></template
          >
          <select id="pan-sensor" v-model="sensorId" class="field-input field-select" :disabled="busy" :title="busyTip">
            <option v-for="s in candidates" :key="s.id" :value="s.id">
              {{ t('panoramic.sensorOption', { label: s.label, focal: focalMmOf(s), pitch: Number(s.pixelSize) }) }}
            </option>
          </select>
        </SettingsField>
      </SettingsGroup>

      <SettingsStep step="1" :title="t('panoramic.step.split')" :effect="effects.split">
        <SettingsField label-for="pan-segments" :unit="t('panoramic.autoUnit')">
          <template #label
            ><FieldHelp
              op="panoramic"
              param="segments"
              :value="settings.segments || 'Auto'"
              :default-value="PANORAMIC_DEFAULTS.segments || 'Auto'"
              >{{ t('panoramic.segments') }}</FieldHelp
            ></template
          >
          <input
            id="pan-segments"
            v-model.number="settings.segments"
            class="field-input short"
            type="number"
            min="0"
            step="1"
            :disabled="busy"
            :title="busyTip"
          />
        </SettingsField>
        <SettingsField label-for="pan-overlap" unit="%">
          <template #label
            ><FieldHelp
              op="panoramic"
              param="overlapPct"
              :value="settings.overlapPct"
              :default-value="PANORAMIC_DEFAULTS.overlapPct"
              >{{ t('panoramic.overlap') }}</FieldHelp
            ></template
          >
          <input
            id="pan-overlap"
            v-model.number="settings.overlapPct"
            class="field-input short"
            type="number"
            min="0"
            max="50"
            step="5"
            :disabled="busy"
            :title="busyTip"
          />
        </SettingsField>
      </SettingsStep>

      <SettingsStep step="2" :title="t('panoramic.step.remove')" :effect="effects.remove">
        <label :title="busyTip" class="opt"
          ><input v-model="settings.removeStrips" type="checkbox" :disabled="busy" :title="busyTip" />
          <FieldHelp
            op="panoramic"
            param="removeStrips"
            :value="settings.removeStrips"
            :default-value="PANORAMIC_DEFAULTS.removeStrips"
            >{{ t('panoramic.removeStrips') }}</FieldHelp
          ></label
        >
      </SettingsStep>

      <div v-if="busy" class="status" role="status">
        {{
          t('panoramic.progress', {
            done: Math.min(progress.total, progress.done + 1),
            total: progress.total,
            name: progress.name || 'none',
          })
        }}
      </div>

      <table v-if="results?.length" class="results">
        <thead>
          <tr>
            <th>{{ t('panoramic.column.strip') }}</th>
            <th>{{ t('panoramic.column.scan') }}</th>
            <th>{{ t('panoramic.column.segments') }}</th>
            <th>{{ t('panoramic.column.marks') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in results" :key="r.name">
            <td>{{ r.name }}</td>
            <td v-if="r.error" colspan="3" class="err">{{ r.error }}</td>
            <template v-else>
              <td>{{ t('panoramic.scanDeg', { deg: r.scanDeg }) }}</td>
              <td>{{ t('panoramic.segmentsOf', { n: r.segments, w: r.size[0], h: r.size[1] }) }}</td>
              <td>{{ r.marks }}</td>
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
        :disabled="busy || !sensor || !strips.length || !numbers.valid"
        :title="runReason"
        @click="run"
      >
        {{ t('panoramic.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.short {
  width: 72px;
}
.opt {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  margin-top: 8px;
}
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
