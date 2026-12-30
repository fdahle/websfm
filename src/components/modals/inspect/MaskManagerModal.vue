<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { t } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'
import { ref, computed } from 'vue'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import ImageThumb from '../../controls/ImageThumb.vue'
import ModalShell from '../ui/ModalShell.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'

// View ▸ Masks: every photo's mask, to look at. Each row shows the photo with its mask
// over it and where the mask comes from (rules or files, painting by hand: core/mask.js
// ▸ Layers); Open shows the photo in its tab with the mask on. Masks are made elsewhere:
// by rules or from files in Tools ▸ Images ▾ ▸ Masks…, by hand in Picture ▸ Edit Mask,
// and cleared from the sidebar's right-click menu. Red is EXCLUDED from feature
// detection and depth maps from their next run on.
const emit = defineEmits(['close', 'open'])

const imagesStore = useImagesStore()

const FILTERS = ['all', 'masked', 'painted', 'none']
const filter = ref('all')
const filterOptions = computed(() => FILTERS.map((id) => ({ id, label: t(`maskManager.filter.${id}`) })))

const masked = (img) => !!img.mask
const painted = (img) => imagesStore.hasMaskPaint(img)
const fromRules = (img) => !!imagesStore.maskBaseOf(img)

const maskedCount = computed(() => imagesStore.images.filter(masked).length)
const rows = computed(() => {
  const f = filter.value
  return imagesStore.images.filter((img) =>
    f === 'masked' ? masked(img) : f === 'painted' ? painted(img) : f === 'none' ? !masked(img) : true,
  )
})
</script>

<template>
  <!-- Flush and a fixed height: the sub-bar stays put while the list scrolls. -->
  <ModalShell
    class="mask-manager"
    :title="t('maskManager.title')"
    :subtitle="t('maskManager.subtitle', { masked: maskedCount, total: imagesStore.images.length })"
    width="760px"
    height="80vh"
    flush
    :scroll="false"
    @close="emit('close')"
  >
    <div class="subbar">
      <SegmentedControl v-model="filter" :options="filterOptions" />
      <span class="hint"><I18nText k="maskManager.where" /></span>
    </div>

    <div class="list">
      <div v-if="!imagesStore.images.length" class="empty">{{ t('maskManager.noImages') }}</div>
      <div v-else-if="!rows.length" class="empty">{{ t('maskManager.noMatch') }}</div>

      <div v-for="img in rows" :key="img.id" class="row" @dblclick="emit('open', img.id)">
        <span class="thumb">
          <ImageThumb :image="img" />
          <img v-if="img.mask" class="mask" :src="img.mask.url" alt="" draggable="false" />
        </span>
        <span class="name" :title="img.name">{{ img.name }}</span>
        <span v-if="fromRules(img)" class="badge on">{{ t('maskManager.badge.base') }}</span>
        <span v-if="painted(img)" class="badge on">{{ t('maskManager.badge.painted') }}</span>
        <span v-if="!masked(img)" class="badge">{{ t('maskManager.badge.none') }}</span>
        <button class="btn sm" :title="t('maskManager.openTip')" @click="emit('open', img.id)">
          {{ t('maskManager.open') }}
        </button>
      </div>
    </div>
  </ModalShell>
</template>

<style scoped>
.subbar {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--panel-border);
  flex-shrink: 0;
}
.hint {
  font-size: 11px;
  color: var(--text-dim);
}
.list {
  flex: 1;
  overflow: auto;
  min-height: 0;
  background: var(--bg);
}
.empty {
  padding: 40px;
  text-align: center;
  color: var(--text-dim);
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 16px;
  border-bottom: 1px solid var(--panel-border);
}
/* The photo and its mask drawn to the same box, so the red lies on what it masks. */
.thumb {
  position: relative;
  display: flex;
  width: 96px;
  height: 72px;
  border-radius: 3px;
  background: #000;
  flex-shrink: 0;
  overflow: hidden;
}
.thumb :deep(img),
.thumb .mask {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.thumb .mask {
  position: absolute;
  inset: 0;
  opacity: 0.5;
  pointer-events: none;
}
.name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 10px;
  background: var(--bg);
  color: var(--text-dim);
  border: 1px solid var(--panel-border);
  white-space: nowrap;
}
.badge.on {
  background: rgba(255, 80, 80, 0.18);
  color: #ff9a9a;
  border-color: rgba(255, 80, 80, 0.4);
}
.btn {
  background: var(--accent);
  border: none;
  color: #fff;
  font: inherit;
  font-size: 12px;
  padding: 5px 11px;
  border-radius: 5px;
  cursor: pointer;
}
.btn.sm {
  font-size: 11px;
  padding: 4px 9px;
}
.btn:hover {
  filter: brightness(1.1);
}
</style>
