// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Quality Report ▸ Products (components/modals/eval/EvalProductsSection.vue): the DEM
// against a reference DEM.
export default {
  title: 'DEM vs reference DEM',
  noDem: 'Build a DEM first.',
  noReference: 'No reference DEM in the project — import one from Import ▸ Reference DEM / Ortho.',
  reference: 'Reference',
  meta: {
    datum: 'datum {datum}',
    sigma: ' · σ {sigma}',
    offset: ' · offset {offset}',
    converted: ' · converted to {to} ({range})',
  },
  stable: 'Stable ground',
  allCells: 'All cells',
  area: 'Area',
  wholeDem: 'Whole DEM',
  excluded: '{n, plural, one {# DEM cell} other {# DEM cells}} outside left out',
  comparing: 'Comparing…',
  noOverlap: 'The DEM and the reference do not overlap — check that both are in the CRS they declare.',
  coregister: 'Co-register DEM…',
  map: 'Difference map',
  mapAlt: 'DEM minus reference, blue below and red above',
  mapFoot: 'Blue: DEM below the reference · red: above · grey: no reference height',
  hist: 'Distribution of ΔZ',
  binTip: '{value} {unit}: {n, plural, one {# cell} other {# cells}}',
  median: 'median',
  histFoot: 'Dashed: zero · solid: median.',
  beyond: '{n, plural, one {# cell} other {# cells}} beyond the plotted range.',
  note: 'ΔZ = DEM − reference at each DEM cell the reference covers{step, plural, =1 {} other { (every {nth} cell each way)}}; the reference is sampled bilinearly in its own CRS. Median and NMAD describe the bulk and ignore blunders (water, shadow, vegetation edges); RMSE does not. A bias that grows with slope points to a horizontal shift between the two DEMs rather than a vertical one.',
  nth: '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
}
