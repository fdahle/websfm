<script setup>
import { checkNumberFields } from '../../../utils/numberFields.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import { ref, computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import WarnBox from '../ui/WarnBox.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { transformCloudEffects } from '../../../core/stepEffects/transformCloud.js'
import { useSourcePick } from '../../../composables/useSourcePick.js'
import { transformFromEuler, parseMatrixText, matrixFromTransform } from '../../../core/products/rigidTransform.js'
import { cloudBounds } from '../../../core/products/cloudEdit.js'

// Transform (Tools ▸ Point Cloud ▾) — move, rotate and scale a dense cloud, or apply
// a 4×4 matrix from another tool (core/products/rigidTransform.js). Adds a NEW cloud;
// positions stay Float64 so survey coordinates survive. Rotation is about fixed
// world axes, X then Y then Z, around the pivot (right-handed).
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
})
const emit = defineEmits(['close', 'run'])

const { id: sourceId, item: source } = useSourcePick(() => props.clouds, { initialId: props.initialId })
const mode = ref('params')
const MODES = [
  { id: 'params', label: 'Move / rotate / scale' },
  { id: 'matrix', label: '4×4 matrix' },
]
const p = ref({ tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, scale: 1, pivot: 'centre' })
const matrixText = ref('1 0 0 0\n0 1 0 0\n0 0 1 0\n0 0 0 1')

const centre = computed(() => {
  // A streamed cloud (no resident points) has its octree's bounds.
  const lb = !source.value?.pos ? source.value?.lod?.bounds : null
  if (lb) return [0, 1, 2].map((k) => (lb.min[k] + lb.max[k]) / 2)
  const b = source.value ? cloudBounds(source.value) : null
  return b ? [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2] : [0, 0, 0]
})

// Parse/validate live, so a typo is explained before Run.
const parsed = computed(() => {
  try {
    if (mode.value === 'matrix') {
      const tf = parseMatrixText(matrixText.value)
      return {
        matrix: tf.matrix,
        note: tf.isSimilarity ? '' : 'Not a pure move/rotate/scale: shear or uneven scaling will be applied as given.',
      }
    }
    const v = p.value
    // A blank field would reach the matrix as NaN.
    const numbers = checkNumberFields(v, {
      tx: { label: 'Move X' },
      ty: { label: 'Move Y' },
      tz: { label: 'Move Z' },
      rx: { label: 'Rotate X' },
      ry: { label: 'Rotate Y' },
      rz: { label: 'Rotate Z' },
      scale: { label: 'Scale', min: 0.000001 },
    })
    if (!numbers.valid) return { error: numbers.reason }
    const tf = transformFromEuler({
      translate: [v.tx, v.ty, v.tz],
      rotateDeg: [v.rx, v.ry, v.rz],
      scale: v.scale,
      pivot: v.pivot === 'centre' ? centre.value : [0, 0, 0],
    })
    return { matrix: matrixFromTransform(tf), note: '' }
  } catch (err) {
    return { error: err.message }
  }
})
// What each step does (core/stepEffects/transformCloud.js).
const effects = computed(() => transformCloudEffects(p.value, { mode: mode.value, parsed: parsed.value }))

function run() {
  emit('run', {
    sourceIds: [sourceId.value],
    settings: { matrix: parsed.value.matrix },
    name: `${source.value?.name ?? 'Cloud'} (transformed)`,
  })
}
</script>

<template>
  <ModalShell title="Transform Cloud" @close="emit('close')">
    <NoSourceWarn v-if="!clouds.length" kind="cloud" />
    <template v-else>
      <SettingsGroup title="Source">
        <SourcePicker
          id="tf-src"
          v-model="sourceId"
          label="Cloud"
          :items="clouds"
          hint="Adds a transformed copy; this one is left untouched."
        />
        <SettingsField>
          <template #label><FieldHelp op="transform-cloud" param="mode">Define by</FieldHelp></template>
          <SegmentedControl v-model="mode" :options="MODES" />
        </SettingsField>
      </SettingsGroup>

      <template v-if="mode === 'params'">
        <SettingsStep step="1" title="Rotate and scale" :effect="effects.rotate">
          <SettingsField unit="°" hint="About fixed world axes, X first, then Y, then Z.">
            <template #label><FieldHelp op="transform-cloud" param="rotate">Rotate (X, Y, Z)</FieldHelp></template>
            <div class="input-row">
              <input v-model.number="p.rx" type="number" step="any" class="field-input" aria-label="Rotate X" />
              <input v-model.number="p.ry" type="number" step="any" class="field-input" aria-label="Rotate Y" />
              <input v-model.number="p.rz" type="number" step="any" class="field-input" aria-label="Rotate Z" />
            </div>
          </SettingsField>
          <SettingsField label-for="tf-scale" unit="×">
            <template #label><FieldHelp op="transform-cloud" param="scale">Scale</FieldHelp></template>
            <input id="tf-scale" v-model.number="p.scale" type="number" min="0.000001" step="any" class="field-input" />
          </SettingsField>
          <SettingsField label-for="tf-pivot">
            <template #label><FieldHelp op="transform-cloud" param="pivot">About</FieldHelp></template>
            <select id="tf-pivot" v-model="p.pivot" class="field-select">
              <option value="centre">The cloud's centre</option>
              <option value="origin">The coordinate origin</option>
            </select>
          </SettingsField>
        </SettingsStep>
        <SettingsStep step="2" title="Move" :effect="effects.move">
          <SettingsField hint="In the cloud's own coordinates.">
            <template #label><FieldHelp op="transform-cloud" param="move">Move (X, Y, Z)</FieldHelp></template>
            <div class="input-row">
              <input v-model.number="p.tx" type="number" step="any" class="field-input" aria-label="Move X" />
              <input v-model.number="p.ty" type="number" step="any" class="field-input" aria-label="Move Y" />
              <input v-model.number="p.tz" type="number" step="any" class="field-input" aria-label="Move Z" />
            </div>
          </SettingsField>
        </SettingsStep>
      </template>
      <SettingsStep v-else step="1" title="Apply the matrix" :effect="effects.matrix">
        <SettingsField
          label-for="tf-matrix"
          hint="16 or 12 numbers, separated by spaces, commas or new lines — e.g. pasted from CloudCompare."
        >
          <template #label><FieldHelp op="transform-cloud" param="matrix">Row-major 4×4 (or 3×4)</FieldHelp></template>
          <textarea id="tf-matrix" v-model="matrixText" rows="4" class="field-input mono" spellcheck="false" />
        </SettingsField>
      </SettingsStep>
      <WarnBox v-if="mode === 'params' && parsed.error">{{ parsed.error }}</WarnBox>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">Cancel</button>
      <button
        class="btn btn-primary"
        :disabled="!source || !!parsed.error"
        :title="
          !source ? 'No dense cloud yet: build one with Reconstruct ▸ Dense Model, or import one' : parsed.error || null
        "
        @click="run"
      >
        Transform
      </button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/modal.css"></style>
<style scoped>
.mono {
  font-family: ui-monospace, 'Cascadia Code', monospace;
  resize: vertical;
}
</style>
