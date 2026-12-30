<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import FloatingToolbox from './FloatingToolbox.vue'
import I18nText from '../I18nText.vue'
import { useI18n } from '../../composables/useI18n.js'

// Shown over the workspace while Set Real-World Scale has handed a scale-bar point to
// the image view to be marked (useGcpEditing `scaleSetupMarkerId`). Marking itself is
// the image view's point editing; this says that a scale-bar point is being marked,
// how far it got, and leads back: Back to scale bars reopens the dialog, Stop (or ×)
// leaves marking. Once the point is marked in two photos the dialog reopens by itself.
const props = defineProps({
  // The point being marked.
  name: { type: String, required: true },
  // Names of the photos it is marked in so far.
  marked: { type: Array, default: () => [] },
  // Marks the dialog waits for before it reopens.
  needed: { type: Number, default: 2 },
  // Whether the open tab is a photo, where a click marks the point.
  onPhoto: { type: Boolean, default: false },
})
const emit = defineEmits(['back', 'stop'])
const { t } = useI18n()
</script>

<template>
  <FloatingToolbox
    id="scale-bar-marking"
    :title="t('toolbox.scaleBar.title')"
    anchor="top-center"
    :width="260"
    :close-title="t('toolbox.scaleBar.stop')"
    @close="emit('stop')"
  >
    <div class="tb-line">
      <I18nText k="toolbox.scaleBar.marking" :params="{ name: props.name, n: needed }" />
    </div>
    <div class="tb-line sb-progress">
      <span v-for="i in needed" :key="i" class="sb-dot" :class="{ on: i <= marked.length }" />
      {{ t('toolbox.scaleBar.progress', { done: Math.min(marked.length, needed), n: needed }) }}
      <span v-if="marked.length" class="sb-names" :title="marked.join(', ')">· {{ marked.join(', ') }}</span>
    </div>
    <div v-if="!onPhoto" class="tb-hint">{{ t('toolbox.scaleBar.openPhoto') }}</div>
    <div class="tb-row">
      <button class="tb-textbtn" :title="t('toolbox.scaleBar.backTitle')" @click="emit('back')">
        {{ t('toolbox.scaleBar.back') }}
      </button>
      <button class="tb-textbtn" :title="t('toolbox.scaleBar.stopTitle')" @click="emit('stop')">
        {{ t('toolbox.scaleBar.stopShort') }}
      </button>
    </div>
  </FloatingToolbox>
</template>

<style scoped src="./toolbox.css"></style>
<style scoped>
.sb-progress {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  color: var(--text-dim);
}
.sb-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  border: 1px solid var(--text-dim);
}
.sb-dot.on {
  background: var(--accent);
  border-color: var(--accent);
}
.sb-names {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
