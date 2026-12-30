<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import StatTiles from '../ui/StatTiles.vue'
import DataTable from '../ui/DataTable.vue'
import ImageNameList from './ImageNameList.vue'
import { useMatchesStore } from '../../../stores/useMatchesStore.js'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { graphHealth } from '../../../core/eval/matchGraph.js'
import { useI18n } from '../../../composables/useI18n.js'

// Quality Report ▸ Matching (WS2.3): connectivity of the accepted match graph, now
// with component MEMBERSHIP (which images fell in each component) and BRIDGE edges
// ("fragile links" whose failure would split the block). Weak/excluded pairs are
// excluded — the graph shown is the one SfM actually seeds from.
const emit = defineEmits(['open-match-list', 'open-image'])
const { t } = useI18n()
const matchesStore = useMatchesStore()
const imagesStore = useImagesStore()

const nameByUuid = computed(() => new Map(imagesStore.images.map((im) => [im.uuid, im.name])))
const idByUuid = computed(() => new Map(imagesStore.images.map((im) => [im.uuid, im.id])))
const imageIds = computed(() => imagesStore.images.map((im) => im.uuid))
const nm = (uuid) => nameByUuid.value.get(uuid) ?? uuid

const pairs = computed(() => {
  const out = []
  for (const e of matchesStore.matchStore.values()) {
    if (e.status !== 'done' || !e.inlierCount) continue
    out.push({ idA: e.idA, idB: e.idB, inlierCount: e.inlierCount, weak: !!e.weak, enabled: e.enabled !== false })
  }
  return out
})
const counts = computed(() => {
  let verified = 0,
    weak = 0,
    excluded = 0
  for (const p of pairs.value) {
    if (!p.enabled) excluded++
    else if (p.weak) weak++
    else verified++
  }
  return { verified, weak, excluded }
})
const health = computed(() => graphHealth(pairs.value, imageIds.value))

const tiles = computed(() => {
  const h = health.value
  const largest = h.components[0]?.length ?? 0
  return [
    {
      label: t('quality.matching.tile.components'),
      value: h.components.length,
      tone: h.components.length > 1 ? 'warn' : 'ok',
      hint: t(h.components.length > 1 ? 'quality.matching.tile.split' : 'quality.matching.tile.connected'),
    },
    {
      label: t('quality.matching.tile.largest'),
      value: largest,
      hint: t('quality.matching.tile.ofImages', { n: imageIds.value.length }),
    },
    {
      label: t('quality.matching.tile.isolated'),
      value: h.isolated.length,
      tone: h.isolated.length ? 'warn' : undefined,
    },
    {
      label: t('quality.matching.tile.fragile'),
      value: h.bridges.length,
      tone: h.bridges.length ? 'warn' : undefined,
      hint: t('quality.matching.tile.bridges'),
    },
    { label: t('quality.matching.tile.verified'), value: counts.value.verified },
    { label: t('quality.matching.tile.weak'), value: counts.value.weak },
  ]
})

// Per-image rows with a component column.
const rows = computed(() =>
  imageIds.value.map((uuid) => ({
    id: uuid,
    name: nm(uuid),
    imageId: idByUuid.value.get(uuid) ?? null,
    degree: health.value.degrees.get(uuid) ?? 0,
    component: (health.value.componentIndex.get(uuid) ?? 0) + 1,
  })),
)
const columns = computed(() => [
  { key: 'name', label: t('quality.matching.col.image'), truncate: true },
  { key: 'degree', label: t('quality.matching.col.degree'), align: 'right' },
  { key: 'component', label: t('quality.matching.col.component'), align: 'right' },
])

// Components as an expandable list (largest first).
const componentList = computed(() =>
  health.value.components.map((c, i) => ({
    id: i,
    rank: i + 1,
    size: c.length,
    images: c.map((uuid) => ({ key: uuid, name: nm(uuid), imageId: idByUuid.value.get(uuid) ?? null })),
  })),
)
const bridges = computed(() => health.value.bridges.map((b, i) => ({ id: i, ...b, a: nm(b.idA), b2: nm(b.idB) })))
</script>

<template>
  <StatTiles :tiles="tiles" />

  <details class="grp" open>
    <summary>{{ t('quality.matching.components', { n: componentList.length }) }}</summary>
    <div class="comp-list">
      <div v-for="c in componentList" :key="c.id" class="comp">
        <div class="comp-head">
          {{ t('quality.matching.rank', { n: c.rank }) }}
          <span class="comp-size">{{ t('quality.matching.images', { n: c.size }) }}</span>
        </div>
        <ImageNameList :items="c.images" @open-image="emit('open-image', $event)" />
      </div>
    </div>
  </details>

  <details v-if="bridges.length" class="grp">
    <summary>{{ t('quality.matching.fragile', { n: bridges.length }) }}</summary>
    <div class="bridge-list">
      <div v-for="b in bridges" :key="b.id" class="bridge">
        <span class="bridge-pair">{{ t('quality.matching.pair', { a: b.a, b: b.b2 }) }}</span>
        <span class="bridge-inl">{{ t('quality.matching.inliers', { n: b.inlierCount }) }}</span>
      </div>
    </div>
    <p class="eval-note">{{ t('quality.matching.fragileNote') }}</p>
  </details>

  <DataTable
    :columns="columns"
    :rows="rows"
    sort-key="degree"
    sort-dir="asc"
    :empty-text="t('quality.matching.noImages')"
    @row-click="(row) => row.imageId != null && emit('open-image', row.imageId)"
  />
  <p class="eval-note">
    {{ t('quality.matching.note') }}
    <button class="link-btn" @click="emit('open-match-list')">{{ t('quality.matching.openList') }}</button>
  </p>
</template>

<style scoped>
.eval-note {
  font-size: 11px;
  color: var(--text-dim);
  margin: 2px 0 0;
  line-height: 1.5;
}
.grp {
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 12px;
}
.grp summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--text);
}
.comp-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}
.comp-head {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.comp-size {
  font-weight: 400;
  color: var(--text-dim);
}
.bridge-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}
.bridge {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}
.bridge-pair {
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--text);
}
.bridge-inl {
  flex-shrink: 0;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}
</style>
