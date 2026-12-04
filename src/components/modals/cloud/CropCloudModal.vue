<script setup>
import FieldHelp from '../../guide/FieldHelp.vue'
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import WarnBox from '../ui/WarnBox.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, cloudOptionLabel, meshOptionLabel } from '../../../composables/useSourcePick.js'
import { CROP_CLOUD_DEFAULTS } from '../../../core/defaults.user.js'
import { cropCloudEffects } from '../../../core/stepEffects/cropCloud.js'
import { cloudBounds, cloudCount } from '../../../core/products/cloudEdit.js'

// Crop Cloud — keep the points inside (or outside) an axis-aligned box. Editing is
// non-destructive: the run adds a NEW cloud and leaves the source alone. With
// `mesh`, the same box crops a mesh (Tools ▸ Mesh ▾ ▸ Crop): a triangle survives
// when all three corners are inside (core/products/meshEdit.js `cropMesh`), and the
// live count counts vertices.
//
// `clouds` are the editable clouds (kind:'dense', computed or imported) — sparse
// clouds are deliberately not croppable, see core/products/cloudEdit.js.
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  mesh: { type: Boolean, default: false },
  initialId: { type: String, default: null },
})

const emit = defineEmits(['close', 'run'])

const settings = ref({ ...CROP_CLOUD_DEFAULTS })
const { id: sourceId, item: picked } = useSourcePick(() => props.clouds, { initialId: props.initialId })
// The points the box is tested against: a cloud's points, or a mesh's vertices.
const source = computed(() =>
  picked.value && props.mesh ? { count: picked.value.nVerts, pos: picked.value.pos } : picked.value,
)
// A streamed cloud (core/lod/streamed.js): no points in memory, its octree has the
// extent, and the crop copies the box out of the octree into a new cloud.
const streamed = computed(() => !!(source.value && !source.value.pos && source.value.lod))
const noun = computed(() => (props.mesh ? 'vertices' : 'points'))

const AXES = [
  { key: 'X', min: 'minX', max: 'maxX' },
  { key: 'Y', min: 'minY', max: 'maxY' },
  { key: 'Z', min: 'minZ', max: 'maxZ' },
]

// Prefill the box from the source's own bbox, so the initial state is "keep
// everything" and the user shrinks from there rather than guessing coordinates.
function fillFromBounds() {
  const lb = streamed.value ? source.value.lod.bounds : null
  const b = lb
    ? { minX: lb.min[0], minY: lb.min[1], minZ: lb.min[2], maxX: lb.max[0], maxY: lb.max[1], maxZ: lb.max[2] }
    : source.value
      ? cloudBounds(source.value)
      : null
  if (!b) return
  const r = (v) => Number(v.toFixed(3))
  settings.value = {
    ...settings.value,
    minX: r(b.minX),
    minY: r(b.minY),
    minZ: r(b.minZ),
    maxX: r(b.maxX),
    maxY: r(b.maxY),
    maxZ: r(b.maxZ),
  }
}
watch(source, fillFromBounds, { immediate: true })

// ── Live kept-point count ───────────────────────────────────────────────────
// A bbox test is one linear pass, so a debounced main-thread count is affordable
// and makes the numeric fields legible. Above the guard it is not — a 20 M+ pass on
// every keystroke would jank the UI — so we say "run to see" rather than freeze.
const LIVE_COUNT_LIMIT = 20_000_000
const liveKept = ref(null)
const countable = computed(
  () => !streamed.value && cloudCount(source.value) > 0 && cloudCount(source.value) <= LIVE_COUNT_LIMIT,
)
let timer = null

function recount() {
  if (!countable.value) {
    liveKept.value = null
    return
  }
  const { pos } = source.value
  const n = cloudCount(source.value)
  const s = settings.value
  const lo = [s.minX, s.minY, s.minZ].map((v) => (Number.isFinite(v) ? v : -Infinity))
  const hi = [s.maxX, s.maxY, s.maxZ].map((v) => (Number.isFinite(v) ? v : Infinity))
  let kept = 0
  for (let i = 0; i < n; i++) {
    const inside =
      pos[i * 3] >= lo[0] &&
      pos[i * 3] <= hi[0] &&
      pos[i * 3 + 1] >= lo[1] &&
      pos[i * 3 + 1] <= hi[1] &&
      pos[i * 3 + 2] >= lo[2] &&
      pos[i * 3 + 2] <= hi[2]
    if (inside !== s.invert) kept++
  }
  liveKept.value = kept
}
watch(
  [settings, source],
  () => {
    clearTimeout(timer)
    timer = setTimeout(recount, 250)
  },
  { deep: true, immediate: true },
)
onBeforeUnmount(() => clearTimeout(timer))

