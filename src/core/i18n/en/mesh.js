// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Build Mesh (components/modals/mesh/MeshModal.vue) and its step effects
// (core/stepEffects/mesh.js).
export default {
  title: 'Build Mesh',
  run: 'Build Mesh',
  preset: {
    low: { label: 'Coarse', blurb: 'Up to 250 k triangles · quick preview' },
    medium: { label: 'Balanced', blurb: 'Up to 1 M triangles · default' },
    high: { label: 'Fine', blurb: 'Up to 4 M triangles · slow, needs much memory' },
  },
  noDense:
    'No dense point cloud yet. Build one first (<strong>Reconstruct ▸ Dense Model</strong>): meshing reconstructs a surface over the dense cloud.',
  noNormals:
    'No dense cloud has per-point normals, which screened Poisson requires. Build the dense cloud again (<strong>Reconstruct ▸ Dense Model</strong>) to compute them, or estimate them (<strong>Tools ▸ Point Cloud ▾ ▸ Estimate normals…</strong>), then build the mesh.',
  noCameras: 'Needs a sparse model with registered photos',
  step: {
    solve: 'Solve the surface',
    trim: 'Trim',
    holes: 'Fill small holes',
    floaters: 'Remove floating pieces',
    colour: 'Colour',
    texture: 'Texture',
  },
  field: {
    depth: {
      label: 'Octree depth',
      unit: 'levels',
      hint: '0 = Auto: picked from the cloud by the leaf size and triangle limit below.',
    },
    leafSpacings: {
      label: 'Leaf size',
      unit: '× point spacing',
      hint: "How fine Auto goes: the octree leaf it aims for, in the cloud's point spacings.",
    },
    maxTriangles: {
      label: 'Triangle limit',
      unit: 'triangles',
      hint: 'Auto lowers the depth until the mesh stays within this size.',
    },
    screening: {
      label: 'Screening weight',
      hint: 'How tightly the surface fits the points. 0 = smoothest/fastest; higher hugs the data.',
    },
    tiles: {
      label: 'Tiles',
      hint: 'Auto: in tiles only when one solve would not fit in memory.',
      auto: 'Auto',
      off: 'Off',
    },
    trim: {
      label: 'Surface trimming',
      hint: 'How much of the closed Poisson surface is cut back to where the points are.',
      off: 'Off',
      gentle: 'Gentle',
      strong: 'Strong',
    },
    distanceTrim: {
      label: 'Distance trim',
      unit: '× spacing',
      hint: 'Also cut triangles farther than this many sample spacings from any point. 0 = off.',
    },
    fillHoles: {
      label: 'Fill small holes',
      hint: 'Close small holes the trimming opened, where the surrounding surface is solid.',
    },
    removeFloaters: {
      label: 'Remove floating pieces',
      hint: "Drop disconnected pieces that explain only a few of the cloud's points — stray specks and leftover clutter.",
    },
    minPiecePct: {
      label: 'Floating piece size',
      hint: "Pieces supported by less than this share of the main surface's points are removed.",
    },
    colorize: {
      label: 'Transfer colour from the dense cloud',
      hint: 'Colour each mesh vertex from the nearest dense point.',
    },
    texture: {
      label: 'Texture from the photos',
      hint: 'Bake a photo texture onto the new mesh from the registered photos.',
    },
    textureQuality: {
      label: 'Texture resolution',
      hint: 'How fine the texture is: native photo pixels, half or a quarter.',
    },
  },
  // A triangle count as people say it: 650 k, 1.2 M.
  tri: { n: '{n, number}', k: '{n, number} k', m: '{n, number} M' },
  effect: {
    leaves: 'leaves of {n, number} point spacings',
    about: 'about {tri} triangles',
    what: '{leaves}, {about}',
    depth: {
      fixed: 'at octree depth {depth, number} ({what}, lowered when the cloud is too sparse for it)',
      fixedBare: 'at octree depth {depth, number} (lowered when the cloud is too sparse for it)',
      unknown:
        'at the octree depth for leaves of about {leaf, number} point spacings and at most {max} triangles, picked from the cloud when it runs',
      triangles: 'at octree depth {depth, number} ({what}): the most detail within {max} triangles',
      leaves: 'at octree depth {depth, number} ({what}): the depth for leaves of about {leaf, number} point spacings',
    },
    solve: {
      none: 'No dense cloud with normals yet: run Densify first.',
      on:
        'Screened Poisson over the {n, plural, one {# point} other {# points}} of "{name}", {depth}, fitting the ' +
        'points with screening weight {w, number}{smoothest, select, yes {, the smoothest} other {}}.{tiles}{heavy}',
      onePiece: ' Always in one piece: a scene too large for one solve stops with a message.',
      tiles: ' In tiles, welded at their seams, if one solve would not fit in memory.',
      heavy: ' A mesh this size may need more memory than a browser tab has.',
    },
    dist: 'triangles farther than {n, number} sample spacings from any point',
    trim: {
      off: 'Off: the whole closed surface is kept, the hull past the data included.',
      offExcept: 'Off: the whole closed surface is kept, the hull past the data included, except {dist}.',
      gentle:
        'Surface no points support is removed: the hull the solve extrapolates and the shells around stray specks.',
      gentleDist:
        'Surface no points support is removed: the hull the solve extrapolates and the shells around stray specks, as are {dist}.',
      strong:
        'Surface no points support is removed, and thinly observed surface too; this can open holes where coverage is sparse.',
      strongDist:
        'Surface no points support is removed, and thinly observed surface too; this can open holes where coverage is sparse, as are {dist}.',
    },
    holes: {
      notUsed: 'Not used: nothing is trimmed, so there are no holes to close.',
      on: 'Small holes the trimming opened are closed where the surrounding surface is solid.',
      off: 'Off: holes the trimming opened stay open.',
    },
    floaters: {
      on: "Disconnected pieces supported by less than {pct, number} % of the main surface's points are removed.",
      off: 'Off: every disconnected piece is kept.',
    },
    colour: {
      on: 'Each vertex takes the colour of the nearest dense point{texture, select, yes {: what viewers without the texture show, and faces no photo sees.} other {.}}',
      off: 'Off: the vertices have no colour{texture, select, yes {; faces no photo sees are gray.} other {.}}',
    },
    texture: {
      off: 'Off: the mesh keeps its vertex colours. Tools ▸ Mesh ▸ Texture can add a photo texture later.',
      notUsed: 'Not used: no photo is registered (no sparse model), so the mesh keeps its vertex colours.',
      on:
        'The {n, plural, one {# registered photo is} other {# registered photos are}} projected onto the mesh, each face taking the best view, ' +
        'at up to {scale} on at most {pages, plural, one {# atlas page} other {# atlas pages}}. Takes longer than the mesh ' +
        'itself; Tools ▸ Mesh ▸ Texture has the finer settings.',
      scale: {
        native: 'native photo pixels',
        half: 'half the photo pixels',
        quarter: 'a quarter of the photo pixels',
      },
    },
  },
  short: {
    noSource: 'no dense cloud',
    autoDepth: 'auto depth · ≤ {max} triangles',
    depth: 'depth {depth, number}{auto, select, yes { (auto)} other {}} · ≈ {tri} triangles',
    depthScreening: 'depth {depth, number}{auto, select, yes { (auto)} other {}} · screening {w, number}',
    trim: { gentle: 'gentle', strong: 'strong' },
    nothingTrimmed: 'nothing trimmed',
    holesClosed: 'small holes closed',
    floaters: '< {pct, number} % pieces out',
    colour: 'from the cloud',
    noPhotos: 'no photos',
    texture: '{card} · {n, plural, one {# photo} other {# photos}}',
  },
}
