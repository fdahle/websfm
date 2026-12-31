<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { VERTICAL_DATUMS } from '../../../core/verticalDatum.js'
import { ref, computed, watch } from 'vue'
import CrsPicker from '../../controls/CrsPicker.vue'
import ModalShell from '../ui/ModalShell.vue'
import ColumnMappingTable from '../ui/ColumnMappingTable.vue'
import ImportKindSwitch from '../ui/ImportKindSwitch.vue'
import { DELIMITER_OPTIONS, guessMapping, buildGcps, guessGcpCrs } from '../../../core/io/gcp.js'
import { axisLabels, crsAxisReason, crsTransformProblem, ensureProjection } from '../../../core/crs.js'
import { looksLikeOdmGcp, parseOdmGcp } from '../../../core/io/odmGcp.js'
import { GCP_ACCURACY_PRESETS } from '../../../core/gcpAccuracy.js'
import { useDelimitedImport } from '../../../composables/useDelimitedImport.js'
import { t, tx, txError } from '../../../composables/useI18n.js'
import { msg } from '../../../core/i18n/msg.js'
import I18nText from '../../I18nText.vue'

const props = defineProps({
  rawText: { type: String, default: '' },
  fileName: { type: String, default: 'gcp file' },
  projectCrs: { type: String, default: 'EPSG:4326' },
  // When importing from GeoJSON points, pre-parsed GCPs are passed in and the
  // delimiter/column-mapping UI is replaced by a simple preview.
  geojsonGcps: { type: Array, default: null },
  detectedCrs: { type: String, default: null },
  accuracyDefaults: { type: Object, default: null },
  // The project's points, so an observations-only file can say which it extends.
  existingGcps: { type: Array, default: () => [] },
  // The user already said this is a GCP file (Ribbon ▸ Import ▸ GCP File, or the
  // kind chooser), so the "Import as" question shrinks to a correction link —
  // see the same prop on CameraImportModal.
  kindDeclared: { type: Boolean, default: false },
  // How many marks of the project wait for the choice of their photo.
  pendingCount: { type: Number, default: 0 },
})
const emit = defineEmits(['close', 'import', 'switch-kind', 'pick-marks'])

const geojsonMode = computed(() => Array.isArray(props.geojsonGcps))

// A GCP list (core/io/odmGcp.js) says what its columns and coordinates are, so it has
// a preview in place of the column mapping.
const list = computed(() =>
  !geojsonMode.value && looksLikeOdmGcp(props.rawText, props.fileName) ? parseOdmGcp(props.rawText) : null,
)
const listCrsReady = ref(false)
const listCrsError = ref('')
watch(
  () => list.value?.crs,
  async (code) => {
    listCrsReady.value = false
    listCrsError.value = ''
    if (!code) return
    const { def, geographic } = list.value
    try {
      await ensureProjection(code, def ? { def, name: def, geographic } : null)
      const axis = crsAxisReason(code)
      if (axis) listCrsError.value = tx(axis)
      else if (crsTransformProblem(code)) listCrsError.value = t('gcpImport.list.crsUnusable')
      else listCrsReady.value = true
    } catch (err) {
      listCrsError.value = txError(err) || String(err)
    }
  },
  { immediate: true },
)

// Re-interpret this same file as camera data (hands off to App, which opens the
// camera importer). Not offered in GeoJSON mode — GeoJSON points are never poses.
function switchKind(kind) {
  if (kind === 'gcp') return // already importing as GCPs
  emit('switch-kind', { kind, rawText: props.rawText, fileName: props.fileName })
}

