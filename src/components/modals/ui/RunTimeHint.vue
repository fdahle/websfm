<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The footer's "About 4 min, as the last run" (core/runTimes.js): how long this step
// took last in this project, scaled to the photos there are now. While its dialog is
// open it arms what Run would time (useRunTimes.js).
import { computed, onBeforeUnmount, watchEffect } from 'vue'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { isImageEnabled } from '../../../core/imageEnabled.js'
import { runTimeHint, settingsSignature } from '../../../core/runTimes.js'
import { armRunTime, disarmRunTime, runTimes } from '../../../composables/useRunTimes.js'
import { t, tx } from '../../../composables/useI18n.js'

const props = defineProps({
  step: { type: String, required: true },
  settings: { type: Object, default: () => ({}) },
})
const images = useImagesStore()
const projects = useProjectsStore()

const now = computed(() => ({
  step: props.step,
  projectId: projects.currentProjectId,
  n: images.images.filter(isImageEnabled).length,
  sig: settingsSignature(props.settings),
}))
watchEffect(() => armRunTime(now.value))
onBeforeUnmount(() => disarmRunTime(props.step))

const hint = computed(() => runTimeHint(runTimes.value[now.value.projectId]?.steps?.[props.step] ?? null, now.value))
</script>

<template>
  <span v-if="hint" class="run-time" :title="t('runTime.title')">{{ tx(hint) }}</span>
</template>

<style scoped>
.run-time {
  margin-right: 8px;
  font-size: 12px;
  color: var(--text-dim);
}
</style>
