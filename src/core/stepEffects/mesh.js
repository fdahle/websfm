// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Build Mesh does to this project (MeshModal.vue): the one-line
// effects under its numbered steps, in the order core/products/mesh.js runs them —
// solve, trim, refill small holes, drop floating pieces, colour — then the texture
// baked from the photos (Texture Mesh's run, stores/reconstruction/meshRun.js). Each line
// is a message (core/i18n); its words are in core/i18n/<lang>/mesh.js.
import { fmtCount } from './format.js'
import { msg, scoped } from '../i18n/msg.js'
import { autoMeshDepth, predictMeshTriangles } from '../products/mesh.js'
import { MESH_TUNING } from '../tuning.js'
import { TEXTURE_DEFAULTS, TEXTURE_PRESETS } from '../defaults.user.js'

const M = scoped('mesh')

// The texture card's name and what it bakes at (TEXTURE_PRESETS over the defaults).
function textureCard(id) {
  const known = id in TEXTURE_PRESETS
  const t = { ...TEXTURE_DEFAULTS, ...(TEXTURE_PRESETS[id] ?? {}) }
  const scale = t.maxScale === 1 ? 'native' : t.maxScale === 0.5 ? 'half' : 'quarter'
  return {
    label: msg(`textureMesh.preset.${known ? id : 'high'}.label`),
    scale: M(`effect.texture.scale.${scale}`),
    pages: t.maxPages,
  }
}

// A triangle count as people say it: 650 k, 1.2 M.
export function fmtTriangles(n) {
  if (n >= 1e6) return `${Number((n / 1e6).toPrecision(2))} M`
  if (n >= 1e3) return `${Math.round(n / 1e3).toLocaleString('en-US')} k`
  return fmtCount(n)
}

// The same, as a message in the user's language (650 Tsd., 1,2 Mio.).
export function triCount(n) {
  if (n >= 1e6) return M('tri.m', { n: Number((n / 1e6).toPrecision(2)) })
  if (n >= 1e3) return M('tri.k', { n: Math.round(n / 1e3) })
  return M('tri.n', { n })
}

// The depth this run solves at and what it makes: Auto's pick from `basis` ({ count,
// spacing, extent }, MeshModal's meshDepthInputs), or the depth set. Null fields where
// the basis is unknown (an imported cloud's spacing is estimated by the run).
export function meshDepthPlan(s, basis = null) {
  const known = basis && basis.count > 0 && basis.spacing > 0 && basis.extent > 0
  if (s.depth > 0) {
    const triangles = known ? predictMeshTriangles(s.depth, basis) : null
    return {
      auto: false,
      depth: s.depth,
      triangles,
      leafSpacings: known ? basis.extent / 2 ** s.depth / basis.spacing : null,
    }
  }
  if (!known) return { auto: true, depth: null, triangles: null, leafSpacings: null }
  const a = autoMeshDepth(basis, s)
  return { auto: true, depth: a.depth, triangles: a.triangles, leafSpacings: a.leaf / basis.spacing, limit: a.limit }
}

// source: { name, count } of the dense cloud meshed, or null; basis: meshDepthPlan's;
// cameras: the registered photos the texture is baked from.
export function meshEffects(s, { source = null, basis = null, cameras = 0 } = {}) {
  const plan = meshDepthPlan(s, basis)
  const leaves = plan.leafSpacings ? M('effect.leaves', { n: Number(plan.leafSpacings.toPrecision(2)) }) : null
  const about = plan.triangles ? M('effect.about', { tri: triCount(plan.triangles) }) : null
  const what = leaves && about ? M('effect.what', { leaves, about }) : (leaves ?? about)
  const depth = !plan.auto
    ? what
      ? M('effect.depth.fixed', { depth: s.depth, what })
      : M('effect.depth.fixedBare', { depth: s.depth })
    : plan.depth == null
      ? M('effect.depth.unknown', { leaf: s.leafSpacings, max: triCount(s.maxTriangles) })
      : plan.limit === 'triangles'
        ? M('effect.depth.triangles', { depth: plan.depth, what, max: triCount(s.maxTriangles) })
        : M('effect.depth.leaves', { depth: plan.depth, what, leaf: s.leafSpacings })
  const solve = !source
    ? M('effect.solve.none')
    : M('effect.solve.on', {
        n: source.count,
        name: source.name,
        depth,
        w: s.screening,
        smoothest: s.screening === 0 ? 'yes' : 'no',
        tiles: M(s.tiles === 'off' ? 'effect.solve.onePiece' : 'effect.solve.tiles'),
        heavy: plan.triangles > MESH_TUNING.warnTriangles ? M('effect.solve.heavy') : '',
      })

  const dist = s.distanceTrim > 0 ? M('effect.dist', { n: s.distanceTrim }) : null
  const mode = s.trim === 'strong' ? 'strong' : 'gentle'
  const trim =
    s.trim === 'off'
      ? dist
        ? M('effect.trim.offExcept', { dist })
        : M('effect.trim.off')
      : dist
        ? M(`effect.trim.${mode}Dist`, { dist })
        : M(`effect.trim.${mode}`)

  const holes = M(s.trim === 'off' ? 'effect.holes.notUsed' : s.fillHoles ? 'effect.holes.on' : 'effect.holes.off')

  const floaters = s.removeFloaters ? M('effect.floaters.on', { pct: s.minPiecePct }) : M('effect.floaters.off')

  const textured = s.texture && cameras ? 'yes' : 'no'
  const colour = M(s.colorize ? 'effect.colour.on' : 'effect.colour.off', { texture: textured })

  const card = textureCard(s.textureQuality)
  const texture = !s.texture
    ? M('effect.texture.off')
    : !cameras
      ? M('effect.texture.notUsed')
      : M('effect.texture.on', { n: cameras, scale: card.scale, pages: card.pages })
  return { solve, trim, holes, floaters, colour, texture }
}

// The steps' short facts for Build Mesh's step chain (≤ SHORT_MAX characters).
export function meshShorts(s, { source = null, basis = null, cameras = 0 } = {}) {
  const plan = meshDepthPlan(s, basis)
  const auto = plan.auto ? 'yes' : 'no'
  const solve = !source
    ? M('short.noSource')
    : plan.depth == null
      ? M('short.autoDepth', { max: triCount(s.maxTriangles) })
      : plan.triangles
        ? M('short.depth', { depth: plan.depth, auto, tri: triCount(plan.triangles) })
        : M('short.depthScreening', { depth: plan.depth, auto, w: s.screening })
  const off = msg('common.off')
  return {
    solve,
    trim: s.trim === 'off' ? off : M(`short.trim.${s.trim === 'strong' ? 'strong' : 'gentle'}`),
    holes: s.trim === 'off' ? M('short.nothingTrimmed') : s.fillHoles ? M('short.holesClosed') : off,
    floaters: s.removeFloaters ? M('short.floaters', { pct: s.minPiecePct }) : off,
    colour: s.colorize ? M('short.colour') : off,
    texture: !s.texture
      ? off
      : !cameras
        ? M('short.noPhotos')
        : M('short.texture', { card: textureCard(s.textureQuality).label, n: cameras }),
  }
}
