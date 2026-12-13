// The assistant (Other ▸ Panels ▸ Assistant; Settings ▸ Assistant): a chat that answers
// questions about the open project and WebSfM, with the user's own API key of an AI
// provider (core/assistant/providers/), or a server they name. Off until the user turns
// it on and sets it up; nothing is sent before.
//
// The turn itself is core/assistant/conversation.js; this module holds the settings, the
// chat, the provider's SDK client (loaded on the first question, so it stays out of the
// app's entry chunk) and the sources the tools read: the console's lines, the project
// summary (Other ▸ Project Summary), the help, the methods document, the internal
// tuning values (Debug ▸ Flags), the dialogs' last-run settings, the tables of photos,
// sensors and GCPs (assistantProjectData.js) and System info. The requests go from this browser straight to the
// provider's API; WebSfM has no server in between.
//
// The keys live in this browser's localStorage only, one per provider ('machine' in
// core/preferences.js: never exported with the settings, never in a project or a bug
// report), as does the address of a server the user names. Every provider with a key is
// set up at once; the model, and with it the provider, is chosen in the chat's picker, and
// can change in the middle of a conversation (its history is neutral, conversation.js).
// The choice and the models added to the picker are 'portable'. A page that can run script can read the keys; that is
// the cost of having no server, and the reason the answers are rendered by
// core/assistant/answerMarkdown.js, which lets no markup through.
import { ref, computed, shallowRef, watch } from 'vue'
import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ASSISTANT_DEFAULTS } from '../core/defaults.user.js'
import {
  PROVIDERS,
  assistantProvider,
  modelChoices,
  pickChoice,
  providerConfigured,
  sameServer,
} from '../core/assistant/providers/index.js'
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
import { t, useI18n } from './useI18n.js'
import { useQualityReport } from './useQualityReport.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { savedDialogSettings } from './useDialogSettings.js'
import { assistantProjectData } from './assistantProjectData.js'
import { boundConsoleEnv, runAsTyped } from './useCommands.js'
import { outcomeNote } from '../core/assistant/proposals.js'
import { suggestionOutcomes, suggestionPatch } from '../core/assistant/suggestions.js'
import { openDialog } from './openDialogs.js'
import { confirmDialog } from './useConfirmations.js'
import { getGuideDoc } from '../core/help/guide.js'
import { collectSystemInfo } from '../utils/systemInfo.js'
import { systemSummaryText } from '../core/systemSummary.js'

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
const KEY_PROVIDER = 'websfm.assistant.provider' // the provider of the model chosen in the chat
const KEY_MODEL = 'websfm.assistant.model' // the first release's one model: Anthropic's
const KEY_MODELS = 'websfm.assistant.models' // { providerId: modelId }: the last chosen of each
const KEY_OFFERED = 'websfm.assistant.offered' // { providerId: [modelId] }: in the picker
const KEY_ENDPOINT = 'websfm.assistant.endpoint' // the server of 'Other (OpenAI-compatible)'
const KEY_OPEN = 'websfm.assistant.open'

