// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Problem melden (components/modals/app/ReportProblemModal.vue). Der Bericht selbst bleibt
// auf Englisch (core/bugReport.js).
export default {
  title: 'Problem melden',
  describe: {
    label: 'Was ist passiert?',
    placeholder: 'Was Sie getan haben, was Sie erwartet haben und was stattdessen passiert ist.',
  },
  issues: {
    heading: 'Schon gemeldet?',
    lede:
      'Die offenen Issues auf GitHub, die mit Wörtern aus Ihrer Beschreibung zuerst. Ist eines Ihr Problem, ' +
      'ergänzen Sie es mit Ihrem Bericht, statt ein neues zu eröffnen.',
    loading: 'Die offenen Issues werden von GitHub geladen…',
    failed:
      'Die offenen Issues konnten nicht geladen werden: Sie sind vielleicht offline, oder GitHub ist ausgelastet.',
    retry: 'Erneut versuchen',
    openList: 'Liste der Issues öffnen',
    none: 'Es gibt keine offenen Issues.',
    count: '{n, plural, one {# offenes Issue} other {# offene Issues}}',
    matching: '{n, plural, =0 {keines teilt Ihre Wörter} one {# teilt Ihre Wörter} other {# teilen Ihre Wörter}}',
    comments: '{n, plural, one {# Kommentar} other {# Kommentare}}',
    number: '#{n}',
    openTitle: 'Issue #{n} auf GitHub lesen',
    add: 'Zu diesem Issue',
    addTitle: 'Den Bericht kopieren und Issue #{n} öffnen, um ihn dort als Kommentar einzufügen',
    privacy: 'Nur die Liste kommt von GitHub. Was Sie hier schreiben, bleibt in WebSfM, bis Sie es einfügen.',
  },
  include: {
    heading: 'Mitschicken',
    system: 'Systeminfo',
    systemHint: 'Browser, Betriebssystem, GPU, Arbeitsspeicher und Ablage. Nichts über Ihr Projekt.',
    log: 'Das Protokoll',
    logHint:
      '{n, plural, one {# Zeile} other {# Zeilen}} der Konsole, mit den Dateinamen und Einstellungen dieses Projekts.',
    logDetail: 'Mit Detailzeilen',
    summary: 'Projektübersicht',
    summaryHint: 'Die Zahlen des Qualitätsberichts, mit den Namen der schlechtesten Fotos.',
    summaryNeedsProject: 'Zuerst ein Projekt öffnen',
    summaryLoading: 'Die Projektübersicht wird erstellt…',
    summaryFailed: 'Die Projektübersicht konnte nicht erstellt werden: {error}',
  },
  preview: {
    heading: 'Vorschau',
    empty: 'Beschreiben Sie, was passiert ist, oder wählen Sie etwas zum Mitschicken.',
    logCut:
      'Das Protokoll ist auf seine letzten {kept, number} von {total, number} Zeilen gekürzt, damit es auf GitHub ' +
      'passt. Als Datei speichern behält alle.',
  },
  copy: 'Kopieren',
  copyTitle: 'Den Bericht kopieren, um ihn irgendwo einzufügen',
  copied: 'den Bericht',
  save: 'Als Datei speichern',
  saveTitle: 'Den Bericht als Textdatei speichern, mit dem ganzen Protokoll, zum Anhängen',
  newIssue: 'Neues Issue',
  newIssueTitle: 'Den Bericht kopieren und ein neues Issue auf GitHub öffnen, um ihn dort einzufügen',
  needsText: 'Beschreiben Sie, was passiert ist, oder wählen Sie etwas zum Mitschicken',
  pasteNow: 'Der Bericht ist kopiert. Fügen Sie ihn auf der Seite ein, die GitHub geöffnet hat.',
}
