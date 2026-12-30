<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange, settingRange } from '../../../core/settingRanges.js'
import { ref, computed, watch } from 'vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import PresetCards from '../ui/PresetCards.vue'
import WarnBox from '../ui/WarnBox.vue'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { useDatasetRecommendations } from '../../../composables/useDatasetRecommendations.js'
import { useLog } from '../../../composables/useLog.js'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import { MATCH_DEFAULTS, MATCH_PRESETS, MATCH_PRESET_META } from '../../../core/defaults.user.js'
import { initialMatchStrategy } from '../../../core/recommend.js'
import { MATCH_TUNING } from '../../../core/tuning.js'
import { estimatePairCount, subsetGateStatus } from '../../../core/features/matchPlan.js'
import {
  repairEffect,
  onlyNewPairsDefault,
  onlyNewPairsEffect,
  selectionPairsEffect,
  flexGlueEffect,
  flexGlueShort,
} from '../../../core/stepEffects/match.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { t, tx } from '../../../composables/useI18n.js'
import { render } from '../../../core/i18n/index.js'
import I18nText from '../../I18nText.vue'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('match-features')
// LightGlue's keypoint budget on the Full path, where it is the fallback (no "0 = no cap").
const fullKeypoints = settingRange('match-features', 'lgMaxKeypoints', 'full')

const props = defineProps({
  // Largest detected keypoint count over all images (for the density auto-hint).
  detectedMaxKeypoints: { type: Number, default: 0 },
  // Images with finished detection — what the pair-count readout counts over.
  detectedImageCount: { type: Number, default: 0 },
  // Some images carry learned features (the run then looks for turned photos).
  learnedFeatures: { type: Boolean, default: false },
  // How many images can drive each preselect method (gates the method choice).
  posedImageCount: { type: Number, default: 0 },
  footprintImageCount: { type: Number, default: 0 },
  // For Match only new pairs: the pairs with a result, and the images with features in none.
  matchedPairs: { type: Number, default: 0 },
  unpairedImages: { type: Number, default: 0 },
  // The sidebar's Match features… on a selection: only pairs with one of these image ids
  // (null: every pair the strategy chooses); `onlyCount` of them have keypoints.
  onlyIds: { type: Array, default: null },
  onlyCount: { type: Number, default: 0 },
  // The SIFT images detected well under their size, which Detect gaps again at full size
  // can act on (core/stepEffects/match.js smallDetection).
  smallDetection: { type: Object, default: () => ({ images: 0, scale: null, nativeMax: 0 }) },
})
const limited = computed(() => !!props.onlyIds?.length)

const emit = defineEmits(['close', 'run'])

// GPU is a machine-level preference now (Settings ▸ Compute), injected on run.
const { useGpu, memBudgetBytes } = useComputeSettings()
const { recommendations, profile } = useDatasetRecommendations()
const { log } = useLog()

// Preselect needs ≥2 images carrying the relevant evidence to prune anything.
const hasPoses = computed(() => props.posedImageCount >= 2)
const hasFootprints = computed(() => props.footprintImageCount >= 2)
const preselectAvailable = computed(() => hasPoses.value || hasFootprints.value)

// Video frames start on Sequential: they are in capture order; a large set without
// positions on Similar images (an initial value — any choice the user makes stands).
const strategy = ref(
  initialMatchStrategy(props.posedImageCount, {
    video: profile.value.kind === 'video',
    images: props.detectedImageCount,
  }),
)
const strategyTouched = ref(false)
const strategies = computed(() => [
  { id: 'exhaustive', label: t('matchFeatures.strategy.exhaustive') },
  { id: 'sequential', label: t('matchFeatures.strategy.sequential') },
  { id: 'retrieval', label: t('matchFeatures.strategy.retrieval') },
  {
    id: 'preselect',
    label: t('matchFeatures.strategy.preselect'),
    disabled: !preselectAvailable.value,
    reason: t('matchFeatures.strategy.preselectReason'),
  },
])
const preselectMethods = computed(() => [
  {
    id: 'position',
    label: t('matchFeatures.preselect.position'),
    disabled: !hasPoses.value,
    reason: t('matchFeatures.preselect.positionReason'),
  },
  {
    id: 'footprint',
    label: t('matchFeatures.preselect.footprint'),
    disabled: !hasFootprints.value,
    reason: t('matchFeatures.preselect.footprintReason'),
  },
])

// Keep the chosen preselect method on an *available* one: when the user opens
// Preselect, snap to whichever evidence they actually have.
watch(strategy, (s) => {
  if (s !== 'preselect') return
  const m = settings.value.preselectMethod
  if (m === 'position' && !hasPoses.value && hasFootprints.value) settings.value.preselectMethod = 'footprint'
  else if (m === 'footprint' && !hasFootprints.value && hasPoses.value) settings.value.preselectMethod = 'position'
})

