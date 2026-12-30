// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Werkzeuge ▸ Produkte ▾ ▸ DEM ko-registrieren.
export default {
  title: 'DEM ko-registrieren',
  noDem: 'Erstellen Sie zuerst ein DEM (<strong>Rekonstruktion ▸ DEM</strong>).',
  remove: 'Entfernen',
  field: {
    dem: 'DEM',
    reference: 'Referenz-DEM',
    noneImported: 'Keines importiert',
    noReference: 'Kein Referenz-DEM importiert: importieren Sie eines oder laden Sie unten das Copernicus-DEM',
    fetchHint:
      'Oder laden Sie das freie globale Copernicus-DEM (aus TanDEM-X) über diesem DEM und nutzen es als Referenz.',
    noCrs: 'Das DEM hat kein Koordinatensystem, daher kann kein globales DEM dafür geladen werden.',
    noCrsTitle: 'Das DEM hat kein Koordinatensystem, daher kann kein globales DEM dafür geladen werden',
    fetching: 'Wird geladen…',
    fetchingCop: 'Copernicus-DEM wird geladen…',
    copernicus: 'Copernicus-DEM (30 m)',
    stable: 'Stabiler Boden',
    allCells: 'Alle Zellen',
    horizontal: 'Nach Osten und Norden verschieben',
    scale: 'Maßstab anpassen',
    vertical: 'Höhenversatz entfernen',
    tilt: 'Neigung',
    tiltOff: 'Aus',
    tiltPlane: 'Ebene',
    tiltQuadratic: 'Quadratische Fläche',
    quadraticGeoref:
      'Eine Georeferenz kann nur verschieben und neigen: für eine gekrümmte Korrektur auf eine Kopie des DEM anwenden',
    applyTo: 'Anwenden auf',
    applyDem: 'Das DEM',
    applyGeoref: 'Die Georeferenz',
  },
  step: {
    stable: 'Stabiler Boden',
    horizontal: 'Horizontale Verschiebung',
    scale: 'Maßstab',
    vertical: 'Vertikale Verschiebung',
    tilt: 'Neigung',
    apply: 'Anwenden',
  },
  run: 'Ko-registrieren',
  disabled: {
    fetching: 'Warten Sie, bis das Copernicus-DEM da ist',
  },
  theReference: 'dem Referenz-DEM',
  quoted: '„{name}“',
  effect: {
    stableLayer:
      'Nur die Zellen von „{dem}“ innerhalb von „{stable}“ werden mit {ref} verglichen: veränderter Boden bleibt aus dem Fit.',
    stableAll:
      'Jede Zelle von „{dem}“ wird mit {ref} verglichen. Seither veränderter Boden (Eis, ein Fluss, neue Gebäude) zieht am Fit: wählen Sie eine Ebene mit stabilem Boden.',
    horizontal:
      'Verschiebt das DEM nach Osten und Norden, bis seine Hänge mit denen der Referenz übereinstimmen (Nuth & Kääb), auf Zellen mit {min, number}–{max, number}° Neigung.',
    horizontalOff: 'Aus: das DEM behält seine horizontale Lage.',
    scale:
      'Passt die Größe des DEM an die der Referenz an, um die Mitte der verglichenen Zellen: für einen Block mit schwach bestimmtem Maßstab, etwa wenige Filmbilder über flachem Gelände.',
    scaleOff: 'Aus: das DEM behält seine Größe.',
    vertical:
      'Entfernt den medianen Höhenunterschied{after, select, true {, der nach der Verschiebung bleibt} other {}}.',
    verticalOff: 'Aus: die Höhen behalten ihren Versatz.',
    verticalTilt: 'Aus, aber der Neigungsfit hat ein konstantes Glied und nimmt so den mittleren Versatz auf.',
    tiltOff: 'Aus: keine Neigung wird entfernt.',
    tiltPlane:
      'Passt eine Ebene an die verbleibenden Höhenunterschiede an und entfernt sie: die Neigung eines Blocks, der nur auf einer Seite durch Passpunkte gehalten wird.',
    tiltQuadraticGeoref:
      'Eine quadratische Fläche kann die Georeferenz nicht bewegen, die verschoben und gedreht, aber nicht gebogen wird: wählen Sie eine Ebene oder wenden Sie sie auf das DEM an.',
    tiltQuadratic:
      'Passt eine Fläche zweiter Ordnung an die verbleibenden Höhenunterschiede an und entfernt sie: eine Neigung und eine Biegung. Außerhalb des stabilen Bodens extrapoliert sie.',
    applyGeoref:
      'Die Georeferenz wird auf {ref} verschoben{current, select, moved {, zusätzlich zur aktuellen Verschiebung} fit {, anstelle der aktuellen Verschiebung} other {}}: die vorher erstellten DEMs und Orthofotos sind veraltet, erstellen Sie sie neu. Jeder neue Fit behält die Verschiebung, bis Sie sie hier entfernen.',
    applyDem:
      'Ein neues DEM „{dem} (ko-registriert)“ kommt neben „{dem}“ hinzu; Orthofoto und Modell bleiben, wo sie sind.',
    current:
      'Die Georeferenz ist auf „{ref}“ ko-registriert (verschoben O {es, select, neg {−} other {+}}{e, number, ::.0}, N {ns, select, neg {−} other {+}}{n, number, ::.0}, Z {us, select, neg {−} other {+}}{u, number, ::.0} m{scaled, select, true {, skaliert} other {}}{tilt, select, true {, und geneigt} other {}}).',
  },
  blocked: {
    local:
      '„{dem}“ liegt im lokalen System: erstellen Sie das DEM im Projekt-CRS, um es mit einer Referenz zu vergleichen.',
    noReference: 'Importieren Sie zuerst ein Referenz-DEM (Import ▸ Referenz-DEM / Ortho).',
    quadratic: 'Eine quadratische Neigung gilt nur für das DEM.',
    noGeoref: 'Das Projekt hat keine Georeferenz, die verschoben werden kann.',
    outdated:
      '„{dem}“ wurde erstellt, bevor sich die Georeferenz zuletzt geändert hat: erstellen Sie es neu, um die Georeferenz danach zu verschieben.',
    otherCrs: '„{dem}“ ist in {demCrs}, die Georeferenz in {georefCrs}: erstellen Sie das DEM im Projekt-CRS.',
    tiled:
      '„{dem}“ wird in Kacheln gehalten (über {cells, number} Zellen je Seite): ko-registrieren Sie es über die Georeferenz oder erstellen Sie es mit gröberer Zellgröße.',
    none: 'Schalten Sie mindestens einen Schritt ein.',
  },
  short: {
    stableLayer: 'in „{stable}“',
    stableAll: 'alle Zellen',
    on: 'an',
    off: 'aus',
    tiltPlane: 'Ebene',
    tiltQuadratic: 'quadratische Fläche',
    applyDem: 'neues DEM',
    applyGeoref: 'die Georeferenz',
  },
}
