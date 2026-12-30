<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { closeUnlessDirty } from '../../../composables/useConfirmations.js'
import { ref, computed, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import WarnBox from '../ui/WarnBox.vue'
import GlossaryTerm from '../../glossary/GlossaryTerm.vue'
import { estimateBatchFiducialLayout, validateFiducialCalibration } from '../../../core/sfm/fiducialCalibration.js'
import { useSensorsStore } from '../../../stores/useSensorsStore.js'
import { nextMarkId, duplicateMarkIds } from '../../../utils/fiducialMarks.js'
import { t, uiLocale } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'

const props = defineProps({ sensor: { type: Object, required: true }, images: { type: Array, default: () => [] } })
const emit = defineEmits(['close', 'detect'])
const sensorsStore = useSensorsStore()
const old = props.sensor.fiducialCalibration
const source = ref(old?.method === 'batch' ? 'batch' : 'certificate'),
  transform = ref(old?.transform || 'affine')
const focalMm = ref(old?.focalMm ?? 0),
  ppxMm = ref(old?.ppxMm ?? 0),
  ppyMm = ref(old?.ppyMm ?? 0)
const scanPitchMm = ref(old?.scanPitchMm ?? 0.014),
  // A key under fiducialCalibrate.error, or ''.
  error = ref(''),
  report = ref(null)
const slots = computed(() =>
  [...new Set(props.images.flatMap((i) => (i.fiducialDetections || []).map((d) => d.slot)))].sort(),
)
const initialMarks = old?.marks || []
// Each row carries a stable `_row` key: the id is editable text, so keying on it
// remounted the row (and dropped focus) on every keystroke. draft() never copies it.
let rowSeq = 0
const keyed = (m) => ({ ...m, _row: ++rowSeq })
const marks = ref(
  (initialMarks.length ? initialMarks : slots.value.map((s, i) => ({ id: `F${i + 1}`, xMm: 0, yMm: 0 }))).map(keyed),
)
// An imported observation file that named certificate marks (F1…) left that id on
// its detections (`markId`); it is the best first guess for that slot's mark.
const markHint = (s) => {
  const id = props.images.flatMap((i) => i.fiducialDetections || []).find((d) => d.slot === s && d.markId)?.markId
  return marks.value.some((m) => m.id === id) ? id : undefined
}
const slotMap = ref(
  Object.fromEntries(slots.value.map((s, i) => [s, old?.slotMap?.[s] ?? markHint(s) ?? marks.value[i]?.id ?? ''])),
)
// A slot whose mark was renamed or removed falls back to the mark in its position;
// one the user set to "Not mapped" ('') stays unmapped.
watch(
  marks,
  () => {
    for (let i = 0; i < slots.value.length; i++) {
      const id = slotMap.value[slots.value[i]]
      if (id && !marks.value.some((m) => m.id === id)) slotMap.value[slots.value[i]] = marks.value[i]?.id ?? ''
    }
  },
  { deep: true },
)
const detectedImages = computed(() => props.images.filter((i) => (i.fiducialDetections?.length ?? 0) > 0))

// What the user typed, to ask before a close throws it away (applied, nothing is lost).
const inputs = () =>
  JSON.stringify([
    source.value,
    transform.value,
    focalMm.value,
    ppxMm.value,
    ppyMm.value,
    scanPitchMm.value,
    marks.value,
    slotMap.value,
  ])
const typed = inputs()
function close() {
  closeUnlessDirty(inputs() !== typed, () => emit('close'))
}

function draft() {
  if (source.value === 'batch') {
    const d = estimateBatchFiducialLayout(detectedImages.value, Number(scanPitchMm.value), {
      transform: transform.value,
      focalMm: Number(focalMm.value),
      ppxMm: Number(ppxMm.value),
      ppyMm: Number(ppyMm.value),
    })
    if (d) {
      marks.value = d.marks.map(keyed)
      slotMap.value = { ...d.slotMap }
    }
    return d
  }
  return {
    version: 1,
    method: 'certificate',
    transform: transform.value,
    allowReflection: false,
    slotMap: { ...slotMap.value },
    marks: marks.value
      .filter((m) => m.id && Number.isFinite(Number(m.xMm)) && Number.isFinite(Number(m.yMm)))
      .map((m) => ({ id: String(m.id), xMm: Number(m.xMm), yMm: Number(m.yMm) })),
    focalMm: Number(focalMm.value),
    ppxMm: Number(ppxMm.value),
    ppyMm: Number(ppyMm.value),
    scanPitchMm: null,
    fit: null,
  }
}
function validate() {
  error.value = ''
  const d = draft()
  if (!d) {
    error.value = 'batch'
    return null
  }
  if (!(d.focalMm > 0)) {
    error.value = 'focal'
    return null
  }
  const mapped = Object.values(d.slotMap).filter(Boolean)
  if (new Set(mapped).size !== mapped.length) {
    error.value = 'slots'
    return null
  }
  report.value = validateFiducialCalibration(detectedImages.value, d)
  return d
}
function apply() {
  const d = validate()
  if (!d) return
  if (!report.value.imageCount) {
    error.value = 'fit'
    return
  }
  d.fit = {
    imageCount: report.value.imageCount,
    rmsUm: report.value.rmsUm,
    p95Um: report.value.p95Um,
    calibratedAt: new Date().toISOString(),
  }
  sensorsStore.setFiducialCalibration(props.sensor.id, d)
  emit('close')
}
function addMark() {
  marks.value.push(keyed({ id: nextMarkId(marks.value), xMm: 0, yMm: 0 }))
}
// Two marks with one id make the slot mapping ambiguous: block Validate/Apply and say why.
const dupIds = computed(() => (source.value === 'certificate' ? duplicateMarkIds(marks.value) : []))
const blockReason = computed(() =>
  dupIds.value.length ? t('fiducialCalibrate.duplicate', { ids: dupIds.value, n: dupIds.value.length }) : '',
)
// Why Validate and Apply are greyed: the warning above's words, or the block reason.
const runReason = computed(() =>
  !detectedImages.value.length ? t('fiducialCalibrate.noDetectionsTitle') : blockReason.value || null,
)
const um = (v) =>
  v == null ? '—' : v.toLocaleString(uiLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
</script>

<template>
  <ModalShell :title="t('fiducialCalibrate.title')" @close="close">
    <WarnBox v-if="!detectedImages.length"
      ><I18nText k="fiducialCalibrate.noDetections"
        ><template #detect="{ text }"
          ><button class="link-btn" @click="emit('detect')">{{ text }}</button></template
        ></I18nText
      ></WarnBox
    >
    <SettingsGroup :title="t('fiducialCalibrate.source')">
      <SettingsField :label="t('fiducialCalibrate.method.label')" label-for="calMethod"
        ><select id="calMethod" v-model="source" class="field-select">
          <option value="certificate">{{ t('fiducialCalibrate.method.certificate') }}</option>
          <option value="batch">{{ t('fiducialCalibrate.method.batch') }}</option>
        </select></SettingsField
      >
      <SettingsField
        :label="t('fiducialCalibrate.transform.label')"
        label-for="calTransform"
        :hint="t('fiducialCalibrate.transform.hint')"
        ><select id="calTransform" v-model="transform" class="field-select">
          <option value="conformal">{{ t('fiducialCalibrate.transform.conformal') }}</option>
          <option value="affine">{{ t('fiducialCalibrate.transform.affine') }}</option>
          <option value="projective">{{ t('fiducialCalibrate.transform.projective') }}</option>
        </select></SettingsField
      >
      <SettingsField
        v-if="source === 'batch'"
        :label="t('fiducialCalibrate.scanPitch.label')"
        label-for="scanPitch"
        unit="mm/px"
        :hint="t('fiducialCalibrate.scanPitch.hint')"
        ><input id="scanPitch" v-model.number="scanPitchMm" type="number" step="any" min="0" class="field-input"
      /></SettingsField>
    </SettingsGroup>
    <SettingsGroup :title="t('fiducialCalibrate.camera')">
      <SettingsField label-for="calFocal" unit="mm"
        ><template #label
          ><GlossaryTerm id="focal-length">{{ t('fiducialCalibrate.focal') }}</GlossaryTerm></template
        ><input id="calFocal" v-model.number="focalMm" type="number" step="any" class="field-input"
      /></SettingsField>
      <SettingsField label-for="calPpx" unit="mm"
        ><template #label
          ><GlossaryTerm id="principal-point">{{ t('fiducialCalibrate.principal') }}</GlossaryTerm> X</template
        ><input id="calPpx" v-model.number="ppxMm" type="number" step="any" class="field-input"
      /></SettingsField>
      <SettingsField label-for="calPpy" unit="mm"
        ><template #label
          ><GlossaryTerm id="principal-point">{{ t('fiducialCalibrate.principal') }}</GlossaryTerm> Y</template
        ><input id="calPpy" v-model.number="ppyMm" type="number" step="any" class="field-input"
      /></SettingsField>
    </SettingsGroup>
    <SettingsGroup v-if="source === 'certificate'" :title="t('fiducialCalibrate.marksGroup')">
      <table class="cal-table">
        <thead>
          <tr>
            <th>{{ t('fiducialCalibrate.certificateMark') }}</th>
            <th>{{ t('fiducialCalibrate.xMm') }}</th>
            <th>{{ t('fiducialCalibrate.yMm') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in marks" :key="m._row">
            <td><input v-model="m.id" :aria-invalid="dupIds.includes(String(m.id))" class="field-input" /></td>
            <td><input v-model.number="m.xMm" type="number" step="any" class="field-input" /></td>
            <td><input v-model.number="m.yMm" type="number" step="any" class="field-input" /></td>
          </tr>
        </tbody>
      </table>
      <button class="btn" @click="addMark">{{ t('fiducialCalibrate.addMark') }}</button>
      <table class="cal-table cal-map">
        <thead>
          <tr>
            <th>{{ t('fiducialCalibrate.rasterSlot') }}</th>
            <th>{{ t('fiducialCalibrate.certificateMark') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="slot in slots" :key="slot">
            <td>{{ slot }}</td>
            <td>
              <select v-model="slotMap[slot]" class="field-select">
                <option value="">{{ t('fiducialCalibrate.notMapped') }}</option>
                <option v-for="m in marks" :key="m._row" :value="m.id">{{ m.id }}</option>
              </select>
            </td>
          </tr>
        </tbody>
      </table>
    </SettingsGroup>
    <WarnBox v-if="blockReason">{{ blockReason }}</WarnBox>
    <WarnBox v-if="error">{{ t(`fiducialCalibrate.error.${error}`) }}</WarnBox>
    <SettingsGroup v-if="report" :title="t('fiducialCalibrate.validation')"
      ><p class="cal-hint">
        {{
          t('fiducialCalibrate.report', {
            n: report.imageCount,
            failed: report.failed,
            rms: um(report.rmsUm),
            p95: um(report.p95Um),
          })
        }}
      </p></SettingsGroup
    >
    <template #footer
      ><button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button
      ><button class="btn" :disabled="!detectedImages.length || !!blockReason" :title="runReason" @click="validate">
        {{ t('fiducialCalibrate.validate') }}</button
      ><button
        class="btn btn-primary"
        :disabled="!detectedImages.length || !!blockReason"
        :title="runReason"
        @click="apply"
      >
        {{ t('fiducialCalibrate.apply') }}
      </button></template
    >
  </ModalShell>
</template>
<style scoped>
.cal-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}
.cal-table th,
.cal-table td {
  padding: 4px;
  border-bottom: 1px solid var(--panel-border);
  text-align: left;
}
.cal-map {
  margin-top: 10px;
}
.cal-hint {
  color: var(--text-dim);
  font-size: 11px;
}
.link-btn {
  border: 0;
  background: none;
  color: var(--accent);
  cursor: pointer;
  padding: 0;
}
</style>
