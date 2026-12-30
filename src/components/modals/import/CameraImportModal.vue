<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch } from 'vue'
import CrsPicker from '../../controls/CrsPicker.vue'
import ModalShell from '../ui/ModalShell.vue'
import ColumnMappingTable from '../ui/ColumnMappingTable.vue'
import ImportKindSwitch from '../ui/ImportKindSwitch.vue'
import { DELIMITER_OPTIONS } from '../../../core/io/gcp.js'
import {
  SENSOR_ROLES,
  guessMapping as guessSensors,
  buildSensors,
  guessFocalUnit,
  planSensorImport,
  sensorImportImageIds,
} from '../../../core/io/sensor.js'
import { POSE_ROLES, guessMapping as guessPoses, buildPoses, guessPoseCrs } from '../../../core/io/pose.js'
import { cameraRoleLabel } from '../../../core/io/cameraRoleLabel.js'
import { useDelimitedImport } from '../../../composables/useDelimitedImport.js'
import { useI18n } from '../../../composables/useI18n.js'
import { axisLabels, HEIGHT_UNITS } from '../../../core/crs.js'
import { VERTICAL_DATUMS } from '../../../core/verticalDatum.js'
import GlossaryTerm from '../../glossary/GlossaryTerm.vue'
import I18nText from '../../I18nText.vue'

const { t, tx } = useI18n()

// Imports camera parameters from delimited text in one of two modes:
//   - 'sensor' : intrinsics — one row per sensor, or per image with an image
//                column — no CRS. Each imported sensor updates a project sensor or
//                becomes a new one (core/io/sensor.js planSensorImport); the user
//                can change that per sensor before importing.
//   - 'pose'   : per-image exterior orientation — positions need a source CRS
// `detectedMode` pre-selects the mode the router sniffed; the user can switch.
const props = defineProps({
  rawText: { type: String, default: '' },
  fileName: { type: String, default: 'camera file' },
  projectCrs: { type: String, default: 'EPSG:4326' },
  detectedMode: { type: String, default: 'pose' },
  // The user already said what this file is (a Ribbon ▸ Import command, or the
  // kind chooser) — `detectedMode` is their answer, not a sniff. Then asking
  // "Import as" up front re-asks a question they just answered, so the choice
  // shrinks to a one-line correction link. It never disappears: the declaration
  // can still be wrong (wrong button, wrong file), and the modal is the only
  // place that mistake is visible.
  kindDeclared: { type: Boolean, default: false },
  // The project's sensors and images, to decide where imported intrinsics go.
  sensors: { type: Array, default: () => [] },
  images: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'import', 'switch-kind'])

const mode = ref(props.detectedMode === 'sensor' ? 'sensor' : 'pose')
// The positions' height datum (core/verticalDatum.js), "Not set" first: with GCPs in
// another datum, Sparse Model converts declared heights (sparseRun.js
// posesInControlDatum) and tests undeclared ones (surveyConstraints.js priorHeights).
const verticalDatum = ref('unknown')
// The heights' unit (the source CRS's linear unit unless the file says otherwise), and
// what the angles are measured from: grid north (a photogrammetric export) or true
// north (a flight log), core/io/exifPose.js opkTrueNorthToGrid.
const heightUnit = ref('crs')
const northRef = ref('grid')
const DATUM_IDS = ['unknown', ...VERTICAL_DATUMS.map((d) => d.id).filter((id) => id !== 'unknown')]
const datumLabel = (id) => t(`gcps.datum.${id.replace(':', '')}`)
// The positions' CRS: the project CRS unless the mapped columns are lon/lat (then
// WGS 84), until the user picks one.
const sourceCrsChoice = ref(null)
const sourceCrs = computed({
  get: () =>
    sourceCrsChoice.value ??
    (mode.value === 'pose' ? guessPoseCrs(headerCells.value, mapping.value) : null) ??
    props.projectCrs,
  set: (v) => {
    sourceCrsChoice.value = v
  },
})

// Pose ⇄ sensor is a mode switch in here; GCP re-interprets this same file as a
// different content type (hands off to App, which opens the GCP importer).
function pickKind(kind) {
  if (kind === 'gcp') emit('switch-kind', { kind, rawText: props.rawText, fileName: props.fileName })
  else mode.value = kind
}

// ── Column roles + parsing (composables/useDelimitedImport.js) ─────────────────

const ROLES = computed(() => (mode.value === 'sensor' ? SENSOR_ROLES : POSE_ROLES))

