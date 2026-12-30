// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The assistant: its chat panel (components/layout/AssistantPanel.vue, Other ▸ Panels ▸
// Assistant), its tab in Settings (components/modals/app/SettingsModal.vue) and the
// lines its look-ups show in the chat (core/assistant/tools.js).
export default {
  title: 'Assistant',
  open: 'Open the assistant',
  // A look-up the model made, as one line in its answer: what it read, so the user
  // sees what was sent.
  tool: {
    readLog: '{n, plural, one {Read # log line} other {Read # log lines}}',
    summary: 'Read the project summary',
    searchHelp: 'Searched the help for “{query}”',
    readHelp: 'Read the help: {title}',
    readMethods: 'Read the methods: {title}',
    readTuning: 'Read the internal tuning values',
    readSettings: 'Read the settings: {title}',
    listSettings: 'Listed the dialogs with settings',
    readPhotos: '{n, plural, one {Read # photo row} other {Read # photo rows}}',
    readSensors: '{n, plural, one {Read # sensor row} other {Read # sensor rows}}',
    readGcps: '{n, plural, one {Read # GCP row} other {Read # GCP rows}}',
    consoleHelp: 'Read the console’s command list',
    consoleHelpTopic: 'Read the console’s help on “{topic}”',
    systemInfo: 'Read the system info',
    failed: 'A look-up failed ({tool})',
    proposalRefused: 'A proposed command was not valid',
    suggestionRefused: 'Suggested settings were not valid',
  },
  // A console command the assistant proposes, as a card in its answer.
  proposal: {
    title: 'Proposed command',
    run: 'Run',
    runTitle: 'Run it, as if you had typed it in the console; the assistant reads how it went',
    dismiss: 'Dismiss',
    dismissTitle: 'Leave it; the assistant hears so and goes on',
    ran: 'Ran in the console: its result is in the log.',
    running: 'Running…',
    done: 'Done in {seconds, number} s.',
    failed: 'Did not finish: {reason}',
    stopped: 'Stopped.',
    dismissed: 'Dismissed.',
    void: 'Not run: the answer did not finish.',
    confirmTitle: 'Run a command that removes something?',
    confirmMessage: 'The assistant proposes “{command}”, which removes something from the project. Run it?',
    confirmOverwriteTitle: 'Run a command that writes over a value?',
    confirmOverwriteMessage:
      'The assistant proposes “{command}”, which replaces a value set in the project or a tuning value, and no command brings the old one back. Run it?',
  },
  // A processing dialog's Suggest… (beside Presets ▾) and the card of settings it suggests.
  suggest: {
    button: 'Suggest…',
    buttonTitle: 'Ask the assistant which settings suit this project. It fills in nothing until you apply them.',
    needSetup: 'Set up the assistant first: Settings ▸ Assistant',
    busy: 'The assistant is answering in the chat; wait for it',
    question: 'Suggest settings for {title} ({op}) for this project.',
    heading: 'Suggested settings for {title}',
    apply: 'Apply',
    applyTitle: 'Fill the ticked settings into the dialog. Nothing runs until you press its Run.',
    discard: 'Discard',
    discardTitle: 'Keep the dialog as it is; the assistant hears so with your next question',
    applied: '{n, plural, one {# setting filled into the dialog.} other {# settings filled into the dialog.}}',
    discarded: 'Discarded.',
    void: 'Not applied: the answer did not finish.',
    done: 'Already applied or discarded',
    openFirst: 'Open {title} to apply them',
    noneTicked: 'Tick a setting to apply',
    again: 'Ask again',
    againTitle: 'Ask for new suggestions, for the settings the dialog holds now',
    inChat: 'The conversation goes on in the chat (Other ▸ Assistant).',
    auto: 'Auto',
    on: 'On',
    off: 'Off',
  },
  // A provider's name in the list, when it is not a company's name.
  provider: {
    custom: 'Other (OpenAI-compatible)',
  },
  model: {
    opus: 'The best explanations; costs the most per question.',
    sonnet: 'Nearly as good, faster, and costs less.',
    haiku: 'Fastest and cheapest; for simple questions.',
  },
  panel: {
    close: 'Close the assistant',
    model: 'Model',
    modelTitle: 'The model that answers: {model}. A change applies from the next question; the conversation goes on.',
    newChat: 'New chat',
    newChatTitle: 'Start over: the assistant forgets this conversation',
    newChatEmpty: 'Nothing to clear yet',
    placeholder: 'Ask about your project, a run or a setting…',
    send: 'Send',
    sendTitle: 'Send the question (Enter; Shift+Enter for a new line)',
    sendNeedsText: 'Type a question first',
    stop: 'Stop',
    stopTitle: 'Stop the answer',
    you: 'You',
    disclaimer: 'Answers can be wrong: check them against the Guide and the Quality Report.',
    empty:
      'Ask about your project, a run, a warning in the log or a setting. The assistant reads the log, the ' +
      'project’s figures and the help. It changes nothing itself: a command it proposes runs only when you click Run.',
    suggestion: {
      lastRun: 'Did my last run go well?',
      warnings: 'What do the warnings in the log mean?',
      settings: 'Which settings suit this project?',
    },
    thinking: 'Thinking…',
    stopped: 'Stopped.',
    declined: 'The model declined to answer this. Try asking another way.',
    maxSteps:
      'The assistant stopped after reading a lot without answering. Ask it to go on, or ask a narrower question.',
    maxTokens: 'The answer was cut off at its length limit.',
    fallback: 'Answered by {model}: the chosen model declined.',
    retry: 'Ask again',
    projectChanged: 'Another project was opened: this is a new chat.',
    off: {
      title: 'The assistant is off',
      body:
        'It answers questions about your project and WebSfM in a chat, with your own API key from an AI ' +
        'provider. Turn it on in <strong>Settings ▸ Assistant</strong>.',
      open: 'Open Settings',
    },
    // On, but not set up yet (composables/useAssistant.js setupNeed).
    need: {
      key: 'Add the API key of an AI provider in <strong>Settings ▸ Assistant</strong>.',
      model: 'Add a model for the chat in <strong>Settings ▸ Assistant</strong>.',
    },
  },
  error: {
    key: 'The {provider} API key was not accepted. Check it in Settings ▸ Assistant.',
    permission: 'This API key may not use {model}. Choose another model beside Send, or check the key’s workspace.',
    rate: 'Too many requests for now: wait a minute and ask again.',
    busy: 'The model is overloaded right now: ask again in a moment.',
    offline: '{provider} could not be reached: check your connection.',
    offlineCustom:
      'The server at {url} could not be reached. Check the address, that the server runs, and that it allows ' +
      'requests from this page (CORS).',
    request: 'The request was refused: {detail}',
    other: 'The request failed: {detail}',
  },
  settings: {
    tab: 'Assistant',
    group: {
      assistant: 'Assistant',
      providers: 'Providers',
      sent: 'What is sent',
    },
    enable: {
      label: 'Assistant',
      desc:
        'A chat that answers questions about your project and WebSfM (Other ▸ Assistant). Off until you turn ' +
        'it on; nothing is sent while it is off.',
    },
    offReason: 'Turn the assistant on first',
    providers:
      'Add a key for each provider whose models you want to use; the model menu beside the chat’s Send picks the ' +
      'model, and with it the provider, for each question. OpenRouter offers many companies’ models with one key; Other takes any ' +
      'server with an OpenAI-compatible API, such as Ollama or LM Studio on this computer.',
    // A provider's row while it is closed.
    status: {
      noKey: 'No key',
      noServer: 'No server address',
      noModel: 'No model for the chat yet',
      ready: 'Key saved: {masked}',
      server: 'Server: {url}',
    },
    setUp: 'Set up',
    edit: 'Edit',
    close: 'Close',
    endpoint: {
      label: 'Server address',
      desc:
        'The base URL of the API, ending before /chat/completions. The server must allow requests from this ' +
        'page (CORS; for Ollama, set OLLAMA_ORIGINS). Another server forgets the key saved for this one.',
      placeholder: 'http://localhost:11434/v1',
    },
    key: {
      label: 'API key',
      desc:
        'Create one at {site}. {provider} bills you for what the assistant uses. The key stays in this browser: ' +
        'never in a project, a settings export or a bug report.',
      save: 'Save',
      saveNeedsKey: 'Paste a key first',
      forget: 'Forget key',
      forgetNone: 'No key is saved',
      saved: 'Saved: {masked}',
      create: 'Create a key',
      descCustom:
        'Only if the server asks for one; a server on this computer usually does not. The key stays in this ' +
        'browser: never in a project, a settings export or a bug report.',
    },
    model: {
      label: 'Models',
      desc: 'The chat’s model menu offers each of these:',
      descList:
        'The models the chat’s model menu offers: add one from {provider}’s list, or type its name. It must take ' +
        'tool calls, as the assistant reads through them. Larger models explain better and cost more.',
      descListCustom:
        'The models the chat’s model menu offers: add one from the server’s list, or type its name. It must take ' +
        'tool calls, as the assistant reads through them; a small model may answer poorly.',
      none: 'None yet: add one below.',
      add: 'Add',
      addNeedsModel: 'Choose or type a model first',
      remove: 'Remove {model} from the chat’s list',
      placeholder: 'Choose or type a model',
      loading: 'Loading the list of models…',
      listed:
        '{n, plural, =0 {The list holds no model that can chat.} one {# model in the list.} other {# models in the list.}}',
      listFailed: 'The list could not be loaded: {error}',
      needs: {
        key: 'Save an API key first to load the list of models',
        endpoint: 'Enter the server address first to load the list of models',
      },
      reload: 'Reload list',
      reloadTitle: 'Ask the provider again which models your key may use',
    },
    sent: {
      intro:
        'Each question goes from this browser straight to the provider of the model chosen in the chat, or to the ' +
        'server you named; WebSfM has no server in between. To answer, the assistant may send:',
      question: 'your questions and the conversation so far;',
      log: 'lines of the log, which can name photos, products and GCPs, and hold coordinates;',
      summary: 'the project summary: counts, settings, accuracy figures and the photos it flags;',
      tables:
        'tables of the photos, sensors and GCPs: names, sizes, counts, calibration and residuals, whether a photo has GPS (not its position);',
      settings: 'the settings of a dialog and those its last run in this project used;',
      system: 'this computer’s system info: browser, system, GPU, cores, memory and storage;',
      help: 'WebSfM’s help and methods text, and its internal tuning values with those you changed (Debug ▸ Flags).',
      never: 'Never photos, point clouds, meshes, rasters or other files.',
      privacy: '{provider}’s <privacy>privacy policy</privacy> applies to what is sent to it.',
      customTerms: 'The terms of whoever runs that server apply to what is sent.',
    },
  },
}
