// The progress dialog of a run (components/modals/app/ProgressModal.vue).
export default {
  locked: 'Available when the run finishes',
  steps: 'Steps',
  step: {
    done: 'Done',
    running: 'Running',
    todo: 'Still to come',
    skipped: 'Not needed in this run',
    maybe: 'Runs only if needed',
  },
  count: '{done, number} / {total, number}{unit, select, none {} other { {unit}}}',
  elapsed: 'Elapsed time',
  eta: 'Estimated time remaining',
  left: '{eta} left',
  remaining:
    '{kind, select, under {less than a minute} minutes {{m, plural, one {# minute} other {# minutes}}} other {{h, number}h{m, plural, =0 {} other { {m, number}m}}}}',
  overrunTip: 'The run has exceeded its estimate',
  overrun: 'longer than expected',
  hint: 'Drag to look around the model as it grows. The rest of the app unlocks when the run finishes.',
  alreadyCancelling: 'Already cancelling',
  cancelling: 'Cancelling…',
}
