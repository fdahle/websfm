// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Build DEM (components/modals/products/DemModal.vue) and Build Orthophoto
// (OrthoModal.vue), their step effects (core/stepEffects/raster.js) and the surfaces an
// orthophoto can be built on (stores/reconstruction/cloudList.js).
export default {
  frame: { local: 'the local frame', localMetres: 'the local frame (metres)', project: 'the project CRS' },
  modelUnits: 'model units/px',
  gsd: 'Ground sample distance',
  longSide: 'Long side',
  // The size a run would build, while it cannot be worked out yet.
  sizeLater: {
    georef: 'shown once the georeference is fitted',
    sample: 'shown after the run (the cloud cannot be sampled here)',
  },
  grid: {
    where: ' in {frame}',
    onDem: ", on the DEM's frame",
    all: ', over every point',
    core: ', over the dense core',
    loading: 'Estimating the size{where}…',
    plain: 'A grid{where}{over}.',
    unavailable: 'A grid{where}{over}; its size is {reason}.',
    size: '{approx, select, yes {≈ } other {}}{w, number} × {h, number} px at {gsd, number, ::.######} {unit}{where}{over}.{note}',
    short: '{approx, select, yes {≈ } other {}}{w, number} × {h, number} px · {gsd, number, ::.######} {unit}',
    sizing: 'sizing…',
    grid: 'grid',
  },
  auto: {
    dem: ' Auto: about one point per cell{held}{blocks}.',
    demHeld: ', held to {px, number} px on the long side (set a cell size for a finer one)',
    demBlocks: '; built in blocks',
    photos: ' Auto: {px, number} photo pixels a cell (the photos see {gsd, number, ::.######} {unit}){held}.',
    photosHeld: ", held to {px, number} px or the surface's cells",
    surface: " Auto: the surface's own cells.",
  },
  dem: {
    title: 'Build DEM',
    run: 'Build DEM',
    runDtm: 'Build DTM',
    step: { points: 'Points', grid: 'Grid', cell: 'Height per cell', fill: 'Fill gaps' },
    field: {
      points: {
        label: 'Points',
        hintGround: 'Ground only rasterises the ground class of a classified cloud: a bare-earth DTM.',
        hintNoGround: 'Ground only needs a classified cloud: Tools ▸ Point Cloud ▸ Classify points.',
        all: 'All points (DSM)',
        ground: 'Ground only (DTM)',
        classes: 'Classes…',
        classifyFirst: 'Classify the cloud first (Tools ▸ Point Cloud ▸ Classify points)',
      },
      classes: { label: 'Classes', hint: 'Only points of these classes go into the grid.' },
      gsdHint: 'Cell size. 0 = auto (≈ one point per cell, up to 8,192 px a side). Smaller = finer & slower.',
      extent: {
        label: 'Extent',
        hint: 'Dense core trims sparse far background (oblique views), and logs what it leaves out. All points uses the raw extent.',
        core: 'Dense core of the cloud',
        all: 'All points',
      },
      aggregate: {
        label: 'Surface aggregation',
        hint: 'How multiple points in one cell collapse to a single height.',
        median: "Median (the cell's surface)",
        max: 'Max (top surface: roofs, canopy)',
        mean: 'Mean',
        min: 'Min (ground-ish)',
      },
      fillHoles: {
        label: 'Fill enclosed gaps',
        hint: 'Interpolate every gap the survey surrounds, such as the ground under a removed building. Gaps at the edge stay empty.',
      },
      fillMethod: {
        label: 'Gap interpolation',
        hint: 'IDW blends nearby heights smoothly; nearest neighbour preserves steps. Disable to keep nodata gaps.',
        idw: 'Inverse distance (smooth)',
        nearest: 'Nearest neighbour',
        none: 'None (keep gaps)',
      },
      fillRadius: {
        label: 'Interpolation radius',
        hint: 'Fill empty cells only when an original measured cell lies within this radius.',
        hintSparse:
          'Fill empty cells with measured neighbours inside this radius. On a sparse source, a large radius invents surface between distant tie points.',
      },
    },
    sparseWarn:
      'Building from the <strong>sparse</strong> cloud — cells are interpolated from tie points, so the surface is approximate. Build depth maps and a dense cloud (<strong>Reconstruct ▸ Depth Maps</strong>, then <strong>Dense Model</strong>) for a true DSM.',
    classifyFirst: 'Classify the points of a dense cloud first',
    chooseClass: 'Choose at least one class',
    effect: {
      noClass: 'Choose at least one class.',
      noClassified: 'No classified cloud yet: Tools ▸ Point Cloud ▸ Classify points makes one.',
      noCloud: 'No point cloud yet: build one first.',
      points:
        '{n, plural, one {# point} other {# points}} of the {kind, select, dense {dense} other {sparse}} cloud{name}' +
        '{streamed, select, yes { (streamed)} other {}}{outdated, select, yes {, which is outdated,} other {}} ' +
        '{n, plural, one {goes} other {go}} into the grid: {what}',
      name: ' "{name}"',
      ground: 'the ground class only, for a bare-earth DTM.',
      classes:
        'only {names}: their top surface (with high vegetation, the canopy; minus the DTM, a canopy height model).',
      all: 'every point, so the top surface (a DSM).',
      agg: {
        max: 'the highest (the top surface)',
        median: 'the median (the surface at the cell, robust to outliers)',
        mean: 'the mean',
        min: 'the lowest (towards the ground)',
      },
      cellMany: 'About {n, plural, one {# point} other {# points}} per cell; each cell takes {agg} of its points.',
      cellFew:
        'About one point per {n, number} cells, so most cells are filled in step 4; each cell takes {agg} of its points.',
      cell: 'Each cell takes {agg} of its points.',
      fillOff:
        'Off: cells no point fell in stay empty (nodata){holes, select, yes {, except the enclosed gaps below} other {}}.',
      fillOn:
        'Empty cells within {r, plural, one {# cell} other {# cells}} of a measured one are filled by ' +
        '{method, select, nearest {the nearest measured cell} other {inverse distance}}' +
        '{holes, select, yes {, and every gap the survey surrounds is filled too} other {}}; gaps at the edge stay empty.',
    },
    short: {
      noCloud: 'no cloud',
      ground: 'ground (DTM)',
      classes: 'chosen classes',
      all: 'all points (DSM)',
      agg: { max: 'highest point', median: 'median height', mean: 'mean height', min: 'lowest point' },
      enclosed: 'enclosed gaps only',
      gapsStay: 'gaps stay',
      fill: '{method, select, nearest {nearest} other {IDW}} ≤ {r, number} cells{holes, select, yes { + holes} other {}}',
    },
  },
  ortho: {
    title: 'Build Orthophoto',
    run: 'Build Orthophoto',
    preset: {
      low: { label: 'Fast', blurb: 'Nadir seams, feathered · ~40 % quicker' },
      medium: { label: 'Balanced', blurb: 'Seams around roofs and trees, multiband · default' },
    },
    step: {
      surface: 'Surface',
      grid: 'Grid',
      visibility: 'Which photos see each cell',
      blend: 'Combine the photos',
      fill: 'Fill gaps',
    },
    surfaces: {
      dem: {
        label: 'DEM',
        detail: '"{name}" · {w, number}×{h, number} · {frame}{outdated, select, yes { · outdated} other {}}',
        localFrame: 'local frame',
        hint: 'Uses the main DEM and its frame. Cells the DEM has no height for stay transparent.',
        hintNone: 'Build a DEM first.',
      },
      mesh: {
        label: 'Mesh',
        detail:
          '"{name}" · {n, plural, one {# triangle} other {# triangles}}{outdated, select, yes { · outdated} other {}}',
        hint: 'Rasterises the mesh from above. Watertight, so there are no surface holes — the fix for a patchy ortho.',
        hintNone: 'Build a mesh first (Reconstruct ▸ Mesh).',
      },
      plane: {
        label: 'Plane',
        detail: 'fitted to the {kind, select, dense {dense} other {sparse}} cloud',
        hint: 'Least-squares plane through the cloud. Fully dense, but only correct where the ground really is flat.',
        hintNone: 'Build a point cloud first.',
      },
      word: { dem: 'DEM', mesh: 'mesh', plane: 'plane' },
    },
    field: {
      surface: {
        label: 'Surface',
        hint: 'The height per ground cell that each pixel is reprojected onto.',
        option: '{label} — {detail}',
        unavailable: '{option} — unavailable',
      },
      gsdHint:
        "Ortho cell size. 0 = auto (two photo pixels a cell, up to 16,384 px a side). Set the photos' own GSD for full detail.",
      extent: {
        label: 'Extent',
        hint: 'Dense core trims sparse far background (oblique views), and logs what it leaves out. All points uses the raw extent.',
        core: 'Dense core of the surface',
        all: 'All points',
      },
      depthTolRel: {
        label: 'Occlusion tolerance',
        hint: "How closely a cell's depth must match a view's depth map to count as visible.",
      },
      maxCost: {
        label: 'Max match cost',
        hint: 'Never take colour where the depth map matched poorly (high cost), in every blending mode. 0 = keep all.',
      },
      blend: {
        label: 'View blending',
        mosaic: 'Mosaic (most nadir view, balanced seams)',
        best: 'Best match (lowest matching cost per pixel)',
        average: 'Average (all visible views)',
        hintMosaic: 'Each area comes from one photo, chosen by viewing angle; seams are placed and then evened out.',
        hintBest: 'Per pixel, the view whose depth matched best. Sources can switch from pixel to pixel.',
        hintAverage: 'Blends every view that sees a pixel. Smooth, but small misalignments ghost.',
      },
      seamline: {
        label: 'Seamlines',
        graphcut: 'Graph cut (avoid buildings and trees)',
        nadir: 'Most nadir photo',
        hintGraphcut:
          'Seams follow where neighbouring photos agree, around buildings and trees, near the most straight-down view.',
        hintNadir:
          'Each area from the photo looking most straight down on it; seams run halfway between photo centres.',
      },
      colourBalance: {
        label: 'Colour balance',
        hint: 'Evens out exposure between photos with one brightness gain per photo and colour, fitted where photos overlap.',
      },
      seamBlend: {
        label: 'Seam blending',
        multiband: 'Multiband (by frequency)',
        feather: 'Feather (cross-fade)',
        hintMultiband:
          'Blends fine detail across a seam within a pixel or two and brightness over a wide band: no steps, no ghosting.',
        hintFeather:
          'Cross-fades the two photos over a band of the chosen width; misalignments show as a soft double image in it.',
      },
      seamWidth: {
        label: 'Seam blending width',
        hint: "Width of the cross-fade at each seam, as a % of the orthophoto's shorter side (at most 128 px). 0 = hard seams.",
      },
      fillMethod: {
        label: 'Colour gap interpolation',
        hint: 'Fills small transparent pixels from nearby successfully projected colours, but never outside the selected surface.',
        idw: 'Inverse distance (smooth)',
        nearest: 'Nearest neighbour',
        none: 'None (keep transparent)',
      },
      fillRadius: {
        label: 'Colour fill radius',
        hint: 'Maximum distance to an originally sampled colour. Small values close speckles without bridging large unseen areas.',
      },
    },
    warn: {
      noSurface:
        'No surface available yet. Build a <strong>DEM</strong> or a <strong>mesh</strong> first — an orthophoto needs a height for every ground cell to reproject the images onto.',
      demHoles:
        "The ortho can only cover cells where the DEM has a height, so DEM holes become transparent pixels. Use the <strong>mesh</strong> surface (watertight) or raise the DEM's hole-fill radius for a fuller image.",
      costMoot:
        'No effect: the depth maps were built with Cross-view consistency at Minimum NCC {ncc, number, ::.###}, which already removed every pixel with a cost above {ceiling, number, ::.###}. Set a value below {ceiling, number, ::.###} to drop more.',
    },
    noSurface: 'Build a DEM or a mesh first',
    effect: {
      noSurface: 'No surface yet: build a DEM or a mesh first.',
      surface:
        'Every orthophoto cell takes its height from the {surface}{detail}, and the photos are projected onto it.{plane, select, yes { Right only where the ground is flat.} other {}}',
      detail: ' ({detail})',
      costAll: 'colour from every matched pixel is used.',
      costMoot:
        'the match-cost limit of {cost, number} changes nothing: the depth maps already dropped every pixel above {ceiling, number, ::.###}.',
      costLimit: "colour is never taken where the depth map's match cost is above {cost, number}.",
      visibility:
        "A photo counts for a cell when its depth map puts the surface within {tol, number} % of the cell's depth; {cost}",
      best: 'Per pixel, the photo whose depth matched best; the source can change from pixel to pixel.',
      average: 'Every photo that sees a pixel is averaged: smooth, but small misalignments ghost.',
      mosaic: 'Each area comes from one photo, {seams}; {balance}; seams {blend}.',
      seamsGraph: 'with seams where neighbouring photos agree, around buildings and trees',
      seamsNadir: 'the one looking most straight down, with seams halfway between photo centres',
      balanceOn: 'exposure evened out with one gain per photo and colour',
      balanceOff: 'no exposure balancing',
      multiband: 'blended by frequency',
      feather: 'cross-faded over {w, number} % of the short side (at most 128 px)',
      hard: 'left hard',
      fillOff: 'Off: cells no photo saw stay transparent.',
      fillOn:
        'Gaps within {r, plural, one {# pixel} other {# pixels}} of a sampled colour are filled by ' +
        '{method, select, nearest {the nearest sampled colour} other {inverse distance}}, never outside the surface; larger unseen areas stay transparent.',
    },
    short: {
      surface: 'on the {surface}',
      none: 'no surface',
      visibility: 'within {tol, number} %{cost}',
      cost: ' · cost ≤ {cost, number}',
      best: 'best match per pixel',
      average: 'average of photos',
      mosaic:
        'mosaic · {seam, select, graphcut {graph cut} other {nadir}} · {blend, select, multiband {multiband} other {feather}}',
      gapsStay: 'gaps stay',
      fill: '{method, select, nearest {nearest} other {IDW}} ≤ {r, number} px',
    },
  },
}
