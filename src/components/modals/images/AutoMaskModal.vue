<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { checkNumberFields } from '../../../utils/numberFields.js'
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import { AUTO_MASK_DEFAULTS } from '../../../core/defaults.user.js'
import {
  autoMaskEffects,
  autoMaskShorts,
  autoMaskDoesSomething,
  objectStepInactive,
  maskFileEffects,
  maskFileShorts,
} from '../../../core/stepEffects/autoMask.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { t, txError } from '../../../composables/useI18n.js'

// Masks… (Tools ▸ Images ▾): the one place masks are made for many photos. Which photos
// (a selection, the photo in front, a camera, all), then the source: Rules, four steps
// the run applies in this order (the edges, a fixed strip or the film frame found on
// each scan; the text on the photos; a colour key; the flat areas: core/maskContent.js; all
// but the object: core/objectMask.js),
// or Files (one mask file for every photo, or files paired with the photos by name).
// Either makes the base of each photo's mask and adds to or replaces the base earlier
// rules and files made; what was painted by hand (Picture ▸ Edit Mask) stays on top
// (core/mask.js ▸ Layers). Rules can be tried on one photo first (Preview), which saves
// nothing. Run closes the dialog and the work goes on in the progress window
// (composables/useAutoMaskRun.js, useDialogRuns onMaskFilesImport). Masked pixels are
// EXCLUDED from feature detection and depth maps on their next run (core/mask.js).
const props = defineProps({
  images: { type: Array, default: () => [] },
  sensors: { type: Array, default: () => [] },
  // Whether the photos' text has been read (useImagesStore hasPhotoText).
  hasText: { type: Function, default: () => false },
  // The base of a photo's mask and whether it is painted (useImagesStore).
  maskBaseOf: { type: Function, default: (img) => img.mask?.blob ?? null },
  hasMaskPaint: { type: Function, default: () => false },
  // How files pair with photos (useImagesStore planMaskImport).
  planImport: { type: Function, default: () => null },
  // What the dialog opened on: { imageIds, scope: 'selected' | 'front' } or null.
  initialScope: { type: Object, default: null },
  // The photo in front (an image tab), or null.
  frontImageId: { type: [Number, String], default: null },
  // The rules on one photo, kept aside (useAutoMaskRun previewAutoMask, cancelPreview).
  preview: { type: Function, default: null },
  cancelPreview: { type: Function, default: () => {} },
  // Whether the sparse model's cameras look at one point (core/objectMask.js
  // convergencePoint), and whether a photo has a camera in it: Masks ▸ Object.
  modelPoint: { type: Boolean, default: false },
  hasPose: { type: Function, default: () => false },
})
const emit = defineEmits(['close', 'run', 'import'])

const SIDE_KEYS = ['top', 'right', 'bottom', 'left']
// The number fields' ranges, shared with the Masks (rules) workflow block (core/settingRanges.js).
const R = blockRanges('mask-rules')
const D = AUTO_MASK_DEFAULTS

// Kept outside `settings` (an object, and the source): saved with the run and a preset.
const sides = ref(Object.fromEntries(SIDE_KEYS.map((k) => [k, D.border])))
const source = ref('rules')
const dialog = useDialogSettings('masks', D, {
  extra: { sides, source },
  extraValid: {
    sides: (v) => SIDE_KEYS.every((k) => Number.isFinite(v?.[k]) && v[k] >= 0),
    source: (v) => v === 'rules' || v === 'files',
  },
})
const settings = dialog.settings

