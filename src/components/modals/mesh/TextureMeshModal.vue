<script setup>
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import PresetCards from '../ui/PresetCards.vue'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { useSourcePick, meshOptionLabel } from '../../../composables/useSourcePick.js'
import { TEXTURE_DEFAULTS, TEXTURE_PRESETS, TEXTURE_PRESET_META } from '../../../core/defaults.user.js'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { textureEffects, textureShorts } from '../../../core/stepEffects/texture.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { textureRunSettings } from '../../../core/runSettings.js'
import { checkNumberFields } from '../../../utils/numberFields.js'

// Texture Mesh (Tools ▸ Mesh ▾): a photo texture from the registered cameras
// (core/products/texture/, dev/planning/plan-texture.md). Non-destructive: adds a NEW
// textured mesh.
const props = defineProps({
  meshes: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
  cameraCount: { type: Number, default: 0 },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('texture-mesh', TEXTURE_DEFAULTS)
const settings = dialog.settings
// Quality cards: texel scale and the atlas's page cap (deltas; Full ≡ the defaults).
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: TEXTURE_DEFAULTS,
  presets: TEXTURE_PRESETS,
  cards: TEXTURE_PRESET_META,
  initialId: 'high',
})
// Settings ▸ Compute: the WebGPU depth pass and the memory gate the page count obeys.
const { useGpu, memBudgetBytes } = useComputeSettings()
const { id: sourceId, item: source } = useSourcePick(() => props.meshes, { initialId: props.initialId })
const PAGE_SIZES = [2048, 4096, 8192]
const UNSEEN = [
  { value: 'colour', label: 'Flat colour' },
  { value: 'remove', label: 'Remove' },
]
const RESOLUTIONS = [
  { value: 1, label: 'Native photo pixels' },
  { value: 0.5, label: 'Half' },
  { value: 0.25, label: 'Quarter' },
]
// The numbers as their inputs allow them (a blank Seam penalty reached the run as '').
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    smoothness: { label: 'Seam penalty', min: 0, max: 5 },
    maxPages: { label: 'Maximum pages', min: 1, max: 64, integer: true },
  }),
)
const valid = computed(() => source.value && props.cameraCount > 0 && numbers.value.valid)
const textured = computed(() => !!source.value?.texture)
// What each step does to this project (core/stepEffects/texture.js).
const effects = computed(() =>
  withShorts(
    textureEffects(settings.value, { triangles: source.value?.count ?? 0, cameras: props.cameraCount }),
    textureShorts(settings.value, { triangles: source.value?.count ?? 0, cameras: props.cameraCount }),
  ),
)

