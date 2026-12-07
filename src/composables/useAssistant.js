// The assistant (Other ▸ Panels ▸ Assistant; Settings ▸ Assistant): a chat that answers
// questions about the open project and WebSfM, with the user's own API key of an AI
// provider (core/assistant/providers/). Off until the user turns it on and saves a key;
// nothing is sent before.
//
// The turn itself is core/assistant/conversation.js; this module holds the settings, the
// chat, the provider's SDK client (loaded on the first question, so it stays out of the
// app's entry chunk) and the sources the tools read: the console's lines, the project
// summary (Other ▸ Project Summary), the help, the methods document and the internal
// tuning values (Debug ▸ Flags). The requests go from this browser
// straight to the provider's API; WebSfM has no server in between.
//
// The keys live in this browser's localStorage only, one per provider ('machine' in
// core/preferences.js: never exported with the settings, never in a project or a bug
// report). A page that can run script can read them; that is the cost of having no
// server, and the reason the answers are rendered by core/assistant/answerMarkdown.js,
// which lets no markup through.
import { ref, computed, shallowRef, watch } from 'vue'
import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ASSISTANT_DEFAULTS } from '../core/defaults.user.js'
import { assistantProvider, assistantModel } from '../core/assistant/providers/index.js'
import { systemPrompt } from '../core/assistant/prompt.js'
import { runTurn } from '../core/assistant/conversation.js'
import { getAllGuideDocs } from '../core/help/guide.js'
import { getAllGlossaryEntries } from '../core/help/glossary.js'
import { methodSections } from '../core/assistant/methods.js'
import { parseTuningHelp } from '../core/tuningHelp.js'
import { tuningEntries, TUNING_GROUPS } from '../core/help/consoleSettings.js'
import { tuningOverrides } from '../stores/tuningOverrides.js'
import { msg } from '../core/i18n/index.js'
import { useLog } from './useLog.js'
import { useI18n } from './useI18n.js'
import { useQualityReport } from './useQualityReport.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'

// Each provider's SDK, loaded on its first question. Written out one by one: the bundler
// makes a chunk only of an import it can read.
const SDK_LOADERS = {
  anthropic: () => import('@anthropic-ai/sdk'),
}

// The longer texts the assistant reads, loaded with its first question like the SDK:
// docs/METHODS.md in sections, docs/terms.md for its system prompt, tuning.js for the help
// of the internal values (as Debug ▸ Flags reads it).
let docsPromise = null
function loadDocs() {
  docsPromise ??= Promise.all([
    import('../../docs/METHODS.md?raw'),
    import('../../docs/terms.md?raw'),
    import('../core/tuning.js?raw'),
  ]).then(([methods, terms, tuning]) => ({
    methods: methodSections(methods.default),
    terms: terms.default,
    tuningHelp: parseTuningHelp(tuning.default),
  }))
  // A failed load is tried again with the next question.
  docsPromise.catch(() => (docsPromise = null))
  return docsPromise
}

const KEY_ENABLED = 'websfm.assistant.enabled'
const KEY_KEYS = 'websfm.assistant.keys' // { providerId: key }
const KEY_PROVIDER = 'websfm.assistant.provider'
const KEY_MODEL = 'websfm.assistant.model'
const KEY_OPEN = 'websfm.assistant.open'

