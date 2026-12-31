// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The operation registry: one list of what WebSfM can do, for every caller that is not
// the mouse. The assistant, `window.websfm` (a script or browser agent in the tab) and,
// once browsers ship it, WebMCP all take their operations from here
// (ARCHITECTURE.md ▸ Where to change what).
//
// Nothing here is written by hand per operation. The list is derived from the tables
// that already exist, so a new workflow block or edit command is an operation the
// moment it exists, with the settings the console takes:
//   run_*    a processing step a workflow runs unattended (consoleRun.js RUN_BLOCKS),
//            its settings the block's fields; `run_dense` is `run dense` typed
//   edit_*   an edit made by hand (consoleEdits.js EDITS); `edit_gcp_disable` is
//            `gcp disable`, its arguments named (an action's `names`, else ARG_NAMES)
//   reads    the assistant's read tools (core/assistant/tools.js), under their names
//
// The rule that holds it together: no second vocabulary. Every run and edit is a console
// line (`consoleLine`), and an input is valid exactly when the console would read that
// line. An entry is plain data (no functions), so it can be handed to a script as it is.
// Pure: whether an operation can run *now* (the project's state, the names in it, a run
// in progress) is the caller's check, through the console's own (checkConsoleLine).

import { settingFields } from './workflow.js'
import { RUN_BLOCKS, readFieldValue, stageName } from './help/consoleRun.js'
import { EDITS, LIST_NOUNS, quoteArg, fieldValue, editRemoves, editOverwrites } from './help/consoleEdits.js'
import { TOOLS, checkToolInput } from './assistant/tools.js'

// The assistant's tools that act in the chat rather than read: not operations.
const ASSISTANT_ONLY = new Set(['propose_command', 'suggest_settings'])

// A read's short title (its description is the tool's, written for a model).
const READ_TITLES = {
  read_log: 'Read the log',
  project_summary: 'Project summary',
  search_help: 'Search the help',
  read_help: 'Read a help document',
  read_tuning: 'Internal tuning values',
  read_settings: 'Settings of a processing dialog',
  read_project_data: 'Project data as a table',
  console_help: 'Console help',
  system_info: 'System info',
}

// A run setting that replaces what the project has: the keypoints or matches
// (overwrite), or the main product (replaceMain deletes the one it replaces).
const REPLACING_SETTINGS = ['overwrite', 'replaceMain']

// The name an edit's argument gets from its kind, when its action names none. An item
// is named for its list (`gcp`, `image`), several items for the list itself (`gcps`).
const ITEM_NAMES = {
  images: 'image',
  groups: 'group',
  sensors: 'sensor',
  products: 'product',
  layers: 'layer',
  gcps: 'gcp',
  scalebars: 'scalebar',
  lines3d: 'line3d',
  workflows: 'workflow',
  views: 'view',
}
const ARG_NAMES = {
  item: (e) => ITEM_NAMES[e.list],
  items: (e) => e.list,
  images: () => 'images',
  gcp: () => 'gcp',
  image: () => 'image',
  name: () => 'name',
  number: () => 'value',
  numbers6: () => 'box',
  choice: () => 'choice',
  fields: () => 'fields',
}

const kindOf = (arg) => arg.replace(/\?$/, '')
const opId = (...parts) => parts.join('_').replace(/-/g, '_')

/** The names of an edit action's arguments, in the order the console takes them. */
export function editArgNames(edit, action) {
  const spec = edit.actions[action]
  return spec.args.map((a, i) => spec.names?.[i] ?? ARG_NAMES[kindOf(a)](edit))
}

// ── Schemas ──

