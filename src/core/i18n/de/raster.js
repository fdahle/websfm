// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// DEM erstellen (components/modals/products/DemModal.vue) und Orthofoto erstellen
// (OrthoModal.vue), die Wirkung ihrer Schritte (core/stepEffects/raster.js) und die
// Oberflächen, auf denen ein Orthofoto entstehen kann (stores/reconstruction/cloudList.js).
export default {
  frame: { local: 'dem lokalen Rahmen', localMetres: 'dem lokalen Rahmen (Meter)', project: 'dem Projekt-CRS' },
  modelUnits: 'Modelleinheiten/px',
  gsd: 'Bodenauflösung',
  longSide: 'Lange Seite',
  sizeLater: {
    georef: 'wird angezeigt, sobald die Georeferenz eingepasst ist',
    sample: 'wird nach dem Lauf angezeigt (die Punktwolke lässt sich hier nicht abtasten)',
  },
  grid: {
    where: ' in {frame}',
    onDem: ', im Rahmen des DEM',
    all: ', über alle Punkte',
    core: ', über den dichten Kern',
    loading: 'Größe wird geschätzt{where}…',
    plain: 'Ein Raster{where}{over}.',
    unavailable: 'Ein Raster{where}{over}; seine Größe wird {reason}.',
    size: '{approx, select, yes {≈ } other {}}{w, number} × {h, number} px bei {gsd, number, ::.######} {unit}{where}{over}.{note}',
    short: '{approx, select, yes {≈ } other {}}{w, number} × {h, number} px · {gsd, number, ::.######} {unit}',
    sizing: 'Größe…',
    grid: 'Raster',
  },
  auto: {
    dem: ' Auto: etwa ein Punkt je Zelle{held}{blocks}.',
    demHeld: ', begrenzt auf {px, number} px an der langen Seite (für feinere eine Zellgröße setzen)',
    demBlocks: '; in Blöcken gerechnet',
    photos: ' Auto: {px, number} Fotopixel je Zelle (die Fotos sehen {gsd, number, ::.######} {unit}){held}.',
    photosHeld: ', begrenzt auf {px, number} px oder die Zellen der Oberfläche',
    surface: ' Auto: die eigenen Zellen der Oberfläche.',
  },
  dem: {
    title: 'DEM erstellen',
    run: 'DEM erstellen',
    runDtm: 'DTM erstellen',
    step: { points: 'Punkte', grid: 'Raster', cell: 'Höhe je Zelle', fill: 'Lücken füllen' },
    field: {
      points: {
        label: 'Punkte',
        hintGround: 'Nur Boden rastert die Bodenklasse einer klassifizierten Punktwolke: ein DTM der nackten Erde.',
        hintNoGround:
          'Nur Boden braucht eine klassifizierte Punktwolke: Werkzeuge ▸ Punktwolke ▸ Punkte klassifizieren.',
        all: 'Alle Punkte (DSM)',
        ground: 'Nur Boden (DTM)',
        classes: 'Klassen…',
        classifyFirst: 'Zuerst die Punktwolke klassifizieren (Werkzeuge ▸ Punktwolke ▸ Punkte klassifizieren)',
      },
      classes: { label: 'Klassen', hint: 'Nur Punkte dieser Klassen gehen in das Raster.' },
      gsdHint: 'Zellgröße. 0 = auto (≈ ein Punkt je Zelle, bis 8.192 px je Seite). Kleiner = feiner und langsamer.',
      extent: {
        label: 'Ausdehnung',
        hint: 'Der dichte Kern schneidet dünnen fernen Hintergrund ab (Schrägansichten) und protokolliert, was er weglässt. Alle Punkte nutzt die rohe Ausdehnung.',
        core: 'Dichter Kern der Punktwolke',
        all: 'Alle Punkte',
      },
      aggregate: {
        label: 'Oberflächenaggregation',
        hint: 'Wie mehrere Punkte in einer Zelle zu einer Höhe zusammenfallen.',
        median: 'Median (die Oberfläche der Zelle)',
        max: 'Max (obere Oberfläche: Dächer, Kronen)',
        mean: 'Mittel',
        min: 'Min (eher Boden)',
      },
      fillHoles: {
        label: 'Umschlossene Lücken füllen',
        hint: 'Jede Lücke interpolieren, die die Aufnahme umschließt, etwa den Boden unter einem entfernten Gebäude. Lücken am Rand bleiben leer.',
      },
      fillMethod: {
        label: 'Lückeninterpolation',
        hint: 'IDW mischt nahe Höhen weich; nächster Nachbar erhält Stufen. Ausschalten, um Nodata-Lücken zu behalten.',
        idw: 'Inverse Distanz (weich)',
        nearest: 'Nächster Nachbar',
        none: 'Keine (Lücken behalten)',
      },
      fillRadius: {
        label: 'Interpolationsradius',
        hint: 'Leere Zellen nur füllen, wenn eine ursprünglich gemessene Zelle innerhalb dieses Radius liegt.',
        hintSparse:
          'Leere Zellen mit gemessenen Nachbarn innerhalb dieses Radius füllen. Bei einer Sparse-Quelle erfindet ein großer Radius Oberfläche zwischen weit entfernten Verknüpfungspunkten.',
      },
    },
    sparseWarn:
      'Erstellung aus der <strong>Sparse</strong>-Punktwolke — Zellen werden aus Verknüpfungspunkten interpoliert, die Oberfläche ist also genähert. Rechnen Sie Tiefenkarten und eine dichte Punktwolke (<strong>Rekonstruktion ▸ Tiefenkarten</strong>, dann <strong>Dense-Modell</strong>) für ein echtes DSM.',
    classifyFirst: 'Zuerst die Punkte einer dichten Punktwolke klassifizieren',
    chooseClass: 'Mindestens eine Klasse wählen',
    effect: {
      noClass: 'Wählen Sie mindestens eine Klasse.',
      noClassified:
        'Noch keine klassifizierte Punktwolke: Werkzeuge ▸ Punktwolke ▸ Punkte klassifizieren erstellt eine.',
      noCloud: 'Noch keine Punktwolke: Erstellen Sie zuerst eine.',
      points:
        '{n, plural, one {# Punkt} other {# Punkte}} der {kind, select, dense {dichten } other {Sparse-}}Punktwolke{name}' +
        '{streamed, select, yes { (gestreamt)} other {}}{outdated, select, yes {, die veraltet ist,} other {}} ' +
        '{n, plural, one {geht} other {gehen}} in das Raster: {what}',
      name: ' „{name}“',
      ground: 'nur die Bodenklasse, für ein DTM der nackten Erde.',
      classes:
        'nur {names}: ihre obere Oberfläche (mit hoher Vegetation die Baumkronen; minus DTM ein Kronenhöhenmodell).',
      all: 'jeder Punkt, also die obere Oberfläche (ein DSM).',
      agg: {
        max: 'den höchsten (die obere Oberfläche)',
        median: 'den Median (die Oberfläche an der Zelle, robust gegen Outlier)',
        mean: 'das Mittel',
        min: 'den tiefsten (zum Boden hin)',
      },
      cellMany: 'Etwa {n, plural, one {# Punkt} other {# Punkte}} je Zelle; jede Zelle nimmt {agg} ihrer Punkte.',
      cellFew:
        'Etwa ein Punkt je {n, number} Zellen, daher werden die meisten Zellen in Schritt 4 gefüllt; jede Zelle nimmt {agg} ihrer Punkte.',
      cell: 'Jede Zelle nimmt {agg} ihrer Punkte.',
      fillOff:
        'Aus: Zellen ohne Punkt bleiben leer (Nodata){holes, select, yes {, außer den umschlossenen Lücken unten} other {}}.',
      fillOn:
        'Leere Zellen im Umkreis von {r, plural, one {# Zelle} other {# Zellen}} um eine gemessene werden durch ' +
        '{method, select, nearest {die nächste gemessene Zelle} other {inverse Distanz}} gefüllt' +
        '{holes, select, yes {, und jede Lücke, die die Aufnahme umschließt, ebenso} other {}}; Lücken am Rand bleiben leer.',
    },
    short: {
      noCloud: 'keine Punktwolke',
      ground: 'Boden (DTM)',
      classes: 'gewählte Klassen',
      all: 'alle Punkte (DSM)',
      agg: { max: 'höchster Punkt', median: 'Medianhöhe', mean: 'mittlere Höhe', min: 'tiefster Punkt' },
      enclosed: 'nur umschlossene Lücken',
      gapsStay: 'Lücken bleiben',
      fill: '{method, select, nearest {nächster} other {IDW}} ≤ {r, number} Zellen{holes, select, yes { + Löcher} other {}}',
    },
  },
  ortho: {
    title: 'Orthofoto erstellen',
    run: 'Orthofoto erstellen',
    preset: {
      low: { label: 'Schnell', blurb: 'Nadir-Nähte, weich überblendet · ~40 % schneller' },
      medium: { label: 'Ausgewogen', blurb: 'Nähte um Dächer und Bäume, Multiband · Standard' },
    },
    step: {
      surface: 'Oberfläche',
      grid: 'Raster',
      visibility: 'Welche Fotos jede Zelle sehen',
      blend: 'Die Fotos kombinieren',
      fill: 'Lücken füllen',
    },
    surfaces: {
      dem: {
        label: 'DEM',
        detail: '„{name}“ · {w, number}×{h, number} · {frame}{outdated, select, yes { · veraltet} other {}}',
        localFrame: 'lokaler Rahmen',
        hint: 'Nutzt das Haupt-DEM und seinen Rahmen. Zellen, für die das DEM keine Höhe hat, bleiben transparent.',
        hintNone: 'Zuerst ein DEM erstellen.',
      },
      mesh: {
        label: 'Mesh',
        detail:
          '„{name}“ · {n, plural, one {# Dreieck} other {# Dreiecke}}{outdated, select, yes { · veraltet} other {}}',
        hint: 'Rastert das Mesh von oben. Wasserdicht, also ohne Löcher in der Oberfläche — die Lösung für ein lückenhaftes Orthofoto.',
        hintNone: 'Zuerst ein Mesh erstellen (Rekonstruktion ▸ Mesh).',
      },
      plane: {
        label: 'Ebene',
        detail: 'an die {kind, select, dense {dichte } other {Sparse-}}Punktwolke angepasst',
        hint: 'Ausgleichsebene durch die Punktwolke. Voll dicht, aber nur richtig, wo der Boden wirklich flach ist.',
        hintNone: 'Zuerst eine Punktwolke erstellen.',
      },
      word: { dem: 'dem DEM', mesh: 'dem Mesh', plane: 'der Ebene' },
    },
    field: {
      surface: {
        label: 'Oberfläche',
        hint: 'Die Höhe je Bodenzelle, auf die jedes Pixel umprojiziert wird.',
        option: '{label} — {detail}',
        unavailable: '{option} — nicht verfügbar',
      },
      gsdHint:
        'Zellgröße des Orthofotos. 0 = auto (zwei Fotopixel je Zelle, bis 16.384 px je Seite). Setzen Sie die eigene GSD der Fotos für volles Detail.',
      extent: {
        label: 'Ausdehnung',
        hint: 'Der dichte Kern schneidet dünnen fernen Hintergrund ab (Schrägansichten) und protokolliert, was er weglässt. Alle Punkte nutzt die rohe Ausdehnung.',
        core: 'Dichter Kern der Oberfläche',
        all: 'Alle Punkte',
      },
      depthTolRel: {
        label: 'Verdeckungstoleranz',
        hint: 'Wie genau die Tiefe einer Zelle zur Tiefenkarte einer Ansicht passen muss, damit sie als sichtbar gilt.',
      },
      maxCost: {
        label: 'Max. Matching-Kosten',
        hint: 'Nie Farbe nehmen, wo die Tiefenkarte schlecht gematcht hat (hohe Kosten), in jedem Mischmodus. 0 = alles behalten.',
      },
      blend: {
        label: 'Mischung der Ansichten',
        mosaic: 'Mosaik (die senkrechteste Ansicht, ausgeglichene Nähte)',
        best: 'Bester Match (niedrigste Matching-Kosten je Pixel)',
        average: 'Mittel (alle sichtbaren Ansichten)',
        hintMosaic:
          'Jeder Bereich stammt aus einem Foto, nach Blickwinkel gewählt; Nähte werden gesetzt und dann ausgeglichen.',
        hintBest: 'Je Pixel die Ansicht, deren Tiefe am besten passte. Die Quelle kann von Pixel zu Pixel wechseln.',
        hintAverage: 'Mischt jede Ansicht, die ein Pixel sieht. Weich, aber kleine Versätze erzeugen Geisterbilder.',
      },
      seamline: {
        label: 'Nahtlinien',
        graphcut: 'Graph Cut (Gebäude und Bäume meiden)',
        nadir: 'Senkrechtestes Foto',
        hintGraphcut:
          'Nähte folgen, wo benachbarte Fotos übereinstimmen, um Gebäude und Bäume herum, nahe der senkrechtesten Ansicht.',
        hintNadir:
          'Jeder Bereich aus dem Foto, das am senkrechtesten darauf blickt; Nähte laufen in der Mitte zwischen den Bildmitten.',
      },
      colourBalance: {
        label: 'Farbausgleich',
        hint: 'Gleicht die Belichtung zwischen Fotos mit einem Helligkeitsfaktor je Foto und Farbe aus, eingepasst, wo sich Fotos überlappen.',
      },
      seamBlend: {
        label: 'Nahtüberblendung',
        multiband: 'Multiband (nach Frequenz)',
        feather: 'Weich (Überblendung)',
        hintMultiband:
          'Überblendet feine Details über eine Naht in ein bis zwei Pixeln und die Helligkeit über ein breites Band: keine Stufen, keine Geisterbilder.',
        hintFeather:
          'Blendet die zwei Fotos über ein Band der gewählten Breite über; Versätze zeigen sich darin als weiches Doppelbild.',
      },
      seamWidth: {
        label: 'Breite der Nahtüberblendung',
        hint: 'Breite der Überblendung an jeder Naht, in % der kürzeren Seite des Orthofotos (höchstens 128 px). 0 = harte Nähte.',
      },
      fillMethod: {
        label: 'Farblücken-Interpolation',
        hint: 'Füllt kleine transparente Pixel aus nahen, erfolgreich projizierten Farben, aber nie außerhalb der gewählten Oberfläche.',
        idw: 'Inverse Distanz (weich)',
        nearest: 'Nächster Nachbar',
        none: 'Keine (transparent lassen)',
      },
      fillRadius: {
        label: 'Farbfüllradius',
        hint: 'Größter Abstand zu einer ursprünglich abgetasteten Farbe. Kleine Werte schließen Sprenkel, ohne große ungesehene Bereiche zu überbrücken.',
      },
    },
    warn: {
      noSurface:
        'Noch keine Oberfläche verfügbar. Erstellen Sie zuerst ein <strong>DEM</strong> oder ein <strong>Mesh</strong> — ein Orthofoto braucht für jede Bodenzelle eine Höhe, auf die die Bilder umprojiziert werden.',
      demHoles:
        'Das Orthofoto kann nur Zellen abdecken, für die das DEM eine Höhe hat, daher werden DEM-Löcher zu transparenten Pixeln. Nutzen Sie die Oberfläche <strong>Mesh</strong> (wasserdicht) oder erhöhen Sie den Lückenfüllradius des DEM für ein volleres Bild.',
      costMoot:
        'Keine Wirkung: Die Tiefenkarten wurden mit Konsistenz zwischen Ansichten bei Minimaler NCC {ncc, number, ::.###} gerechnet, was schon jedes Pixel mit Kosten über {ceiling, number, ::.###} entfernt hat. Setzen Sie einen Wert unter {ceiling, number, ::.###}, um mehr zu verwerfen.',
    },
    noSurface: 'Zuerst ein DEM oder ein Mesh erstellen',
    effect: {
      noSurface: 'Noch keine Oberfläche: Erstellen Sie zuerst ein DEM oder ein Mesh.',
      surface:
        'Jede Zelle des Orthofotos nimmt ihre Höhe aus {surface}{detail}, und die Fotos werden darauf projiziert.{plane, select, yes { Nur richtig, wo der Boden flach ist.} other {}}',
      detail: ' ({detail})',
      costAll: 'Farbe aus jedem gematchten Pixel wird genutzt.',
      costMoot:
        'die Kostengrenze von {cost, number} ändert nichts: Die Tiefenkarten haben schon jedes Pixel über {ceiling, number, ::.###} verworfen.',
      costLimit: 'Farbe wird nie genommen, wo die Matching-Kosten der Tiefenkarte über {cost, number} liegen.',
      visibility:
        'Ein Foto zählt für eine Zelle, wenn seine Tiefenkarte die Oberfläche auf {tol, number} % der Tiefe der Zelle trifft; {cost}',
      best: 'Je Pixel das Foto, dessen Tiefe am besten passte; die Quelle kann von Pixel zu Pixel wechseln.',
      average: 'Jedes Foto, das ein Pixel sieht, wird gemittelt: weich, aber kleine Versätze erzeugen Geisterbilder.',
      mosaic: 'Jeder Bereich stammt aus einem Foto, {seams}; {balance}; Nähte {blend}.',
      seamsGraph: 'mit Nähten, wo benachbarte Fotos übereinstimmen, um Gebäude und Bäume herum',
      seamsNadir: 'dem am senkrechtesten blickenden, mit Nähten in der Mitte zwischen den Bildmitten',
      balanceOn: 'Belichtung mit einem Faktor je Foto und Farbe ausgeglichen',
      balanceOff: 'kein Belichtungsausgleich',
      multiband: 'nach Frequenz überblendet',
      feather: 'über {w, number} % der kurzen Seite überblendet (höchstens 128 px)',
      hard: 'hart belassen',
      fillOff: 'Aus: Zellen, die kein Foto sah, bleiben transparent.',
      fillOn:
        'Lücken im Umkreis von {r, plural, one {# Pixel} other {# Pixeln}} um eine abgetastete Farbe werden durch ' +
        '{method, select, nearest {die nächste abgetastete Farbe} other {inverse Distanz}} gefüllt, nie außerhalb der Oberfläche; größere ungesehene Bereiche bleiben transparent.',
    },
    short: {
      surface: 'auf {surface}',
      none: 'keine Oberfläche',
      visibility: 'auf {tol, number} %{cost}',
      cost: ' · Kosten ≤ {cost, number}',
      best: 'bester Match je Pixel',
      average: 'Mittel der Fotos',
      mosaic:
        'Mosaik · {seam, select, graphcut {Graph Cut} other {Nadir}} · {blend, select, multiband {Multiband} other {weich}}',
      gapsStay: 'Lücken bleiben',
      fill: '{method, select, nearest {nächster} other {IDW}} ≤ {r, number} px',
    },
  },
}