function readKeys() {
  try {
    const v = JSON.parse(prefGet(KEY_KEYS) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

// One assistant for the whole app: the panel, Settings and the ribbon share it.
const keys = ref(readKeys())
const providerId = ref(assistantProvider(prefGet(KEY_PROVIDER) ?? ASSISTANT_DEFAULTS.provider).id)
const provider = computed(() => assistantProvider(providerId.value))
const apiKey = computed(() => keys.value[providerId.value] ?? '')
const enabled = ref(prefGet(KEY_ENABLED) === 'true' && !!apiKey.value)
const model = ref(assistantModel(provider.value, prefGet(KEY_MODEL) ?? ASSISTANT_DEFAULTS.model).id)
const open = ref(prefGet(KEY_OPEN) === 'true')
watch(open, (v) => prefSet(KEY_OPEN, v))
/** Whether the panel is open: the ribbon's toggle and App's layout read it. */
export const assistantOpen = open

// The chat as the panel shows it:
//   { role: 'notice', text: message }
//   { role: 'user', text }
//   { role: 'assistant', parts: [{ type: 'text', text } | { type: 'tool', label, isError }],
//     status: 'streaming' | 'done' | 'stopped' | 'error', note?, error?, question? }
// and the history the model is sent: whole, finished turns only (conversation.js), in the
// provider's format, so it starts over when the provider changes.
const items = ref([])
const history = shallowRef([])
const busy = ref(false)
let controller = null
let client = null
let clientFor = null // `${provider}:${key}` the client was made with
const sdks = {}
let wired = false

/** "sk-ant-…abcd": enough of a key to tell which one is saved. */
export function maskKey(key) {
  const k = String(key ?? '')
  return k.length > 12 ? `${k.slice(0, 7)}…${k.slice(-4)}` : '…'
}

async function getClient() {
  const p = provider.value
  sdks[p.id] ??= await SDK_LOADERS[p.id]()
  const want = `${p.id}:${apiKey.value}`
  if (!client || clientFor !== want) {
    client = p.createClient(sdks[p.id], apiKey.value)
    clientFor = want
  }
  return client
}

// An error as a message the user can act on, by the provider's reading of it.
function errorMessage(kind, err) {
  const p = provider.value
  if (kind === 'key') return msg('assistant.error.key')
  if (kind === 'permission') return msg('assistant.error.permission', { model: assistantModel(p, model.value).label })
  if (kind === 'rate') return msg('assistant.error.rate')
  if (kind === 'busy') return msg('assistant.error.busy')
  if (kind === 'offline') return msg('assistant.error.offline', { provider: p.label })
  if (kind === 'request') return msg('assistant.error.request', { detail: p.errorDetail(err) })
  return msg('assistant.error.other', { detail: p.errorDetail(err) })
}

export function useAssistant() {
  const { entries } = useLog()
  const { locale } = useI18n()
  const projects = useProjectsStore()

  // Another project: the chat was about the old one, so it starts over.
  if (!wired) {
    wired = true
    watch(
      () => projects.currentProjectId,
      (now, before) => {
        if (now === before || !items.value.length) return
        clearChat()
        items.value = [{ role: 'notice', text: msg('assistant.panel.projectChanged') }]
      },
    )
  }

  const hasKey = computed(() => !!apiKey.value)
  const ready = computed(() => enabled.value && hasKey.value)

  function setEnabled(on) {
    enabled.value = !!on && hasKey.value
    prefSet(KEY_ENABLED, enabled.value)
    if (!enabled.value) stop()
  }
  function writeKeys(next) {
    keys.value = next
    prefSet(KEY_KEYS, JSON.stringify(next))
  }
  function saveKey(key) {
    const k = String(key ?? '').trim()
    if (k) writeKeys({ ...keys.value, [providerId.value]: k })
  }
  function forgetKey() {
    stop()
    const { [providerId.value]: _gone, ...rest } = keys.value
    writeKeys(rest)
    client = null
    setEnabled(false)
  }
  function setProvider(id) {
    const p = assistantProvider(id)
    if (p.id === providerId.value) return
    clearChat()
    providerId.value = p.id
    prefSet(KEY_PROVIDER, p.id)
    setModel(model.value)
    // Its own key decides whether it can stay on.
    if (!hasKey.value) setEnabled(false)
  }
  function setModel(id) {
    model.value = assistantModel(provider.value, id).id
    prefSet(KEY_MODEL, model.value)
  }

  const sources = {
    log: () => entries.value,
    async summary() {
      if (!projects.currentProjectId) return 'No project is open.'
      return (await useQualityReport().computeDigest(projects.currentProjectName ?? 'untitled')).markdown
    },
    async help() {
      return { guide: getAllGuideDocs(), glossary: getAllGlossaryEntries(), methods: (await loadDocs()).methods }
    },
    async tuning() {
      const docs = await loadDocs()
      const overrides = Object.fromEntries(Object.keys(TUNING_GROUPS).map((g) => [g, tuningOverrides(g)]))
      return { entries: tuningEntries(), help: docs.tuningHelp, groups: TUNING_GROUPS, overrides }
    },
  }

  async function ask(question) {
    const q = String(question ?? '').trim()
    if (!q || busy.value || !ready.value) return
    const p = provider.value
    items.value = [
      ...items.value.filter((i) => i.role !== 'notice'),
      { role: 'user', text: q },
      { role: 'assistant', parts: [], status: 'streaming' },
    ]
    // The answer as the list holds it (reactive), so the panel redraws as it streams.
    const a = items.value[items.value.length - 1]
    busy.value = true
    controller = new AbortController()
    try {
      const [c, docs] = await Promise.all([getClient(), loadDocs()])
      const r = await runTurn({
        provider: p,
        client: c,
        model: model.value,
        system: systemPrompt({ lang: locale.value, terms: docs.terms }),
        history: history.value,
        question: q,
        sources,
        signal: controller.signal,
        onEvent(e) {
          if (e.type === 'text') {
            const last = a.parts[a.parts.length - 1]
            if (last?.type === 'text') last.text += e.text
            else a.parts.push({ type: 'text', text: e.text })
          } else if (e.type === 'tool') a.parts.push({ type: 'tool', label: e.label, isError: e.isError })
          else if (e.type === 'fallback') a.note = msg('assistant.panel.fallback', { model: e.to ?? '' })
        },
      })
      history.value = r.history
      a.status = 'done'
      if (r.stop === 'refusal') a.error = msg('assistant.panel.declined')
      else if (r.stop === 'max_steps') a.note = msg('assistant.panel.maxSteps')
      else if (r.stop === 'max_tokens') a.note = msg('assistant.panel.maxTokens')
    } catch (err) {
      const kind = controller?.signal.aborted ? 'abort' : p.errorKind(err, sdks[p.id])
      if (kind === 'abort') a.status = 'stopped'
      else {
        a.status = 'error'
        a.error = errorMessage(kind, err)
      }
      a.question = q
    } finally {
      busy.value = false
      controller = null
    }
  }

  function stop() {
    controller?.abort()
  }
  function clearChat() {
    stop()
    items.value = []
    history.value = []
  }
  // Ask a failed or stopped question again: the history never took it in (conversation.js).
  function retry(item) {
    if (!item?.question || busy.value) return
    const i = items.value.indexOf(item)
    if (i > 0) items.value = items.value.slice(0, i - 1)
    ask(item.question)
  }

  return {
    enabled,
    apiKey,
    hasKey,
    ready,
    provider,
    model,
    open,
    items,
    busy,
    setEnabled,
    saveKey,
    forgetKey,
    setProvider,
    setModel,
    ask,
    stop,
    clearChat,
    retry,
  }
}
