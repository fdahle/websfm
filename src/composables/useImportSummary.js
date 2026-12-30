// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref } from 'vue'

// The last batch of photos an import added, for the card that sums it up
// (layout/ImportSummaryCard.vue): { uuids, bytes, at }. Set by the images store when
// an import of two or more photos has read their metadata; the card reads the photos
// themselves, so a photo removed meanwhile simply drops out.
export const lastImport = ref(null)

export function announceImport(uuids, bytes) {
  if (uuids.length < 2) return
  lastImport.value = { uuids, bytes, at: Date.now() }
}
