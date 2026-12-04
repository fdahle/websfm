<script setup>
import { ref, computed } from 'vue'
import { estimatedIntrinsics } from '../../core/sfm/cameraEstimated.js'
import { resolveK, sensorWidthMm } from '../../core/sfm/reconstruction.js'
import { filmFormatStatus, scanWidthPx } from '../../core/sfm/filmFormat.js'
import { DISTORTION_MODELS, DISTORTION_COEFFS, coeffsForModel, isFisheyeModel } from '../../core/sfm/distortion.js'
import GlossaryTerm from '../glossary/GlossaryTerm.vue'
import { parseRows, sniffDelimiter } from '../../core/io/gcp.js'
import { pluralize } from '../../core/textFormat.js'

// Editable table of sensors (shared intrinsics). In 'initial' mode the numeric
// cells are editable inputs (the source of truth); in 'estimated' mode they show
// bundle-adjusted values aggregated from the reconstruction (read-only).
const props = defineProps({
  sensors: { type: Array, required: true },
  images: { type: Array, default: () => [] },
  cameras: { type: Map, default: () => new Map() }, // uuid → { R, t, K }
})

const emit = defineEmits([
  'update',
  'apply-film-format',
  'remove',
  'toggle-fixed',
  'set-fiducial-marks',
  'detect-fiducials',
  'calibrate-fiducials',
  'use-model-calibration',
])

const isFixed = (s, field) => !!s.fixed?.[field]

// ── Film sensors: fiducial-mark interior orientation (F4) ─────────────────────
// A film sensor carries a calibrated fiducial layout (mm) + focal + principal
// point. The editor is an expandable detail row (only in Initial mode); marks are
// edited inline or pasted as `id, xMm, yMm` CSV. Digital is the default.
const isFilm = (s) => s.kind === 'film'
const expanded = ref(new Set())
function toggleExpand(id) {
  const next = new Set(expanded.value)
  next.has(id) ? next.delete(id) : next.add(id)
  expanded.value = next
}
// GNSS antenna offset ("lever arm"): a second detail row, any sensor kind.
const armOpen = ref(new Set())
function toggleArm(id) {
  const next = new Set(armOpen.value)
  next.has(id) ? next.delete(id) : next.add(id)
  armOpen.value = next
}
const ARM_AXES = [
  { field: 'gnssLeverArmX', label: 'x right (m)' },
  { field: 'gnssLeverArmY', label: 'y down (m)' },
  { field: 'gnssLeverArmZ', label: 'z forward (m)' },
]
const fidMarks = (s) => s.fiducialCalibration?.marks ?? []
const fidCount = (s) => fidMarks(s).length

// Emit the full updated marks array (marks are few; simplest source of truth).
// A cleared or unreadable coordinate is not stored (it saved as NaN): the field goes
// back to the mark's value. `input` is the field, to put that value back.
function editMark(s, idx, field, value, input = null) {
  const marks = fidMarks(s).map((m) => ({ ...m }))
  if (!marks[idx]) return
  if (field === 'id') marks[idx].id = String(value).trim() || marks[idx].id
  else {
    const v = String(value).trim() === '' ? NaN : Number(value)
    if (!Number.isFinite(v)) {
      if (input) input.value = marks[idx][field]
      return
    }
    marks[idx][field] = v
  }
  emit('set-fiducial-marks', { id: s.id, marks })
}
function addMark(s) {
  const marks = fidMarks(s).map((m) => ({ ...m }))
  marks.push({ id: `F${marks.length + 1}`, xMm: 0, yMm: 0 })
  emit('set-fiducial-marks', { id: s.id, marks })
}
function removeMark(s, idx) {
  const marks = fidMarks(s).map((m) => ({ ...m }))
  marks.splice(idx, 1)
  emit('set-fiducial-marks', { id: s.id, marks })
}
// Parse a pasted certificate block (`id, xMm, yMm` per line) into marks.
const pasteText = ref({})
function applyPaste(s) {
  const text = pasteText.value[s.id] || ''
  if (!text.trim()) return
  const rows = parseRows(text, sniffDelimiter(text))
  const marks = []
  for (const cells of rows) {
    if (cells.length < 3) continue
    // Tolerate a header row: skip when the numeric columns aren't numbers.
    const xMm = Number(cells[1]),
      yMm = Number(cells[2])
    if (!Number.isFinite(xMm) || !Number.isFinite(yMm)) continue
    marks.push({ id: cells[0] || `F${marks.length + 1}`, xMm, yMm })
  }
  if (marks.length) emit('set-fiducial-marks', { id: s.id, marks })
  pasteText.value = { ...pasteText.value, [s.id]: '' }
}

const mode = ref('initial') // 'initial' | 'estimated' | 'diff'

const round = (n, d = 2) => (n == null ? null : Number(n.toFixed(d)))
const signed = (n, d = 2) => (n == null ? null : (n >= 0 ? '+' : '') + n.toFixed(d))

function imageCount(sensorId) {
  return props.images.filter((i) => i.sensorId === sensorId).length
}

// Mean estimated intrinsics across this sensor's reconstructed images.
function estimated(sensorId) {
  const vals = []
  for (const img of props.images) {
    if (img.sensorId !== sensorId) continue
    const cam = props.cameras.get(img.uuid)
    const est = cam && estimatedIntrinsics(cam)
    if (est) vals.push(est)
  }
  if (!vals.length) return null
  const mean = (k) => {
    const xs = vals.map((v) => v[k]).filter((x) => x != null)
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
  }
  return { focal: mean('focal'), cx: mean('cx'), cy: mean('cy'), n: vals.length }
}

