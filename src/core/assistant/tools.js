// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What the assistant can look at, and the one thing it can do: propose a console
// command, which the chat shows as a card the user runs or dismisses
// (core/assistant/proposals.js). It never runs anything itself. Each read shows in the
// chat as a line ("Read 120 log lines"), so the user sees what was sent.
//
// Pure: `runTool` reaches the project only through `sources`, which the composable
// (composables/readSources.js) builds from the stores and tests build from plain data:
//   sources.log()          the console's entries ({ time, level, source, message, channel })
//   sources.summary()      the project summary as markdown (Other ▸ Project Summary), async
//   sources.help()         { guide, glossary, methods }: the parsed help documents, async
//   sources.tuning()       { entries, help, groups, overrides }: the internal tuning
//                          values (core/assistant/tuningDigest.js), async
//   sources.dialogs()      the project's saved dialog settings ({ op: { key: value } }),
//                          or null without a project, async
//   sources.projectData(table)  the rows core/assistant/projectTables.js reads, async
//   sources.system()       the System info text (Other ▸ System Info), async
//   sources.console()      the console's environment (core/help/console.js), to check a
//                          proposed command against; null when there is none
//   sources.openDialog(op) the processing dialog open now with that id: { op, title,
//                          settings, defaults, labels, effects: [{ title, long }] }, or null
import { msg } from '../i18n/msg.js'
import { LOG_LEVEL_IDS, LOG_SOURCE_IDS } from '../logRules.js'
import { logDigest, DEFAULT_LEVELS, DEFAULT_LAST } from './logDigest.js'
import { searchHelp, readHelp } from './helpSearch.js'
import { tuningDigest } from './tuningDigest.js'
import { settingsDigest } from './settingsDigest.js'
import { projectTable, TABLES, PHOTO_FILTERS, PHOTO_SORTS, DEFAULT_ROWS, MAX_ROWS } from './projectTables.js'
import { consoleHelpLines } from '../help/console.js'
import { checkProposal } from './proposals.js'
import { checkSuggestion } from './suggestions.js'