// ── Which photos ──────────────────────────────────────────────────────────────
// The selection or the photo the dialog opened on, the photo in front, a camera when
// there are several, or all.
const byId = computed(() => new Map(props.images.map((img) => [img.id, img])))
const initialIds = computed(() => (props.initialScope?.imageIds ?? []).filter((id) => byId.value.has(id)))
const frontId = computed(() => {
  if (props.initialScope?.scope === 'front' && initialIds.value.length) return initialIds.value[0]
  return byId.value.has(props.frontImageId) ? props.frontImageId : null
})
const scopeOptions = computed(() => {
  const counts = new Map()
  for (const img of props.images) counts.set(img.sensorId, (counts.get(img.sensorId) ?? 0) + 1)
  const used = props.sensors.filter((s) => counts.has(s.id))
  return [
    ...(props.initialScope?.scope === 'selected' && initialIds.value.length
      ? [{ id: 'selected', label: t('autoMask.photos.selected', { n: initialIds.value.length }) }]
      : []),
    ...(frontId.value != null
      ? [{ id: 'front', label: t('autoMask.photos.front', { name: byId.value.get(frontId.value).name }) }]
      : []),
    { id: 'all', label: t('autoMask.photos.all', { n: props.images.length }) },
    ...(used.length > 1
      ? used.map((s) => ({
          id: `sensor:${s.id}`,
          label: t('autoMask.photos.sensor', { name: s.label, n: counts.get(s.id) }),
        }))
      : []),
  ]
})
const scope = ref(
  props.initialScope?.scope === 'selected' && initialIds.value.length
    ? 'selected'
    : props.initialScope?.scope === 'front' && frontId.value != null
      ? 'front'
      : 'all',
)
const photos = computed(() => {
  const v = scope.value
  if (v === 'selected') return initialIds.value.map((id) => byId.value.get(id))
  if (v === 'front') return frontId.value != null ? [byId.value.get(frontId.value)] : []
  if (v.startsWith('sensor:')) return props.images.filter((img) => `sensor:${img.sensorId}` === v)
  return props.images
})
const sized = computed(() => photos.value.filter((img) => img.meta?.width > 0 && img.meta?.height > 0))
const photoIds = computed(() => photos.value.map((img) => img.id))

const sources = computed(() => [
  { id: 'rules', label: t('autoMask.source.rules') },
  { id: 'files', label: t('autoMask.source.files') },
])
const methods = computed(() => [
  { id: 'off', label: t('autoMask.edges.off') },
  { id: 'strip', label: t('autoMask.edges.strip') },
  { id: 'frame', label: t('autoMask.edges.frame') },
])
const existingModes = computed(() => [
  { id: 'merge', label: t('autoMask.existing.merge') },
  { id: 'replace', label: t('autoMask.existing.replace') },
])
const colourModes = computed(() => [
  { id: 'off', label: t('autoMask.edges.off') },
  { id: 'dark', label: t('autoMask.colour.dark') },
  { id: 'bright', label: t('autoMask.colour.bright') },
  { id: 'pick', label: t('autoMask.colour.pick') },
])
const objectModes = computed(() => [
  { id: 'off', label: t('autoMask.edges.off') },
  { id: 'centre', label: t('autoMask.object.centre') },
  {
    id: 'model',
    label: t('autoMask.object.model'),
    disabled: !props.modelPoint,
    reason: t('autoMask.object.modelReason'),
  },
])

function onSideInput(key, e) {
  const v = Math.max(0, Math.round(Number(e.target.value) || 0))
  if (settings.value.linked) sides.value = Object.fromEntries(SIDE_KEYS.map((k) => [k, v]))
  else sides.value = { ...sides.value, [key]: v }
}
// The four margins as the help box's "Current" value: one number while all agree.
const borderText = computed(() => {
  const v = SIDE_KEYS.map((k) => sides.value[k])
  return `${v.every((x) => x === v[0]) ? v[0] : v.join(' / ')} ${t('autoMask.px')}`
})
// The rules as the run and the effects take them.
const rules = computed(() => ({ ...settings.value, sides: { ...sides.value } }))

// The masks the photos already have, from rules and files, and by hand.
const masked = computed(() => sized.value.filter((img) => props.maskBaseOf(img)).length)
const painted = computed(() => sized.value.filter((img) => props.hasMaskPaint(img)).length)

