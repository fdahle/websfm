// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../core/i18n/msg.js'
import { storeToRefs } from 'pinia'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { resolveModelFrame } from './useModelFrame.js'
import { frameFromSpec } from '../core/products/frameSpec.js'
import {
  sectionCloud,
  sectionBounds,
  defaultSectionLine,
  sectionToCsv,
  sectionToDxf,
} from '../core/products/cloudSection.js'
import { defaultExportName, exportFileName } from '../core/exportNames.js'
import { downloadBlob } from '../utils/download.js'

// What Classify points and Section add to a request at Run, from the project: the
// frame they work in. Shared by their dialogs' runs (useDialogRuns.js) and their
// workflow blocks (useWorkflowWiring.js), so a block does what the dialog does.
export function useCloudToolRequests() {
  const recon = useReconstructionStore()
  const { currentProjectName } = storeToRefs(useProjectsStore())

  // Classify points works in metres along the product vertical, so it needs the frame
  // a DEM would be built in (THE resolver: georeference > scale bars). A computed cloud
  // in model units is refused: the cloth's lengths would mean nothing. An imported
  // cloud is classified as it is (its own z is up, in its file units, taken as metres).
  // The result opens coloured by class.
  // → { request, note? } | { reason, title } (refused; the caller logs and shows it).
  async function groundRequest(req) {
    const source = recon.clouds.find((c) => c.id === req.sourceIds?.[0])
    if (!source) return { reason: msg('toast.classifyGone'), title: msg('toast.classifyFailed') }
    let frame = null,
      metresPerUnit = 1,
      unitLabel = 'm',
      note = null
    if (source.imported) {
      note = 'Ground filter: an imported cloud is classified in its own coordinates (z up, lengths taken as metres)'
    } else {
      const resolved = await recon.effectiveFrameSpec({})
      if (resolved.unit === 'model') {
        return {
          reason: msg('toast.classifyNoScale'),
          title: msg('toast.classifyMetres'),
        }
      }
      frame = resolved.frameSpec
      metresPerUnit = resolved.frameSpec.metresPerUnit ?? 1
      unitLabel = resolved.unit
    }
    const cameras = [...(recon.mainSparseCloud?.cameras ?? new Map()).values()].map((cam) => ({
      R: cam.R.map((r) => [...r]),
      t: [...cam.t],
    }))
    return {
      note,
      request: {
        ...req,
        settings: { ...req.settings, frame, metresPerUnit, unitLabel, cameras },
        style: { field: 'attribute:classification' },
      },
    }
  }

  // Section's frame for a source cloud: the project CRS when a georeference is fitted
  // for it, else the model's local frame (Z up); an imported cloud, or a project with no
  // sparse model, is cut in its own coordinates. → { frame, spec, unit, … } | null.
  async function sectionFrameFor(source) {
    if (!source || source.imported) return null
    try {
      return await resolveModelFrame(recon, { georef: true })
    } catch {
      return null
    }
  }

  // A Section block's settings → the request settings the dialog emits. A line left at
  // 0, 0 → 0, 0 is "across the middle", and a thickness of 0 is auto (3× the spacing),
  // both worked out in the frame the cloud is cut in.
  // → { settings } | { reason }
  async function sectionRequest(source, { line, thickness, extend }) {
    const fr = await sectionFrameFor(source)
    let [ax, ay, bx, by] = line
    let spacing = 0
    const auto = [ax, ay, bx, by].every((v) => v === 0)
    if (auto || !(thickness > 0)) {
      const def = defaultSectionLine(sectionBounds(source, fr?.frame ?? null), source.count)
      if (!def) return { reason: 'the cloud has no points to cut' }
      if (auto) [ax, ay, bx, by] = [...def.a, ...def.b]
      spacing = def.spacing
    }
    if (!(Math.hypot(bx - ax, by - ay) > 0)) return { reason: 'the section line has two equal ends' }
    return {
      settings: {
        a: [ax, ay],
        b: [bx, by],
        thickness: thickness > 0 ? thickness : 3 * spacing,
        extend: !!extend,
        frame: fr?.spec ?? null,
        unitLabel: fr ? fr.unit : source.imported ? 'file units' : 'model units',
      },
    }
  }

  // The slice's 2D profile as a download (CSV or DXF). The profile is recomputed from
  // the (small) slice itself, so the worker's result stays a plain cloud like every
  // other edit; the thickness grows a hair so no kept point falls out on rounding.
  function downloadSectionProfile(slice, settings, format, fileName = '') {
    if (!slice?.count || format === 'none') return
    const { frame, ...rest } = settings
    const section = sectionCloud(slice, {
      ...rest,
      frame: frame ? frameFromSpec(frame) : null,
      thickness: rest.thickness * 1.000001,
    })
    const base = exportFileName(fileName, defaultExportName('section', { base: currentProjectName.value || 'project' }))
    if (format === 'dxf') downloadBlob(`${base}.dxf`, sectionToDxf(section), 'application/dxf')
    else downloadBlob(`${base}.csv`, sectionToCsv(section), 'text/csv;charset=utf-8')
  }

  return { groundRequest, sectionRequest, downloadSectionProfile }
}
