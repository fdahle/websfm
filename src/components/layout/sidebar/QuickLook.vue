<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useModalStackEntry } from '../../../composables/useModalStack.js'
import { t } from '../../../composables/useI18n.js'

// A quick look at a photo of the image list (Space, images.quickLook): the photo large
// over the window, its name and camera under it. ← and → step through the photos the
// list shows, and the list's selection follows; Space, Esc or a click outside close it.
// It is a dialog: the rest of the app's keys wait while it is open.
const props = defineProps({
  // The photos the list shows, in its order, and the one looked at.
  images: { type: Array, required: true },
  id: { type: String, required: true },
})
const emit = defineEmits(['close', 'step'])

const index = computed(() => props.images.findIndex((img) => img.id === props.id))
const image = computed(() => props.images[index.value] ?? null)
const camera = computed(() => [image.value?.meta?.make, image.value?.meta?.model].filter(Boolean).join(' '))
const size = computed(() => {
  const m = image.value?.meta
  return m?.width && m?.height ? t('sidebar.quickLook.size', { w: m.width, h: m.height }) : ''
})

const close = () => emit('close')
useModalStackEntry(close)

function step(d) {
  const n = props.images.length
  if (!n) return
  emit('step', props.images[(index.value + d + n) % n].id)
}
function onKey(e) {
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault()
    close()
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault()
    step(1)
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault()
    step(-1)
  }
}
// Capture: the keys are this dialog's while it is open, before any viewer's.
onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <div class="ql-backdrop" @click.self="close">
      <div
        v-if="image"
        class="ql-card"
        role="dialog"
        aria-modal="true"
        :aria-label="t('sidebar.quickLook.title', { name: image.name })"
      >
        <img v-if="image.url" class="ql-photo" :src="image.url" :alt="image.name" />
        <div v-else class="ql-missing">{{ t('sidebar.quickLook.noPreview') }}</div>
        <div class="ql-caption">
          <span class="ql-name">{{ image.name }}</span>
          <span v-if="camera" class="ql-dim">{{ camera }}</span>
          <span v-if="size" class="ql-dim">{{ size }}</span>
          <span class="ql-dim ql-count">{{ t('sidebar.quickLook.position', { i: index + 1, n: images.length }) }}</span>
        </div>
        <div class="ql-hint">{{ t('sidebar.quickLook.hint') }}</div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ql-backdrop {
  position: fixed;
  inset: 0;
  z-index: 8000;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  animation: ql-fade 0.12s ease-out;
}
.ql-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 88vw;
  animation: ql-zoom 0.16s ease-out;
}
.ql-card:focus {
  outline: none;
}
.ql-photo {
  max-width: 88vw;
  max-height: 78vh;
  object-fit: contain;
  border-radius: 6px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.5);
  background: #111;
}
.ql-missing {
  padding: 80px 120px;
  border-radius: 6px;
  background: var(--panel);
  color: var(--text-dim);
}
.ql-caption {
  display: flex;
  gap: 12px;
  align-items: baseline;
  padding: 6px 12px;
  border-radius: 8px;
  background: var(--panel);
  color: var(--text);
  font-size: 12px;
  max-width: 88vw;
}
.ql-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ql-dim {
  color: var(--text-dim);
  white-space: nowrap;
}
.ql-count {
  font-variant-numeric: tabular-nums;
}
.ql-hint {
  color: rgba(255, 255, 255, 0.7);
  font-size: 11px;
}
@keyframes ql-fade {
  from {
    opacity: 0;
  }
}
@keyframes ql-zoom {
  from {
    transform: scale(0.97);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ql-backdrop,
  .ql-card {
    animation: none;
  }
}
:global(:root[data-reduce-motion]) .ql-backdrop,
:global(:root[data-reduce-motion]) .ql-card {
  animation: none;
}
</style>
