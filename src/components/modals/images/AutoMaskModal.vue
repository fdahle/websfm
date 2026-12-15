<script setup>
import { checkNumberFields } from '../../../utils/numberFields.js'
import { ref, computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import { AUTO_MASK_DEFAULTS } from '../../../core/defaults.user.js'
import { autoMaskEffects, autoMaskShorts, autoMaskDoesSomething } from '../../../core/stepEffects/autoMask.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { t } from '../../../composables/useI18n.js'

// Auto Mask (Tools ▸ Images ▾): masks from a rule rather than a painted or imported
// file, in four steps the run applies in this order: the edges (a fixed strip, or the
// film frame found on each scan), the text on the photos, a colour key and the flat
// areas (core/maskContent.js); then the result is merged with or replaces a mask a
// photo already has. Run closes the dialog and the masks are
// written in the progress window (composables/useAutoMaskRun.js). Masked pixels are
// EXCLUDED from feature detection and depth maps on their next run (core/mask.js).
const props = defineProps({
  images: { type: Array, default: () => [] },
  sensors: { type: Array, default: () => [] },
  // Whether the photos' text has been read (useImagesStore hasPhotoText).
  hasText: { type: Function, default: () => false },
})
const emit = defineEmits(['close', 'run'])

const SIDE_KEYS = ['top', 'right', 'bottom', 'left']
const D = AUTO_MASK_DEFAULTS
const filmProject = props.sensors.some((s) => s.kind === 'film')
const settings = ref({
  edges: D.edges ?? (filmProject ? 'frame' : 'off'),
  sides: Object.fromEntries(SIDE_KEYS.map((k) => [k, D.border])),
  linked: D.linked,
  frameInset: D.frameInset,
  text: D.text,
  textPad: D.textPad,
  textRecurring: D.textRecurring,
  colour: D.colour,
  colourPick: D.colourPick,
  colourTolerance: D.colourTolerance,
  colourEdge: D.colourEdge,
  colourGrow: D.colourGrow,
  flat: D.flat,
  flatThreshold: D.flatThreshold,
  flatEdge: D.flatEdge,
  flatGrow: D.flatGrow,
  existing: D.existing,
})

// Which photos: all, or those of one sensor (a film roll, a camera) when there are
// several.
const scope = ref('all')
const scopeOptions = computed(() => {
  const counts = new Map()
  for (const img of props.images) counts.set(img.sensorId, (counts.get(img.sensorId) ?? 0) + 1)
  const used = props.sensors.filter((s) => counts.has(s.id))
  return [
    { id: 'all', label: t('autoMask.photos.all', { n: props.images.length }) },
    ...(used.length > 1
      ? used.map((s) => ({ id: s.id, label: t('autoMask.photos.sensor', { name: s.label, n: counts.get(s.id) }) }))
      : []),
  ]
})
const photos = computed(() =>
  scope.value === 'all' ? props.images : props.images.filter((img) => img.sensorId === scope.value),
)
const sized = computed(() => photos.value.filter((img) => img.meta?.width > 0 && img.meta?.height > 0))

const methods = computed(() => [
  { id: 'off', label: t('autoMask.edges.off') },
  { id: 'strip', label: t('autoMask.edges.strip') },
  { id: 'frame', label: t('autoMask.edges.frame') },
])
const colourModes = computed(() => [
  { id: 'off', label: t('autoMask.edges.off') },
  { id: 'dark', label: t('autoMask.colour.dark') },
  { id: 'bright', label: t('autoMask.colour.bright') },
  { id: 'pick', label: t('autoMask.colour.pick') },
])

function onSideInput(key, e) {
  const v = Math.max(0, Math.round(Number(e.target.value) || 0))
  const s = settings.value.sides
  if (settings.value.linked) for (const k of SIDE_KEYS) s[k] = v
  else s[key] = v
}
// The four margins as the help box's "Current" value: one number while all agree.
const borderText = computed(() => {
  const v = SIDE_KEYS.map((k) => settings.value.sides[k])
  return `${v.every((x) => x === v[0]) ? v[0] : v.join(' / ')} ${t('autoMask.px')}`
})

// What each step does to these photos (core/stepEffects/autoMask.js).
const effects = computed(() => {
  const project = {
    photos: sized.value.length,
    unsized: photos.value.length - sized.value.length,
    unread: sized.value.filter((img) => !props.hasText(img)).length,
    masked: sized.value.filter((img) => img.mask).length,
  }
  return withShorts(autoMaskEffects(settings.value, project), autoMaskShorts(settings.value))
})
const masked = computed(() => sized.value.some((img) => img.mask))

// A blank or negative edge, inset or text margin would reach the masks as NaN.
const numbers = computed(() => {
  const s = settings.value
  return checkNumberFields(
    { ...s, ...Object.fromEntries(Object.entries(s.sides ?? {}).map(([k, v]) => [`side_${k}`, v])) },
    {
      ...Object.fromEntries(
        Object.keys(s.sides ?? {}).map((k) => [
          `side_${k}`,
          { label: { key: `autoMask.edges.side.${k}` }, min: 0, integer: true, when: s.edges === 'strip' },
        ]),
      ),
      frameInset: { label: { key: 'autoMask.edges.inset' }, min: 0, max: 10, when: s.edges === 'frame' },
      textPad: { label: { key: 'autoMask.text.pad' }, min: 0, integer: true, when: !!s.text },
      colourTolerance: { label: { key: 'autoMask.colour.tolerance' }, min: 0, max: 100, when: s.colour !== 'off' },
      colourGrow: { label: { key: 'autoMask.colour.grow' }, min: 0, integer: true, when: s.colour !== 'off' },
      flatThreshold: { label: { key: 'autoMask.flat.threshold' }, min: 0, max: 255, when: !!s.flat },
      flatGrow: { label: { key: 'autoMask.flat.grow' }, min: 0, integer: true, when: !!s.flat },
    },
  )
})
const runReason = computed(() =>
  !sized.value.length
    ? t('autoMask.disabled.noSizes')
    : !autoMaskDoesSomething(settings.value)
      ? t('autoMask.disabled.nothing')
      : !numbers.value.valid
        ? t('common.invalidNumbers', {
            fields: [...new Set(numbers.value.invalid.map((x) => x.label.key))].map((key) => ({ key })),
          })
        : null,
)

function run() {
  const s = settings.value
  emit('run', {
    imageIds: photos.value.map((img) => img.id),
    edges: s.edges,
    sides: { ...s.sides },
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
    existing: s.existing,
  })
}

provideStepLayout('auto-mask')
</script>

<template>
  <ModalShell class="auto-mask" :title="t('autoMask.title')" @close="emit('close')">
    <p class="field-hint">{{ t('autoMask.intro') }}</p>

    <SourcePicker
      id="am-photos"
      v-model="scope"
      variant="inline"
      :label="t('autoMask.photos.label')"
      :items="scopeOptions"
      :option-label="(o) => o.label"
    />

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
              class="field-input"
              type="number"
              min="0"
              step="1"
              :value="settings.sides[k]"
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
            id="am-inset"
            v-model.number="settings.frameInset"
            class="field-input"
            type="number"
            min="0"
            max="10"
            step="0.1"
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
            <input id="am-pad" v-model.number="settings.textPad" class="field-input" type="number" min="0" step="1" />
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
          id="am-tol"
          v-model.number="settings.colourTolerance"
          class="field-input"
          type="number"
          min="0"
          max="100"
          step="1"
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
              id="am-cgrow"
              v-model.number="settings.colourGrow"
              class="field-input"
              type="number"
              min="0"
              step="1"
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
          id="am-flat"
          v-model.number="settings.flatThreshold"
          class="field-input"
          type="number"
          min="0"
          max="255"
          step="0.5"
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
              id="am-fgrow"
              v-model.number="settings.flatGrow"
              class="field-input"
              type="number"
              min="0"
              step="1"
            />
          </SettingsField>
        </template>
      </template>
    </SettingsStep>

    <SettingsStep step="5" :title="t('autoMask.step.existing')" :effect="effects.existing" :inactive="!masked">
      <SettingsField>
        <template #label
          ><FieldHelp op="masks" param="existing">{{ t('autoMask.existing.label') }}</FieldHelp></template
        >
        <div class="input-row">
          <label class="checkbox-row"
            ><input v-model="settings.existing" type="radio" class="checkbox" value="merge" />
            {{ t('autoMask.existing.merge') }}</label
          >
          <label class="checkbox-row"
            ><input v-model="settings.existing" type="radio" class="checkbox" value="replace" />
            {{ t('autoMask.existing.replace') }}</label
          >
        </div>
      </SettingsField>
    </SettingsStep>

    <template #footer>
      <ShowAdvancedSettings />
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!runReason" :title="runReason" @click="run">
        {{ t('autoMask.run', { n: sized.length }) }}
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
</style>
