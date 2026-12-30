// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Projekteinstellungen (ProjectSettingsModal.vue); en/projectSettings.js ist die Referenz.
export default {
  title: 'Projekteinstellungen',
  project: 'Projekt',
  name: 'Name',
  capture: {
    label: 'Aufnahmeart',
    aerial: 'Luftbildvermessung',
    object: 'Objektaufnahme',
    desc: 'Legt die Standards fest, die davon abhängen: die Auflösung der Detektion, „Min consistent views“ der Tiefenkarten und „Point position“ der dichten Punktwolke. Eine Luftbildvermessung hat außerdem ein Koordinatensystem, die Karte und die GCP-Werkzeuge. Was schon berechnet ist, bleibt.',
    busy: 'Warten Sie, bis der Lauf abgeschlossen ist',
  },
  createdWith: 'Erstellt mit',
  version: 'WebSfM v{version}',
  unknown: 'Unbekannt',
  currentApp: 'Aktuelle App',
  saved: {
    title: 'Speicherort',
    location: 'Ort',
    thisBrowser: 'Dieser Browser',
    locationFolder: 'Ordner „{name}“',
    locationFolderUnnamed: 'Ein Ordner auf Ihrer Festplatte',
    lastExported: 'Zuletzt exportiert',
    never: 'Nie',
    folder:
      'WebSfM speichert beim Arbeiten in diesen Ordner auf Ihrer Festplatte. Der Ordner ist das Projekt: Sichern Sie ihn als Ganzes, während das Projekt geschlossen ist.',
    browser:
      'WebSfM speichert beim Arbeiten im privaten Speicher dieses Browsers. Er gehört zu diesem Browserprofil: Wer die Website-Daten löscht, löscht das Projekt.',
    canMove: 'Verschieben Sie es in einen Ordner, um es auf Ihrer Festplatte zu behalten.',
    otherBrowsers: '{browsers} können es stattdessen in einem Ordner auf Ihrer Festplatte speichern.',
    moveToFolder: 'In Ordner verschieben…',
    moveToBrowser: 'In den Browserspeicher verschieben',
    exportFile: 'Projektdatei exportieren…',
  },
  crs: {
    title: 'Koordinatensystem',
    desc: 'Arbeits-CRS für Karten, GCPs, Footprints und Kamerapositionen. Eine Änderung projiziert die räumlichen Daten des Projekts um.',
  },
  history:
    'Etwas versehentlich gelöscht oder geändert? WebSfM sichert GCPs, Maßstäbe, Sensoren, Kamerapositionen, Messungen, Vektorebenen und Workflows, bevor Sie sie ändern.',
  storage: {
    title: 'Projektspeicher',
    desc: 'Nur die Dateien dieses Projekts.',
    calculating: 'Wird berechnet…',
    none: 'Keine gespeicherten Projektdateien gefunden.',
    section: {
      images: 'Quellbilder',
      imagesDerived: 'Bildvorschauen & Umwandlungen',
      keypoints: 'Keypoints',
      matches: 'Matches',
      depthmaps: 'Tiefenkarten',
      products: 'DEM- & Orthofoto-Produkte',
      project: 'Projektmetadaten',
      reconstruction: 'Modelle, Punktwolken & Meshes',
      descriptors: 'Deskriptoren',
      keypointColours: 'Keypoint-Farben',
      masks: 'Masken',
      data: 'GCPs, Kamerapositionen & andere Änderungen',
      internal: 'Protokoll, automatische Sicherungen & Dialogeinstellungen',
    },
    recomputable: 'Neu berechenbare Daten',
    recomputableDesc: 'Bildumwandlungen, Tiefenkarten, DEMs und Orthofotos.',
    clear: '{size} löschen',
    clearing: 'Wird gelöscht…',
    measuring: 'Der Speicher wird noch gemessen',
    nothing: 'Nichts zu löschen',
    confirmTitle: 'Abgeleitete Daten löschen?',
    confirmMessage:
      '{size} abgeleitete Daten löschen? Tiefenkarten und Rasterprodukte müssen neu berechnet werden; Quelldaten und Rekonstruktionen bleiben.',
    confirmLabel: 'Löschen',
    measureFailed: 'Das Lesen des Projektspeichers ist fehlgeschlagen: {error}',
    clearFailed: 'Das Löschen der abgeleiteten Daten ist fehlgeschlagen: {error}',
  },
}