// The coordinates' CRS: the one the file declares (GeoJSON), else WGS 84 when the
// mapped X/Y columns are lon/lat, else the project CRS — until the user picks one.
const sourceCrsChoice = ref(null)
const sourceCrs = computed({
  get: () => {
    if (sourceCrsChoice.value) return sourceCrsChoice.value
    // A list whose system cannot be used has none until the user picks one.
    if (list.value) return listCrsError.value ? '' : (list.value.crs ?? '')
    return (
      props.detectedCrs ??
      (geojsonMode.value ? null : guessGcpCrs(headerCells.value, mapping.value)) ??
      props.projectCrs
    )
  },
  set: (v) => {
    sourceCrsChoice.value = v
  },
})
const remembered = props.accuracyDefaults || {}
// A list carries no accuracies, and points without one have no effect, so it asks: '' is
// not yet answered.
const unanswered = !remembered.settings?.preset || remembered.settings.preset === 'unknown'
const accuracyPreset = ref(list.value && unanswered ? '' : (remembered.settings?.preset ?? 'unknown'))
const defaultAccuracyX = ref(remembered.accuracies?.x ?? '')
const defaultAccuracyY = ref(remembered.accuracies?.y ?? '')
const defaultAccuracyZ = ref(remembered.accuracies?.z ?? '')
const accuracyConvention = ref(remembered.settings?.convention ?? '1sigma')
const accuracyUnit = ref(remembered.settings?.unit ?? 'metres')
const verticalDatum = ref(remembered.settings?.verticalDatum ?? 'unknown')
// The file's height unit: the source CRS's linear unit unless the file says otherwise.
const heightUnit = ref(remembered.settings?.heightUnit ?? 'crs')
const defaultImageAccuracyX = ref(remembered.imageAccuracies?.x ?? 1)
const defaultImageAccuracyY = ref(remembered.imageAccuracies?.y ?? 1)

function applyAccuracyPreset() {
  const preset = GCP_ACCURACY_PRESETS[accuracyPreset.value]
  if (!preset) return
  defaultAccuracyX.value = preset.x ?? ''
  defaultAccuracyY.value = preset.y ?? ''
  defaultAccuracyZ.value = preset.z ?? ''
}

// ── Column roles + parsing (composables/useDelimitedImport.js) ─────────────────

const roleOptions = computed(() => {
  const [ax, ay, az] = axisLabels(sourceCrs.value)
  const R = (key, params) => t(`gcpImport.role.${key}`, params)
  return [
    { id: 'ignore', label: t('importCameras.ignore') },
    { id: 'name', label: R('name') },
    { id: 'x', label: t('importCameras.abs', { axis: ax }) },
    { id: 'y', label: t('importCameras.abs', { axis: ay }) },
    { id: 'z', label: t('importCameras.abs', { axis: az }) },
    { id: 'image', label: R('image') },
    { id: 'px', label: R('px') },
    { id: 'py', label: R('py') },
    { id: 'role', label: R('role') },
    ...['X', 'Y', 'Z'].map((axis) => ({ id: `accuracy${axis}`, label: R('accuracy', { axis }) })),
    { id: 'accuracyXY', label: R('accuracyXY') },
    ...['X', 'Y'].map((axis) => ({ id: `accuracyImg${axis}`, label: R('accuracyImg', { axis }) })),
    ...['XY', 'XZ', 'YZ'].map((axes) => ({ id: `correlation${axes}`, label: R('correlation', { axes }) })),
  ]
})
// The presets and datums as the catalogue names them (gcps.accuracy, gcps.datum).
const presetLabel = (id) => t(`gcps.accuracy.${id}`)
const datumLabel = (id) => t(`gcps.datum.${id.replace(':', '')}`)

// Every offered role (labels aside) is a key of `mapping` — buildGcps reads them all.
// Listed here rather than read from roleOptions: those labels follow the source CRS,
// which is itself guessed from the mapping below.
const ROLE_IDS = [
  'name',
  'x',
  'y',
  'z',
  'image',
  'px',
  'py',
  'role',
  'accuracyX',
  'accuracyY',
  'accuracyZ',
  'accuracyXY',
  'accuracyImgX',
  'accuracyImgY',
  'correlationXY',
  'correlationXZ',
  'correlationYZ',
]

const { delimiter, hasHeader, columnRoles, columnCount, headerCells, dataRows, previewRows, setRole, mapping } =
  useDelimitedImport({ rawText: () => props.rawText, guessMapping, roles: ROLE_IDS })

// ── Result ──────────────────────────────────────────────────────────────────────

