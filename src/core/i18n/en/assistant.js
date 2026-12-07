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
    failed: 'A look-up failed ({tool})',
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
      'project summary and the help; it cannot change anything.',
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
      key: 'Add your {provider} API key in <strong>Settings ▸ Assistant</strong>.',
      model: 'Choose a model in <strong>Settings ▸ Assistant</strong>.',
      endpoint: 'Enter the address of your server in <strong>Settings ▸ Assistant</strong>.',
    },
  },
  error: {
    key: 'The API key was not accepted. Check it in Settings ▸ Assistant.',
    permission:
      'This API key may not use {model}. Choose another model in Settings ▸ Assistant, or check the key’s workspace.',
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
      sent: 'What is sent',
    },
    enable: {
      label: 'Assistant',
      desc:
        'A chat that answers questions about your project and WebSfM (Other ▸ Assistant). Off until you turn ' +
        'it on; nothing is sent while it is off.',
    },
    offReason: 'Turn the assistant on first',
    provider: {
      label: 'Provider',
      desc:
        'Who runs the model that answers. Each has its own API key, kept separately. OpenRouter offers many ' +
        'companies’ models with one key; Other takes any server with an OpenAI-compatible API, such as Ollama or ' +
        'LM Studio on this computer.',
    },
    endpoint: {
      label: 'Server address',
      desc:
        'The base URL of the API, ending before /chat/completions. The server must allow requests from this ' +
        'page (CORS; for Ollama, set OLLAMA_ORIGINS).',
      placeholder: 'http://localhost:11434/v1',
    },
    key: {
      label: '{provider} API key',
      desc:
        'Create one at {site}. {provider} bills you for what the assistant uses. The key stays in this browser: ' +
        'never in a project, a settings export or a bug report.',
      save: 'Save',
      saveNeedsKey: 'Paste a key first',
      forget: 'Forget key',
      forgetNone: 'No key is saved',
      saved: 'Saved: {masked}',
      none: 'No key saved',
      create: 'Create a key',
      labelCustom: 'API key',
      descCustom:
        'Only if the server asks for one; a server on this computer usually does not. The key stays in this ' +
        'browser: never in a project, a settings export or a bug report.',
    },
    model: {
      label: 'Model',
      desc: 'The model that answers.',
      descList:
        'The model that answers: pick one from {provider}’s list, or type its name. It must take tool calls, ' +
        'as the assistant reads through them. Larger models explain better and cost more.',
      descListCustom:
        'The model that answers: pick one from the server’s list, or type its name. It must take tool calls, ' +
        'as the assistant reads through them; a small model may answer poorly.',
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
        'Each question goes from this browser straight to {provider}; WebSfM has no server in between. To answer, ' +
        'the assistant may send:',
      question: 'your questions and the conversation so far;',
      log: 'lines of the log, which can name photos, products and control points, and hold coordinates;',
      summary: 'the project summary: counts, settings, accuracy figures and the photos it flags;',
      help: 'WebSfM’s help and methods text, and its internal tuning values with those you changed (Debug ▸ Flags).',
      never: 'Never photos, point clouds, meshes, rasters or other files.',
      privacy: '{provider}’s <privacy>privacy policy</privacy> applies to what is sent.',
      introCustom:
        'Each question goes from this browser straight to the server at {url}; WebSfM has no server in ' +
        'between. To answer, the assistant may send:',
      customTerms: 'The terms of whoever runs that server apply to what is sent.',
    },
  },
}
