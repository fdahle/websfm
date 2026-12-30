// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Reconstruct ▸ Rebuild Outdated (components/modals/pipeline/RebuildModal.vue), and the
// offer after a step outdated the products (composables/useRebuildOutdated.js).
export default {
  toast: '{n, plural, one {# product is} other {# products are}} outdated',
  action: 'Rebuild…',
  title: 'Rebuild Outdated',
  subtitle: '{n, plural, one {# product is outdated} other {# products are outdated}}',
  intro:
    'These were built before the model changed, so they no longer fit it. The steps below build them again, in this order, each with the settings it last ran with in this project.',
  none: 'Nothing is outdated: every main product fits the current model.',
  field: {
    kind: {
      dense: 'Rebuild the dense cloud',
      mesh: 'Rebuild the mesh',
      dem: 'Rebuild the DEM',
      ortho: 'Rebuild the orthophoto',
    },
    replace: 'Replace the outdated products',
  },
  effect: {
    product: '"{name}" is outdated: {reason}.',
    productPlain: '"{name}" is outdated.',
    left: 'Off: "{name}" stays as it is, outdated.',
    stays: '"{name}" will still be outdated: it is built from "{source}", which is left as it is. Rebuild that too.',
    georeference:
      'The change dropped the georeference, and a product below was built in it. Georeference the model first: it needs you, so it does not run by itself.',
    depth: 'The change deleted the depth maps, which a product below is made from.',
    notNeeded: 'Not needed for the products chosen.',
  },
  short: {
    product: 'outdated',
    left: 'left as it is',
    stays: 'still outdated after',
    needed: 'needed first',
    notNeeded: 'not needed',
  },
  settings: 'Settings: {list}',
  georeference: 'Georeference…',
  openBuilder: 'Open in Workflow Builder',
  cancel: 'Cancel',
  run: 'Rebuild',
  busy: 'Wait for the run to finish',
  pick: 'Tick at least one product to rebuild',
  georefFirst: 'Georeference the model first (step 1), or untick the products built in a georeference',
  done: '{n, plural, one {# product rebuilt} other {# products rebuilt}}',
}
