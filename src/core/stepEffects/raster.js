// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Build DEM and Build Orthophoto does to this project (DemModal.vue,
// OrthoModal.vue): the one-line effects under their numbered steps, as messages
// (core/i18n/<lang>/raster.js). The grid line reads the store's size estimate
// (estimateRasterSize), the same one the run builds.
import { demPointClasses, lasClassProse } from '../products/cloudStyle.js'
import { scoped } from '../i18n/msg.js'
import { RASTER_TUNING } from '../tuning.js'
import { DEM_PLANE_MAX } from '../products/rasterSize.js'

const R = scoped('raster')
// A cell size to three figures, whole from 100 up; the catalogue formats the number.
const roundGsd = (g) => (g >= 100 ? Math.round(g) : +g.toPrecision(3))
const yes = (b) => (b ? 'yes' : 'no')

// The frame a raster is built in: 'project' (the project CRS) or 'local'.
export function frameText(crs, { projectCrs = null, hasScale = false } = {}) {
  if (crs === 'project') return projectCrs || R('frame.project')
  return R(hasScale ? 'frame.localMetres' : 'frame.local')
}

// `estimate`: 'loading' | null | { unavailable } | { width, height, gsd, approx }.
// `frame`: frameText's words, or null for an orthophoto on a DEM (its frame and grid).
// `note`: what Auto chose, after a size.
export function gridEffect({ estimate, unit, frame, extent, note = '' }) {
  const where = frame ? R('grid.where', { frame }) : R('grid.onDem')
  const over = extent === 'all' ? R('grid.all') : extent === 'core' ? R('grid.core') : ''
  if (estimate === 'loading') return R('grid.loading', { where })
  if (!estimate) return R('grid.plain', { where, over })
  if (estimate.unavailable) return R('grid.unavailable', { where, over, reason: estimate.unavailable })
  return R('grid.size', {
    approx: yes(estimate.approx),
    w: estimate.width,
    h: estimate.height,
    gsd: roundGsd(estimate.gsd),
    unit,
    where,
    over,
    note,
  })
}

const isAuto = (s) => !(s.sizeBy === 'px' ? s.longSide > 1 : s.gsd > 0)
const hasSize = (e) => !!e && typeof e === 'object' && e.width > 0

// What Auto chose for a DEM: about one point per cell, in blocks past one plane.
export function demAutoNote(s, estimate) {
  if (!isAuto(s) || !hasSize(estimate)) return ''
  const side = Math.max(estimate.width, estimate.height)
  return R('auto.dem', {
    held: estimate.coarsened ? R('auto.demHeld', { px: RASTER_TUNING.demAutoMaxSide }) : '',
    blocks: side > DEM_PLANE_MAX ? R('auto.demBlocks') : '',
  })
}

// What Auto chose for an orthophoto: a cell of a few photo pixels, or the surface's cells.
export function orthoAutoNote(s, estimate, unit) {
  if (!isAuto(s) || !hasSize(estimate)) return ''
  if (estimate.auto === 'photos' && estimate.photoGsd > 0) {
    const px = estimate.gsd / estimate.photoGsd
    return R('auto.photos', {
      px: +px.toPrecision(2),
      gsd: roundGsd(estimate.photoGsd),
      unit,
      held:
        px > RASTER_TUNING.orthoAutoPhotoPx * 1.05 ? R('auto.photosHeld', { px: RASTER_TUNING.orthoAutoMaxSide }) : '',
    })
  }
  return R('auto.surface')
}

const fillMethod = (m) => (m === 'nearest' ? 'nearest' : 'idw')

// Build DEM. `source`: { kind, name, count, streamed, outdated } of the cloud the run
// reads (`outdated`: built on an input that has changed since, productSet.js).
export function demEffects(s, { source = null, estimate = null, unit, frame } = {}) {
  const ground = s.points === 'ground'
  const classes = demPointClasses(s)
  const points =
    classes && !classes.length
      ? R('dem.effect.noClass')
      : !source
        ? R(classes ? 'dem.effect.noClassified' : 'dem.effect.noCloud')
        : R('dem.effect.points', {
            n: source.count,
            kind: source.kind === 'dense' ? 'dense' : 'sparse',
            name: source.name ? R('dem.effect.name', { name: source.name }) : '',
            streamed: yes(source.streamed),
            outdated: yes(source.outdated),
            what: ground
              ? R('dem.effect.ground')
              : classes
                ? R('dem.effect.classes', { names: classes.map(lasClassProse) })
                : R('dem.effect.all'),
          })

  const grid = gridEffect({ estimate, unit, frame, extent: s.extent, note: demAutoNote(s, estimate) })

  const agg = ['max', 'median', 'mean', 'min'].includes(s.aggregate) ? R(`dem.effect.agg.${s.aggregate}`) : s.aggregate
  const cells = estimate && typeof estimate === 'object' && estimate.width ? estimate.width * estimate.height : 0
  const perCell = source && cells ? source.count / cells : null
  // Below about one point in two cells, most cells are empty until the fill step.
  const cell =
    perCell == null
      ? R('dem.effect.cell', { agg })
      : perCell >= 0.5
        ? R('dem.effect.cellMany', { n: Math.max(1, Math.round(perCell)), agg })
        : R('dem.effect.cellFew', { n: Math.round(1 / perCell), agg })

  const fill =
    s.fillMethod === 'none'
      ? R('dem.effect.fillOff', { holes: yes(s.fillHoles) })
      : R('dem.effect.fillOn', { r: s.fillRadius, method: fillMethod(s.fillMethod), holes: yes(s.fillHoles) })
  return { points, grid, cell, fill }
}

