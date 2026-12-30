// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Mesh ▾ ▸ Clean (components/modals/mesh/CleanMeshModal.vue) and its step effects
// (core/stepEffects/cleanMesh.js).
export default {
  title: 'Clean Mesh',
  source: 'Mesh',
  resultName: '{name} (cleaned)',
  step: {
    weld: 'Weld duplicate vertices',
    pieces: 'Remove small pieces',
    bridges: 'Remove long-edge bridges',
    holes: 'Fill holes',
    compact: 'Drop unused vertices and flat triangles',
  },
  field: {
    minFraction: 'Smaller than',
    minFractionUnit: '× largest piece',
    minTriangles: 'Or fewer than',
    minTrianglesUnit: 'triangles',
    maxEdgeFactor: 'Longer than',
    maxEdgeFactorUnit: '× median edge',
    maxEdgeFactorHint: 'Poisson stretches long thin triangles across gaps in the data. Lower removes more.',
    fillAll: 'Close all holes (watertight)',
    fillAllHint:
      'Closes every opening, including an open surface’s outer rim: for objects to 3D-print or measure volume, not for terrain.',
    maxHoleEdges: 'Up to',
    maxHoleEdgesUnit: 'edges around the hole',
  },
  run: 'Clean',
  disabled: {
    noStep: 'Turn on at least one clean-up step',
  },
  effect: {
    weld: 'Corners at the same place are joined into one vertex, so the triangles connect; a mesh that already shares them is unchanged.',
    weldOff:
      'Off: vertices stay as they are. An STL-style import, every triangle on its own, then has no pieces, edges or holes to find.',
    pieces:
      'Pieces with fewer than {fraction, number, ::.######} × the largest piece’s triangles, or fewer than {n, number}, are removed.',
    piecesOff: 'Off: every disconnected piece is kept.',
    bridges:
      'Triangles with an edge longer than {factor, number} × the median edge, stretched across gaps, are removed.',
    bridgesOff: 'Off: long bridging triangles stay.',
    // {textured}: 'true' when the mesh has a texture; the closed patches get a flat colour on it.
    holes:
      'Holes ringed by up to {n, number} edges are closed{textured, select, true {; each patch takes the colour of the texture around it, since no photo covers it} other {}}.',
    holesAll:
      'Every opening is closed, the outer rim included: the result is watertight{textured, select, true {; each patch takes the colour of the texture around it, since no photo covers it} other {}}.',
    holesOff: 'Off: holes stay open.',
    compact: 'Vertices no triangle uses and triangles with no area are dropped.',
    compactOff: 'Off: unused vertices and flat triangles stay.',
  },
  short: {
    weld: 'weld',
    pieces: '< {fraction, number, ::.######} × largest',
    bridges: '> {factor, number} × median edge',
    holes: '≤ {n, number} edges',
    holesAll: 'watertight',
    compact: 'compact',
  },
}
