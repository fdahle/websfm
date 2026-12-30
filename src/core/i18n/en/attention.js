// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What a long run says to someone not looking at it: the tab title, the desktop
// notification when it ends, the toast when it logged errors (utils/runAttention.js).
export default {
  tab: '{indeterminate, select, yes {} other {{pct, number}% · }}{title} · {base}',
  waiting: 'Waiting for you · {base}',
  after: 'after {time}',
  finished: '{title} finished',
  cancelled: '{title} cancelled',
  failed: '{title} failed',
  incomplete: 'It did not complete, {took}. See the console.',
  workflowFinished: 'Workflow “{name}” finished',
  workflowStopped: 'Workflow “{name}” stopped',
  workflowFailed: 'Workflow “{name}” failed',
  errors: '{title}: {n, plural, one {an error} other {# errors}}',
  openConsole: 'Open the console',
  workflowWaiting: 'A workflow is waiting for you',
  battery: 'Running on battery',
  batteryLevel:
    '{pct, number}% left. A long run drains it fast, and the system may slow down to save power: plug in for this run.',
}
