<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The toolbox of a photo looked through in the 3D view (Viewer3D.vue ▸ double-click a
// camera): how strongly the photo covers the model, and the way back. `lt` is the
// viewer's look-through state and actions, as one reactive object.
import FloatingToolbox from './FloatingToolbox.vue'
import { useI18n } from '../../composables/useI18n.js'

defineProps({ lt: { type: Object, required: true } })
const { t } = useI18n()
</script>

<template>
  <FloatingToolbox
    id="look-through-3d"
    :title="lt.through.name || t('view3d.through.title')"
    :width="236"
    :close-title="t('view3d.through.close')"
    @close="lt.leave()"
  >
    <label class="tb-field through-field">
      <span>{{ t('view3d.through.opacity') }}</span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        :value="lt.throughOpacity"
        :aria-label="t('view3d.through.opacity')"
        @input="(e) => lt.setOpacity(Number(e.target.value))"
      />
    </label>
    <div class="tb-row">
      <button class="tb-textbtn" :title="t('view3d.through.backTitle')" @click="lt.back()">
        {{ t('view3d.through.back') }}
      </button>
    </div>
    <div class="tb-hint">{{ t('view3d.through.hint') }}</div>
  </FloatingToolbox>
</template>

<style scoped src="./toolbox.css"></style>
<style scoped>
.through-field {
  grid-template-columns: auto 1fr;
}
</style>
