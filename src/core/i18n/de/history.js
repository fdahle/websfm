// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Projekteinstellungen ▸ Automatische Sicherungen (en/history.js ist die Referenz).
export default {
  title: 'Automatische Sicherungen',
  intro:
    'Etwas versehentlich gelöscht oder geändert? WebSfM sichert, was Sie von Hand eingeben, bevor Sie es ändern, und Sie können es hier wiederherstellen. Eine Liste wiederherzustellen, etwa die GCPs, lässt alles andere, wie es ist.',
  notAll:
    'Fotos, Modelle und Produkte sind nicht in diesen Sicherungen. Projekt exportieren speichert das ganze Projekt.',
  open: 'Sicherung wiederherstellen…',
  loading: 'Die Sicherungen werden gelesen…',
  none: 'Noch keine Sicherungen. WebSfM legt von selbst eine an, wenn Sie früher eingegebene GCPs, Maßstäbe, Sensoren, Kamerapositionen, Messungen, Vektorebenen, 3D-Linien oder Workflows ändern.',
  now: 'Jetzt',
  nothingNow: 'keine',
  effect: 'Wiederherstellen {list}',
  same: 'Wie jetzt',
  change: {
    removed: 'holt {n, number} zurück',
    added: 'entfernt {n, number} seitdem hinzugefügte',
    changed: 'macht Änderungen an {n, number} rückgängig',
  },
  restore: 'Wiederherstellen',
  sameReason: 'Diese Sicherung ist dieselbe wie Ihr jetziger Stand',
  unreadable: 'ließ sich nicht lesen',
  close: 'Schließen',
  busy: 'Warten, bis der Lauf fertig ist',
  working: 'Die Sicherung wird wiederhergestellt…',
  noProject: 'Zuerst ein Projekt öffnen',
  doc: {
    gcps: 'GCPs',
    sensors: 'Sensoren',
    poses: 'Kamerapositionen',
    scalebars: 'Maßstäbe',
    measurements: 'Messungen',
    footprints: 'Vektorebenen',
    vectors3d: '3D-Linien',
    workflows: 'Workflows',
  },
  summary: {
    gcps: '{n, plural, one {# GCP} other {# GCPs}}',
    sensors: '{n, plural, one {# Sensor} other {# Sensoren}}',
    poses: '{n, plural, one {# Kameraposition} other {# Kamerapositionen}}',
    scalebars: '{n, plural, one {# Maßstab} other {# Maßstäbe}}',
    measurements: '{n, plural, one {# Messung} other {# Messungen}}',
    footprints: '{n, plural, one {# Ebene} other {# Ebenen}}',
    vectors3d: '{n, plural, one {# 3D-Linie} other {# 3D-Linien}}',
    workflows: '{n, plural, one {# Workflow} other {# Workflows}}',
  },
  confirm: {
    title: 'Diese Sicherung wiederherstellen?',
    message:
      'Stand vom {when}: {then}. {now, select, none {} other {Ersetzt wird, was Sie jetzt haben: {now}. }}Das Projekt wird neu geladen; sonst ändert sich nichts darin. Ihr jetziger Stand wird vorher gesichert, sodass Sie zurückwechseln können.',
    restore: 'Wiederherstellen',
  },
}
