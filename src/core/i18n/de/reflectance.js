// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Reflexionskarte (en/reflectance.js ist die Referenz).
export default {
  title: 'Reflexionskarte',
  noRig: 'Kein Foto hier ist ein Kanal einer Multispektralkamera (MicaSense RedEdge oder Altum).',
  noDem: 'Erstellen Sie zuerst ein DEM (<strong>Rekonstruktion ▸ DEM</strong>): Die Karte liegt darauf.',
  run: 'Reflexionskarte erstellen',
  disabled: {
    noRig: 'Kein Foto hier ist ein Kanal einer Multispektralkamera',
  },
  step: { calibrate: 'Kalibrieren', grid: 'Kanäle kartieren' },
  field: {
    calibration: {
      label: 'Kalibrierung',
      option: {
        auto: 'Auto',
        panelDls: 'Panel und Sonnensensor',
        panel: 'Panel',
        dls: 'Sonnensensor',
        radiance: 'Keine (Strahldichte)',
      },
    },
    gsd: { label: 'Zellgröße', hint: '0 = das eigene Bodenpixel des Referenzkanals.' },
  },
  unit: { model: 'Modelleinheiten' },
  effect: {
    noRig: 'Keine Multispektralfotos in diesem Projekt.',
    mode: {
      panelDls:
        'Reflexion aus der bekannten Albedo des Panels, über den Flug fortgeführt mit der Messung des Sonnensensors bei jedem Foto.',
      panel:
        'Reflexion aus der bekannten Albedo des Panels, unter der Annahme, dass das Licht wie über dem Panel blieb.',
      dls: 'Reflexion aus der Messung des Sonnensensors bei jedem Foto.',
      radiance: 'Strahldichte (W/m²/sr/nm), wie die Kamera sie gemessen hat, keine Reflexion.',
    },
    panels: '{n, plural, one {# Panel-Aufnahme} other {# Panel-Aufnahmen}}: {text}',
    auto: 'Auto: {text}',
    noPanel:
      'Keine Aufnahme zeigt das Kalibrierpanel: Die Kanäle fallen auf den Sonnensensor oder die Strahldichte zurück. {text}',
    noDls: 'Kein Foto hat eine Messung des Sonnensensors. {text}',
    thermal: '{text} Der Thermalkanal ist in °C.',
    noDem: 'Zuerst ein DEM erstellen: Die Karte liegt darauf.',
    autoGrid:
      'Auto: das eigene Bodenpixel des Referenzkanals, beim Start über dem DEM gemessen; ' +
      '{bands, plural, one {# Kanal} other {# Kanäle}}, NaN, wo kein Foto den Boden sieht.',
    grid:
      '{w, number} × {h, number} Zellen zu {cell}, {bands, plural, one {# Kanal} other {# Kanäle}}: ' +
      'etwa {mb, number} MB vor der Kompression.',
  },
}