// Pose positions are in the source CRS, so their labels name its axes
// (Abs E/N/H, Abs Lon/Lat/h…) rather than a generic X/Y/Z.
const axes = computed(() => axisLabels(sourceCrs.value))
const roleLabel = (id) => {
  if (mode.value === 'pose') {
    const axis = { x: 0, y: 1, z: 2 }[id]
    if (axis != null) return t('importCameras.abs', { axis: axes.value[axis] })
  }
  return tx(cameraRoleLabel(id))
}

const roleOptions = computed(() => [
  { id: 'ignore', label: t('importCameras.ignore') },
  ...ROLES.value.map((id) => ({ id, label: roleLabel(id) })),
])

// A mode switch swaps the guesser, which re-guesses every column.
const { delimiter, hasHeader, columnRoles, columnCount, headerCells, dataRows, previewRows, setRole, mapping } =
  useDelimitedImport({
    rawText: () => props.rawText,
    guessMapping: computed(() => (mode.value === 'sensor' ? guessSensors : guessPoses)),
    roles: ROLES,
  })

// ── Result ──────────────────────────────────────────────────────────────────────

// The focal column's unit: guessed from its header / values until the user picks one.
const focalUnitChoice = ref(null)
const focalUnit = computed({
  get: () => focalUnitChoice.value ?? guessFocalUnit(headerCells.value, mapping.value, dataRows.value),
  set: (v) => {
    focalUnitChoice.value = v
  },
})

const built = computed(() =>
  mode.value === 'sensor'
    ? buildSensors(dataRows.value, mapping.value, { focalUnit: focalUnit.value })
    : buildPoses(dataRows.value, mapping.value),
)

// ── Where each imported sensor goes ─────────────────────────────────────────────
// The planned target per sensor, then the user's override ('' = new sensor). An
// override is dropped when the set of imported sensors changes (another column
// mapping), since it may then describe a different sensor.
const plan = computed(() =>
  mode.value === 'sensor' ? planSensorImport(built.value.sensors, props.sensors, props.images) : [],
)
const targetChoice = ref({})
watch(
  () => built.value.sensors?.map((s) => `${s.label}|${s.images?.join(',')}`).join('\n'),
  () => {
    targetChoice.value = {}
  },
)
const sensorById = computed(() => new Map(props.sensors.map((s) => [s.id, s])))
const imageCount = computed(() => {
  const n = new Map()
  for (const img of props.images) if (img.sensorId) n.set(img.sensorId, (n.get(img.sensorId) ?? 0) + 1)
  return n
})
const targetOf = (i) => (i in targetChoice.value ? targetChoice.value[i] || null : (plan.value[i]?.target ?? null))
const setTarget = (i, id) => {
  targetChoice.value = { ...targetChoice.value, [i]: id }
}

const outcomes = computed(() =>
  (built.value.sensors ?? []).map((sensor, i) => {
    const target = targetOf(i)
    const imageIds = sensorImportImageIds(plan.value[i], sensor, target, built.value.sensors.length, props.images)
    return { sensor, target, imageIds, unmatched: plan.value[i]?.unmatched ?? [], reason: plan.value[i]?.reason }
  }),
)