function fieldSchema(field, def) {
  const s = { description: field.advanced ? `${field.label} (advanced)` : field.label }
  if (field.type === 'number') {
    // An automatic value is null (the console's `auto`).
    const type = field.integer ? 'integer' : 'number'
    s.type = field.auto ? [type, 'null'] : type
    // A value that turns the step off sits below the range: the description says so,
    // and the minimum is left out (validateInput still checks it).
    if (field.min != null && field.off == null) s.minimum = field.min
    if (field.max != null) s.maximum = field.max
    if (field.off != null) s.description += ` (${field.off} = off, else at least ${field.min})`
  } else if (field.type === 'boolean') s.type = 'boolean'
  else if (field.type === 'select') {
    s.type = typeof field.options[0] === 'number' ? 'number' : 'string'
    s.enum = [...field.options]
  } else if (field.type === 'multi') {
    s.type = 'array'
    s.items = { type: typeof field.options[0] === 'number' ? 'number' : 'string', enum: [...field.options] }
  } else s.type = 'string'
  if (def != null) s.default = Array.isArray(def) ? [...def] : def
  return s
}

function argSchema(edit, spec, kind) {
  const noun = LIST_NOUNS[edit.list]
  switch (kind) {
    case 'item':
      return { type: 'string', minLength: 1, description: `The ${noun}'s name, as the project lists it.` }
    case 'items':
      return { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 }, description: `${noun} names.` }
    case 'images':
      return { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 }, description: 'Photo names.' }
    case 'image':
      return { type: 'string', minLength: 1, description: "The photo's name, as the project lists it." }
    case 'gcp':
      return { type: 'string', minLength: 1, description: 'A marker or GCP, by name.' }
    case 'name':
      return { type: 'string', minLength: 1, description: 'A name.' }
    case 'number':
      return { type: 'number' }
    case 'numbers6':
      return { type: 'array', minItems: 6, maxItems: 6, items: { type: 'number' } }
    case 'choice':
      return { type: 'string', enum: [...spec.options] }
    default:
      return {
        type: 'object',
        minProperties: 1,
        additionalProperties: { type: ['string', 'number', 'boolean'] },
        description: 'Fields to set, key: value (an empty string clears one).',
      }
  }
}

// ── The list ──

