// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { toRaw } from 'vue'
import { makeFrameModelResolver, makePinholeToMark } from '../../core/sfm/displayFrame.js'
import { similarityForExport } from '../../core/products/exportFrame.js'
import { applySimilarity } from '../../core/products/georef.js'
import { ensureProjection, transform, metresPerCrsUnit, isGeographic } from '../../core/crs.js'
import { heightShifter } from '../../core/verticalDatum.js'
import { stem } from '../../core/io/nameMatch.js'
import { isGroundControl } from '../../core/io/gcp.js'
import {
  fitMetashapeFilm,
  fitMetashapeFrame,
  metashapeFiducialMarks,
  metashapeFiducials,
  metashapeCameraFrames,
  metashapeGeoFrame,
  buildMetashapeXml,
  WGS84_WKT,
  LOCAL_WKT,
} from '../../core/io/metashapeXml.js'
import { downloadBlob } from '../../utils/download.js'
import { defaultExportName, exportFileName } from '../../core/exportNames.js'
import { pluralize } from '../../core/textFormat.js'

// A lens with the frame's b1, b2 (distortion.js): Metashape's frame model holds them.
const hasFrameTerms = (d) => !!d && !d.fisheye && !!(d.b1 || d.b2)

// Export ▸ SfM Project ▸ Metashape XML: the registered cameras, their calibration and
// the GCPs with their marks and the scale bars between them, as the document Metashape's Export Markers writes
// (core/io/metashapeXml.js buildMetashapeXml), so File ▸ Import ▸ Import Cameras and
// Import Markers read it. Georeferenced, the chunk is WGS 84 with ellipsoidal heights;
// otherwise a local frame in the export frame's units.
//
// Each camera group becomes one Metashape sensor: Metashape's frame model fitted to the
// group's whole lens (its own model and any self-calibrated terms on top), the misfit
// logged. A film group becomes a film camera: its calibration in the certificate's mm,
// the certificate's marks as fiducial markers, each placed in every scan where its
// solved fiducial transform puts it, so Metashape's affine per scan is WebSfM's. A scan
// whose sensor has fewer than three marks with mm is left out.
export function createMetashapeExport({
  currentCrs,
  images,
  sensors,
  sparseCloud,
  summary,
  gcps,
  scaleBars = null,
  effectiveFrameSpec,
  log,
  projectBase,
}) {
  async function doExportMetashape({ fileName } = {}) {
    const cloud = sparseCloud()
    const cameras = cloud?.cameras
    if (!cameras?.size) {
      log('Metashape export: no registered cameras', 'warn', 'Export')
      return
    }
    const own = sparseCloud()?.calibration
    const frameModel = makeFrameModelResolver({
      calibration: own ? toRaw(own) : null,
      summary: toRaw(summary?.value ?? null),
      sensors: sensors.value,
    })
    const sensorById = new Map(sensors.value.map((s) => [s.id, s]))

    // Cameras and their lens groups.
    const groups = new Map()
    const out = []
    let skippedFilm = 0
    for (const img of images.value) {
      const cam = cameras.get(img.uuid)
      if (!cam?.K) continue
      const fm = frameModel(img)
      if (fm.fiducial) {
        const frame = fm.fiducial.frame
        const marks = (sensorById.get(img.sensorId)?.fiducialCalibration?.marks ?? []).filter(
          (m) => Number.isFinite(m?.xMm) && Number.isFinite(m?.yMm),
        )
        if (!(frame?.pitchMm > 0) || marks.length < 3) {
          skippedFilm++
          continue
        }
        const key = JSON.stringify(['film', img.sensorId, cam.K, fm.dist, fm.selfCal, frame])
        if (!groups.has(key))
          groups.set(key, {
            id: groups.size,
            img,
            K: cam.K,
            fm,
            width: frame.width,
            height: frame.height,
            frame,
            marks,
          })
        out.push({ img, cam, sensorId: groups.get(key).id, fiducial: fm.fiducial })
        continue
      }
      const width = img.meta?.width,
        height = img.meta?.height
      if (!(width > 0 && height > 0)) continue
      const key = JSON.stringify([img.sensorId ?? img.uuid, cam.K, fm.dist, fm.selfCal, width, height])
      if (!groups.has(key)) groups.set(key, { id: groups.size, img, K: cam.K, fm, width, height })
      out.push({ img, cam, sensorId: groups.get(key).id })
    }
    if (!out.length) {
      log(
        'Metashape export: no camera to write' +
          (skippedFilm ? ' (the film scans need a camera certificate with three or more fiducial marks)' : ''),
        'warn',
        'Export',
      )
      return
    }

    const msSensors = []
    for (const g of groups.values()) {
      const s = g.img.sensorId != null ? sensorById.get(g.img.sensorId) : null
      const label = `${s?.label ?? g.img.name}${groups.size > 1 && s ? ` #${g.id + 1}` : ''}`
      const base = { id: g.id, label, width: g.width, height: g.height, pixelSize: s?.pixelSize ?? null }
      if (g.frame) {
        const toMark = makePinholeToMark({ K: g.K, dist: g.fm.dist, selfCal: g.fm.selfCal })
        const fit = fitMetashapeFilm(toMark, g.K, g.frame, { frameTerms: hasFrameTerms(g.fm.dist) })
        if (fit.rmsPx > 0.05)
          log(
            `Metashape export: the lens of ${label} fits Metashape's model to ${fit.rmsPx.toFixed(2)} px RMS ` +
              `(${fit.maxPx.toFixed(2)} px at most)`,
            'warn',
            'Export',
          )
        msSensors.push({ ...base, pixelSize: g.frame.pitchMm, film: true, type: 'frame', calibration: fit.calibration })
        continue
      }
      if (g.fm.dist?.fisheye && !g.fm.selfCal) {
        const d = g.fm.dist
        msSensors.push({
          ...base,
          type: 'fisheye',
          calibration: {
            f: g.K.fy,
            cx: g.K.cx + 0.5 - g.width / 2,
            cy: g.K.cy + 0.5 - g.height / 2,
            k1: d.k1,
            k2: d.k2,
            k3: d.k3,
            k4: d.k4,
          },
        })
        continue
      }
      const toMark = makePinholeToMark({ K: g.K, dist: g.fm.dist, selfCal: g.fm.selfCal })
      const fit = fitMetashapeFrame(toMark, g.K, g.width, g.height, { frameTerms: hasFrameTerms(g.fm.dist) })
      if (fit.rmsPx > 0.05)
        log(
          `Metashape export: the lens of ${label} fits Metashape's model to ${fit.rmsPx.toFixed(2)} px RMS ` +
            `(${fit.maxPx.toFixed(2)} px at most)`,
          'warn',
          'Export',
        )
      msSensors.push({ ...base, type: 'frame', calibration: fit.calibration })
    }

    // The frame the cameras go into.
    // The georeference when there is one, fitted now if it has not been yet (as a DEM
    // run does): a project in a projected CRS goes to Metashape georeferenced.
    let resolved = await effectiveFrameSpec?.()
    const projectCrs = currentCrs?.value
    if (resolved?.source !== 'georef' && projectCrs && projectCrs !== 'local' && !isGeographic(projectCrs))
      resolved = await effectiveFrameSpec?.({ crs: projectCrs })
    const { sim, crs, source } = similarityForExport(resolved)
    let geo = null,
      toWgs = null
    const notes = []
    if (source === 'georef' && crs && crs !== 'local') {
      await ensureProjection(crs)
      const unit = metresPerCrsUnit(crs) || 1
      const datum = resolved?.verticalDatum ?? 'unknown'
      const shift = await heightShifter(datum, 'ellipsoidal').catch(() => null)
      if (!shift) notes.push(`heights written as they are (${datum}), not converted to ellipsoidal`)
      // East/north/up at a place → the export frame's axes: the grid's convergence
      // there, or, in a local tangent frame, the convergence at its origin.
      geo = metashapeGeoFrame({
        toLonLat: (xy) => transform(xy, crs, 'EPSG:4326'),
        fromLonLat: (ll) => transform(ll, 'EPSG:4326', crs),
        sim,
        metresPerUnit: unit,
        heightShift: shift,
      })
      toWgs = geo.toWgs
    }
    const frames = metashapeCameraFrames(
      out.map((o) => o.cam),
      sim,
      applySimilarity,
      geo,
    )

    // Markers: the GCPs and markers with marks on the exported photos.
    const camIndex = new Map(out.map((o, i) => [o.img.id, i]))
    const markers = []
    for (const g of gcps.value) {
      const locations = (g.observations ?? [])
        .filter((o) => camIndex.has(o.imageId) && Number.isFinite(o.px) && Number.isFinite(o.py))
        .map((o) => ({ cameraId: camIndex.get(o.imageId), x: o.px, y: o.py }))
      let reference = null
      if (geo && g.role !== 'marker' && Number.isFinite(g.x) && Number.isFinite(g.y)) {
        const shiftG = await heightShifter(g.verticalDatum ?? 'unknown', 'ellipsoidal').catch(() => null)
        const [lon, lat, h] = toWgs([g.x, g.y, g.z ?? 0], shiftG)
        // Accuracies in the project CRS's units, Metashape's in metres.
        const acc = [g.accuracyX, g.accuracyY].filter((v) => v > 0).map((v) => v * geo.metresPerUnit)
        reference = {
          x: lon,
          y: lat,
          z: h,
          sxy: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null,
          sz: g.accuracyZ > 0 ? g.accuracyZ * geo.metresPerUnit : null,
          // Control in Metashape only where it is in WebSfM: not a GCP turned off, nor
          // one without a height (written at 0 here, it would pull the block down).
          enabled: isGroundControl(g),
        }
      }
      if (!reference && !locations.length) continue
      markers.push({ id: markers.length, label: g.name, reference, locations, gcpId: g.id })
    }

    // Film groups' fiducial markers: the certificate's marks, placed in each scan by its
    // solved transform. A transform that is not affine is approximated by Metashape's.
    let fiducialMisfit = 0
    for (const g of groups.values()) {
      if (!g.frame) continue
      const fids = metashapeFiducials(g.marks, g.frame)
      const locs = fids.map(() => [])
      out.forEach((o, i) => {
        if (o.sensorId !== g.id) return
        const r = metashapeFiducialMarks(g.marks, g.frame, o.fiducial.transform ?? o.fiducial.A)
        if (r.maxPx > fiducialMisfit) fiducialMisfit = r.maxPx
        r.locations.forEach((l, k) => l && locs[k].push({ cameraId: i, x: l.x, y: l.y }))
      })
      fids.forEach((f, k) =>
        markers.push({
          id: markers.length,
          label: f.label,
          fiducialOf: g.id,
          reference: { x: f.x, y: f.y, z: 0, enabled: true },
          locations: locs[k],
        }),
      )
    }
    if (fiducialMisfit > 0.1)
      log(
        `Metashape export: Metashape's affine film transform is up to ${fiducialMisfit.toFixed(2)} px from the scans' ` +
          'fitted fiducial transforms, which are not affine',
        'warn',
        'Export',
      )

    // Scale bars between exported markers or cameras; a bar left out of the fit is a check.
    const markerIndex = new Map(markers.map((m) => [m.gcpId, m.id]))
    const end = (e) =>
      e?.kind === 'marker'
        ? markerIndex.has(e.id) && { markerId: markerIndex.get(e.id) }
        : e?.kind === 'camera' && camIndex.has(e.id) && { cameraId: camIndex.get(e.id) }
    const scalebars = []
    for (const b of scaleBars?.value ?? []) {
      const a = end(b.a),
        c = end(b.b)
      if (!a || !c || !(b.knownDistanceM > 0)) continue
      scalebars.push({ label: b.name, a, b: c, distance: b.knownDistanceM, accuracy: b.accuracyM, enabled: b.enabled })
    }

    const xml = buildMetashapeXml({
      sensors: msSensors,
      cameras: out.map((o, i) => ({
        id: i,
        label: stem(o.img.name),
        sensorId: o.sensorId,
        enabled: o.img.enabled !== false,
        transform: frames.transforms[i],
      })),
      markers,
      scalebars,
      chunk: frames.chunk,
      wkt: geo ? WGS84_WKT : LOCAL_WKT,
      label: projectBase(),
    })
    const name = exportFileName(fileName, defaultExportName('colmap', { format: 'metashape', base: projectBase() }))
    downloadBlob(`${name}.xml`, xml, 'application/xml')
    const filmScans = out.filter((o) => o.fiducial).length
    log(
      `Exported ${pluralize(out.length, 'camera')}${filmScans ? ` (${pluralize(filmScans, 'film scan')} with fiducials)` : ''}, ${pluralize(msSensors.length, 'calibration')} and ` +
        `${pluralize(markers.filter((m) => m.fiducialOf == null).length, 'marker')}${scalebars.length ? `, ${pluralize(scalebars.length, 'scale bar')}` : ''} for Metashape ${geo ? 'in WGS 84' : 'in a local frame'}` +
        (skippedFilm ? `; ${pluralize(skippedFilm, 'film scan')} without a certificate's marks left out` : '') +
        (notes.length ? `; ${notes.join('; ')}` : ''),
      'success',
      'Export',
    )
  }

  return { doExportMetashape }
}
