// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The mask toolbar over a photo in mask edit (components/viewers/MaskToolbar.vue,
// composables/useMaskEditor.js, composables/useSmartSelect.js).
export default {
  title: 'Mask',
  close: 'Exit mask editing',
  tool: {
    brush: 'Brush: paint the mask ({key})',
    erase: 'Eraser: unpaint the mask ({key})',
    rect: 'Rectangle: drag to mask, {erase} to erase ({key})',
    smart: 'Smart Select: click an object to outline it ({key})',
    largeScan: 'Not available on very large scans yet',
  },
  undo: 'Undo ({key})',
  redo: 'Redo ({key})',
  nothingToUndo: 'Nothing to undo on this photo',
  nothingToRedo: 'Nothing to redo',
  invert: 'Invert the mask: masked becomes kept, kept becomes masked ({key})',
  // The toolbox's rows: the painting tools, and what acts on the whole mask.
  group: { paint: 'Paint', whole: 'Whole mask' },
  // The toolbox's button that opens Tools ▸ Images ▾ ▸ Masks… for this photo.
  rulesAndFiles: 'Rules and files…',
  openMasks:
    'Mask this photo by rules (the edges, text, a colour, flat areas) or from a mask file, in the Masks dialog. What you paint here stays on top.',
  clear: 'Clear the whole mask, rules, files and painting (undoable)',
  noMask: 'This photo has no mask',
  size: 'Size',
  sizeTip: 'Brush size ({smaller} / {larger})',
  opacity: 'Opacity',
  opacityTip: 'How strongly the mask shows over the photo',
  percent: '{n, number, percent}',
  smart: {
    hint: 'Click = outline · {carve} = carve away · drag = pan',
    add: 'Mask this',
    addTip: 'Mask the outlined area ({key})',
    keep: 'Keep only this',
    keepTip: 'Keep the outlined object and mask the rest of the photo ({key})',
    discard: 'Clear',
    discardTip: 'Discard the outline ({key})',
    noOutline: 'Click an object first',
    notAdded: 'The outline on "{name}" was not added, so its mask is unchanged.',
    status: {
      idle: 'Click an object to outline it',
      loading: 'Loading the model…',
      notDownloaded: 'The model is not downloaded',
      encoding: 'Reading the photo…',
      ready: 'Ready: click an object',
      encodeFailed: 'Reading the photo failed',
      segmenting: 'Outlining…',
      preview: 'Not added yet: Mask this or Keep only this',
      segmentFailed: 'Outlining failed',
    },
  },
}
