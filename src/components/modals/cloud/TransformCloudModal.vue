<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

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
import { msg } from '../../../core/i18n/msg.js'
import { t, tx } from '../../../composables/useI18n.js'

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
const MODES = computed(() => [
  { id: 'params', label: t('transformCloud.mode.params') },
  { id: 'matrix', label: t('transformCloud.mode.matrix') },
])
const p = ref({ tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, scale: 1, pivot: 'centre' })
const matrixText = ref('1 0 0 0\n0 1 0 0\n0 0 1 0\n0 0 0 1')

const centre = computed(() => {
  // A streamed cloud (no resident points) has its octree's bounds.
  const lb = !source.value?.pos ? source.value?.lod?.bounds : null
  if (lb) return [0, 1, 2].map((k) => (lb.min[k] + lb.max[k]) / 2)
  const b = source.value ? cloudBounds(source.value) : null
  return b ? [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2] : [0, 0, 0]
})

// Parse/validate live, so a typo is explained before Run. `error` is the reason in words,
// `note` a message.
const parsed = computed(() => {
  try {
    if (mode.value === 'matrix') {
      const tf = parseMatrixText(matrixText.value)
      return {
        matrix: tf.matrix,
        note: tf.isSimilarity ? '' : msg('transformCloud.effect.notSimilarity'),
      }
    }
    const v = p.value
    // A blank field would reach the matrix as NaN.
    const numbers = checkNumberFields(v, {
      tx: { label: { key: 'transformCloud.field.moveX' } },
      ty: { label: { key: 'transformCloud.field.moveY' } },
      tz: { label: { key: 'transformCloud.field.moveZ' } },
      rx: { label: { key: 'transformCloud.field.rotateX' } },
      ry: { label: { key: 'transformCloud.field.rotateY' } },
      rz: { label: { key: 'transformCloud.field.rotateZ' } },
      scale: { label: { key: 'transformCloud.field.scale' }, min: 0.000001 },
    })
    if (!numbers.valid) return { error: t('common.invalidNumbers', { fields: numbers.invalid.map((f) => f.label) }) }
    const tf = transformFromEuler({
      translate: [v.tx, v.ty, v.tz],
      rotateDeg: [v.rx, v.ry, v.rz],
      scale: v.scale,
      pivot: v.pivot === 'centre' ? centre.value : [0, 0, 0],
    })
    return { matrix: matrixFromTransform(tf), note: '' }
  } catch (err) {
    return { error: err.msg ? tx(err.msg) : err.message }
  }
})
// What each step does (core/stepEffects/transformCloud.js).
const effects = computed(() => transformCloudEffects(p.value, { mode: mode.value, parsed: parsed.value }))
// Why the run button is greyed out.
const blocked = computed(() => (!source.value ? t('common.need.denseCloud') : parsed.value.error || ''))

function run() {
  emit('run', {
    sourceIds: [sourceId.value],
    settings: { matrix: parsed.value.matrix },
    name: t('transformCloud.resultName', { name: source.value?.name ?? t('transformCloud.source') }),
  })
}
</script>

<template>
  <ModalShell :title="t('transformCloud.title')" @close="emit('close')">
    <NoSourceWarn v-if="!clouds.length" kind="cloud" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="tf-src"
          v-model="sourceId"
          :label="t('transformCloud.source')"
          :items="clouds"
          :hint="t('transformCloud.sourceHint')"
        />
        <SettingsField>
          <template #label
            ><FieldHelp op="transform-cloud" param="mode">{{ t('transformCloud.defineBy') }}</FieldHelp></template
          >
          <SegmentedControl v-model="mode" :options="MODES" />
        </SettingsField>
      </SettingsGroup>

      <template v-if="mode === 'params'">
        <SettingsStep step="1" :title="t('transformCloud.step.rotate')" :effect="effects.rotate">
          <SettingsField unit="°" :hint="t('transformCloud.field.rotateHint')">
            <template #label
              ><FieldHelp op="transform-cloud" param="rotate">{{
                t('transformCloud.field.rotate')
              }}</FieldHelp></template
            >
            <div class="input-row">
              <input
                v-model.number="p.rx"
                type="number"
                step="any"
                class="field-input"
                :aria-label="t('transformCloud.field.rotateX')"
              />
              <input
                v-model.number="p.ry"
                type="number"
                step="any"
                class="field-input"
                :aria-label="t('transformCloud.field.rotateY')"
              />
              <input
                v-model.number="p.rz"
                type="number"
                step="any"
                class="field-input"
                :aria-label="t('transformCloud.field.rotateZ')"
              />
            </div>
          </SettingsField>
          <SettingsField label-for="tf-scale" unit="×">
            <template #label
              ><FieldHelp op="transform-cloud" param="scale">{{ t('transformCloud.field.scale') }}</FieldHelp></template
            >
            <input id="tf-scale" v-model.number="p.scale" type="number" min="0.000001" step="any" class="field-input" />
          </SettingsField>
          <SettingsField label-for="tf-pivot">
            <template #label
              ><FieldHelp op="transform-cloud" param="pivot">{{ t('transformCloud.field.pivot') }}</FieldHelp></template
            >
            <select id="tf-pivot" v-model="p.pivot" class="field-select">
              <option value="centre">{{ t('transformCloud.field.pivotCentre') }}</option>
              <option value="origin">{{ t('transformCloud.field.pivotOrigin') }}</option>
            </select>
          </SettingsField>
        </SettingsStep>
        <SettingsStep step="2" :title="t('transformCloud.step.move')" :effect="effects.move">
          <SettingsField :hint="t('transformCloud.field.moveHint')">
            <template #label
              ><FieldHelp op="transform-cloud" param="move">{{ t('transformCloud.field.move') }}</FieldHelp></template
            >
            <div class="input-row">
              <input
                v-model.number="p.tx"
                type="number"
                step="any"
                class="field-input"
                :aria-label="t('transformCloud.field.moveX')"
              />
              <input
                v-model.number="p.ty"
                type="number"
                step="any"
                class="field-input"
                :aria-label="t('transformCloud.field.moveY')"
              />
              <input
                v-model.number="p.tz"
                type="number"
                step="any"
                class="field-input"
                :aria-label="t('transformCloud.field.moveZ')"
              />
            </div>
          </SettingsField>
        </SettingsStep>
      </template>
      <SettingsStep v-else step="1" :title="t('transformCloud.step.matrix')" :effect="effects.matrix">
        <SettingsField label-for="tf-matrix" :hint="t('transformCloud.field.matrixHint')">
          <template #label
            ><FieldHelp op="transform-cloud" param="matrix">{{ t('transformCloud.field.matrix') }}</FieldHelp></template
          >
          <textarea id="tf-matrix" v-model="matrixText" rows="4" class="field-input mono" spellcheck="false" />
        </SettingsField>
      </SettingsStep>
      <WarnBox v-if="mode === 'params' && parsed.error">{{ parsed.error }}</WarnBox>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('transformCloud.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.mono {
  font-family: ui-monospace, 'Cascadia Code', monospace;
  resize: vertical;
}
</style>
