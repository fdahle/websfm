// Der Assistent: Chat-Fenster (components/layout/AssistantPanel.vue), sein Reiter in den
// Einstellungen (components/modals/app/SettingsModal.vue) und die Zeilen seiner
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
  provider: {
    custom: 'Andere (OpenAI-kompatibel)',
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
    need: {
      key: 'Tragen Sie Ihren API-Schlüssel von {provider} unter <strong>Einstellungen ▸ Assistent</strong> ein.',
      model: 'Wählen Sie unter <strong>Einstellungen ▸ Assistent</strong> ein Modell.',
      endpoint: 'Tragen Sie unter <strong>Einstellungen ▸ Assistent</strong> die Adresse Ihres Servers ein.',
    },
  },
  error: {
    key: 'Der API-Schlüssel wurde nicht angenommen. Prüfen Sie ihn unter Einstellungen ▸ Assistent.',
    permission:
      'Dieser API-Schlüssel darf {model} nicht nutzen. Wählen Sie unter Einstellungen ▸ Assistent ein anderes Modell, oder prüfen Sie den Workspace des Schlüssels.',
    rate: 'Gerade zu viele Anfragen: warten Sie eine Minute und fragen Sie erneut.',
    busy: 'Das Modell ist gerade überlastet: fragen Sie gleich noch einmal.',
    offline: '{provider} ist nicht erreichbar: prüfen Sie Ihre Verbindung.',
    offlineCustom:
      'Der Server unter {url} ist nicht erreichbar. Prüfen Sie die Adresse, ob der Server läuft und ob er ' +
      'Anfragen von dieser Seite erlaubt (CORS).',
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
        'einschalten; solange er aus ist, wird nichts gesendet.',
    },
    offReason: 'Schalten Sie den Assistenten zuerst ein',
    provider: {
      label: 'Anbieter',
      desc:
        'Wer das Modell betreibt, das antwortet. Jeder hat seinen eigenen API-Schlüssel, getrennt gespeichert. ' +
        'OpenRouter bietet die Modelle vieler Firmen mit einem Schlüssel; Andere nimmt jeden Server mit einer ' +
        'OpenAI-kompatiblen API, etwa Ollama oder LM Studio auf diesem Rechner.',
    },
    endpoint: {
      label: 'Serveradresse',
      desc:
        'Die Basis-URL der API, ohne /chat/completions. Der Server muss Anfragen von dieser Seite erlauben ' +
        '(CORS; bei Ollama OLLAMA_ORIGINS setzen).',
      placeholder: 'http://localhost:11434/v1',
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
      labelCustom: 'API-Schlüssel',
      descCustom:
        'Nur, wenn der Server einen verlangt; ein Server auf diesem Rechner meist nicht. Der Schlüssel bleibt in ' +
        'diesem Browser: nie in einem Projekt, einem Export der Einstellungen oder einem Fehlerbericht.',
    },
    model: {
      label: 'Modell',
      desc: 'Das Modell, das antwortet.',
      descList:
        'Das Modell, das antwortet: wählen Sie eines aus der Liste von {provider} oder tippen Sie seinen Namen. ' +
        'Es muss Tool-Aufrufe können, denn über sie liest der Assistent. Größere Modelle erklären besser und ' +
        'kosten mehr.',
      descListCustom:
        'Das Modell, das antwortet: wählen Sie eines aus der Liste des Servers oder tippen Sie seinen Namen. ' +
        'Es muss Tool-Aufrufe können, denn über sie liest der Assistent; ein kleines Modell antwortet oft schwach.',
      placeholder: 'Modell wählen oder eintippen',
      loading: 'Die Liste der Modelle wird geladen…',
      listed:
        '{n, plural, =0 {Die Liste enthält kein Modell, das chatten kann.} one {# Modell in der Liste.} other {# Modelle in der Liste.}}',
      listFailed: 'Die Liste konnte nicht geladen werden: {error}',
      needs: {
        key: 'Erst einen API-Schlüssel speichern, um die Liste der Modelle zu laden',
        endpoint: 'Erst die Serveradresse eintragen, um die Liste der Modelle zu laden',
      },
      reload: 'Liste neu laden',
      reloadTitle: 'Den Anbieter erneut fragen, welche Modelle Ihr Schlüssel nutzen darf',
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
      introCustom:
        'Jede Frage geht von diesem Browser direkt an den Server unter {url}; WebSfM hat keinen Server ' +
        'dazwischen. Für die Antwort kann der Assistent senden:',
      customTerms: 'Für das Gesendete gelten die Bedingungen dessen, der diesen Server betreibt.',
    },
  },
}
