<script setup>
import { ref, computed, watch, shallowRef } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick } from '../../../composables/useSourcePick.js'
import { SECTION_DEFAULTS } from '../../../core/defaults.user.js'
import { estimateSurfaceSpacing } from '../../../core/products/cloudEdit.js'
import { sectionBounds } from '../../../core/products/cloudSection.js'
import FileNameField from '../ui/FileNameField.vue'
import { defaultExportName } from '../../../core/exportNames.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { resolveModelFrame } from '../../../composables/useModelFrame.js'
import { t } from '../../../composables/useI18n.js'

// Section (Tools ▸ Measure) — a vertical slice along a line A→B, `thickness`
// wide (core/products/cloudSection.js). Adds the slice as a NEW cloud and, if asked,
// downloads it as a 2D profile (station along A→B, height) for CAD/GIS.
// A computed cloud is cut in the project's frame (useModelFrame.js resolveModelFrame:
// the project CRS when a georeference is fitted, else the model's local frame, Z up),
// so A, B and the thickness are eastings, northings and lengths in that frame's unit.
// An imported cloud is cut in its own coordinates (its z is up), as Classify does.
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
  // Re-resolves the frame when what defines it changes (a georeference, scale bars).
  frameSignature: { type: Object, default: null },
})
const emit = defineEmits(['close', 'run'])

const settings = ref({ ...SECTION_DEFAULTS, ax: 0, ay: 0, bx: 1, by: 0, format: 'csv' })
const { id: sourceId, item: source } = useSourcePick(() => props.clouds, { initialId: props.initialId })

// The project frame: null until resolved, or when there is no sparse model to resolve
// it from (then a computed cloud is cut in its own coordinates, like an imported one).
const recon = useReconstructionStore()
const projectFrame = shallowRef(null)
const frameReady = ref(false)
let token = 0
watch(
  () => props.frameSignature,
  async () => {
    const tk = ++token
    frameReady.value = false
    let resolved = null
    try {
      resolved = await resolveModelFrame(recon, { georef: true })
    } catch {
      resolved = null
    }
    if (tk !== token) return
    projectFrame.value = resolved
    frameReady.value = true
  },
  { immediate: true },
)
// The frame this source is cut in (null: its own coordinates).
const frame = computed(() => (source.value?.imported ? null : projectFrame.value))
const unitLabel = computed(() =>
  frame.value
    ? frame.value.unit === 'model units'
      ? t('cloudSection.unit.model')
      : frame.value.unit
    : source.value?.imported
      ? t('cloudSection.unit.file')
      : t('cloudSection.unit.model'),
)
const axes = computed(() => t(frame.value?.georef ? 'cloudSection.axes.grid' : 'cloudSection.axes.local'))
const frameNote = computed(() =>
  source.value?.imported
    ? t('cloudSection.frame.imported')
    : frame.value?.georef
      ? t('cloudSection.frame.georef', { crs: frame.value.crs })
      : frame.value
        ? t('cloudSection.frame.local')
        : t('cloudSection.frame.own'),
)
const spacing = ref(0)

// Default line: through the middle of the cloud along its longer horizontal axis.
function fillDefaultLine() {
  const c = source.value
  if (!c) return
  const b = sectionBounds(c, frame.value?.frame ?? null)
  if (!b) return
  const r = (v) => Number(v.toFixed(3))
  const midX = (b.minX + b.maxX) / 2,
    midY = (b.minY + b.maxY) / 2
  const alongX = b.maxX - b.minX >= b.maxY - b.minY
  Object.assign(
    settings.value,
    alongX
      ? { ax: r(b.minX), ay: r(midY), bx: r(b.maxX), by: r(midY) }
      : { ax: r(midX), ay: r(b.minY), bx: r(midX), by: r(b.maxY) },
  )
  // A section cuts a surface: its spacing from the area, not the box's volume (several
  // times too large on terrain).
  spacing.value = estimateSurfaceSpacing(b, c.count)
}
watch([source, frame], fillDefaultLine, { immediate: true })

const thicknessAuto = computed(() => 3 * spacing.value)
const length = computed(() => Math.hypot(settings.value.bx - settings.value.ax, settings.value.by - settings.value.ay))

