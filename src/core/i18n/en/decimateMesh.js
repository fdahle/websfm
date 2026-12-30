// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Mesh ▾ ▸ Decimate (components/modals/mesh/DecimateMeshModal.vue) and its step
// effect (core/stepEffects/decimateMesh.js).
export default {
  title: 'Decimate Mesh',
  mesh: 'Mesh',
  resultName: '{name} (decimated)',
  step: { collapse: 'Collapse edges' },
  field: {
    targetMode: { label: 'Reduce to', option: { ratio: 'Share', count: 'Triangle count' } },
    targetRatio: { label: 'Share of triangles', unit: '× source' },
    targetTriangles: { label: 'Triangles' },
    preserveBoundary: {
      label: 'Preserve the boundary',
      hint: "Keeps an open surface's outline (a terrain edge, a cut) from being eaten away.",
    },
  },
  textured: 'This mesh is textured; the decimated copy is not. Decimate first, then texture.',
  run: 'Decimate',
  disabled: {
    target: "Set a target of at least 4 triangles, below the mesh's current count",
  },
  effect: {
    tooHigh: 'The target must be below the mesh’s {n, number} triangles.',
    // {boundary}: boundary (below) or nothing.
    collapse:
      '{n, number} → about {target, number} triangles ({pct, number} %), collapsing edges where the surface is flattest first{boundary}.',
    boundary: '; the boundary is kept',
  },
}
