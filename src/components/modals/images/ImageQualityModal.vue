<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import WarnBox from '../ui/WarnBox.vue'
import DataTable from '../ui/DataTable.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { IMAGE_QUALITY_DEFAULTS } from '../../../core/defaults.user.js'
import { qualityVerdicts, nearDuplicates, decodeSignature } from '../../../core/features/imageQuality.js'
import { captureSeconds } from '../../../core/sfm/rollingShutter.js'
import { t } from '../../../composables/useI18n.js'
import { numberFieldError } from '../../../utils/numberFields.js'
import { blockRanges, inputRange } from '../../../core/settingRanges.js'

// Image Quality (Tools ▸ Images ▾) — sharpness and exposure per image, judged
// against THIS batch's median (an absolute Laplacian variance depends on the
// scene's texture, so only the ranking within a flight means anything). Blurry
// frames from a moving drone are a common silent cause of thin or failed
// reconstructions. Scores persist on the images; the verdicts are recomputed here.
// Near-duplicates (a drone hovering, a burst: photos one after another with nearly the
// same view) are flagged too, all but the sharpest of each run.
//
// Two follow-ups, both through existing paths: put the flagged images in an image
// group (display only — reversible), or remove them from the project (the usual
// confirm-before-delete). There is deliberately no separate "excluded" flag that
// some pipeline stages would honour and others not.
const props = defineProps({
  images: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'estimate', 'group', 'remove'])

const R = blockRanges('image-quality')
const minRelative = ref(IMAGE_QUALITY_DEFAULTS.minRelative)
// A blank or out-of-range threshold flags nothing until it is fixed (its input says so).
const thresholdError = computed(() => numberFieldError(minRelative.value, { ...R.minRelative }))
const threshold = computed(() => (thresholdError.value ? null : minRelative.value))
const scored = computed(() => props.images.filter((img) => img.quality?.sharpness != null))
// Signatures decoded once per score (the score object changes when the image is rescored).
const decoded = new WeakMap()
const signatureOf = (q) => {
  if (!decoded.has(q)) decoded.set(q, decodeSignature(q.signature))
  return decoded.get(q)
}
const duplicates = computed(() =>
  nearDuplicates(
    scored.value.map((img) => ({
      id: img.id,
      t: captureSeconds(img.meta),
      signature: signatureOf(img.quality),
      signatureWidth: img.quality.signatureWidth,
      signatureHeight: img.quality.signatureHeight,
      sharpness: img.quality.sharpness,
    })),
  ),
)
const oldScores = computed(() => scored.value.filter((img) => !img.quality.signature).length)
const nameById = computed(() => new Map(props.images.map((img) => [img.id, img.name])))
const flagText = (v) =>
  v.flags
    .map((f) =>
      f === 'duplicate'
        ? t('dialog.imageQuality.flag.duplicateOf', { name: nameById.value.get(v.duplicateOf) ?? '' })
        : t(`dialog.imageQuality.flag.${f}`),
    )
    .join(', ')
const verdicts = computed(() => {
  const list = qualityVerdicts(
    scored.value.map((img) => ({ id: img.id, ...img.quality })),
    { minRelative: threshold.value ?? 0, duplicates: duplicates.value },
  )
  return new Map(list.map((v) => [v.id, v]))
})
const rows = computed(() =>
  props.images.map((img) => {
    const v = verdicts.value.get(img.id)
    const q = img.quality
    return {
      id: img.id,
      name: img.name,
      relative: v?.relative ?? null,
      sharpness: q?.sharpness ?? null,
      exposure: q ? t('dialog.imageQuality.exposure', { dark: q.underexposed ?? 0, blown: q.overexposed ?? 0 }) : '—',
      flags: v ? (v.flags.length ? flagText(v) : t('dialog.imageQuality.ok')) : t('dialog.imageQuality.notScored'),
      ok: v?.ok ?? null,
    }
  }),
)
const columns = computed(() => [
  { key: 'name', label: t('dialog.imageQuality.col.image'), truncate: true },
  { key: 'relative', label: t('dialog.imageQuality.col.relative'), align: 'right' },
  { key: 'exposure', label: t('dialog.imageQuality.col.exposure') },
  { key: 'flags', label: t('dialog.imageQuality.col.verdict') },
])
const noFlagReason = computed(() =>
  thresholdError.value
    ? t('dialog.imageQuality.blurryBelow', { error: thresholdError.value })
    : t('dialog.imageQuality.noneFlagged'),
)
const flagged = computed(() => rows.value.filter((r) => r.ok === false).map((r) => r.id))
const unscored = computed(() => props.images.length - scored.value.length)