// Metadata/CRS synchronization is asynchronous. If positions become ready while
// this modal is open, select proximity automatically only while the field is still
// pristine; never override an explicit user choice.
watch(hasPoses, (ready) => {
  if (ready && !strategyTouched.value && dialog.source.value !== 'last' && strategy.value === 'exhaustive') {
    strategy.value = 'preselect'
    settings.value = { ...settings.value, preselectMethod: 'position' }
  }
})

function selectStrategy(value) {
  strategyTouched.value = true
  strategy.value = value
}

// Matcher: brute-force NN + Lowe ratio (works on any descriptor) or LightGlue
// (learned; requires one detector — SIFT, SuperPoint, DISK or ALIKED — on every image;
// the store picks the matching weights and guards mismatches).
// FlexGlue (learned; any detector) runs on ORT's WebGPU backend only, which WebSfM
// uses in Chromium with a GPU (core/features/ort.js resolveBackend).
const matcher = ref('bruteforce')
const MATCHER_IDS = ['bruteforce', 'lightglue', 'flexglue']
const webgpuMatcher = typeof navigator !== 'undefined' && !!navigator.gpu && /Chrome\//.test(navigator.userAgent || '')
const matchers = computed(() => [
  { id: 'bruteforce', label: t('matchFeatures.field.matcher.bruteforce') },
  { id: 'lightglue', label: t('matchFeatures.field.matcher.lightglue') },
  {
    id: 'flexglue',
    label: t('matchFeatures.field.matcher.flexglue'),
    disabled: !webgpuMatcher,
    reason: t('matchFeatures.field.matcher.noWebgpu'),
  },
])
const MATCHER_HINTS = {
  bruteforce: 'matchFeatures.field.matcher.hintBruteforce',
  lightglue: 'matchFeatures.field.matcher.hintLightglue',
  flexglue: 'matchFeatures.field.matcher.hintFlexglue',
}
const fgDepths = computed(() => [
  { id: 'full', label: t('matchFeatures.field.fgDepth.full') },
  { id: 'fast', label: t('matchFeatures.field.fgDepth.fast') },
])

// Prefill from the single source of truth (core/defaults.user.js); useMatchesStore
// falls back to the same values. Cloned so edits don't mutate the shared constant.
// The last run's settings in this project, and saved presets (useDialogSettings); the
// only-new-pairs choice follows the project's state, so it is never kept.
const dialog = useDialogSettings(
  'match-features',
  {
    ...MATCH_DEFAULTS,
    // A selection is matched again (its pairs' results are replaced) unless asked otherwise.
    onlyNewPairs:
      !props.onlyIds?.length &&
      onlyNewPairsDefault({ matchedPairs: props.matchedPairs, unpairedImages: props.unpairedImages }),
  },
  {
    exclude: ['onlyNewPairs'],
    // The pairing strategy and the matcher are kept with the run; a strategy the
    // project can no longer use (Preselect without positions) is not brought back.
    extra: { strategy, matcher },
    extraValid: {
      strategy: (v) => strategies.value.some((s) => s.id === v && !s.disabled),
      matcher: (v) => MATCHER_IDS.includes(v) && (v !== 'flexglue' || webgpuMatcher),
    },
  },
)
const settings = dialog.settings

// Quality presets tune the geometric-verification strictness (deltas over defaults)
// and own only the keys they patch (ratio, inlier ratio, RANSAC iterations): a card
// leaves the pairing window, preselect method, density and LightGlue caps alone, and
// changing those does not read as "· modified".
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: MATCH_DEFAULTS,
  presets: MATCH_PRESETS,
  cards: MATCH_PRESET_META,
})

// The derived knob here is the pairing STRATEGY, which is not what the quality
// presets tune — so the recommendation is surfaced on the strategy field itself
// rather than as a card that would silently reach past its own dimension.
const matchRecommendations = computed(() => {
  const out = { ...recommendations.value.match }
  // A project can contain an unmatched imported pose. The modal's matched-image
  // count is the authority on whether position preselection can actually run.
  if (out.strategy?.value === 'preselect' && !preselectAvailable.value) {
    delete out.strategy
    delete out.preselectMethod
  }
  return out
})
const strategyRec = computed(() => matchRecommendations.value.strategy ?? null)
const strategyRecLabel = computed(
  () => strategies.value.find((s) => s.id === strategyRec.value?.value)?.label ?? strategyRec.value?.value,
)
const strategyRecApplied = computed(() => strategy.value === strategyRec.value?.value)
function applyStrategyRecommendation() {
  const rec = strategyRec.value
  if (!rec) return
  strategy.value = rec.value
  log(`Recommended matching: Pairing strategy = ${rec.value} — ${render(rec.reason)}`, 'info', 'Matching')
  const method = matchRecommendations.value.preselectMethod
  if (method) {
    settings.value = { ...settings.value, preselectMethod: method.value }
    log(`Recommended matching: Preselect by = ${method.value} — ${render(method.reason)}`, 'info', 'Matching')
  }
}