const runOps = RUN_BLOCKS.map((block) => {
  const word = stageName(block.id)
  return {
    id: opId('run', word),
    kind: 'run',
    title: block.label,
    description:
      `Run ${block.label}, as the console's \`run ${word}\` does. Settings left out take the app's defaults, ` +
      'resolved as its dialog resolves them (Auto values, the GPU, the memory budget).',
    inputSchema: {
      type: 'object',
      properties: Object.fromEntries(settingFields(block).map((f) => [f.key, fieldSchema(f, block.settings[f.key])])),
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    needs: [...block.needs],
    console: { verb: 'run', stage: word, block: block.id },
  }
})

const editOps = EDITS.flatMap((edit) =>
  Object.entries(edit.actions).map(([action, spec]) => {
    const names = editArgNames(edit, action)
    return {
      id: opId('edit', edit.noun, action),
      kind: 'edit',
      title: `${edit.noun} ${action}`,
      description: `${spec.help}, as the console's \`${edit.noun} ${action}\` does.`,
      inputSchema: {
        type: 'object',
        properties: Object.fromEntries(names.map((n, i) => [n, argSchema(edit, spec, kindOf(spec.args[i]))])),
        required: names.filter((n, i) => !spec.args[i].endsWith('?')),
        additionalProperties: false,
      },
      readOnly: false,
      destructive: editRemoves(action) || editOverwrites(edit.noun, action),
      needs: [...edit.needs],
      console: { verb: 'edit', noun: edit.noun, action },
    }
  }),
)

const readOps = TOOLS.filter((t) => !ASSISTANT_ONLY.has(t.name)).map((t) => ({
  id: t.name,
  kind: 'read',
  title: READ_TITLES[t.name] ?? t.name,
  description: t.description,
  inputSchema: t.parameters,
  readOnly: true,
  destructive: false,
  needs: [],
  console: null,
}))

/** Every operation, runs first, then edits, then reads. */
export const OPERATIONS = [...runOps, ...editOps, ...readOps]

const BY_ID = new Map(OPERATIONS.map((o) => [o.id, o]))
const BLOCK_BY_ID = new Map(RUN_BLOCKS.map((b) => [b.id, b]))

/** An operation by its id, or null. */
export const getOperation = (id) => BY_ID.get(id) ?? null

// ── Checking an input ──

// A value that the console's argument splitter (console.js splitArgs) cannot give back
// whole: on two lines, or quoted both ways.
const unwritable = (s) => /[\r\n]/.test(s) || (s.includes('"') && s.includes("'"))
const UNWRITABLE = 'cannot be written on one console line (a line break, or both kinds of quote)'
const isScalar = (v) =>
  ['string', 'number', 'boolean'].includes(typeof v) && (typeof v !== 'number' || Number.isFinite(v))

function checkRunInput(op, input) {
  const block = BLOCK_BY_ID.get(op.console.block)
  const value = {}
  for (const [key, v] of Object.entries(input)) {
    const fields = settingFields(block)
    const field = fields.find((f) => f.key.toLowerCase() === key.toLowerCase())
    // A model leaves an optional setting out this way; for a field with an automatic
    // value, null is that value (`auto`).
    if (v == null && !(v === null && field?.auto)) continue
    if (!field) {
      const keys = fields.map((f) => f.key).join(', ') || 'none'
      return { error: `${op.id} has no setting "${key}". Its settings: ${keys}` }
    }
    const list = Array.isArray(v)
    if ((list && field.type !== 'multi') || (list ? !v.every(isScalar) : v !== null && !isScalar(v)))
      return { error: `${field.key} is not a ${field.type === 'multi' ? 'list' : 'single value'}` }
    const raw = v === null ? 'auto' : list ? v.map(String).join(',') : String(v)
    if (unwritable(raw)) return { error: `${field.key} ${UNWRITABLE}` }
    const read = readFieldValue(field, raw)
    if (read.error) return read
    value[field.key] = read.value
  }
  return { value }
}

function checkName(name, v) {
  if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v)))
    return { error: `${name} is a name (text)` }
  const s = String(v).trim()
  if (!s) return { error: `${name} is empty` }
  if (unwritable(s)) return { error: `${name} ${UNWRITABLE}` }
  return { value: s }
}

function checkArg(spec, name, kind, v) {
  if (kind === 'item' || kind === 'gcp' || kind === 'image' || kind === 'name') return checkName(name, v)
  if (kind === 'items' || kind === 'images') {
    const list = Array.isArray(v) ? v : [v]
    const out = []
    for (const x of list) {
      const r = checkName(name, x)
      if (r.error) return r
      out.push(r.value)
    }
    return out.length ? { value: out } : { error: `${name} lists no names` }
  }
  if (kind === 'number' || kind === 'numbers6') {
    const list = kind === 'number' ? [v] : v
    if (!Array.isArray(list) || list.length !== (kind === 'number' ? 1 : 6))
      return { error: `${name} is ${kind === 'number' ? 'a number' : 'a list of 6 numbers'}` }
    const nums = list.map((x) => (typeof x === 'string' && x.trim() ? Number(x) : x))
    if (nums.some((x) => typeof x !== 'number' || !Number.isFinite(x)))
      return { error: `${name} is ${kind === 'number' ? 'a number' : 'a list of 6 numbers'}` }
    return { value: kind === 'number' ? nums[0] : nums }
  }
  if (kind === 'choice') {
    const option = spec.options.find((o) => o.toLowerCase() === String(v).trim().toLowerCase())
    return option && isScalar(v) ? { value: option } : { error: `${name} is one of ${spec.options.join(', ')}` }
  }
  // fields: key=value pairs, each value read as the console reads it (fieldValue).
  if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length)
    return { error: `${name} is an object of key: value` }
  const out = {}
  for (const [k, x] of Object.entries(v)) {
    if (!/^[A-Za-z][\w.]*$/.test(k)) return { error: `"${k}" is not a field key` }
    if (!isScalar(x)) return { error: `${k} is a number, true or false, or text` }
    if (unwritable(String(x))) return { error: `${k} ${UNWRITABLE}` }
    out[k] = fieldValue(String(x))
  }
  return { value: out }
}