// The tools, provider-neutral: { name, description, parameters (JSON Schema) }; each
// provider writes them in its API's form (core/assistant/providers/). The descriptions
// are for the model, in English, and stay the same on every request so the API can cache
// them. A provider may not check an input against the schema, so checkToolInput does.
export const TOOLS = [
  {
    name: 'read_log',
    description:
      "Read the console log of this session: what each processing step ran on, its settings, every value it chose automatically, its results, warnings and errors. Lines are 'time  source  level  message', oldest first. By default the newest " +
      `${DEFAULT_LAST} lines at the levels ${DEFAULT_LEVELS.join(', ')}; 'debug' adds a line per image, pair or iteration. ` +
      'Narrow it with source, contains or levels rather than reading everything. ' +
      'The log only holds the newest few thousand lines of this session; older runs may be missing.',
    parameters: {
      type: 'object',
      properties: {
        levels: {
          type: 'array',
          items: { type: 'string', enum: LOG_LEVEL_IDS },
          description: 'The levels to include.',
        },
        source: { type: 'string', enum: LOG_SOURCE_IDS, description: 'Only lines from this part of the app.' },
        contains: { type: 'string', description: 'Only lines containing this text (any case).' },
        last: { type: 'integer', minimum: 1, maximum: 2000, description: 'At most this many of the newest lines.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'project_summary',
    description:
      "A summary of the open project's state and quality: photos, sensors and calibration, matching, the sparse model (registered cameras, reprojection error, points), georeferencing and GCP residuals, dense cloud, mesh, DEM and orthophoto, and the health verdict of each. Read it first for any question about how the project or a run went.",
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'search_help',
    description:
      "Search WebSfM's documentation: the Guide (one article per operation, with a section per setting, its default and when to change it), the Glossary (the methods and terms, for users) and the Methods document (how each step works: the algorithms, thresholds and the reasons for them; more technical, and it names code). Returns ids, kinds, titles and summaries; read one with read_help. Search before you say what a setting or command of WebSfM does, or how a step decides something.",
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'A few keywords, in English.' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_help',
    description:
      'Read one document (a Guide article, a Glossary entry or a Methods section) whole, by the id search_help returned.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'An id search_help returned.' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_tuning',
    description:
      "WebSfM's internal tuning values (Debug ▸ Flags): the thresholds and switches of matching and the sparse model that no dialog shows, each with its value, its default and what it does. Always lists the values changed from their default in this session, which can explain an unusual result; with a query, also the values whose name or description hold every word.",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to find values by, in English (e.g. "inlier ratio").' },
        changed_only: { type: 'boolean', description: 'Only the changed values.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'read_settings',
    description:
      "The settings of one of WebSfM's processing dialogs (Detect Features, Sparse Model, Depth Maps, Dense Cloud, DEM, Orthophoto, Mesh, the Tools …), in the dialog's order: each with its label, its key, the default the app runs with, the value this project's last run of the dialog used where it differed, and the guide's advice on when to change it. Without an operation, the list of operations with settings and their ids. Read it before you advise a setting, or to see what the last run of a step used.",
    parameters: {
      type: 'object',
      properties: {
        operation: { type: 'string', description: "The operation's id, e.g. dense-cloud, depth-maps, dem." },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'read_project_data',
    description:
      "The open project's data as a table, one row per item: 'photos' (sensor, size, GPS, keypoints, accepted pairs, whether it is in the sparse model or why not, its observations and reprojection error), 'sensors' (size, photos, distortion model, focal length at the start and as refined), 'gcps' (role, marks, residuals in the model's units, leave-one-out residual). Use it to find which photos, sensors or GCPs a problem the summary shows comes from. Narrow it with filter, contains and sort rather than reading every row.",
    parameters: {
      type: 'object',
      properties: {
        table: { type: 'string', enum: TABLES, description: 'Which table.' },
        filter: {
          type: 'string',
          enum: PHOTO_FILTERS,
          description: 'Photos only: all, those in the sparse model, or those left out.',
        },
        sort: {
          type: 'string',
          enum: PHOTO_SORTS,
          description:
            'Photos only: by name, or largest first by reprojection error, observations, keypoints or accepted pairs.',
        },
        contains: {
          type: 'string',
          description: 'Only rows whose name (or sensor, or role) holds this text, any case.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_ROWS,
          description: `At most this many rows (default ${DEFAULT_ROWS}).`,
        },
        offset: {
          type: 'integer',
          minimum: 0,
          maximum: 1000000,
          description: 'Skip this many rows first, for the next page.',
        },
      },
      required: ['table'],
      additionalProperties: false,
    },
  },
  {
    name: 'console_help',
    description:
      "The reference of WebSfM's command line (the console under the log): every menu command can be typed there, a processing step runs as `run <stage> key=value …`, and edits made by hand have commands too. Without a topic, the overview; a command's name gives its usage; `run <stage>` (e.g. `run dense`) its settings and their defaults; a ribbon tab (`tools`) or an edit noun (`gcp`, `image`) its commands; `all` every command. Check it before you give the user a command to type.",
    parameters: {
      type: 'object',
      properties: { topic: { type: 'string', description: 'A command, `run <stage>`, a tab, an edit noun or `all`.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'system_info',
    description:
      "This computer and browser as WebSfM sees them (Other ▸ System Info): the app's version, the browser and system, the GPU and whether WebGPU works, the processor cores and memory, the storage used and free, and missing browser features. Read it when a question is about speed, memory, the GPU, storage or a browser problem.",
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'propose_command',
    description:
      'Propose a console command for the user to run: the chat shows it as a card with your reason, and this call waits until the user clicks Run or Dismiss. A processing step (`run <stage> key=value …`, run at once with those settings, without a dialog) or an edit returns when it has finished, with whether it worked, its time and the lines it logged, so you can tell the user how it went and what comes next. A menu command opens its dialog for the user to review and returns at once; you do not hear how that ends. Dismissed, it did not run. The command is checked: it must exist and be able to run now (check it with console_help first). Propose when the user wants something done or a step is the clear next one; one command per call, and wait for its result before proposing the next.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The line, exactly as it would be typed in the console.' },
        reason: {
          type: 'string',
          description: "Why, in a sentence, in the user's language: what it does and why it helps here.",
        },
      },
      required: ['command', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'suggest_settings',
    description:
      "Suggest settings for a processing dialog the user has open: the dialog shows each change with its old and new value and your reason, ticked, and the user applies them to the dialog's fields or discards them; nothing runs until they press the dialog's Run. Call it once per request, with only the settings the project's own data gives a reason to change from what the dialog holds (read_settings shows that); leave the rest. The dialog must be open. You will hear what the user did with their next message.",
    parameters: {
      type: 'object',
      properties: {
        operation: { type: 'string', description: "The dialog's id, as read_settings names it (e.g. depth-maps)." },
        changes: {
          type: 'array',
          minItems: 1,
          maxItems: 12,
          description: 'The settings to change.',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'The setting\u2019s key, as read_settings gives it in [brackets].' },
              value: {
                type: 'string',
                description:
                  'The new value as typed in the console: a number, true or false, an option id, Auto, or a comma list.',
              },
              reason: {
                type: 'string',
                description: "Why, in a sentence in the user's language, naming what in the project calls for it.",
              },
            },
            required: ['key', 'value', 'reason'],
            additionalProperties: false,
          },
        },
      },
      required: ['operation', 'changes'],
      additionalProperties: false,
    },
  },
]

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]))

const validString = (x, p) => typeof x === 'string' && (!p.enum || p.enum.includes(x))
// A field of an object in a list: a string, or what a model sends for one (a number, true
// or false, a list of strings), which the tool reads as typed text.
const scalar = (v) =>
  ['string', 'number', 'boolean'].includes(typeof v) && (typeof v !== 'number' || Number.isFinite(v))
const validField = (v) => scalar(v) || (Array.isArray(v) && v.every(scalar))
// An object of such fields: every required one there, none unknown.
const validObject = (x, p) =>
  !!x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  (p.required ?? []).every((k) => x[k] != null) &&
  Object.entries(x).every(([k, v]) => p.properties[k] && (v == null || validField(v)))

/**
 * A tool call's input checked against its schema (an API may not check it, and a
 * model's input is untrusted). → { value } | { error }
 */
export function checkToolInput(name, input) {
  const tool = BY_NAME.get(name)
  if (!tool) return { error: `Unknown tool "${name}".` }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'The input must be an object.' }
  const { properties, required = [] } = tool.parameters
  // Some models send an optional field they leave empty as null: the same as leaving it out.
  input = Object.fromEntries(Object.entries(input).filter(([k, v]) => v != null || required.includes(k)))
  for (const key of Object.keys(input)) if (!properties[key]) return { error: `Unknown field "${key}".` }
  for (const key of required) if (input[key] == null) return { error: `"${key}" is required.` }
  for (const [key, v] of Object.entries(input)) {
    const p = properties[key]
    const bad =
      (p.type === 'string' && (typeof v !== 'string' || (p.enum && !p.enum.includes(v)))) ||
      (p.type === 'integer' && (!Number.isInteger(v) || v < p.minimum || v > p.maximum)) ||
      (p.type === 'boolean' && typeof v !== 'boolean') ||
      (p.type === 'array' &&
        (!Array.isArray(v) ||
          v.length < (p.minItems ?? 0) ||
          v.length > (p.maxItems ?? Infinity) ||
          v.some((x) => (p.items.type === 'object' ? !validObject(x, p.items) : !validString(x, p.items)))))
    if (bad) return { error: `"${key}" is not valid.` }
  }
  return { value: input }
}

/**
 * Run one tool call. → { content: text for the model, isError, label: a message for the
 * chat line that shows the call }
 */
export async function runTool(name, input, sources) {
  const checked = checkToolInput(name, input)
  if (checked.error)
    return { content: checked.error, isError: true, label: msg('assistant.tool.failed', { tool: String(name) }) }
  const args = checked.value
  try {
    if (name === 'read_log') {
      const r = logDigest(sources.log(), args)
      return { content: r.text, isError: false, label: msg('assistant.tool.readLog', { n: r.shown }) }
    }
    if (name === 'project_summary') {
      const text = await sources.summary()
      return { content: text, isError: false, label: msg('assistant.tool.summary') }
    }
    if (name === 'search_help') {
      const hits = searchHelp(args.query, await sources.help())
      const content = hits.length
        ? hits.map((h) => `- ${h.id} (${h.kind}): ${h.title}: ${h.summary}`).join('\n')
        : 'Nothing in the help matches; try other words.'
      return { content, isError: false, label: msg('assistant.tool.searchHelp', { query: args.query }) }
    }
    if (name === 'read_settings') {
      const help = await sources.help()
      const open = args.operation ? ((await sources.openDialog?.(args.operation)) ?? null) : null
      const r = settingsDigest({ op: args.operation ?? '', guide: help.guide, last: await sources.dialogs(), open })
      if (r.error) return { content: r.error, isError: true, label: msg('assistant.tool.failed', { tool: name }) }
      const label = r.title
        ? msg('assistant.tool.readSettings', { title: r.title })
        : msg('assistant.tool.listSettings')
      return { content: r.text, isError: false, label }
    }
    if (name === 'read_project_data') {
      const r = projectTable(args.table, await sources.projectData(args.table), args)
      const key = { photos: 'readPhotos', sensors: 'readSensors', gcps: 'readGcps' }[args.table]
      return { content: r.text, isError: false, label: msg(`assistant.tool.${key}`, { n: r.rows }) }
    }
    if (name === 'console_help') {
      const topic = args.topic?.trim() ?? ''
      const lines = consoleHelpLines(topic)
      if (!lines)
        return {
          content: `The console has no command, stage or tab "${topic}"; ask without a topic for the overview.`,
          isError: true,
          label: msg('assistant.tool.failed', { tool: name }),
        }
      const label = topic ? msg('assistant.tool.consoleHelpTopic', { topic }) : msg('assistant.tool.consoleHelp')
      return { content: lines.join('\n'), isError: false, label }
    }
    if (name === 'propose_command') {
      const r = checkProposal(args.command, sources.console?.() ?? null)
      if (r.error) return { content: r.error, isError: true, label: msg('assistant.tool.proposalRefused') }
      return {
        content:
          'Shown to the user as a card with Run and Dismiss. It has not run: the user decides, and their choice comes with their next message.',
        isError: false,
        label: null,
        proposal: { command: r.command, reason: args.reason.trim(), removes: r.removes, overwrites: r.overwrites },
      }
    }
    if (name === 'suggest_settings') {
      const dialog = (await sources.openDialog?.(args.operation)) ?? null
      if (!dialog)
        return {
          content: `No dialog "${args.operation}" is open. Give the settings in your answer, and tell the user that the dialog's Suggest… button fills them in when it is open.`,
          isError: true,
          label: msg('assistant.tool.suggestionRefused'),
        }
      const r = checkSuggestion(args.changes, dialog)
      if (r.error) return { content: r.error, isError: true, label: msg('assistant.tool.suggestionRefused') }
      return {
        content: `Shown to the user in the dialog, ${r.rows.length} ${r.rows.length === 1 ? 'change' : 'changes'}${r.unchanged.length ? ` (left out, already so: ${r.unchanged.join(', ')})` : ''}. Nothing is applied until they choose; their choice comes with their next message.`,
        isError: false,
        label: null,
        suggestion: { op: dialog.op, title: dialog.title, rows: r.rows },
      }
    }
    if (name === 'system_info') {
      return { content: await sources.system(), isError: false, label: msg('assistant.tool.systemInfo') }
    }
    if (name === 'read_tuning') {
      const t = await sources.tuning()
      const content = tuningDigest({ ...t, query: args.query, changedOnly: args.changed_only })
      return { content, isError: false, label: msg('assistant.tool.readTuning') }
    }
    // read_help
    const doc = readHelp(args.id, await sources.help())
    if (!doc)
      return {
        content: `No help document has the id "${args.id}"; use an id search_help returned.`,
        isError: true,
        label: msg('assistant.tool.failed', { tool: name }),
      }
    const key = doc.kind === 'methods' ? 'assistant.tool.readMethods' : 'assistant.tool.readHelp'
    return { content: doc.text, isError: false, label: msg(key, { title: doc.title }) }
  } catch (err) {
    return {
      content: `The tool failed: ${err?.message ?? err}`,
      isError: true,
      label: msg('assistant.tool.failed', { tool: name }),
    }
  }
}
