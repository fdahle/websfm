<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import SegmentedControl from '../ui/SegmentedControl.vue'
import ChoiceCards from '../ui/ChoiceCards.vue'
import DataTable from '../ui/DataTable.vue'
import StatTiles from '../ui/StatTiles.vue'
import WarnBox from '../ui/WarnBox.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import FiducialFamilyGlyph from './FiducialFamilyGlyph.vue'
import { FIDUCIAL_SPOT_DEFAULTS } from '../../../core/defaults.user.js'
import { fiducialDetectEffects, fiducialDetectShorts } from '../../../core/stepEffects/fiducialDetect.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { t, txError } from '../../../composables/useI18n.js'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { canAcceptDraft, draftsAtOrAbove } from '../../../core/sfm/fiducialReview.js'
import { FIDUCIAL_FAMILIES, FIDUCIAL_POLARITIES, FIDUCIAL_POSITIONS } from '../../../core/dialogChoices.js'

const props = defineProps({
  sensor: { type: Object, required: true },
  images: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'open-image'])
const imagesStore = useImagesStore()
const { memBudgetBytes } = useComputeSettings()
// The last run's settings in this project, and the presets (useDialogSettings.js).
const dialog = useDialogSettings('film-fiducials', FIDUCIAL_SPOT_DEFAULTS)
const settings = dialog.settings
const running = ref(false),
  error = ref(''),
  results = ref(null)
const masksGenerated = ref(0)
const progress = ref({ done: 0, total: 0 })

// Detection type: cards rather than a <select>, because the choice is a shape the
// user recognises in their own scans. Each card's picture is drawn from the same
// template math the detector correlates against (see FiducialFamilyGlyph). The type's
// id → its catalogue key.
const FAMILY_KEYS = { 'generic': 'generic', 'right-angle': 'rightAngle', 'cut-45': 'cut45', 'frame': 'frame' }
const POSITION_KEYS = { 'corners': 'corners', 'sides': 'sides', 'corners+sides': 'both' }
const FAMILIES = computed(() =>
  FIDUCIAL_FAMILIES.map((id) => [id, FAMILY_KEYS[id]]).map(([id, k]) => ({
    id,
    label: t(`fiducialDetect.family.${k}.label`),
    blurb: t(`fiducialDetect.family.${k}.blurb`),
  })),
)
// Long prose lives here, one selection at a time, instead of overflowing the card.
const familyHint = computed(() => {
  const k = FAMILY_KEYS[settings.value.family]
  return k ? t(`fiducialDetect.hint.${k}`) : ''
})
// Generic marks are found automatically: Tolerance and Polarity apply to the other types.
const generic = computed(() => (settings.value.family ?? 'generic') === 'generic')

const POSITION_OPTIONS = computed(() =>
  FIDUCIAL_POSITIONS.map((id) => ({ id, label: t(`fiducialDetect.positions.${POSITION_KEYS[id]}`) })),
)
const POLARITY_OPTIONS = computed(() =>
  FIDUCIAL_POLARITIES.map((id) => ({ id, label: t(`fiducialDetect.polarity.${id}`) })),
)

// What each step does to this sensor's images (core/stepEffects/fiducialDetect.js).
const effects = computed(() =>
  withShorts(
    fiducialDetectEffects(settings.value, { images: props.images.length }),
    fiducialDetectShorts(settings.value, { images: props.images.length }),
  ),
)

const existingCount = computed(() => props.images.reduce((n, i) => n + (i.fiducialDetections?.length ?? 0), 0))

const pct = (v) => (v == null ? '—' : t('fiducialDetect.percent', { v }))
// A slot or reason id → its catalogue key ('corner-tl' → 'cornerTl').
const camel = (id) => String(id).replace(/-(\w)/g, (_, c) => c.toUpperCase())
const slotLabel = (v) => t(`fiducialDetect.slot.${camel(v)}`)
const REASONS = ['missing-slot', 'weak-peak', 'two-peaks', 'frame-uncertain', 'batch-outlier', 'shape-inconsistent']
const reasonLabel = (v) => (REASONS.includes(v) ? t(`fiducialDetect.reason.${camel(v)}`) : v)