const anyEstimated = computed(() => props.sensors.some((s) => estimated(s.id)))

// Flag sensors whose intrinsics fall back to resolveK()'s last resort — the
// default-FOV guess (fx = max(w,h)). That guess directly distorts SfM and depth
// maps (see CLAUDE.md), and is common for scanned/historic imagery with no usable
// EXIF focal. Evaluate resolveK per assigned image (it depends on per-image EXIF
// as well as the sensor); warn when any resolve to the fallback. Returns
// { count, total } per sensor id.
const fallbacks = computed(() => {
  const m = new Map()
  for (const s of props.sensors) {
    const imgs = props.images.filter((i) => i.sensorId === s.id)
    // No images yet: still flag a sensor that carries no usable focal on its own.
    const probe = imgs.length ? imgs : [{ meta: null }]
    let count = 0
    for (const img of probe) {
      if (resolveK(img.meta, s).source.startsWith('default FOV')) count++
    }
    m.set(s.id, { count, total: probe.length, hasImages: imgs.length > 0 })
  }
  return m
})

function fallbackTitle(s) {
  const fb = fallbacks.value.get(s.id)
  const scope = fb.hasImages ? `${fb.count} of ${pluralize(fb.total, 'image')}` : 'this sensor'
  return (
    `No usable calibration for ${scope}: intrinsics fall back to a default ` +
    `field-of-view guess (focal ≈ image width), which distorts SfM and depth maps. ` +
    `Fix it below — set Focal in px, or Focal in mm plus either px size or film format.`
  )
}

const hint = computed(
  () =>
    ({
      initial: 'Calibration priors — editable',
      fixed: 'Tick a parameter to hold it constant during bundle adjustment',
      estimated: 'Bundle-adjusted (read-only), averaged per sensor',
      diff: 'Estimated − initial (Δ)',
    })[mode.value],
)

// Estimated − initial for an intrinsic, or null if either side is missing.
function diff(sensorId, key) {
  const est = estimated(sensorId)
  if (!est || est[key] == null) return null
  const s = props.sensors.find((x) => x.id === sensorId)
  const init = s?.[key]
  if (init == null || init === '') return null
  return est[key] - Number(init)
}

// Bundle adjustment optimises the focal as **fx in pixels** (~6160 for a 154 mm lens
// at 25 µm). Shown raw next to the 154 mm the user typed it reads as an alarming
// "blow-up", so the table splits the two like Metashape does: the **Focal** column is
// the human/physical focal (mm), and a dedicated **fx (px)** column carries the pixel
// calibration in every mode — initial 6160 → estimated 6120 is then a small px-to-px
// change, not a unit shock.
//
// mm-per-pixel for this sensor's current calibration = entered mm focal ÷ resolved fx.
// null when the focal was entered in px (already pixel-native; the fx column shows it)
// or there's no resolvable mm scale (default-FOV fallback, or a film sensor whose
// canonical pixel scale isn't reconstructable from the stored sensor).
function focalMmPerPx(s) {
  if (!isFilm(s) && s.focalUnit === 'px') return null
  const focalMm = isFilm(s) ? s.fiducialCalibration?.focalMm : s.focal
  if (focalMm == null || focalMm === '') return null
  const img = props.images.find((i) => i.sensorId === s.id)
  const k = resolveK(img?.meta ?? null, s)
  if (!k.fx || k.source.startsWith('default')) return null
  return Number(focalMm) / k.fx
}

// Estimated focal in mm (the entered unit), or null when there's no mm scale — px-only
// sensors leave this blank and read the fx column instead, so the two never duplicate.
function estFocal(s) {
  const est = estimated(s.id)
  if (!est || est.focal == null) return null
  const mmpp = focalMmPerPx(s)
  return mmpp ? { value: est.focal * mmpp, unit: 'mm' } : null
}

// Estimated − initial focal (mm), or null when not mm-convertible.
function focalDiff(s) {
  const ef = estFocal(s)
  if (!ef) return null
  const init = isFilm(s) ? s.fiducialCalibration?.focalMm : s.focal
  if (init == null || init === '') return null
  return { value: ef.value - Number(init), unit: ef.unit }
}

// ── fx (px) column: the pixel focal BA actually optimises ────────────────────────
// Resolved initial fx (px) for a real calibration, else null (a default-FOV fallback
// or a film sensor whose canonical fx isn't known until reconstruction).
function initFx(s) {
  const img = props.images.find((i) => i.sensorId === s.id)
  const k = resolveK(img?.meta ?? null, s)
  return k.fx && !k.source.startsWith('default') ? k.fx : null
}
// Estimated fx (px) = mean cam.K.fx — the estimated() focal is already fx in pixels.
const estFx = (s) => estimated(s.id)?.focal ?? null
// Estimated − initial fx (px).
function fxDiff(s) {
  const est = estFx(s),
    init = initFx(s)
  return est != null && init != null ? est - init : null
}
// Initial-mode fx: blank when the focal was entered directly in px — it would just
// echo the Focal cell. Shown only when fx *adds* information (mm→px, or EXIF-derived).
const initFxShown = (s) => (!isFilm(s) && s.focalUnit === 'px' ? null : initFx(s))

