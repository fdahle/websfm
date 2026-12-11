// Tools ▸ Mesh ▾ ▸ Smooth (components/modals/mesh/SmoothMeshModal.vue) and its step effect
// (core/stepEffects/smoothMesh.js).
export default {
  title: 'Smooth Mesh',
  mesh: 'Mesh',
  sourceHint: 'The result is a new mesh; this one is left untouched.',
  resultName: '{name} (smoothed)',
  step: { smooth: 'Smooth' },
  field: {
    iterations: { label: 'Iterations', hint: 'Each pass removes finer noise; more passes also soften real edges.' },
    fixBoundary: {
      label: 'Keep the boundary fixed',
      hint: 'Keeps the outline of an open surface (a terrain edge) where it is.',
    },
    lambda: { label: 'λ (smooth)' },
    mu: { label: 'μ (inflate)', hint: 'Must be more negative than −λ, or the mesh shrinks.' },
  },
  run: 'Smooth',
  disabled: {
    noSource: 'No mesh yet: build one with Reconstruct ▸ Mesh, or import one',
    invalid: 'Needs at least 1 iteration, a smoothing weight above 0, and shrink compensation below minus that weight',
  },
  effect: {
    invalid: 'μ must be more negative than −λ, or each pass shrinks the mesh.',
    // {boundary}: boundary (below) or nothing.
    smooth:
      '{passes, plural, one {# pass} other {# passes}} over the {n, plural, one {# triangle} other {# triangles}}, each smoothing (λ {lambda, number}) then re-inflating (μ {mu, number}) so the surface does not shrink{boundary}.',
    boundary: '; the boundary stays where it is',
  },
  short: { smooth: '{passes, plural, one {# pass} other {# passes}} · λ {lambda, number} · μ {mu, number}' },
}
