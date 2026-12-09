// Deutsch: GCPs finden ▸ Sentinel-2… (en/sentinel2.js ist die Referenz).
export default {
  title: 'Sentinel-2-Referenz',
  intro:
    'Lädt ein Sentinel-2-Bild des Suchbereichs als Referenz-Orthophoto: 10 m Echtfarben aus dem ' +
    'Copernicus-Programm, frei und offen, direkt von AWS Open Data gelesen.',
  noArea:
    'Nichts sagt, wo die Fotos liegen: keine GPS-Positionen, Footprints, georeferenziertes Orthophoto oder ' +
    'Suchbereich. Wählen Sie in GCPs finden einen Suchbereich, oder berechnen Sie zuerst die Footprints der ' +
    'Fotos.',
  area: {
    group: 'Bereich',
    finding: 'Suchbereich wird ermittelt…',
    line:
      'Um {kind, select, manual {die Polygone von „{name}“} ortho {das georeferenzierte Orthophoto} footprints ' +
      '{die Footprints der Fotos} other {die GPS-Positionen der Fotos}}: {width, number, ::.#} × ' +
      '{height, number, ::.#} km, Mitte bei {lat, number, ::.0000}° {ns, select, s {S} other {N}}, ' +
      '{lon, number, ::.0000}° {ew, select, w {W} other {O}}, mit einem Viertel Rand.',
    tooWide:
      'Mit Rand ist der Bereich {across, number, integer} km breit, gelesen werden höchstens ' +
      '{max, number, integer} km. Wählen Sie in GCPs finden einen kleineren Suchbereich.',
  },
  scenes: {
    group: 'Szenen',
    asking: 'Katalog wird abgefragt…',
    found:
      '{n, plural, one {# Szene} other {# Szenen}}, die beste zuerst: erst volle Abdeckung, dann wenig Wolken. ' +
      'Klicken Sie eine an, um sie zu wählen.',
    noneFiltered:
      'Keine Szene mit weniger als {maxCloud, number} % Wolken{dated, select, yes { in diesem Zeitraum} other {}}. ' +
      'Es gibt Szenen des Bereichs mit mehr Wolken oder aus anderer Zeit: Max. Wolken erhöhen oder den Zeitraum ' +
      'erweitern.',
    noneAnywhere:
      'Der Katalog hat zu keinem Zeitpunkt eine Sentinel-2-Szene dieses Bereichs. Sentinel-2 erfasst Land und ' +
      'Küstengewässer, nicht das offene Meer: Prüfen Sie, ob der Bereich oben dort liegt, wo die Fotos sind.',
    partial: 'Diese Szene deckt {share} des Bereichs ab: Der Rest des Ausschnitts bleibt leer.',
  },
  field: { maxCloud: 'Max. Wolken', from: 'Von', to: 'Bis' },
  percent: '{v, number} %',
  column: { date: 'Datum', tile: 'Kachel', cloud: 'Wolken', snow: 'Schnee & Eis', covers: 'Deckt Bereich' },
  preview: {
    alt: 'Sentinel-2-Kachel {tile} vom {date}',
    none: 'Keine Vorschau',
    caption: 'Kachel {tile}, {date}. Der Rahmen zeigt, was gelesen wird.',
  },
  reading: 'Rotes, grünes und blaues Band vom {date} werden über dem Bereich gelesen…',
  note:
    'Das Bild wird aus seinen eigenen Reflexionswerten gestreckt, damit Schnee und Eis ihre Textur behalten, ' +
    'und sein σ XY wird auf {sigma, number} m gesetzt. Enthält veränderte Copernicus-Sentinel-Daten.',
  search: '{again, select, yes {Erneut suchen} other {Szenen suchen}}',
  fetch: '{date} laden',
  disabled: {
    noArea: 'Nichts sagt, wo die Fotos liegen: siehe den Hinweis oben',
    tooWide: 'Der Bereich ist breiter, als gelesen werden kann: Wählen Sie in GCPs finden einen kleineren Suchbereich',
    busy: 'Warten Sie, bis Suche oder Download fertig sind',
    choose: 'Wählen Sie zuerst eine Szene in der Liste',
  },
}