function readMap(key) {
  try {
    const v = JSON.parse(prefGet(key) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

// The models of a provider whose list comes from its API that the picker offers. Before
// the picker, Settings held one model per provider: that one starts the list.
function readOffered(models) {
  const stored = prefGet(KEY_OFFERED)
  if (stored != null) {
    const v = readMap(KEY_OFFERED)
    return Object.fromEntries(Object.entries(v).filter(([, ids]) => Array.isArray(ids)))
  }
  return Object.fromEntries(
    PROVIDERS.filter((p) => !p.models && typeof models[p.id] === 'string' && models[p.id]).map((p) => [
      p.id,
      [models[p.id]],
    ]),
  )
}

// One assistant for the whole app: the panel, Settings and the ribbon share it.
const keys = ref(readMap(KEY_KEYS))
const models = ref({ anthropic: prefGet(KEY_MODEL) ?? ASSISTANT_DEFAULTS.model, ...readMap(KEY_MODELS) })
const offered = ref(readOffered(models.value))
const endpoint = ref(prefGet(KEY_ENDPOINT) ?? '')
const providerId = ref(assistantProvider(prefGet(KEY_PROVIDER) ?? ASSISTANT_DEFAULTS.provider).id)
const enabled = ref(prefGet(KEY_ENABLED) === 'true')
const open = ref(prefGet(KEY_OPEN) === 'true')

// What the picker offers, and the model in use: the user's choice, or the first offered
// when theirs is not (its key was forgotten); null while nothing is offered.
const choices = computed(() => modelChoices({ keys: keys.value, endpoint: endpoint.value, offered: offered.value }))
const choice = computed(() =>
  pickChoice(choices.value, { provider: providerId.value, model: models.value[providerId.value] }),
)
const provider = computed(() => choice.value?.provider ?? assistantProvider(providerId.value))
const model = computed(() => choice.value?.model.id ?? null)

// What the assistant still needs before it can answer: 'key' (no provider is set up),
// 'model' (one is, but its list in the picker is empty); null when it has all.
const setupNeed = computed(() => {
  if (choice.value) return null
  return PROVIDERS.some((p) => providerConfigured(p, { keys: keys.value, endpoint: endpoint.value })) ? 'model' : 'key'
})

// The models of each provider whose list comes from its API (openaiCompatible.js), asked
// when Settings ▸ Assistant shows it: { providerId: { status: 'idle'|'loading'|'done'|
// 'error', list, error, for } }.
const modelLists = ref({})
watch(open, (v) => prefSet(KEY_OPEN, v))
/** Whether the panel is open: the ribbon's toggle and App's layout read it. */
export const assistantOpen = open

// The chat as the panel shows it:
//   { role: 'notice', text: message }
//   { role: 'user', text }
//   { role: 'assistant', by: the model's name, parts: [{ type: 'text', text } |
//     { type: 'tool', label, isError }], status: 'streaming' | 'done' | 'stopped' |
//     'error', note?, error?, question? }
// and the history the model is sent: whole, finished turns only, neutral (conversation.js).
const items = ref([])
const history = shallowRef([])
const busy = ref(false)
let controller = null
// Bumped by clearChat: a turn that finishes after the chat was cleared (or the project
// changed) leaves the new chat's history alone.
let chatGeneration = 0
const clients = {} // providerId → { client, for: `${key}:${endpoint}` }
const sdks = {}
let wired = false

/** "sk-ant-…abcd": enough of a key to tell which one is saved. */
export function maskKey(key) {
  const k = String(key ?? '')
  return k.length > 12 ? `${k.slice(0, 7)}…${k.slice(-4)}` : '…'
}

async function getClient(p) {
  // A provider on a plain HTTP API (openaiCompatible.js) has no SDK to load.
  if (SDK_LOADERS[p.id]) sdks[p.id] ??= await SDK_LOADERS[p.id]()
  const key = keys.value[p.id] ?? ''
  const want = `${key}:${endpoint.value}`
  if (clients[p.id]?.for !== want)
    clients[p.id] = { client: p.createClient(sdks[p.id], key, { baseUrl: endpoint.value }), for: want }
  return clients[p.id].client
}

/** A provider's name as the user reads it: its company name, or "Other (…)" in their language. */
export function providerLabel(p) {
  return p.labelKey ? t(p.labelKey) : p.label
}

/** A choice of the picker as the chat names it: a model of a fixed list by its name, any other with its provider's. */
export function choiceLabel(c) {
  if (!c) return ''
  return c.provider.models ? c.model.label : `${c.model.label} (${providerLabel(c.provider)})`
}

// An error as a message the user can act on, by the provider's reading of it.
function errorMessage(p, modelId, kind, err) {
  if (kind === 'key') return msg('assistant.error.key', { provider: p.label })
  if (kind === 'permission') return msg('assistant.error.permission', { model: modelId ?? '' })
  if (kind === 'rate') return msg('assistant.error.rate')
  if (kind === 'busy') return msg('assistant.error.busy')
  if (kind === 'offline')
    return p.custom
      ? msg('assistant.error.offlineCustom', { url: endpoint.value })
      : msg('assistant.error.offline', { provider: p.label })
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

  const ready = computed(() => enabled.value && !setupNeed.value)

  // On first; then a key for each provider the user wants, and the models of the
  // picker: Settings greys them out while off.
  function setEnabled(on) {
    enabled.value = !!on
    prefSet(KEY_ENABLED, enabled.value)
    if (!enabled.value) stop()
  }
  function writeKeys(next) {
    keys.value = next
    prefSet(KEY_KEYS, JSON.stringify(next))
  }
  function saveKey(pid, key) {
    const k = String(key ?? '').trim()
    if (k) writeKeys({ ...keys.value, [pid]: k })
  }
  function forgetKey(pid) {
    if (provider.value.id === pid) stop()
    const { [pid]: _gone, ...rest } = keys.value
    writeKeys(rest)
    delete clients[pid]
  }
  /** The model the chat asks from now on; the conversation goes on with it. */
  function setChoice(pid, modelId) {
    providerId.value = assistantProvider(pid).id
    models.value = { ...models.value, [providerId.value]: String(modelId ?? '') }
    prefSet(KEY_PROVIDER, providerId.value)
    prefSet(KEY_MODELS, JSON.stringify(models.value))
  }
  function writeOffered(next) {
    offered.value = next
    prefSet(KEY_OFFERED, JSON.stringify(next))
  }
  /** Add a model to the picker, for a provider whose list comes from its API; it becomes the chat's model. */
  function addModel(pid, id) {
    const m = String(id ?? '').trim()
    if (!m) return
    const list = offered.value[pid] ?? []
    if (!list.includes(m)) writeOffered({ ...offered.value, [pid]: [...list, m] })
    setChoice(pid, m)
  }
  function removeModel(pid, id) {
    writeOffered({ ...offered.value, [pid]: (offered.value[pid] ?? []).filter((m) => m !== id) })
  }
  // Another server forgets the key saved for the last one, before anything asks the new
  // one for its models: the old server's key is never sent to an address the user typed.
  function setEndpoint(url) {
    const next = String(url ?? '').trim()
    if (next === endpoint.value) return
    const custom = PROVIDERS.find((p) => p.custom)
    if (custom && keys.value[custom.id] && !sameServer(endpoint.value, next)) forgetKey(custom.id)
    endpoint.value = next
    prefSet(KEY_ENDPOINT, endpoint.value)
  }
  // A provider's models from its API, for its model field's list. Asked again when its
  // key or the server changes.
  async function loadModels(pid, { force = false } = {}) {
    const p = assistantProvider(pid)
    const key = keys.value[p.id] ?? ''
    const want = `${key}:${endpoint.value}`
    const set = (v) => (modelLists.value = { ...modelLists.value, [p.id]: v })
    if (!p.listModels || !providerConfigured(p, { keys: keys.value, endpoint: endpoint.value })) {
      set({ status: 'idle', list: [], error: null, for: null })
      return
    }
    const now = modelLists.value[p.id]
    if (!force && now?.for === want && now.status !== 'error') return
    set({ status: 'loading', list: [], error: null, for: want })
    try {
      const list = await p.listModels({ apiKey: key, baseUrl: endpoint.value })
      if (modelLists.value[p.id]?.for === want) set({ status: 'done', list, error: null, for: want })
    } catch (err) {
      if (modelLists.value[p.id]?.for === want)
        set({ status: 'error', list: [], error: errorMessage(p, null, p.errorKind(err), err), for: want })
    }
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
    async dialogs() {
      return projects.currentProjectId ? savedDialogSettings() : null
    },
    async projectData(table) {
      return projects.currentProjectId ? assistantProjectData(table) : {}
    },
    async system() {
      return systemSummaryText(await collectSystemInfo({ project: projects.currentProject ?? null }))
    },
    console: () => boundConsoleEnv(),
    // A processing dialog open now (openDialogs.js), as suggestions.js and read_settings
    // read it: what it holds, its defaults, its settings' labels and its steps' effects.
    openDialog(op) {
      const d = openDialog(op)
      if (!d) return null
      const doc = getGuideDoc(op)
      return {
        op,
        title: doc?.title ?? op,
        settings: { ...d.settings.value },
        defaults: d.defaults,
        labels: Object.fromEntries([...(doc?.params.values() ?? [])].map((p) => [p.key, p.label])),
        effects: [...d.effects.values()],
      }
    },
  }

  // The proposals and suggestions the user acted on that the assistant has not heard of.
  const unreported = () =>
    items.value.flatMap((i) =>
      (i.parts ?? []).filter(
        (p) => (p.type === 'proposal' || p.type === 'suggestion') && !p.reported && p.status !== 'pending',
      ),
    )

  // `onItem`: called with the answer's chat item as soon as it exists (Suggest… shows it).
  async function ask(question, { onItem } = {}) {
    const q = String(question ?? '').trim()
    if (!q || busy.value || !ready.value) return
    // The model of this answer, held for the whole turn: the picker may change meanwhile.
    const c = choice.value
    const p = c.provider
    items.value = [
      ...items.value.filter((i) => i.role !== 'notice'),
      { role: 'user', text: q },
      { role: 'assistant', by: choiceLabel(c), parts: [], status: 'streaming' },
    ]
    // The answer as the list holds it (reactive), so the panel redraws as it streams.
    const a = items.value[items.value.length - 1]
    // What the user did with earlier proposals goes before the question, for the model
    // alone; the chat shows the question as typed.
    onItem?.(a)
    const told = unreported()
    const note = outcomeNote(
      told.filter((p) => p.type === 'proposal'),
      suggestionOutcomes(told.filter((p) => p.type === 'suggestion')),
    )
    busy.value = true
    controller = new AbortController()
    const generation = chatGeneration
    try {
      const [client, docs] = await Promise.all([getClient(p), loadDocs()])
      const r = await runTurn({
        provider: p,
        client,
        model: c.model.id,
        system: systemPrompt({ lang: locale.value, terms: docs.terms }),
        history: history.value,
        question: note ? `${note}\n\n${q}` : q,
        sources,
        signal: controller.signal,
        onEvent(e) {
          if (e.type === 'text') {
            const last = a.parts[a.parts.length - 1]
            if (last?.type === 'text') last.text += e.text
            else a.parts.push({ type: 'text', text: e.text })
          } else if (e.type === 'tool' && e.proposal)
            a.parts.push({ type: 'proposal', ...e.proposal, status: 'pending', reported: false })
          else if (e.type === 'tool' && e.suggestion)
            a.parts.push({
              type: 'suggestion',
              ...e.suggestion,
              rows: e.suggestion.rows.map((r) => ({ ...r, checked: true })),
              status: 'pending',
              applied: [],
              reported: false,
            })
          else if (e.type === 'tool') a.parts.push({ type: 'tool', label: e.label, isError: e.isError })
          else if (e.type === 'fallback') a.note = msg('assistant.panel.fallback', { model: e.to ?? '' })
        },
      })
      if (generation !== chatGeneration) return
      history.value = r.history
      // Heard of, unless the turn was declined and the history did not take it in.
      if (r.stop !== 'refusal') for (const p of told) p.reported = true
      a.status = 'done'
      if (r.stop === 'refusal') {
        a.error = msg('assistant.panel.declined')
        voidCards(a)
      } else if (r.stop === 'max_steps') a.note = msg('assistant.panel.maxSteps')
      else if (r.stop === 'max_tokens') a.note = msg('assistant.panel.maxTokens')
    } catch (err) {
      const kind = controller?.signal.aborted ? 'abort' : p.errorKind(err, sdks[p.id])
      if (kind === 'abort') a.status = 'stopped'
      else {
        a.status = 'error'
        a.error = errorMessage(p, c.model.id, kind, err)
      }
      a.question = q
      voidCards(a)
    } finally {
      busy.value = false
      controller = null
    }
  }

  function stop() {
    controller?.abort()
  }
  // The cards of an answer that did not finish (stopped, failed, declined): its history
  // never took them in, so they no longer run, and the assistant is not told of them.
  function voidCards(answer) {
    for (const part of answer.parts) {
      if ((part.type === 'proposal' || part.type === 'suggestion') && part.status === 'pending') {
        part.status = 'void'
        part.reported = true
      }
    }
  }
  // A proposal's card: Run types the line into the console, which runs, guards and logs
  // it as if the user had typed it; Dismiss leaves it. Either is told to the assistant
  // with the next question. A line that removes something asks first.
  async function runProposal(part) {
    if (part?.status !== 'pending') return
    if (part.removes) {
      const ok = await confirmDialog({
        title: t('assistant.proposal.confirmTitle'),
        message: t('assistant.proposal.confirmMessage', { command: part.command }),
        confirmLabel: t('assistant.proposal.run'),
      })
      if (!ok || part.status !== 'pending') return
    }
    if (runAsTyped(part.command)) part.status = 'ran'
  }
  function dismissProposal(part) {
    if (part?.status === 'pending') part.status = 'dismissed'
  }
  // A dialog's Suggest…: the question goes into the chat like any other (so the user can
  // go on with it there), and the dialog shows its answer (suggestionItems).
  const suggestionItems = ref({}) // op → the answer's chat item
  function suggest(op, title) {
    open.value = true
    return ask(t('assistant.suggest.question', { title, op }), {
      onItem: (item) => (suggestionItems.value = { ...suggestionItems.value, [op]: item }),
    })
  }
  // A suggestion's card: Apply fills the ticked settings into the open dialog; nothing
  // runs. Either choice is told to the assistant with the next question.
  function applySuggestion(part) {
    if (part?.status !== 'pending') return
    const d = openDialog(part.op)
    const rows = part.rows.filter((r) => r.checked)
    if (!d || !rows.length) return
    d.apply(suggestionPatch(rows))
    part.applied = rows.map((r) => r.key)
    part.status = 'applied'
  }
  function discardSuggestion(part) {
    if (part?.status === 'pending') part.status = 'discarded'
  }
  function clearChat() {
    chatGeneration++
    stop()
    items.value = []
    history.value = []
    suggestionItems.value = {}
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
    keys,
    endpoint,
    offered,
    modelLists,
    choices,
    choice,
    provider,
    model,
    ready,
    setupNeed,
    open,
    items,
    busy,
    setEnabled,
    saveKey,
    forgetKey,
    setChoice,
    addModel,
    removeModel,
    setEndpoint,
    loadModels,
    ask,
    stop,
    runProposal,
    dismissProposal,
    suggest,
    suggestionItems,
    applySuggestion,
    discardSuggestion,
    clearChat,
    retry,
  }
}
