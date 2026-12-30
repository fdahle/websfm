// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  tab: '{indeterminate, select, yes {} other {{pct, number} % · }}{title} · {base}',
  waiting: 'Wartet auf Sie · {base}',
  after: 'nach {time}',
  finished: '{title} abgeschlossen',
  cancelled: '{title} abgebrochen',
  failed: '{title} fehlgeschlagen',
  incomplete: 'Nicht abgeschlossen, {took}. Siehe Konsole.',
  workflowFinished: 'Workflow „{name}“ abgeschlossen',
  workflowStopped: 'Workflow „{name}“ gestoppt',
  workflowFailed: 'Workflow „{name}“ fehlgeschlagen',
  errors: '{title}: {n, plural, one {ein Fehler} other {# Fehler}}',
  openConsole: 'Konsole öffnen',
  workflowWaiting: 'Ein Workflow wartet auf Sie',
  battery: 'Läuft im Akkubetrieb',
  batteryLevel:
    'Noch {pct, number} %. Ein langer Lauf leert ihn schnell, und das System bremst womöglich, um Strom zu sparen: für diesen Lauf am besten ans Netz.',
}
