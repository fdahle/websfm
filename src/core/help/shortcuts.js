// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Every keyboard shortcut and modifier gesture in the app, in one table. It is the
// source for three things that must agree:
//   • the key handlers, which ask `matches(e, id)` instead of testing e.key / e.ctrlKey
//     themselves, so rebinding a shortcut here rebinds it;
//   • the tooltips, which show `shortcutLabel(id)` (utils/shortcutLabels.js picks the
//     platform: Ctrl+Z, or ⌘Z on a Mac);
//   • the Keyboard Shortcuts dialog (Help ▸ Shortcuts, or ?), grouped by context.
//
// A combo is written 'Mod+Shift+Z': `Mod` is Ctrl, or ⌘ on a Mac (either is accepted
// on every platform, as before), then Shift / Alt, then the key as `KeyboardEvent.key`
// names it ('Escape', 'Enter', '[', 'z'). A combo ending in Click or Drag is a mouse
// gesture: listed in the dialog and tested on the pointer event with `gesture(e, id)`
// (see each entry's `where`), never by `matches`.
//
// Plain control behaviour (Enter / Esc in a rename field, arrow keys in a menu, Tab)
// is not a shortcut and is not listed.

export const SHORTCUT_GROUPS = [
  { id: 'app', title: 'Anywhere' },
  { id: 'images', title: 'Image list' },
  { id: 'picture', title: 'Image tab' },
  { id: 'mask', title: 'Image tab · Mask editing' },
  { id: 'view3d', title: '3D view' },
  { id: 'select3d', title: '3D view · Select points' },
  { id: 'measure3d', title: '3D view · Measure' },
  { id: 'region3d', title: '3D view · Region' },
  { id: 'measure2d', title: 'DEM, orthophoto and map · Measure' },
  { id: 'gcpMarks', title: 'GCP view · Marks and likely places' },
  { id: 'console', title: 'Console' },
]

