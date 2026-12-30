// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Produkte ▸ Rechtsklick ▸ Symbolik… für ein DEM oder ein Orthofoto.
export default {
  title: { dem: 'DEM-Symbolik', ortho: 'Orthofoto-Symbolik' },
  name: { dem: 'DEM', ortho: 'Orthofoto' },
  size: '{w, number} × {h, number} px',
  heightRange: 'Höhenbereich',
  auto: 'Automatisch (DEM Min.–Max.)',
  manual: 'Manuell',
  min: 'Minimum',
  max: 'Maximum',
  badRange: 'Das Maximum muss größer als das Minimum sein.',
  badRangeTip: 'Einen gültigen Bereich setzen: das Maximum muss über dem Minimum liegen',
  outside: 'Höhen außerhalb des Bereichs nehmen die Endfarben der Farbskala an.',
  hillshade: 'Schummerung',
  brightness: 'Helligkeit',
  contrast: 'Kontrast',
  gamma: 'Gamma',
  gammaHint: 'Über 1 hellt die Mitteltöne auf; 1 lässt sie unverändert.',
  displayOnly: {
    dem: 'Ändert nur die Anzeige. Exporte und Wertanzeigen nutzen die ursprünglichen Höhen; der Schummerungs-PNG-Export nutzt diese Darstellung.',
    ortho: 'Ändert nur die Anzeige. Exporte und Wertanzeigen nutzen die ursprünglichen Pixel.',
  },
  reset: 'Zurücksetzen',
  apply: 'Anwenden',
  ok: 'OK',
}