const sourceCount = computed(() => cloudCount(source.value))
// What each step does to this cloud or mesh (core/stepEffects/cropCloud.js).
const effects = computed(() =>
  cropCloudEffects(settings.value, {
    kept: liveKept.value,
    total: sourceCount.value,
    noun: noun.value,
    mesh: props.mesh,
    streamed: streamed.value,
  }),
)

function run() {
  const s = settings.value
  const num = (v) => (Number.isFinite(v) ? v : null)
  emit('run', {
    sourceIds: [sourceId.value],
    settings: {
      min: [num(s.minX), num(s.minY), num(s.minZ)],
      max: [num(s.maxX), num(s.maxY), num(s.maxZ)],
      invert: !!s.invert,
    },
    name: `${picked.value?.name ?? (props.mesh ? 'Mesh' : 'Cloud')} (cropped)`,
  })
}
</script>

<template>
  <ModalShell :title="mesh ? 'Crop Mesh' : 'Crop Cloud'" @close="emit('close')">
    <NoSourceWarn v-if="!clouds.length && mesh" kind="mesh" />
    <WarnBox v-else-if="!clouds.length">
      No editable point cloud. Build one (<strong>Reconstruct ▸ Dense Model</strong>) or import one first — cropping
      applies to dense clouds; a sparse cloud carries the view-tracks the later stages read and is left intact on
      purpose.
    </WarnBox>

    <template v-else>
      <SettingsGroup title="Source">
        <SourcePicker
          id="crop-src"
          v-model="sourceId"
          :label="mesh ? 'Mesh' : 'Cloud'"
          :items="clouds"
          :option-label="mesh ? meshOptionLabel : cloudOptionLabel"
          :hint="
            mesh
              ? 'The crop adds a new mesh; this one is left untouched.'
              : 'The crop adds a new cloud; this one is left untouched.'
          "
        />
      </SettingsGroup>

      <SettingsStep step="1" title="Set the box" :effect="effects.box">
        <SettingsField v-for="a in AXES" :key="a.key" hint="Leave a field empty to leave that side unbounded.">
          <template #label
            ><FieldHelp op="crop-cloud" param="box">{{ a.key }}</FieldHelp></template
          >
          <div class="input-row">
            <input v-model.number="settings[a.min]" type="number" step="any" class="field-input" placeholder="min" />
            <input v-model.number="settings[a.max]" type="number" step="any" class="field-input" placeholder="max" />
          </div>
        </SettingsField>
        <SettingsField hint="Reset the box to the full extent of the source.">
          <button type="button" class="btn" @click="fillFromBounds">Use full extent</button>
        </SettingsField>
      </SettingsStep>
      <SettingsStep step="2" title="Keep" :effect="effects.keep">
        <label class="checkbox-row">
          <input v-model="settings.invert" type="checkbox" class="checkbox" />
          <FieldHelp op="crop-cloud" param="invert" :value="settings.invert" :default-value="CROP_CLOUD_DEFAULTS.invert"
            >Keep outside the box instead</FieldHelp
          ></label
        >
      </SettingsStep>
    </template>

    <template #footer>
      <button class="btn" @click="emit('close')">Cancel</button>
      <button
        class="btn btn-primary"
        :disabled="!source || liveKept === 0"
        :title="
          !source
            ? mesh
              ? 'No mesh yet: build one with Reconstruct ▸ Mesh, or import one'
              : 'No dense cloud yet: build one with Reconstruct ▸ Dense Model, or import one'
            : liveKept === 0
              ? settings.invert
                ? `The box holds every one of its ${noun}: shrink it, or turn off Keep outside the box`
                : `The crop keeps no ${noun}: move or resize the region`
              : null
        "
        @click="run"
      >
        Crop
      </button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/modal.css"></style>
