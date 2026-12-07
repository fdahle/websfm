// The assistant: its chat panel (components/layout/AssistantPanel.vue, Other ▸ Panels ▸
// Assistant), its tab in Settings (components/modals/app/AssistantSettings.vue) and the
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
    noKey: 'Add your {provider} API key in <strong>Settings ▸ Assistant</strong>.',
  },
  error: {
    key: 'The API key was not accepted. Check it in Settings ▸ Assistant.',
    permission:
      'This API key may not use {model}. Choose another model in Settings ▸ Assistant, or check the key’s workspace.',
    rate: 'Too many requests for now: wait a minute and ask again.',
    busy: 'The model is overloaded right now: ask again in a moment.',
    offline: '{provider} could not be reached: check your connection.',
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
        'it on.',
      needsKey: 'Save an API key first',
    },
    provider: {
      label: 'Provider',
      desc: 'The company whose models answer. Each provider has its own API key, kept separately.',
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
    },
    model: {
      label: 'Model',
      desc: 'The model that answers.',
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
    },
  },
}