// P6: one "matching density" mental model instead of three overlapping caps. Fast =
// strongest N keypoints (plain path, lgTiled off); Full = tiled, uses every detected
// keypoint. The numeric caps stay under Advanced. `density` is a view over lgTiled.
const density = computed({
  get: () => (settings.value.lgTiled ? 'full' : 'fast'),
  set: (v) => {
    settings.value.lgTiled = v === 'full'
    // Full's fallback needs its own minimum of keypoints; Fast's 0 (no cap) would disable
    // Run through a field shown only with the advanced settings.
    if (v === 'full' && !(settings.value.lgMaxKeypoints >= fullKeypoints.min))
      settings.value.lgMaxKeypoints = MATCH_DEFAULTS.lgMaxKeypoints
  },
})
const densityOptions = computed(() => [
  {
    id: 'fast',
    label:
      settings.value.lgMaxKeypoints > 0
        ? t('matchFeatures.field.density.fast', { n: settings.value.lgMaxKeypoints })
        : t('matchFeatures.field.density.fastAll'),
  },
  { id: 'full', label: t('matchFeatures.field.density.full') },
])

// Auto-hint: on the Fast path, warn when detection stored far more keypoints than the
// cap will use, so the loss is visible before running (the same is logged at match time).
const capBites = computed(
  () =>
    matcher.value === 'lightglue' &&
    !settings.value.lgTiled &&
    settings.value.lgMaxKeypoints > 0 && // 0 = uncapped, nothing is dropped
    props.detectedMaxKeypoints > settings.value.lgMaxKeypoints,
)

// ── Live readout: what each step will do, in the order matchAll does it ───────
const pairs = computed(() =>
  estimatePairCount(props.detectedImageCount, { strategy: strategy.value, ...settings.value }),
)
const pairsEffect = computed(() => {
  const n = props.detectedImageCount
  if (n < 2) return t('matchFeatures.effect.needTwo')
  if (limited.value) return tx(selectionPairsEffect(strategy.value, { k: props.onlyCount, n }))
  const { count, exact } = pairs.value
  const all = (n * (n - 1)) / 2
  if (count == null) return t('matchFeatures.effect.footprint', { n, all })
  const share =
    all > 0 && count < all ? t('matchFeatures.effect.share', { pct: Math.round((100 * count) / all), all }) : ''
  const line = onlyNewPairsEffect(settings.value, props)
  return t('matchFeatures.effect.pairs', {
    n,
    exact: exact ? 'yes' : 'no',
    count,
    share,
    kept: line ? t('matchFeatures.effect.kept', { line }) : '',
  })
})
// Subset gate: the store bypasses it for an overlap-prefiltered pair set or a
// small one; say so here instead of offering a knob that will be ignored.
const gate = computed(() =>
  subsetGateStatus({
    matcher: matcher.value,
    strategy: strategy.value,
    subsetGate: settings.value.subsetGate,
    pairCount: pairs.value.exact ? pairs.value.count : null,
  }),
)
const gateReason = computed(() => (gate.value.reason ? tx(gate.value.reason) : null))
// The pair count FlexGlue's time estimate can use: exact, or the upper bound when there is
// one; null where only the run knows (footprints).
const knownPairs = computed(() => (props.detectedImageCount >= 2 && !limited.value ? pairs.value.count : null))
const descriptorEffect = computed(() => {
  if (matcher.value === 'bruteforce')
    return t('matchFeatures.effect.bruteforce', {
      ratio: settings.value.ratioThreshold,
      mutual: settings.value.crossCheck ? 'yes' : 'no',
    })
  if (matcher.value === 'flexglue') return tx(flexGlueEffect(settings.value, knownPairs.value))
  return density.value === 'full'
    ? t('matchFeatures.effect.lgFull')
    : settings.value.lgMaxKeypoints > 0
      ? t('matchFeatures.effect.lgFast', { n: settings.value.lgMaxKeypoints })
      : t('matchFeatures.effect.lgFastAll')
})
const verifyEffect = computed(() =>
  settings.value.geometricVerification
    ? t('matchFeatures.effect.verify.on', { px: settings.value.ransacThreshPx })
    : t('matchFeatures.effect.verify.off'),
)
const repairLine = computed(() =>
  repairEffect(settings.value, MATCH_TUNING, props.smallDetection, {
    lightglue: matcher.value === 'lightglue',
    selection: limited.value,
    learned: props.learnedFeatures,
  }),
)
const acceptFloor = computed(() => Math.min(MATCH_TUNING.rawSkipFloor, settings.value.minMatches))
const acceptEffect = computed(() =>
  settings.value.geometricVerification
    ? t('matchFeatures.effect.accept.on', {
        min: settings.value.minMatches,
        pct: Math.round(settings.value.minInlierRatio * 100),
        override: MATCH_TUNING.overrideInliers,
      })
    : t('matchFeatures.effect.accept.off', { floor: acceptFloor.value }),
)

