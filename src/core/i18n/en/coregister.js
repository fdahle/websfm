// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Products ▾ ▸ Co-register DEM (components/modals/products/CoregisterDemModal.vue)
// and its step effects (core/stepEffects/coregister.js).
export default {
  title: 'Co-register DEM',
  noDem: 'Build a DEM first (<strong>Reconstruct ▸ DEM</strong>).',
  remove: 'Remove',
  field: {
    dem: 'DEM',
    reference: 'Reference DEM',
    noneImported: 'None imported',
    noReference: 'No reference DEM imported: import one, or fetch the Copernicus DEM below',
    fetchHint: 'Or fetch the free global Copernicus DEM (from TanDEM-X) over this DEM and use it as the reference.',
    noCrs: 'The DEM has no coordinate system, so no global DEM can be fetched for it.',
    noCrsTitle: 'The DEM has no coordinate system, so no global DEM can be fetched for it',
    fetching: 'Fetching…',
    fetchingCop: 'Fetching the Copernicus DEM…',
    copernicus: 'Copernicus DEM (30 m)',
    stable: 'Stable ground',
    allCells: 'All cells',
    horizontal: 'Shift east and north',
    scale: 'Fit the scale',
    vertical: 'Remove the height offset',
    tilt: 'Tilt',
    tiltOff: 'Off',
    tiltPlane: 'Plane',
    tiltQuadratic: 'Quadratic surface',
    quadraticGeoref: 'A georeference can only shift and tilt: apply to a copy of the DEM for a curved correction',
    applyTo: 'Apply to',
    applyDem: 'The DEM',
    applyGeoref: 'The georeference',
  },
  step: {
    stable: 'Stable ground',
    horizontal: 'Horizontal shift',
    scale: 'Scale',
    vertical: 'Vertical shift',
    tilt: 'Tilt',
    apply: 'Apply',
  },
  run: 'Co-register',
  disabled: {
    fetching: 'Wait for the Copernicus DEM to arrive',
  },
  // {name}: a DEM's name, used in quotes.
  theReference: 'the reference DEM',
  quoted: '"{name}"',
  effect: {
    // {ref}: the reference, quoted, or theReference.
    stableLayer:
      'Only the cells of "{dem}" inside "{stable}" are compared with {ref}: ground that changed stays out of the fit.',
    stableAll:
      'Every cell of "{dem}" is compared with {ref}. Ground that changed since (ice, a river, new buildings) pulls the fit: choose a layer of stable ground.',
    horizontal:
      'Shifts the DEM east and north until its slopes line up with the reference’s (Nuth & Kääb), on cells sloping {min, number}–{max, number}°.',
    horizontalOff: 'Off: the DEM keeps its horizontal position.',
    scale:
      'Fits the DEM’s size against the reference’s, about the middle of the compared cells: for a block whose scale is weakly held, such as a few film frames over flat ground.',
    scaleOff: 'Off: the DEM keeps its size.',
    // {after}: 'true' when the horizontal shift runs first.
    vertical: 'Removes the median height difference{after, select, true { left after the shift} other {}}.',
    verticalOff: 'Off: the heights keep their offset.',
    verticalTilt: 'Off, but the tilt fit has a constant term, so it takes up the mean offset.',
    tiltOff: 'Off: no tilt is removed.',
    tiltPlane:
      'Fits a plane to the height differences left and removes it: the tilt of a block held by control on one side.',
    tiltQuadraticGeoref:
      'A quadratic surface cannot move the georeference, which is shifted and turned but not bent: choose a plane, or apply it to the DEM.',
    tiltQuadratic:
      'Fits a second-order surface to the height differences left and removes it: a tilt and a bend. Outside the stable ground it extrapolates.',
    // {current}: none, moved (on top of it) or fit (in place of it).
    applyGeoref:
      'The georeference moves onto {ref}{current, select, moved {, on top of the current move} fit {, in place of the current move} other {}}: the DEMs and orthophotos built before are outdated, rebuild them. Every refit keeps the move until you remove it here.',
    applyDem:
      'A new DEM "{dem} (co-registered)" is added beside "{dem}"; the orthophoto and the model stay where they are.',
    // {es}/{ns}/{us}: neg or pos, the sign of each move; {tilt}/{scaled}: 'true' when tilted or scaled.
    current:
      'The georeference is co-registered to "{ref}" (moved E {es, select, neg {−} other {+}}{e, number, ::.0}, N {ns, select, neg {−} other {+}}{n, number, ::.0}, Z {us, select, neg {−} other {+}}{u, number, ::.0} m{scaled, select, true {, scaled} other {}}{tilt, select, true {, and tilted} other {}}).',
  },
  blocked: {
    local: '"{dem}" is in the local frame: build the DEM in the project CRS to compare it with a reference.',
    noReference: 'Import a reference DEM first (Import ▸ Reference DEM / Ortho).',
    quadratic: 'A quadratic tilt applies to the DEM only.',
    noGeoref: 'The project has no georeference to move.',
    outdated: '"{dem}" was built before the georeference last changed: rebuild it to move the georeference by it.',
    otherCrs: '"{dem}" is in {demCrs}, the georeference in {georefCrs}: build the DEM in the project CRS.',
    tiled:
      '"{dem}" is kept as tiles (over {cells, number} cells a side): co-register it through the georeference, or build it at a coarser cell size.',
    none: 'Turn on at least one step.',
  },
  short: {
    stableLayer: 'in "{stable}"',
    stableAll: 'all cells',
    on: 'on',
    off: 'off',
    tiltPlane: 'plane',
    tiltQuadratic: 'quadratic surface',
    applyDem: 'new DEM',
    applyGeoref: 'the georeference',
  },
}