// The marks waiting for review stay on the image records (core/sfm/fiducialReview.js),
// so they are listed whenever the dialog opens, until accepted, rejected or replaced by
// the next run on that image.
const drafts = computed(() =>
  props.images.flatMap((img) =>
    (img.fiducialDrafts ?? []).map((d) => ({ ...d, imageId: img.id, imageName: img.name })),
  ),
)

// Accept all ≥ x: the confidence in %, and the waiting marks it would accept here.
const minConfidence = ref(80)
const aboveCount = computed(() => draftsAtOrAbove(drafts.value, minConfidence.value / 100).length)
const acceptAllReason = computed(() =>
  running.value
    ? t('fiducialDetect.disabled.running')
    : aboveCount.value
      ? null
      : t('fiducialDetect.review.noneAbove', { pct: minConfidence.value }),
)

const summary = computed(() =>
  results.value
    ? {
        complete: results.value.filter((r) => r.accepted === r.requested && !r.drafts).length,
        accepted: results.value.reduce((n, r) => n + r.accepted, 0),
        draft: drafts.value.length,
      }
    : null,
)

const summaryTiles = computed(() =>
  summary.value
    ? [
        {
          label: t('fiducialDetect.results.accepted'),
          value: summary.value.accepted,
          hint: t('fiducialDetect.results.existed', { n: existingCount.value }),
        },
        {
          label: t('fiducialDetect.results.complete'),
          value: `${summary.value.complete}/${results.value.length}`,
          tone: summary.value.complete === results.value.length ? 'ok' : 'warn',
        },
        {
          label: t('fiducialDetect.results.review'),
          value: summary.value.draft,
          tone: summary.value.draft ? 'warn' : 'ok',
          hint: summary.value.draft ? t('fiducialDetect.results.notStored') : undefined,
        },
        ...(masksGenerated.value ? [{ label: t('fiducialDetect.results.masks'), value: masksGenerated.value }] : []),
      ]
    : [],
)

const RESULT_COLUMNS = computed(() => [
  { key: 'name', label: t('fiducialDetect.column.image'), truncate: true },
  // Sorts on the completeness fraction (added in `resultRows`), reads as "3/4".
  {
    key: 'found',
    label: t('fiducialDetect.column.found'),
    align: 'right',
    format: (_v, r) => `${r.accepted}/${r.requested}`,
  },
  { key: 'drafts', label: t('fiducialDetect.column.review'), align: 'right' },
  { key: 'confidence', label: t('fiducialDetect.column.confidence'), align: 'right', format: pct },
  { key: 'frameConfidence', label: t('fiducialDetect.column.frame'), align: 'right', format: pct },
])
const DRAFT_COLUMNS = computed(() => [
  { key: 'imageName', label: t('fiducialDetect.column.image'), truncate: true },
  { key: 'slot', label: t('fiducialDetect.column.position'), format: slotLabel },
  { key: 'reason', label: t('fiducialDetect.column.reason'), format: reasonLabel },
  { key: 'confidence', label: t('fiducialDetect.column.confidence'), align: 'right', format: pct },
  { key: 'actions', label: '', align: 'right', sortable: false },
])
const resultRows = computed(() =>
  (results.value ?? []).map((r) => ({
    ...r,
    found: r.requested ? r.accepted / r.requested : null,
  })),
)

// DataTable needs a stable row id, and the accept/reject actions need the original
// draft object back — so carry it on the row rather than reconstructing it.
const draftRows = computed(() =>
  drafts.value.map((d) => ({
    id: `${d.imageId}:${d.slot}`,
    imageId: d.imageId,
    imageName: d.imageName,
    slot: d.slot,
    reason: d.reason,
    confidence: d.confidence,
    draft: d,
  })),
)

// Every way out of the dialog — the footer's Cancel, ×, Escape, the backdrop, the
// global Escape closer — unmounts it, so cancelling here makes each of them a real
// cancel: the store stops starting images and stores nothing from this run.
let cancelRequested = false
onBeforeUnmount(() => {
  cancelRequested = true
})

