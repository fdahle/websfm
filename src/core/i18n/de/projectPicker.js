// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  aria: 'Projekte',
  projects: 'Projekte',
  actions: 'Projektaktionen',
  empty: 'Noch keine Projekte.',
  new: '+ Neues Projekt…',
  edited: 'bearbeitet {date}',
  openElsewhere: 'in anderem Tab geöffnet',
  openElsewhereTip: 'In einem anderen Tab von WebSfM geöffnet. Dort schließen, um es hier zu öffnen.',
  elsewhere: {
    renamed: '„{from}“ wurde in einem anderen Tab in „{name}“ umbenannt',
    moved:
      '„{name}“ wurde in einem anderen Tab {to, select, folder {in einen Ordner} other {in diesen Browser}} verschoben',
    deleted: '„{name}“ wurde in einem anderen Tab gelöscht',
  },
  local: 'Lokal',
  crsTip: 'Koordinatensystem {crs}',
  noCrsTip: 'Kein Koordinatensystem: Das Modell liegt in einem lokalen Rahmen',
  storedFolder: 'Im Ordner {name} auf der Festplatte gespeichert',
  storedBrowser: 'Im privaten Speicher dieses Browsers gespeichert',
  rowTitle:
    '{kind, select, object {Objektaufnahme} other {Luftbild}}, {version, select, none {Erstellungsversion unbekannt} other {erstellt mit WebSfM v{version}}}',
  openExisting: 'Vorhandenes öffnen',
  file: 'Projektdatei…',
  fileSub:
    'Eine <code>.websfm</code>-Datei, entpackt in {folder, select, yes {diesen Browser oder einen Ordner} other {diesen Browser}}',
  folder: 'Projektordner…',
  folderSub: 'Ein Ordner auf Ihrer Festplatte, direkt bearbeitet',
  folderNeeds: 'Braucht {browsers}',
  folderNeedsSub: 'Ein Ordner auf Ihrer Festplatte. Braucht {browsers}.',
  tryExample: 'Ein Beispiel ausprobieren',
  example: {
    aukerman:
      '42 Drohnenfotos eines Parks in Ohio, mit GPS. Erzeugt eine dichte Punktwolke, ein DEM und ein Orthofoto.',
  },
  exampleCredit: 'Fotos: {credit} ({license}) · {size} Download',
  usage: 'WebSfM belegt {size} des Speichers dieses Browsers',
  mayClear:
    'Der Browser darf ihn leeren, wenn die Festplatte voll wird: Behalten Sie eine Projektdatei{folder, select, yes { oder nutzen Sie einen Ordner} other {}}.',
  keep: 'Den Browser bitten, ihn zu behalten',
  declined:
    'Der Browser hat vorerst abgelehnt. Browser stimmen meist zu, sobald eine Seite regelmäßig genutzt, als Lesezeichen gespeichert oder als App installiert wird.',
  askFailed: 'Anfrage fehlgeschlagen: {error}',
  openFirst: 'Öffnen Sie dieses Projekt zuerst',
  menu: {
    settings: 'Projekteinstellungen…',
    settingsTip: 'Eigenschaften und Speicher dieses Projekts bearbeiten',
    rename: 'Umbenennen',
    duplicate: '{folder, select, yes {Duplizieren…} other {Duplizieren}}',
    duplicateTip:
      '{folder, select, yes {Das ganze Projekt in einen anderen Ordner kopieren, um an der Kopie andere Einstellungen zu testen} other {Das ganze Projekt kopieren, um an der Kopie andere Einstellungen zu testen}}',
    exportFile: 'Projektdatei exportieren…',
    exportTip: 'Das ganze Projekt in eine .websfm-Datei schreiben, zum Aufbewahren oder um es anderswo zu öffnen',
    toFolder: 'In Ordner verschieben…',
    toFolderTip: 'Aus dem Browserspeicher in einen Ordner auf der Festplatte verschieben',
    toBrowser: 'In den Browserspeicher verschieben',
    toBrowserTip: 'In den Browserspeicher kopieren; der Ordner auf der Festplatte bleibt erhalten',
    remove: '{folder, select, yes {Aus WebSfM entfernen} other {Löschen}}',
  },
  confirm: {
    title: '{folder, select, yes {Projekt entfernen?} other {Projekt löschen?}}',
    message:
      '{folder, select, yes {„{name}“ aus WebSfM entfernen? Sein Ordner auf der Festplatte bleibt unberührt.} other {„{name}“ löschen? Das kann nicht rückgängig gemacht werden.}}',
    ok: '{folder, select, yes {Entfernen} other {Löschen}}',
  },
}
