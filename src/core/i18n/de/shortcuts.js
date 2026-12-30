// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  group: {
    app: 'Überall',
    images: 'Bildliste',
    picture: 'Bild-Tab',
    mask: 'Bild-Tab · Maske bearbeiten',
    view3d: '3D-Ansicht',
    select3d: '3D-Ansicht · Punkte auswählen',
    measure3d: '3D-Ansicht · Messen',
    region3d: '3D-Ansicht · Region',
    measure2d: 'DEM, Orthofoto und Karte · Messen',
    gcpMarks: 'GCP-Ansicht · Marken und wahrscheinliche Stellen',
    console: 'Konsole',
  },
  does: {
    app: {
      shortcuts: 'Diese Liste der Tastenkürzel zeigen',
      console: 'Die Konsole zeigen oder ausblenden',
      save: 'Warten, bis jede Änderung gespeichert ist (WebSfM speichert beim Arbeiten), statt die Seite vom Browser speichern zu lassen',
      consolePrompt: 'Die Konsole mit dem Cursor in der Eingabezeile öffnen',
      escape:
        'Den offenen Dialog, das Menü oder das Hilfefenster schließen; ist keines offen, das aktive Werkzeug verlassen (Masken- oder Punktbearbeitung, ein 3D-Werkzeug)',
    },
    images: {
      toggle: 'Ein Bild zur Auswahl hinzufügen oder herausnehmen',
      range: 'Alle Bilder bis zu diesem auswählen',
      selectAll: 'Alle Bilder auswählen, die die Liste zeigt (nach einem Klick auf ein Bild darin)',
      quickLook: 'Das ausgewählte Foto groß ansehen; ← und → gehen durch die Liste',
    },
    picture: {
      next: 'Das nächste Foto der Bildliste zeigen',
      prev: 'Das vorige Foto der Bildliste zeigen',
    },
    view3d: {
      top: 'Von oben ansehen',
      front: 'Von vorn ansehen',
      right: 'Von rechts ansehen',
      opposite: 'Von der Gegenseite ansehen (oben ↔ unten, vorn ↔ hinten, rechts ↔ links)',
      reset: 'Zurück zur schrägen Übersicht',
      ortho: 'Zwischen perspektivischer und orthografischer Ansicht wechseln',
      undo: 'Die letzte Punktbearbeitung rückgängig machen (Löschen, Behalten, Klassifizieren)',
      redo: 'Die eben rückgängig gemachte Punktbearbeitung wiederherstellen',
      focus:
        'Um den Punkt unter dem Zeiger kreisen und ihn in die Mitte holen; auf einer Kamera durch sie blicken, ihr Foto über dem Modell',
      rays: 'Auf einem Verknüpfungspunkt eines Sparse-Modells: seine Strahlen zu den Kameras zeichnen, die ihn sehen',
      raysHide: 'Die Strahlen eines Verknüpfungspunkts ausblenden',
    },
    mask: {
      brush: 'Pinsel: Maske malen',
      erase: 'Radierer: Maske entfernen',
      rect: 'Rechteck: das gezogene Rechteck maskieren',
      rectErase: 'Rechteck: das gezogene Rechteck radieren',
      smart: 'Smart Select: ein Objekt anklicken, um es zu umranden',
      smartCarve: 'Smart Select: einen Teil wegschneiden',
      smartAdd: 'Smart Select: die Vorschau zur Maske hinzufügen',
      smartKeep: 'Smart Select: nur die Vorschau behalten, den Rest des Fotos maskieren',
      smartDiscard: 'Smart Select: die Vorschau verwerfen',
      invert: 'Die Maske umkehren',
      smaller: 'Kleinerer Pinsel',
      larger: 'Größerer Pinsel',
      undo: 'Rückgängig',
      redo: 'Wiederherstellen',
    },
    select3d: {
      add: 'Zur Auswahl hinzufügen',
      subtract: 'Aus der Auswahl entfernen',
      clear: 'Die gezeichnete Form verwerfen, sonst die Auswahl leeren, sonst das Werkzeug verlassen',
      delete: 'Die ausgewählten Punkte löschen',
    },
    measure3d: {
      finish: 'Die Linie oder Fläche abschließen',
      undo: 'Den letzten Punkt entfernen',
      clear: 'Die Zeichnung leeren; noch einmal, um das Messen zu beenden',
    },
    region3d: { abort: 'Während des Ziehens: den Quader zurücksetzen' },
    gcpMarks: {
      accept:
        'Die hervorgehobene erkannte Marke übernehmen oder den Punkt an der hervorgehobenen wahrscheinlichen Stelle markieren',
      reject: 'Die hervorgehobene erkannte Marke entfernen oder die hervorgehobene wahrscheinliche Stelle ausblenden',
      skip: 'Vorerst lassen: die nächste hervorheben',
      acceptAll: 'Alle hier erkannten Marken übernehmen',
      nudge:
        'Das Fadenkreuz des hervorgehobenen Quadrats um ein Pixel des Fotos verschieben (Umschalt: zehn); A setzt die Marke dann dorthin',
    },
    measure2d: {
      finish: 'Die Linie oder Fläche abschließen',
      undo: 'Den letzten Punkt entfernen',
      clear: 'Die Zeichnung leeren; noch einmal, um das Messen zu beenden',
      pan: 'Ein DEM oder Orthofoto verschieben',
    },
    console: { selectAll: 'Den Text der Konsole auswählen, um ihn zu kopieren' },
  },
}
