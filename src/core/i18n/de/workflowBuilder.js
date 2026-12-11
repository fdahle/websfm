// Verarbeiten ▸ Workflow-Builder (components/modals/pipeline/WorkflowBuilderModal.vue).
export default {
  waitForRun: 'Warten, bis der Workflow fertig ist',
  fromPreset: {
    label: 'Von Preset ausgehen',
    choose: 'Gespeichertes Preset wählen…',
    hint: 'Ersetzt die Einstellungen dieses Blocks durch ein Preset aus dem Dialog des Schritts.',
    applied:
      '{n, plural, one {# Einstellung} other {# Einstellungen}} aus „{name}“{left, plural, =0 {} other {; # ausgelassen, die dieser Block nicht hat}}.',
    defaults: '„{name}“ enthält die Standardwerte des Dialogs: Der Block beginnt mit ihnen.',
  },
}
