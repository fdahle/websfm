// Components that still hold English in their template or script (docs/conventions.md ▸ Text in
// the UI). Every other component is checked: ESLint's vue/no-bare-strings-in-template
// (eslint.config.js) and bareText.test.js. The list only shrinks: convert a file, then
// take it off. A new component is never added here. Not part of the app.
export const I18N_PENDING = [
  'src/App.vue',
  'src/components/controls/CrsPicker.vue',
  'src/components/controls/GcpTable.vue',
  'src/components/controls/SensorTable.vue',
  'src/components/layout/ProjectPicker.vue',
  'src/components/layout/sidebar/GcpsSection.vue',
  'src/components/modals/app/ProgressModal.vue',
  'src/components/modals/eval/EvalAccuracySection.vue',
  'src/components/modals/eval/EvalProductsSection.vue',
  'src/components/modals/georef/FindGcpsModal.vue',
  'src/components/modals/georef/ScaleBarsModal.vue',
  'src/components/modals/images/FiducialCalibrateModal.vue',
  'src/components/modals/images/PanoramicModal.vue',
  'src/components/modals/images/ReseauModal.vue',
  'src/components/modals/import/FiducialImportModal.vue',
  'src/components/modals/import/GcpImportModal.vue',
  'src/components/modals/import/ImportRasterModal.vue',
  'src/components/modals/import/ImportVideoModal.vue',
  'src/components/modals/import/MetashapeImportModal.vue',
  'src/components/modals/inspect/ImageTableModal.vue',
  'src/components/modals/inspect/MaskManagerModal.vue',
  'src/components/modals/model/FootprintFromPosesModal.vue',
  'src/components/modals/pipeline/WorkflowBuilderModal.vue',
  'src/components/viewers/ProductViewer.vue',
  'src/components/viewers/RasterMeasurements.vue',
  'src/components/viewers/ViewerImage.vue',
  'src/components/viewers/ViewerMap.vue',
]
