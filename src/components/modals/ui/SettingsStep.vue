<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onMounted, onUnmounted, onUpdated, ref, useSlots, watchEffect } from 'vue'
import { useStepLayout } from '../../../composables/useStepLayout.js'
import ExperimentalBadge from '../../layout/ExperimentalBadge.vue'
import { isMsg } from '../../../core/i18n/index.js'
import { useOpenDialog } from '../../../composables/openDialogs.js'
import { t, tx } from '../../../composables/useI18n.js'

// One numbered stage of a pipeline modal: "① Resize → ② Tile → ③ Detect → ④ Keep".
// It says *where in the order of operations* its fields act and what they do to this
// project's data right now (`effect`, computed by the modal). `inactive` marks a step
// that cannot matter in the current configuration.
//
// In a dialog with a step layout (useStepLayout.js; dev/planning/plan-dialog-layout.md)
// every step is a group: its header (number · title · short fact, `effect` = { short,
// long }) opens and closes it. Open, it shows the long effect, its everyday fields (the
// default slot) and, while the footer's Show advanced settings is on, its advanced
// fields (the `tuning` slot, counted as they render: a field its own v-if leaves out
// is not counted; `more` 0 drops the slot). They are counted in a closed step too, kept
// in the page but hidden, so the footer's switch knows whether the dialog has any. With
// the switch off, a gray note says how many are hidden (a note, not a link: the footer
// switch shows them). A step that is inactive dims only its fact: its fields stay as
// usable as any other. A step with
// everyday fields starts open. Without a layout it is drawn as before: always open, the
// effect line under the title, an inactive step dimmed. `experimental` (an id of
// core/help/experimental.js) puts an Experimental badge after the title.
const props = defineProps({
  step: { type: [Number, String], required: true },
  title: { type: String, required: true },
  effect: { type: [String, Object], default: '' },
  inactive: { type: Boolean, default: false },
  more: { type: Number, default: null },
  experimental: { type: String, default: null },
})
const slots = useSlots()
const layout = useStepLayout()
// `effect` is a string, a message (core/i18n), or { short, long } of either.
const pair = computed(() =>
  props.effect && typeof props.effect === 'object' && !isMsg(props.effect) ? props.effect : null,
)
const long = computed(() => tx(pair.value ? (pair.value.long ?? '') : props.effect))
const short = computed(() => tx(pair.value?.short ?? ''))
if (layout && slots.default) layout.startOpen(props.step)
const open = computed(() => !!layout && layout.isOpen(props.step))
const hasAdvanced = computed(() => !!slots.tuning && props.more !== 0)
// The advanced fields that render now: the part is kept in the page (hidden while Show
// advanced settings is off) so its fields can be counted.
const advancedEl = ref(null)
const advancedCount = ref(0)
// A warning about an advanced field shows with it; it is not a setting of its own.
const countAdvanced = () => {
  const n = [...(advancedEl.value?.children ?? [])].filter((el) => !el.matches?.('.warn-box')).length
  if (n !== advancedCount.value) advancedCount.value = n
}
onMounted(countAdvanced)
onUpdated(countAdvanced)
// Whether the footer's Show advanced settings has anything of this step's to show, open
// or closed: the fields that render now.
if (layout) {
  watchEffect(() => layout.reportAdvanced(props.step, hasAdvanced.value && advancedCount.value > 0))
  onUnmounted(() => layout.forgetStep(props.step))
}
// What this step says it will do, for the assistant reading the open dialog
// (openDialogs.js): title and effect as the user sees them, in the UI language, so the
// assistant names the steps as the dialog does.
const dialog = useOpenDialog()
if (dialog) {
  watchEffect(() =>
    dialog.effects.set(String(props.step), {
      title: props.title,
      long: long.value + (props.inactive ? ' (inactive)' : ''),
    }),
  )
  onUnmounted(() => dialog.effects.delete(String(props.step)))
}
</script>

<template>
  <div v-if="!layout" class="settings-step" :class="{ inactive }">
    <div class="step-head">
      <span class="step-num">{{ step }}</span>
      <span class="step-title">{{ title }}</span>
      <ExperimentalBadge v-if="experimental" :id="experimental" />
    </div>
    <div v-if="long || $slots.effect" class="step-effect">
      <slot name="effect">{{ long }}</slot>
    </div>
    <div v-if="$slots.default" class="step-fields"><slot /></div>
  </div>

  <div v-else class="settings-step group" :class="{ open, off: inactive }" :data-step-id="step">
    <button
      type="button"
      class="step-head step-toggle"
      :aria-expanded="open"
      :aria-label="`${step}. ${title}${short ? `: ${short}` : ''}`"
      @click="layout.toggle(step)"
    >
      <span class="step-num">{{ step }}</span>
      <span class="step-title">{{ title }}</span>
      <ExperimentalBadge v-if="experimental" :id="experimental" />
      <span v-if="short" class="step-fact">{{ short }}</span>
      <span class="step-chevron" aria-hidden="true">{{ open ? '▾' : '▸' }}</span>
    </button>
    <template v-if="open">
      <div v-if="long || $slots.effect" class="step-effect step-detail">
        <slot name="effect">{{ long }}</slot>
      </div>
      <div v-if="$slots.default" class="step-fields"><slot /></div>
    </template>
    <!-- Kept in the page, hidden, while the step is closed too: so its fields are counted
         (the footer's switch asks whether any step has some), never shown. -->
    <div v-if="hasAdvanced" v-show="open && layout.showAdvanced.value && advancedCount" class="step-advanced">
      <div class="step-advanced-label">{{ t('common.advanced') }}</div>
      <div ref="advancedEl" class="step-fields"><slot name="tuning" /></div>
    </div>
    <div v-if="open && hasAdvanced && advancedCount && !layout.showAdvanced.value" class="step-advanced-hidden">
      {{ t('common.advancedHidden', { n: advancedCount }) }}
    </div>
  </div>
</template>

<style scoped>
.settings-step {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-left: 12px;
  border-left: 2px solid var(--panel-border);
}
.step-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: -23px;
}
.step-num {
  width: 20px;
  height: 20px;
  flex: none;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
  background: var(--accent);
}
.step-title {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-dim);
  white-space: nowrap;
}
.step-effect {
  font-size: 11px;
  line-height: 1.45;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.step-fields {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
/* Without a layout: an inactive step is dimmed as a whole. */
.settings-step.inactive .step-num {
  background: var(--text-dim);
}
.settings-step.inactive .step-effect {
  color: var(--text-dim);
}
.settings-step.inactive .step-fields {
  opacity: 0.6;
}

/* In a step layout: the header is the group's toggle. */
.step-toggle {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  width: calc(100% + 23px);
}
.step-toggle:hover .step-title,
.step-toggle:hover .step-chevron {
  color: var(--accent);
}
.step-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 4px;
}
.step-fact {
  font-size: 11px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.group.off .step-fact {
  color: var(--text-dim);
  font-style: italic;
}
.step-chevron {
  margin-left: auto;
  padding-left: 8px;
  font-size: 11px;
  color: var(--text-dim);
}
.group:not(.open) {
  border-left-color: transparent;
}
.step-detail {
  color: var(--text-dim);
}
.step-advanced {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--panel-border);
}
.step-advanced-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-dim);
}
.step-advanced-hidden {
  font-size: 10px;
  color: var(--text-dim);
}
</style>
