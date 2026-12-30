// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Überlappung reduzieren (en/reduceOverlap.js ist die Referenz).
export default {
  title: 'Überlappung reduzieren',
  intro:
    'Deaktiviert die Fotos des Hauptmodells, die die Tiefenkarten nicht brauchen, und behält genug, um jeden Teil der Oberfläche zu sehen. Ihre Features, Matches und Posen bleiben; <strong>Aktivieren</strong> in der Bildliste holt jedes zurück.',
  step: { visibility: 'Welche Fotos jeden Punkt sehen', coverage: 'Behaltene Fotos je Punkt' },
  field: { maxAngle: { label: 'Blickwinkel' }, coverage: { label: 'Fotos je Punkt' } },
  run: '{n, plural, =0 {Fotos deaktivieren} one {# Foto deaktivieren} other {# Fotos deaktivieren}}',
  disabled: { none: 'Bei dieser Überlappung ist kein Foto zu deaktivieren' },
  effect: {
    noModel: 'Erstellen Sie zuerst das Sparse-Modell: Die Fotos, die es platziert, werden reduziert.',
    visibility:
      '{points, plural, one {# Verknüpfungspunkt steht} other {# Verknüpfungspunkte stehen}} für die Oberfläche; ein Foto sieht einen, der in seinem Bild liegt und höchstens {angle, number}° von der Richtung abweicht, aus der die eigenen Fotos des Punkts ihn sehen.',
    counting: 'Wird gezählt…',
    allNeeded:
      'Jedes der {enabled, plural, one {# aktivierten Fotos} other {# aktivierten Fotos}} wird für {coverage, plural, one {# Foto} other {# Fotos}} je Punkt gebraucht: Keines wird deaktiviert.{already}',
    keeps:
      'Behält {kept, number} der {enabled, plural, one {# aktivierten Fotos} other {# aktivierten Fotos}}, sodass jeder Punkt in mindestens {coverage, plural, one {# Foto} other {# Fotos}} bleibt (oder allen, die ihn sehen); {off, plural, one {# Foto wird} other {# Fotos werden}} deaktiviert.{already}',
    already:
      ' {n, plural, one {Das # bereits deaktivierte Foto bleibt} other {Die # bereits deaktivierten Fotos bleiben}} deaktiviert.',
  },
}
