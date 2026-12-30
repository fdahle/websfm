<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { getParam } from '../../core/help/guide.js'
import { useGlossarySettings } from '../../composables/useGlossarySettings.js'
import { openHelp, leaveHelp, dropHelp, paramSpec } from '../../composables/useHelpStack.js'

// A modal field label that explains its setting: wrap the label text,
//   <FieldHelp op="match-features" param="maxNeighbors"
//     :value="settings.maxNeighbors" :default-value="MATCH_DEFAULTS.maxNeighbors">
//     Neighbours per image</FieldHelp>
// Hovering opens a pinnable popup (see useHelpStack.js) with the parameter's
// Guide section; the concepts that prose links (glossary `help:`, other operations
// `guide:`) open popups on top, so a label needs no separate GlossaryTerm.
// "Read more" opens the Guide modal scrolled to this parameter.
//
// `value` is the field's live value and `defaultValue` the code default (pass the
// *_DEFAULTS constant, not the markdown's), so the popup never drifts from the
// code. Leave both out for selects, whose raw values are ids, not labels; the
// Guide marker's default text shows instead. Missing entry or inline help off in
// Settings → plain label text.
//
// The cue is a small "?" after the label, not an underline: a dotted underline
// means a glossary concept (GlossaryTerm, `help:` links in prose), a "?" means
// advice on this setting. The whole label stays the hover target.
//
// Keyboard: when the label belongs to a control (a <label for> or one wrapping it),
// the control's keyboard focus opens the help, as a tooltip does, and the label is
// no Tab stop of its own; one Tab per field. A label with no control is the stop.
// A click into the control opens nothing: the pointer already hovers the label.
const props = defineProps({
  op: { type: String, required: true },
  param: { type: String, required: true },
  value: { type: [String, Number, Boolean], default: null },
  defaultValue: { type: [String, Number, Boolean], default: null },
})

const { glossaryTermsEnabled } = useGlossarySettings()
const active = computed(() => glossaryTermsEnabled.value && !!getParam(props.op, props.param))
const anchorEl = ref(null)
const control = shallowRef(null)
const tabStop = computed(() => active.value && !control.value)

function show() {
  if (!active.value) return
  openHelp(
    0,
    paramSpec(props.op, props.param, anchorEl.value, () => ({ value: props.value, defaultValue: props.defaultValue })),
  )
}
function onLeave() {
  leaveHelp(anchorEl.value)
}
// Focus left the field: close the help even once pinned (a keyboard user has no
// click outside to close it), unless focus went into the popup.
function onBlur(e) {
  if (e.relatedTarget?.closest?.('.glossary-tooltip')) return
  dropHelp(anchorEl.value)
}

function onControlFocus() {
  if (keyboardFocus) show()
}

onMounted(async () => {
  watchModality()
  await nextTick()
  const el = anchorEl.value?.closest('label')?.control
  if (!el) return
  control.value = el
  el.addEventListener('focus', onControlFocus)
  el.addEventListener('blur', onBlur)
})

onBeforeUnmount(() => {
  control.value?.removeEventListener('focus', onControlFocus)
  control.value?.removeEventListener('blur', onBlur)
  dropHelp(anchorEl.value)
})
</script>

<script>
// Whether the last input was a key (Tab, arrows) rather than a pointer, so a click into
// a field does not open its help a second time. One pair of listeners for every label.
let keyboardFocus = false
let watching = false
function watchModality() {
  if (watching || typeof document === 'undefined') return
  watching = true
  document.addEventListener('keydown', () => (keyboardFocus = true), true)
  document.addEventListener('pointerdown', () => (keyboardFocus = false), true)
}
</script>

<template>
  <span
    ref="anchorEl"
    class="field-help"
    :class="{ 'field-help-plain': !active }"
    :tabindex="tabStop ? 0 : undefined"
    @mouseenter="show"
    @mouseleave="onLeave"
    @focus="show"
    @blur="onBlur"
    ><slot /><span v-if="active" class="field-help-icon" aria-hidden="true">?</span></span
  >
</template>

<style scoped>
/* A "?" marks setting advice; a dotted underline (GlossaryTerm) marks a concept. */
.field-help {
  cursor: help;
}
.field-help-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.3em;
  height: 1.3em;
  margin-left: 0.3em;
  border: 1px solid var(--text-dim);
  border-radius: 50%;
  color: var(--text-dim);
  font-size: 0.72em;
  font-weight: 600;
  line-height: 1;
  vertical-align: 0.15em;
}
.field-help:hover,
.field-help:focus-visible {
  color: var(--accent);
}
.field-help:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 2px;
}
.field-help:hover .field-help-icon,
.field-help:focus-visible .field-help-icon {
  color: var(--accent);
  border-color: var(--accent);
}
.field-help-plain {
  cursor: inherit;
  color: inherit;
}
</style>