// Whether pixel size / format apply to a sensor at all — they only convert an mm
// focal, so on a px-focal (or EXIF-only) digital sensor they're inert.
const usesMmScale = (s) => focalInMm(s)

// EXIF-derivable physical sensor width (mm) for a sensor's assigned image, from
// FocalPlaneXResolution (or the make/model table). Used only as a placeholder in
// the empty `format` cell so the value resolveK actually uses is visible — the
// user hasn't entered a format, but SfM/footprints still have a real scale.
function exifSensorWidth(s) {
  const img = props.images.find((i) => i.sensorId === s.id)
  const mm = sensorWidthMm(img?.meta ?? null)
  return mm ? round(mm) : null
}

// ── Format (mm) vs px size: which one resolveK uses, and the implied-width check ──
// A declared format outranks a pixel size in resolveK, so when a format is in effect
// the px-size cell shows the pitch DERIVED from it (format ÷ image width) read-only —
// one stored value, one meaning. With only a pitch, the format cell shows the width
// that pitch implies, and when that is no standard aerial width it offers the nearest
// standard format (core/sfm/filmFormat.js). Evaluated per assigned image through
// resolveK itself, like `fallbacks` above.
const formatStatus = computed(() => {
  const m = new Map()
  for (const s of props.sensors) {
    const imgs = props.images.filter((i) => i.sensorId === s.id)
    const probe = imgs.length ? imgs : [{ meta: null }]
    m.set(
      s.id,
      filmFormatStatus(
        s,
        probe.map((img) => ({
          widthPx: scanWidthPx(img.meta, s),
          K: resolveK(img.meta, s),
        })),
      ),
    )
  }
  return m
})
const fmtSig = (x) => String(Number(x.toPrecision(4)))
const spanText = (sp, fmt) => (fmt(sp.min) === fmt(sp.max) ? fmt(sp.min) : `${fmt(sp.min)}–${fmt(sp.max)}`)
const fmtWidth = (x) => x.toFixed(0)
const impliedWarn = (s) => formatStatus.value.get(s.id)?.warnCount > 0

function formatPlaceholder(s) {
  const st = formatStatus.value.get(s.id)
  if (st?.source === 'pitch') return `${spanText(st.impliedMm, fmtWidth)} (implied)`
  const ex = exifSensorWidth(s)
  return ex != null ? `${ex} (EXIF)` : ''
}

function formatTitle(s) {
  const st = formatStatus.value.get(s.id)
  const film = isFilm(s)
  if (st?.source === 'pitch') {
    const w = `${spanText(st.impliedMm, fmtWidth)} mm`
    return st.warnCount
      ? `The px size implies a ${w} wide film (px size × image width), which is no standard aerial ` +
          `format (230 mm frame, 240 mm roll). Enter the format width from the camera calibration ` +
          `certificate: it outranks the px size.`
      : `Implied by px size × image width: ${w}. Enter a format width to use it instead ` +
          `(a format outranks a px size).`
  }
  if (s.sensorWidthMm == null && exifSensorWidth(s) != null) {
    return `Auto-derived from EXIF (FocalPlaneXResolution): ${exifSensorWidth(s)} mm. Type a value to override.`
  }
  return film
    ? 'Film format width (mm) from the camera calibration certificate: the width the scan spans ' +
        'across its pixel columns. It converts the focal to pixels and outranks a px size, whose ' +
        'cell then shows the pitch derived from it. Once fiducials are calibrated, the fitted ' +
        'interior orientation sets the pixel scale and this is the fallback.'
    : 'Physical sensor / film width (mm) — converts an mm focal to pixels; outranks a px size'
}

// Derived pitch (mm/px) shown in the px-size cell while a format is in effect.
function derivedPitchText(s) {
  return spanText(formatStatus.value.get(s.id).pitchMm, fmtSig)
}
function derivedPitchTitle(s) {
  const st = formatStatus.value.get(s.id)
  const um = spanText({ min: st.pitchMm.min * 1000, max: st.pitchMm.max * 1000 }, fmtSig)
  return (
    `Derived from the format: ${st.formatMm} mm ÷ image width = ${derivedPitchText(s)} mm/px ` +
    `(${um} µm). The format outranks a px size; clear the format to enter a pitch instead.` +
    (st.ignoredPitchMm != null
      ? ` The entered px size ${st.ignoredPitchMm} mm is kept but not used while the format is set.`
      : '')
  )
}

const suggestionFor = (s) => formatStatus.value.get(s.id)?.suggestion ?? null
function applySuggestion(s) {
  const sug = suggestionFor(s)
  if (sug) emit('apply-film-format', { id: s.id, widthMm: sug.widthMm, reason: sug.reason })
}
function suggestionTitle(s) {
  const sug = suggestionFor(s)
  return (
    `Set the format to ${sug.widthMm} mm (${sug.label}), ${sug.gapPct.toFixed(1)}% from the implied ` +
    `width. Right when the scan is cropped to the image frame and the scanner pitch is off. If the ` +
    `scan keeps the film margins, the pitch may be correct instead: check the fiducial-mark ` +
    `distances in the scan first.`
  )
}