// What each step does to these photos (core/stepEffects/autoMask.js).
const effects = computed(() => {
  const project = {
    photos: sized.value.length,
    unsized: photos.value.length - sized.value.length,
    unread: sized.value.filter((img) => !props.hasText(img)).length,
    masked: masked.value,
    painted: painted.value,
    posed: sized.value.filter((img) => props.hasPose(img)).length,
    point: props.modelPoint,
  }
  return withShorts(autoMaskEffects(rules.value, project), autoMaskShorts(rules.value))
})

// A blank or negative edge, inset or text margin would reach the masks as NaN.
const numbers = computed(() => {
  const s = settings.value
  return checkNumberFields(
    { ...s, ...Object.fromEntries(Object.entries(sides.value).map(([k, v]) => [`side_${k}`, v])) },
    {
      ...Object.fromEntries(
        SIDE_KEYS.map((k) => [
          `side_${k}`,
          { label: { key: `autoMask.edges.side.${k}` }, ...R.border, when: s.edges === 'strip' },
        ]),
      ),
      frameInset: { label: { key: 'autoMask.edges.inset' }, ...R.frameInset, when: s.edges === 'frame' },
      textPad: { label: { key: 'autoMask.text.pad' }, ...R.textPad, when: !!s.text },
      colourTolerance: { label: { key: 'autoMask.colour.tolerance' }, ...R.colourTolerance, when: s.colour !== 'off' },
      colourGrow: { label: { key: 'autoMask.colour.grow' }, ...R.colourGrow, when: s.colour !== 'off' },
      flatThreshold: { label: { key: 'autoMask.flat.threshold' }, ...R.flatThreshold, when: !!s.flat },
      flatGrow: { label: { key: 'autoMask.flat.grow' }, ...R.flatGrow, when: !!s.flat },
      objectMargin: { label: { key: 'autoMask.object.margin' }, ...R.objectMargin, when: s.object !== 'off' },
    },
  )
})
// Why the rules cannot run (or be previewed) as set, or null.
const rulesReason = computed(() =>
  !sized.value.length
    ? t('autoMask.disabled.noSizes')
    : !autoMaskDoesSomething(rules.value)
      ? t('autoMask.disabled.nothing')
      : settings.value.object === 'model' && !props.modelPoint
        ? t('autoMask.object.modelReason')
        : !numbers.value.valid
          ? t('common.invalidNumbers', {
              fields: [...new Set(numbers.value.invalid.map((x) => x.label.key))].map((key) => ({ key })),
            })
          : null,
)

// ── Files ─────────────────────────────────────────────────────────────────────
// One file: the same mask on every photo chosen. Several, or a folder: each file goes to
// the photo of its name.
const fileInput = ref(null)
const folderInput = ref(null)
const files = ref([])
const pairing = ref('name')
function pickFiles() {
  fileInput.value.value = ''
  fileInput.value.click()
}
function pickFolder() {
  folderInput.value.value = ''
  folderInput.value.click()
}
function onFiles(e, fromFolder) {
  const list = Array.from(e.target.files || [])
  if (!list.length) return
  files.value = list
  pairing.value = !fromFolder && list.length === 1 ? 'all' : 'name'
}
const plan = computed(() =>
  files.value.length ? props.planImport(files.value, { imageIds: photoIds.value, pairing: pairing.value }) : null,
)
const fileArgs = computed(() => ({
  plan: plan.value,
  pairing: pairing.value,
  fileName: files.value[0]?.name ?? '',
  photos: photos.value.length,
  masked: masked.value,
  painted: painted.value,
  existing: settings.value.existing,
}))
const fileEffects = computed(() => withShorts(maskFileEffects(fileArgs.value), maskFileShorts(fileArgs.value)))
const filesReason = computed(() =>
  !files.value.length
    ? t('autoMask.disabled.noFiles')
    : !plan.value?.pairs.length
      ? t('autoMask.disabled.noPairs')
      : null,
)

