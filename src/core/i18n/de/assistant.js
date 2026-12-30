// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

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
    readSettings: 'Einstellungen gelesen: {title}',
    listSettings: 'Dialoge mit Einstellungen aufgelistet',
    readPhotos: '{n, plural, one {# Fotozeile gelesen} other {# Fotozeilen gelesen}}',
    readSensors: '{n, plural, one {# Sensorzeile gelesen} other {# Sensorzeilen gelesen}}',
    readGcps: '{n, plural, one {# GCP-Zeile gelesen} other {# GCP-Zeilen gelesen}}',
    consoleHelp: 'Befehlsliste der Konsole gelesen',
    consoleHelpTopic: 'Konsolenhilfe zu „{topic}“ gelesen',
    systemInfo: 'Systeminformationen gelesen',
    failed: 'Ein Nachschlagen ist fehlgeschlagen ({tool})',
    proposalRefused: 'Ein vorgeschlagener Befehl war ungültig',
    suggestionRefused: 'Vorgeschlagene Einstellungen waren ungültig',
  },
  proposal: {
    title: 'Vorgeschlagener Befehl',
    run: 'Ausführen',
    runTitle: 'Ausführen, als hätten Sie ihn in der Konsole eingegeben; der Assistent liest, wie es lief',
    dismiss: 'Verwerfen',
    dismissTitle: 'Nicht ausführen; der Assistent erfährt es und macht weiter',
    ran: 'In der Konsole ausgeführt: das Ergebnis steht im Protokoll.',
    running: 'Läuft…',
    done: 'Fertig nach {seconds, number} s.',
    failed: 'Nicht fertig geworden: {reason}',
    stopped: 'Gestoppt.',
    dismissed: 'Verworfen.',
    void: 'Nicht ausgeführt: die Antwort wurde nicht fertig.',
    confirmTitle: 'Einen Befehl ausführen, der etwas entfernt?',
    confirmMessage: 'Der Assistent schlägt „{command}“ vor. Er entfernt etwas aus dem Projekt. Ausführen?',
    confirmOverwriteTitle: 'Einen Befehl ausführen, der einen Wert überschreibt?',
    confirmOverwriteMessage:
      'Der Assistent schlägt „{command}“ vor. Er ersetzt einen im Projekt gesetzten Wert oder einen Tuning-Wert, und kein Befehl holt den alten zurück. Ausführen?',
  },
  suggest: {
    button: 'Vorschlagen…',
    buttonTitle:
      'Den Assistenten fragen, welche Einstellungen zu diesem Projekt passen. Er trägt nichts ein, bevor Sie übernehmen.',
    needSetup: 'Richten Sie zuerst den Assistenten ein: Einstellungen ▸ Assistent',
    busy: 'Der Assistent antwortet gerade im Chat; warten Sie darauf',
    question: 'Schlage Einstellungen für {title} ({op}) für dieses Projekt vor.',
    heading: 'Vorgeschlagene Einstellungen für {title}',
    apply: 'Übernehmen',
    applyTitle:
      'Die angehakten Einstellungen in den Dialog eintragen. Es läuft nichts, bevor Sie dort auf Ausführen klicken.',
    discard: 'Verwerfen',
    discardTitle: 'Den Dialog lassen, wie er ist; der Assistent erfährt es mit Ihrer nächsten Frage',
    applied:
      '{n, plural, one {# Einstellung in den Dialog eingetragen.} other {# Einstellungen in den Dialog eingetragen.}}',
    discarded: 'Verworfen.',
    void: 'Nicht übernommen: die Antwort wurde nicht fertig.',
    done: 'Schon übernommen oder verworfen',
    openFirst: 'Öffnen Sie {title}, um sie zu übernehmen',
    noneTicked: 'Haken Sie eine Einstellung an',
    again: 'Erneut fragen',
    againTitle: 'Neue Vorschläge erfragen, für die Einstellungen, die der Dialog jetzt hat',
    inChat: 'Das Gespräch geht im Chat weiter (Weiteres ▸ Assistent).',
    auto: 'Auto',
    on: 'An',
    off: 'Aus',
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
    model: 'Modell',
    modelTitle: 'Das Modell, das antwortet: {model}. Ein Wechsel gilt ab der nächsten Frage; das Gespräch geht weiter.',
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
      'liest das Protokoll, die Werte des Projekts und die Hilfe. Selbst ändert er nichts: Ein Befehl, den er ' +
      'vorschlägt, läuft erst, wenn Sie auf Ausführen klicken.',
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
      key: 'Tragen Sie unter <strong>Einstellungen ▸ Assistent</strong> den API-Schlüssel eines KI-Anbieters ein.',
      model: 'Fügen Sie unter <strong>Einstellungen ▸ Assistent</strong> ein Modell für den Chat hinzu.',
    },
  },
  error: {
    key: 'Der API-Schlüssel von {provider} wurde nicht angenommen. Prüfen Sie ihn unter Einstellungen ▸ Assistent.',
    permission:
      'Dieser API-Schlüssel darf {model} nicht nutzen. Wählen Sie neben „Senden“ ein anderes Modell, oder prüfen Sie den Workspace des Schlüssels.',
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
      providers: 'Anbieter',
      sent: 'Was gesendet wird',
    },
    enable: {
      label: 'Assistent',
      desc:
        'Ein Chat, der Fragen zu Ihrem Projekt und zu WebSfM beantwortet (Weiteres ▸ Assistent). Aus, bis Sie ihn ' +
        'einschalten; solange er aus ist, wird nichts gesendet.',
    },
    offReason: 'Schalten Sie den Assistenten zuerst ein',
    providers:
      'Tragen Sie einen Schlüssel für jeden Anbieter ein, dessen Modelle Sie nutzen wollen; im Menü neben „Senden“ ' +
      'wählen Sie für jede Frage das Modell und damit den Anbieter. OpenRouter bietet die Modelle vieler Firmen mit einem ' +
      'Schlüssel; Andere nimmt jeden Server mit einer OpenAI-kompatiblen API, etwa Ollama oder LM Studio auf diesem ' +
      'Rechner.',
    status: {
      noKey: 'Kein Schlüssel',
      noServer: 'Keine Serveradresse',
      noModel: 'Noch kein Modell für den Chat',
      ready: 'Schlüssel gespeichert: {masked}',
      server: 'Server: {url}',
    },
    setUp: 'Einrichten',
    edit: 'Bearbeiten',
    close: 'Schließen',
    endpoint: {
      label: 'Serveradresse',
      desc:
        'Die Basis-URL der API, ohne /chat/completions. Der Server muss Anfragen von dieser Seite erlauben ' +
        '(CORS; bei Ollama OLLAMA_ORIGINS setzen). Ein anderer Server vergisst den für diesen gespeicherten Schlüssel.',
      placeholder: 'http://localhost:11434/v1',
    },
    key: {
      label: 'API-Schlüssel',
      desc:
        'Erstellen Sie einen auf {site}. {provider} berechnet Ihnen, was der Assistent verbraucht. ' +
        'Der Schlüssel bleibt in diesem Browser: nie in einem Projekt, einem Export der Einstellungen oder einem ' +
        'Fehlerbericht.',
      save: 'Speichern',
      saveNeedsKey: 'Erst einen Schlüssel einfügen',
      forget: 'Schlüssel vergessen',
      forgetNone: 'Kein Schlüssel gespeichert',
      saved: 'Gespeichert: {masked}',
      create: 'Schlüssel erstellen',
      descCustom:
        'Nur, wenn der Server einen verlangt; ein Server auf diesem Rechner meist nicht. Der Schlüssel bleibt in ' +
        'diesem Browser: nie in einem Projekt, einem Export der Einstellungen oder einem Fehlerbericht.',
    },
    model: {
      label: 'Modelle',
      desc: 'Im Modellmenü des Chats stehen diese zur Wahl:',
      descList:
        'Die Modelle, die im Modellmenü des Chats zur Wahl stehen: fügen Sie eines aus der Liste von {provider} hinzu oder ' +
        'tippen Sie seinen Namen. Es muss Tool-Aufrufe können, denn über sie liest der Assistent. Größere Modelle ' +
        'erklären besser und kosten mehr.',
      descListCustom:
        'Die Modelle, die im Modellmenü des Chats zur Wahl stehen: fügen Sie eines aus der Liste des Servers hinzu oder ' +
        'tippen Sie seinen Namen. Es muss Tool-Aufrufe können, denn über sie liest der Assistent; ein kleines ' +
        'Modell antwortet oft schwach.',
      none: 'Noch keines: fügen Sie unten eines hinzu.',
      add: 'Hinzufügen',
      addNeedsModel: 'Erst ein Modell wählen oder eintippen',
      remove: '{model} aus der Liste des Chats entfernen',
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
        'Jede Frage geht von diesem Browser direkt an den Anbieter des im Chat gewählten Modells oder an den ' +
        'Server, den Sie eingetragen haben; WebSfM hat keinen Server dazwischen. Für die Antwort kann der ' +
        'Assistent senden:',
      question: 'Ihre Fragen und das bisherige Gespräch;',
      log: 'Zeilen des Protokolls, die Fotos, Produkte und GCPs nennen und Koordinaten enthalten können;',
      summary: 'die Projektübersicht: Anzahlen, Einstellungen, Genauigkeitswerte und die Fotos, die sie hervorhebt;',
      tables:
        'Tabellen der Fotos, Sensoren und GCPs: Namen, Größen, Anzahlen, Kalibrierung und Residuen, ob ein Foto GPS hat (nicht seine Position);',
      settings: 'die Einstellungen eines Dialogs und die, mit denen sein letzter Lauf in diesem Projekt lief;',
      system: 'die Systeminformationen dieses Rechners: Browser, System, GPU, Kerne, Speicher und Ablage;',
      help: 'die Hilfe- und Methodentexte von WebSfM und seine internen Tuning-Werte mit denen, die Sie geändert haben (Debug ▸ Flags).',
      never: 'Nie Fotos, Punktwolken, Meshes, Raster oder andere Dateien.',
      privacy: 'Für das an {provider} Gesendete gilt dessen <privacy>Datenschutzerklärung</privacy>.',
      customTerms: 'Für das Gesendete gelten die Bedingungen dessen, der diesen Server betreibt.',
    },
  },
}
