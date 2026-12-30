// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Binds the console executor (core/help/console.js) to the app: the DevConsole prompt
// calls runLine(); the environment it acts through (dispatch, guard state, the workflow
// runner, the stores the verbs use) comes from useConsoleEnv in App.vue. Parsing,
// guards and the verbs stay pure and tested in core.
import { runConsoleLine, argCompletionsFor } from '../core/help/console.js'
import { completions } from '../core/help/commands.js'

/** @param {() => object} getEnv  the console environment (useConsoleEnv) */
export function useCommands(getEnv) {
  function runLine(raw) {
    const env = getEnv()
    if (env) runConsoleLine(raw, env)
  }
  // Tab completion: command names, then a verb's arguments (tuning keys, run stages,
  // workflow and image names).
  function complete(prefix) {
    return completions(prefix, argCompletionsFor(getEnv()))
  }
  return { runLine, complete }
}

// The console App.vue builds (its environment, and how to show the console), for code
// that runs a line as if it were typed: the assistant's proposals (useAssistant.js).
let bound = null
/** @param {{ env: object, show?: () => void }} console */
export function bindConsole(console) {
  bound = console
}
/** The console's environment, or null before App has built it. */
export const boundConsoleEnv = () => bound?.env ?? null
/** Run `line` as if typed in the console, and show the console. → false without one. */
export function runAsTyped(line) {
  if (!bound) return false
  bound.show?.()
  runConsoleLine(line, bound.env)
  return true
}