// ── Preview ───────────────────────────────────────────────────────────────────
// The rules on one photo (the one in front when it is among those chosen, else the
// first), shown over it; nothing is saved. The settings it was made with are kept, so
// a change since says so.
const previewPhoto = computed(() => {
  const front = frontId.value != null ? sized.value.find((img) => img.id === frontId.value) : null
  return front ?? sized.value[0] ?? null
})
const previewing = ref(false)
const previewResult = ref(null) // { url, imageId, key } — url null: nothing masked
const previewError = ref(null) // why the last preview failed, for the screen
const settingsKey = computed(() => JSON.stringify(rules.value))
const previewOutdated = computed(
  () =>
    !!previewResult.value &&
    (previewResult.value.key !== settingsKey.value || previewResult.value.imageId !== previewPhoto.value?.id),
)
function dropPreview() {
  if (previewResult.value?.url) URL.revokeObjectURL(previewResult.value.url)
  previewResult.value = null
}
async function runPreview() {
  const img = previewPhoto.value
  if (!img || !props.preview) return
  previewing.value = true
  previewError.value = null
  const key = settingsKey.value
  try {
    const blob = await props.preview(rules.value, img.id)
    if (blob === undefined) return
    dropPreview()
    previewResult.value = { url: blob ? URL.createObjectURL(blob) : null, imageId: img.id, key }
  } catch (err) {
    dropPreview()
    previewError.value = txError(err)
  } finally {
    previewing.value = false
  }
}
const previewReason = computed(() => (previewing.value ? t('autoMask.disabled.previewing') : rulesReason.value))
watch(source, () => props.cancelPreview())
onBeforeUnmount(() => {
  props.cancelPreview()
  dropPreview()
})

const runReason = computed(() =>
  previewing.value
    ? t('autoMask.disabled.previewing')
    : source.value === 'files'
      ? filesReason.value
      : rulesReason.value,
)

function run() {
  dialog.remember()
  props.cancelPreview()
  if (source.value === 'files') {
    emit('import', {
      files: files.value,
      pairing: pairing.value,
      imageIds: photoIds.value,
      existing: settings.value.existing,
    })
    return
  }
  const s = settings.value
  emit('run', {
    imageIds: photoIds.value,
    edges: s.edges,
    sides: { ...sides.value },
    frameInset: s.frameInset,
    text: s.text,
    textPad: s.textPad,
    textRecurring: s.textRecurring,
    colour: s.colour,
    colourPick: s.colourPick,
    colourTolerance: s.colourTolerance,
    colourEdge: s.colourEdge,
    colourGrow: s.colourGrow,
    flat: s.flat,
    flatThreshold: s.flatThreshold,
    flatEdge: s.flatEdge,
    flatGrow: s.flatGrow,
    object: s.object,
    objectMargin: s.objectMargin,
    existing: s.existing,
  })
}

provideStepLayout('auto-mask')
</script>