const TABLE = [
  // ── Anywhere (App.vue) ──
  { id: 'app.shortcuts', group: 'app', keys: ['?'], does: 'Show this list of shortcuts' },
  { id: 'app.console', group: 'app', keys: ['Mod+`'], does: 'Show or hide the console' },
  {
    id: 'app.save',
    group: 'app',
    keys: ['Mod+S'],
    does: 'Wait until every change is saved (WebSfM saves as you work), instead of the browser saving the page',
  },
  { id: 'app.consolePrompt', group: 'app', keys: ['Mod+K'], does: 'Open the console with the cursor in its prompt' },
  {
    id: 'app.escape',
    group: 'app',
    keys: ['Escape'],
    does: 'Close the open dialog, menu or help box; with none open, leave the active tool (mask or point editing, a 3D tool)',
  },

  // ── Image list (sidebar ▸ ImagesSection.vue) ──
  {
    id: 'images.toggle',
    group: 'images',
    keys: ['Mod+Click'],
    does: 'Add an image to the selection, or take it out',
    where: 'ImagesSection',
  },
  {
    id: 'images.range',
    group: 'images',
    keys: ['Shift+Click'],
    does: 'Select every image up to this one',
    where: 'ImagesSection',
  },
  {
    id: 'images.selectAll',
    group: 'images',
    keys: ['Mod+A'],
    does: 'Select every image the list shows (after clicking an image in it)',
  },
  {
    id: 'images.quickLook',
    group: 'images',
    keys: [' '],
    does: 'A quick look at the selected photo, large; ← and → step through the list',
  },

  // ── Image tab (App.vue): step through the photos in the image list's order ──
  {
    id: 'picture.next',
    group: 'picture',
    keys: ['ArrowRight', 'PageDown'],
    does: 'Show the next photo in the image list',
  },
  {
    id: 'picture.prev',
    group: 'picture',
    keys: ['ArrowLeft', 'PageUp'],
    does: 'Show the previous photo in the image list',
  },

  // ── 3D view (Viewer3D.vue): View ▸ Camera's six view buttons, and the orbit centre ──
  { id: 'view3d.top', group: 'view3d', keys: ['7'], does: 'Look from the top' },
  { id: 'view3d.front', group: 'view3d', keys: ['1'], does: 'Look from the front' },
  { id: 'view3d.right', group: 'view3d', keys: ['3'], does: 'Look from the right' },
  {
    id: 'view3d.opposite',
    group: 'view3d',
    keys: ['9'],
    does: 'Look from the opposite side (top ↔ bottom, front ↔ back, right ↔ left)',
  },
  { id: 'view3d.reset', group: 'view3d', keys: ['0'], does: 'Back to the oblique overview' },
  {
    id: 'view3d.ortho',
    group: 'view3d',
    keys: ['5'],
    does: 'Switch between the perspective and the orthographic view',
  },
  { id: 'view3d.undo', group: 'view3d', keys: ['Mod+Z'], does: 'Undo the last point edit (delete, keep, classify)' },
  { id: 'view3d.redo', group: 'view3d', keys: ['Mod+Shift+Z', 'Mod+Y'], does: 'Redo the point edit just undone' },
  {
    id: 'view3d.focus',
    group: 'view3d',
    keys: ['DoubleClick'],
    does: 'Orbit about the point under the pointer, and bring it to the centre; on a camera, look through it, with its photo over the model',
    where: 'Viewer3D',
  },
  {
    id: 'view3d.rays',
    group: 'view3d',
    keys: ['Alt+Click'],
    does: 'On a tie point of a sparse model: draw its rays to the cameras that see it',
    where: 'Viewer3D',
  },
  { id: 'view3d.raysHide', group: 'view3d', keys: ['Escape'], does: 'Hide the rays of a tie point' },

  // ── Mask editing (composables/useMaskEditor.js; Escape is App's) ──
  { id: 'mask.brush', group: 'mask', keys: ['B'], does: 'Brush: paint the mask' },
  { id: 'mask.erase', group: 'mask', keys: ['E'], does: 'Eraser: unpaint the mask' },
  { id: 'mask.rect', group: 'mask', keys: ['R'], does: 'Rectangle: mask the dragged box' },
  {
    id: 'mask.rectErase',
    group: 'mask',
    keys: ['Alt+Drag'],
    does: 'Rectangle: erase the dragged box',
    where: 'ViewerImage',
  },
  { id: 'mask.smart', group: 'mask', keys: ['S'], does: 'Smart Select: click an object to segment it' },
  {
    id: 'mask.smartCarve',
    group: 'mask',
    keys: ['Alt+Click'],
    does: 'Smart Select: carve a part away',
    where: 'ViewerImage',
  },
  { id: 'mask.smartAdd', group: 'mask', keys: ['Enter'], does: 'Smart Select: add the preview to the mask' },
  {
    id: 'mask.smartKeep',
    group: 'mask',
    keys: ['K'],
    does: 'Smart Select: keep only the preview, mask the rest of the photo',
  },
  { id: 'mask.smartDiscard', group: 'mask', keys: ['Delete', 'Backspace'], does: 'Smart Select: discard the preview' },
  { id: 'mask.invert', group: 'mask', keys: ['I'], does: 'Invert the mask' },
  { id: 'mask.smaller', group: 'mask', keys: ['['], does: 'Smaller brush' },
  { id: 'mask.larger', group: 'mask', keys: [']'], does: 'Larger brush' },
  { id: 'mask.undo', group: 'mask', keys: ['Mod+Z'], does: 'Undo' },
  { id: 'mask.redo', group: 'mask', keys: ['Mod+Shift+Z', 'Mod+Y'], does: 'Redo' },

  // ── 3D view (Viewer3D.vue, useCloudSelection.js, useRegionGizmo.js) ──
  {
    id: 'select3d.add',
    group: 'select3d',
    keys: ['Shift+Drag'],
    does: 'Add to the selection',
    where: 'useCloudSelection',
  },
  {
    id: 'select3d.subtract',
    group: 'select3d',
    keys: ['Alt+Drag', 'Mod+Drag'],
    does: 'Remove from the selection',
    where: 'useCloudSelection',
  },
  {
    id: 'select3d.clear',
    group: 'select3d',
    keys: ['Escape'],
    does: 'Abandon the shape being drawn, else clear the selection, else leave the tool',
  },
  { id: 'select3d.delete', group: 'select3d', keys: ['Delete', 'Backspace'], does: 'Delete the selected points' },
  { id: 'measure3d.finish', group: 'measure3d', keys: ['Enter'], does: 'Finish the line or area' },
  { id: 'measure3d.undo', group: 'measure3d', keys: ['Backspace', 'Delete'], does: 'Remove the last point' },
  { id: 'measure3d.clear', group: 'measure3d', keys: ['Escape'], does: 'Clear the drawing; again to stop measuring' },
  { id: 'region3d.abort', group: 'region3d', keys: ['Escape'], does: 'During a drag: put the box back' },

  // ── Reviewing detected marks, then likely places (ViewerGcp.vue): the highlighted one is the first left ──
  {
    id: 'gcpMarks.accept',
    group: 'gcpMarks',
    keys: ['A'],
    does: 'Accept the highlighted detected mark, or mark the point at the highlighted likely place',
  },
  {
    id: 'gcpMarks.reject',
    group: 'gcpMarks',
    keys: ['X', 'Delete', 'Backspace'],
    does: 'Remove the highlighted detected mark, or hide the highlighted likely place',
  },
  { id: 'gcpMarks.skip', group: 'gcpMarks', keys: ['S'], does: 'Leave it for now: highlight the next one' },
  { id: 'gcpMarks.acceptAll', group: 'gcpMarks', keys: ['Shift+A'], does: 'Accept every detected mark here' },
  {
    id: 'gcpMarks.nudge',
    group: 'gcpMarks',
    keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
    does: "Move the highlighted square's crosshair by a pixel of the photo (Shift: ten); A then puts the mark there",
  },

  // ── Measuring on a raster or the map (RasterMeasurements.vue) ──
  { id: 'measure2d.finish', group: 'measure2d', keys: ['Enter'], does: 'Finish the line or area' },
  { id: 'measure2d.undo', group: 'measure2d', keys: ['Backspace', 'Delete'], does: 'Remove the last point' },
  { id: 'measure2d.clear', group: 'measure2d', keys: ['Escape'], does: 'Clear the drawing; again to stop measuring' },
  {
    id: 'measure2d.pan',
    group: 'measure2d',
    keys: ['Shift+Drag'],
    does: 'Pan a DEM or orthophoto',
    where: 'ProductViewer',
  },

  // ── Console (DevConsole.vue) ──
  { id: 'console.selectAll', group: 'console', keys: ['Mod+A'], does: "Select the console's text, to copy it" },
]

