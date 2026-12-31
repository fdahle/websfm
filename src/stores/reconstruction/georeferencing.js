// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, ref, watch } from 'vue'
import {
  fitGeoreference,
  applySimilarity,
  similarityPrecision,
  frameFromSimilarity,
  stripRollOpen,
  viewAxisPairs,
} from '../../core/products/georef.js'
import { opkMatrix } from '../../core/footprint.js'
import { coregisteredSimilarity } from '../../core/products/demCoregistration.js'
import { describeCoregistration } from '../../core/stepEffects/coregister.js'
import { buildMetricFrame, NON_CONFORMAL_LIMIT } from '../../core/products/localFrame.js'
import { cameraCenter } from '../../core/sfm/geometry.js'
import { triangulateAllGcps } from '../../core/sfm/gcpTriangulation.js'
import { gcpGuidesForImage, gcpEstimateForImage } from '../../core/sfm/gcpGuides.js'
import { gcpsInPinholeFrame, guideToScan, makePinholeToMark } from '../../core/sfm/displayFrame.js'
import { isGeographic, ensureProjection, transform, metresPerCrsUnit, linearCrsUnit } from '../../core/crs.js'
import { accuracySnapshot, withSnapshot, accuracyLogText } from '../../core/eval/accuracySnapshot.js'
import {
  normalizedGroundResidual,
  precisionFromGcp,
  covarianceFromGcp,
  normalizedWithCovariance,
  addCovariance,
  subCovariance,
} from '../../core/gcpAccuracy.js'
import { isGroundControl } from '../../core/io/gcp.js'
import { georefEvidenceKey, evidenceChanges, evidenceChangeText } from '../../core/sfm/georefEvidence.js'
import { suggestProjectedCrs, formatLatLon } from '../../core/crsSuggest.js'
import { exifLonLat } from '../../core/io/gpsTag.js'

// One spelling of "may this point constrain the solve" (core/io/gcp.js), shared
// with the anchored-BA gate. Never re-derive it from finite coordinates alone.
const groundControl = (g) => isGroundControl(g, { precision: precisionFromGcp })

const finite3d = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y) && Number.isFinite(p?.z)
const inverseVariance3d = (p) => {
  const axes = [p?.accuracyX, p?.accuracyY, p?.accuracyZ]
  if (axes.every((v) => Number.isFinite(v) && v > 0)) {
    return 3 / axes.reduce((sum, sigma) => sum + sigma * sigma, 0)
  }
  const sigma = p?.accXYZ
  return Number.isFinite(sigma) && sigma > 0 ? 1 / (sigma * sigma) : 1
}

