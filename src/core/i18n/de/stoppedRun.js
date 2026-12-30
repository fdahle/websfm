// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  stage: '{stage, select, detect {Feature-Erkennung} match {Matching} depth {Tiefenkarten} other {{stage}}}',
  summary:
    'Der Lauf „{label}“ wurde{where, select, first { bei {n, number} von {total, number}} later { bei {n, number} von {total, number} in einem späteren Schritt} saved { nach dem Speichern aller {total, number}, in einem späteren Schritt} other {}} angehalten{hasAgo, select, yes {, vor {ago}} other {}}.',
  ago: {
    lessMin: 'weniger als einer Minute',
    min: '{min} min',
    h: '{h} h',
    hMin: '{h} h {min} min',
    days: '{d} Tagen',
  },
  title: 'Den angehaltenen Lauf fortsetzen?',
  message:
    '{what} Er wurde nicht beendet: Er wurde abgebrochen, oder der Tab, in dem er lief, wurde geschlossen. Dort fortsetzen, wo er angehalten wurde, oder das Gespeicherte verwerfen und später neu beginnen?',
  continue: 'Fortsetzen',
  discard: 'Verwerfen',
}
