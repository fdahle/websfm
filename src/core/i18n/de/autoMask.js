// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Masken (en/autoMask.js ist die Referenz).
export default {
  title: 'Masken',
  intro:
    'Erstellt die Masken der Fotos nach Regeln oder aus Maskendateien. Maskierte Pixel bleiben ab dem ' +
    'nächsten Lauf aus der Merkmalserkennung und den Tiefenkarten heraus. Was Sie von Hand malen ' +
    '(Bild ▸ Maske bearbeiten), bleibt obenauf, wenn Sie dies erneut ausführen.',
  photos: {
    label: 'Fotos',
    all: 'Alle Fotos ({n, number})',
    sensor: '{name} ({n, number})',
    selected: 'Ausgewählte Fotos ({n, number})',
    front: 'Dieses Foto: {name}',
  },
  source: {
    label: 'Masken erstellen aus',
    rules: 'Regeln',
    files: 'Dateien',
  },
  files: {
    step: 'Maskendateien',
    pick: 'Dateien wählen…',
    pickTip: 'Eine Datei: dieselbe Maske auf jedem gewählten Foto. Mehrere: jede zum Foto ihres Namens.',
    folder: 'Ordner wählen…',
    folderTip: 'Ein Ordner mit Maskendateien, jede zum Foto ihres Namens',
    chosen: '{n, plural, one {# Datei gewählt} other {# Dateien gewählt}}',
  },
  preview: {
    button: 'Vorschau auf {name}',
    running: 'Vorschau wird berechnet…',
    none: 'Diese Regeln maskieren auf diesem Foto nichts.',
    outdated: 'Die Einstellungen haben sich seit dieser Vorschau geändert.',
    tip: 'Wendet die Regeln auf dieses Foto an, ohne etwas zu speichern',
    alt: 'Vorschau der Maske auf {name}',
    failed: 'Die Vorschau ist fehlgeschlagen: {reason}',
  },
  step: {
    edges: 'Ränder',
    text: 'Text',
    colour: 'Farbe',
    flat: 'Flächen ohne Struktur',
    object: 'Objekt',
    existing: 'Frühere Masken',
  },
  edges: {
    method: 'Methode',
    off: 'Aus',
    strip: 'Fester Streifen',
    frame: 'Filmrahmen',
    side: { top: 'Oben', right: 'Rechts', bottom: 'Unten', left: 'Links' },
    linked: 'Alle Seiten gleich',
    inset: 'Einzug',
    insetUnit: '% der langen Seite',
  },
  text: {
    enabled: 'Text maskieren',
    pad: 'Rand um den Text',
    recurring: 'Text an derselben Stelle auf den Fotos eines Sensors',
  },
  colour: {
    mode: 'Farbschlüssel',
    dark: 'Dunkel',
    bright: 'Hell',
    pick: 'Farbe',
    value: 'Zu maskierende Farbe',
    tolerance: 'Toleranz',
    edge: 'Nur Flächen am Rand des Fotos',
    grow: 'Erweitern um',
  },
  flat: {
    enabled: 'Flächen ohne Struktur maskieren',
    threshold: 'Schwelle',
    thresholdUnit: 'Grauwerte',
    edge: 'Nur Flächen am Rand des Fotos',
    grow: 'Erweitern um',
  },
  object: {
    mode: 'Nur das Objekt behalten',
    centre: 'In der Bildmitte',
    model: 'Wohin die Kameras blicken',
    modelReason: 'Braucht ein Sparse-Modell, dessen Kameras auf ein Objekt blicken (Rekonstruktion ▸ Sparse-Modell)',
    margin: 'Rand',
  },
  existing: {
    label: 'Masken aus früheren Regeln oder Dateien',
    merge: 'Ergänzen',
    replace: 'Ersetzen',
  },
  px: 'px',
  run: '{n, plural, one {# Foto} other {# Fotos}} maskieren',
  importRun: '{n, plural, one {# Maske} other {# Masken}} importieren',
  disabled: {
    nothing: 'Ränder, Text, Farbe, Flächen ohne Struktur oder Objekt einschalten: noch gibt es nichts zu maskieren',
    noSizes: 'Die Bildgrößen sind noch nicht bekannt: warten, bis die Bilder geladen sind',
    noFiles: 'Zuerst eine Maskendatei oder einen Ordner mit Maskendateien wählen',
    noPairs: 'Keine Datei heißt wie eines dieser Fotos: jede Maskendatei wie ihr Foto benennen',
    previewing: 'Warten, bis die Vorschau fertig ist',
  },
  effect: {
    edges: {
      off: 'Aus: kein Rand wird maskiert.',
      stripEven: 'Ein Streifen von {px, number} px an jedem Rand von {n, plural, one {# Foto} other {# Fotos}}.',
      strip:
        'Ein Streifen an den Rändern von {n, plural, one {# Foto} other {# Fotos}}: oben {top, number}, ' +
        'rechts {right, number}, unten {bottom, number}, links {left, number} px.',
      stripZero: 'Alle Seiten stehen auf 0 px: kein Rand wird maskiert.',
      frame:
        'Findet auf jedem von {n, plural, one {# Scan} other {# Scans}}, wo das Foto beginnt, hinter dem dunklen ' +
        'Filmrand und einem hellen Scannerbett, und maskiert darum herum, {inset, number} % der langen Seite nach ' +
        'innen. Scans gleicher Größe werden miteinander verglichen: eine Seite, die weit von den anderen ' +
        'abweicht, übernimmt deren Wert.',
    },
    text: {
      off: 'Aus: der Text bleibt unmaskiert.',
      on:
        'Liest den Text auf {n, plural, one {# Foto} other {# Fotos}} ({unread, plural, =0 {alle schon gelesen} ' +
        'other {# zu lesen mit PaddleOCR, 13 MB, einmal heruntergeladen}}) und maskiert jede klar gelesene ' +
        'Zeile, {pad, number} px darum herum.',
      onRecurring:
        'Liest den Text auf {n, plural, one {# Foto} other {# Fotos}} ({unread, plural, =0 {alle schon gelesen} ' +
        'other {# zu lesen mit PaddleOCR, 13 MB, einmal heruntergeladen}}) und maskiert jede klar gelesene ' +
        'Zeile, {pad, number} px darum herum, und den Text, den ein Sensor an derselben Stelle auf alle seine ' +
        'Fotos druckt.',
    },
    where: {
      edge: 'wo eine solche Fläche den Rand des Fotos berührt',
      anywhere: 'überall im Foto',
    },
    colour: {
      off: 'Aus: keine Farbe wird maskiert.',
      dark:
        'Maskiert die fast schwarzen Pixel von {n, plural, one {# Foto} other {# Fotos}}, dunkler als ' +
        '{tol, number} % von Weiß, {where}, um {grow, number} px erweitert.',
      bright:
        'Maskiert die fast weißen Pixel von {n, plural, one {# Foto} other {# Fotos}}, heller als ' +
        '{tol, number} % unter Weiß, {where}, um {grow, number} px erweitert.',
      pick:
        'Maskiert die Pixel von {n, plural, one {# Foto} other {# Fotos}}, die in Rot, Grün und Blau je ' +
        'höchstens {tol, number} % von {hex} abweichen, {where}, um {grow, number} px erweitert.',
    },
    flat: {
      off: 'Aus: die Flächen ohne Struktur bleiben unmaskiert.',
      on:
        'Maskiert die Flächen ohne Struktur auf {n, plural, one {# Foto} other {# Fotos}} (Himmel, offenes ' +
        'Wasser, glatter Schnee): wo benachbarte Pixel im Mittel um weniger als {th, number} Grauwerte ' +
        'abweichen, beurteilt bei {dim, number} px auf der langen Seite, {where}, um {grow, number} px erweitert.',
    },
    object: {
      off: 'Aus: die Umgebung des Objekts bleibt unmaskiert.',
      centre:
        'Findet das Objekt in der Mitte jedes von {n, plural, one {# Foto} other {# Fotos}} mit dem Segmentierungsmodell von ' +
        'Smart Select (155 MB, einmal heruntergeladen) und maskiert alles ' +
        'andere; {margin, number} px um das Objekt bleiben frei. Ein Foto, auf dem kein Objekt gefunden wird, ' +
        'bleibt, wie es war.',
      model:
        'Findet das Objekt, auf das die Kameras des Sparse-Modells blicken, auf {posed, number} von ' +
        '{n, plural, one {# Foto} other {# Fotos}} (denen mit einer Kamera) mit dem Segmentierungsmodell von ' +
        'Smart Select (155 MB, einmal heruntergeladen) und maskiert alles andere; {margin, number} px ' +
        'um das Objekt bleiben frei. Ein Foto, auf dem kein Objekt gefunden wird, bleibt, wie es war.',
      noPoint:
        'Die Kameras des Sparse-Modells blicken nicht auf ein Objekt (oder es gibt kein Sparse-Modell): ' +
        'In der Bildmitte wählen oder zuerst ein Sparse-Modell aus Fotos rund um das Objekt erstellen.',
    },
    existing: {
      none: 'Keines dieser Fotos hat schon eine Maske aus Regeln oder Dateien.',
      merge:
        'Ergänzen: die neuen Masken kommen zu den Masken aus früheren Regeln und Dateien der ' +
        '{m, plural, one {# Foto} other {# Fotos}} hinzu, die welche haben.',
      replace:
        'Ersetzen: die neuen Masken treten an die Stelle der Masken aus früheren Regeln und Dateien der ' +
        '{m, plural, one {# Foto} other {# Fotos}}, die welche haben.',
      painted: '{line} Was auf {p, plural, one {# Foto} other {# Fotos}} von Hand gemalt ist, bleibt obenauf.',
    },
    files: {
      none:
        'Eine Maskendatei für alle {n, plural, one {# Foto} other {# Fotos}} wählen, oder einen Ordner oder ' +
        'mehrere Dateien, die nach Namen den Fotos zugeordnet werden. Schwarz oder transparent wird maskiert, ' +
        'Weiß bleibt.',
      all: '„{name}“ auf allen {n, plural, one {# Foto} other {# Fotos}}, auf jedes skaliert.',
      name:
        '{pairs, number} von {n, plural, one {# Foto} other {# Fotos}} nach Namen einer Datei zugeordnet' +
        '{without, plural, =0 {} one {; # Foto ohne Datei} other {; # Fotos ohne Datei}}' +
        '{unmatched, plural, =0 {} one {; # Datei passt zu keinem Foto} other {; # Dateien passen zu keinem Foto}}' +
        '{duplicates, plural, =0 {} one {; # zweite Datei für ein Foto ausgelassen} other {; # zweite Dateien für ein Foto ausgelassen}}.',
    },
    unsized:
      '{line} {k, plural, one {# Foto unbekannter Größe wird übersprungen.} other {# Fotos unbekannter Größe werden übersprungen.}}',
  },
  short: {
    edges: {
      stripEven: '{px, number} px Streifen',
      strip: 'Streifen {top, number}/{right, number}/{bottom, number}/{left, number} px',
      frame: 'Filmrahmen · {inset, number} %',
    },
    text: {
      on: '{pad, number} px',
      onRecurring: '{pad, number} px · wiederkehrend',
    },
    colour: {
      dark: 'dunkel · {tol, number} %{edge, select, yes { · Rand} other {}}',
      bright: 'hell · {tol, number} %{edge, select, yes { · Rand} other {}}',
      pick: '{hex} · {tol, number} %{edge, select, yes { · Rand} other {}}',
    },
    flat: {
      on: 'unter {th, number}{edge, select, yes { · Rand} other {}}',
    },
    object: {
      centre: 'Mitte · {margin, number} px',
      model: 'Kameras · {margin, number} px',
    },
    existing: {
      merge: 'ergänzen',
      replace: 'ersetzen',
    },
    files: {
      none: 'keine Datei gewählt',
      all: 'eine Datei · {n, plural, one {# Foto} other {# Fotos}}',
      name: '{pairs, number} von {n, number} zugeordnet',
    },
  },
  progress: {
    strip: 'Randstreifen maskieren',
    frame: 'Filmrahmen suchen',
    read: 'Text lesen',
    text: 'Text maskieren',
    content: 'Farben und Flächen ohne Struktur maskieren',
    object: 'Alles außer dem Objekt maskieren',
  },
  done: {
    strip: 'Randstreifen auf {masked, plural, one {# Foto} other {# Fotos}}',
    frame:
      'Filmrahmen auf {masked, plural, one {# Foto} other {# Fotos}}' +
      '{replaced, plural, =0 {} other {, # mit einer Seite von den anderen}}' +
      '{none, plural, =0 {} other {, # ohne Rahmen (siehe Protokoll)}}' +
      '{failed, plural, =0 {} other {, # fehlgeschlagen (siehe Protokoll)}}',
    text:
      'Text auf {masked, plural, one {# Foto} other {# Fotos}}' +
      '{cleared, plural, =0 {} one {, # Maske entfernt (kein Text)} other {, # Masken entfernt (kein Text)}}' +
      '{skipped, plural, =0 {} other {, # übersprungen (siehe Protokoll)}}' +
      '{failed, plural, =0 {} other {, # nicht gelesen (siehe Protokoll)}}',
    content:
      'Farben und Flächen ohne Struktur auf {masked, plural, one {# Foto} other {# Fotos}}' +
      '{cleared, plural, =0 {} one {, # Maske entfernt (nichts gefunden)} other {, # Masken entfernt (nichts gefunden)}}' +
      '{skipped, plural, =0 {} other {, # übersprungen (siehe Protokoll)}}' +
      '{failed, plural, =0 {} other {, # fehlgeschlagen (siehe Protokoll)}}',
    object:
      'Objekt behalten auf {masked, plural, one {# Foto} other {# Fotos}}' +
      '{skipped, plural, =0 {} other {, # ohne gefundenes Objekt (siehe Protokoll)}}' +
      '{unplaced, plural, =0 {} other {, # ohne das Objekt im Bild}}' +
      '{unposed, plural, =0 {} other {, # nicht im Sparse-Modell}}' +
      '{failed, plural, =0 {} other {, # fehlgeschlagen (siehe Protokoll)}}',
    objectNoPoint: 'Objekt: die Kameras blicken auf kein einzelnes Objekt, nichts maskiert',
    unsized: '{n, plural, one {# Foto} other {# Fotos}} unbekannter Größe übersprungen',
  },
  failed: 'Masken fehlgeschlagen',
}