// ── Per-cell content for the read-only Estimated / Δ modes (column-driven) ───────
// Returns { text, unit? } so the two mode blocks can iterate NUM_COLS like the
// editable modes — a hidden column then can't misalign a hardcoded <td> sequence.
function estCell(s, key) {
  if (key === 'width') return { text: s.width ?? '—' }
  if (key === 'height') return { text: s.height ?? '—' }
  if (key === 'focal') {
    const f = estFocal(s)
    return f ? { text: round(f.value), unit: f.unit } : { text: '—' }
  }
  if (key === 'fx') {
    const v = estFx(s)
    return v == null ? { text: '—' } : { text: round(v, 0), unit: 'px' }
  }
  if (key === 'cx' || key === 'cy') {
    const v = estimated(s.id)?.[key]
    return { text: v == null ? '—' : round(v) }
  }
  return { text: '—' } // pixelSize / format / distortion — not estimated per sensor here
}
function diffCell(s, key) {
  if (key === 'focal') {
    const d = focalDiff(s)
    return d ? { text: signed(d.value), unit: d.unit } : { text: '—' }
  }
  if (key === 'fx') {
    const d = fxDiff(s)
    return d == null ? { text: '—' } : { text: signed(d, 0), unit: 'px' }
  }
  if (key === 'cx' || key === 'cy') {
    const d = diff(s.id, key)
    return { text: d == null ? '—' : signed(d) }
  }
  return { text: '—' } // width / height / pixelSize / format / distortion — no Δ
}

// Editable numeric columns (label handled separately). `focal` carries a
// px/mm unit toggle; `sensorWidthMm`/`pixelSize` convert an mm focal to pixels
// (a film/scanned-aerial camera: focal length + film format from a calibration
// sheet). Format comes first because it outranks a pixel size in resolveK; while
// one is set the px-size cell shows the derived pitch (see `formatStatus`). The columns are always
// present — applicability is a per-*cell* concern (a px-focal sensor shows '—', see
// the initial-mode cell) rather than a whole-column hide, which caused chicken-and-egg
// (couldn't reveal a hidden column to type into) and dropped px size on film scans.
const NUM_COLS = [
  { key: 'width', label: 'W' },
  { key: 'height', label: 'H' },
  { key: 'focal', label: 'Focal', lockable: true },
  { key: 'fx', label: 'fx (px)', readonly: true },
  { key: 'sensorWidthMm', label: 'format (mm)' },
  { key: 'pixelSize', label: 'px size (mm)' },
  { key: 'cx', label: 'cx', lockable: true },
  { key: 'cy', label: 'cy', lockable: true },
  { key: 'k1', label: 'k1', lockable: true },
  { key: 'k2', label: 'k2', lockable: true },
  { key: 'k3', label: 'k3', lockable: true },
  { key: 'k4', label: 'k4', lockable: true },
  { key: 'k5', label: 'k5', lockable: true },
  { key: 'k6', label: 'k6', lockable: true },
  { key: 'p1', label: 'p1', lockable: true },
  { key: 'p2', label: 'p2', lockable: true },
]

// 'mm' unless explicitly pixels — a focal in mm needs a pixel size or format
// width to convert, so the mm-only columns are dimmed when the unit is px.
const focalInMm = (s) => s.focalUnit !== 'px'

// Lens model (D3): the projection and which coefficients this sensor uses. A
// coefficient input outside the active model is disabled (a stale value would not
// be applied anyway — distortionOf ignores it). No explicit model ⇒ the five Brown
// coefficients are live (back-compat with sensors saved before models existed).
// A fisheye model's k1…k4 are terms in the ray angle θ, not in the radius.
const COEFF_KEYS = new Set(DISTORTION_COEFFS)
const activeCoeffs = (s) => new Set(coeffsForModel(s.distortionModel))
const coeffOff = (s, key) => COEFF_KEYS.has(key) && !activeCoeffs(s).has(key)
const coeffTitle = (s, key) => {
  if (coeffOff(s, key)) return `Not used by the ${modelLabel(s)} model`
  return COEFF_KEYS.has(key) && isFisheyeModel(s.distortionModel)
    ? `Fisheye term: θd = θ·(1 + k1·θ² + k2·θ⁴ + k3·θ⁶ + k4·θ⁸), θ the ray angle`
    : ''
}
const modelLabel = (s) => DISTORTION_MODELS.find((m) => m.id === (s.distortionModel || 'pinhole'))?.label ?? '—'

function onEdit(id, field, e) {
  emit('update', { id, field, value: e.target.value })
}

// Total column count (Label, Source, Distortion, Kind, NUM_COLS, Images, ×) —
// the colspan for the full-width fiducial detail row.
const totalCols = computed(() => 4 + NUM_COLS.length + 2)
</script>