// Georeferencing (the SfM→CRS similarity fit) and the read-only accuracy reports
// built on it. Split out of useReconstructionStore: this is post-hoc *measurement*
// against an already-built model, not state management or worker orchestration.
//
// Two rules from docs/METHODS.md that this file must not quietly break:
//
//  • GCPs beat poses. When ≥3 GCPs triangulate they define the fit; imported camera
//    poses are the fallback. GCPs are the accuracy-defining source.
//  • A model held to a reference DEM by its camera positions (F13) is placed in the
//    frame it was solved in (`heldFrame`, method 'dem-hold'), not refitted to the
//    cameras: the DEM set its heights. GCPs still beat it.
//  • The reports are NOT robust, deliberately. `triangulateAllGcps` is called
//    without outlier rejection here, and `poseResidualReport` drops nothing —
//    discarding a bad mark or a drifting camera would hide exactly the
//    disagreement these reports exist to surface. (Guided marking in
//    core/sfm/gcpGuides.js is the opposite case and *does* want robust, because a
//    misclick must not drag the aiming guide in every other image.)
//
// Deps are getters/refs so the store keeps ownership of the state:
//   sparseCameras, images, georef, coregistration, healthDirty — refs/computeds
//   poses(), gcps(), currentCrs() — snapshot getters over the other stores
//   save(), log() — store side effects
export function createGeoreferencing({
  sparseCameras,
  images,
  georef,
  coregistration = ref(null),
  healthDirty,
  poses,
  gcps,
  currentCrs,
  save,
  log,
  modelStamp = () => null,
  // The accuracy after each fit (core/eval/accuracySnapshot.js), and what last changed
  // the model ({ value: text | null }, set by a sparse run or a model edit).
  accuracyHistory = ref([]),
  lastModelChange = ref(null),
  // The main model's heldFrame (sparseRun.js heldFrameOf), or null.
  heldFrame = () => null,
  // image → { dist, selfCal, fiducial } from the run record (displayFrame.js). Marks
  // are clicked on the raw scan; the cameras project into the pinhole/canonical
  // frame, so every triangulation here maps them first. Null ⇒ identity.
  frameModel = () => null,
  // True while the project's stores are restoring (projectStores.js projectRestoring).
  restoring = ref(false),
  // () → (imageId → the sensor's GNSS lever arm in metres, camera axes, or null): a
  // pose of such an image is the antenna's position, at C + Rᵀ·a, not the centre's.
  leverArms = () => () => null,
  // 'aerial' | 'object' | null: an aerial project's photos look down, which fixes the
  // roll of a single strip placed by its camera positions (fitPosePairs).
  sceneType = () => null,
  // The uuids of the images whose camera positions the run's control check left out
  // (core/sfm/controlTest.js): the pose fit leaves them out too.
  positionsLeftOut = () => [],
}) {
  const inPinhole = (list) =>
    gcpsInPinholeFrame(list, {
      imagesById: imagesById(),
      sparseCameras: sparseCameras.value,
      frameModel: frameModel(),
    })
  // The Cartesian frame the similarity is fitted in (core/products/localFrame.js):
  // the project grid with its point scale factor divided out and Earth curvature
  // restored about the targets' centroid. Null for no CRS / a geographic CRS, where
  // the fit stays exactly as before.
  async function metricFrameFor(dsts) {
    const crs = currentCrs()
    if (!crs || crs === 'local' || !dsts.length) return null
    try {
      await ensureProjection(crs)
      if (isGeographic(crs)) return null
    } catch {
      return null
    }
    let e0 = 0,
      n0 = 0
    for (const d of dsts) {
      e0 += d[0]
      n0 += d[1]
    }
    e0 /= dsts.length
    n0 /= dsts.length
    let radius = 0
    for (const d of dsts) radius = Math.max(radius, Math.hypot(d[0] - e0, d[1] - n0))
    return buildMetricFrame((xy) => transform(xy, crs, 'EPSG:4326'), e0, n0, {
      metresPerUnit: metresPerCrsUnit(crs) ?? 1,
      radius,
    })
  }

  const toScanFor = (imageId) => {
    // Guides and estimates are drawn where marks are clicked, so they go back to the
    // mark convention (makePinholeToMark adds the half pixel), even with no bags.
    const resolve = frameModel(),
      im = imagesById().get(imageId)
    const cam = im ? sparseCameras.value.get(im.uuid) : null
    return cam ? { toScan: makePinholeToMark({ K: cam.K, ...(resolve ? resolve(im) : {}) }), K: cam.K } : null
  }

  const evidenceKey = computed(() => {
    // Camera buffers are markRaw; healthDirty signals in-place model edits.
    void healthDirty.value
    return georefEvidenceKey({
      crs: currentCrs(),
      model: modelStamp(),
      cameras: [...sparseCameras.value],
      images: images.value.map((im) => [im.id, im.uuid]),
      gcps: gcps(),
      poses: poses(),
    })
  })
  const validGeoref = computed(() => (georef.value?.evidenceKey === evidenceKey.value ? georef.value : null))
  // Only while there is a fit to invalidate: the key serialises every camera, image,
  // GCP and pose, and a sync watch re-ran it on each one restored or imported (a
  // 347-image reopen spent 3 s of main thread here with no fit to check).
  // Not while a project is being restored (`restoring`): its stores restore concurrently,
  // and a georeference restored before its poses or GCPs would otherwise be judged
  // against half a project and dropped. The check runs once the restore is whole.
  watch(
    [() => (georef.value ? evidenceKey.value : null), () => georef.value, () => restoring.value],
    () => {
      if (!restoring.value && georef.value && !validGeoref.value) {
        reportDroppedGeoref(georef.value.evidenceKey, evidenceKey.value)
        georef.value = null
      }
    },
    { flush: 'sync' },
  )

  // A georeference is dropped when what it was fitted on changes. Say what changed: a
  // rebuilt or edited sparse model is expected (info); anything else may surprise the
  // user, so it warns, with which records moved at debug for a bug report.
  function reportDroppedGeoref(savedKey, nowKey) {
    const changes = evidenceChanges(savedKey, nowKey)
    if (!changes.length) return
    const modelChanged = changes.some((c) => c.part === 'model')
    log(
      `Georeference dropped, because these changed since it was fitted: ${evidenceChangeText(changes)}. ` +
        (modelChanged
          ? 'Run Reconstruct ▸ Georeference to fit it to this sparse model.'
          : 'Run Reconstruct ▸ Georeference to fit it again.'),
      modelChanged ? 'info' : 'warn',
      'Georeferencing',
    )
    const examples = changes.flatMap((c) =>
      c.examples.map((e) => `${c.part} ${e.key}: ${e.fields.length ? e.fields.join(', ') : 'replaced'}`),
    )
    if (examples.length) log(`Georeference dropped: changed records: ${examples.join('; ')}`, 'debug', 'Georeferencing')
  }

  // 3D-3D correspondences for the SfM→CRS fit: registered sparse camera centres
  // ↔ imported camera poses (both keyed to images; poses are in the project CRS).
  // A pose taken at a GNSS antenna (leverArmFor) pairs with the antenna's point,
  // C + Rᵀ·a / scale in the SfM frame, as in the bundle adjustment
  // (core/sfm/surveyConstraints.js) and core/eval/positionCheck.js; `scale` is the
  // SfM → CRS scale of the fit, null ⇒ the centres (the first round of a fit).
  function georefPairs(scale = null) {
    const cams = sparseCameras.value
    if (!cams.size) return []
    const imgById = new Map(images.value.map((im) => [im.id, im]))
    const unitsPerMetre = 1 / (metresPerCrsUnit(currentCrs()) ?? 1)
    const leverArmFor = leverArms()
    const leftOut = new Set(positionsLeftOut())
    const pairs = []
    for (const p of poses()) {
      if (p.enabled === false || p.imageId == null || !finite3d(p)) continue
      const im = imgById.get(p.imageId)
      if (!im || leftOut.has(im.uuid)) continue
      const cam = cams.get(im.uuid)
      if (!cam) continue
      // Per-axis σ when the pose has them (RTK: horizontal ≪ vertical), not only a
      // scalar weight: the fit is then held hardest where the positions are best.
      const sig = [p.accuracyX, p.accuracyY, p.accuracyZ]
      const precision = sig.every((v) => Number.isFinite(v) && v > 0)
        ? [
            [1 / sig[0] ** 2, 0, 0],
            [0, 1 / sig[1] ** 2, 0],
            [0, 0, 1 / sig[2] ** 2],
          ]
        : null
      const C = cameraCenter(cam)
      const a = scale > 0 ? leverArmFor(p.imageId) : null
      const k = a ? unitsPerMetre / scale : 0
      const R = cam.R
      pairs.push({
        src: a ? [0, 1, 2].map((i) => C[i] + k * (R[0][i] * a[0] + R[1][i] * a[1] + R[2][i] * a[2])) : C,
        dst: [p.x, p.y, p.z],
        weight: inverseVariance3d(p),
        ...(precision ? { precision } : {}),
      })
    }
    return pairs
  }
  const anyLeverArm = () => {
    const leverArmFor = leverArms()
    return poses().some((p) => p.enabled !== false && p.imageId != null && leverArmFor(p.imageId))
  }

  // The pose fit with the antenna offsets: the offset in the SfM frame needs the
  // scale, which comes from the fit, so fit the centres, then refit the antenna points
  // at the latest scale (two rounds; each shrinks the scale error by arm / block size).
  // Positions along one line leave the roll about it open (georef.js stripRollOpen):
  // the cameras' viewing directions fix it where they are known (omega/phi/kappa, or
  // looking down in an aerial project); otherwise the fit is refused (`reason: 'strip'`).
  function fitPosePairs(local) {
    let pairs = georefPairs()
    let fit = fitGeoreference(pairs, local)
    if (fit && anyLeverArm()) {
      for (let it = 0; it < 2; it++) {
        const next = fitGeoreference(georefPairs(fit.scale), local)
        if (!next) break
        fit = next
      }
      pairs = georefPairs(fit.scale)
    }
    if (fit && stripRollOpen(fit)) {
      const axes = viewAxes()
      if (!axes) return { fit: null, pairs, reason: 'strip', rollSigmaDeg: fit.roll.sigmaDeg }
      const fixed = fitGeoreference([...pairs, ...viewAxisPairs(axes)], local)
      if (!fixed) return { fit: null, pairs, reason: 'strip', rollSigmaDeg: fit.roll.sigmaDeg }
      log(
        `Georeference: the camera positions lie along one line (roll about it ±${fit.roll.sigmaDeg.toFixed(1)}° ` +
          `from them alone), so the photos' ${axes.source} directions fix it`,
        'info',
        'Georeferencing',
      )
      fit = fixed
    }
    return { fit, pairs }
  }

  // Each posed camera's centre and viewing axis in the SfM and target frames, or null
  // unless every one has a viewing direction: its omega/phi/kappa (the camera's +z is
  // the photo's −z axis, −M's third column), or straight down in an aerial project.
  function viewAxes() {
    const cams = sparseCameras.value
    const imgById = new Map(images.value.map((im) => [im.id, im]))
    const aerial = sceneType() === 'aerial'
    const out = []
    let fromAngles = 0
    for (const p of poses()) {
      if (p.enabled === false || p.imageId == null || !finite3d(p)) continue
      const cam = imgById.get(p.imageId) && cams.get(imgById.get(p.imageId).uuid)
      if (!cam) continue
      let dstAxis = null
      if ([p.omega, p.phi, p.kappa].every(Number.isFinite)) {
        const M = opkMatrix(p.omega, p.phi, p.kappa)
        dstAxis = [-M[0][2], -M[1][2], -M[2][2]]
        fromAngles++
      } else if (aerial) dstAxis = [0, 0, -1]
      if (!dstAxis) return null
      out.push({
        src: cameraCenter(cam),
        srcAxis: cam.R[2],
        dst: [p.x, p.y, p.z],
        dstAxis,
        weight: inverseVariance3d(p),
      })
    }
    if (out.length < 3) return null
    return Object.assign(out, { source: fromAngles === out.length ? 'recorded viewing' : 'downward viewing' })
  }

  // Maps needed to resolve a GCP observation's imageId → its registered camera:
  // imageId → image (for .uuid), and the sparse cloud's cameras (uuid-keyed).
  function imagesById() {
    return new Map(images.value.map((im) => [im.id, im]))
  }

  // Fit-eligible control points: enabled controls with ≥2 observations that resolve to a
  // *registered* camera — cheap sync check, no triangulation, used to gate
  // `canGeoreferenceGcps` and to decide whether it's worth triangulating at all.
  function qualifyingGcps() {
    const cams = sparseCameras.value
    if (!cams.size) return []
    const imgById = imagesById()
    return gcps().filter((g) => {
      if (!groundControl(g)) return false
      const nRegistered = (g.observations || []).filter((o) => {
        const uuid = imgById.get(o.imageId)?.uuid
        return uuid != null && cams.has(uuid)
      }).length
      return nRegistered >= 2
    })
  }

  // True when a GCP-based fit is *plausible* (≥3 GCPs each with ≥2 registered
  // observations) — cheap, does not triangulate.
  const canGeoreferenceGcps = computed(() => qualifyingGcps().length >= 3)

  // 3D-3D correspondences for the SfM→CRS fit from GCPs: triangulate each
  // qualifying GCP in the current SfM frame, pair with its surveyed position.
  async function gcpGeorefPairs() {
    const qualifying = qualifyingGcps()
    if (!qualifying.length) return []
    const results = await triangulateAllGcps(inPinhole(qualifying), sparseCameras.value, imagesById())
    return results
      .filter(({ tri }) => tri != null)
      .map(({ gcp, tri }) => ({
        src: [tri.x, tri.y, tri.z],
        dst: [gcp.x, gcp.y, gcp.z],
        weight: inverseVariance3d(gcp),
        precision: precisionFromGcp(gcp),
      }))
  }

  // True when a georeference can be fit (≥3 correspondences from GCPs or poses),
  // so the product modals can offer a real-CRS output alongside the local frame.
  const canGeoreference = computed(
    () => !isGeographic(currentCrs()) && (canGeoreferenceGcps.value || georefPairs().length >= 3),
  )

  // Why `canGeoreference` is false, so the product modals can say so instead of a
  // generic "needs camera poses": 'geographic' (the project CRS is in degrees — a
  // similarity cannot be fitted into it, however many poses exist), 'evidence'
  // (fewer than 3 registered camera positions / GCPs), or null when it can.
  const georeferenceBlocker = computed(() => {
    if (isGeographic(currentCrs())) return 'geographic'
    return canGeoreference.value ? null : 'evidence'
  })

  // A projected CRS to offer while the project CRS is geographic
  // (core/crsSuggest.js). Positions are in degrees exactly then: camera positions
  // (EXIF or imported) and control points store lon/lat as x/y, with the images'
  // own EXIF GPS as the fallback when nothing has been materialised yet. Null in a
  // projected CRS — the choice was already made, and is not second-guessed.
  const crsSuggestion = computed(() => {
    if (!isGeographic(currentCrs())) return null
    const fromXy = (list) =>
      list.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map((p) => ({ lon: p.x, lat: p.y }))
    let positions = fromXy(poses())
    if (!positions.length) positions = fromXy(gcps().filter(groundControl))
    if (!positions.length) {
      positions = images.value
        .map((im) => exifLonLat(im.meta))
        .filter(Boolean)
        .map(([lon, lat]) => ({ lon, lat }))
    }
    return suggestProjectedCrs(positions)
  })

  // Fit (or refit) the SfM→CRS similarity, targeting the current project CRS.
  // GCPs are the accuracy-defining source and win when ≥3 triangulate; imported
  // camera poses are the fallback. Returns the georef record or null.
  async function georeference() {
    const clearFit = () => {
      if (georef.value) {
        georef.value = null
        healthDirty.value++
        save()
      }
    }
    if (isGeographic(currentCrs())) {
      clearFit()
      const hint = crsSuggestion.value
      log(
        `Georeference: ${currentCrs()} uses angular coordinates; choose a projected metric CRS` +
          (hint
            ? ` — for positions around ${formatLatLon(hint.lat, hint.lon)}, ${hint.code} (${hint.name}) ` +
              'in Project Settings'
            : ''),
        'warn',
        'Georeferencing',
      )
      return null
    }
    const evidenceAtStart = evidenceKey.value
    const gcpPairs = await gcpGeorefPairs()
    if (evidenceKey.value !== evidenceAtStart) return null
    const usingGcps = gcpPairs.length >= 3
    const held = usingGcps ? null : heldFrame()
    if (held && held.crs === currentCrs()) {
      // How far the camera positions sit from where the DEM-held solve put them.
      const posePairs = georefPairs(held.sim.scale)
      const sq = posePairs.map((p) => {
        const q = applySimilarity(held.sim, p.src)
        return (q[0] - p.dst[0]) ** 2 + (q[1] - p.dst[1]) ** 2 + (q[2] - p.dst[2]) ** 2
      })
      const rms = sq.length ? Math.sqrt(sq.reduce((a, b) => a + b, 0) / sq.length) : null
      georef.value = withCoregistration({
        evidenceKey: evidenceAtStart,
        sim: { ...held.sim, R: held.sim.R.map((row) => [...row]), t: [...held.sim.t] },
        crs: currentCrs(),
        rms,
        count: posePairs.length,
        method: 'dem-hold',
        verticalDatum: held.verticalDatum ?? 'unknown',
      })
      log(
        `Georeference: placed as the solve held it to the reference DEM (${currentCrs()}, ` +
          `scale ${held.sim.scale.toPrecision(4)}); the camera positions sit ` +
          `${rms == null ? '–' : rms.toPrecision(3)} from it (RMS of ${posePairs.length})`,
        'success',
        'Georeferencing',
      )
      healthDirty.value++
      save()
      recordAccuracy(georef.value)
      return georef.value
    }
    // The vertical datum the fitted heights are in, recorded on the fit and so on
    // every product built in it (a DEM compared with a reference DEM converts the
    // reference to it): the one datum all control shares, else unknown.
    const datums = new Set(
      usingGcps
        ? qualifyingGcps().map((g) => g.verticalDatum ?? 'unknown')
        : poses()
            .filter((p) => p.enabled !== false)
            .map((p) => p.verticalDatum ?? 'unknown'),
    )
    const verticalDatum = datums.size === 1 ? [...datums][0] : 'unknown'
    if (usingGcps && (datums.size > 1 || datums.has('unknown'))) {
      log(
        `Georeference: GCP height datum is ${[...datums].join(' / ')} — ` +
          (datums.size > 1
            ? 'mixed heights bias the fit; GCP table ▸ Convert heights to… puts them in one datum'
            : 'declare it in the GCP table, or products cannot be compared with a reference DEM in another datum'),
        'warn',
        'Georeferencing',
      )
    }
    const pairs = usingGcps ? gcpPairs : georefPairs()
    if (pairs.length < 3) {
      clearFit()
      log('Georeference: needs 3 or more GCPs, or camera positions of registered photos', 'warn', 'Georeferencing')
      return null
    }
    const local = await metricFrameFor(pairs.map((p) => p.dst))
    if (evidenceKey.value !== evidenceAtStart) return null
    // A similarity holds only in a conformal CRS: in Web Mercator, an Albers or an
    // equal-area projection the scale differs between directions, and the fit would
    // stretch the model by that much without a sign of it in the residuals.
    if (local?.anisotropy > NON_CONFORMAL_LIMIT) {
      clearFit()
      log(
        `Georeference failed: ${currentCrs()} is not conformal here (its scale differs by ` +
          `${(local.anisotropy * 100).toFixed(local.anisotropy < 0.01 ? 3 : 1)} % between directions), so a ` +
          'similarity transform cannot place the model in it without distortion. Choose a conformal CRS such as ' +
          'UTM or a national Transverse Mercator or Lambert conformal grid (Project Settings).',
        'error',
        'Georeferencing',
      )
      return null
    }
    const poseFit = usingGcps ? null : fitPosePairs(local)
    const fit = usingGcps ? fitGeoreference(pairs, local) : poseFit.fit
    if (poseFit?.reason === 'strip') {
      clearFit()
      log(
        `Georeference: the camera positions lie along one line, which leaves the model's roll about it ` +
          `open (±${poseFit.rollSigmaDeg.toFixed(1)}°). Add GCPs, a second strip, or the photos' ` +
          `orientation (omega, phi, kappa) to the camera positions`,
        'warn',
        'Georeferencing',
      )
      return null
    }
    if (!fit) {
      clearFit()
      log(
        'Georeference: the fit failed: the GCPs or camera positions lie on a line or a point; add some off it',
        'warn',
        'Georeferencing',
      )
      return null
    }
    // GCPs on a flat site fix tilt and scale fully (a similarity needs points off one
    // line, not a spread in height); GCPs close to one line leave the roll about it weak.
    if (usingGcps && stripRollOpen(fit)) {
      log(
        `Georeference: the GCPs lie close to one line, which fixes the model's roll about it only to ` +
          `±${fit.roll.sigmaDeg.toFixed(1)}°. Add a GCP away from that line`,
        'warn',
        'Georeferencing',
      )
    }
    georef.value = withCoregistration({
      evidenceKey: evidenceAtStart,
      sim: { scale: fit.scale, R: fit.R, t: fit.t, ...(local ? { local } : {}) },
      crs: currentCrs(),
      rms: fit.rms,
      count: fit.count,
      method: usingGcps ? 'gcps' : 'poses',
      verticalDatum,
    })
    log(
      `Georeference: ${fit.count} ${usingGcps ? 'GCPs' : 'poses'} → ${currentCrs()}, ` +
        `scale ${fit.scale.toPrecision(4)}, weighted RMS ${fit.rms.toPrecision(3)}` +
        (local
          ? ` (fitted in a local metric frame: grid scale factor k=${local.k.toFixed(6)}, ` +
            `${local.fit ? 'exact to the ellipsoid' : 'curvature restored'}; ground units)`
          : ''),
      'success',
      'Georeferencing',
    )
    if (georef.value.coregistered)
      log(
        `Georeference: co-registered to ${describeCoregistration(coregistration.value)}, kept from Co-register DEM`,
        'info',
        'Georeferencing',
      )
    healthDirty.value++ // GCP prune / refit → the hub overview must recompute
    save()
    recordAccuracy(georef.value)
    return georef.value
  }

  // After a fit: how accurate the model is now (checkpoints, leave-one-out of four or
  // more control points, the camera positions when fitted to the GCPs), kept in the
  // history and written to the log beside the value before. Not awaited: the fit is
  // done, and the report triangulates every GCP. A refit that changed nothing adds
  // nothing; a fit replaced while the report ran is not recorded.
  async function recordAccuracy(fit) {
    if (restoring.value || !fit) return
    try {
      const report = await gcpAccuracyReport()
      if (validGeoref.value !== fit && georef.value !== fit) return
      const snap = accuracySnapshot({
        report,
        poseResiduals: poseResidualReport(),
        method: fit.method,
        change: lastModelChange.value,
      })
      const prev = accuracyHistory.value.at(-1) ?? null
      const next = withSnapshot(accuracyHistory.value, snap)
      if (next === accuracyHistory.value) return
      accuracyHistory.value = next
      lastModelChange.value = null
      log(
        `Accuracy after the fit: ${accuracyLogText(snap, prev, linearCrsUnit(currentCrs()) || 'units')}`,
        'info',
        'Georeferencing',
      )
      save()
    } catch (err) {
      log(`Measuring the accuracy after the fit failed: ${err?.message ?? err}`, 'debug', 'Georeferencing')
    }
  }

  // A fit `g` composed with the co-registration (core/products/demCoregistration.js):
  // `sim` is then the moved similarity and `fitSim` the fit's own. A co-registration
  // in another CRS than the fit's is not applied.
  function withCoregistration(g) {
    const base = g.fitSim ?? g.sim
    const { fitSim: _f, coregistered: _c, ...plain } = g
    const c = coregistration.value
    if (!c || c.crs !== g.crs) return { ...plain, sim: base }
    const frame = frameFromSimilarity(base, g.crs)
    const moved = coregisteredSimilarity(c.pairs, {
      toSfm: frame.toSfm,
      fit: (pairs) => fitGeoreference(pairs, base.local ?? null),
    })
    if (!moved) return { ...plain, sim: base }
    const { scale, R, t } = moved.sim
    return {
      ...plain,
      sim: { scale, R, t, ...(base.local ? { local: base.local } : {}) },
      fitSim: base,
      coregistered: true,
    }
  }

  // Set (or, with null, remove) the georeference's co-registration and move the current
  // fit by it at once. → the georeference, or null without one.
  function setCoregistration(record) {
    coregistration.value = record
    if (georef.value) {
      georef.value = withCoregistration(georef.value)
      healthDirty.value++
    }
    save()
    return georef.value
  }

  // Per-image pose residuals against the current georeference (Evaluate ▸ Pose
  // Residuals): apply the fitted similarity to each registered camera centre and
  // diff against the imported pose. Mirrors gcpAccuracyReport's shape and its
  // no-robust stance — dropping a camera from the diff would hide the drift this
  // report exists to surface. Returns [{ uuid, name, dx, dy, dz, dTotal }].
  function poseResidualReport() {
    const sim = validGeoref.value?.sim
    const cams = sparseCameras.value
    if (!sim || !cams.size) return []
    const groundK = sim.local?.k > 0 ? sim.local.k : 1
    const imgById = new Map(images.value.map((im) => [im.id, im]))
    const leverArmFor = leverArms()
    const out = []
    for (const p of poses()) {
      if (p.enabled === false || p.imageId == null || !finite3d(p)) continue
      const im = imgById.get(p.imageId)
      const cam = im && cams.get(im.uuid)
      if (!cam) continue
      // The antenna's point when the pose was taken at one (georefPairs).
      const C = cameraCenter(cam)
      const a = leverArmFor(p.imageId)
      const k = a ? 1 / (metresPerCrsUnit(currentCrs()) ?? 1) / sim.scale : 0
      const src = a
        ? [0, 1, 2].map((i) => C[i] + k * (cam.R[0][i] * a[0] + cam.R[1][i] * a[1] + cam.R[2][i] * a[2]))
        : C
      const fit = applySimilarity(sim, src)
      // On the ground: grid E/N ÷ the point scale factor (gcpAccuracyReport), σ alike.
      const dx = (fit[0] - p.x) / groundK,
        dy = (fit[1] - p.y) / groundK,
        dz = fit[2] - p.z
      out.push({
        uuid: im.uuid,
        name: im.name,
        source: p.source ?? 'imported',
        accuracyX: (p.accuracyX ?? p.accXYZ) / groundK,
        accuracyY: (p.accuracyY ?? p.accXYZ) / groundK,
        accuracyZ: p.accuracyZ ?? p.accXYZ,
        verticalDatum: p.verticalDatum ?? null,
        dx,
        dy,
        dz,
        dTotal: Math.hypot(dx, dy, dz),
      })
    }
    return out
  }

  // Per-point accuracy report against the current georeference: triangulate every
  // enabled control/check point, apply the control/pose-fitted similarity, and diff
  // against its surveyed CRS position. Checkpoints are deliberately present here
  // despite being absent from qualifyingGcps()/gcpGeorefPairs(): that is what makes
  // their residual independent of the adjustment.
  // position — plus the per-observation reprojection residual already computed
  // by triangulateGcp. Pure read against already-fitted state; cheap to recompute
  // on demand (e.g. every time the GCP table is shown or a mark is placed).
  // Returns [{ gcpId, name, viewCount, dx, dy, dz, dTotal, observations }] —
  // entries for untriangulable GCPs still appear with residuals `null`.
  async function gcpAccuracyReport() {
    const sim = validGeoref.value?.sim
    const enabled = gcps().filter((g) => g.enabled !== false)
    if (!enabled.length) return []
    const results = await triangulateAllGcps(inPinhole(enabled), sparseCameras.value, imagesById())
    // How well the fit itself is known (core/products/georef.js similarityPrecision),
    // from the pairs it was fitted to: the control GCPs, or the camera poses.
    const controls = results.filter(({ gcp, tri }) => tri && groundControl(gcp))
    // A DEM-held frame was not fitted to any of these pairs: no fit precision.
    const method = validGeoref.value?.method
    const fitPairs =
      method === 'poses'
        ? georefPairs(sim?.scale)
        : method === 'gcps'
          ? controls.map(({ gcp, tri }) => ({
              src: [tri.x, tri.y, tri.z],
              dst: [gcp.x, gcp.y, gcp.z],
              weight: inverseVariance3d(gcp),
              precision: precisionFromGcp(gcp),
            }))
          : []
    const fitPrecision = sim && fitPairs.length >= 3 ? similarityPrecision(fitPairs, sim) : null
    const inFit = (gcp) => method === 'gcps' && groundControl(gcp)
    // A residual's normalisation: a point the fit was made to sits closer to the fit
    // than its own σ says (Σ − Σŷ, Baarda's redundancy); an independent point carries
    // the fit's uncertainty on top of its own (Σ + Σŷ). Falls back to Σ alone when the
    // fit's precision is unknown or the difference is not positive definite.
    const normalizeResidual = (gcp, src, residual, predictedCov) => {
      const own = covarianceFromGcp(gcp)
      if (own && predictedCov) {
        const nr = normalizedWithCovariance(
          residual,
          predictedCov.inFit ? subCovariance(own, predictedCov.cov) : addCovariance(own, predictedCov.cov),
          own,
        )
        if (nr) return nr
      }
      return normalizedGroundResidual(gcp, residual)
    }
    // Residuals are reported on the ground: the grid's point scale factor at the fit's
    // metric frame (localFrame.js; 1 in a geographic or local frame).
    const groundK = sim?.local?.k > 0 ? sim.local.k : 1
    const rows = results.map(({ gcp, tri }) => {
      if (!tri) {
        return {
          gcpId: gcp.id,
          name: gcp.name,
          role: gcp.role ?? 'control',
          viewCount: 0,
          sfm: null,
          estimate: null,
          dx: null,
          dy: null,
          dz: null,
          dTotal: null,
          observations: [],
        }
      }
      let dx = null,
        dy = null,
        dz = null,
        dTotal = null
      let normalized = null,
        normalizedAxes = null,
        chi2 = null
      if (sim && finite3d(gcp)) {
        const p = applySimilarity(sim, [tri.x, tri.y, tri.z])
        dx = p[0] - gcp.x
        dy = p[1] - gcp.y
        dz = p[2] - gcp.z
        const src = [tri.x, tri.y, tri.z]
        const nr = normalizeResidual(
          gcp,
          src,
          [dx, dy, dz],
          fitPrecision ? { cov: fitPrecision.predicted(src), inFit: inFit(gcp) } : null,
        )
        normalized = nr?.normalized ?? null
        normalizedAxes = nr?.axes ?? null
        chi2 = nr?.chi2 ?? null
        // On the ground: grid E/N are scaled by the projection's point scale factor k
        // (0.04 % on a UTM edge, 2–3 % near the pole in a polar stereographic), heights
        // are not. The normalized residual above stays in grid units, as its covariance.
        dx /= groundK
        dy /= groundK
        dTotal = Math.hypot(dx, dy, dz)
      }
      return {
        gcpId: gcp.id,
        name: gcp.name,
        role: gcp.role ?? 'control',
        viewCount: tri.viewCount,
        // Where the model puts the point, in SfM-frame units. For a control/check
        // point this is intermediate; for a MARKER it is the whole answer — a
        // marker has no surveyed coordinate to diff against, so its triangulated
        // position and the per-view reprojection errors are the only quality
        // signals it has. It is also what the scale-bar fit measures across.
        sfm: { x: tri.x, y: tri.y, z: tri.z },
        // The same point in the project CRS through the georeference, or null: what a
        // point without coordinates is shown as a hint (never stored as its position).
        estimate: sim ? applySimilarity(sim, [tri.x, tri.y, tri.z]) : null,
        dx,
        dy,
        dz,
        dTotal,
        // The point scale factor the horizontal residuals were divided by (1: none).
        k: groundK,
        normalized,
        normalizedAxes,
        chi2,
        observations: tri.perViewReprojPx,
      }
    })
    // When no checkpoints exist, leave-one-control-out prediction is the next
    // best validation: fit without one control and predict that withheld point.
    if (controls.length >= 4) {
      const local = sim?.local ?? (await metricFrameFor(controls.map(({ gcp }) => [gcp.x, gcp.y, gcp.z])))
      for (const withheld of controls) {
        const fit = fitGeoreference(
          controls
            .filter((r) => r !== withheld)
            .map(({ gcp, tri }) => ({
              src: [tri.x, tri.y, tri.z],
              dst: [gcp.x, gcp.y, gcp.z],
              weight: inverseVariance3d(gcp),
              precision: precisionFromGcp(gcp),
            })),
          local,
        )
        if (!fit) continue
        const predicted = applySimilarity(fit, [withheld.tri.x, withheld.tri.y, withheld.tri.z])
        const residual = predicted.map((v, i) => v - [withheld.gcp.x, withheld.gcp.y, withheld.gcp.z][i])
        // The prediction carries the uncertainty of a fit made without this point.
        const src = [withheld.tri.x, withheld.tri.y, withheld.tri.z]
        const k = validGeoref.value?.method === 'gcps' ? controls.indexOf(withheld) : -1
        const without = fitPrecision && k >= 0 ? fitPrecision.predictedWithout(k, src) : null
        const nr = normalizeResidual(withheld.gcp, src, residual, without ? { cov: without, inFit: false } : null)
        const row = rows.find((r) => r.gcpId === withheld.gcp.id)
        if (row) {
          row.looDx = residual[0] / groundK
          row.looDy = residual[1] / groundK
          row.looDz = residual[2]
          row.looTotal = Math.hypot(row.looDx, row.looDy, row.looDz)
          row.looNormalized = nr?.normalized ?? null
          row.looNormalizedAxes = nr?.axes ?? null
        }
      }
    }
    return rows
  }

  // Guided marking: for every enabled GCP not yet marked on `imageId`, where the
  // current cloud's poses say it must lie in that image — a predicted pixel
  // (≥2 other observations) or an epipolar line (exactly 1). Empty when the
  // image isn't registered. Cheap read against already-fitted state, recomputed
  // on demand like gcpAccuracyReport.
  //
  // Deliberately silent. This runs on every tab switch, selection change and
  // re-render, so logging here reports the app's own recomputation rather than
  // anything the user did — it buried the console in lines that repeated whatever
  // was already on screen. The one moment worth a line is when a mark is *placed*;
  // App.vue's `logGcpMark` does that, comparing the click against this guide.
  async function gcpGuides(imageId) {
    if (imageId == null || !gcps().length) return []
    const guides = await gcpGuidesForImage(inPinhole(gcps()), imageId, sparseCameras.value, imagesById())
    const frame = toScanFor(imageId)
    return frame?.toScan ? guides.map((g) => guideToScan(g, frame.toScan, frame.K)).filter(Boolean) : guides
  }

  // Where the model thinks `gcpId` is, projected into `imageId`, from *all* its
  // marks including that image's own. NOT a guide (see gcpEstimateForImage) — it's
  // for bracketing a mark to measure how far the new mark moved the estimate.
  async function gcpEstimate(gcpId, imageId) {
    const gcp = gcps().find((g) => g.id === gcpId)
    if (!gcp || imageId == null) return null
    const byId = imagesById()
    const targetCam = sparseCameras.value.get(byId.get(imageId)?.uuid)
    if (!targetCam) return null
    const camerasByImageId = new Map()
    for (const o of gcp.observations || []) {
      const cam = sparseCameras.value.get(byId.get(o.imageId)?.uuid)
      if (cam) camerasByImageId.set(o.imageId, cam)
    }
    const [mapped] = inPinhole([gcp])
    const est = await gcpEstimateForImage(mapped.observations, targetCam, camerasByImageId)
    const frame = est && toScanFor(imageId)
    if (!frame?.toScan) return est
    const p = frame.toScan(est.u, est.v)
    return { ...est, u: p.x, v: p.y }
  }

  return {
    validGeoref,
    evidenceKey,
    georefPairs,
    imagesById,
    qualifyingGcps,
    canGeoreferenceGcps,
    gcpGeorefPairs,
    canGeoreference,
    georeferenceBlocker,
    crsSuggestion,
    georeference,
    setCoregistration,
    poseResidualReport,
    gcpAccuracyReport,
    gcpGuides,
    gcpEstimate,
  }
}