// The optional File name, and the name the export gets without one.
const fileName = ref('')
const projects = useProjectsStore()
const defaultName = computed(() => defaultExportName('section', { base: projects.currentProjectName || 'project' }))

const disabledReason = computed(() => {
  if (!source.value) return t('cloudSection.disabled.noCloud')
  if (!source.value.imported && !frameReady.value) return t('cloudSection.disabled.frame')
  if (!(length.value > 0)) return t('cloudSection.disabled.sameEnds')
  return null
})

function run() {
  const s = settings.value
  const thickness = s.thickness > 0 ? s.thickness : thicknessAuto.value
  emit('run', {
    sourceIds: [sourceId.value],
    settings: {
      a: [s.ax, s.ay],
      b: [s.bx, s.by],
      thickness,
      extend: !!s.extend,
      frame: frame.value?.spec ?? null,
      // For the log line (English, as logs stay).
      unitLabel: frame.value ? frame.value.unit : source.value?.imported ? 'file units' : 'model units',
    },
    name: t('cloudSection.resultName', { name: source.value?.name ?? t('common.cloud') }),
    download: s.format,
    fileName: fileName.value,
  })
}
</script>

<template>
  <ModalShell :title="t('cloudSection.title')" @close="emit('close')">
    <NoSourceWarn v-if="!clouds.length" kind="cloud" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker id="sec-src" v-model="sourceId" :label="t('common.cloud')" :items="clouds" />
      </SettingsGroup>
      <SettingsGroup :title="t('cloudSection.group.line')">
        <SettingsField :label="t('cloudSection.field.a', { axes })" :hint="frameNote">
          <div class="input-row">
            <input
              v-model.number="settings.ax"
              type="number"
              step="any"
              class="field-input"
              :aria-label="t('cloudSection.aria.ax')"
            />
            <input
              v-model.number="settings.ay"
              type="number"
              step="any"
              class="field-input"
              :aria-label="t('cloudSection.aria.ay')"
            />
          </div>
        </SettingsField>
        <SettingsField :label="t('cloudSection.field.b', { axes })">
          <div class="input-row">
            <input
              v-model.number="settings.bx"
              type="number"
              step="any"
              class="field-input"
              :aria-label="t('cloudSection.aria.bx')"
            />
            <input
              v-model.number="settings.by"
              type="number"
              step="any"
              class="field-input"
              :aria-label="t('cloudSection.aria.by')"
            />
          </div>
        </SettingsField>
        <SettingsField :hint="t('cloudSection.field.lengthHint', { v: length, unit: unitLabel })">
          <button type="button" class="btn" @click="fillDefaultLine">{{ t('cloudSection.field.middle') }}</button>
        </SettingsField>
        <SettingsField
          :label="t('cloudSection.field.thickness')"
          label-for="sec-thick"
          :unit="unitLabel"
          :hint="t('cloudSection.field.thicknessHint', { v: thicknessAuto, unit: unitLabel })"
        >
          <input
            id="sec-thick"
            v-model.number="settings.thickness"
            type="number"
            min="0"
            step="any"
            class="field-input"
          />
        </SettingsField>
        <SettingsField :hint="t('cloudSection.field.extendHint')">
          <label class="checkbox-row"
            ><input v-model="settings.extend" type="checkbox" class="checkbox" />
            {{ t('cloudSection.field.extend') }}</label
          >
        </SettingsField>
      </SettingsGroup>
      <SettingsGroup :title="t('cloudSection.group.download')">
        <SettingsField
          :label="t('cloudSection.field.format')"
          label-for="sec-fmt"
          :hint="t('cloudSection.field.formatHint', { axes })"
        >
          <select id="sec-fmt" v-model="settings.format" class="field-select">
            <option value="csv">{{ t('cloudSection.format.csv') }}</option>
            <option value="dxf">{{ t('cloudSection.format.dxf') }}</option>
            <option value="none">{{ t('cloudSection.format.none') }}</option>
          </select>
        </SettingsField>
        <FileNameField v-if="settings.format !== 'none'" v-model="fileName" :default-name="defaultName" />
      </SettingsGroup>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!disabledReason" :title="disabledReason" @click="run">
        {{ t('cloudSection.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/modal.css"></style>
