// What each step of Build Depth Maps does to this project (DepthMapsModal.vue): the
// one-line effects under its numbered steps, from the same rules the run applies
// (stores/reconstruction/depthRun.js resolves Quality with qualityToMaxDim over the
// largest original image).
import { qualityToMaxDim, resolveDepthMethod } from '../dense/depthMap.js'
import { autoMinConsistent } from '../dense/geomFilter.js'
import { DEPTHMAP_QUALITY_META } from '../defaults.user.js'
import { fmtCount, plural } from './format.js'
import { DENSE_TUNING } from '../tuning.js'

const FRACTION = { low: '⅛', medium: '¼', high: '½', ultra: 'all' }

// Each step's effect comes in two lengths (dev/planning/plan-dialog-layout.md): `short`,
// the fact the dialog's step chain shows ("1,500 px · 8 views"), and `long`, the
// sentence an open step shows.
// project: { registered (images with a pose), nativeLong (largest original long side, px),
//            sceneType (what a blank "Consistent views" resolves to), gpu (Settings ▸ Compute
//            asks for the GPU: what "auto" view selection resolves to) }
// What Keep valid depth maps does here. kept: the saved maps a run with these settings
// keeps (core/dense/depthReuse.js reusableDepthMaps).
export function keepMapsEffect(s, { registered = 0, kept = 0 } = {}) {
  if (s.keepMaps === false) return 'Off: every depth map is computed again.'
  if (!kept)
    return `No saved depth map can be kept (none yet, or their cameras or settings changed): all ${fmtCount(registered)} are computed.`
  if (kept >= registered)
    return `All ${plural(kept, 'saved depth map')} are kept: their cameras and settings are unchanged, so nothing is computed.`
  return (
    `${fmtCount(kept)} of ${plural(registered, 'depth map')} are kept (camera and settings unchanged); ` +
    `${plural(registered - kept, 'map')} are computed, and the check across views runs over all of them.`
  )
}

export function depthMapEffects(s, { registered = 0, nativeLong = 0, sceneType = null, gpu = false } = {}) {
  const override = s.maxDim > 0
  const maxDim = override ? s.maxDim : qualityToMaxDim(s.quality, nativeLong)
  const label = DEPTHMAP_QUALITY_META.find((q) => q.id === s.quality)?.label ?? s.quality
  const how = override
    ? 'fixed here'
    : s.quality === 'ultra'
      ? `${label}: the originals' own size`
      : `${label}: ${FRACTION[s.quality] ?? '¼'} of the largest original, ${fmtCount(nativeLong)} px`
  const k = s.bestK > 0 ? `the best ${Math.min(s.bestK, s.maxSources)}` : 'the better half of them (1–4)'
  const resolution = !registered
    ? 'Build the sparse model first: a depth map is computed for each registered image.'
    : `${plural(registered, 'depth map')}, one per registered image, at up to ${fmtCount(maxDim)} px on the long ` +
      `side (${how}). Each is matched against up to ${plural(s.maxSources, 'neighbour')} sharing the most tie ` +
      `points; per pixel, ${k} are averaged. If that does not fit the memory budget (Settings ▸ Compute), the ` +
      'run works at the largest size that does, and says so.'

  const d = 2 * s.window + 1
  const full = resolveDepthMethod(s.method, gpu) === 'full'
  const autoM = (s.method ?? 'auto') === 'auto'
  const viewSel = full
    ? `Full method${autoM ? ' (auto, on the GPU)' : ''}: ACMH view selection, then a pass with planar priors ` +
      'spanning textureless areas, then one that makes each map agree with its neighbours.'
    : `Fast method${autoM ? ' (auto, without a GPU)' : ''}: best-K view selection, one pass.`
  const patchMatch =
    `A ${d}×${d} px correlation window; ${plural(s.iterations, 'propagation sweep')} at the finest level, ` +
    `more at the coarser ones. ${viewSel}`

  const speckle = s.speckleFilter
    ? `Pixels more than ${s.filterRelTol} % from the median depth around them are dropped, and the rest ` +
      'smoothed to it, map by map.'
    : 'Off: each depth map goes on as PatchMatch left it.'

  const angle = s.minGeomAngleDeg > 0 ? `, seen at least ${s.minGeomAngleDeg}° apart,` : ''
  const auto = !(s.minConsistent > 0)
  const views = auto ? autoMinConsistent(sceneType) : s.minConsistent
  const autoNote = auto
    ? ` (auto for ${sceneType === 'object' ? 'an object capture' : 'an aerial / mapping'} project)`
    : ''
  const twoPhoto =
    views > 1 && DENSE_TUNING.filterTwoPhotoStereo
      ? ' Where only two photos see the ground, the other one is enough.'
      : ''
  const crossView = s.geomConsistency
    ? `A pixel stays only if at least ${plural(views, 'other view')}${autoNote} agree${views === 1 ? 's' : ''} on its depth within ` +
      `${s.maxGeomCost} px${angle} and its match scores an NCC of ${s.minNcc} or more.${twoPhoto} Runs once all maps exist.`
    : 'Off: no pixel is checked against other views, so sky and vegetation freckles reach the dense cloud.'

  return {
    resolution: {
      short: registered ? `${fmtCount(maxDim)} px · ${plural(s.maxSources, 'view')}` : 'no sparse model',
      long: resolution,
    },
    patchMatch: { short: `${d}×${d} · ${plural(s.iterations, 'sweep')} · ${full ? 'Full' : 'Fast'}`, long: patchMatch },
    speckle: { short: s.speckleFilter ? `median ${s.filterRelTol} %` : 'off', long: speckle },
    crossView: { short: s.geomConsistency ? `≥ ${plural(views, 'view')} agree` : 'off', long: crossView },
  }
}
