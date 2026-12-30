// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The rows of the assistant's read_project_data tool (core/assistant/projectTables.js),
// gathered from the stores and the Quality Report's figures (useQualityReport.js), so
// the assistant reads the same numbers the report shows. Only names, counts and
// measures: a photo's GPS is a yes or no, never its position.
import { useImagesStore } from '../stores/useImagesStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useQualityReport } from './useQualityReport.js'
import { secondaryModelOf } from '../core/eval/imageStats.js'
import { hasExifGps } from '../core/io/gpsTag.js'

/** table: 'photos' | 'sensors' | 'gcps' → the data projectTable reads. */
export async function assistantProjectData(table) {
  const imagesStore = useImagesStore()
  const sensorsStore = useSensorsStore()
  const images = imagesStore.images
  const sensors = sensorsStore.sensors
  const recon = useReconstructionStore()
  const qr = useQualityReport()
  const cameras = qr.cameras.value ?? new Map()

  if (table === 'photos') {
    const sensorLabel = new Map(sensors.map((s) => [s.id, s.label]))
    const residuals = new Map(cameras.size ? qr.perImage.value.map((r) => [r.uuid, r]) : [])
    const graph = qr.graph.value
    const other = secondaryModelOf(recon.clouds)
    return {
      photos: images.map((im) => {
        const r = residuals.get(im.uuid)
        return {
          name: im.name,
          sensor: sensorLabel.get(im.sensorId) ?? null,
          enabled: im.enabled !== false,
          width: im.meta?.width ?? null,
          height: im.meta?.height ?? null,
          kpCount: im.kpCount ?? null,
          degree: graph?.degrees?.get(im.uuid) ?? (graph ? 0 : null),
          componentIndex: graph?.componentIndex?.get(im.uuid) ?? null,
          masked: !!im.mask,
          otherModel: other?.get(im.uuid) ?? null,
          inModel: cameras.has(im.uuid),
          nObs: r?.nObs ?? null,
          rmsPx: r?.rmsPx ?? null,
          maxPx: r?.maxPx ?? null,
          gps: hasExifGps(im.meta),
        }
      }),
    }
  }

  if (table === 'sensors') {
    const refined = new Map(qr.sensorRows.value.map((r) => [r.id, r]))
    return {
      sensors: sensors.map((s) => {
        const r = refined.get(s.id)
        return {
          label: s.label,
          width: s.width ?? null,
          height: s.height ?? null,
          photos: images.filter((im) => im.sensorId === s.id).length,
          registered: r?.nCams ?? 0,
          distortionModel: s.distortionModel ?? null,
          pixelSize: s.pixelSize ?? null,
          nominalFx: r?.nominalFx ?? null,
          refinedFx: r?.refinedFx ?? null,
          deltaPct: r?.delta?.deltaPct ?? null,
        }
      }),
    }
  }

  if (table === 'gcps') {
    const report = recon.georef ? ((await recon.gcpAccuracyReport()) ?? []) : []
    const byId = new Map(report.map((g) => [g.gcpId, g]))
    return {
      georeferenced: !!recon.georef,
      crsUnit: qr.crsUnit.value ?? 'm',
      gcps: useGcpsStore().gcps.map((g) => {
        const r = byId.get(g.id)
        const px = (r?.observations ?? []).map((o) => o.reprojPx).filter(Number.isFinite)
        return {
          name: g.name,
          role: g.role ?? 'control',
          enabled: g.enabled !== false,
          marks: g.observations?.length ?? 0,
          views: r?.viewCount ?? null,
          dx: r?.dx ?? null,
          dy: r?.dy ?? null,
          dz: r?.dz ?? null,
          dTotal: r?.dTotal ?? null,
          reprojPx: px.length ? Math.sqrt(px.reduce((a, v) => a + v * v, 0) / px.length) : null,
          normalized: r?.normalized ?? null,
          looTotal: r?.looTotal ?? null,
        }
      }),
    }
  }
  return {}
}
