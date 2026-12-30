<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The toolbox of View ▸ Present ▸ Replay, over the 3D view (Viewer3D.vue): how far the
// replay has got, and Again / close. `rp` is the replay's state and actions
// (useReplay.js), as one reactive object.
import FloatingToolbox from './FloatingToolbox.vue'
import { useI18n } from '../../composables/useI18n.js'

defineProps({ rp: { type: Object, required: true } })
const { t } = useI18n()
</script>

<template>
  <FloatingToolbox
    id="replay-3d"
    :title="t('view3d.replay.title')"
    :width="236"
    :close-title="t('view3d.replay.close')"
    @close="rp.stopReplay()"
  >
    <div class="tb-count">{{ t('view3d.replay.progress', { k: rp.replayShown, n: rp.replayTotal }) }}</div>
    <div class="replay-bar" aria-hidden="true">
      <div class="replay-fill" :style="{ width: `${rp.replayTotal ? (100 * rp.replayShown) / rp.replayTotal : 0}%` }" />
    </div>
    <div class="tb-row">
      <button class="tb-textbtn" :title="t('view3d.replay.againTitle')" @click="rp.startReplay()">
        {{ t('view3d.replay.again') }}
      </button>
    </div>
    <div class="tb-hint">{{ t('view3d.replay.hint') }}</div>
  </FloatingToolbox>
</template>

<style scoped src="./toolbox.css"></style>
<style scoped>
.replay-bar {
  height: 4px;
  margin: 6px 0;
  border-radius: 2px;
  background: var(--detail-bg);
  overflow: hidden;
}
.replay-fill {
  height: 100%;
  background: var(--accent-hover);
  transition: width 0.1s linear;
}
</style>
