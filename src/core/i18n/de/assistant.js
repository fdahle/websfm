// Der Assistent: Chat-Fenster (components/layout/AssistantPanel.vue), sein Reiter in den
// Einstellungen (components/modals/app/AssistantSettings.vue) und die Zeilen seiner
// Nachschlagen im Chat (core/assistant/tools.js). en/assistant.js ist die Referenz.
export default {
  title: 'Assistent',
  open: 'Den Assistenten öffnen',
  tool: {
    readLog: '{n, plural, one {# Protokollzeile gelesen} other {# Protokollzeilen gelesen}}',
    summary: 'Projektübersicht gelesen',
    searchHelp: 'In der Hilfe nach „{query}“ gesucht',
    readHelp: 'Hilfe gelesen: {title}',
    readMethods: 'Methoden gelesen: {title}',
    readTuning: 'Interne Tuning-Werte gelesen',
    failed: 'Ein Nachschlagen ist fehlgeschlagen ({tool})',
  },
  model: {
    opus: 'Die besten Erklärungen; kostet am meisten pro Frage.',
    sonnet: 'Fast so gut, schneller und günstiger.',
    haiku: 'Am schnellsten und günstigsten; für einfache Fragen.',
  },
  panel: {
    close: 'Den Assistenten schließen',
    newChat: 'Neuer Chat',
    newChatTitle: 'Neu beginnen: der Assistent vergisst dieses Gespräch',
    newChatEmpty: 'Noch nichts zu löschen',
    placeholder: 'Fragen Sie zu Ihrem Projekt, einem Lauf oder einer Einstellung…',
    send: 'Senden',
    sendTitle: 'Die Frage senden (Enter; Umschalt+Enter für eine neue Zeile)',
    sendNeedsText: 'Erst eine Frage eingeben',
    stop: 'Stopp',
    stopTitle: 'Die Antwort abbrechen',
    you: 'Sie',
    disclaimer: 'Antworten können falsch sein: prüfen Sie sie mit dem Leitfaden und dem Qualitätsbericht.',
    empty:
      'Fragen Sie zu Ihrem Projekt, einem Lauf, einer Warnung im Protokoll oder einer Einstellung. Der Assistent ' +
      'liest das Protokoll, die Projektübersicht und die Hilfe; ändern kann er nichts.',
    suggestion: {
      lastRun: 'Ist mein letzter Lauf gut gegangen?',
      warnings: 'Was bedeuten die Warnungen im Protokoll?',
      settings: 'Welche Einstellungen passen zu diesem Projekt?',
    },
    thinking: 'Denkt nach…',
    stopped: 'Abgebrochen.',
    declined: 'Das Modell hat die Antwort abgelehnt. Fragen Sie anders.',
    maxSteps:
      'Der Assistent hat nach viel Lesen ohne Antwort aufgehört. Bitten Sie ihn weiterzumachen, oder fragen Sie enger.',
    maxTokens: 'Die Antwort wurde an ihrer Längengrenze abgeschnitten.',
    fallback: 'Beantwortet von {model}: das gewählte Modell hat abgelehnt.',
    retry: 'Erneut fragen',
    projectChanged: 'Ein anderes Projekt wurde geöffnet: dies ist ein neuer Chat.',
    off: {
      title: 'Der Assistent ist aus',
      body:
        'Er beantwortet Fragen zu Ihrem Projekt und zu WebSfM in einem Chat, mit Ihrem eigenen API-Schlüssel eines ' +
        'KI-Anbieters. Schalten Sie ihn unter <strong>Einstellungen ▸ Assistent</strong> ein.',
      open: 'Einstellungen öffnen',
    },
    noKey: 'Tragen Sie Ihren API-Schlüssel von {provider} unter <strong>Einstellungen ▸ Assistent</strong> ein.',
  },
  error: {
    key: 'Der API-Schlüssel wurde nicht angenommen. Prüfen Sie ihn unter Einstellungen ▸ Assistent.',
    permission:
      'Dieser API-Schlüssel darf {model} nicht nutzen. Wählen Sie unter Einstellungen ▸ Assistent ein anderes Modell, oder prüfen Sie den Workspace des Schlüssels.',
    rate: 'Gerade zu viele Anfragen: warten Sie eine Minute und fragen Sie erneut.',
    busy: 'Das Modell ist gerade überlastet: fragen Sie gleich noch einmal.',
    offline: '{provider} ist nicht erreichbar: prüfen Sie Ihre Verbindung.',
    request: 'Die Anfrage wurde abgelehnt: {detail}',
    other: 'Die Anfrage ist fehlgeschlagen: {detail}',
  },
  settings: {
    tab: 'Assistent',
    group: {
      assistant: 'Assistent',
      sent: 'Was gesendet wird',
    },
    enable: {
      label: 'Assistent',
      desc:
        'Ein Chat, der Fragen zu Ihrem Projekt und zu WebSfM beantwortet (Weiteres ▸ Assistent). Aus, bis Sie ihn ' +
        'einschalten.',
      needsKey: 'Erst einen API-Schlüssel speichern',
    },
    provider: {
      label: 'Anbieter',
      desc: 'Die Firma, deren Modelle antworten. Jeder Anbieter hat seinen eigenen API-Schlüssel, getrennt gespeichert.',
    },
    key: {
      label: 'API-Schlüssel von {provider}',
      desc:
        'Erstellen Sie einen auf {site}. {provider} berechnet Ihnen, was der Assistent verbraucht. ' +
        'Der Schlüssel bleibt in diesem Browser: nie in einem Projekt, einem Export der Einstellungen oder einem ' +
        'Fehlerbericht.',
      save: 'Speichern',
      saveNeedsKey: 'Erst einen Schlüssel einfügen',
      forget: 'Schlüssel vergessen',
      forgetNone: 'Kein Schlüssel gespeichert',
      saved: 'Gespeichert: {masked}',
      none: 'Kein Schlüssel gespeichert',
      create: 'Schlüssel erstellen',
    },
    model: {
      label: 'Modell',
      desc: 'Das Modell, das antwortet.',
    },
    sent: {
      intro:
        'Jede Frage geht von diesem Browser direkt an {provider}; WebSfM hat keinen Server dazwischen. Für die ' +
        'Antwort kann der Assistent senden:',
      question: 'Ihre Fragen und das bisherige Gespräch;',
      log: 'Zeilen des Protokolls, die Fotos, Produkte und Passpunkte nennen und Koordinaten enthalten können;',
      summary: 'die Projektübersicht: Anzahlen, Einstellungen, Genauigkeitswerte und die Fotos, die sie hervorhebt;',
      help: 'die Hilfe- und Methodentexte von WebSfM und seine internen Tuning-Werte mit denen, die Sie geändert haben (Debug ▸ Flags).',
      never: 'Nie Fotos, Punktwolken, Meshes, Raster oder andere Dateien.',
      privacy: 'Für das Gesendete gilt die <privacy>Datenschutzerklärung</privacy> von {provider}.',
    },
  },
}
