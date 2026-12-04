<script setup>
import { ref, computed, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import SegmentedControl from '../ui/SegmentedControl.vue'
import PresetCards from '../ui/PresetCards.vue'
import WarnBox from '../ui/WarnBox.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import { useDatasetRecommendations } from '../../../composables/useDatasetRecommendations.js'
import { useRecommendedPreset } from '../../../composables/useRecommendedPreset.js'
import { usePresetSettings, presetOwnedKeys } from '../../../composables/usePresetSettings.js'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import {
  DETECT_SIFT_DEFAULTS,
  DETECT_SIFT_PRESETS,
  DETECT_PRESET_META,
  DETECT_DEFAULTS_BY_DETECTOR,
  DETECT_PRESETS_BY_DETECTOR,
} from '../../../core/defaults.user.js'
import { DETECT_TUNING } from '../../../core/tuning.js'
import { PYRAMID_TUNING } from '../../../core/io/rasterPyramid.js'
import { LEARNED_DETECTORS, learnedDetector, detectorLabel } from '../../../core/features/learnedDetectors.js'
import { MODELS, isRedistributable } from '../../../core/models/registry.js'
import { planDetection, planImageDetection } from '../../../core/features/detectPlan.js'
import { detectBand, effectiveDimMode } from '../../../core/features/detectResolution.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { fmtCount } from '../../../core/stepEffects/format.js'

const props = defineProps({
  // Current image list — used to warn when Append mode would leave a mix of
  // detectors (e.g. some SIFT, some DISK), which breaks LightGlue.
  images: { type: Array, default: () => [] },
  // The sidebar's Detect features… on a selection: only these image ids, detected again
  // (null: the Mode decides). And how many of them the sparse model holds.
  onlyIds: { type: Array, default: null },
  inModel: { type: Number, default: 0 },
  // The project's scene type: Scale with image size uses the close-range band in an
  // object project (core/features/detectResolution.js detectBand).
  sceneType: { type: String, default: null },
})

const emit = defineEmits(['close', 'run'])
const { recommendations } = useDatasetRecommendations()
// The machine compute budget bounds how many images SIFT runs at once (injected at run()).
const { memBudgetBytes } = useComputeSettings()

const limited = computed(() => !!props.onlyIds?.length)
// A selection is detected again, whatever it holds now.
const overwrite = ref(!!props.onlyIds?.length)
const modeOptions = [
  { id: false, label: 'Append' },
  { id: true, label: 'Overwrite' },
]
// A selection detected again starts on the detector the other images use, so their
// descriptors stay one kind (LightGlue needs one learned detector across all images).
const otherDetectors = computed(() =>
  props.onlyIds?.length
    ? props.images
        .filter((img) => img.kpStatus === 'done' && !props.onlyIds.includes(img.id))
        .map((img) => img.detector ?? 'sift')
    : [],
)
const mostUsed = (list) => {
  const n = new Map()
  for (const d of list) n.set(d, (n.get(d) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}
const detector = ref(mostUsed(otherDetectors.value) ?? 'sift')
// The other images' detector, when the selection would get another one.
const selectionMix = computed(() => {
  const other = mostUsed(otherDetectors.value)
  return limited.value && other && other !== detector.value ? other : null
})

// Images already detected with a *different* detector than the one selected. In
// Append mode these are skipped (kpStatus === 'done'), so their old descriptors
// survive — a silent footgun for LightGlue, which needs one learned detector. Overwrite
// re-detects everything, so the warning only applies to Append.
const staleDetectorImages = computed(() =>
  props.images.filter((img) => img.kpStatus === 'done' && (img.detector ?? 'sift') !== detector.value),
)
const showMixWarning = computed(
  () => !overwrite.value && staleDetectorImages.value.length > 0 && !nothingToDetect.value,
)
// Append on a project whose every image already has keypoints: the run would skip them all.
const nothingToDetect = computed(() => !limited.value && props.images.length > 0 && runImages.value.length === 0)

// A learned detector's GPU path (ONNX Runtime's WebGPU EP) is gated to Chromium in
// core/features/ort.js (resolveBackend) — on Safari/Firefox it always runs on
// CPU WASM (threaded when the page is cross-origin isolated).
// Surface that here, before the user commits to a slow run.
const isChromium = /Chrome\//.test(globalThis.navigator?.userAgent || '')

// Tiling (Advanced): 'off' | 'auto' | 'manual'. When on, the image is first resized to
// the detection resolution and THAT raster is cut into overlapping tiles, detected
// per tile and merged — it bounds memory (the learned detectors' WebGPU OOM) but adds
// no resolution. `tileSize` 0 means auto-derive; each tile keeps only keypoints
// ≥ `overlap`/2 from a cut.
// Prefill from the single source of truth (see core/defaults.user.js). Cloned so
// edits don't mutate the shared constants.
const siftSettings = ref({ ...DETECT_SIFT_DEFAULTS })
// One settings object per learned detector, so switching detectors keeps each
// one's edits (and never carries SIFT's keypoint budget into LightGlue's O(N²)).
const learnedSettings = ref(
  Object.fromEntries(Object.keys(LEARNED_DETECTORS).map((id) => [id, { ...DETECT_DEFAULTS_BY_DETECTOR[id] }])),
)

// The last run's settings and saved presets (useDialogSettings), kept flat: the detector
// and every detector's own settings under its id ('sift.maxDim', 'aliked.maxKeypoints'),
// so a preset brings back each detector as it was. Append / Overwrite follows the
// project each time and is not kept.
const flatDefaults = {
  detector: 'sift',
  ...Object.fromEntries(
    Object.entries({ sift: DETECT_SIFT_DEFAULTS, ...DETECT_DEFAULTS_BY_DETECTOR }).flatMap(([id, d]) =>
      Object.entries(d).map(([k, v]) => [`${id}.${k}`, v]),
    ),
  ),
}
const dialog = useDialogSettings('detect-features', flatDefaults)
const pick = (flat, id) =>
  Object.fromEntries(
    Object.entries(flat)
      .filter(([k]) => k.startsWith(`${id}.`))
      .map(([k, v]) => [k.slice(id.length + 1), v]),
  )
const toFlat = () => ({
  detector: detector.value,
  ...Object.fromEntries(Object.entries(siftSettings.value).map(([k, v]) => [`sift.${k}`, v])),
  ...Object.fromEntries(
    Object.entries(learnedSettings.value).flatMap(([id, d]) => Object.entries(d).map(([k, v]) => [`${id}.${k}`, v])),
  ),
})
function fromFlat(flat) {
  siftSettings.value = { ...DETECT_SIFT_DEFAULTS, ...pick(flat, 'sift') }
  learnedSettings.value = Object.fromEntries(
    Object.keys(LEARNED_DETECTORS).map((id) => [id, { ...DETECT_DEFAULTS_BY_DETECTOR[id], ...pick(flat, id) }]),
  )
  // A selection detected again keeps the detector the other images use.
  detector.value = mostUsed(otherDetectors.value) ?? flat.detector ?? 'sift'
}
fromFlat(dialog.settings.value)
// Both ways, and only on a real change: the saved settings arriving (or a preset)
// land in the detectors' objects; an edit there lands in the kept set.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
watch(
  () => dialog.settings.value,
  (flat) => {
    if (!same(flat, toFlat())) fromFlat(flat)
  },
  { deep: true },
)
watch(
  [detector, siftSettings, learnedSettings],
  () => {
    const flat = toFlat()
    if (!same(flat, dialog.settings.value)) dialog.settings.value = flat
  },
  { deep: true },
)

const detectors = [
  { id: 'sift', label: 'SIFT' },
  ...Object.values(LEARNED_DETECTORS).map((d) => ({
    id: d.id,
    // A detector whose weights websfm cannot ship says so where it is chosen.
    label: `${d.label} (learned${isRedistributable(d.modelId) ? '' : ', non-commercial'})`,
  })),
]

const settings = computed(() => {
  // `preset` rides along so the store can pick the auto-resolution band (its floor
  // is that preset's absolute maxDim). `baseId`, not `activePreset`: an edited
  // preset still belongs to the band the user last chose, and 'custom' has none.
  // The dataset-derived card is not one of `detectResolution.js`'s bands (which
  // are compute ceilings per *quality* preset), so it reports the balanced band
  // rather than silently falling through to it inside core.
  const base = { preset: baseId.value === 'recommended' ? 'medium' : baseId.value, sceneType: props.sceneType }
  return { ...base, ...activeSettings.value }
})

// Quality presets apply to whichever detector is active (deltas over that detector's
// defaults). `activePreset` derives from the active settings, so editing a key the
// presets set flips to Custom.
const learnedSpec = computed(() => learnedDetector(detector.value))
const isLearned = computed(() => !!learnedSpec.value)
const learnedLabel = computed(() => detectorLabel(detector.value))
// The active detector's settings object, read and replaced as a whole.
const activeSettings = computed({
  get: () => (isLearned.value ? learnedSettings.value[detector.value] : siftSettings.value),
  set: (v) => {
    if (isLearned.value) learnedSettings.value = { ...learnedSettings.value, [detector.value]: v }
    else siftSettings.value = v
  },
})
// Reactive object of the active learned detector, for v-model in the template.
const lp = computed(() => learnedSettings.value[detector.value] ?? {})
const presetMap = computed(() => DETECT_PRESETS_BY_DETECTOR[detector.value] ?? DETECT_SIFT_PRESETS)
const presetBase = computed(() => DETECT_DEFAULTS_BY_DETECTOR[detector.value] ?? DETECT_SIFT_DEFAULTS)
// Licence note for a learned detector whose weights websfm does not distribute.
const restrictedModel = computed(() =>
  learnedSpec.value && !isRedistributable(learnedSpec.value.modelId) ? MODELS[learnedSpec.value.modelId] : null,
)
// Writable proxy onto the active detector's resolution rule, kept in script.
const maxDimMode = computed({
  get: () => activeSettings.value.maxDimMode ?? 'absolute',
  set: (v) => {
    activeSettings.value = { ...activeSettings.value, maxDimMode: v }
  },
})
// The rule that applies in this project: By project type resolves to one of the others.
const appliedDimMode = computed(() => effectiveDimMode({ ...settings.value, detector: detector.value }))
const dimModeHint = computed(() => {
  if (maxDimMode.value === 'scene')
    return (
      'Scale with image size in an object project, fixed for all images in an aerial one. ' +
      (appliedDimMode.value === 'auto' ? 'This project: scaled.' : 'This project: fixed.')
    )
  return maxDimMode.value === 'auto'
    ? 'Each image is detected at a fraction of its own size, never below the value below. Best for close-range photos, mixed sizes and very large images such as film scans.'
    : 'Every image is reduced to the same long side, whatever its native size. Smaller images are never enlarged.'
})

// Run stays disabled while a field of the ACTIVE detector is blank or out of range
// (rules = the inputs' own min/max/step); tiling fields only while they are shown.
const numbers = computed(() => {
  const s = activeSettings.value
  return checkNumberFields(s, {
    maxDim: {
      label: appliedDimMode.value === 'auto' ? 'Minimum resolution' : 'Detection resolution',
      min: 100,
      integer: true,
    },
    tileSize: { label: 'Max tile size', min: 256, max: 4096, integer: true, when: s.tiling === 'manual' },
    overlap: { label: 'Tile overlap', min: 0, max: 512, integer: true, when: s.tiling !== 'off' },
    contrastThreshold: { label: 'Contrast threshold', min: 0.001, max: 0.5, when: !isLearned.value },
    maxKeypoints: isLearned.value
      ? { label: 'Max keypoints', min: 128, integer: true }
      : { label: 'Max keypoints', min: 100, integer: true },
  })
})

// No upper limit on the keypoint caps: the user decides. The hints say what a large
// value costs in matching against the default, both being per-pair work.
const workVs = (n, base) => {
  const x = (Number(n) / base) ** 2
  return Number.isFinite(x) && x >= 1.5
    ? ` ${fmtCount(n)} is about ${fmtCount(Math.round(x))}× the work of ${fmtCount(base)}.`
    : ''
}
const siftKeypointCost = computed(() => {
  const extra = workVs(siftSettings.value.maxKeypoints, DETECT_SIFT_DEFAULTS.maxKeypoints)
  return extra ? `Matching a pair grows with both photos' keypoints:${extra}` : ''
})
const learnedKeypointCost = computed(
  () =>
    'LightGlue matching time grows with the square of this.' +
    workVs(lp.value.maxKeypoints, presetBase.value.maxKeypoints),
)

const detectRecommendations = computed(() => {
  const out = { ...recommendations.value.detect }
  // U2's keypoint budget is explicitly in SIFT units; applying it to a learned
  // detector would violate LightGlue's much tighter attention budget.
  if (isLearned.value) delete out.maxKeypoints
  return out
})
const DETECT_RECOMMENDATION_LABELS = {
  maxDim: 'Detection resolution',
  maxKeypoints: 'Max keypoints',
  tiling: 'Tiling',
  tileSize: 'Tile size',
}
// The derived knobs are the same ones the quality presets tune, so the
// recommendation is offered as one more card rather than a banner above them.
const {
  RECOMMENDED_PRESET_ID,
  patch: recommendedPatch,
  withRecommended,
  logApplied,
} = useRecommendedPreset({
  stage: 'detection',
  source: 'Detection',
  recommendations: detectRecommendations,
  defaults: presetBase,
  labels: DETECT_RECOMMENDATION_LABELS,
})
const presetCards = computed(() => withRecommended(DETECT_PRESET_META))

// A card (and Reset) restores every detector setting except `maxDimMode`: that is a
// mode, not a quality delta, so picking "Detailed" keeps the resolution rule and
// switching it does not flip the card to Custom.
// Recommended is checked first (it is the more specific claim) — it only exists
// when it differs from the defaults, but it can coincide with another preset.
const {
  baseId,
  activePreset,
  selectPreset: applyPreset,
} = usePresetSettings({
  settings: activeSettings,
  defaults: presetBase,
  presets: () => ({ ...presetMap.value, [RECOMMENDED_PRESET_ID]: recommendedPatch.value }),
  cards: presetCards,
  ownedKeys: () =>
    [
      ...new Set([
        ...Object.keys(presetBase.value),
        ...presetOwnedKeys({ ...presetMap.value, [RECOMMENDED_PRESET_ID]: recommendedPatch.value }),
      ]),
    ].filter((k) => k !== 'maxDimMode'),
})

function selectPreset(id) {
  applyPreset(id)
  if (id === RECOMMENDED_PRESET_ID) logApplied()
}

// Learned detectors are fully convolutional, so a single untiled pass on a very large
// network input overflows ONNX Runtime's int32 tensor-size math and OrtRun fails
// outright (see DETECT_TUNING.spMaxUntiledInputPx / diskMaxUntiledInputPx /
// alikedMaxUntiledInputPx + the
// backstop in core/features/learnedDetect.js). Flag
// images that would exceed it at the chosen resolution with tiling OFF — the network
// input is the native size downscaled so its longest side ≤ maxDim — so we can offer to
// auto-tile before dispatching instead of letting the run fail per image.
const UNTILED_CEILING_PX = {
  superpoint: DETECT_TUNING.spMaxUntiledInputPx,
  disk: DETECT_TUNING.diskMaxUntiledInputPx,
  aliked: DETECT_TUNING.alikedMaxUntiledInputPx,
}
const untiledCeilingPx = computed(() => UNTILED_CEILING_PX[detector.value] ?? DETECT_TUNING.spMaxUntiledInputPx)
// The images this run will actually touch (Append skips finished ones).
const runImages = computed(() =>
  limited.value
    ? props.images.filter((img) => props.onlyIds.includes(img.id))
    : props.images.filter((img) => overwrite.value || img.kpStatus !== 'done'),
)
const oversizedSpImages = computed(() => {
  if (!isLearned.value || lp.value.tiling !== 'off') return []
  return runImages.value.filter((img) => {
    const w = img.meta?.width,
      h = img.meta?.height
    if (!w || !h) return false
    // Same resolution rule as the run (incl. the auto mode), tiling off.
    const p = planImageDetection(w, h, { ...settings.value, detector: detector.value })
    return p.width * p.height > untiledCeilingPx.value
  })
})

// ── Live readout: what each step does to this project's images ────────────────
// The steps run in a fixed order — resize, tile, detect, keep — and the confusion
// this answers is that tiling acts on the RESIZED image (core/features/detectPlan.js).
const plan = computed(() =>
  planDetection(
    runImages.value.map((img) => ({ width: img.meta?.width, height: img.meta?.height })),
    { ...settings.value, detector: detector.value },
  ),
)
const fmt = (n) => Number(n).toLocaleString('en-US')
const dims = (w, h) => `${fmt(w)}×${fmt(h)}`
// "2 photos (up to 20,000×20,000 px, 400 MP) are" — the start of a limit warning.
const limitPhotos = ({ count, largest: l }) =>
  `${count === 1 ? 'One photo' : `${fmt(count)} photos`} (${count === 1 ? '' : 'up to '}${dims(l.width, l.height)} px, ` +
  `${fmt(Math.round((l.width * l.height) / 1e6))} MP) ${count === 1 ? 'is' : 'are'}`
const tilingOn = computed(() => activeSettings.value.tiling !== 'off')
const tileLimit = computed(() => {
  const t = plan.value?.tileSize
  if (!t?.size) return ''
  return t.exact ? `${fmt(t.size)} px` : `${fmt(t.size)} px or less (fits GPU memory)`
})

// The band Scale with image size applies, said once after the sizes.
const bandNote = computed(() => {
  if (appliedDimMode.value !== 'auto')
    return maxDimMode.value === 'scene'
      ? props.sceneType === 'object'
        ? ' By project type: one size for every image at this preset (the close-range rule is Balanced only).'
        : ' By project type: one size for every image outside an object project.'
      : ''
  const b = detectBand({ ...settings.value, detector: detector.value })
  const share = `${Math.round(b.fraction * 100)} % of each image's long side, ${fmt(b.floorPx)}–${fmt(b.ceilPx)} px`
  return b.closeRange ? ` Close-range project: ${share}.` : ` Scaled: ${share}.`
})
const resizeEffect = computed(() => {
  const p = plan.value
  if (!p) return ''
  return resizeSizes(p) + bandNote.value
})
function resizeSizes(p) {
  const n = p.count
  const range = p.minDetect === p.maxDetect ? `${fmt(p.maxDetect)} px` : `${fmt(p.minDetect)}–${fmt(p.maxDetect)} px`
  if (p.downscaled === 0)
    return `All ${fmt(n)} images run at their native size (${range} long side) — nothing is reduced.`
  const L = p.largest
  return (
    `${fmt(p.downscaled)} of ${fmt(n)} images are reduced before detection, to ${range} on the long side. ` +
    `Largest: ${dims(L.natW, L.natH)} → ${dims(L.width, L.height)} (${Math.round(L.scale * 100)} %).`
  )
}
// Tiling only matters when a detection image is larger than one tile.
const tilingIdle = computed(() => tilingOn.value && plan.value && plan.value.tiled === 0)
const tileEffect = computed(() => {
  const p = plan.value
  if (!tilingOn.value) return 'Off — each detection image is processed in a single pass.'
  if (!p) return `Detection images larger than ${tileLimit.value} are split into overlapping tiles.`
  if (p.tiled === 0) {
    return (
      `No effect at this resolution: the largest detection image (${fmt(p.maxDetect)} px) already fits in one ` +
      `${tileLimit.value} tile. Tiles are cut from the resized image, so raise the detection resolution for tiling to matter.`
    )
  }
  const L = p.largest
  return (
    `${fmt(p.tiled)} of ${fmt(p.count)} images are split into tiles of ${tileLimit.value}` +
    (L.tiles > 1 ? ` — the largest into ${L.tilesX}×${L.tilesY}` : '') +
    '. Tiles are cut from the resized image: tiling saves memory, it does not add resolution.'
  )
})
const detectEffect = computed(() =>
  isLearned.value
    ? `${learnedLabel.value} uses its learned score threshold — nothing to tune here.`
    : siftSettings.value.faintRetry && !tilingOn.value
      ? 'SIFT keeps blobs whose contrast clears the threshold; an image with fewer than half the keypoint cap is detected again at half the threshold.'
      : 'SIFT keeps blobs whose contrast clears the threshold, once per image.',
)
const keepEffect = computed(() => {
  const k = fmt(activeSettings.value.maxKeypoints)
  const where = tilingOn.value && plan.value?.tiled ? ', ranked over the whole image across all tiles' : ''
  return isLearned.value
    ? `The ${k} highest-scoring keypoints per image are kept${where}.`
    : `At most ${k} keypoints per image are kept, largest features first${where}.`
})

// The steps' short facts for the step chain, on the largest image (the strip's caption
// names it); the long effects above are what an open step says.
const largest = computed(() => plan.value?.largest ?? null)
const resizeStep = computed(() => ({
  short: !largest.value
    ? 'resize'
    : largest.value.scale < 1
      ? `${dims(largest.value.width, largest.value.height)} resized`
      : 'not resized',
  long: resizeEffect.value,
}))
const tileStep = computed(() => ({
  short: largest.value?.tiles > 1 ? `${largest.value.tilesX}×${largest.value.tilesY} tiles` : 'one pass',
  long: tileEffect.value,
}))
const detectStep = computed(() => ({ short: isLearned.value ? learnedLabel.value : 'SIFT', long: detectEffect.value }))
const keepStep = computed(() => ({
  short: `≤ ${fmt(activeSettings.value.maxKeypoints)} keypoints`,
  long: keepEffect.value,
}))

// Clicking Run while images are oversized opens a confirmation dialog rather than
// dispatching straight into a failure — the user goes back to adjust Tiling/resolution
// themselves, or runs anyway.
const awaitingOversizeChoice = ref(false)

function doRun() {
  awaitingOversizeChoice.value = false
  dialog.remember()
  emit('run', {
    detector: detector.value,
    overwrite: overwrite.value,
    ...(limited.value ? { onlyIds: [...props.onlyIds] } : {}),
    ...settings.value,
    memBudgetBytes: memBudgetBytes.value,
  })
}
function attemptRun() {
  if (oversizedSpImages.value.length > 0) {
    awaitingOversizeChoice.value = true
    return
  }
  doRun()
}
// Escape / × / backdrop on the dialog underneath must only dismiss the confirmation
// stacked on it ("Go back"), never the whole dialog. The global modal-focus owner
// (utils/modalFocus.js) normally moves focus into the confirmation and makes this
// dialog inert, so this is the backstop for a key that still lands here.
function onShellClose() {
  if (awaitingOversizeChoice.value) awaitingOversizeChoice.value = false
  else emit('close')
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('detect-features')
</script>

<template>
  <ModalShell title="Detect Features" @close="onShellClose">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <SettingsField
      label-for="detector-sel"
      hint="SIFT works on any image; the learned detectors (ALIKED, DISK, SuperPoint) pair with LightGlue matching."
    >
      <template #label><FieldHelp op="detect-features" param="detector">Detector</FieldHelp></template>
      <select id="detector-sel" v-model="detector" class="field-input field-select">
        <option
          v-for="d in detectors"
          :key="d.id"
          :value="d.id"
          :disabled="d.disabled"
          :title="d.disabled ? d.reason || null : null"
        >
          {{ d.label }}
        </option>
      </select>
    </SettingsField>

    <SettingsGroup v-if="limited" title="Source">
      <p class="field-hint">
        Only the {{ runImages.length }} selected image{{ runImages.length === 1 ? '' : 's' }}, detected again: their
        keypoints and the matches on them are replaced.
      </p>
      <WarnBox v-if="selectionMix">
        The other images were detected with <strong>{{ detectorLabel(selectionMix) }}</strong>: with
        <strong>{{ detectorLabel(detector) }}</strong> these would not match them (descriptors of different kinds).
        Choose {{ detectorLabel(selectionMix) }}, or detect every image again.
      </WarnBox>
      <WarnBox v-if="inModel">
        {{ inModel }} of them {{ inModel === 1 ? 'is' : 'are' }} in the sparse model. New features no longer match what
        the model recorded, so Add to the model stops until the model is rebuilt.
      </WarnBox>
    </SettingsGroup>
    <SettingsField
      v-else
      :hint="
        overwrite ? 'Re-detect all images, replacing existing keypoints.' : 'Skip images that already have keypoints.'
      "
    >
      <template #label><FieldHelp op="detect-features" param="overwrite">Mode</FieldHelp></template>
      <SegmentedControl v-model="overwrite" :options="modeOptions" />
    </SettingsField>

    <WarnBox v-if="showMixWarning">
      {{ staleDetectorImages.length }} image{{ staleDetectorImages.length !== 1 ? 's' : '' }} already detected with a
      different detector will be <strong>skipped</strong> in Append mode, leaving a mix of descriptor types. LightGlue
      matching needs every image to use one learned detector — switch to <strong>Overwrite</strong> to make them
      consistent.
    </WarnBox>
    <WarnBox v-if="nothingToDetect">
      Every image already has keypoints, so <strong>Append</strong> has nothing to detect. Choose
      <strong>Overwrite</strong> to detect them again{{
        staleDetectorImages.length ? ` with ${learnedSpec ? learnedLabel : 'SIFT'}` : ''
      }}.
    </WarnBox>

    <WarnBox v-if="restrictedModel">
      {{ learnedLabel }}'s pretrained weights are licensed for
      <strong>non-commercial research only</strong>
      (<a :href="restrictedModel.licenseUrl" target="_blank" rel="noopener noreferrer">license</a>), so WebSfM does not
      ship them — you supply the file once when you first run it. ALIKED and DISK are freely licensed alternatives.
    </WarnBox>

    <WarnBox v-if="isLearned && !isChromium">
      This browser can't run {{ learnedLabel }} on the GPU — WebGPU inference is Chromium-only for now, so it will run
      on the <strong>CPU</strong> (much slower). Use <strong>Chrome or Edge</strong> for GPU speed.
    </WarnBox>

    <!-- Cards, not a select: no value/default on the FieldHelp (the Guide marker's default shows). -->
    <div class="field-label"><FieldHelp op="detect-features" param="preset">Quality preset</FieldHelp></div>
    <PresetCards :model-value="activePreset" :base-id="baseId" :presets="presetCards" @select="selectPreset" />

    <!-- Which image the steps' facts describe: the largest the run will touch. -->
    <div class="plan-strip">
      <template v-if="plan">
        <div class="plan-caption">
          The steps show what happens to the largest of {{ fmt(plan.count) }} image{{ plan.count !== 1 ? 's' : '' }},
          {{ dims(plan.largest.natW, plan.largest.natH)
          }}<span v-if="plan.unknown"> ({{ fmt(plan.unknown) }} without a known size yet)</span>.
        </div>
      </template>
      <div v-else-if="!runImages.length" class="plan-caption">
        Every image already has keypoints — Append mode has nothing to do. Switch to Overwrite to re-detect.
      </div>
      <div v-else class="plan-caption">Image sizes are still being read…</div>
    </div>

    <SettingsStep step="1" title="Resize to detection resolution" :effect="resizeStep" :more="2">
      <template #tuning>
        <SettingsField label-for="maxDimMode" :hint="dimModeHint">
          <template #label><FieldHelp op="detect-features" param="maxDimMode">Resolution rule</FieldHelp></template>
          <select id="maxDimMode" v-model="maxDimMode" class="field-input field-select">
            <option v-if="!isLearned || maxDimMode === 'scene'" value="scene">By project type</option>
            <option value="absolute">Fixed for all images</option>
            <option value="auto">Scale with image size</option>
          </select>
        </SettingsField>

        <SettingsField
          label-for="maxDim"
          unit="px"
          :hint="
            appliedDimMode === 'auto'
              ? 'Floor for the scaled resolution — larger images get proportionally more, up to a per-preset ceiling.'
              : 'Long side the detector works at. Keypoints are mapped back to native pixels afterwards.'
          "
        >
          <template #label
            ><FieldHelp
              op="detect-features"
              param="maxDim"
              :value="activeSettings.maxDim"
              :default-value="presetBase.maxDim"
              >{{ appliedDimMode === 'auto' ? 'Minimum resolution' : 'Detection resolution' }}</FieldHelp
            ></template
          >
          <input
            id="maxDim"
            v-model.number="activeSettings.maxDim"
            :aria-invalid="numbers.bad.maxDim"
            type="number"
            min="100"
            step="100"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>
    <!-- No upper limit on the resolution: these say what a large one runs into
         (core/features/detectPlan.js detectionLimits). -->
    <WarnBox v-if="plan?.tooLarge.count">
      {{ limitPhotos(plan.tooLarge) }} too large at this resolution: one image holds at most
      {{ fmt(PYRAMID_TUNING.maxSidePx) }} px a side and {{ fmt(PYRAMID_TUNING.maxAreaPx / 1e6) }} MP, so
      {{ plan.tooLarge.count === 1 ? 'it fails' : 'they fail' }}. Lower the resolution.
    </WarnBox>
    <WarnBox v-if="plan?.onePass.count">
      {{ limitPhotos(plan.onePass) }} more than one detection pass holds in one piece (about
      {{ fmt(DETECT_TUNING.siftOnePassMaxPx / 1e6) }} MP) and would run out of memory. Set <b>Tiling</b> to Auto in step
      2, or lower the resolution.
    </WarnBox>
    <SettingsStep step="2" title="Split into tiles" :effect="tileStep" :inactive="!tilingOn || tilingIdle" :more="2">
      <SettingsField
        label-for="tiling"
        :hint="
          isLearned
            ? 'Processes the resized image in overlapping pieces that fit GPU memory, then merges them.'
            : 'Processes the resized image in overlapping pieces, then merges them. Same keypoints, less memory.'
        "
      >
        <template #label><FieldHelp op="detect-features" param="tiling">Tiling</FieldHelp></template>
        <select id="tiling" v-model="activeSettings.tiling" class="field-input field-select">
          <option value="off">Off</option>
          <option value="auto">{{ isLearned ? 'Auto (fit GPU memory)' : 'Auto (fit tile size)' }}</option>
          <option value="manual">Manual</option>
        </select>
      </SettingsField>
      <!-- A run that would fail: shown with the everyday fields, never only under advanced. -->
      <WarnBox v-if="oversizedSpImages.length">
        {{ oversizedSpImages.length }} image{{ oversizedSpImages.length !== 1 ? 's' : '' }} will exceed
        {{ learnedLabel }}'s single-pass size limit at this resolution and <strong>fail</strong>. Set
        <strong>Tiling</strong> to Auto, or lower the detection resolution.
      </WarnBox>

      <template #tuning>
        <SettingsField
          v-if="activeSettings.tiling === 'manual'"
          label-for="tileSize"
          unit="px"
          hint="Upper limit; WebSfM uses the fewest tiles that fit."
        >
          <template #label
            ><FieldHelp
              op="detect-features"
              param="tileSize"
              :value="activeSettings.tileSize"
              :default-value="presetBase.tileSize"
              >Max tile size</FieldHelp
            ></template
          >
          <input
            id="tileSize"
            v-model.number="activeSettings.tileSize"
            :aria-invalid="numbers.bad.tileSize"
            type="number"
            min="256"
            max="4096"
            step="64"
            class="field-input"
          />
        </SettingsField>
        <SettingsField
          v-if="tilingOn"
          label-for="overlap"
          unit="px"
          hint="Each tile keeps only features at least half this far from a cut."
        >
          <template #label
            ><FieldHelp
              op="detect-features"
              param="overlap"
              :value="activeSettings.overlap"
              :default-value="presetBase.overlap"
              >Tile overlap</FieldHelp
            ></template
          >
          <input
            id="overlap"
            v-model.number="activeSettings.overlap"
            :aria-invalid="numbers.bad.overlap"
            type="number"
            min="0"
            max="512"
            step="16"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>
    <SettingsStep step="3" :title="`Detect (${isLearned ? learnedLabel : 'SIFT'})`" :effect="detectStep" :more="2">
      <template #tuning>
        <SettingsField v-if="!isLearned" label-for="contrast" hint="Higher = fewer but more distinctive keypoints.">
          <template #label>
            <FieldHelp
              op="detect-features"
              param="contrastThreshold"
              :value="siftSettings.contrastThreshold"
              :default-value="DETECT_SIFT_DEFAULTS.contrastThreshold"
              >Contrast threshold</FieldHelp
            >
          </template>
          <input
            id="contrast"
            v-model.number="siftSettings.contrastThreshold"
            :aria-invalid="numbers.bad.contrastThreshold"
            type="number"
            min="0.001"
            max="0.5"
            step="0.0001"
            class="field-input"
          />
        </SettingsField>
        <SettingsField
          v-if="!isLearned"
          label-for="faintRetry"
          hint="More features on plain walls, interiors and uniform fields; more matching time where it triggers."
        >
          <template #label>
            <FieldHelp op="detect-features" param="faintRetry">Retry faint images</FieldHelp>
          </template>
          <label class="checkbox-row"
            ><input id="faintRetry" v-model="siftSettings.faintRetry" type="checkbox" class="checkbox" /> Enabled</label
          >
        </SettingsField>
      </template>
    </SettingsStep>
    <SettingsStep step="4" title="Keep the strongest" :effect="keepStep" :more="2">
      <template #tuning>
        <SettingsField v-if="!isLearned" label-for="maxKp" :hint="siftKeypointCost">
          <template #label
            ><FieldHelp
              op="detect-features"
              param="maxKeypoints"
              :value="siftSettings.maxKeypoints"
              :default-value="DETECT_SIFT_DEFAULTS.maxKeypoints"
              >Max keypoints</FieldHelp
            ></template
          >
          <input
            id="maxKp"
            v-model.number="siftSettings.maxKeypoints"
            :aria-invalid="numbers.bad.maxKeypoints"
            type="number"
            min="100"
            step="100"
            class="field-input"
          />
        </SettingsField>
        <SettingsField v-else label-for="sp-maxKp" :hint="learnedKeypointCost">
          <template #label>
            <FieldHelp
              op="detect-features"
              param="maxKeypoints"
              :value="lp.maxKeypoints"
              :default-value="presetBase.maxKeypoints"
              >Max keypoints</FieldHelp
            >
          </template>
          <input
            id="sp-maxKp"
            v-model.number="lp.maxKeypoints"
            :aria-invalid="numbers.bad.maxKeypoints"
            type="number"
            min="128"
            step="128"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">Cancel</button>
      <button
        class="btn btn-primary"
        :disabled="!numbers.valid || nothingToDetect"
        :title="nothingToDetect ? 'Every image already has keypoints — choose Overwrite' : numbers.reason"
        @click="attemptRun"
      >
        {{
          limited
            ? `Run on ${runImages.length} Selected Image${runImages.length === 1 ? '' : 's'}`
            : runImages.length < images.length
              ? `Run on ${runImages.length} Image${runImages.length === 1 ? '' : 's'} Without Keypoints`
              : 'Run on All Images'
        }}
      </button>
    </template>
  </ModalShell>

  <!-- Oversized-input confirmation: the learned detector would overflow ORT on these images. -->
  <ModalShell v-if="awaitingOversizeChoice" title="Large images may fail" @close="awaitingOversizeChoice = false">
    <p class="confirm-text">
      {{ oversizedSpImages.length }} image{{ oversizedSpImages.length !== 1 ? 's' : '' }} exceed {{ learnedLabel }}'s
      single-pass size limit at this resolution and will likely <strong>fail</strong> (ONNX Runtime overflows its 32-bit
      tensor limit on very large inputs).
    </p>
    <p class="confirm-text">
      Go back to turn <strong>Tiling</strong> on (splits each image into small passes and sidesteps the limit) or lower
      the <strong>Detection resolution</strong> — or run anyway.
    </p>
    <template #footer>
      <button class="btn" @click="awaitingOversizeChoice = false">Go back</button>
      <button class="btn btn-primary" @click="doRun">Run anyway</button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/modal.css"></style>
<style scoped>
.confirm-text {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text);
  margin: 0;
}
/* The run in execution order: native → resize → tiles → detect → keep. */
.plan-strip {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.plan-caption {
  font-size: 11px;
  color: var(--text-dim);
}
</style>
