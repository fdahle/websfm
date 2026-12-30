// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Images ▾ ▸ Reduce Overlap (components/modals/images/ReduceOverlapModal.vue) and its
// step effects (core/stepEffects/reduceOverlap.js).
export default {
  title: 'Reduce Overlap',
  intro:
    'Disables the photos of the main model that the depth maps do not need, keeping enough to see every part of the surface. Their features, matches and poses stay; <strong>Enable</strong> in the image list brings any back.',
  step: { visibility: 'Which photos see each point', coverage: 'Photos kept per point' },
  field: { maxAngle: { label: 'Viewing angle' }, coverage: { label: 'Photos per point' } },
  run: '{n, plural, =0 {Disable photos} one {Disable # photo} other {Disable # photos}}',
  disabled: { none: 'No photos to disable at this overlap' },
  effect: {
    noModel: 'Build the sparse model first: the photos it places are the ones reduced.',
    visibility:
      "{points, plural, one {# tie point stands} other {# tie points stand}} in for the surface; a photo sees one that is in its frame and within {angle, number}° of the direction the point's own photos see it from.",
    counting: 'Counting…',
    // {already}: already (below) or nothing.
    allNeeded:
      'Every one of the {enabled, plural, one {# enabled photo} other {# enabled photos}} is needed for {coverage, plural, one {# photo} other {# photos}} per point: none is disabled.{already}',
    keeps:
      'Keeps {kept, number} of the {enabled, plural, one {# enabled photo} other {# enabled photos}}, so every point stays in at least {coverage, plural, one {# photo} other {# photos}} (or all that see it); {off, plural, one {# photo is} other {# photos are}} disabled.{already}',
    already: ' The {n, plural, one {# photo} other {# photos}} already disabled stay so.',
  },
}