// The steps' short facts for the step chain; the long lines above are what an open step says.
const pairsStep = computed(() => {
  const n = props.detectedImageCount
  const { count, exact } = pairs.value
  const short =
    n < 2
      ? t('matchFeatures.short.needTwo')
      : limited.value
        ? t('matchFeatures.short.selection')
        : count == null
          ? t('matchFeatures.short.footprint')
          : t('matchFeatures.short.pairs', { exact: exact ? 'yes' : 'no', count })
  return { short, long: pairsEffect.value }
})
const descriptorStep = computed(() => ({
  short:
    matcher.value === 'bruteforce'
      ? t('matchFeatures.short.bruteforce', {
          ratio: settings.value.ratioThreshold,
          mutual: settings.value.crossCheck ? 'yes' : 'no',
        })
      : matcher.value === 'flexglue'
        ? tx(flexGlueShort(settings.value, knownPairs.value))
        : density.value === 'full'
          ? t('matchFeatures.short.lgTiled')
          : settings.value.lgMaxKeypoints > 0
            ? t('matchFeatures.short.lgCap', { n: settings.value.lgMaxKeypoints })
            : t('matchFeatures.short.lgAll'),
  long: descriptorEffect.value,
}))
const verifyStep = computed(() => ({
  short: settings.value.geometricVerification
    ? t('matchFeatures.short.ransac', { px: settings.value.ransacThreshPx })
    : t('common.off'),
  long: verifyEffect.value,
}))
const repairStep = computed(() => ({
  short:
    settings.value.repairSplits === false
      ? t('common.off')
      : matcher.value === 'lightglue'
        ? t(settings.value.turnSearch === false ? 'matchFeatures.short.bridge' : 'matchFeatures.short.bridgeTurned')
        : t(settings.value.gapRedetect === false ? 'matchFeatures.short.bridge' : 'matchFeatures.short.bridgeRedetect'),
  long: repairLine.value,
}))
const acceptStep = computed(() => ({
  short: settings.value.geometricVerification
    ? t('matchFeatures.short.accept', {
        min: settings.value.minMatches,
        pct: Math.round(settings.value.minInlierRatio * 100),
      })
    : t('matchFeatures.short.acceptRaw', { floor: acceptFloor.value }),
  long: acceptEffect.value,
}))

// Run stays disabled while a field this run uses is blank or out of range (rules =
// the inputs' own min/max/step). Only the fields shown for the chosen strategy /
// matcher / density are checked. lgMaxKeypoints is the Fast budget (0 = no cap)
// or, on the Full path, the fallback (≥ 256) — the same bounds its inputs carry.
const f = (k, part = 'label') => ({ key: `matchFeatures.field.${k}.${part}` })
const numbers = computed(() => {
  const s = settings.value
  const lg = matcher.value === 'lightglue',
    bf = matcher.value === 'bruteforce'
  const full = density.value === 'full',
    verify = s.geometricVerification
  return checkNumberFields(s, {
    sequentialOverlap: {
      ...R.sequentialOverlap,
      label: f('sequentialOverlap'),
      when: strategy.value === 'sequential',
    },
    retrievalNeighbors: {
      ...R.retrievalNeighbors,
      label: f('retrievalNeighbors'),
      when: strategy.value === 'retrieval',
    },
    maxNeighbors: {
      ...R.maxNeighbors,
      label: f('maxNeighbors'),
      when: strategy.value === 'preselect' && s.preselectMethod === 'position',
    },
    minOverlap: {
      ...R.minOverlap,
      label: f('minOverlap'),
      when: strategy.value === 'preselect' && s.preselectMethod !== 'position',
    },
    ratioThreshold: { ...R.ratioThreshold, label: f('ratioThreshold'), when: bf },
    lgMaxKeypoints: {
      ...(full ? fullKeypoints : R.lgMaxKeypoints),
      label: f('lgMaxKeypoints', full ? 'fallbackLabel' : 'label'),
      when: lg,
    },
    lgTileBudget: { ...R.lgTileBudget, label: f('lgTileBudget'), when: lg && full },
    subsetGateSize: { ...R.subsetGateSize, label: f('subsetGateSize'), when: bf && gate.value.active },
    subsetGateThreshold: {
      ...R.subsetGateThreshold,
      label: f('subsetGateThreshold'),
      when: bf && gate.value.active,
    },
    ransacThreshPx: { ...R.ransacThreshPx, label: f('ransacThreshPx'), when: verify },
    maxIters: { ...R.maxIters, label: f('maxIters'), when: verify },
    minMatches: { ...R.minMatches, label: f('minMatches') },
    minInlierRatio: { ...R.minInlierRatio, label: f('minInlierRatio'), when: verify },
  })
})

