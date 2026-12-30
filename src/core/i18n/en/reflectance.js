// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Products ▸ Reflectance map (components/modals/products/ReflectanceMapModal.vue) and its
// step effects (core/stepEffects/reflectance.js).
export default {
  title: 'Reflectance Map',
  noRig: 'No photo here is a band of a multispectral camera (MicaSense RedEdge or Altum).',
  noDem: 'Build a DEM first (<strong>Reconstruct ▸ DEM</strong>): the map lies on it.',
  run: 'Build reflectance map',
  disabled: {
    noRig: 'No photo here is a band of a multispectral camera',
  },
  step: { calibrate: 'Calibrate', grid: 'Map the bands' },
  field: {
    calibration: {
      label: 'Calibration',
      option: {
        auto: 'Auto',
        panelDls: 'Panel and sun sensor',
        panel: 'Panel',
        dls: 'Sun sensor',
        radiance: 'None (radiance)',
      },
    },
    gsd: { label: 'Cell size', hint: "0 = the reference band's own ground pixel." },
  },
  unit: { model: 'model units' },
  effect: {
    noRig: 'No multispectral photos in this project.',
    // How radiance becomes reflectance, by the calibration the run will use.
    mode: {
      panelDls:
        "reflectance from the panel's known albedo, carried through the flight by the sun sensor's reading at each photo.",
      panel: "reflectance from the panel's known albedo, assuming the light stayed as it was over the panel.",
      dls: "reflectance from the sun sensor's reading at each photo.",
      radiance: 'radiance (W/m²/sr/nm) as the camera measured it, not reflectance.',
    },
    // {text}: one of mode.*
    panels: '{n, plural, one {# panel capture} other {# panel captures}}: {text}',
    auto: 'Auto: {text}',
    // {text}: the line above, after what the chosen calibration lacks.
    noPanel: 'No capture shows the calibration panel: the bands fall back to the sun sensor, or to radiance. {text}',
    noDls: 'No photo has a sun-sensor reading. {text}',
    thermal: '{text} The thermal band is in °C.',
    noDem: 'Build a DEM first: the map lies on it.',
    autoGrid:
      "Auto: the reference band's own ground pixel, measured over the DEM when the run starts; " +
      '{bands, plural, one {# band} other {# bands}}, NaN where no photo sees the ground.',
    // {cell}: a length with its unit.
    grid:
      '{w, number} × {h, number} cells at {cell}, {bands, plural, one {# band} other {# bands}}: ' +
      'about {mb, number} MB before compression.',
  },
}
