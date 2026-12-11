// Process ▸ Workflow builder (components/modals/pipeline/WorkflowBuilderModal.vue). The
// rest of the dialog is still on the pending list; its new text starts here.
export default {
  waitForRun: 'Wait for the workflow run to finish',
  fromPreset: {
    label: 'Start from preset',
    choose: 'Choose a saved preset…',
    hint: "Replaces this block's settings with a preset saved in the step's own dialog.",
    applied:
      '{n, plural, one {# setting} other {# settings}} from “{name}”{left, plural, =0 {} other {; # left out, which this block does not have}}.',
    defaults: "“{name}” holds the dialog's defaults: the block starts from them.",
  },
}
