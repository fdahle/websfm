// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Schrittweise Auswahl (en/gradualSelection.js ist die Referenz).
export default {
  title: 'Schrittweise Auswahl',
  source: '<strong>{name}</strong> · {n, plural, one {# Punkt} other {# Punkte}}',
  step: { select: 'Verknüpfungspunkte auswählen', refine: 'Löschen und neu ausgleichen' },
  field: {
    metric: {
      label: 'Kriterium',
      option: {
        error: 'Reprojektionsfehler',
        track: 'Track-Länge',
        angle: 'Größter Schnittwinkel',
      },
    },
    threshold: { label: 'Schwellenwert', aria: 'Schwellenwert der Auswahl' },
  },
  unit: { error: 'px RMS, darüber', track: 'Ansichten, darunter', angle: 'Grad, darunter' },
  warn:
    'Dies ersetzt das Haupt-Sparse-Modell nach erfolgreicher Bündelausgleichung. Tiefenkarten, berechnete ' +
    'dichte Punktwolke und Mesh, DEM, Orthofoto, Maßstab und Georeferenzierung müssen danach neu erstellt oder ' +
    'neu eingepasst werden. Abbrechen oder ein fehlgeschlagener Ausgleich behält das ursprüngliche Modell.',
  run: 'Auswahl löschen + ausgleichen',
  disabled: {
    measuring: 'Die Punkte werden noch vermessen',
    threshold: 'Geben Sie einen Schwellenwert von 0 oder mehr ein',
    none: 'Kein Punkt erfüllt diesen Schwellenwert',
    tooFew: 'Es blieben weniger als 6 Punkte: Erhöhen Sie den Schwellenwert',
  },
  effect: {
    computing: 'Punktstatistik wird berechnet…',
    selected: {
      error:
        '{n, plural, one {# Punkt mit einem Reprojektionsfehler über {t, number} px ist ausgewählt} other {# Punkte mit einem Reprojektionsfehler über {t, number} px sind ausgewählt}}; {rest, number} bleiben.',
      track:
        '{n, plural, one {# Punkt, der in weniger als {t, number} Ansichten liegt, ist ausgewählt} other {# Punkte, die in weniger als {t, number} Ansichten liegen, sind ausgewählt}}; {rest, number} bleiben.',
      angle:
        '{n, plural, one {# Punkt mit einem Schnittwinkel unter {t, number}° ist ausgewählt} other {# Punkte mit einem Schnittwinkel unter {t, number}° sind ausgewählt}}; {rest, number} bleiben.',
    },
    tooFew: 'Es blieben zu wenige Punkte: Senken Sie den Schwellenwert.',
    refine:
      'Die ausgewählten Punkte werden gelöscht und das Modell neu ausgeglichen; ein fehlgeschlagener Ausgleich behält das Original.',
  },
}