function run() {
  dialog.remember()
  emit('run', {
    sourceId: sourceId.value,
    settings: textureRunSettings(settings.value, { useGpu: useGpu.value, memBudgetBytes: memBudgetBytes.value }),
    name: `${source.value?.name ?? 'Mesh'} (textured)`,
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('texture-mesh')
</script>

<template>
  <ModalShell title="Texture Mesh" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!meshes.length" kind="mesh" />
    <template v-else>
      <SettingsGroup title="Source">
        <SourcePicker
          id="tex-src"
          v-model="sourceId"
          label="Mesh"
          :items="meshes"
          :option-label="meshOptionLabel"
          hint="The result is a new textured mesh; this one is left untouched. A few hundred thousand triangles texture best: decimate a large mesh first."
        />
        <p v-if="textured" class="field-hint">
          This mesh is already textured; texturing it again starts from its geometry.
        </p>
        <p v-if="!cameraCount" class="warn-box">Texturing needs registered cameras: build the sparse model first.</p>
      </SettingsGroup>
      <PresetCards
        :model-value="activePreset"
        :base-id="baseId"
        :presets="TEXTURE_PRESET_META"
        @select="selectPreset"
      />

      <SettingsStep step="1" title="Which photos see each triangle" :effect="effects.visibility" :more="2">
        <template #tuning>
          <SettingsField hint="Masked pixels (people, sky, the drone's legs) are never used.">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="useMasks"
                :value="settings.useMasks"
                :default-value="TEXTURE_DEFAULTS.useMasks"
                >Use masks</FieldHelp
              ></template
            >
            <label class="checkbox-row"
              ><input v-model="settings.useMasks" type="checkbox" class="checkbox" /> Leave masked pixels out</label
            >
          </SettingsField>
          <SettingsField hint="For people, vehicles or anything else that moved between photos.">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="photoConsistency"
                :value="settings.photoConsistency"
                :default-value="TEXTURE_DEFAULTS.photoConsistency"
                >Ignore what only some photos see</FieldHelp
              ></template
            >
            <label class="checkbox-row"
              ><input v-model="settings.photoConsistency" type="checkbox" class="checkbox" /> Check each face's photos
              against each other</label
            >
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep step="2" title="Choose one photo per triangle" :effect="effects.selection" :more="2">
        <template #tuning>
          <SettingsField label-for="tex-unseen">
            <template #label><FieldHelp op="texture-mesh" param="unseen">Faces no photo sees</FieldHelp></template>
            <select id="tex-unseen" v-model="settings.unseen" class="field-input field-select">
              <option v-for="u in UNSEEN" :key="u.value" :value="u.value">{{ u.label }}</option>
            </select>
          </SettingsField>
          <SettingsField label-for="tex-smooth">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="smoothness"
                :value="settings.smoothness"
                :default-value="TEXTURE_DEFAULTS.smoothness"
                >Seam penalty</FieldHelp
              ></template
            >
            <input
              id="tex-smooth"
              v-model.number="settings.smoothness"
              :aria-invalid="numbers.bad.smoothness"
              type="number"
              min="0"
              max="5"
              step="0.1"
              class="field-input"
            />
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep step="3" title="Pack the atlas" :effect="effects.atlas" :more="3">
        <template #tuning>
          <SettingsField label-for="tex-res">
            <template #label><FieldHelp op="texture-mesh" param="maxScale">Texture resolution</FieldHelp></template>
            <select id="tex-res" v-model.number="settings.maxScale" class="field-input field-select">
              <option v-for="r in RESOLUTIONS" :key="r.value" :value="r.value">{{ r.label }}</option>
            </select>
          </SettingsField>
          <SettingsField label-for="tex-page" unit="px">
            <template #label><FieldHelp op="texture-mesh" param="pageSize">Page size</FieldHelp></template>
            <select id="tex-page" v-model.number="settings.pageSize" class="field-input field-select">
              <option v-for="p in PAGE_SIZES" :key="p" :value="p">{{ p }} × {{ p }}</option>
            </select>
          </SettingsField>
          <SettingsField label-for="tex-pages" unit="pages">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="maxPages"
                :value="settings.maxPages"
                :default-value="TEXTURE_DEFAULTS.maxPages"
                >Maximum pages</FieldHelp
              ></template
            >
            <input
              id="tex-pages"
              v-model.number="settings.maxPages"
              :aria-invalid="numbers.bad.maxPages"
              type="number"
              min="1"
              max="64"
              step="1"
              class="field-input"
            />
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep step="4" title="Level colours" :effect="effects.colour" :inactive="!settings.levelColours">
        <SettingsField hint="Matches the exposure and white balance of neighbouring photos.">
          <template #label
            ><FieldHelp
              op="texture-mesh"
              param="levelColours"
              :value="settings.levelColours"
              :default-value="TEXTURE_DEFAULTS.levelColours"
              >Level colours</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.levelColours" type="checkbox" class="checkbox" /> Balance the photos</label
          >
        </SettingsField>
      </SettingsStep>
    </template>
    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">Cancel</button>
      <button
        class="btn btn-primary"
        :disabled="!valid"
        :title="
          !source
            ? 'No mesh yet: build one with Reconstruct ▸ Mesh, or import one'
            : !cameraCount
              ? 'Needs a sparse model with cameras (Reconstruct ▸ Sparse Model)'
              : valid
                ? null
                : numbers.reason
        "
        @click="run"
      >
        Texture
      </button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/modal.css"></style>