const built = computed(() => {
  if (list.value) return { gcps: list.value.gcps, skipped: list.value.errors.length }
  return geojsonMode.value ? { gcps: props.geojsonGcps, skipped: 0 } : buildGcps(dataRows.value, mapping.value)
})
const obsCount = computed(() => built.value.gcps.reduce((n, g) => n + g.observations.length, 0))

const hasName = computed(() => mapping.value.name != null)
const hasXY = computed(() => mapping.value.x != null && mapping.value.y != null)
const validDefaults = computed(() => {
  const values = [defaultAccuracyX.value, defaultAccuracyY.value, defaultAccuracyZ.value]
  const groundValid =
    values.every((value) => String(value).trim() === '') ||
    values.every((value) => Number.isFinite(Number(value)) && Number(value) > 0)
  return (
    groundValid &&
    [defaultImageAccuracyX.value, defaultImageAccuracyY.value].every(
      (value) => Number.isFinite(Number(value)) && Number(value) > 0,
    )
  )
})
// Image observations alone (name + image + pixel, no ground position) are a valid
// import too: they join the points of those names, or become markers.
const observationsOnly = computed(
  () => !geojsonMode.value && !hasXY.value && ['image', 'px', 'py'].every((r) => mapping.value[r] != null),
)
const existingNames = computed(() => new Set((props.existingGcps ?? []).map((g) => g.name)))
const joining = computed(() => built.value.gcps.filter((g) => existingNames.value.has(g.name)).length)
const listAnswered = computed(
  () => accuracyPreset.value !== '' && !!sourceCrs.value && (sourceCrsChoice.value != null || listCrsReady.value),
)
const canImport = computed(() => {
  if (!validDefaults.value || !built.value.gcps.length) return false
  if (list.value) return listAnswered.value
  return geojsonMode.value || (hasName.value && (hasXY.value || observationsOnly.value))
})
// Why Import is greyed (its tooltip).
const importReason = computed(() => {
  if (canImport.value) return null
  if (!validDefaults.value) return t('gcpImport.reason.accuracies')
  if (list.value) {
    if (!list.value.gcps.length) return t('gcpImport.reason.none')
    if (accuracyPreset.value === '') return t('gcpImport.reason.accuracyChoice')
    return t('gcpImport.reason.crs')
  }
  if (!geojsonMode.value && !hasName.value) return t('gcpImport.reason.name')
  if (!geojsonMode.value && !hasXY.value && !observationsOnly.value) return t('gcpImport.reason.xy')
  return t('gcpImport.reason.none')
})

const axX = computed(() => axisLabels(sourceCrs.value)[0])
const axY = computed(() => axisLabels(sourceCrs.value)[1])
const axZ = computed(() => axisLabels(sourceCrs.value)[2])
// Marks only: which points they join and which become markers.
const marksParts = computed(() => {
  const fresh = built.value.gcps.length - joining.value
  return [
    ...(joining.value ? [msg('gcpImport.summary.joining', { n: joining.value })] : []),
    ...(fresh ? [msg('gcpImport.summary.markers', { n: fresh })] : []),
  ]
})

function doImport() {
  if (!canImport.value) return
  emit('import', {
    gcps: built.value.gcps,
    sourceCrs: sourceCrs.value,
    defaultAccuracies: {
      x: String(defaultAccuracyX.value).trim() === '' ? null : Number(defaultAccuracyX.value),
      y: String(defaultAccuracyY.value).trim() === '' ? null : Number(defaultAccuracyY.value),
      z: String(defaultAccuracyZ.value).trim() === '' ? null : Number(defaultAccuracyZ.value),
    },
    accuracySettings: {
      preset: accuracyPreset.value,
      convention: accuracyConvention.value,
      unit: accuracyUnit.value,
      verticalDatum: verticalDatum.value,
      heightUnit: heightUnit.value,
    },
    defaultImageAccuracies: { x: Number(defaultImageAccuracyX.value), y: Number(defaultImageAccuracyY.value) },
    problems: list.value?.errors ?? [],
  })
}
</script>

