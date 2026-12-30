// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Neues Projekt (components/modals/project/NewProjectModal.vue).
export default {
  title: 'Neues Projekt',
  name: 'Projektname',
  defaultName: 'Mein Projekt',
  sceneType: 'Szenentyp',
  aerial: {
    name: 'Luftbildvermessung',
    desc: 'Drohnen- oder Luftbilder mit GPS-Koordinaten, georeferenzierte Ausgabe',
  },
  object: {
    name: 'Objektaufnahme',
    desc: 'Objekte oder Szenen ohne GPS — der Maßstab wird von Hand gesetzt',
  },
  storage: 'Wo die Dateien liegen',
  browser: {
    name: 'In diesem Browser',
    desc: 'Privater Browser-Speicher. Nichts zu verwalten — speichern Sie eine <code>.websfm</code>-Datei, wenn Sie eine Kopie möchten.',
  },
  folder: {
    name: 'In einem Ordner…',
    chosen: 'Gewählt: <code>{name}</code>',
    desc: 'Ein Ordner auf diesem Computer, sodass das Projekt bei Ihren anderen Dateien liegt.',
    needs: 'Braucht {browsers}',
    needsSentence: 'Braucht {browsers}.',
    chooseFirst: 'Wählen Sie zuerst einen Ordner.',
  },
  crs: {
    label: 'Koordinatensystem',
    objectReason: 'Eine Objektaufnahme hat kein Koordinatensystem: ihr Maßstab kommt aus Maßstabsleisten',
    objectHint: 'Objektaufnahmen haben kein Koordinatensystem — der Maßstab wird von Hand gesetzt.',
    hint: 'Arbeits-CRS für Karte, GCPs und Kameras. Sie können es später in den Projekteinstellungen ändern.',
  },
  example: {
    open: 'Neu hier? Das Beispielprojekt öffnen',
    tip: '{count, number} Drohnenfotos von {credit} ({license}) und eine Schritt-für-Schritt-Anleitung, {size} Download',
  },
  create: 'Projekt erstellen',
  nameFirst: 'Geben Sie zuerst einen Projektnamen ein',
}