<template>
  <ModalShell class="auto-mask" :title="t('autoMask.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <p class="field-hint">{{ t('autoMask.intro') }}</p>

    <SourcePicker
      id="am-photos"
      v-model="scope"
      variant="inline"
      :label="t('autoMask.photos.label')"
      :items="scopeOptions"
      :option-label="(o) => o.label"
    />
    <SettingsField :label="t('autoMask.source.label')">
      <SegmentedControl v-model="source" :options="sources" />
    </SettingsField>

    <template v-if="source === 'rules'">
      <SettingsStep
        step="1"
        :title="t('autoMask.step.edges')"
        :effect="effects.edges"
        :inactive="settings.edges === 'off'"
        :more="settings.edges === 'off' ? 0 : null"
      >
        <SettingsField>
          <template #label
            ><FieldHelp op="masks" param="edges">{{ t('autoMask.edges.method') }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.edges" :options="methods" />
        </SettingsField>
        <SettingsField v-if="settings.edges === 'strip'" :unit="t('autoMask.px')">
          <template #label
            ><FieldHelp
              op="masks"
              param="border"
              :value="borderText"
              :default-value="`${AUTO_MASK_DEFAULTS.border} px`"
              >{{ t('autoMask.edges.strip') }}</FieldHelp
            ></template
          >
          <div class="sides">
            <label v-for="k in SIDE_KEYS" :key="k" class="side">
              <span class="side-label">{{ t(`autoMask.edges.side.${k}`) }}</span>
              <input
                v-bind="inputRange(R.border)"
                class="field-input"
                type="number"
                :value="sides[k]"
                @input="onSideInput(k, $event)"
              />
            </label>
          </div>
        </SettingsField>

        <template #tuning>
          <label v-if="settings.edges === 'strip'" class="checkbox-row"
            ><input v-model="settings.linked" type="checkbox" class="checkbox" />
            <FieldHelp op="masks" param="linked" :value="settings.linked" :default-value="AUTO_MASK_DEFAULTS.linked">{{
              t('autoMask.edges.linked')
            }}</FieldHelp></label
          >
          <SettingsField v-if="settings.edges === 'frame'" label-for="am-inset" :unit="t('autoMask.edges.insetUnit')">
            <template #label
              ><FieldHelp
                op="masks"
                param="frameInset"
                :value="settings.frameInset"
                :default-value="AUTO_MASK_DEFAULTS.frameInset"
                >{{ t('autoMask.edges.inset') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.frameInset)"
              id="am-inset"
              v-model.number="settings.frameInset"
              class="field-input"
              type="number"
            />
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep
        step="2"
        :title="t('autoMask.step.text')"
        :effect="effects.text"
        :inactive="!settings.text"
        :more="settings.text ? null : 0"
        experimental="textMask"
      >
        <label class="checkbox-row"
          ><input v-model="settings.text" type="checkbox" class="checkbox" />
          <FieldHelp op="masks" param="text" :value="settings.text" :default-value="AUTO_MASK_DEFAULTS.text">{{
            t('autoMask.text.enabled')
          }}</FieldHelp></label
        >

        <template #tuning>
          <template v-if="settings.text">
            <SettingsField label-for="am-pad" :unit="t('autoMask.px')">
              <template #label
                ><FieldHelp
                  op="masks"
                  param="textPad"
                  :value="settings.textPad"
                  :default-value="AUTO_MASK_DEFAULTS.textPad"
                  >{{ t('autoMask.text.pad') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.textPad)"
                id="am-pad"
                v-model.number="settings.textPad"
                class="field-input"
                type="number"
              />
            </SettingsField>
            <label class="checkbox-row"
              ><input v-model="settings.textRecurring" type="checkbox" class="checkbox" />
              <FieldHelp
                op="masks"
                param="textRecurring"
                :value="settings.textRecurring"
                :default-value="AUTO_MASK_DEFAULTS.textRecurring"
                >{{ t('autoMask.text.recurring') }}</FieldHelp
              ></label
            >
          </template>
        </template>
      </SettingsStep>

      <SettingsStep
        step="3"
        :title="t('autoMask.step.colour')"
        :effect="effects.colour"
        :inactive="settings.colour === 'off'"
        :more="settings.colour === 'off' ? 0 : null"
        experimental="contentMask"
      >
        <SettingsField>
          <template #label
            ><FieldHelp op="masks" param="colour">{{ t('autoMask.colour.mode') }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.colour" :options="colourModes" />
        </SettingsField>
        <SettingsField v-if="settings.colour === 'pick'" label-for="am-colour">
          <template #label
            ><FieldHelp
              op="masks"
              param="colourPick"
              :value="settings.colourPick.toUpperCase()"
              :default-value="AUTO_MASK_DEFAULTS.colourPick.toUpperCase()"
              >{{ t('autoMask.colour.value') }}</FieldHelp
            ></template
          >
          <input id="am-colour" v-model="settings.colourPick" type="color" />
        </SettingsField>
        <SettingsField v-if="settings.colour !== 'off'" label-for="am-tol" unit="%">
          <template #label
            ><FieldHelp
              op="masks"
              param="colourTolerance"
              :value="settings.colourTolerance"
              :default-value="AUTO_MASK_DEFAULTS.colourTolerance"
              >{{ t('autoMask.colour.tolerance') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.colourTolerance)"
            id="am-tol"
            v-model.number="settings.colourTolerance"
            class="field-input"
            type="number"
          />
        </SettingsField>

        <template #tuning>
          <template v-if="settings.colour !== 'off'">
            <label class="checkbox-row"
              ><input v-model="settings.colourEdge" type="checkbox" class="checkbox" />
              <FieldHelp
                op="masks"
                param="colourEdge"
                :value="settings.colourEdge"
                :default-value="AUTO_MASK_DEFAULTS.colourEdge"
                >{{ t('autoMask.colour.edge') }}</FieldHelp
              ></label
            >
            <SettingsField label-for="am-cgrow" :unit="t('autoMask.px')">
              <template #label
                ><FieldHelp
                  op="masks"
                  param="colourGrow"
                  :value="settings.colourGrow"
                  :default-value="AUTO_MASK_DEFAULTS.colourGrow"
                  >{{ t('autoMask.colour.grow') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.colourGrow)"
                id="am-cgrow"
                v-model.number="settings.colourGrow"
                class="field-input"
                type="number"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>

      <SettingsStep
        step="4"
        :title="t('autoMask.step.flat')"
        :effect="effects.flat"
        :inactive="!settings.flat"
        :more="settings.flat ? null : 0"
        experimental="contentMask"
      >
        <label class="checkbox-row"
          ><input v-model="settings.flat" type="checkbox" class="checkbox" />
          <FieldHelp op="masks" param="flat" :value="settings.flat" :default-value="AUTO_MASK_DEFAULTS.flat">{{
            t('autoMask.flat.enabled')
          }}</FieldHelp></label
        >
        <SettingsField v-if="settings.flat" label-for="am-flat" :unit="t('autoMask.flat.thresholdUnit')">
          <template #label
            ><FieldHelp
              op="masks"
              param="flatThreshold"
              :value="settings.flatThreshold"
              :default-value="AUTO_MASK_DEFAULTS.flatThreshold"
              >{{ t('autoMask.flat.threshold') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.flatThreshold)"
            id="am-flat"
            v-model.number="settings.flatThreshold"
            class="field-input"
            type="number"
          />
        </SettingsField>

        <template #tuning>
          <template v-if="settings.flat">
            <label class="checkbox-row"
              ><input v-model="settings.flatEdge" type="checkbox" class="checkbox" />
              <FieldHelp
                op="masks"
                param="flatEdge"
                :value="settings.flatEdge"
                :default-value="AUTO_MASK_DEFAULTS.flatEdge"
                >{{ t('autoMask.flat.edge') }}</FieldHelp
              ></label
            >
            <SettingsField label-for="am-fgrow" :unit="t('autoMask.px')">
              <template #label
                ><FieldHelp
                  op="masks"
                  param="flatGrow"
                  :value="settings.flatGrow"
                  :default-value="AUTO_MASK_DEFAULTS.flatGrow"
                  >{{ t('autoMask.flat.grow') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.flatGrow)"
                id="am-fgrow"
                v-model.number="settings.flatGrow"
                class="field-input"
                type="number"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>

      <SettingsStep
        step="5"
        :title="t('autoMask.step.object')"
        :effect="effects.object"
        :inactive="objectStepInactive(settings, { point: modelPoint })"
        :more="settings.object === 'off' ? 0 : null"
        experimental="objectMask"
      >
        <SettingsField>
          <template #label
            ><FieldHelp op="masks" param="object">{{ t('autoMask.object.mode') }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.object" :options="objectModes" />
        </SettingsField>
        <SettingsField v-if="settings.object !== 'off'" label-for="am-omargin" :unit="t('autoMask.px')">
          <template #label
            ><FieldHelp
              op="masks"
              param="objectMargin"
              :value="settings.objectMargin"
              :default-value="AUTO_MASK_DEFAULTS.objectMargin"
              >{{ t('autoMask.object.margin') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.objectMargin)"
            id="am-omargin"
            v-model.number="settings.objectMargin"
            class="field-input"
            type="number"
          />
        </SettingsField>
      </SettingsStep>
    </template>

    <SettingsStep v-else step="1" :title="t('autoMask.files.step')" :effect="fileEffects.files">
      <div class="input-row">
        <button class="btn" :title="t('autoMask.files.pickTip')" @click="pickFiles">
          {{ t('autoMask.files.pick') }}
        </button>
        <button class="btn" :title="t('autoMask.files.folderTip')" @click="pickFolder">
          {{ t('autoMask.files.folder') }}
        </button>
        <span v-if="files.length" class="field-hint">{{ t('autoMask.files.chosen', { n: files.length }) }}</span>
      </div>
    </SettingsStep>

    <SettingsStep
      :step="source === 'rules' ? '6' : '2'"
      :title="t('autoMask.step.existing')"
      :effect="source === 'rules' ? effects.existing : fileEffects.existing"
      :inactive="!masked"
    >
      <SettingsField>
        <template #label
          ><FieldHelp op="masks" param="existing">{{ t('autoMask.existing.label') }}</FieldHelp></template
        >
        <SegmentedControl v-model="settings.existing" :options="existingModes" />
      </SettingsField>
    </SettingsStep>

    <div v-if="source === 'rules' && previewPhoto && preview" class="am-preview">
      <div class="input-row">
        <button
          class="btn"
          :disabled="!!previewReason"
          :title="previewReason ?? t('autoMask.preview.tip')"
          @click="runPreview"
        >
          {{ t('autoMask.preview.button', { name: previewPhoto.name }) }}
        </button>
        <span v-if="previewing" class="field-hint">{{ t('autoMask.preview.running') }}</span>
        <span v-else-if="previewOutdated" class="field-hint">{{ t('autoMask.preview.outdated') }}</span>
      </div>
      <div
        v-if="previewResult && byId.get(previewResult.imageId)"
        class="am-preview-frame"
        :class="{ outdated: previewOutdated }"
      >
        <img :src="byId.get(previewResult.imageId).url" alt="" />
        <img
          v-if="previewResult.url"
          class="am-preview-mask"
          :src="previewResult.url"
          :alt="t('autoMask.preview.alt', { name: byId.get(previewResult.imageId).name })"
        />
      </div>
      <p v-if="previewResult && !previewResult.url" class="field-hint">{{ t('autoMask.preview.none') }}</p>
      <p v-if="previewError" class="field-hint warn">{{ t('autoMask.preview.failed', { reason: previewError }) }}</p>
    </div>

    <input ref="fileInput" type="file" accept="image/*,.tif,.tiff" multiple hidden @change="onFiles($event, false)" />
    <input ref="folderInput" type="file" webkitdirectory multiple hidden @change="onFiles($event, true)" />

    <template #footer>
      <ShowAdvancedSettings />
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!runReason" :title="runReason" @click="run">
        {{
          source === 'files'
            ? t('autoMask.importRun', { n: plan?.pairs.length ?? 0 })
            : t('autoMask.run', { n: sized.length })
        }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.sides {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
}
.side {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.side-label {
  font-size: 12px;
  color: var(--text-dim);
}
.side .field-input {
  width: 64px;
}
.am-preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}
.am-preview-frame {
  position: relative;
  align-self: flex-start;
  max-width: 100%;
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  overflow: hidden;
}
.am-preview-frame img {
  display: block;
  max-width: 100%;
  max-height: 260px;
}
.am-preview-frame .am-preview-mask {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0.5;
}
.am-preview-frame.outdated {
  opacity: 0.55;
}
</style>
