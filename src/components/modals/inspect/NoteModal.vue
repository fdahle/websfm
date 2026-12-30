<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, nextTick, onMounted } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { NOTE_MAX } from '../../../core/notes.js'
import { t } from '../../../composables/useI18n.js'

// Right-click ▸ Note… on a photo, a GCP or a product (core/notes.js): free text saved
// with the project. Blank text removes the note. The caller resolves the item and saves.
const props = defineProps({
  // 'image' | 'gcp' | 'product'
  kind: { type: String, required: true },
  name: { type: String, required: true },
  note: { type: String, default: '' },
})
const emit = defineEmits(['close', 'save'])

const text = ref(props.note ?? '')
const area = ref(null)
const changed = computed(() => text.value.trim() !== (props.note ?? '').trim())
onMounted(async () => {
  await nextTick()
  area.value?.focus()
})
function save() {
  emit('save', text.value)
  emit('close')
}
</script>

<template>
  <ModalShell :title="t('note.title')" :subtitle="t(`note.of.${kind}`, { name })" width="460px" @close="emit('close')">
    <textarea
      ref="area"
      v-model="text"
      class="note-text"
      rows="6"
      :maxlength="NOTE_MAX"
      :placeholder="t('note.placeholder')"
      :aria-label="t('note.title')"
      @keydown.ctrl.enter.prevent="save"
      @keydown.meta.enter.prevent="save"
    ></textarea>
    <p class="field-hint">{{ t('note.hint') }}</p>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!changed" :title="changed ? null : t('note.unchanged')" @click="save">
        {{ text.trim() || !note ? t('note.save') : t('note.remove') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.note-text {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  font: inherit;
  font-size: 13px;
  padding: 8px;
  border-radius: 6px;
  border: 1px solid var(--panel-border);
  background: var(--bg);
  color: var(--text);
}
.note-text:focus {
  outline: none;
  border-color: var(--accent);
}
</style>
