// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Apart from rasterUnits.js, which needs the CRS library: the product operations and
// websfm-core name units without it.

/** A product/frame `unit` field as a label: 'model' → 'model units'; empty → null. */
export function unitName(unit) {
  if (!unit) return null
  return unit === 'model' ? 'model units' : unit
}
