// What the assistant can look at: four tools, all of them reads. It cannot change the
// project or run anything; it tells the user what to do instead. Each call shows in the
// chat as a line ("Read 120 log lines"), so the user sees what was sent.
//
// Pure: `runTool` reaches the project only through `sources`, which the composable
// (composables/useAssistant.js) builds from the stores and tests build from plain data:
//   sources.log()          the console's entries ({ time, level, source, message, channel })
//   sources.summary()      the project summary as markdown (Other ▸ Project Summary), async
//   sources.help()         { guide, glossary, methods }: the parsed help documents, async
//   sources.tuning()       { entries, help, groups, overrides }: the internal tuning
//                          values (core/assistant/tuningDigest.js), async
import { msg } from '../i18n/msg.js'
import { LOG_LEVEL_IDS, LOG_SOURCE_IDS } from '../logRules.js'
import { logDigest, DEFAULT_LEVELS, DEFAULT_LAST } from './logDigest.js'
import { searchHelp, readHelp } from './helpSearch.js'
import { tuningDigest } from './tuningDigest.js'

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
      "A summary of the open project's state and quality: photos, sensors and calibration, matching, the sparse model (registered cameras, reprojection error, points), georeferencing and control point residuals, dense cloud, mesh, DEM and orthophoto, and the health verdict of each. Read it first for any question about how the project or a run went.",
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
]

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]))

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
        (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || (p.items.enum && !p.items.enum.includes(x)))))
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
