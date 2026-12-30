// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Notes on photos, GCPs and products (core/notes.js; modals/inspect/NoteModal.vue).
export default {
  title: 'Note',
  of: {
    image: 'On the photo “{name}”',
    gcp: 'On {name}',
    product: 'On “{name}”',
  },
  placeholder: 'What the next person should know: a GCP that moved, the light, a camera setting…',
  hint: 'Saved with the project and in the project file. Clear the text to remove the note.',
  unchanged: 'The note is unchanged',
  save: 'Save',
  remove: 'Remove note',
  menu: 'Note…',
  // The row's mark: the note itself shows on hover.
  mark: 'Note: {text}',
}