// The store files them under ONE "Low image quality" group (reused on later clicks,
// stores/images/imageGroups.js). Say it worked, and rest the button until the
// flagged set changes (new threshold or rescore) so a second click is not a no-op.
const groupedKey = ref('')
const flaggedKey = computed(() => flagged.value.join('|'))
const grouped = computed(() => !!flagged.value.length && groupedKey.value === flaggedKey.value)
function groupFlagged() {
  emit('group', flagged.value)
  groupedKey.value = flaggedKey.value
}
</script>

<template>
  <ModalShell :title="t('dialog.imageQuality.title')" width="760px" @close="emit('close')">
    <WarnBox v-if="!images.length">{{ t('dialog.imageQuality.noImages') }}</WarnBox>
    <template v-else>
      <SettingsGroup :title="t('dialog.imageQuality.score')">
        <SettingsField
          :hint="
            unscored
              ? t('dialog.imageQuality.unscored', { n: unscored, total: images.length })
              : t('dialog.imageQuality.allScored')
          "
        >
          <button type="button" class="btn" @click="emit('estimate', null)">
            {{ scored.length ? t('dialog.imageQuality.rescore') : t('dialog.imageQuality.scoreAll') }}
          </button>
        </SettingsField>
        <SettingsField
          label-for="iq-min"
          :unit="t('dialog.imageQuality.minRelative.unit')"
          :hint="t('dialog.imageQuality.minRelative.hint')"
        >
          <template #label
            ><FieldHelp
              op="model-tools"
              param="minRelative"
              :value="minRelative"
              :default-value="IMAGE_QUALITY_DEFAULTS.minRelative"
              >{{ t('dialog.imageQuality.minRelative.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minRelative)"
            id="iq-min"
            v-model.number="minRelative"
            :aria-invalid="!!thresholdError"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </SettingsGroup>
      <DataTable v-if="scored.length" :rows="rows" :columns="columns" sort-key="relative" sort-dir="asc">
        <template #cell-relative="{ row }">{{
          row.relative == null ? '—' : t('dialog.imageQuality.relative', { v: row.relative })
        }}</template>
        <template #cell-flags="{ row }"
          ><span :class="{ bad: row.ok === false }">{{ row.flags }}</span></template
        >
      </DataTable>
      <p v-if="scored.length" class="field-hint">
        {{ t('dialog.imageQuality.flagged', { n: flagged.length, total: scored.length }) }}
        <template v-if="duplicates.size">{{ t('dialog.imageQuality.duplicates', { n: duplicates.size }) }}</template>
      </p>
      <p v-if="oldScores" class="field-hint">{{ t('dialog.imageQuality.oldScores', { n: oldScores }) }}</p>
    </template>
    <template #footer>
      <button
        class="btn"
        :disabled="!flagged.length || grouped"
        :title="
          grouped
            ? t('dialog.imageQuality.groupedTip')
            : !flagged.length
              ? noFlagReason
              : t('dialog.imageQuality.groupTip')
        "
        @click="groupFlagged"
      >
        {{ grouped ? t('dialog.imageQuality.grouped') : t('dialog.imageQuality.group') }}
      </button>
      <button
        class="btn btn-danger"
        :disabled="!flagged.length"
        :title="flagged.length ? null : noFlagReason"
        @click="emit('remove', flagged)"
      >
        {{ t('dialog.imageQuality.remove') }}
      </button>
      <button class="btn" @click="emit('close')">{{ t('common.close') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.bad {
  color: var(--danger);
}
</style>