// The file's label, else the images it covers, else its place in the file.
function sensorName(s, i) {
  if (s.label) return s.label
  if (s.images?.length)
    return s.images.length > 1
      ? t('importCameras.sensorImages', { first: s.images[0], n: s.images.length - 1 })
      : s.images[0]
  return outcomes.value.length > 1 ? t('importCameras.sensorAt', { n: i + 1 }) : t('importCameras.sensorOnly')
}
const fmt = (v) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(6)))
function describeSensor(s) {
  const parts = []
  const part = (key, params) => parts.push(t(`importCameras.part.${key}`, params))
  if (s.focal != null) part('focal', { f: fmt(s.focal), unit: s.focalUnit })
  if (s.width != null && s.height != null) part('size', { w: s.width, h: s.height })
  if (s.pixelSize != null) part('pixel', { size: fmt(s.pixelSize) })
  if (s.cx != null || s.cy != null || s.ppxMm != null || s.ppyMm != null) part('principal')
  if (s.distortionModel) part('lens', { model: s.distortionModel })
  if (['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'p1', 'p2', 'b1', 'b2'].some((k) => s[k] != null)) part('distortion')
  if (s.marks) part('marks', { n: s.marks.length })
  return parts.join(' · ')
}

// Sensors every one of whose images this import moves elsewhere: they stay in the
// project (with their values) but are left without images, which the user should know.
const emptied = computed(() => {
  const moving = new Map() // image id → sensor it ends up on
  for (const o of outcomes.value) for (const id of o.imageIds) moving.set(id, o.target ?? 'new')
  const left = new Map()
  for (const img of props.images) {
    if (!img.sensorId) continue
    const stays = !moving.has(img.id) || moving.get(img.id) === img.sensorId
    left.set(img.sensorId, (left.get(img.sensorId) ?? 0) + (stays ? 1 : 0))
  }
  return props.sensors.filter((s) => left.get(s.id) === 0)
})

// Why a target was chosen by itself: same label, exactly these images, the only sensor.
const AUTO_REASONS = new Set(['label', 'images', 'sole'])
function describeOutcome(o, i) {
  const n = o.imageIds.length
  if (!o.target) return t('importCameras.outcomeNew', { n })
  const target = sensorById.value.get(o.target)
  const why = o.target === plan.value[i]?.target && AUTO_REASONS.has(o.reason) ? o.reason : 'none'
  return t('importCameras.outcomeUpdate', { name: target?.label ?? o.target, why, n })
}

const sensorCount = computed(() => (mode.value === 'sensor' ? built.value.sensors.length : 0))
const poseCount = computed(() => (mode.value === 'pose' ? built.value.poses.length : 0))

const hasImage = computed(() => mapping.value.image != null)
const hasXY = computed(() => mapping.value.x != null && mapping.value.y != null)

const canImport = computed(() =>
  mode.value === 'sensor' ? sensorCount.value > 0 : hasImage.value && hasXY.value && poseCount.value > 0,
)
// Why Import is greyed (its tooltip).
const importReason = computed(() => {
  if (canImport.value) return null
  if (mode.value === 'sensor') return t('importCameras.reason.noSensors')
  if (!hasImage.value) return t('importCameras.reason.noImage')
  if (!hasXY.value) return t('importCameras.reason.noXY')
  return t('importCameras.reason.noRows')
})

function doImport() {
  if (!canImport.value) return
  if (mode.value === 'sensor') {
    emit('import', {
      mode: 'sensor',
      items: outcomes.value.map((o) => ({ sensor: o.sensor, targetId: o.target, imageIds: o.imageIds })),
    })
  } else {
    const datum = verticalDatum.value
    const poses =
      datum === 'unknown' ? built.value.poses : built.value.poses.map((p) => ({ ...p, verticalDatum: datum }))
    emit('import', {
      mode: 'pose',
      poses,
      sourceCrs: sourceCrs.value,
      heightUnit: heightUnit.value,
      northRef: northRef.value,
    })
  }
}
</script>

<template>
  <ModalShell
    :title="t('importCameras.title')"
    :aria-label="t('importCameras.title')"
    width="760px"
    flush
    @close="emit('close')"
  >
    <div class="import-body">
      <div class="filename">{{ fileName }}</div>

      <ImportKindSwitch :active="mode" :declared="kindDeclared" @pick="pickKind" />

      <div class="controls">
        <div class="ctrl">
          <label class="ctrl-label">{{ t('importCameras.delimiter') }}</label>
          <select v-model="delimiter" class="ctrl-input">
            <option v-for="d in DELIMITER_OPTIONS" :key="d.id" :value="d.id">
              {{ t(`common.delimiter.${d.id}`) }}
            </option>
          </select>
        </div>
        <label class="ctrl-check">
          <input type="checkbox" v-model="hasHeader" />
          {{ t('importCameras.header') }}
        </label>
        <div v-if="mode === 'sensor' && mapping.focal != null" class="ctrl">
          <label class="ctrl-label" for="focal-unit">{{ t('importCameras.focalUnit') }}</label>
          <select id="focal-unit" v-model="focalUnit" class="ctrl-input">
            <option value="mm">{{ t('importCameras.unit.mm') }}</option>
            <option value="px">{{ t('importCameras.unit.px') }}</option>
          </select>
        </div>
        <div v-if="mode === 'pose'" class="ctrl ctrl-crs">
          <label class="ctrl-label">{{ t('importCameras.sourceCrs') }}</label>
          <CrsPicker v-model="sourceCrs" />
        </div>
        <div v-if="mode === 'pose'" class="ctrl" :title="t('importCameras.datumTip')">
          <label class="ctrl-label" for="pose-datum"
            ><GlossaryTerm id="vertical-datum">{{ t('importCameras.datum') }}</GlossaryTerm></label
          >
          <select id="pose-datum" v-model="verticalDatum" class="ctrl-input">
            <option v-for="id in DATUM_IDS" :key="id" :value="id">{{ datumLabel(id) }}</option>
          </select>
        </div>
        <div v-if="mode === 'pose'" class="ctrl">
          <label class="ctrl-label" for="pose-height-unit">{{ t('importCameras.heightUnit') }}</label>
          <select id="pose-height-unit" v-model="heightUnit" class="ctrl-input">
            <option v-for="u in HEIGHT_UNITS" :key="u" :value="u">{{ t(`importCameras.heightUnits.${u}`) }}</option>
          </select>
        </div>
        <div v-if="mode === 'pose'" class="ctrl" :title="t('importCameras.northTip')">
          <label class="ctrl-label" for="pose-north">{{ t('importCameras.north') }}</label>
          <select id="pose-north" v-model="northRef" class="ctrl-input">
            <option value="grid">{{ t('importCameras.northGrid') }}</option>
            <option value="true">{{ t('importCameras.northTrue') }}</option>
          </select>
        </div>
      </div>

      <label class="section-label">{{ t('importCameras.mapping') }}</label>
      <p v-if="mode === 'pose'" class="kind-note">{{ t('importCameras.poseNote') }}</p>
      <ColumnMappingTable
        :column-count="columnCount"
        :column-roles="columnRoles"
        :role-options="roleOptions"
        :has-header="hasHeader"
        :header-cells="headerCells"
        :preview-rows="previewRows"
        @set-role="setRole"
      />

      <template v-if="mode === 'sensor' && outcomes.length">
        <label class="section-label targets-label">{{ t('importCameras.targets') }}</label>
        <ul class="targets">
          <li v-for="(o, i) in outcomes" :key="i" class="target-row">
            <div class="target-what">
              <strong>{{ sensorName(o.sensor, i) }}</strong>
              <span class="dim">{{ describeSensor(o.sensor) }}</span>
            </div>
            <select
              class="ctrl-input target-select"
              :value="o.target ?? ''"
              :aria-label="t('importCameras.targetFor', { n: i + 1 })"
              @change="setTarget(i, $event.target.value)"
            >
              <option value="">{{ t('importCameras.newSensor') }}</option>
              <option v-for="s in sensors" :key="s.id" :value="s.id">
                {{ t('importCameras.updateSensor', { name: s.label, n: imageCount.get(s.id) ?? 0 }) }}
              </option>
            </select>
            <div class="target-outcome">
              {{ describeOutcome(o, i) }}
              <span v-if="o.unmatched.length" class="warn">
                {{ t('importCameras.unmatched', { n: o.unmatched.length }) }}</span
              >
            </div>
          </li>
        </ul>
        <p v-if="emptied.length" class="kind-note emptied">
          {{ t('importCameras.emptied', { names: emptied.map((s) => s.label).join(', '), n: emptied.length }) }}
        </p>
      </template>

      <div class="summary">
        <template v-if="mode === 'sensor'">
          <span v-if="sensorCount" class="ok"
            >{{ t('importCameras.sensors', { n: sensorCount })
            }}{{ built.skipped ? t('importCameras.skipped', { n: built.skipped }) : '' }}</span
          >
          <span v-else class="warn">{{ t('importCameras.needIntrinsic') }}</span>
        </template>
        <template v-else>
          <span v-if="!hasImage" class="warn"><I18nText k="importCameras.needImage" /></span>
          <span v-else-if="!hasXY" class="warn"
            ><I18nText k="importCameras.needXY" :params="{ x: axes[0], y: axes[1] }"
          /></span>
          <span v-else class="ok"
            >{{ t('importCameras.poses', { n: poseCount })
            }}{{ built.skipped ? t('importCameras.skipped', { n: built.skipped }) : '' }}</span
          >
          <span v-if="built.yprLeftOut" class="warn">{{ t('importCameras.yprLeftOut') }}</span>
        </template>
      </div>
    </div>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!canImport" :title="importReason" @click="doImport">
        {{ mode === 'sensor' ? t('importCameras.importCalibration') : t('importCameras.importPoses') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/import-modal.css"></style>
<style scoped>
/* Only what differs from the shared import-preview styling (see ui/import-modal.css). */
.controls {
  grid-template-columns: auto auto auto 1fr;
}
.ctrl-crs {
  grid-column: 1 / -1;
}
.targets-label {
  margin-top: 16px;
}
.targets {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
}
.target-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 260px;
  gap: 4px 12px;
  align-items: center;
  padding: 8px 10px;
  font-size: 12px;
}
.target-row + .target-row {
  border-top: 1px solid var(--panel-border);
}
.target-what {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.target-what strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.target-select {
  font-size: 12px;
  padding: 5px 8px;
}
.target-outcome {
  grid-column: 1 / -1;
  color: var(--text-dim);
}
.dim {
  color: var(--text-dim);
}
.emptied {
  margin: 8px 0 0;
}
.warn {
  color: #d89a3a;
}
@media (max-width: 640px) {
  .target-row {
    grid-template-columns: 1fr;
  }
}
</style>