<template>
  <ModalShell
    :title="t('gcpImport.title')"
    :aria-label="t('gcpImport.aria')"
    width="min(960px, calc(100vw - 32px))"
    flush
    @close="emit('close')"
  >
    <div class="import-body">
      <div class="filename">{{ fileName }}</div>

      <ImportKindSwitch v-if="!geojsonMode && !list" active="gcp" :declared="kindDeclared" @pick="switchKind" />

      <p v-if="pendingCount" class="accuracy-help">
        <button class="link-btn" @click="emit('pick-marks')">{{ t('gcpImport.pending', { n: pendingCount }) }}</button>
      </p>

      <label class="section-label">{{ t('gcpImport.uncertainty') }}</label>
      <div class="accuracy-controls">
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.preset') }}</span>
          <select v-model="accuracyPreset" @change="applyAccuracyPreset">
            <option v-if="list" value="" disabled :title="t('gcpImport.reason.accuracyChoice')">
              {{ t('gcpImport.choose') }}
            </option>
            <option v-for="id in Object.keys(GCP_ACCURACY_PRESETS)" :key="id" :value="id">{{ presetLabel(id) }}</option>
          </select>
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.accuracy', { axis: 'X' }) }}</span>
          <input v-model="defaultAccuracyX" type="number" min="0" step="any" @input="accuracyPreset = 'custom'" />
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.accuracy', { axis: 'Y' }) }}</span>
          <input v-model="defaultAccuracyY" type="number" min="0" step="any" @input="accuracyPreset = 'custom'" />
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.accuracy', { axis: 'Z' }) }}</span>
          <input v-model="defaultAccuracyZ" type="number" min="0" step="any" @input="accuracyPreset = 'custom'" />
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.represent') }}</span>
          <select v-model="accuracyConvention">
            <option v-for="id in ['1sigma', '2sigma', '95', 'hrms', 'cep95']" :key="id" :value="id">
              {{ t(`gcpImport.convention.${id}`) }}
            </option>
          </select>
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.accuracyUnit') }}</span>
          <select v-model="accuracyUnit">
            <option v-for="id in ['metres', 'project', 'source']" :key="id" :value="id">
              {{ t(`gcpImport.unit.${id}`) }}
            </option>
          </select>
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.heightUnit') }}</span>
          <select v-model="heightUnit">
            <option v-for="id in ['crs', 'm', 'ft', 'ftUS']" :key="id" :value="id">
              {{ t(`gcpImport.height.${id}`) }}
            </option>
          </select>
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.datum') }}</span>
          <select v-model="verticalDatum">
            <option v-for="d in VERTICAL_DATUMS" :key="d.id" :value="d.id">{{ datumLabel(d.id) }}</option>
          </select>
        </label>
        <label class="accuracy-ctrl">
          <span>{{ t('gcpImport.imageSigma') }}</span>
          <span class="paired-inputs"
            ><input v-model="defaultImageAccuracyX" type="number" min="0" step="any" /> /
            <input v-model="defaultImageAccuracyY" type="number" min="0" step="any"
          /></span>
        </label>
      </div>
      <p class="accuracy-help">{{ t('gcpImport.help') }}</p>
      <p v-if="list" class="accuracy-help">{{ t('gcpImport.list.askAccuracy') }}</p>

      <div class="controls">
        <template v-if="!geojsonMode && !list">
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
        </template>
        <div class="ctrl ctrl-crs">
          <label class="ctrl-label">{{ t('gcpImport.sourceCrs') }}</label>
          <CrsPicker v-model="sourceCrs" />
          <span v-if="list && listCrsError && !sourceCrsChoice" class="warn-box">{{ listCrsError }}</span>
        </div>
      </div>

      <template v-if="list">
        <label class="section-label">{{ t('gcpImport.preview') }}</label>
        <div class="table-wrap">
          <table class="preview">
            <thead>
              <tr>
                <th>{{ t('gcpImport.name') }}</th>
                <th>{{ t('gcpImport.role.role') }}</th>
                <th>{{ axX }}</th>
                <th>{{ axY }}</th>
                <th>{{ axZ }}</th>
                <th>{{ t('gcpImport.list.marks') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(g, i) in list.gcps" :key="i">
                <td>{{ g.name }}</td>
                <td>{{ t(`gcpImport.list.${g.role}`) }}</td>
                <td>{{ g.x }}</td>
                <td>{{ g.y }}</td>
                <td>{{ g.z }}</td>
                <td>{{ g.observations.length }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="list.errors.length" class="warn-box problems">
          <div>{{ t('gcpImport.list.errors', { n: list.errors.length }) }}</div>
          <ul>
            <li v-for="(p, i) in list.errors" :key="i">
              {{ t('gcpImport.list.line', { line: p.line, reason: t(`gcpImport.list.error.${p.code}`) }) }}
              <code>{{ p.text }}</code>
            </li>
          </ul>
        </div>
        <p v-if="list.warnings.length" class="accuracy-help">
          {{ t('gcpImport.list.extra', { lines: list.warnings.map((w) => w.line).join(', ') }) }}
        </p>
      </template>

      <template v-else-if="geojsonMode">
        <label class="section-label">{{ t('gcpImport.preview') }}</label>
        <div class="table-wrap">
          <table class="preview">
            <thead>
              <tr>
                <th>{{ t('gcpImport.name') }}</th>
                <th>{{ axX }}</th>
                <th>{{ axY }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(g, i) in built.gcps.slice(0, 12)" :key="i">
                <td>{{ g.name }}</td>
                <td>{{ g.x }}</td>
                <td>{{ g.y }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-else>
        <label class="section-label">{{ t('importCameras.mapping') }}</label>
        <ColumnMappingTable
          :column-count="columnCount"
          :column-roles="columnRoles"
          :role-options="roleOptions"
          :has-header="hasHeader"
          :header-cells="headerCells"
          :preview-rows="previewRows"
          @set-role="setRole"
        />
      </template>

      <div class="summary">
        <span v-if="list" class="ok">
          {{ t('gcpImport.summary.gcps', { n: built.gcps.length, obs: obsCount, skipped: built.skipped }) }}
        </span>
        <span v-else-if="!geojsonMode && !hasName" class="warn"><I18nText k="gcpImport.summary.name" /></span>
        <span v-else-if="!geojsonMode && !hasXY && !observationsOnly" class="warn"
          ><I18nText k="gcpImport.summary.xy" :params="{ x: axX, y: axY }"
        /></span>
        <span v-else-if="!validDefaults" class="warn">{{ t('gcpImport.summary.accuracy') }}</span>
        <span v-else-if="observationsOnly" class="ok">
          {{ t('gcpImport.summary.marks', { obs: obsCount, n: built.gcps.length, parts: marksParts }) }}
        </span>
        <span v-else class="ok">
          {{ t('gcpImport.summary.gcps', { n: built.gcps.length, obs: obsCount, skipped: built.skipped }) }}
        </span>
      </div>
    </div>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!canImport" :title="importReason" @click="doImport">
        {{ t('gcpImport.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/import-modal.css"></style>
<style scoped>
/* Only what differs from the shared import-preview styling (see ui/import-modal.css).
   `.preview td` here is the GeoJSON preview's; the column-mapping table styles its own. */
.controls {
  grid-template-columns: auto auto 1fr;
}
.ctrl-crs {
  grid-column: 1 / -1;
}
.preview td {
  color: var(--text);
  font-family: monospace;
}
.accuracy-controls {
  display: flex;
  align-items: end;
  gap: 12px;
  flex-wrap: wrap;
}
.accuracy-ctrl {
  display: grid;
  gap: 5px;
  color: var(--text-dim);
  font-size: 12px;
}
.accuracy-ctrl input {
  width: 90px;
}
.accuracy-ctrl select {
  min-width: 115px;
}
.accuracy-help {
  margin: 7px 0 0;
  color: var(--text-dim);
  font-size: 12px;
}
.problems ul {
  margin: 4px 0 0;
  padding-left: 16px;
  max-height: 140px;
  overflow: auto;
}
.problems code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.paired-inputs {
  display: flex;
  align-items: center;
  gap: 3px;
}
.paired-inputs input {
  width: 58px;
}
</style>
