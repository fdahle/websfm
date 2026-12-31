<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The GCP marks whose photo name fits more than one photo (core/io/gcpMarks.js): the user
// says which photo each one is on. Names are shown as text.
import { watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import ImageThumb from '../../controls/ImageThumb.vue'
import { t } from '../../../composables/useI18n.js'

const props = defineProps({
  // useGcpsStore pendingMarks.
  marks: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'assign', 'discard'])

watch(
  () => props.marks.length,
  (n) => {
    if (!n) emit('close')
  },
  { immediate: true },
)

// What tells namesakes apart: the file name, where the photo was renamed.
const origin = (image) => (image.sourceName !== image.name ? image.sourceName : null)
</script>

<template>
  <ModalShell :title="t('gcpImport.marksDialog.title')" width="min(760px, calc(100vw - 32px))" @close="emit('close')">
    <p class="intro">{{ t('gcpImport.marksDialog.intro') }}</p>
    <table class="marks">
      <thead>
        <tr>
          <th>{{ t('gcpImport.marksDialog.point') }}</th>
          <th>{{ t('gcpImport.marksDialog.photo') }}</th>
          <th>{{ t('gcpImport.marksDialog.pixel') }}</th>
          <th>{{ t('gcpImport.marksDialog.choose') }}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        <tr v-for="m in marks" :key="m.id">
          <td>{{ m.gcpName }}</td>
          <td>{{ m.imageName }}</td>
          <td>{{ m.px }}, {{ m.py }}</td>
          <td>
            <div class="candidates">
              <button
                v-for="c in m.candidates"
                :key="c.image.id"
                class="btn candidate"
                :disabled="c.taken"
                :title="c.taken ? t('gcpImport.marksDialog.taken') : c.image.name"
                @click="emit('assign', { gcpId: m.gcpId, markId: m.id, imageId: c.image.id })"
              >
                <ImageThumb class="thumb" :image="c.image" />
                <span>{{ c.image.name }}</span>
                <small v-if="origin(c.image)">{{ origin(c.image) }}</small>
              </button>
              <span v-if="!m.candidates.length">{{ t('gcpImport.marksDialog.none') }}</span>
            </div>
          </td>
          <td>
            <button class="btn" @click="emit('discard', { gcpId: m.gcpId, markId: m.id })">
              {{ t('gcpImport.marksDialog.discard') }}
            </button>
          </td>
        </tr>
      </tbody>
    </table>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.close') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.intro {
  margin: 0;
  font-size: 12px;
  color: var(--text-dim);
}
.marks {
  border-collapse: collapse;
  font-size: 12px;
  color: var(--text);
}
.marks th,
.marks td {
  border: 1px solid var(--panel-border);
  padding: 4px 8px;
  text-align: left;
  vertical-align: top;
}
.candidates {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.candidate {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  overflow-wrap: anywhere;
}
.thumb {
  width: 96px;
  height: 72px;
}
.candidate small {
  color: var(--text-dim);
}
</style>