async function run() {
  if (running.value || !props.images.length) return
  dialog.remember()
  running.value = true
  error.value = ''
  results.value = null
  masksGenerated.value = 0
  progress.value = { done: 0, total: props.images.length }
  try {
    const out = await imagesStore.detectFiducialsForSensor({
      sensor: props.sensor,
      settings: settings.value,
      overwrite: settings.value.overwrite,
      memBudgetBytes: memBudgetBytes.value,
      onProgress: (done, total) => {
        progress.value = { done, total }
      },
      shouldCancel: () => cancelRequested,
    })
    if (out.cancelled) return
    results.value = out.perImage
    masksGenerated.value = out.masksGenerated ?? 0
  } catch (err) {
    error.value = txError(err)
  } finally {
    running.value = false
  }
}

// A missing-slot draft can't be accepted: nothing was measured there, so it is
// placed by hand instead (image view ▸ right-click).
const canAccept = canAcceptDraft
const acceptDraft = (draft) => imagesStore.acceptFiducialDraft(draft.imageId, draft.slot)
const rejectDraft = (draft) => imagesStore.rejectFiducialDraft(draft.imageId, draft.slot)
const acceptAll = () =>
  imagesStore.acceptFiducialDraftsAbove(
    minConfidence.value / 100,
    props.images.map((i) => i.id),
  )

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('fiducial-detect')
</script>