function checkEditInput(op, input) {
  const edit = EDITS.find((e) => e.noun === op.console.noun)
  const spec = edit.actions[op.console.action]
  const names = editArgNames(edit, op.console.action)
  for (const key of Object.keys(input))
    if (!names.includes(key))
      return { error: `${op.id} has no argument "${key}". Its arguments: ${names.join(', ') || 'none'}` }
  const value = {}
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    const kind = kindOf(spec.args[i])
    const v = input[name]
    const empty = v == null || (Array.isArray(v) && !v.length && (kind === 'items' || kind === 'images'))
    if (empty) {
      if (spec.args[i].endsWith('?')) continue
      return { error: `"${name}" is required` }
    }
    const r = checkArg(spec, name, kind, v)
    if (r.error) return r
    value[name] = r.value
  }
  return { value }
}

/**
 * An operation's input checked against its schema, and read as the console reads the
 * same line: a setting's key in any case, a value as typed text ("3", "on"), an option
 * in its own spelling. Names are not resolved here: that needs the project.
 * → { value: the input as the operation takes it } | { error }
 */
export function validateInput(id, input = {}) {
  const op = BY_ID.get(id)
  if (!op) return { error: `Unknown operation "${id}"` }
  if (input == null) input = {}
  if (typeof input !== 'object' || Array.isArray(input)) return { error: 'The input must be an object' }
  if (op.kind === 'read') return checkToolInput(id, input)
  return op.kind === 'run' ? checkRunInput(op, input) : checkEditInput(op, input)
}

/** Whether running it with this input replaces or removes something in the project. */
export function isDestructive(id, input = {}) {
  const op = BY_ID.get(id)
  if (!op) return false
  if (op.destructive) return true
  if (op.kind !== 'run') return false
  // Read as the run reads it: "on" and "true" replace too.
  const settings = validateInput(id, input).value ?? {}
  return REPLACING_SETTINGS.some((k) => settings[k] === true)
}

// ── The console line ──

const valueText = (v) => (v === null ? 'auto' : Array.isArray(v) ? v.join(',') : String(v))
const settingToken = (k, v) => quoteArg(`${k}=${valueText(v)}`)

/**
 * The console line that does what an operation does with this input:
 * consoleLine('run_dense', { minViews: 3 }) → 'run dense minViews=3'. The line reads
 * back to the same input. Null for a read (it has no line). Throws on an input
 * validateInput refuses: check first.
 */
export function consoleLine(id, input = {}) {
  const r = validateInput(id, input)
  if (r.error) throw new Error(r.error)
  const op = BY_ID.get(id)
  if (op.kind === 'read') return null
  if (op.kind === 'run') {
    const block = BLOCK_BY_ID.get(op.console.block)
    const tokens = settingFields(block)
      .filter((f) => f.key in r.value)
      .map((f) => settingToken(f.key, r.value[f.key]))
    return ['run', op.console.stage, ...tokens].join(' ')
  }
  const edit = EDITS.find((e) => e.noun === op.console.noun)
  const spec = edit.actions[op.console.action]
  const names = editArgNames(edit, op.console.action)
  const tokens = names.flatMap((name, i) => {
    const v = r.value[name]
    if (v === undefined) return []
    const kind = kindOf(spec.args[i])
    if (kind === 'fields') return Object.entries(v).map(([k, x]) => settingToken(k, x))
    if (kind === 'numbers6') return v.map(String)
    return (Array.isArray(v) ? v : [v]).map(quoteArg)
  })
  return [op.console.noun, op.console.action, ...tokens].join(' ')
}
