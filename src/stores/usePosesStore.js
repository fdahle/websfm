// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref, watch, computed } from 'vue'
import { defineStore, storeToRefs } from 'pinia'
import { useLog } from '../composables/useLog.js'
import {
  datumTransformation,
  latitudeProblem,
  ensureProjection,
  heightUnitFactor,
  importHeightFactor,
  isGeographic,
  metresPerCrsUnit,
  metresToCrsUnits,
  transform,
} from '../core/crs.js'
import * as opfs from '../utils/opfs.js'
import { createDocumentSaver } from '../utils/documentSaver.js'
import { registerProjectStore, projectRestoring } from './projectStores.js'
import { makeNameResolver, relinkImageRecord } from '../core/io/nameMatch.js'
import { pluralize } from '../core/textFormat.js'
import { useImagesStore } from './useImagesStore.js'
import { useProjectsStore } from './useProjectsStore.js'
import {
  exifPoseFromMetadata,
  holdsExifPose,
  projectExifPose,
  opkTrueNorthToGrid,
  takeoffHeights,
} from '../core/io/exifPose.js'
import { suggestProjectedCrs, formatLatLon } from '../core/crsSuggest.js'
import { REFERENCE_ACCURACY_DEFAULTS } from '../core/defaults.user.js'

// Camera poses (exterior orientation / extrinsics): one per image, used as
// georeferencing priors for bundle adjustment. Positions are stored in the
// project working CRS — exactly like GCPs/footprints — and re-projected when the
// CRS changes. Imported orientation angles pass through unchanged; EXIF/XMP
// true-north attitudes are rotated into grid north and constrain pose-prior BA.
const DEFAULT_ACC_XYZ = REFERENCE_ACCURACY_DEFAULTS.positionM // project-CRS units
const DEFAULT_ACC_ANGLE = REFERENCE_ACCURACY_DEFAULTS.orientationDeg