const runReason = computed(() =>
  numbers.value.valid ? null : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

function run() {
  dialog.remember()
  emit('run', {
    strategy: strategy.value,
    matcher: matcher.value,
    ...settings.value,
    ...(limited.value ? { onlyIds: [...props.onlyIds] } : {}),
    useGpu: useGpu.value,
    // Detecting gaps again plans its concurrency from it, as Detect Features does.
    memBudgetBytes: memBudgetBytes.value,
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('match-features')
</script>

<template>
  <ModalShell :title="t('matchFeatures.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <SettingsGroup v-if="limited" :title="t('common.source')">
      <p class="field-hint">{{ t('matchFeatures.selection', { n: onlyCount }) }}</p>
    </SettingsGroup>
    <PresetCards :model-value="activePreset" :base-id="baseId" :presets="MATCH_PRESET_META" @select="selectPreset" />

    <SettingsStep step="1" :title="t('matchFeatures.step.pairs')" :effect="pairsStep">
      <SettingsField :hint="t('matchFeatures.strategy.hint')">
        <template #label
          ><FieldHelp op="match-features" param="strategy">{{ t('matchFeatures.strategy.label') }}</FieldHelp></template
        >
        <SegmentedControl :model-value="strategy" :options="strategies" @update:model-value="selectStrategy" />
        <div v-if="strategyRec" class="rec-inline">
          <button v-if="!strategyRecApplied" type="button" class="link-btn" @click="applyStrategyRecommendation">
            {{ t('matchFeatures.strategy.useRecommended', { label: strategyRecLabel }) }}
          </button>
          <span v-else class="rec-inline-ok">{{ t('matchFeatures.strategy.recommended') }}</span>
          <span class="rec-inline-reason">{{ tx(strategyRec.reason) }}</span>
        </div>
      </SettingsField>

      <template v-if="strategy === 'sequential'">
        <SettingsField label-for="sequentialOverlap" :hint="t('matchFeatures.field.sequentialOverlap.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="sequentialOverlap"
              :value="settings.sequentialOverlap"
              :default-value="MATCH_DEFAULTS.sequentialOverlap"
              >{{ t('matchFeatures.field.sequentialOverlap.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.sequentialOverlap)"
            id="sequentialOverlap"
            v-model.number="settings.sequentialOverlap"
            :aria-invalid="numbers.bad.sequentialOverlap"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <SettingsField :hint="t('matchFeatures.field.sequentialLoopClosure.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="sequentialLoopClosure"
              :value="settings.sequentialLoopClosure"
              :default-value="MATCH_DEFAULTS.sequentialLoopClosure"
              >{{ t('matchFeatures.field.sequentialLoopClosure.label') }}</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.sequentialLoopClosure" type="checkbox" class="checkbox" />
            {{ t('common.enabled') }}</label
          >
        </SettingsField>
        <SettingsField :hint="t('matchFeatures.field.sequentialRevisits.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="sequentialRevisits"
              :value="settings.sequentialRevisits"
              :default-value="MATCH_DEFAULTS.sequentialRevisits"
              >{{ t('matchFeatures.field.sequentialRevisits.label') }}</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.sequentialRevisits" type="checkbox" class="checkbox" />
            {{ t('common.enabled') }}</label
          >
        </SettingsField>
      </template>

      <template v-if="strategy === 'retrieval'">
        <SettingsField label-for="retrievalNeighbors" :hint="t('matchFeatures.field.retrievalNeighbors.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="retrievalNeighbors"
              :value="settings.retrievalNeighbors"
              :default-value="MATCH_DEFAULTS.retrievalNeighbors"
              >{{ t('matchFeatures.field.retrievalNeighbors.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.retrievalNeighbors)"
            id="retrievalNeighbors"
            v-model.number="settings.retrievalNeighbors"
            :aria-invalid="numbers.bad.retrievalNeighbors"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>

      <template v-if="strategy === 'preselect'">
        <SettingsField :hint="t('matchFeatures.preselect.hint')">
          <template #label
            ><FieldHelp op="match-features" param="preselectMethod">{{
              t('matchFeatures.preselect.label')
            }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.preselectMethod" :options="preselectMethods" />
        </SettingsField>

        <SettingsField
          v-if="settings.preselectMethod === 'position'"
          label-for="maxNeighbors"
          :hint="t('matchFeatures.field.maxNeighbors.hint')"
        >
          <template #label
            ><FieldHelp
              op="match-features"
              param="maxNeighbors"
              :value="settings.maxNeighbors"
              :default-value="MATCH_DEFAULTS.maxNeighbors"
              >{{ t('matchFeatures.field.maxNeighbors.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.maxNeighbors)"
            id="maxNeighbors"
            v-model.number="settings.maxNeighbors"
            :aria-invalid="numbers.bad.maxNeighbors"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField v-else label-for="minOverlap" :hint="t('matchFeatures.field.minOverlap.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="minOverlap"
              :value="settings.minOverlap"
              :default-value="MATCH_DEFAULTS.minOverlap"
              >{{ t('matchFeatures.field.minOverlap.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minOverlap)"
            id="minOverlap"
            v-model.number="settings.minOverlap"
            :aria-invalid="numbers.bad.minOverlap"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>

      <SettingsField v-if="props.matchedPairs > 0" :hint="t('matchFeatures.field.onlyNewPairs.hint')">
        <template #label
          ><FieldHelp op="match-features" param="onlyNewPairs">{{
            t('matchFeatures.field.onlyNewPairs.label')
          }}</FieldHelp></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.onlyNewPairs" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>
    </SettingsStep>

    <SettingsStep step="2" :title="t('matchFeatures.step.descriptors')" :effect="descriptorStep" :more="6">
      <SettingsField :hint="t(MATCHER_HINTS[matcher] ?? MATCHER_HINTS.bruteforce)">
        <template #label
          ><FieldHelp op="match-features" param="matcher">{{
            t('matchFeatures.field.matcher.label')
          }}</FieldHelp></template
        >
        <SegmentedControl v-model="matcher" :options="matchers" />
      </SettingsField>

      <SettingsField
        v-if="matcher === 'bruteforce'"
        label-for="ratio"
        :hint="t('matchFeatures.field.ratioThreshold.hint')"
      >
        <template #label
          ><FieldHelp
            op="match-features"
            param="ratioThreshold"
            :value="settings.ratioThreshold"
            :default-value="MATCH_DEFAULTS.ratioThreshold"
            >{{ t('matchFeatures.field.ratioThreshold.label') }}</FieldHelp
          ></template
        >
        <input
          v-bind="inputRange(R.ratioThreshold)"
          id="ratio"
          v-model.number="settings.ratioThreshold"
          :aria-invalid="numbers.bad.ratioThreshold"
          type="number"
          class="field-input"
        />
      </SettingsField>

      <SettingsField v-if="matcher === 'flexglue'" :hint="t('matchFeatures.field.fgDepth.hint')">
        <template #label
          ><FieldHelp op="match-features" param="fgDepth">{{
            t('matchFeatures.field.fgDepth.label')
          }}</FieldHelp></template
        >
        <SegmentedControl v-model="settings.fgDepth" :options="fgDepths" />
      </SettingsField>

      <template v-if="matcher === 'lightglue'">
        <SettingsField
          :hint="
            t(density === 'full' ? 'matchFeatures.field.density.hintFull' : 'matchFeatures.field.density.hintFast')
          "
        >
          <template #label
            ><FieldHelp op="match-features" param="density">{{
              t('matchFeatures.field.density.label')
            }}</FieldHelp></template
          >
          <SegmentedControl v-model="density" :options="densityOptions" />
        </SettingsField>
        <!-- The one budget that governs the chosen density — the other is not used. -->
        <SettingsField
          v-if="density === 'full'"
          label-for="lgTileBudget"
          :hint="t('matchFeatures.field.lgTileBudget.hint')"
        >
          <template #label
            ><FieldHelp
              op="match-features"
              param="lgTileBudget"
              :value="settings.lgTileBudget"
              :default-value="MATCH_DEFAULTS.lgTileBudget"
              >{{ t('matchFeatures.field.lgTileBudget.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.lgTileBudget)"
            id="lgTileBudget"
            v-model.number="settings.lgTileBudget"
            :aria-invalid="numbers.bad.lgTileBudget"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <SettingsField v-else label-for="lgMaxKeypoints" :hint="t('matchFeatures.field.lgMaxKeypoints.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="lgMaxKeypoints"
              :value="settings.lgMaxKeypoints"
              :default-value="MATCH_DEFAULTS.lgMaxKeypoints"
              >{{ t('matchFeatures.field.lgMaxKeypoints.label') }}</FieldHelp
            ></template
          >
          <input
            id="lgMaxKeypoints"
            v-model.number="settings.lgMaxKeypoints"
            v-bind="inputRange(R.lgMaxKeypoints)"
            :aria-invalid="numbers.bad.lgMaxKeypoints"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <WarnBox v-if="capBites"
          ><I18nText
            k="matchFeatures.warn.capBites"
            :params="{ max: detectedMaxKeypoints, cap: settings.lgMaxKeypoints }"
        /></WarnBox>
      </template>

      <template #tuning>
        <SettingsField v-if="matcher === 'bruteforce'" :hint="t('matchFeatures.field.crossCheck.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="crossCheck"
              :value="settings.crossCheck"
              :default-value="MATCH_DEFAULTS.crossCheck"
              >{{ t('matchFeatures.field.crossCheck.label') }}</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.crossCheck" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
          >
        </SettingsField>

        <SettingsField :hint="t('matchFeatures.field.filterStationary.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="filterStationary"
              :value="settings.filterStationary"
              :default-value="MATCH_DEFAULTS.filterStationary"
              >{{ t('matchFeatures.field.filterStationary.label') }}</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.filterStationary" type="checkbox" class="checkbox" />
            {{ t('common.enabled') }}</label
          >
        </SettingsField>

        <template v-if="matcher === 'bruteforce'">
          <SettingsField :hint="gateReason ?? t('matchFeatures.field.subsetGate.hint')">
            <template #label
              ><FieldHelp
                op="match-features"
                param="subsetGate"
                :value="settings.subsetGate"
                :default-value="MATCH_DEFAULTS.subsetGate"
                >{{ t('matchFeatures.field.subsetGate.label') }}</FieldHelp
              ></template
            >
            <label :title="gateReason" class="checkbox-row"
              ><input
                v-model="settings.subsetGate"
                type="checkbox"
                class="checkbox"
                :disabled="!!gateReason"
                :title="gateReason"
              />
              {{ gateReason ? t('matchFeatures.field.subsetGate.notUsed') : t('common.enabled') }}</label
            >
          </SettingsField>
          <div v-if="gate.active" class="input-row" style="gap: 12px">
            <SettingsField label-for="gateSize">
              <template #label
                ><FieldHelp
                  op="match-features"
                  param="subsetGateSize"
                  :value="settings.subsetGateSize"
                  :default-value="MATCH_DEFAULTS.subsetGateSize"
                  >{{ t('matchFeatures.field.subsetGateSize.label') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.subsetGateSize)"
                id="gateSize"
                v-model.number="settings.subsetGateSize"
                :aria-invalid="numbers.bad.subsetGateSize"
                type="number"
                class="field-input"
              />
            </SettingsField>
            <SettingsField label-for="gateThresh">
              <template #label
                ><FieldHelp
                  op="match-features"
                  param="subsetGateThreshold"
                  :value="settings.subsetGateThreshold"
                  :default-value="MATCH_DEFAULTS.subsetGateThreshold"
                  >{{ t('matchFeatures.field.subsetGateThreshold.label') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.subsetGateThreshold)"
                id="gateThresh"
                v-model.number="settings.subsetGateThreshold"
                :aria-invalid="numbers.bad.subsetGateThreshold"
                type="number"
                class="field-input"
              />
            </SettingsField>
          </div>
        </template>

        <SettingsField
          v-if="matcher === 'lightglue' && density === 'full'"
          label-for="lgMaxKpts"
          :hint="t('matchFeatures.field.lgMaxKeypoints.fallbackHint')"
        >
          <template #label
            ><FieldHelp
              op="match-features"
              param="lgMaxKeypoints"
              :value="settings.lgMaxKeypoints"
              :default-value="MATCH_DEFAULTS.lgMaxKeypoints"
              >{{ t('matchFeatures.field.lgMaxKeypoints.fallbackLabel') }}</FieldHelp
            ></template
          >
          <input
            id="lgMaxKpts"
            v-model.number="settings.lgMaxKeypoints"
            v-bind="inputRange(fullKeypoints)"
            :aria-invalid="numbers.bad.lgMaxKeypoints"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>
    <SettingsStep
      step="3"
      :title="t('matchFeatures.step.verify')"
      :effect="verifyStep"
      :inactive="!settings.geometricVerification"
      :more="3"
    >
      <SettingsField :hint="t('matchFeatures.field.geometricVerification.hint')">
        <template #label
          ><FieldHelp
            op="match-features"
            param="geometricVerification"
            :value="settings.geometricVerification"
            :default-value="MATCH_DEFAULTS.geometricVerification"
            >{{ t('matchFeatures.field.geometricVerification.label') }}</FieldHelp
          ></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.geometricVerification" type="checkbox" class="checkbox" />
          {{ t('common.enabled') }}</label
        >
      </SettingsField>

      <template #tuning>
        <template v-if="settings.geometricVerification">
          <SettingsField
            label-for="verifier"
            :hint="
              t(
                settings.verifier === 'magsac'
                  ? 'matchFeatures.field.verifier.hintMagsac'
                  : 'matchFeatures.field.verifier.hintRansac',
              )
            "
          >
            <template #label
              ><FieldHelp op="match-features" param="verifier">{{
                t('matchFeatures.field.verifier.label')
              }}</FieldHelp></template
            >
            <select id="verifier" v-model="settings.verifier" class="field-input field-select">
              <option value="ransac">{{ t('matchFeatures.field.verifier.ransac') }}</option>
              <option value="magsac">{{ t('matchFeatures.field.verifier.magsac') }}</option>
            </select>
          </SettingsField>

          <SettingsField
            label-for="ransacThresh"
            :unit="t('matchFeatures.field.ransacThreshPx.unit')"
            :hint="t('matchFeatures.field.ransacThreshPx.hint')"
          >
            <template #label
              ><FieldHelp
                op="match-features"
                param="ransacThreshPx"
                :value="settings.ransacThreshPx"
                :default-value="MATCH_DEFAULTS.ransacThreshPx"
                >{{ t('matchFeatures.field.ransacThreshPx.label') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.ransacThreshPx)"
              id="ransacThresh"
              v-model.number="settings.ransacThreshPx"
              :aria-invalid="numbers.bad.ransacThreshPx"
              type="number"
              class="field-input"
            />
          </SettingsField>

          <SettingsField label-for="maxIters">
            <template #label
              ><FieldHelp
                op="match-features"
                param="maxIters"
                :value="settings.maxIters"
                :default-value="MATCH_DEFAULTS.maxIters"
                >{{ t('matchFeatures.field.maxIters.label') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.maxIters)"
              id="maxIters"
              v-model.number="settings.maxIters"
              :aria-invalid="numbers.bad.maxIters"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
      </template>
    </SettingsStep>
    <SettingsStep step="4" :title="t('matchFeatures.step.accept')" :effect="acceptStep" :more="2">
      <template #tuning>
        <SettingsField
          label-for="minMatches"
          :hint="
            settings.geometricVerification
              ? t('matchFeatures.field.minMatches.hintVerify')
              : t('matchFeatures.field.minMatches.hintRaw', { floor: MATCH_TUNING.rawSkipFloor })
          "
        >
          <template #label
            ><FieldHelp
              op="match-features"
              param="minMatches"
              :value="settings.minMatches"
              :default-value="MATCH_DEFAULTS.minMatches"
              >{{ t('matchFeatures.field.minMatches.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minMatches)"
            id="minMatches"
            v-model.number="settings.minMatches"
            :aria-invalid="numbers.bad.minMatches"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <WarnBox v-if="settings.geometricVerification && settings.minMatches > 30"
          ><I18nText k="matchFeatures.warn.minMatches"
        /></WarnBox>

        <SettingsField
          v-if="settings.geometricVerification"
          label-for="minInlierRatio"
          :hint="t('matchFeatures.field.minInlierRatio.hint')"
        >
          <template #label
            ><FieldHelp
              op="match-features"
              param="minInlierRatio"
              :value="settings.minInlierRatio"
              :default-value="MATCH_DEFAULTS.minInlierRatio"
              >{{ t('matchFeatures.field.minInlierRatio.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minInlierRatio)"
            id="minInlierRatio"
            v-model.number="settings.minInlierRatio"
            :aria-invalid="numbers.bad.minInlierRatio"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>
    <SettingsStep
      step="5"
      :title="t('matchFeatures.step.repair')"
      :effect="repairStep"
      :inactive="!settings.repairSplits"
      :more="2"
    >
      <SettingsField :hint="t('matchFeatures.field.repairSplits.hint')">
        <template #label
          ><FieldHelp
            op="match-features"
            param="repairSplits"
            :value="settings.repairSplits"
            :default-value="MATCH_DEFAULTS.repairSplits"
            >{{ t('matchFeatures.field.repairSplits.label') }}</FieldHelp
          ></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.repairSplits" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>

      <template #tuning>
        <SettingsField v-if="settings.repairSplits" :hint="t('matchFeatures.field.gapRedetect.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="gapRedetect"
              :value="settings.gapRedetect"
              :default-value="MATCH_DEFAULTS.gapRedetect"
              >{{ t('matchFeatures.field.gapRedetect.label') }}</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.gapRedetect" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
          >
        </SettingsField>
        <SettingsField v-if="settings.repairSplits" :hint="t('matchFeatures.field.turnSearch.hint')">
          <template #label
            ><FieldHelp
              op="match-features"
              param="turnSearch"
              :value="settings.turnSearch"
              :default-value="MATCH_DEFAULTS.turnSearch"
              >{{ t('matchFeatures.field.turnSearch.label') }}</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.turnSearch" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
          >
        </SettingsField>
      </template>
    </SettingsStep>

    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!numbers.valid" :title="runReason" @click="run">
        {{ t('matchFeatures.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
/* Dataset recommendation for the pairing strategy — a quiet line under the
   control it concerns, not a block above the modal. */
.rec-inline {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rec-inline .link-btn {
  font-size: 11px;
}
.rec-inline-ok {
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
}
.rec-inline-reason {
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-dim);
}
</style>
