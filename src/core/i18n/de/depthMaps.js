// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tiefenkarten rechnen (components/modals/pipeline/DepthMapsModal.vue) und die Wirkung
// seiner Schritte (core/stepEffects/depthMaps.js).
export default {
  title: 'Tiefenkarten rechnen',
  run: 'Tiefenkarten rechnen',
  quality: {
    label: 'Qualität',
    low: { label: 'Niedrig', blurb: '⅛ Original · am schnellsten' },
    medium: { label: 'Mittel', blurb: '¼ Original · ausgewogen' },
    high: { label: 'Hoch', blurb: '½ Original · dichter, langsamer' },
    ultra: { label: 'Ultra', blurb: 'Volle Auflösung · am langsamsten' },
    overridden:
      'Überschrieben: Die Arbeitsauflösung ist unter Erweitert auf {px, number} px festgelegt. Wählen Sie eine Karte, um wieder die Qualität zu nutzen.',
    recommended: 'Empfohlen: {label} – {reason}',
  },
  step: {
    resolution: 'Arbeitsauflösung und Nachbarbilder',
    patchMatch: 'PatchMatch',
    speckle: 'Jede Tiefenkarte bereinigen',
    crossView: 'Zwischen Ansichten prüfen',
  },
  field: {
    maxDim: {
      label: 'Arbeitsauflösung festlegen',
      hint: 'Leer lassen, um sie aus der Qualität abzuleiten. Eine Speicherprüfung vorab fängt sehr große Werte ab.',
    },
    maxSources: {
      label: 'Nachbarbilder pro Bild',
      hint: 'Benachbarte Bilder, mit denen jedes Referenzbild verglichen wird (gewählt nach gemeinsamen Verknüpfungspunkten).',
    },
    bestK: {
      label: 'Gemittelte Nachbarbilder (best-K)',
      hint: 'Je Pixel die K am besten passenden Nachbarbilder mitteln. Leer = automatisch (≈ die Hälfte, 1–4).',
    },
    keepMaps: { label: 'Gültige Tiefenkarten behalten' },
    method: {
      label: 'Methode',
      hint: 'Full ist genauer und vollständiger; es dauert auf einer GPU etwa 2–3-mal so lange, ohne eine ein Vielfaches.',
      auto: 'Auto (Full mit GPU, Fast ohne)',
      full: 'Full (ACMH, planare Priors, geometrischer Durchgang)',
      fast: 'Fast (best-K, ein Durchgang)',
    },
    window: {
      label: 'Radius des Korrelationsfensters',
      hint: 'Halbe Größe des Korrelationsfensters (1–5 ⇒ 3×3…11×11). Größer hilft bei texturarmen Flächen.',
    },
    iterations: {
      label: 'Iterationen (je Ebene)',
      hint: 'Ausbreitungs- und Verfeinerungsdurchläufe auf der feinsten Pyramidenebene (gröbere Ebenen bekommen mehr).',
    },
    speckleFilter: {
      label: 'Speckle- / Medianfilter',
      hint: 'Bereinigt das Tiefenrauschen jedes Bildes (entfernt fliegende Pixel, glättet zum lokalen Median) vor der Fusion.',
    },
    filterRelTol: {
      label: 'Speckle-Toleranz',
      hint: 'Ein Pixel verwerfen, dessen Tiefe um mehr als diesen Wert vom Median seiner 3×3-Umgebung abweicht. Kleiner = strenger.',
    },
    geomConsistency: {
      label: 'Konsistenz zwischen Ansichten',
      hint: 'Behält nur Pixel, deren Tiefe andere Ansichten unabhängig bestätigen. Entfernt Himmel und Vegetation, die kein photometrischer Filter erkennt.',
    },
    maxGeomCost: {
      label: 'Übereinstimmungstoleranz',
      hint: 'Wie genau die eigene Tiefe einer anderen Ansicht zu diesem Pixel zurückführen muss. Kleiner = strenger.',
    },
    minConsistent: {
      label: 'Übereinstimmende Ansichten',
      hint: 'Mindestzahl anderer Ansichten, die übereinstimmen müssen. Leer = automatisch: 1 für Objektaufnahmen, 2 für Luftbild / Kartierung.',
    },
    minGeomAngleDeg: {
      label: 'Minimale Parallaxe',
      hint: 'Eine Ansicht zählt nur, wenn sie den Punkt unter mindestens diesem Winkel sieht. 0 schaltet ab.',
    },
    minNcc: {
      label: 'Minimale NCC',
      hint: 'Absolute photometrische Untergrenze je Pixel (0–1). Der Kostenfilter der dichten Punktwolke ist darüber nur eine lockere Absicherung.',
    },
  },
  keep: {
    off: 'Aus: Jede Tiefenkarte wird neu gerechnet.',
    none: 'Keine gespeicherte Tiefenkarte kann behalten werden (noch keine, oder ihre Kameras oder Einstellungen haben sich geändert): Alle {n, number} werden gerechnet.',
    all: '{n, plural, one {Die gespeicherte Tiefenkarte wird} other {Alle # gespeicherten Tiefenkarten werden}} behalten: Kameras und Einstellungen sind unverändert, also wird nichts gerechnet.',
    some:
      '{kept, number} von {n, plural, one {# Tiefenkarte} other {# Tiefenkarten}} werden behalten (Kamera und Einstellungen unverändert); ' +
      '{computed, plural, one {# Karte wird} other {# Karten werden}} gerechnet, und die Prüfung zwischen Ansichten läuft über alle.',
  },
  effect: {
    noModel: 'Zuerst das Sparse-Modell rechnen: Für jedes orientierte Bild wird eine Tiefenkarte gerechnet.',
    how: {
      fixed: 'hier festgelegt',
      ultra: '{label}: die Größe der Originale',
      fraction: '{label}: {fraction} des größten Originals, {px, number} px',
    },
    fraction: { low: '⅛', medium: '¼', high: '½' },
    bestK: 'die besten {k, number}',
    betterHalf: 'die bessere Hälfte davon (1–4)',
    resolution:
      '{n, plural, one {# Tiefenkarte} other {# Tiefenkarten}}, eine je orientiertem Bild, mit bis zu {px, number} px an der langen ' +
      'Seite ({how}). Jede wird mit bis zu {sources, plural, one {# Nachbarbild} other {# Nachbarbildern}} verglichen, die die meisten ' +
      'Verknüpfungspunkte teilen; je Pixel werden {k} gemittelt. Passt das nicht in das Speicherbudget (Einstellungen, Tab Rechnen), ' +
      'arbeitet der Lauf mit der größten Auflösung, die passt, und meldet das.',
    full: 'Methode Full{auto, select, yes { (auto, mit GPU)} other {}}: ACMH-Ansichtenauswahl, dann ein Durchgang mit planaren Priors über texturlose Flächen, dann einer, der jede Karte mit ihren Nachbarn in Einklang bringt.',
    fast: 'Methode Fast{auto, select, yes { (auto, ohne GPU)} other {}}: best-K-Ansichtenauswahl, ein Durchgang.',
    patchMatch:
      'Ein Korrelationsfenster von {d}×{d} px; {sweeps, plural, one {# Ausbreitungsdurchlauf} other {# Ausbreitungsdurchläufe}} auf der feinsten Ebene, ' +
      'mehr auf den gröberen. {method}',
    speckle: {
      on: 'Pixel, die mehr als {tol, number} % vom Median der Tiefe um sie herum abweichen, werden verworfen und die übrigen zu ihm geglättet, Karte für Karte.',
      off: 'Aus: Jede Tiefenkarte geht weiter, wie PatchMatch sie gelassen hat.',
    },
    autoViews: ' (auto für {scene, select, object {eine Objektaufnahme} other {ein Luftbild- / Kartierungsprojekt}})',
    angle: ', unter mindestens {deg, number}° gesehen,',
    twoPhoto: ' Wo nur zwei Fotos den Boden sehen, reicht das andere.',
    crossView: {
      on:
        'Ein Pixel bleibt nur, wenn mindestens {views, plural, one {# andere Ansicht{auto}} other {# andere Ansichten{auto}}} seine Tiefe auf ' +
        '{cost, number} px{angle} bestätigen und sein Match eine NCC von {ncc, number} oder mehr erreicht.{twoPhoto} Läuft, sobald alle Karten vorliegen.',
      off: 'Aus: Kein Pixel wird gegen andere Ansichten geprüft, sodass Sprenkel von Himmel und Vegetation in die dichte Punktwolke gelangen.',
    },
  },
  short: {
    noModel: 'kein Sparse-Modell',
    resolution: '{px, number} px · {sources, plural, one {# Ansicht} other {# Ansichten}}',
    patchMatch:
      '{d}×{d} · {sweeps, plural, one {# Durchlauf} other {# Durchläufe}} · {full, select, yes {Full} other {Fast}}',
    speckle: 'Median {tol, number} %',
    crossView: '≥ {views, plural, one {# Ansicht stimmt} other {# Ansichten stimmen}} zu',
  },
}