const MODIFIERS = new Set(['Mod', 'Shift', 'Alt'])
const MOUSE = new Set(['Click', 'DoubleClick', 'Drag'])

// 'Mod+Shift+Z' → { mod, shift, alt, key: 'Z', mouse }. Only the last part may be a
// key, so '+' itself cannot be bound (nothing needs it).
export function parseCombo(text) {
  const parts = text.split('+')
  const key = parts.pop()
  for (const p of parts) if (!MODIFIERS.has(p)) throw new Error(`Shortcut "${text}": unknown modifier "${p}"`)
  if (!key) throw new Error(`Shortcut "${text}": no key`)
  return {
    text,
    key,
    mod: parts.includes('Mod'),
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt'),
    mouse: MOUSE.has(key),
  }
}

export const SHORTCUTS = TABLE.map((s) => ({ ...s, combos: s.keys.map(parseCombo) }))
const BY_ID = new Map(SHORTCUTS.map((s) => [s.id, s]))

export function shortcut(id) {
  const s = BY_ID.get(id)
  if (!s) throw new Error(`Unknown shortcut "${id}"`)
  return s
}

const isLetter = (k) => /^[a-z]$/i.test(k)

// Keys that also match by their place on the keyboard: on many layouts the key a combo
// names is a dead key or sits elsewhere (` on a German keyboard is Shift+´, a dead key,
// and the key left of 1 types ^), so its KeyboardEvent.key never arrives. The physical
// key (KeyboardEvent.code) is the same on every layout.
const CODE_OF = { '`': 'Backquote' }

function keyMatches(e, c) {
  if (isLetter(c.key)) return e.key.toLowerCase() === c.key.toLowerCase()
  return e.key === c.key || (CODE_OF[c.key] != null && e.code === CODE_OF[c.key])
}

