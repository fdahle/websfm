<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { useI18n } from '../../composables/useI18n.js'
import { useTableSort } from '../../composables/useTableSort.js'
import { useVirtualList } from '../../composables/useVirtualList.js'
import ImageThumb from './ImageThumb.vue'

const props = defineProps({
  images: {
    type: Array,
    required: true,
  },
  selectedId: {
    type: String,
    default: null,
  },
})

defineEmits(['select', 'open'])
const { t } = useI18n()
const COLUMNS = ['name', 'dimensions', 'camera', 'focal', 'aperture', 'iso', 'gps', 'keypoints', 'size']
// A file size in binary units, in the user's language.
function fileSize(bytes) {
  if (bytes == null) return null
  if (bytes < 1024) return t('metadataTable.bytes', { v: bytes })
  if (bytes < 1024 * 1024) return t('metadataTable.kb', { v: bytes / 1024 })
  return t('metadataTable.mb', { v: bytes / (1024 * 1024) })
}

// Header-click sorting. Column key → comparable value on each image.
function metaVal(img, key) {
  const m = img.meta || {}
  switch (key) {
    case 'name':
      return img.name?.toLowerCase() ?? ''
    case 'dimensions':
      return m.width ? m.width * (m.height || 1) : null
    case 'camera':
      return m.model?.toLowerCase() ?? ''
    case 'focal':
      return m.focalLength
    case 'aperture':
      return m.fNumber
    case 'iso':
      return m.iso
    case 'gps':
      return m.gpsLat
    case 'keypoints':
      return img.kpStatus === 'done' ? img.kpCount : null
    case 'size':
      return m.fileSize
    default:
      return null
  }
}
const { toggleSort, sortArrow, sorted: sortedImages } = useTableSort(() => props.images, metaVal)

// Thousands of rows: only those in view are in the DOM (composables/useVirtualList).
// Rows have a fixed CSS height (tbody tr), measured once rendered.
const {
  listRef: bodyRef,
  visibleItems: visibleImages,
  padTop,
  padBottom,
} = useVirtualList({ items: () => sortedImages.value, itemHeight: 53, measure: true })
</script>

<template>
  <div class="table-wrap">
    <table v-if="images.length" v-col-resize>
      <thead>
        <tr>
          <th></th>
          <th v-for="c in COLUMNS" :key="c" class="sortable" @click="toggleSort(c)">
            {{ t(`metadataTable.col.${c}`) }} <span class="arrow">{{ sortArrow(c) }}</span>
          </th>
        </tr>
      </thead>
      <tbody ref="bodyRef">
        <tr v-if="padTop" class="v-spacer" aria-hidden="true" :style="{ height: padTop + 'px' }">
          <td colspan="10"></td>
        </tr>
        <tr
          v-for="img in visibleImages"
          :key="img.id"
          data-vrow
          :class="{ selected: img.id === selectedId }"
          @click="$emit('select', img.id)"
          @dblclick="$emit('open', img.id)"
        >
          <td class="thumb-cell">
            <!-- The list thumbnail (useImagesStore), never the full-resolution image. -->
            <ImageThumb :image="img" class="thumb" />
          </td>
          <td class="name-cell" :title="img.name">{{ img.name }}</td>

          <template v-if="img.loading || !img.meta">
            <td colspan="8" class="loading">{{ t('metadataTable.reading') }}</td>
          </template>
          <template v-else>
            <td>
              <span v-if="img.meta.width">{{
                t('metadataTable.dimensionsValue', { w: img.meta.width, h: img.meta.height })
              }}</span>
              <span v-else class="na">—</span>
            </td>
            <td>{{ img.meta.model || '—' }}</td>
            <td :class="{ missing: img.meta.focalLength == null }">
              {{
                img.meta.focalLength != null
                  ? t('metadataTable.focalValue', { v: img.meta.focalLength })
                  : t('metadataTable.missing')
              }}
            </td>
            <td>{{ img.meta.fNumber != null ? t('metadataTable.aperture', { v: img.meta.fNumber }) : '—' }}</td>
            <td>{{ img.meta.iso != null ? t('metadataTable.number', { n: img.meta.iso }) : '—' }}</td>
            <td :class="{ na: img.meta.gpsLat == null }">
              {{
                img.meta.gpsLat != null
                  ? t('metadataTable.gpsValue', { lat: img.meta.gpsLat, lon: img.meta.gpsLon })
                  : '—'
              }}
            </td>
            <td>
              <span v-if="img.kpStatus === 'running'" class="na">…</span>
              <span v-else-if="img.kpStatus === 'done'">{{ t('metadataTable.number', { n: img.kpCount }) }}</span>
              <span v-else-if="img.kpStatus === 'error'" class="missing">{{ t('metadataTable.error') }}</span>
              <span v-else class="na">—</span>
            </td>
            <td>{{ fileSize(img.meta.fileSize) }}</td>
          </template>
        </tr>
        <tr v-if="padBottom" class="v-spacer" aria-hidden="true" :style="{ height: padBottom + 'px' }">
          <td colspan="10"></td>
        </tr>
      </tbody>
    </table>

    <div v-else class="empty">{{ t('metadataTable.empty') }}</div>
  </div>
</template>

<style scoped>
.table-wrap {
  position: absolute;
  inset: 0;
  overflow: auto;
  background: var(--bg);
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

thead th {
  position: sticky;
  top: 0;
  /* Above the thumbnails (ImageThumb is position: relative) scrolling under it. */
  z-index: 1;
  background: var(--panel);
  text-align: left;
  padding: 10px 12px;
  font-weight: 600;
  color: var(--text-dim);
  border-bottom: 1px solid var(--panel-border);
  white-space: nowrap;
}

thead th.sortable {
  cursor: pointer;
  user-select: none;
}
thead th.sortable:hover {
  color: var(--text);
}
.arrow {
  font-size: 9px;
  color: var(--accent);
}

tbody td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--panel-border);
  white-space: nowrap;
}

tbody tr {
  cursor: pointer;
  /* Fixed row height (thumbnail 36 + padding 16 + border 1): the virtual list's
     spacers assume every row is as tall as the first. */
  height: 53px;
}

tbody tr.v-spacer,
tbody tr.v-spacer:hover {
  cursor: default;
  background: none;
}
tbody tr.v-spacer > td {
  padding: 0;
  border: 0;
}

tbody tr:hover {
  background: rgba(255, 255, 255, 0.04);
}

tbody tr.selected {
  background: rgba(14, 99, 156, 0.25);
}

.thumb-cell {
  width: 48px;
}

.thumb {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: 4px;
  background: #000;
  display: block;
}

.name-cell {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.missing {
  color: #e55;
  font-style: italic;
}

.na,
.loading {
  color: var(--text-dim);
}

.empty {
  padding: 40px;
  text-align: center;
  color: var(--text-dim);
}
</style>