<template>
  <ModalShell :title="t('fiducialDetect.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <WarnBox v-if="!images.length">{{ t('fiducialDetect.noImages') }}</WarnBox>

    <SettingsField :hint="familyHint">
      <template #label>
        <FieldHelp op="film-fiducials" param="family">{{ t('fiducialDetect.family.label') }}</FieldHelp>
      </template>
      <ChoiceCards v-model="settings.family" :options="FAMILIES">
        <template #visual="{ option }"><FiducialFamilyGlyph :family="option.id" /></template>
      </ChoiceCards>
    </SettingsField>

    <SettingsStep step="1" :title="t('fiducialDetect.step.search')" :effect="effects.search">
      <SettingsField :hint="t('fiducialDetect.field.positions.hint')">
        <template #label>{{ t('fiducialDetect.field.positions.label') }}</template>
        <SegmentedControl v-model="settings.positions" :options="POSITION_OPTIONS" />
      </SettingsField>
      <SettingsField
        v-if="!generic"
        :label="t('fiducialDetect.field.tolerance')"
        label-for="fidTolerance"
        :hint="pct(settings.tolerance)"
      >
        <input
          id="fidTolerance"
          v-model.number="settings.tolerance"
          type="range"
          min="0"
          max="1"
          step="0.05"
          class="field-input range"
          :disabled="running"
          :title="running ? t('fiducialDetect.disabled.running') : null"
        />
      </SettingsField>
    </SettingsStep>
    <SettingsStep
      step="2"
      :title="t('fiducialDetect.step.match')"
      :effect="effects.match"
      :inactive="settings.family === 'frame'"
      :more="generic ? 0 : 1"
    >
      <template #tuning>
        <SettingsField
          v-if="!generic"
          :label="t('fiducialDetect.field.polarity.label')"
          :hint="t('fiducialDetect.field.polarity.hint')"
        >
          <SegmentedControl v-model="settings.polarity" :options="POLARITY_OPTIONS" />
        </SettingsField>
      </template>
    </SettingsStep>
    <SettingsStep step="3" :title="t('fiducialDetect.step.store')" :effect="effects.store" :more="2">
      <template #tuning>
        <SettingsField>
          <template #label>{{ t('fiducialDetect.field.overwrite') }}</template>
          <label :title="running ? t('fiducialDetect.disabled.running') : null" class="checkbox-row">
            <input
              v-model="settings.overwrite"
              type="checkbox"
              class="checkbox"
              :disabled="running"
              :title="running ? t('fiducialDetect.disabled.running') : null"
            />
            {{ t('common.enabled') }}
          </label>
        </SettingsField>
        <SettingsField :hint="t('fiducialDetect.field.masks.hint')">
          <template #label>{{ t('fiducialDetect.field.masks.label') }}</template>
          <label :title="running ? t('fiducialDetect.disabled.running') : null" class="checkbox-row">
            <input
              v-model="settings.generateMasks"
              type="checkbox"
              class="checkbox"
              :disabled="running"
              :title="running ? t('fiducialDetect.disabled.running') : null"
            />
            {{ t('common.enabled') }}
          </label>
        </SettingsField>
      </template>
    </SettingsStep>

    <div v-if="running" class="fid-progress">
      <div class="progress-track">
        <div
          class="progress-fill"
          :style="{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }"
        />
      </div>
      <span class="field-hint">{{ t('fiducialDetect.progress', progress) }}</span>
    </div>
    <WarnBox v-if="error">{{ error }}</WarnBox>

    <template v-if="results">
      <SettingsGroup :title="t('fiducialDetect.results.title')">
        <StatTiles :tiles="summaryTiles" />
        <DataTable
          :columns="RESULT_COLUMNS"
          :rows="resultRows"
          sort-key="confidence"
          sort-dir="asc"
          :empty-text="t('fiducialDetect.results.empty')"
          @row-click="(r) => emit('open-image', r.id)"
        />
      </SettingsGroup>
    </template>

    <SettingsGroup v-if="draftRows.length" :title="t('fiducialDetect.review.title')">
      <span class="field-hint">{{ t('fiducialDetect.review.hint') }}</span>
      <div class="fid-accept-all">
        <label for="fidMinConfidence" class="field-hint">{{ t('fiducialDetect.review.minConfidence') }}</label>
        <input
          id="fidMinConfidence"
          v-model.number="minConfidence"
          type="number"
          min="0"
          max="100"
          step="5"
          class="field-input"
        />
        <span class="field-hint">%</span>
        <button class="btn btn-sm" :disabled="!!acceptAllReason" :title="acceptAllReason" @click="acceptAll">
          {{ t('fiducialDetect.review.acceptAll', { n: aboveCount }) }}
        </button>
      </div>
      <DataTable :columns="DRAFT_COLUMNS" :rows="draftRows" sort-key="confidence" sort-dir="desc">
        <template #cell-imageName="{ row }">
          <button class="link-btn" @click.stop="emit('open-image', row.imageId)">{{ row.imageName }}</button>
        </template>
        <template #cell-actions="{ row }">
          <span class="fid-actions">
            <button
              class="btn btn-sm"
              :disabled="!canAccept(row.draft)"
              :title="canAccept(row.draft) ? '' : t('fiducialDetect.review.cannotAccept')"
              @click.stop="acceptDraft(row.draft)"
            >
              {{ t('fiducialDetect.review.accept') }}
            </button>
            <button class="btn btn-sm" @click.stop="rejectDraft(row.draft)">
              {{ t('fiducialDetect.review.reject') }}
            </button>
          </span>
        </template>
      </DataTable>
    </SettingsGroup>

    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" :title="running ? t('fiducialDetect.cancelTitle') : ''" @click="emit('close')">
        {{ results ? t('fiducialDetect.done') : t('common.cancel') }}
      </button>
      <button
        class="btn btn-primary"
        :disabled="running || !images.length"
        :title="
          running ? t('fiducialDetect.disabled.running') : images.length ? null : t('fiducialDetect.disabled.noImages')
        "
        @click="run"
      >
        {{ running ? t('fiducialDetect.running') : t('fiducialDetect.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<!-- Field-control classes (.field-input/.field-hint/.link-btn/.checkbox) style controls
     passed as slot content — compiled in THIS component's scope, so the shared sheet has
     to be imported here too (SettingsField's scoped styles don't reach slotted content). -->
<style scoped>
.fid-progress {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.progress-track {
  height: 6px;
  background: var(--hover-bg);
  border-radius: 3px;
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  background: var(--accent);
  border-radius: 3px;
  transition: width 0.25s cubic-bezier(0.22, 1, 0.36, 1);
}
.fid-actions {
  display: inline-flex;
  gap: 4px;
}
.fid-accept-all {
  display: flex;
  align-items: center;
  gap: 6px;
}
.btn-sm {
  padding: 2px 6px;
  font-size: 10px;
}
</style>