function comboMatches(e, c) {
  if (c.mouse || typeof e.key !== 'string') return false
  if (!keyMatches(e, c)) return false
  if (!!(e.ctrlKey || e.metaKey) !== c.mod || !!e.altKey !== c.alt) return false
  // Shift tells a letter's combos apart (Mod+Z / Mod+Shift+Z). A symbol is typed
  // with whatever its layout needs ('?' is Shift+/ or Shift+ß), so Shift is not
  // checked there, nor on a named key.
  return !isLetter(c.key) || !!e.shiftKey === c.shift
}

// Whether pointer event `e` carries the modifiers of mouse gesture `id` (any of its
// Click / Drag combos), exactly: Shift+Drag is not Shift+Alt+Drag.
export function gesture(e, id) {
  return shortcut(id).combos.some(
    (c) => c.mouse && !!(e.ctrlKey || e.metaKey) === c.mod && !!e.altKey === c.alt && !!e.shiftKey === c.shift,
  )
}

// Whether keydown `e` is shortcut `id` (any of its combos).
export function matches(e, id) {
  return shortcut(id).combos.some((c) => comboMatches(e, c))
}

const KEY_NAMES = {
  'Escape': 'Esc',
  'Delete': 'Del',
  ' ': 'Space',
  'ArrowLeft': '←',
  'ArrowRight': '→',
  'ArrowUp': '↑',
  'ArrowDown': '↓',
  'PageUp': 'PgUp',
  'PageDown': 'PgDn',
}
const MAC_MODS = { Mod: '⌘', Shift: '⇧', Alt: '⌥' }
const PC_MODS = { Mod: 'Ctrl', Shift: 'Shift', Alt: 'Alt' }

// The keycaps of one combo, as the dialog draws them: ['Ctrl', 'Shift', 'Z'].
export function comboKeys(c, mac = false) {
  const mods = mac ? MAC_MODS : PC_MODS
  const out = []
  if (c.mod) out.push(mods.Mod)
  if (c.shift) out.push(mods.Shift)
  if (c.alt) out.push(mods.Alt)
  out.push(KEY_NAMES[c.key] ?? (isLetter(c.key) ? c.key.toUpperCase() : c.key))
  return out
}

// A combo as text for a tooltip: 'Ctrl+Shift+Z', or '⌘⇧Z' on a Mac.
export function comboLabel(c, mac = false) {
  const keys = comboKeys(c, mac)
  if (!mac) return keys.join('+')
  const last = keys.pop()
  return keys.join('') + (keys.length && last.length > 1 ? '+' : '') + last
}

// The first combo of shortcut `id`, for a tooltip ("Undo (Ctrl+Z)").
// Which platform's key names a label without `mac` uses: the browser sets it once
// (utils/shortcutLabels.js), so help text rendered in core names the keys as tooltips do.
let macKeys = false
export function setMacKeys(mac) {
  macKeys = !!mac
}
export const usesMacKeys = () => macKeys

export function shortcutLabel(id, mac = macKeys) {
  return comboLabel(shortcut(id).combos[0], mac)
}

// The dialog's rows: the groups in order, each with its shortcuts, filtered by a
// search text against what a shortcut does and its keys. `word(key, english)` words a
// group title (shortcuts.group.<id>) and a description (shortcuts.does.<id>) in the
// UI language; without it they stay in this table's English.
export function shortcutSections(query = '', mac = false, word = (key, english) => english) {
  const q = query.trim().toLowerCase()
  const does = (s) => word(`shortcuts.does.${s.id}`, s.does)
  const hit = (s) =>
    !q ||
    does(s).toLowerCase().includes(q) ||
    s.combos.some((c) => comboLabel(c, mac).toLowerCase().includes(q) || c.text.toLowerCase().includes(q))
  return SHORTCUT_GROUPS.map((g) => ({
    ...g,
    title: word(`shortcuts.group.${g.id}`, g.title),
    shortcuts: SHORTCUTS.filter((s) => s.group === g.id && hit(s)).map((s) => ({
      id: s.id,
      does: does(s),
      combos: s.combos.map((c) => ({ keys: comboKeys(c, mac), mouse: c.mouse })),
    })),
  })).filter((g) => g.shortcuts.length)
}
