// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Warum eine Wolke oder ein Produkt veraltet ist, und warum der Bezugsrahmen eines DEM
// oder Orthofotos nicht mehr der des Projekts ist.
export default {
  outdated: {
    sparseRemoved: 'das Sparse-Modell, auf dem es erstellt wurde, wurde entfernt',
    notMainSparse: 'es wurde auf „{name}“ erstellt, nicht auf dem Haupt-Sparse-Modell',
    sparseChanged: 'das Sparse-Modell hat sich geändert, seit es erstellt wurde',
    rebuilt: '„{name}“ wurde seitdem neu erstellt',
    inputOutdated: 'es wurde auf „{name}“ erstellt, das veraltet ist',
  },
  frame: {
    sparse: 'das Sparse-Modell hat sich geändert',
    georefGone: 'die Georeferenz ist nicht mehr verfügbar',
    scaleSource: 'die Quelle des Maßstabs hat sich geändert',
    georefRefit: 'die Georeferenz wurde neu eingepasst',
    scaleRefit: 'der Maßstab wurde neu eingepasst',
    crs: 'das CRS hat sich geändert',
  },
  banner:
    'Veralteter Bezugsrahmen — {reason}, seit {kind, select, ortho {dieses Orthofoto} other {dieses DEM}} erstellt ' +
    'wurde. Es zeigt weiter die Koordinaten, in denen es erstellt wurde; erstellen Sie es neu, um den aktuellen ' +
    'Bezugsrahmen zu nutzen.',
}