<template>
  <div class="table-wrap">
    <div class="toolbar">
      <div class="seg">
        <button class="seg-btn" :class="{ active: mode === 'initial' }" @click="mode = 'initial'">Initial</button>
        <button
          class="seg-btn"
          :class="{ active: mode === 'estimated' }"
          :disabled="!anyEstimated"
          :title="anyEstimated ? '' : 'Run a reconstruction to get estimated values'"
          @click="mode = 'estimated'"
        >
          Estimated
        </button>
        <button
          class="seg-btn"
          :class="{ active: mode === 'diff' }"
          :disabled="!anyEstimated"
          :title="anyEstimated ? '' : 'Run a reconstruction to compare values'"
          @click="mode = 'diff'"
        >
          Difference
        </button>
        <button class="seg-btn" :class="{ active: mode === 'fixed' }" @click="mode = 'fixed'">Fixed</button>
      </div>
      <span class="hint">{{ hint }}</span>
    </div>

    <div class="table-scroll">
      <table v-if="sensors.length">
        <thead>
          <tr>
            <th>Label</th>
            <th>Source</th>
            <th><GlossaryTerm id="lens-distortion">Lens model</GlossaryTerm></th>
            <th>Kind</th>
            <th v-for="c in NUM_COLS" :key="c.key">{{ c.label }}</th>
            <th>Images</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <template v-for="s in sensors" :key="s.id">
            <tr>
              <td class="label-cell">
                <span class="label-wrap">
                  <span v-if="fallbacks.get(s.id)?.count" class="warn-badge" :title="fallbackTitle(s)">⚠</span>
                  <input
                    v-if="mode === 'initial'"
                    class="cell-input label-input"
                    :value="s.label"
                    @change="onEdit(s.id, 'label', $event)"
                  />
                  <span v-else>{{ s.label }}</span>
                </span>
              </td>
              <td class="dim">{{ s.source === 'exif' ? 'EXIF' : 'imported' }}</td>

              <!-- Distortion model: editable selector in Initial, read-only elsewhere.
               Rendered once per row (outside the per-mode column templates). -->
              <td>
                <select
                  v-if="mode === 'initial'"
                  class="unit-select model-select"
                  :value="s.distortionModel || 'pinhole'"
                  title="Lens model — Brown, rational or fisheye, and which coefficients it uses (removed at ingest; the pipeline stays pinhole)"
                  @change="onEdit(s.id, 'distortionModel', $event)"
                >
                  <option v-for="m in DISTORTION_MODELS" :key="m.id" :value="m.id">{{ m.label }}</option>
                </select>
                <span v-else class="dim">{{ modelLabel(s) }}</span>
              </td>

              <!-- Kind: digital (default) vs scanned film (fiducial interior orientation). -->
              <td>
                <span v-if="mode === 'initial'" class="kind-cell">
                  <select
                    class="unit-select"
                    :value="s.kind || 'digital'"
                    title="Camera kind — Film enables fiducial-mark interior orientation for scanned frames"
                    @change="onEdit(s.id, 'kind', $event)"
                  >
                    <option value="digital">Digital</option>
                    <option value="film">Film</option>
                  </select>
                  <button
                    v-if="isFilm(s)"
                    class="expand-btn"
                    :class="{ open: expanded.has(s.id) }"
                    :title="
                      expanded.has(s.id)
                        ? 'Hide fiducials'
                        : `Edit fiducials (${fidCount(s)} mark${fidCount(s) === 1 ? '' : 's'})`
                    "
                    @click="toggleExpand(s.id)"
                  >
                    ⛶ {{ fidCount(s) }}
                  </button>
                  <button
                    class="expand-btn"
                    :class="{ open: armOpen.has(s.id) }"
                    :title="
                      s.gnssLeverArm
                        ? `GNSS antenna offset (${s.gnssLeverArm.join(', ')}) m`
                        : 'GNSS antenna offset (none: GNSS positions are taken as the camera centre)'
                    "
                    @click="toggleArm(s.id)"
                  >
                    GNSS{{ s.gnssLeverArm ? ' ✓' : '' }}
                  </button>
                </span>
                <span v-else class="dim">{{ isFilm(s) ? 'Film' : 'Digital' }}</span>
              </td>

              <template v-if="mode === 'initial'">
                <td v-for="c in NUM_COLS" :key="c.key">
                  <!-- Focal: numeric input + px/mm unit toggle. For a film sensor the
                   focal lives in the fiducial editor (mm, authoritative for the
                   interior orientation) — show it read-only here to avoid two
                   editable focal fields that could drift. -->
                  <span v-if="c.key === 'focal'" class="focal-cell">
                    <template v-if="isFilm(s)">
                      <input
                        class="cell-input focal-input"
                        type="number"
                        disabled
                        title="Film sensor: the focal (mm) is set in the fiducial editor below — open it with the ⛶ button in the Kind column. It lives there (alongside the fiducial marks) because interior orientation needs it; this field is read-only to avoid two focal values drifting apart."
                        :value="s.fiducialCalibration?.focalMm ?? ''"
                      />
                      <span class="unit-static" title="Focal is in mm for a film sensor">mm</span>
                    </template>
                    <template v-else>
                      <input
                        class="cell-input focal-input"
                        type="number"
                        step="any"
                        :value="s.focal ?? ''"
                        @change="onEdit(s.id, 'focal', $event)"
                      />
                      <select
                        class="unit-select"
                        :value="s.focalUnit === 'px' ? 'px' : 'mm'"
                        title="Focal length unit"
                        @change="onEdit(s.id, 'focalUnit', $event)"
                      >
                        <option value="mm">mm</option>
                        <option value="px">px</option>
                      </select>
                    </template>
                  </span>
                  <!-- fx: the pixel focal, resolved read-only from the calibration
                   (Focal ÷ px size, or Focal/format × width). Blank when the focal was
                   entered directly in px (it would just echo the Focal cell), or until
                   there's a real scale — e.g. a film sensor before reconstruction. -->
                  <span
                    v-else-if="c.key === 'fx'"
                    :class="{ dim: initFxShown(s) == null }"
                    :title="
                      !isFilm(s) && s.focalUnit === 'px'
                        ? 'Focal is already in pixels — see the Focal column'
                        : 'Focal in pixels (fx) — the parameter bundle adjustment optimises; derived from the Focal + px size / format'
                    "
                    >{{ round(initFxShown(s), 0) ?? '—' }}</span
                  >
                  <!-- Pixel size / format only convert an mm focal. On a px-focal (or EXIF)
                   sensor they don't apply, so show '—' rather than a dimmed stale value
                   that reads as "still used". -->
                  <!-- format (mm): the primary scale field (it outranks px size). When
                   empty, the placeholder shows the width resolveK is actually using —
                   implied by the px size, else EXIF-derived. An off-standard implied
                   width is flagged and, when a standard format is near, offered as a
                   one-click "Set to 230 mm?" (the only mutation; the store logs it). -->
                  <span v-else-if="c.key === 'sensorWidthMm' && usesMmScale(s)" class="format-cell">
                    <input
                      class="cell-input"
                      :class="{
                        'exif-placeholder': s.sensorWidthMm == null && formatPlaceholder(s) !== '',
                        'implied-warn': impliedWarn(s),
                      }"
                      type="number"
                      step="any"
                      :value="s.sensorWidthMm ?? ''"
                      :placeholder="formatPlaceholder(s)"
                      :title="formatTitle(s)"
                      @change="onEdit(s.id, c.key, $event)"
                    />
                    <button
                      v-if="suggestionFor(s)"
                      class="suggest-btn"
                      :title="suggestionTitle(s)"
                      @click="applySuggestion(s)"
                    >
                      Set to {{ suggestionFor(s).widthMm }} mm?
                    </button>
                  </span>
                  <!-- px size while a format is in effect: derived (format ÷ width), read-only. -->
                  <span
                    v-else-if="c.key === 'pixelSize' && formatStatus.get(s.id)?.source === 'format'"
                    class="derived"
                    :title="derivedPitchTitle(s)"
                    >= {{ derivedPitchText(s)
                    }}<span v-if="formatStatus.get(s.id).ignoredPitchMm != null" class="ignored-mark">*</span></span
                  >
                  <input
                    v-else-if="c.key === 'pixelSize' && usesMmScale(s)"
                    class="cell-input"
                    type="number"
                    step="any"
                    :value="s[c.key] ?? ''"
                    @change="onEdit(s.id, c.key, $event)"
                  />
                  <span
                    v-else-if="c.key === 'pixelSize' || c.key === 'sensorWidthMm'"
                    class="dim"
                    title="Only used when the focal is in mm (converts it to pixels)"
                    >—</span
                  >
                  <input
                    v-else
                    class="cell-input"
                    type="number"
                    step="any"
                    :disabled="coeffOff(s, c.key)"
                    :title="coeffTitle(s, c.key)"
                    :value="s[c.key] ?? ''"
                    @change="onEdit(s.id, c.key, $event)"
                  />
                </td>
              </template>
              <template v-else-if="mode === 'fixed'">
                <td v-for="c in NUM_COLS" :key="c.key" class="check-cell">
                  <input
                    v-if="c.lockable"
                    type="checkbox"
                    class="fix-check"
                    :checked="isFixed(s, c.key)"
                    :title="isFixed(s, c.key) ? 'Held constant by the solver' : 'Free to refine'"
                    @change="emit('toggle-fixed', { id: s.id, field: c.key })"
                  />
                  <span v-else class="dim">—</span>
                </td>
              </template>
              <!-- Read-only modes iterate the SAME NUM_COLS as the editable ones, so a
               hidden column can't misalign a hardcoded <td> sequence. -->
              <template v-else-if="mode === 'estimated'">
                <td v-for="c in NUM_COLS" :key="c.key" :class="{ dim: estCell(s, c.key).text === '—' }">
                  {{ estCell(s, c.key).text
                  }}<span v-if="estCell(s, c.key).unit" class="unit-dim"> {{ estCell(s, c.key).unit }}</span>
                </td>
              </template>
              <template v-else>
                <td v-for="c in NUM_COLS" :key="c.key" :class="{ dim: diffCell(s, c.key).text === '—' }">
                  {{ diffCell(s, c.key).text
                  }}<span v-if="diffCell(s, c.key).unit" class="unit-dim"> {{ diffCell(s, c.key).unit }}</span>
                </td>
              </template>

              <td class="count">{{ imageCount(s.id) }}</td>
              <td v-if="mode === 'estimated'">
                <button
                  class="seg-btn"
                  :disabled="!estimated(s.id)"
                  :title="
                    estimated(s.id)
                      ? 'Copy the focal length, principal point and lens the sparse model solved into this camera group, as the start of the next Sparse Model run'
                      : 'None of this camera group\'s photos are in the sparse model'
                  "
                  @click="emit('use-model-calibration', s.id)"
                >
                  Use for next run
                </button>
              </td>
              <td v-else><button class="remove" title="Remove sensor" @click="emit('remove', s.id)">×</button></td>
            </tr>

            <!-- Fiducial editor: expandable detail row for a film sensor (Initial mode). -->
            <tr v-if="mode === 'initial' && isFilm(s) && expanded.has(s.id)" class="fid-row">
              <td :colspan="totalCols">
                <div class="fid-editor">
                  <div class="fid-io">
                    <label
                      >Focal (mm)
                      <input
                        class="cell-input"
                        type="number"
                        step="any"
                        :value="s.fiducialCalibration?.focalMm ?? ''"
                        @change="onEdit(s.id, 'focalMm', $event)"
                    /></label>
                    <label
                      >Principal x (mm)
                      <input
                        class="cell-input"
                        type="number"
                        step="any"
                        :value="s.fiducialCalibration?.ppxMm ?? ''"
                        @change="onEdit(s.id, 'ppxMm', $event)"
                    /></label>
                    <label
                      >Principal y (mm)
                      <input
                        class="cell-input"
                        type="number"
                        step="any"
                        :value="s.fiducialCalibration?.ppyMm ?? ''"
                        @change="onEdit(s.id, 'ppyMm', $event)"
                    /></label>
                    <span class="fid-note" :class="{ warn: fidCount(s) < 3 }">
                      {{ fidCount(s) < 3 ? `≥3 marks needed (have ${fidCount(s)})` : `${fidCount(s)} marks` }}
                    </span>
                  </div>

                  <table class="fid-marks">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>x (mm)</th>
                        <th>y (mm)</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(m, i) in fidMarks(s)" :key="i">
                        <td>
                          <input
                            class="cell-input mark-id"
                            :value="m.id"
                            @change="editMark(s, i, 'id', $event.target.value)"
                          />
                        </td>
                        <td>
                          <input
                            class="cell-input"
                            type="number"
                            step="any"
                            :value="Number.isFinite(m.xMm) ? m.xMm : ''"
                            @change="editMark(s, i, 'xMm', $event.target.value, $event.target)"
                          />
                        </td>
                        <td>
                          <input
                            class="cell-input"
                            type="number"
                            step="any"
                            :value="Number.isFinite(m.yMm) ? m.yMm : ''"
                            @change="editMark(s, i, 'yMm', $event.target.value, $event.target)"
                          />
                        </td>
                        <td><button class="remove" title="Remove mark" @click="removeMark(s, i)">×</button></td>
                      </tr>
                    </tbody>
                  </table>
                  <button class="add-mark" @click="addMark(s)">+ Add mark</button>

                  <div class="fid-paste">
                    <textarea
                      class="paste-area"
                      placeholder="Paste calibration: one line per mark — id, xMm, yMm"
                      :value="pasteText[s.id] || ''"
                      @input="pasteText = { ...pasteText, [s.id]: $event.target.value }"
                    ></textarea>
                    <button class="add-mark" @click="applyPaste(s)">Import pasted marks</button>
                  </div>

                  <!-- Detection is an image task and has no calibration prerequisite. -->
                  <div class="fid-auto">
                    <button
                      class="add-mark"
                      title="Detect anonymous fiducial spots without a calibration or marked reference"
                      @click="emit('detect-fiducials', s.id)"
                    >
                      Detect fiducials…
                    </button>
                    <button
                      class="add-mark"
                      title="Map detected raster slots to a certificate or estimate a batch layout"
                      @click="emit('calibrate-fiducials', s.id)"
                    >
                      Calibrate fiducials…
                    </button>
                  </div>
                </div>
              </td>
            </tr>

            <!-- GNSS antenna offset: expandable detail row (Initial mode). -->
            <tr v-if="mode === 'initial' && armOpen.has(s.id)" class="fid-row">
              <td :colspan="totalCols">
                <div class="fid-editor">
                  <div class="fid-io">
                    <label v-for="(axis, i) in ARM_AXES" :key="axis.field"
                      >{{ axis.label }}
                      <input
                        class="cell-input"
                        type="number"
                        step="any"
                        :value="s.gnssLeverArm?.[i] ?? ''"
                        placeholder="0"
                        @change="onEdit(s.id, axis.field, $event)"
                    /></label>
                    <span class="fid-note">metres, from the projection centre to the GNSS antenna</span>
                  </div>
                  <span class="fid-note">
                    Camera axes: x right, y down (in the image), z forward along the view. With an offset, the camera's
                    GNSS position is treated as the antenna's, not the lens's. Metashape's GNSS offset uses y up and z
                    backward: enter its (x, y, z) as (x, −y, −z).
                  </span>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>

      <div v-else class="empty">
        No sensors yet — add images (auto-detected from EXIF) or import a calibration file.
      </div>
    </div>
  </div>