const surfaceWord = (id) => R(`ortho.surfaces.word.${['dem', 'mesh', 'plane'].includes(id) ? id : 'dem'}`)

// Build Orthophoto. `surface`: the chosen entry of the store's orthoSurfaces;
// `costCeiling`: the cost above which the depth maps already dropped pixels (or null).
export function orthoEffects(s, { surface = null, estimate = null, unit, frame, costCeiling = null } = {}) {
  const surfaceLine = !surface?.available
    ? R('ortho.effect.noSurface')
    : R('ortho.effect.surface', {
        surface: surfaceWord(s.surface),
        detail: surface.detail ? R('ortho.effect.detail', { detail: surface.detail }) : '',
        plane: yes(s.surface === 'plane'),
      })

  const grid = gridEffect({
    estimate,
    unit,
    frame,
    extent: s.surface === 'dem' ? null : s.extent,
    note: orthoAutoNote(s, estimate, unit),
  })

  const cost = !(s.maxCost > 0)
    ? R('ortho.effect.costAll')
    : costCeiling != null && s.maxCost >= costCeiling
      ? R('ortho.effect.costMoot', { cost: s.maxCost, ceiling: costCeiling })
      : R('ortho.effect.costLimit', { cost: s.maxCost })
  const visibility = R('ortho.effect.visibility', { tol: s.depthTolRel, cost })

  const blend =
    s.blend === 'best' || s.blend === 'average'
      ? R(`ortho.effect.${s.blend}`)
      : s.blend !== 'mosaic'
        ? ''
        : R('ortho.effect.mosaic', {
            seams: R(s.seamline === 'graphcut' ? 'ortho.effect.seamsGraph' : 'ortho.effect.seamsNadir'),
            balance: R(s.colourBalance ? 'ortho.effect.balanceOn' : 'ortho.effect.balanceOff'),
            blend:
              s.seamBlend === 'multiband'
                ? R('ortho.effect.multiband')
                : s.seamWidth > 0
                  ? R('ortho.effect.feather', { w: s.seamWidth })
                  : R('ortho.effect.hard'),
          })

  const fill =
    s.fillMethod === 'none'
      ? R('ortho.effect.fillOff')
      : R('ortho.effect.fillOn', { r: s.fillRadius, method: fillMethod(s.fillMethod) })
  return { surface: surfaceLine, grid, visibility, blend, fill }
}

// The grid's short fact: its size, or what stands in for it.
function gridShort(estimate, unit) {
  if (estimate === 'loading') return R('grid.sizing')
  if (!estimate || estimate.unavailable) return R('grid.grid')
  return R('grid.short', {
    approx: yes(estimate.approx),
    w: estimate.width,
    h: estimate.height,
    gsd: roundGsd(estimate.gsd),
    unit,
  })
}

// The steps' short facts for Build DEM's step chain (≤ SHORT_MAX characters).
export function demShorts(s, { source = null, estimate = null, unit } = {}) {
  const classes = demPointClasses(s)
  return {
    points: R(
      !source
        ? 'dem.short.noCloud'
        : s.points === 'ground'
          ? 'dem.short.ground'
          : classes
            ? 'dem.short.classes'
            : 'dem.short.all',
    ),
    grid: gridShort(estimate, unit),
    cell: ['max', 'median', 'mean', 'min'].includes(s.aggregate) ? R(`dem.short.agg.${s.aggregate}`) : s.aggregate,
    fill:
      s.fillMethod === 'none'
        ? R(s.fillHoles ? 'dem.short.enclosed' : 'dem.short.gapsStay')
        : R('dem.short.fill', { method: fillMethod(s.fillMethod), r: s.fillRadius, holes: yes(s.fillHoles) }),
  }
}

// The steps' short facts for Build Orthophoto's step chain.
export function orthoShorts(s, { surface = null, estimate = null, unit } = {}) {
  return {
    surface: surface?.available ? R('ortho.short.surface', { surface: surfaceWord(s.surface) }) : R('ortho.short.none'),
    grid: gridShort(estimate, unit),
    visibility: R('ortho.short.visibility', {
      tol: s.depthTolRel,
      cost: s.maxCost > 0 ? R('ortho.short.cost', { cost: s.maxCost }) : '',
    }),
    blend:
      s.blend === 'best'
        ? R('ortho.short.best')
        : s.blend !== 'mosaic'
          ? R('ortho.short.average')
          : R('ortho.short.mosaic', {
              seam: s.seamline === 'graphcut' ? 'graphcut' : 'nadir',
              blend: s.seamBlend === 'multiband' ? 'multiband' : 'feather',
            }),
    fill:
      s.fillMethod === 'none'
        ? R('ortho.short.gapsStay')
        : R('ortho.short.fill', { method: fillMethod(s.fillMethod), r: s.fillRadius }),
  }
}
