// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Build Dense Cloud (components/modals/pipeline/DenseModal.vue) and its step effects
// (core/stepEffects/dense.js).
export default {
  title: 'Build Dense Cloud',
  run: 'Build Dense Cloud',
  preset: {
    low: { label: 'Light', blurb: 'Every 4th pixel · ~1/16 of the points, quick' },
    medium: { label: 'Medium', blurb: 'Every 2nd pixel · ~¼ of the points' },
    high: { label: 'Full', blurb: 'Every pixel · densest · default' },
  },
  step: {
    sample: 'Sample the depth maps',
    agree: 'Agree across depth maps',
    gates: 'Geometric gates',
    isolated: 'Remove isolated points',
  },
  field: {
    step: {
      label: 'Point density (sample step)',
      short: 'Point density',
      hint: 'Emit one point every N pixels. 1 = densest (largest cloud); higher = decimated.',
    },
    auto: {
      label: 'Auto thresholds',
      recommended: '(recommended)',
      hint: 'Min-views from the image count, the default cost gate. Turn off to set them by hand.',
    },
    minViews: {
      label: 'Min consistent views',
      hint: 'A point is kept only if this many other depth maps agree on it. Higher = cleaner, sparser.',
    },
    depthTolPct: {
      label: 'Depth agreement tolerance',
      hint: 'How closely a reprojected depth must match to count as agreement.',
    },
    maxCost: {
      label: 'Max matching cost',
      hint: 'Discard pixels whose PatchMatch cost exceeds this (0 = perfect … 2 = none). Lower = stricter.',
    },
    position: {
      label: 'Point position',
      hint: 'Where a kept point sits along its ray.',
      auto: 'Auto (by scene type)',
      mean: 'Mean of the agreeing views',
      own: 'Own depth map',
    },
    minTriAngleDeg: {
      label: 'Min triangulation angle',
      hint: 'Drop points whose agreeing views are near-parallel (sky, distant haze). 0 disables.',
    },
    maxIncidenceDeg: {
      label: 'Max surface incidence angle',
      hint: 'Drop points seen edge-on (thin vegetation, silhouettes). 0 or 90 disables.',
    },
    removeIsolated: {
      label: 'Remove isolated points',
      hint: 'Drop lone low-support cells with too few neighbours (fusion flyers).',
    },
  },
  effect: {
    sample: {
      noMaps: 'Compute depth maps first: the dense cloud is fused from them.',
      every:
        'Every pixel of the {maps, plural, one {# depth map} other {# depth maps}} is a candidate point: the densest cloud.',
      step:
        'Every {step, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} pixel of the ' +
        '{maps, plural, one {# depth map} other {# depth maps}}, across and down, is a candidate point ' +
        '(about 1 in {area, number}).',
    },
    views: '{n, plural, one {# other depth map} other {# other depth maps}}',
    viewsAutoNoMaps: '2 other depth maps (1 when there are only two)',
    agree:
      'A point is kept where at least {views} put the same surface within {tol, number} % of its depth, ' +
      'from pixels matched at a cost of {cost, number} or less{auto, select, yes { (Auto)} other {}}. {position}',
    position: {
      mean: 'Each point sits at the mean depth of its own map and the agreeing ones, which evens out their noise{why}.',
      own: "Each point keeps its own depth map's depth{why}.",
      why: ' (Auto, {scene, select, object {an object capture} other {an aerial / mapping}} project)',
    },
    tri: 'Points whose agreeing views are less than {deg, number}° apart are dropped',
    inc: "points seen more than {deg, number}° off their surface's normal",
    gates: {
      both: '{tri}, and so are {inc}.',
      tri: '{tri}; no incidence gate.',
      inc: 'No triangulation-angle gate; {inc} are dropped.',
      off: 'Off: neither the triangulation angle nor the incidence angle drops a point.',
    },
    isolated: {
      on: 'Lone points with too few neighbours, left over from fusion, are removed.',
      off: 'Off: lone points stay in the cloud.',
    },
  },
  short: {
    noMaps: 'no depth maps',
    every: 'every pixel',
    step: 'every {step, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} pixel',
    agree:
      '≥ {n, plural, one {# view} other {# views}} · {tol, number} % · {mean, select, yes {mean} other {own depth}}',
    tri: '≥ {deg, number}° apart',
    inc: '≤ {deg, number}° incidence',
    isolated: 'lone points out',
  },
}
