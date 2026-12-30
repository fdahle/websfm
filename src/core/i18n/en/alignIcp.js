// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Point Cloud ▾ ▸ Align to Reference (components/modals/cloud/AlignIcpModal.vue) and
// its step effects (core/stepEffects/alignIcp.js).
export default {
  title: 'Align to Reference (ICP)',
  noInputs: 'ICP needs a dense cloud to move and another cloud or a mesh to align it to.',
  unit: { file: 'file units', model: 'model units' },
  source: {
    move: 'Move',
    moveHint: 'This cloud is aligned; a new aligned copy is added.',
    onto: 'Onto',
    ontoHint: 'The reference stays where it is.',
  },
  resultName: '{name} (aligned)',
  step: { pair: 'Pair up points', solve: 'Solve the motion' },
  field: {
    radius: 'Search radius',
    // {r}: the auto radius, a number.
    radiusHint: '0 = auto ({r, number, ::@##}, ten point spacings). Must exceed the current misalignment.',
    sample: 'Sample points',
    sampleHint: 'Points of the moving cloud used per iteration.',
    scale: 'Also fit scale',
    scaleHint:
      'For clouds from different sensors or reconstructions with a scale mismatch. Point-to-point constrains scale better on flat scenes.',
    iterations: 'Iterations',
    pointToPlane: 'Point-to-plane (when the reference has normals)',
  },
  run: 'Align',
  disabled: {
    noCloud: 'No dense cloud to move: build one with Reconstruct ▸ Dense Model, or import one',
    noReference: 'Pick a cloud or a mesh to align it to',
  },
  effect: {
    // {r}: a length, or tenSpacings; {auto}: 'true' when the radius is automatic; {streamed}: '' or the streamed line.
    pair: '{n, number} points of “{name}” are paired with the nearest reference point within {r}{auto, select, true { (auto)} other {}}; farther pairs are ignored.{streamed}',
    tenSpacings: 'ten point spacings',
    streamed:
      ' The cloud is streamed: they come from a sample of up to {sample, number} of its points, and all {n, number} move into a new streamed cloud.',
    // {how}: point (point-to-point), plane (point-to-plane on the reference's normals), estimated (normals estimated).
    solve:
      '{scale, select, true {Rotation, translation and scale} other {Rotation and translation}} are solved {how, select, point {point-to-point} plane {point-to-plane} other {point-to-plane (the reference’s normals estimated where it is matched)}}, up to {it, number} iterations; a converged run stops early.',
  },
  short: {
    pair: '{n, number} pts',
    pairWithin: '{n, number} pts · ≤ {r}',
    solve:
      '{plane, select, true {point-to-plane} other {point-to-point}}{scale, select, true { + scale} other {}} · ≤ {it, number} it',
  },
}
