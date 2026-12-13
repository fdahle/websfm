// Mesh rechnen (components/modals/mesh/MeshModal.vue) und die Wirkung seiner Schritte
// (core/stepEffects/mesh.js).
export default {
  title: 'Mesh rechnen',
  run: 'Mesh rechnen',
  preset: {
    low: { label: 'Grob', blurb: 'Bis 250 Tsd. Dreiecke · schnelle Vorschau' },
    medium: { label: 'Ausgewogen', blurb: 'Bis 1 Mio. Dreiecke · Standard' },
    high: { label: 'Fein', blurb: 'Bis 4 Mio. Dreiecke · langsam, braucht viel Speicher' },
  },
  noDense:
    'Noch keine dichte Punktwolke. Rechnen Sie zuerst eine (<strong>Rekonstruktion ▸ Dense-Modell</strong>): Das Mesh rekonstruiert eine Oberfläche über der dichten Punktwolke.',
  noNormals:
    'Keine dichte Punktwolke hat Normalen je Punkt, die Screened Poisson braucht. Rechnen Sie die dichte Punktwolke neu (<strong>Rekonstruktion ▸ Dense-Modell</strong>), um sie zu berechnen, oder schätzen Sie sie (<strong>Werkzeuge ▸ Punktwolke ▾ ▸ Normalen schätzen…</strong>), und rechnen Sie dann das Mesh.',
  noSource:
    'Noch keine dichte Punktwolke: Rechnen Sie eine mit Rekonstruktion ▸ Dense-Modell, oder importieren Sie eine',
  noCameras: 'Braucht ein Sparse-Modell mit orientierten Fotos',
  step: {
    solve: 'Oberfläche lösen',
    trim: 'Beschneiden',
    holes: 'Kleine Löcher füllen',
    floaters: 'Schwebende Teile entfernen',
    colour: 'Farbe',
    texture: 'Textur',
  },
  field: {
    depth: {
      label: 'Octree-Tiefe',
      unit: 'Ebenen',
      hint: '0 = Auto: aus der Punktwolke gewählt, nach Blattgröße und Dreieckslimit unten.',
    },
    leafSpacings: {
      label: 'Blattgröße',
      unit: '× Punktabstand',
      hint: 'Wie fein Auto geht: das Octree-Blatt, das es anstrebt, in Punktabständen der Wolke.',
    },
    maxTriangles: {
      label: 'Dreieckslimit',
      unit: 'Dreiecke',
      hint: 'Auto senkt die Tiefe, bis das Mesh innerhalb dieser Größe bleibt.',
    },
    screening: {
      label: 'Screening-Gewicht',
      hint: 'Wie eng die Oberfläche den Punkten folgt. 0 = am glattesten/schnellsten; höher schmiegt sich an die Daten.',
    },
    tiles: {
      label: 'Kacheln',
      hint: 'Auto: nur in Kacheln, wenn ein Lösen nicht in den Speicher passt.',
      auto: 'Auto',
      off: 'Aus',
    },
    trim: {
      label: 'Oberfläche beschneiden',
      hint: 'Wie weit die geschlossene Poisson-Oberfläche auf die Punkte zurückgeschnitten wird.',
      off: 'Aus',
      gentle: 'Sanft',
      strong: 'Stark',
    },
    distanceTrim: {
      label: 'Abstandsbeschnitt',
      unit: '× Abstand',
      hint: 'Zusätzlich Dreiecke abschneiden, die weiter als so viele Abtastabstände von jedem Punkt liegen. 0 = aus.',
    },
    fillHoles: {
      label: 'Kleine Löcher füllen',
      hint: 'Kleine Löcher schließen, die das Beschneiden geöffnet hat, wo die Oberfläche ringsum geschlossen ist.',
    },
    removeFloaters: {
      label: 'Schwebende Teile entfernen',
      hint: 'Abgetrennte Teile verwerfen, die nur wenige Punkte der Wolke erklären – einzelne Sprenkel und übrige Störungen.',
    },
    minPiecePct: {
      label: 'Größe schwebender Teile',
      hint: 'Teile, die von weniger als diesem Anteil der Punkte der Hauptoberfläche getragen werden, werden entfernt.',
    },
    colorize: {
      label: 'Farbe aus der dichten Punktwolke übernehmen',
      hint: 'Jeden Mesh-Vertex nach dem nächsten dichten Punkt einfärben.',
    },
    texture: {
      label: 'Textur aus den Fotos',
      hint: 'Eine Fototextur aus den orientierten Fotos auf das neue Mesh backen.',
    },
    textureQuality: {
      label: 'Texturauflösung',
      hint: 'Wie fein die Textur ist: volle Fotopixel, die Hälfte oder ein Viertel.',
    },
  },
  tri: { n: '{n, number}', k: '{n, number} Tsd.', m: '{n, number} Mio.' },
  effect: {
    leaves: 'Blätter von {n, number} Punktabständen',
    about: 'etwa {tri} Dreiecke',
    what: '{leaves}, {about}',
    depth: {
      fixed: 'mit Octree-Tiefe {depth, number} ({what}, gesenkt, wenn die Punktwolke dafür zu dünn ist)',
      fixedBare: 'mit Octree-Tiefe {depth, number} (gesenkt, wenn die Punktwolke dafür zu dünn ist)',
      unknown:
        'mit der Octree-Tiefe für Blätter von etwa {leaf, number} Punktabständen und höchstens {max} Dreiecken, beim Lauf aus der Punktwolke gewählt',
      triangles: 'mit Octree-Tiefe {depth, number} ({what}): das meiste Detail innerhalb von {max} Dreiecken',
      leaves: 'mit Octree-Tiefe {depth, number} ({what}): die Tiefe für Blätter von etwa {leaf, number} Punktabständen',
    },
    solve: {
      none: 'Noch keine dichte Punktwolke mit Normalen: Zuerst verdichten.',
      on:
        'Screened Poisson über die {n, plural, one {# Punkt} other {# Punkte}} von „{name}“, {depth}, angepasst an die ' +
        'Punkte mit Screening-Gewicht {w, number}{smoothest, select, yes {, am glattesten} other {}}.{tiles}{heavy}',
      onePiece: ' Immer in einem Stück: Eine Szene, die für ein Lösen zu groß ist, bricht mit einer Meldung ab.',
      tiles: ' In Kacheln, an ihren Nähten verschweißt, wenn ein Lösen nicht in den Speicher passt.',
      heavy: ' Ein Mesh dieser Größe braucht womöglich mehr Speicher, als ein Browser-Tab hat.',
    },
    dist: 'Dreiecke, die weiter als {n, number} Abtastabstände von jedem Punkt liegen',
    trim: {
      off: 'Aus: Die ganze geschlossene Oberfläche bleibt, die Hülle jenseits der Daten eingeschlossen.',
      offExcept:
        'Aus: Die ganze geschlossene Oberfläche bleibt, die Hülle jenseits der Daten eingeschlossen, außer {dist}.',
      gentle:
        'Oberfläche, die keine Punkte stützen, wird entfernt: die Hülle, die das Lösen extrapoliert, und die Schalen um einzelne Sprenkel.',
      gentleDist:
        'Oberfläche, die keine Punkte stützen, wird entfernt: die Hülle, die das Lösen extrapoliert, und die Schalen um einzelne Sprenkel, ebenso {dist}.',
      strong:
        'Oberfläche, die keine Punkte stützen, wird entfernt, auch dünn beobachtete; das kann Löcher öffnen, wo die Abdeckung gering ist.',
      strongDist:
        'Oberfläche, die keine Punkte stützen, wird entfernt, auch dünn beobachtete; das kann Löcher öffnen, wo die Abdeckung gering ist, ebenso {dist}.',
    },
    holes: {
      notUsed: 'Nicht genutzt: Nichts wird beschnitten, also gibt es keine Löcher zu schließen.',
      on: 'Kleine Löcher, die das Beschneiden geöffnet hat, werden geschlossen, wo die Oberfläche ringsum geschlossen ist.',
      off: 'Aus: Löcher, die das Beschneiden geöffnet hat, bleiben offen.',
    },
    floaters: {
      on: 'Abgetrennte Teile, die von weniger als {pct, number} % der Punkte der Hauptoberfläche getragen werden, werden entfernt.',
      off: 'Aus: Jedes abgetrennte Teil bleibt.',
    },
    colour: {
      on: 'Jeder Vertex nimmt die Farbe des nächsten dichten Punkts an{texture, select, yes {: Das zeigen Viewer ohne die Textur, und Flächen, die kein Foto sieht.} other {.}}',
      off: 'Aus: Die Vertices haben keine Farbe{texture, select, yes {; Flächen, die kein Foto sieht, sind grau.} other {.}}',
    },
    texture: {
      off: 'Aus: Das Mesh behält seine Vertexfarben. Mit Werkzeuge ▸ Mesh ▸ Texturieren lässt sich später eine Fototextur hinzufügen.',
      notUsed: 'Nicht genutzt: Kein Foto ist orientiert (kein Sparse-Modell), also behält das Mesh seine Vertexfarben.',
      on:
        '{n, plural, one {Das # orientierte Foto wird} other {Die # orientierten Fotos werden}} auf das Mesh projiziert, jede Fläche nimmt die beste Ansicht, ' +
        'mit bis zu {scale} auf höchstens {pages, plural, one {# Atlasseite} other {# Atlasseiten}}. Dauert länger als das Mesh ' +
        'selbst; Werkzeuge ▸ Mesh ▸ Texturieren hat die feineren Einstellungen.',
      scale: {
        native: 'vollen Fotopixeln',
        half: 'der Hälfte der Fotopixel',
        quarter: 'einem Viertel der Fotopixel',
      },
    },
  },
  short: {
    noSource: 'keine dichte Punktwolke',
    autoDepth: 'Tiefe auto · ≤ {max} Dreiecke',
    depth: 'Tiefe {depth, number}{auto, select, yes { (auto)} other {}} · ≈ {tri} Dreiecke',
    depthScreening: 'Tiefe {depth, number}{auto, select, yes { (auto)} other {}} · Screening {w, number}',
    trim: { gentle: 'sanft', strong: 'stark' },
    nothingTrimmed: 'nichts beschnitten',
    holesClosed: 'kleine Löcher zu',
    floaters: '< {pct, number} % Teile raus',
    colour: 'aus der Punktwolke',
    noPhotos: 'keine Fotos',
    texture: '{card} · {n, plural, one {# Foto} other {# Fotos}}',
  },
}
