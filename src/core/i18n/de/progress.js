// Der Fortschrittsdialog eines Laufs (components/modals/app/ProgressModal.vue).
export default {
  locked: 'Verfügbar, wenn der Lauf fertig ist',
  steps: 'Schritte',
  step: {
    done: 'Fertig',
    running: 'Läuft',
    todo: 'Kommt noch',
    skipped: 'In diesem Lauf nicht nötig',
    maybe: 'Läuft nur bei Bedarf',
  },
  count: '{done, number} / {total, number}{unit, select, none {} other { {unit}}}',
  elapsed: 'Verstrichene Zeit',
  eta: 'Geschätzte Restzeit',
  left: 'noch {eta}',
  remaining:
    '{kind, select, under {weniger als eine Minute} minutes {{m, plural, one {# Minute} other {# Minuten}}} other {{h, number} h{m, plural, =0 {} other { {m, number} min}}}}',
  overrunTip: 'Der Lauf hat seine Schätzung überschritten',
  overrun: 'länger als erwartet',
  hint: 'Ziehen Sie, um sich im wachsenden Modell umzusehen. Der Rest der App wird frei, wenn der Lauf fertig ist.',
  alreadyCancelling: 'Wird bereits abgebrochen',
  cancelling: 'Wird abgebrochen…',
}
