<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The toolbox of a tie point's rays in the 3D view (Alt+click, useTieRays.js): how many
// photos see the point, which, and the widest angle between its rays. `tr` is the
// rays' state and hide action, as one reactive object.
import { computed } from 'vue'
import FloatingToolbox from './FloatingToolbox.vue'
import { keyLabel } from '../../utils/shortcutLabels.js'
import { useI18n } from '../../composables/useI18n.js'

const props = defineProps({ tr: { type: Object, required: true } })
const { t } = useI18n()

const LISTED = 6
const listed = computed(() => props.tr.rays.names.slice(0, LISTED))
const more = computed(() => Math.max(0, props.tr.rays.names.length - LISTED))
</script>

<template>
  <FloatingToolbox
    id="tie-rays-3d"
    :title="t('view3d.rays.title')"
    :width="236"
    :close-title="t('view3d.rays.close')"
    close-key="view3d.raysHide"
    @close="tr.hideRays()"
  >
    <div class="tb-count">{{ t('view3d.rays.seenBy', { n: tr.rays.cameras }) }}</div>
    <ul class="ray-names">
      <li v-for="name in listed" :key="name">{{ name }}</li>
      <li v-if="more" class="ray-more">{{ t('view3d.rays.more', { n: more }) }}</li>
    </ul>
    <div v-if="tr.rays.cameras > 1" class="ray-angle" :title="t('view3d.rays.angleTitle')">
      {{ t('view3d.rays.angle', { deg: tr.rays.angle }) }}
    </div>
    <div class="tb-hint">
      {{ t('view3d.rays.hint', { click: keyLabel('view3d.rays'), esc: keyLabel('view3d.raysHide') }) }}
    </div>
  </FloatingToolbox>
</template>

<style scoped src="./toolbox.css"></style>
<style scoped>
.ray-names {
  margin: 4px 0 6px;
  padding: 0;
  list-style: none;
  font-size: 11px;
  color: var(--text-dim);
  overflow-wrap: anywhere;
}
.ray-angle {
  margin-bottom: 4px;
  font-size: 12px;
}
.ray-more {
  font-style: italic;
}
</style>
