// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The prompt for a run a closed tab did not finish (composables/useStoppedRuns.js,
// core/runJournal.js journalSummary).
export default {
  stage: '{stage, select, detect {Feature detection} match {Matching} depth {Depth maps} other {{stage}}}',
  summary:
    '{label} stopped{where, select, first { at {n, number} of {total, number}} later { at {n, number} of {total, number} in a later step} saved { after all {total, number} were saved, in a later step} other {}}{hasAgo, select, yes {, {ago} ago} other {}}.',
  ago: {
    lessMin: 'less than a minute',
    min: '{min} min',
    h: '{h} h',
    hMin: '{h} h {min} min',
    days: '{d} days',
  },
  title: 'Continue the stopped run?',
  message:
    '{what} It did not finish: it was cancelled, or the tab running it closed. Continue it where it stopped, or discard what it saved and start again later?',
  continue: 'Continue',
  discard: 'Discard',
}