</template>

<style scoped>
.table-wrap {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--bg);
  display: flex;
  flex-direction: column;
}

/* Only the table scrolls (both axes); the toolbar above stays put so a wide table
   can't push the mode buttons out of view horizontally. */
.table-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.toolbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 12px;
  background: var(--panel);
  border-bottom: 1px solid var(--panel-border);
}

.seg {
  display: inline-flex;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  overflow: hidden;
}
.seg-btn {
  background: var(--bg);
  border: none;
  color: var(--text-dim);
  font: inherit;
  font-size: 12px;
  padding: 4px 12px;
  cursor: pointer;
}
.seg-btn + .seg-btn {
  border-left: 1px solid var(--panel-border);
}
.seg-btn.active {
  background: var(--accent);
  color: #fff;
}
.seg-btn:disabled {
  opacity: 0.4;
  cursor: default;
}
.hint {
  font-size: 11px;
  color: var(--text-dim);
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--panel);
  text-align: left;
  padding: 8px 10px;
  font-weight: 600;
  color: var(--text-dim);
  border-bottom: 1px solid var(--panel-border);
  white-space: nowrap;
}

tbody td {
  padding: 4px 10px;
  border-bottom: 1px solid var(--panel-border);
  white-space: nowrap;
  color: var(--text);
}
tbody td.dim {
  color: var(--text-dim);
}
.label-cell {
  min-width: 140px;
}
.label-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.warn-badge {
  flex: none;
  cursor: help;
  font-size: 13px;
  line-height: 1;
  color: #e0a020;
  filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.4));
}
.count {
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.cell-input {
  width: 64px;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  padding: 3px 5px;
  outline: none;
}
.label-input {
  width: 130px;
}
.cell-input:focus {
  border-color: var(--accent);
}
.cell-input:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
/* An empty format cell backed by an EXIF-derived width: dashed border + a muted,
   italic placeholder mark it as auto-filled (used-but-not-user-entered). */
.cell-input.exif-placeholder {
  border-style: dashed;
}
.cell-input.exif-placeholder::placeholder {
  color: var(--text-dim);
  font-style: italic;
  opacity: 1;
}
/* Implied film width that is no standard aerial format (resolveK's filmWidthOk false). */
.cell-input.implied-warn {
  border-color: #e0a020;
}
.cell-input.implied-warn::placeholder {
  color: #e0a020;
}

/* Format cell: input + the optional "Set to 230 mm?" suggestion. */
.format-cell {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}
.format-cell .cell-input {
  width: 88px;
} /* fits a "253 (implied)" placeholder */
.suggest-btn {
  background: rgba(224, 160, 32, 0.12);
  border: 1px solid #e0a020;
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 11px;
  padding: 2px 6px;
  cursor: pointer;
  white-space: nowrap;
}
.suggest-btn:hover {
  background: rgba(224, 160, 32, 0.25);
}
/* Pitch derived from the format: read-only, visibly not an input. */
.derived {
  color: var(--text-dim);
  font-style: italic;
  font-variant-numeric: tabular-nums;
  cursor: help;
}
.ignored-mark {
  color: #e0a020;
  font-style: normal;
  margin-left: 1px;
}

/* Focal cell: numeric input + compact px/mm unit selector. */
.focal-cell {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}
.focal-input {
  width: 52px;
}
.unit-select {
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 11px;
  padding: 3px 2px;
  outline: none;
  cursor: pointer;
}
.unit-select:focus {
  border-color: var(--accent);
}
.unit-static {
  font-size: 11px;
  color: var(--text-dim);
}
.unit-dim {
  font-size: 11px;
  color: var(--text-dim);
}
.model-select {
  max-width: 180px;
}

/* Numeric input without the up/down spinners — stepping makes no sense for
   calibration values, but we keep type=number for numeric keyboards/validation. */
.cell-input[type='number'] {
  -moz-appearance: textfield;
  appearance: textfield;
}
.cell-input[type='number']::-webkit-outer-spin-button,
.cell-input[type='number']::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

/* Fixed tab — checkbox per refinable intrinsic (held constant by the solver). */
.check-cell {
  text-align: center;
}
.fix-check {
  width: 14px;
  height: 14px;
  accent-color: var(--accent);
  cursor: pointer;
  margin: 0;
  vertical-align: middle;
}

.remove {
  background: none;
  border: none;
  color: var(--text-dim);
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  padding: 0 4px;
  border-radius: 4px;
}
.remove:hover {
  color: #e55;
  background: rgba(220, 80, 80, 0.12);
}

.empty {
  padding: 40px;
  text-align: center;
  color: var(--text-dim);
}

/* Film sensor: Kind cell + expandable fiducial editor (F4). */
.kind-cell {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}
.expand-btn {
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text-dim);
  font: inherit;
  font-size: 11px;
  padding: 2px 6px;
  cursor: pointer;
}
.expand-btn.open,
.expand-btn:hover {
  border-color: var(--accent);
  color: var(--text);
}

.fid-row td {
  background: var(--panel);
}
.fid-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 4px;
  max-width: 640px;
}
.fid-io {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: flex-end;
}
.fid-io label {
  display: inline-flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--text-dim);
}
.fid-note {
  font-size: 11px;
  color: var(--text-dim);
  align-self: center;
}
.fid-note.warn {
  color: #e0a020;
}

.fid-marks {
  width: auto;
  border-collapse: collapse;
}
.fid-marks th {
  position: static;
  background: transparent;
  padding: 2px 8px 4px;
  font-size: 11px;
}
.fid-marks td {
  padding: 2px 8px;
  border-bottom: none;
}
.mark-id {
  width: 48px;
}

.add-mark {
  align-self: flex-start;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 11px;
  padding: 4px 10px;
  cursor: pointer;
}
.add-mark:hover:not(:disabled) {
  border-color: var(--accent);
}
.add-mark:disabled {
  opacity: 0.45;
  cursor: default;
}
.fid-auto {
  display: flex;
}
.fid-paste {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.paste-area {
  width: 100%;
  min-height: 60px;
  resize: vertical;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 11px;
  padding: 6px;
  outline: none;
}
.paste-area:focus {
  border-color: var(--accent);
}
</style>
