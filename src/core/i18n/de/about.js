// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Über WebSfM (AboutModal.vue), sein Versionsblock (VersionsPanel.vue) und die Abzeichen
// neben dem Namen der App (BetaBadge.vue).
export default {
  title: 'Über WebSfM',
  tagline: 'Structure from Motion im Browser · v{version}',
  tab: {
    about: 'Über',
    credits: 'Danksagungen',
    references: 'Quellen',
    licenses: 'Lizenzen',
  },
  lede:
    'Eine vollständige Photogrammetrie-Pipeline — Detektion, Matching, Sparse-Modell und dichte Punktwolke, Mesh ' +
    'und Orthofotos —, die ganz in Ihrem Browser läuft. Kein Server, kein Upload: Ihre Bilder verlassen Ihren ' +
    'Rechner nie.',
  github: 'GitHub',
  reportBug: 'Problem melden',
  methods: 'Methoden',
  mitLicense: 'MIT-Lizenz',
  creditsLede: 'WebSfM baut auf Jahrzehnten offener Forschung und Software auf. Seine Methoden stützen sich auf:',
  referencesLede:
    'Die veröffentlichten Methoden, die WebSfM umsetzt, jede mit den Glossareinträgen, die erklären, wofür sie ' +
    'dient. Jeder Glossareintrag nennt sie unter Quellen; der Qualitätsbericht nennt die, die ein Projekt verwendet hat.',
  usedFor: 'Verwendet für:',
  licensesLede:
    'WebSfM steht unter der MIT-Lizenz. Es enthält die Software, Modelle und Daten unten, die andere gemacht ' +
    'haben und die ihre eigenen Lizenzen behalten. Alle in einer Datei:',
  noticesFailed: 'Die Liste konnte nicht geladen werden. Sie liegt der App als THIRD_PARTY_NOTICES.txt bei.',
  tryAgain: 'Erneut versuchen',
  loading: 'Wird geladen…',
  licenseText: '{n, plural, one {Lizenztext} other {Lizenztexte (#)}}',
  versions: {
    heading: 'Version',
    newest: 'WebSfM {version}, die neueste Version. Sie aktualisiert sich selbst, wenn eine neue Version erscheint.',
    pinned:
      'WebSfM {version}, fixiert: Sie bleibt genau so, wenn WebSfM aktualisiert wird, sodass sich ein Ergebnis ' +
      'mit derselben Version wieder erzeugen lässt.',
    pinThis: '{version} weiter verwenden',
    pinThisTitle:
      'Öffnet {version} unter einer eigenen Adresse, die sich nie ändert. Als Lesezeichen speichern, um bei {version} zu bleiben.',
    openNewest: 'Neueste Version öffnen',
    others: 'Andere Versionen:',
    shared:
      'Alle Versionen teilen Ihre Projekte. Eine Version öffnet kein Projekt, das eine neuere geöffnet hat: ' +
      'Speichern könnte dort verlieren, was die neuere hinzugefügt hat.',
  },
  pinnedNotice: {
    title: 'Eine neuere Version von WebSfM ist verfügbar',
    body:
      'Dies ist WebSfM {version}, unverändert unter einer eigenen Adresse aufbewahrt, damit sich ein Ergebnis ' +
      'wieder erzeugen lässt. Die neueste Version ist {latest}.',
    open: 'Neueste Version öffnen',
    close: 'Schließen',
    hide: 'Für {version} nicht mehr anzeigen',
  },
  badge: {
    beta: 'Beta',
    betaTitle:
      'WebSfM ist in der Beta: Funktionen und das Projektformat ändern sich noch zwischen Versionen. Bewahren Sie Ihre Ausgangsbilder auf.',
    pinned: 'Fixiert',
    pinnedTitle:
      'WebSfM {version}, fixiert: Sie bleibt so, wenn WebSfM aktualisiert wird. „Über WebSfM“ zeigt die anderen Versionen.',
    build: '{site, select, experimental {EXP} other {DEV}} {id}',
    buildTitle:
      'WebSfM {version} auf der {site, select, experimental {experimentellen} other {Entwicklungs}}seite, gebaut aus ' +
      'Commit {id}. Ein neueres Deployment zeigt hier nach dem Neuladen einen neueren Commit.',
  },
}
