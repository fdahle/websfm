// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Rekonstruktion ▸ Veraltete neu erstellen (en/rebuild.js ist die Referenz).
export default {
  toast: '{n, plural, one {# Produkt ist} other {# Produkte sind}} veraltet',
  action: 'Neu erstellen…',
  title: 'Veraltete neu erstellen',
  subtitle: '{n, plural, one {# Produkt ist veraltet} other {# Produkte sind veraltet}}',
  intro:
    'Diese Produkte wurden erstellt, bevor sich das Modell geändert hat, und passen nicht mehr dazu. Die Schritte unten erstellen sie in dieser Reihenfolge neu, jeder mit den Einstellungen, mit denen er in diesem Projekt zuletzt lief.',
  none: 'Nichts ist veraltet: Jedes Hauptprodukt passt zum aktuellen Modell.',
  field: {
    kind: {
      dense: 'Dichte Punktwolke neu erstellen',
      mesh: 'Mesh neu erstellen',
      dem: 'DEM neu erstellen',
      ortho: 'Orthofoto neu erstellen',
    },
    replace: 'Die veralteten Produkte ersetzen',
  },
  effect: {
    product: '„{name}“ ist veraltet: {reason}.',
    productPlain: '„{name}“ ist veraltet.',
    left: 'Aus: „{name}“ bleibt, wie es ist, also veraltet.',
    stays:
      '„{name}“ ist danach weiterhin veraltet: Es wird aus „{source}“ erstellt, das bleibt, wie es ist. Erstellen Sie auch das neu.',
    georeference:
      'Die Änderung hat die Georeferenz verworfen, und ein Produkt unten wurde darin erstellt. Georeferenzieren Sie das Modell zuerst: Der Schritt braucht Ihre Eingaben und läuft daher nicht von selbst.',
    depth: 'Die Änderung hat die Tiefenkarten gelöscht, aus denen ein Produkt unten entsteht.',
    notNeeded: 'Für die gewählten Produkte nicht nötig.',
  },
  short: {
    product: 'veraltet',
    left: 'bleibt, wie es ist',
    stays: 'danach weiterhin veraltet',
    needed: 'zuerst nötig',
    notNeeded: 'nicht nötig',
  },
  settings: 'Einstellungen: {list}',
  georeference: 'Georeferenzieren…',
  openBuilder: 'Im Workflow-Builder öffnen',
  cancel: 'Abbrechen',
  run: 'Neu erstellen',
  busy: 'Warten Sie, bis der Lauf fertig ist',
  pick: 'Wählen Sie mindestens ein Produkt',
  georefFirst:
    'Georeferenzieren Sie das Modell zuerst (Schritt 1), oder wählen Sie die Produkte ab, die in einer Georeferenz erstellt wurden',
  done: '{n, plural, one {# Produkt neu erstellt} other {# Produkte neu erstellt}}',
}
