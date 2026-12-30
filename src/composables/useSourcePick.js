// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, ref, unref } from 'vue'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { t } from './useI18n.js'

// The cloud / mesh a tool dialog acts on (Tools ▸ Point Cloud ▾ / Mesh ▾, Build Mesh,
// Filter Cloud, …), and — called a second time with `exclude` — the reference it is
// compared with (Align to Reference, Distance to Reference).
//
// `id` is a writable computed for the dialog's <select v-model>. It reads the user's
// pick while that pick is still among the options, and otherwise the main product
// among them (Set as main), else the first option — so it is never a stale id that
// leaves the select blank and Run disabled:
//   - a reference picker whose `exclude` is the source re-picks a different item
//     when the user moves the current reference into the source slot (and returns
//     to the user's reference once it is allowed again);
//   - an item removed while the dialog is open falls back to the first one left.
// `initialId` is read once, at creation (the selection the dialog was opened from);
// an id that is not among the items is ignored.
//
//   items      array, ref/computed or getter of `{ id, … }`
//   initialId  value, ref or getter
//   exclude    value, ref or getter: an id never offered (the other slot's pick)
const read = (v) => (typeof v === 'function' ? v() : unref(v))

// The cloud an option stands for (an option may be a cloud or a { id, name, … } row).
function cloudOf(item) {
  if (!item?.id) return null
  return useReconstructionStore().clouds.find((c) => c.id === item.id) ?? null
}
const isMainOption = (item) => {
  const cloud = cloudOf(item)
  return !!cloud && useReconstructionStore().isMainProduct(cloud)
}

export function useSourcePick(items, { initialId = null, exclude = null } = {}) {
  const chosen = ref(read(initialId) ?? null)
  const options = computed(() => {
    const skip = read(exclude)
    const list = read(items) ?? []
    return skip == null ? list : list.filter((it) => it.id !== skip)
  })
  const id = computed({
    get: () =>
      options.value.some((it) => it.id === chosen.value)
        ? chosen.value
        : ((options.value.find(isMainOption) ?? options.value[0])?.id ?? null),
    set: (v) => {
      chosen.value = v
    },
  })
  const item = computed(() => options.value.find((it) => it.id === id.value) ?? null)
  return { id, item, options }
}

// Option labels shared by the pickers (what each dialog's <option> text has always read),
// in the user's language (core/i18n/<lang>/common.js ▸ sourceOption).
// An outdated cloud (built on an input that changed since) stays on offer, named so —
// a user who picks it has a reason; the main one says so too.
export function statusTags(item) {
  const cloud = cloudOf(item)
  if (!cloud) return ''
  const recon = useReconstructionStore()
  const tags = [recon.isMainProduct(cloud) && 'main', recon.productStatus(cloud).outdated && 'outdated']
  return tags
    .filter(Boolean)
    .map((tag) => ` · ${t(`common.sourceOption.${tag}`)}`)
    .join('')
}
/** "Name — 1,234 points" */
export const cloudOptionLabel = (c) =>
  t('common.sourceOption.cloud', { name: c.name, count: c.count ?? 0, tags: statusTags(c) })
/** "Name — 1,234 triangles" (a mesh's `count` is its triangle count) */
export const meshOptionLabel = (m) =>
  t('common.sourceOption.mesh', { name: m.name, count: m.count ?? 0, tags: statusTags(m) })
/** A DEM or orthophoto by name, the main one and an outdated one said so. */
export function rasterOptionLabel(p) {
  const recon = useReconstructionStore()
  const tags = [recon.isMainProduct(p) && 'main', recon.productStatus(p).outdated && 'outdated']
    .filter(Boolean)
    .map((tag) => ` · ${t(`common.sourceOption.${tag}`)}`)
    .join('')
  return t('common.sourceOption.reference', { name: p.name, tags })
}
/** A reference: a cloud by name, a mesh marked " (mesh)". */
export const referenceOptionLabel = (c) =>
  t(c.kind === 'mesh' ? 'common.sourceOption.referenceMesh' : 'common.sourceOption.reference', {
    name: c.name,
    tags: statusTags(c),
  })