export const usePosesStore = registerProjectStore(
  defineStore('poses', () => {
    const { log } = useLog()
    const projects = useProjectsStore()
    const { images } = storeToRefs(useImagesStore())
    const { currentCrs } = storeToRefs(projects)

    // [{ id, imageId, imageName, x, y, z, omega, phi, kappa,
    //    accuracyX, accuracyY, accuracyZ, accXYZ,
    //    accuracyOmega, accuracyPhi, accuracyKappa, accAngle, source, enabled }]
    const poses = ref([])

    function normalizePose(p) {
      const scalar = Number.isFinite(p.accXYZ) && p.accXYZ > 0 ? p.accXYZ : DEFAULT_ACC_XYZ
      if (!(Number.isFinite(p.accuracyX) && p.accuracyX > 0)) p.accuracyX = scalar
      if (!(Number.isFinite(p.accuracyY) && p.accuracyY > 0)) p.accuracyY = scalar
      if (!(Number.isFinite(p.accuracyZ) && p.accuracyZ > 0)) p.accuracyZ = scalar
      p.accXYZ = scalar // retained for project/back-end compatibility
      const angleScalar = Number.isFinite(p.accAngle) && p.accAngle > 0 ? p.accAngle : DEFAULT_ACC_ANGLE
      if (!(Number.isFinite(p.accuracyOmega) && p.accuracyOmega > 0)) p.accuracyOmega = angleScalar
      if (!(Number.isFinite(p.accuracyPhi) && p.accuracyPhi > 0)) p.accuracyPhi = angleScalar
      if (!(Number.isFinite(p.accuracyKappa) && p.accuracyKappa > 0)) p.accuracyKappa = angleScalar
      p.accAngle = angleScalar // retained as the isotropic fallback/legacy field
      p.source = p.source === 'exif' ? 'exif' : 'imported'
      if (p.enabled == null) p.enabled = true
      // The record's own identity. A pose links to its image by imageId (imageName
      // is the import-time key that resolves it), but rows, edits and removal key on this.
      p.id ??= crypto.randomUUID()
      return p
    }

    function reprojectPose(p, fromCrs, toCrs) {
      const [x, y] = transform([p.x, p.y], fromCrs, toCrs)
      if (p.source !== 'exif') {
        // Heights and accuracies follow the linear unit (a metre project made a US-feet one).
        const unit = heightUnitFactor(fromCrs, toCrs)
        const len = (v) => (Number.isFinite(v) ? v * unit : v)
        return normalizePose({
          ...p,
          x,
          y,
          z: p.z != null ? p.z * unit : null,
          accXYZ: len(p.accXYZ),
          accuracyX: len(p.accuracyX),
          accuracyY: len(p.accuracyY),
          accuracyZ: len(p.accuracyZ),
        })
      }

      // New EXIF records retain their original WGS84 position, ENU attitude and
      // ENU uncertainties. Rebuild from those canonical values so changing CRS
      // also updates meridian convergence and rotates anisotropic GNSS accuracy.
      if (
        Number.isFinite(p.lon) &&
        Number.isFinite(p.lat) &&
        Number.isFinite(p.accuracyMetersEast) &&
        Number.isFinite(p.accuracyMetersNorth)
      ) {
        const projected = projectExifPose(
          {
            lon: p.lon,
            lat: p.lat,
            altitude: p.altitudeMeters,
            accuracyX: p.accuracyMetersEast,
            accuracyY: p.accuracyMetersNorth,
            accuracyZ: p.accuracyMetersUp ?? p.accuracyMetersZ,
            omega: p.omegaEnu,
            phi: p.phiEnu,
            kappa: p.kappaEnu,
            accuracyOmega: p.accuracyOmega,
            accuracyPhi: p.accuracyPhi,
            accuracyKappa: p.accuracyKappa,
            accuracySource: p.accuracySource,
            orientationSource: p.orientationSource,
            verticalDatum: p.verticalDatum,
            direction: p.direction,
            directionRef: p.directionRef,
          },
          toCrs,
        )
        // accXYZ with the axes: left at the old CRS's value, the pose would change when the
        // photo's metadata is next read.
        return normalizePose({ ...p, ...(projected && { ...projected, accXYZ: projected.accuracyX }) })
      }

      // EXIF Z/accuracy are physical metres, not horizontal-CRS units. Retain
      // canonical metre sidecars so repeated CRS changes never accumulate scale
      // error; derive them once for projects persisted before these fields existed.
      const fromFactor = metresPerCrsUnit(fromCrs) ?? 1
      const altitudeMeters = Number.isFinite(p.altitudeMeters)
        ? p.altitudeMeters
        : Number.isFinite(p.z)
          ? p.z * fromFactor
          : null
      const accuracyMetersX = Number.isFinite(p.accuracyMetersX) ? p.accuracyMetersX : p.accuracyX * fromFactor
      const accuracyMetersY = Number.isFinite(p.accuracyMetersY) ? p.accuracyMetersY : p.accuracyY * fromFactor
      const accuracyMetersZ = Number.isFinite(p.accuracyMetersZ) ? p.accuracyMetersZ : p.accuracyZ * fromFactor
      const accuracyX = metresToCrsUnits(accuracyMetersX, toCrs)
      const accuracyY = metresToCrsUnits(accuracyMetersY, toCrs)
      const accuracyZ = metresToCrsUnits(accuracyMetersZ, toCrs)
      return normalizePose({
        ...p,
        x,
        y,
        z: altitudeMeters == null ? null : metresToCrsUnits(altitudeMeters, toCrs),
        altitudeMeters,
        accuracyMetersX,
        accuracyMetersY,
        accuracyMetersZ,
        accuracyX,
        accuracyY,
        accuracyZ,
        accXYZ: accuracyX,
      })
    }

    // Persist only when a project is open and OPFS is usable (see useProjectsStore).
    const isPersisting = () => projects.isPersisting

    // `save()` fires from several places that overlap during a restore or a bulk
    // image add — the EXIF watcher (once per image as metadata lands),
    // `resolveImageMatches`, and `restore` itself — each rewriting the whole
    // poses.json — so it goes through the shared document saver
    // (utils/documentSaver.js): at most one write in flight, one trailing re-run
    // that captures the latest state. (opfs.js serializes same-file writes
    // regardless; this is about not queueing N redundant rewrites of one small file.)
    const save = createDocumentSaver({
      label: 'poses',
      currentProjectId: () => projects.currentProjectId,
      isPersisting,
      build: () => ({ crs: currentCrs.value, poses: poses.value }),
      write: opfs.savePoses,
      onError: (err) => log(`Poses save failed: ${err?.message ?? err}`, 'error', 'Poses'),
    })

    // Name → image-id matching is shared with GCP observations / footprints /
    // COLMAP import (core/io/nameMatch.js). Indexed once per image-list change, so
    // a full reconcile is O(poses + images) rather than a scan per pose.
    const resolveImageId = computed(() => makeNameResolver(images.value))

    // Re-resolve every pose's imageId against the current image list (retroactive
    // association for poses imported before their images, or images added later).
    function resolveImageMatches() {
      let changed = false
      const resolve = resolveImageId.value
      const byId = new Map(images.value.map((img) => [img.id, img]))
      for (const p of poses.value) {
        if (relinkImageRecord(p, byId, resolve)) changed = true
      }
      if (changed) save()
    }

    // Keyed on id+name rather than a deep watch, so unrelated image mutations
    // (keypoints, masks, EXIF) don't trigger a full re-scan.
    const imageSig = computed(() => images.value.map((i) => `${i.id}:${i.name}`).join('|'))
    watch(imageSig, resolveImageMatches)

    // Add parsed poses (positions in `sourceCrs`), transforming into the project CRS.
    // opts.heightUnit: the file's height unit (core/crs.js importHeightFactor; 'crs' = the
    // source CRS's); opts.northRef: 'grid' (angles against the grid's north, as a
    // photogrammetric export writes them) or 'true' (against true north, as a flight log).
    async function addPoses(rawPoses, sourceCrs, { heightUnit = 'crs', northRef = 'grid' } = {}) {
      const projCrs = currentCrs.value
      // If either CRS can't be resolved, transform() below would throw mid-loop —
      // bail with a clear log instead of rejecting silently into the caller.
      try {
        await ensureProjection(sourceCrs)
        await ensureProjection(projCrs)
      } catch (err) {
        log(`Pose import failed: could not resolve the coordinate system (${err?.message ?? err})`, 'error', 'Poses')
        return 0
      }
      // Longitude and latitude columns the other way round give latitudes beyond ±90°.
      const latCheck = isGeographic(sourceCrs) ? latitudeProblem(rawPoses.filter((r) => r.x != null)) : null
      if (latCheck)
        log(
          `${latCheck.outOfRange.toLocaleString('en')} pose rows have a latitude beyond ±90° in ${sourceCrs}` +
            (latCheck.swapped
              ? ': the longitude and latitude columns look swapped; import again with them the other way round'
              : '; those rows are left out'),
          latCheck.swapped ? 'error' : 'warn',
          'Poses',
        )
      if (latCheck?.swapped) return 0
      // The datum transformation the import goes through (core/crs.js), on the record.
      const datum = datumTransformation(sourceCrs, projCrs)
      if (datum)
        log(
          `Pose import from ${sourceCrs} to ${projCrs}: ${datum.text}`,
          datum.kind === 'none' ? 'warn' : 'info',
          'Poses',
        )

      let added = 0
      let matched = 0
      let lost = 0
      // Heights and accuracies in the file's linear unit, turned into the project's; the
      // heights and their σ in the unit the import says.
      const unit = heightUnitFactor(sourceCrs, projCrs)
      const zUnit = importHeightFactor(heightUnit, sourceCrs, projCrs)
      const len = (v) => (v == null ? v : v * unit)
      for (const raw0 of rawPoses) {
        const raw = {
          ...raw0,
          accXYZ: len(raw0.accXYZ),
          accuracyX: len(raw0.accuracyX),
          accuracyY: len(raw0.accuracyY),
          accuracyZ: raw0.accuracyZ == null ? raw0.accuracyZ : raw0.accuracyZ * zUnit,
        }
        const [x, y] = transform([raw.x, raw.y], sourceCrs, projCrs)
        const z = raw.z != null ? raw.z * zUnit : null
        // Angles against true north: the meridian convergence at the pose turned out.
        if (northRef === 'true' && [raw.omega, raw.phi, raw.kappa].every(Number.isFinite)) {
          const [lon, lat] = isGeographic(sourceCrs)
            ? [raw.x, raw.y]
            : transform([raw.x, raw.y], sourceCrs, 'EPSG:4326')
          Object.assign(raw, opkTrueNorthToGrid(raw, lon, lat, projCrs))
        }
        // A CRS whose datum shift needs a grid file transforms to NaN: never store it.
        // A latitude beyond ±90° is no place (latitudeProblem above); some projections
        // still give it finite coordinates.
        if (!Number.isFinite(x) || !Number.isFinite(y) || (latCheck && Math.abs(raw.y) > 90)) {
          lost++
          continue
        }
        const imageId = resolveImageId.value(raw.imageName)
        if (imageId) matched++
        // The pose of the same photo, else of the same name: a linked pose has taken its
        // photo's name (relinkImageRecord), so a re-import whose rows name the photos
        // without the extension or in another case still updates it, instead of adding a
        // second copy that counts the position twice in bundle adjustment.
        const existing =
          (imageId != null && poses.value.find((p) => p.imageId === imageId)) ||
          poses.value.find((p) => p.imageName === raw.imageName)
        const next = {
          imageId,
          imageName: raw.imageName,
          x,
          y,
          z: raw.z != null ? z : null,
          omega: raw.omega ?? null,
          phi: raw.phi ?? null,
          kappa: raw.kappa ?? null,
          accXYZ: raw.accXYZ ?? DEFAULT_ACC_XYZ,
          accuracyX: raw.accuracyX ?? raw.accXYZ ?? DEFAULT_ACC_XYZ,
          accuracyY: raw.accuracyY ?? raw.accXYZ ?? DEFAULT_ACC_XYZ,
          accuracyZ: raw.accuracyZ ?? raw.accXYZ ?? DEFAULT_ACC_XYZ,
          accAngle: raw.accAngle ?? DEFAULT_ACC_ANGLE,
          accuracyOmega: raw.accuracyOmega ?? raw.accAngle ?? DEFAULT_ACC_ANGLE,
          accuracyPhi: raw.accuracyPhi ?? raw.accAngle ?? DEFAULT_ACC_ANGLE,
          accuracyKappa: raw.accuracyKappa ?? raw.accAngle ?? DEFAULT_ACC_ANGLE,
          source: 'imported',
          enabled: raw.enabled ?? true,
          ...(raw.verticalDatum ? { verticalDatum: raw.verticalDatum } : {}),
        }
        if (existing) Object.assign(existing, next)
        else {
          poses.value.push(normalizePose(next))
          added++
        }
      }
      if (lost)
        log(
          `${lost.toLocaleString('en')} of ${rawPoses.length.toLocaleString('en')} poses left out: their position ` +
            `does not transform from ${sourceCrs} to ${projCrs} (a datum shift that needs a grid file WebSfM ` +
            'does not have). Choose a CRS in a modern datum or UTM.',
          lost === rawPoses.length ? 'error' : 'warn',
          'Poses',
        )
      if (lost === rawPoses.length && lost) return 0
      log(
        `Poses imported: ${added}${matched ? `, ${matched} matched to images` : ''} (from ${sourceCrs})`,
        'success',
        'Poses',
      )
      await save()
      return added
    }

    // Materialise image EXIF GPS in the existing pose store. Imported pose files
    // always win; EXIF records are derived idempotently and retain user toggles/
    // accuracy edits across metadata refreshes.
    let exifSyncGeneration = 0
    function assignIfChanged(target, values) {
      const changed = Object.entries(values).some(([key, value]) => !Object.is(target[key], value))
      if (changed) Object.assign(target, values)
      return changed
    }

    async function syncExifPosesNow() {
      if (posesNotRead()) return 0
      const generation = ++exifSyncGeneration
      const projectId = projects.currentProjectId
      const projectCrs = currentCrs.value
      try {
        await ensureProjection('EPSG:4326')
        await ensureProjection(projectCrs)
      } catch (err) {
        log(`EXIF GPS unavailable — could not resolve CRS (${err?.message ?? err})`, 'warn', 'Poses')
        return 0
      }
      if (generation !== exifSyncGeneration || projectId !== projects.currentProjectId) return 0

      const liveIds = new Set(images.value.map((im) => im.id))
      let changed = false,
        added = 0
      // Drop derived records only when their image is genuinely gone. During restore,
      // metadata may arrive after images, so a temporarily missing meta object is kept.
      const kept = poses.value.filter((p) => p.source !== 'exif' || liveIds.has(p.imageId))
      if (kept.length !== poses.value.length) {
        poses.value = kept
        changed = true
      }

      // One index per sync, not a linear search per image: the sync walks every image,
      // so a find() per image made it O(images × poses).
      const byImageId = new Map(),
        byImageName = new Map()
      for (const p of poses.value) {
        if (p.imageId != null && !byImageId.has(p.imageId)) byImageId.set(p.imageId, p)
        if (p.imageName != null && !byImageName.has(p.imageName)) byImageName.set(p.imageName, p)
      }
      let unprojected = 0
      const notFixed = { float: 0, single: 0 }
      for (const im of images.value) {
        const raw = exifPoseFromMetadata(im.meta)
        if (!raw) continue
        if (raw.rtkFix === 'float' || raw.rtkFix === 'single') notFixed[raw.rtkFix]++
        const projected = projectExifPose(raw, projectCrs)
        if (!projected) {
          unprojected++
          continue
        }
        const existing = byImageId.get(im.id) ?? byImageName.get(im.name)
        if (existing && existing.source !== 'exif') continue
        if (existing) {
          // What the pose holds in the project CRS stays as saved while the photo's position
          // is the one it was made from: the georeference and the products are kept for
          // exactly these numbers, and another browser may round the projection differently.
          const held = holdsExifPose(existing, projected, projectCrs)
          changed =
            assignIfChanged(existing, {
              imageId: im.id,
              imageName: im.name,
              ...(!held && {
                x: projected.x,
                y: projected.y,
                z: projected.z,
                omega: projected.omega,
                phi: projected.phi,
                kappa: projected.kappa,
                accuracyMetersX: projected.accuracyMetersX,
                accuracyMetersY: projected.accuracyMetersY,
                accuracyMetersZ: projected.accuracyMetersZ,
              }),
              altitudeMeters: projected.altitudeMeters,
              accuracyMetersEast: projected.accuracyMetersEast,
              accuracyMetersNorth: projected.accuracyMetersNorth,
              accuracyMetersUp: projected.accuracyMetersUp,
              lon: projected.lon,
              lat: projected.lat,
              omegaEnu: projected.omegaEnu,
              phiEnu: projected.phiEnu,
              kappaEnu: projected.kappaEnu,
              direction: raw.direction,
              directionRef: raw.directionRef,
              verticalDatum: existing.verticalDatum ?? raw.verticalDatum,
              orientationSource: raw.orientationSource,
            }) || changed
          // No pose-accuracy editor exists today, but preserve a future/manual
          // override explicitly marked as user-owned instead of overwriting it.
          if (existing.accuracySource !== 'user') {
            changed =
              assignIfChanged(existing, {
                ...(!held && {
                  accuracyX: projected.accuracyX,
                  accuracyY: projected.accuracyY,
                  accuracyZ: projected.accuracyZ,
                  accXYZ: projected.accuracyX,
                }),
                accuracySource: raw.accuracySource,
              }) || changed
          }
          if (existing.orientationAccuracySource !== 'user') {
            // A photo without EXIF attitude keeps the default angle accuracy, as a new pose
            // and a reopened one have it, and never passes through null on the way: the
            // georeference's evidence includes the poses and is checked on every write, so
            // a pose that differs even for a moment retires the georeference fitted on it.
            const angle =
              Number.isFinite(existing.accAngle) && existing.accAngle > 0 ? existing.accAngle : DEFAULT_ACC_ANGLE
            const or = (v) => (Number.isFinite(v) && v > 0 ? v : angle)
            changed =
              assignIfChanged(existing, {
                accuracyOmega: or(raw.accuracyOmega),
                accuracyPhi: or(raw.accuracyPhi),
                accuracyKappa: or(raw.accuracyKappa),
                orientationAccuracySource: raw.orientationSource ? 'exif' : null,
              }) || changed
          }
        } else {
          const pose = normalizePose({
            imageId: im.id,
            imageName: im.name,
            x: projected.x,
            y: projected.y,
            z: projected.z,
            omega: projected.omega,
            phi: projected.phi,
            kappa: projected.kappa,
            accuracyX: projected.accuracyX,
            accuracyY: projected.accuracyY,
            accuracyZ: projected.accuracyZ,
            accXYZ: projected.accuracyX,
            altitudeMeters: projected.altitudeMeters,
            accuracyMetersX: projected.accuracyMetersX,
            accuracyMetersY: projected.accuracyMetersY,
            accuracyMetersZ: projected.accuracyMetersZ,
            accuracyMetersEast: projected.accuracyMetersEast,
            accuracyMetersNorth: projected.accuracyMetersNorth,
            accuracyMetersUp: projected.accuracyMetersUp,
            lon: projected.lon,
            lat: projected.lat,
            omegaEnu: projected.omegaEnu,
            phiEnu: projected.phiEnu,
            kappaEnu: projected.kappaEnu,
            accuracyOmega: raw.accuracyOmega,
            accuracyPhi: raw.accuracyPhi,
            accuracyKappa: raw.accuracyKappa,
            accAngle: raw.accuracyOmega ?? DEFAULT_ACC_ANGLE,
            accuracySource: raw.accuracySource,
            verticalDatum: raw.verticalDatum,
            orientationSource: raw.orientationSource,
            orientationAccuracySource: raw.orientationSource ? 'exif' : null,
            direction: raw.direction,
            directionRef: raw.directionRef,
            source: 'exif',
            enabled: true,
          })
          poses.value.push(pose)
          byImageId.set(im.id, pose)
          byImageName.set(im.name, pose)
          added++
          changed = true
        }
      }
      if (changed) await save()
      if (added) queueExifReport(projectId, projectCrs, added)
      // RTK photos whose epoch was not fixed: their declared σ is floored (exifPose.js).
      const nNotFixed = notFixed.float + notFixed.single
      if (nNotFixed && !unprojectedWarned.has(`${projectId}|rtk|${nNotFixed}`)) {
        unprojectedWarned.add(`${projectId}|rtk|${nNotFixed}`)
        log(
          `${nNotFixed.toLocaleString('en')} RTK photos without a fixed solution (${notFixed.float.toLocaleString('en')} float, ` +
            `${notFixed.single.toLocaleString('en')} single): their position accuracy is set to at least ` +
            `${REFERENCE_ACCURACY_DEFAULTS.rtkFloatHorizontalM} m (float) or ${REFERENCE_ACCURACY_DEFAULTS.rtkSingleHorizontalM} m ` +
            '(single) horizontally, so they are not weighted as fixed',
          'warn',
          'Poses',
        )
      }
      // Once per project CRS: the sync runs on every metadata batch.
      if (unprojected && !unprojectedWarned.has(`${projectId}|${projectCrs}`)) {
        unprojectedWarned.add(`${projectId}|${projectCrs}`)
        log(
          `${unprojected.toLocaleString('en')} photo positions left out: their GPS position does not transform ` +
            `into ${projectCrs} (a datum shift that needs a grid file WebSfM does not have). Choose a project ` +
            'CRS in a modern datum or UTM (Project Settings).',
          'warn',
          'Poses',
        )
      }
      return added
    }
    const unprojectedWarned = new Set()

    // Each image's metadata arrives on its own, so one dropped batch runs the sync
    // above once per image. Reporting per sync printed "1 camera position added" and
    // the geographic-CRS advice 127 times for 127 images; instead the counts are
    // collected per CRS and reported once the image store goes idle (or right away
    // when nothing is importing, e.g. an edit to one image's metadata).
    const imagesStore = useImagesStore()
    let pendingExif = null // { projectId, byCrs: Map<crs, added> }
    let exifSyncsInFlight = 0
    function queueExifReport(projectId, crs, added) {
      if (pendingExif?.projectId !== projectId) pendingExif = { projectId, byCrs: new Map() }
      pendingExif.byCrs.set(crs, (pendingExif.byCrs.get(crs) ?? 0) + added)
    }
    function flushExifReport() {
      if (!pendingExif || exifSyncsInFlight > 0 || imagesStore.pendingWorkCount > 0) return
      const { projectId, byCrs } = pendingExif
      pendingExif = null
      if (projectId !== projects.currentProjectId) return
      const above = takeoffHeights(images.value.map((im) => im.meta))
      if (above)
        log(
          `The GPS heights of ${pluralize(above.n, 'photo')} (median ${above.median.toFixed(1)} m) are the drone's heights above ` +
            'its take-off point, not above sea level. Without GCPs, the model, DEM and measured heights are too low ' +
            'by the ground height at take-off; use GCPs or import camera positions with true heights',
          'warn',
          'Poses',
        )
      for (const [crs, added] of byCrs) {
        log(`EXIF GPS: ${pluralize(added, 'camera position')} added in ${crs}`, 'success', 'Poses')
        // Positions land in degrees, so nothing can be georeferenced until the user
        // picks a projected CRS. Say so once per batch, when they arrive — with the
        // derived choice and its inputs — rather than first at Build DEM. Only for the
        // CRS still in force: an earlier one has since been replaced.
        if (!isGeographic(crs) || crs !== currentCrs.value) continue
        const hint = suggestProjectedCrs(
          poses.value.filter((p) => p.source === 'exif').map((p) => ({ lon: p.x, lat: p.y })),
        )
        if (hint) {
          log(
            `EXIF GPS: ${crs} is geographic, so georeferenced DEMs and orthophotos need a projected CRS — ` +
              `median of ${pluralize(hint.count, 'position')} at ${formatLatLon(hint.lat, hint.lon)} suggests ` +
              `${hint.code} (${hint.name}); set it in Project Settings`,
            'info',
            'Poses',
          )
        }
      }
    }
    watch(
      () => imagesStore.pendingWorkCount,
      (n) => {
        if (n === 0) flushExifReport()
      },
    )
    async function syncExifPoses() {
      exifSyncsInFlight++
      try {
        return await syncExifPosesNow()
      } finally {
        exifSyncsInFlight--
        flushExifReport()
      }
    }

    // Which EXIF fields the poses derive from, as a NUMBER (FNV-1a over them). Each
    // image's metadata lands separately, so this re-evaluates once per image: as one
    // joined string it built ~150 characters × every image on every landing (O(N²)
    // characters for one import) and ran a full sync each time (O(N³) with the old
    // linear lookups). The sync itself is debounced to the end of a burst, with a
    // maximum wait so a long import still shows its cameras on the way.
    const EXIF_FIELDS = [
      'gpsLat',
      'gpsLon',
      'gpsAlt',
      'gpsAltRef',
      'gpsHorizontalAccuracy',
      'gpsAccuracyX',
      'gpsAccuracyY',
      'gpsAccuracyZ',
      'gpsDirection',
      'gpsDirectionRef',
      'cameraOmega',
      'cameraPhi',
      'cameraKappa',
      'cameraAccuracyOmega',
      'cameraAccuracyPhi',
      'cameraAccuracyKappa',
    ]
    const exifSig = computed(() => {
      let h = 0x811c9dc5
      const mixStr = (s) => {
        s = String(s ?? '')
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
        h = Math.imul(h ^ 0x7c, 0x01000193) >>> 0
      }
      for (const im of images.value) {
        const m = im.meta || {}
        mixStr(im.id)
        mixStr(im.name)
        for (const k of EXIF_FIELDS) mixStr(m[k])
      }
      return `${images.value.length}:${h}`
    })
    let syncTimer = null,
      syncDeadline = 0
    const scheduleExifSync = () => {
      const now = Date.now()
      if (syncTimer == null) syncDeadline = now + 3000
      clearTimeout(syncTimer)
      syncTimer = setTimeout(
        () => {
          syncTimer = null
          syncExifPoses()
        },
        Math.max(0, Math.min(300, syncDeadline - now)),
      )
    }
    watch(exifSig, scheduleExifSync, { immediate: true })

    // Only { purge: true } deletes persisted data; a plain clear (project
    // switch/close) leaves OPFS intact so restore can read it back.
    function clear({ purge = false } = {}) {
      poses.value = []
      posesReadFor = null
      // A sync scheduled or running for the project left ends here (it also checks the
      // project id after each wait); the next project schedules its own.
      clearTimeout(syncTimer)
      syncTimer = null
      exifSyncGeneration++
      pendingExif = null
      if (purge && isPersisting()) opfs.deletePoses(projects.currentProjectId).catch(() => {})
    }

    // While an open has not read poses.json yet the EXIF sync waits: the image list
    // appears early in an open (and the project stores' restores queue behind an earlier
    // one), so a sync would otherwise see no poses, derive EXIF ones and save them over
    // the file before it is read (imported poses lost). restore runs the sync itself
    // once the file is in. A new project, which restores nothing, is never held.
    let restoringPoses = 0
    let posesReadFor = null
    const posesNotRead = () =>
      restoringPoses > 0 || (projectRestoring.value && posesReadFor !== projects.currentProjectId)
    async function restore({ projectId, projectData }) {
      restoringPoses++
      try {
        await restoreNow({ projectId, projectData })
        posesReadFor = projectId
      } finally {
        restoringPoses--
      }
      if (projectId === projects.currentProjectId) await syncExifPoses()
    }

    async function restoreNow({ projectId, projectData }) {
      const projectCrs = projectData?.crs
      poses.value = []
      const data = await opfs.loadPoses(projectId)
      if (!data?.poses?.length) return
      if (data.crs && projectCrs && data.crs !== projectCrs) {
        await ensureProjection(data.crs).catch(() => {})
        await ensureProjection(projectCrs).catch(() => {})
        poses.value = data.poses.map((p) => reprojectPose(p, data.crs, projectCrs))
        await opfs
          .savePoses(projectId, { crs: projectCrs, poses: poses.value })
          .catch((err) =>
            log(`Saving the camera positions in the project CRS failed: ${err?.message ?? err}`, 'warn', 'Poses'),
          )
      } else {
        poses.value = data.poses.map(normalizePose)
      }
      resolveImageMatches()
      log(`Poses restored: ${poses.value.length}`, 'info', 'Poses')
    }

    // Re-project all stored poses when the project CRS changes.
    async function reprojectPoses(fromCrs, toCrs) {
      if (!poses.value.length || fromCrs === toCrs) {
        await save()
        return
      }
      await ensureProjection(fromCrs).catch(() => {})
      await ensureProjection(toCrs).catch(() => {})
      poses.value = poses.value.map((p) => reprojectPose(p, fromCrs, toCrs))
      await save()
      log(`Poses re-projected to ${toCrs}`, 'info', 'Poses')
    }

    return {
      poses,
      addPoses,
      syncExifPoses,
      reprojectPoses,
      restore,
      clear,
    }
  }),
)
