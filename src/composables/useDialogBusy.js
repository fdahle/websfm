// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, shallowRef } from 'vue'

// Runs a dialog carries out itself, outside the progress window (Read text, Split
// panoramic strips). While one runs the app is busy as during any other run: another run
// waits (usePipeline withProgress), and opening, switching or deleting a project waits
// (usePipelineHost isBusy). Without it a run typed in the console would share the
// dialog's workers, and its Cancel would end them.

const held = shallowRef([])

/** Mark a dialog's run as started; `title` (a msg) names it. → release(), call it once. */
export function holdDialogRun(title) {
  const token = { title }
  held.value = [...held.value, token]
  return () => {
    held.value = held.value.filter((t) => t !== token)
  }
}

/** The title of the dialog run in progress (a msg), or null. */
export const dialogRunTitle = computed(() => held.value[0]?.title ?? null)
