// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref, watch, computed } from 'vue'
import { defineStore } from 'pinia'
import { useLog } from '../composables/useLog.js'
import {
  datumTransformation,
  latitudeProblem,
  ensureProjection,
  importHeightFactor,
  isGeographic,
  localMetricFrame,
  metresPerCrsUnit,
  metresToCrsUnits,
  transform,
} from '../core/crs.js'
import { pointScaleFactor } from '../core/products/localFrame.js'
import { GCP_ACCURACY_PRESETS, confidenceToSigma, precisionFromGcp } from '../core/gcpAccuracy.js'
import { reprojectGcpWithAccuracy } from '../core/gcpReproject.js'
import { hasGcpElevation, normalizeGcpRole } from '../core/io/gcp.js'
import { isVerticalDatum } from '../core/verticalDatum.js'
import {
  addMarks,
  assignPendingMark,
  discardPendingMark,
  listPendingMarks,
  markFinder,
  newMark,
  pinIfShared,
  relinkMarks,
} from '../core/io/gcpMarks.js'
import * as opfs from '../utils/opfs.js'
import { createDocumentSaver } from '../utils/documentSaver.js'
import { registerProjectStore } from './projectStores.js'
import { useImagesStore } from './useImagesStore.js'
import { useProjectsStore } from './useProjectsStore.js'
import { pluralize } from '../core/textFormat.js'
import { REFERENCE_ACCURACY_DEFAULTS } from '../core/defaults.user.js'
import { editCommand } from '../core/help/consoleEdits.js'
import { cleanNote, noteGist, noteForCommand } from '../core/notes.js'

// Default accuracy of image observations (marker projections), in pixels.
// Ground-coordinate accuracy has no implicit default: it must be declared.
const DEFAULT_ACCURACY_IMG = REFERENCE_ACCURACY_DEFAULTS.markerPx

// Project-scoped store: ground control points, stored in the project's working CRS.
//
// Reads the image list (to resolve observation image names → ids) from the images
// store and the project CRS / persistence flags from the projects store.
// User-facing noun per role. One table so the log line, the sidebar badge title
// and the table select cannot drift apart.
const ROLE_NOUNS = { control: 'control point', check: 'checkpoint', marker: 'marker' }

export const useGcpsStore = registerProjectStore(
  defineStore('gcps', () => {
    const { log } = useLog()
    const imagesStore = useImagesStore()
    const projects = useProjectsStore()

    // [{ id, name, role:'control'|'check'|'marker', x, y, z, accuracyX, accuracyY,
    //    accuracyZ, correlations, provenance/datum, accuracyImgX, accuracyImgY,
    //    observations: [{ imageId, imageName, px, py, accuracyX, accuracyY }], enabled }]
    // `role` and `enabled` are orthogonal: an enabled checkpoint is measured but
    // never enters georeferencing or BA; disabled points enter neither solve nor report.
    // A **marker** is a point with image observations and NO surveyed coordinates —
    // a scale-bar endpoint (see core/products/scale.js). Null coordinates are useful
    // representation but NOT the safety boundary: every constraint gate tests
    // `role === 'control'` explicitly, so a marker that somehow acquires finite
    // coordinates still cannot become ground control.
    const gcps = ref([])
    const importDefaults = ref({
      accuracies: { x: null, y: null, z: null },
      imageAccuracies: { x: 1, y: 1 },
      settings: { preset: 'unknown', convention: '1sigma', unit: 'metres', verticalDatum: 'unknown' },
    })

    // Canonicalize current-schema values loaded from persistence. Missing or
    // invalid ground uncertainty stays unknown and therefore cannot constrain a
    // solve; no compatibility defaults are inferred from retired fields.
    function normalize(g) {
      const positive = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null)
      const correlation = (value) =>
        Number.isFinite(Number(value)) ? Math.max(-0.999, Math.min(0.999, Number(value))) : 0

      g.role = normalizeGcpRole(g.role)
      g.accuracyX = positive(g.accuracyX)
      g.accuracyY = positive(g.accuracyY)
      g.accuracyZ = positive(g.accuracyZ)
      g.accuracyImgX = positive(g.accuracyImgX) ?? DEFAULT_ACCURACY_IMG
      g.accuracyImgY = positive(g.accuracyImgY) ?? DEFAULT_ACCURACY_IMG
      g.accuracyConvention ??= '1sigma'
      g.verticalDatum ??= 'unknown'
      g.correlationXY = correlation(g.correlationXY)
      g.correlationXZ = correlation(g.correlationXZ)
      g.correlationYZ = correlation(g.correlationYZ)
      g.accuracyStatus = precisionFromGcp(g)
        ? g.accuracyStatus && g.accuracyStatus !== 'unknown'
          ? g.accuracyStatus
          : 'declared'
        : 'unknown'
      for (const o of g.observations || []) {
        o.accuracyX = positive(o.accuracyX) ?? g.accuracyImgX
        o.accuracyY = positive(o.accuracyY) ?? g.accuracyImgY
      }
      return g
    }

    // Persist only when a project is open and OPFS is usable (see useProjectsStore).
    const isPersisting = () => projects.isPersisting

    const save = createDocumentSaver({
      label: 'gcps',
      currentProjectId: () => projects.currentProjectId,
      isPersisting,
      build: () => ({ crs: projects.currentCrs, gcps: gcps.value, importDefaults: importDefaults.value }),
      write: opfs.saveGcps,
      onError: (err) => log(`GCP save failed: ${err?.message ?? err}`, 'error', 'Georeferencing'),
    })

    // Which photo a mark's name means (core/io/gcpMarks.js). Indexed once per image-list
    // change, so a full reconcile is O(observations + images) rather than a scan per mark.
    const finder = computed(() => markFinder(imagesStore.images))

    // Re-link every mark against the current image list. Marks imported before their
    // image was loaded carry a null `imageId`; this backfills them once the image
    // arrives, and drops the id again if that image is later removed. Keeps the
    // stored `imageId` authoritative so the sidebar can gate the jump-to-image
    // link on "image actually exists". Runs on every image-list change.
    function reconcileObservationImageIds() {
      let changed = false
      for (const g of gcps.value) if (relinkMarks(g, finder.value)) changed = true
      if (changed) save()
    }
    // The image list changes identity on add/remove (and names on rename); re-run
    // resolution so GCP links track it.
    watch(
      () => imagesStore.images.map((img) => `${img.id}:${img.name}:${img.sourceName ?? ''}`).join('|'),
      () => reconcileObservationImageIds(),
    )

    // The marks that wait for the user to say which photo they are on.
    const pendingMarks = computed(() => listPendingMarks(gcps.value, finder.value))

    function resolvePendingMark(gcpId, markId, imageId) {
      const g = gcps.value.find((x) => x.id === gcpId)
      const mark = g?.pendingMarks?.find((m) => m.id === markId)
      if (!mark || !assignPendingMark(g, markId, imageId, finder.value)) return false
      const { name } = finder.value.byId.get(imageId)
      log(`${g.name}: mark put on "${name}"`, 'info', 'Georeferencing', {
        channel: 'activity',
        command: editCommand('gcp place', [g.name, name, mark.px, mark.py]),
      })
      save()
      return true
    }

    // For the console: the waiting mark at a pixel, or the only one that waits.
    function findPendingMark(gcpId, px = null, py = null) {
      const marks = pendingMarks.value.filter((m) => m.gcpId === gcpId)
      if (px == null) return marks.length === 1 ? marks[0] : null
      return marks.find((m) => Math.abs(m.px - px) <= 0.5 && Math.abs(m.py - (py ?? m.py)) <= 0.5) ?? null
    }

    // Marks of another project that wait there (Import ▸ Project) wait here too, on the
    // point of the same name.
    function addPendingMarks(name, marks) {
      const g = gcps.value.find((x) => x.name === name)
      if (!g || !marks?.length) return
      addMarks(
        g,
        marks.map((mark) => ({ mark, waiting: true })),
        finder.value,
      )
      save()
    }

    function removePendingMark(gcpId, markId) {
      const g = gcps.value.find((x) => x.id === gcpId)
      const mark = g?.pendingMarks?.find((m) => m.id === markId)
      if (!mark || !discardPendingMark(g, markId)) return false
      log(`${g.name}: a mark without a photo was discarded`, 'info', 'Georeferencing', {
        channel: 'activity',
        command: editCommand('gcp discard', [g.name, mark.px, mark.py]),
      })
      save()
      return true
    }

    // A point a file left unnamed is the one at its place (its generated name may belong
    // to another point by now).
    const PLACE_TOLERANCE_M = 1e-3
    const PLACE_TOLERANCE_DEG = 1e-8
    function pointAt(x, y, z) {
      const near = isGeographic(projects.currentCrs) ? PLACE_TOLERANCE_DEG : PLACE_TOLERANCE_M
      return gcps.value.find(
        (g) =>
          g.x != null &&
          Math.abs(g.x - x) <= near &&
          Math.abs(g.y - y) <= near &&
          (g.z == null || z == null ? g.z == z : Math.abs(g.z - z) <= PLACE_TOLERANCE_M),
      )
    }
    // `reserved`: the names the file gives, which a generated name must not take first.
    function freeName(name, reserved) {
      const taken = new Set([...gcps.value.map((g) => g.name), ...reserved])
      const prefix = name.replace(/\d+$/, '')
      let n = Number(name.slice(prefix.length)) || 1
      let free = name
      while (taken.has(free)) free = `${prefix}${++n}`
      return free
    }

    // Add parsed GCPs (given in `sourceCrs`), transforming positions into the project CRS.
    async function addGcps(
      rawGcps,
      sourceCrs,
      defaultAccuracies = {},
      accuracySettings = {},
      defaultImageAccuracies = {},
    ) {
      const projectId = projects.currentProjectId
      const projCrs = projects.currentCrs
      const imageDefaults = {
        x:
          Number.isFinite(Number(defaultImageAccuracies.x)) && Number(defaultImageAccuracies.x) > 0
            ? Number(defaultImageAccuracies.x)
            : 1,
        y:
          Number.isFinite(Number(defaultImageAccuracies.y)) && Number(defaultImageAccuracies.y) > 0
            ? Number(defaultImageAccuracies.y)
            : 1,
      }
      // If either CRS can't be resolved, transform() below would throw mid-loop —
      // bail with a clear log instead of rejecting silently into the caller.
      try {
        await ensureProjection(sourceCrs)
        await ensureProjection(projCrs)
      } catch (err) {
        log(
          `GCP import failed: could not resolve the coordinate system (${err?.message ?? err})`,
          'error',
          'Georeferencing',
        )
        return 0
      }
      // Longitude and latitude columns the other way round give latitudes beyond ±90°.
      const latCheck = isGeographic(sourceCrs) ? latitudeProblem(rawGcps.filter((r) => r.x != null)) : null
      if (latCheck)
        log(
          `${latCheck.outOfRange.toLocaleString('en')} GCP rows have a latitude beyond ±90° in ${sourceCrs}` +
            (latCheck.swapped
              ? ': the longitude and latitude columns look swapped; import again with them the other way round'
              : '; those rows are left out'),
          latCheck.swapped ? 'error' : 'warn',
          'Georeferencing',
        )
      if (latCheck?.swapped) return 0
      // The datum transformation the import goes through (core/crs.js), on the record.
      const datum = datumTransformation(sourceCrs, projCrs)
      if (datum)
        log(
          `GCP import from ${sourceCrs} to ${projCrs}: ${datum.text}`,
          datum.kind === 'none' ? 'warn' : 'info',
          'Georeferencing',
        )
      if (projects.currentProjectId !== projectId) return 0
      // The CSV import dialog reopens on what was used last. Programmatic callers
      // (reviewed reference-ortho candidates) pass rememberDefaults: false so their
      // null accuracies don't overwrite the user's remembered survey settings.
      if (accuracySettings.rememberDefaults !== false)
        importDefaults.value = {
          accuracies: {
            x: defaultAccuracies.x ?? null,
            y: defaultAccuracies.y ?? null,
            z: defaultAccuracies.z ?? null,
          },
          imageAccuracies: imageDefaults,
          settings: {
            preset: accuracySettings.preset ?? 'custom',
            convention: accuracySettings.convention ?? '1sigma',
            unit: accuracySettings.unit ?? 'project',
            verticalDatum: accuracySettings.verticalDatum ?? 'unknown',
            heightUnit: accuracySettings.heightUnit ?? 'crs',
          },
        }

      let added = 0,
        unconstrained = 0,
        lost = 0,
        waiting = 0
      // `fileNames`: the marks name photos as a file does, not as the project labels them.
      const marksOf = (raw) =>
        (raw.observations || []).map((o) =>
          newMark(o, finder.value, {
            fromFile: !!accuracySettings.fileNames,
            accuracyX: Number.isFinite(o.accuracyX) && o.accuracyX > 0 ? o.accuracyX : imageDefaults.x,
            accuracyY: Number.isFinite(o.accuracyY) && o.accuracyY > 0 ? o.accuracyY : imageDefaults.y,
          }),
        )
      const convention = accuracySettings.convention ?? '1sigma'
      const unit = accuracySettings.unit ?? 'project'
      const importedAccuracy = (value, fallback = null, axis = 'x') => {
        const sigma = confidenceToSigma(value, convention, axis)
        return sigma ?? fallback
      }
      const defaults = {
        x: importedAccuracy(defaultAccuracies.x, null, 'x'),
        y: importedAccuracy(defaultAccuracies.y, null, 'y'),
        z: importedAccuracy(defaultAccuracies.z, null, 'z'),
      }
      const toProjectAccuracy = (raw, values) => {
        const base = {
          x: raw.x,
          y: raw.y,
          z: raw.z,
          accuracyX: values.x,
          accuracyY: values.y,
          accuracyZ: values.z,
          correlationXY: raw.correlationXY ?? 0,
          correlationXZ: raw.correlationXZ ?? 0,
          correlationYZ: raw.correlationYZ ?? 0,
        }
        if (![values.x, values.y, values.z].every((v) => Number.isFinite(v) && v > 0)) return base
        if (unit === 'source') return reprojectGcpWithAccuracy(base, sourceCrs, projCrs)
        if (unit === 'metres') {
          if (isGeographic(projCrs)) {
            const [lon, lat] = transform([raw.x, raw.y], sourceCrs, projCrs)
            return reprojectGcpWithAccuracy({ ...base, x: 0, y: 0 }, localMetricFrame(lon, lat), projCrs)
          }
          // A σ in metres is a length on the ground; the grid's E/N are scaled by the
          // projection's point scale factor k there (0.04 % on a UTM edge, 2–3 % near the
          // pole in a polar stereographic), so the grid σ is k times it.
          const [gx, gy] = transform([raw.x, raw.y], sourceCrs, projCrs)
          const k =
            pointScaleFactor((xy) => transform(xy, projCrs, 'EPSG:4326'), gx, gy, {
              metresPerUnit: metresPerCrsUnit(projCrs) ?? 1,
            }) ?? 1
          return {
            ...base,
            accuracyX: k * metresToCrsUnits(values.x, projCrs),
            accuracyY: k * metresToCrsUnits(values.y, projCrs),
            accuracyZ: metresToCrsUnits(values.z, projCrs),
          }
        }
        return base
      }
      let markers = 0
      const reserved = rawGcps.filter((r) => !r.generatedName).map((r) => r.name)
      for (const raw of rawGcps) {
        // No ground position (a file of image observations): the observations join a
        // point of that name, or the point becomes a marker — never a control point.
        if (raw.x == null || raw.y == null) {
          const marks = marksOf(raw)
          const existing = gcps.value.find((g) => g.name === raw.name)
          if (existing) {
            waiting += addMarks(existing, marks, finder.value)
          } else if (marks.length) {
            const marker = {
              id: crypto.randomUUID(),
              name: raw.name,
              role: 'marker',
              x: null,
              y: null,
              z: null,
              accuracyX: null,
              accuracyY: null,
              accuracyZ: null,
              correlationXY: 0,
              correlationXZ: 0,
              correlationYZ: 0,
              accuracyStatus: 'unknown',
              accuracyConvention: '1sigma',
              verticalDatum: 'unknown',
              accuracyImgX: imageDefaults.x,
              accuracyImgY: imageDefaults.y,
              observations: [],
              enabled: true,
            }
            waiting += addMarks(marker, marks, finder.value)
            gcps.value.push(marker)
            added++
            markers++
          }
          continue
        }
        const [x, y] = transform([raw.x, raw.y], sourceCrs, projCrs)
        // Heights in the unit the import says (the source CRS's linear unit by default),
        // turned into the project's (as a CRS change does).
        const z = (raw.z ?? 0) * importHeightFactor(accuracySettings.heightUnit ?? 'crs', sourceCrs, projCrs)
        // A CRS whose datum shift needs a grid file transforms to NaN: never store it.
        // A latitude beyond ±90° is no place (latitudeProblem above); some projections
        // still give it finite coordinates.
        if (!Number.isFinite(x) || !Number.isFinite(y) || (latCheck && Math.abs(raw.y) > 90)) {
          lost++
          continue
        }
        const values = {
          x: importedAccuracy(raw.accuracyX, defaults.x, 'x'),
          y: importedAccuracy(raw.accuracyY, defaults.y, 'y'),
          z: importedAccuracy(raw.accuracyZ, defaults.z, 'z'),
        }
        const accuracy = toProjectAccuracy(raw, values)
        const hasAccuracy = precisionFromGcp(accuracy) != null
        if (!hasAccuracy) unconstrained++
        const hasExplicitAccuracy = [raw.accuracyX, raw.accuracyY, raw.accuracyZ].some((v) => v != null)
        const atPlace = raw.generatedName ? pointAt(x, y, raw.z != null ? z : null) : null
        const existing = raw.generatedName ? atPlace : gcps.value.find((g) => g.name === raw.name)
        const marks = marksOf(raw)
        if (existing) {
          // Merge: update position + append observations we don't already have
          // (re-importing the same file must not duplicate observations).
          existing.x = x
          existing.y = y
          existing.z = raw.z != null ? z : existing.z
          // A nameless row says nothing about the role of the point it lands on.
          if (!raw.generatedName) existing.role = normalizeGcpRole(raw.role ?? existing.role)
          // Only explicit per-row values replace existing accuracies. Import-wide
          // fallbacks are for new points and must not erase later manual edits.
          if (raw.accuracyX != null) existing.accuracyX = accuracy.accuracyX
          if (raw.accuracyY != null) existing.accuracyY = accuracy.accuracyY
          if (raw.accuracyZ != null) existing.accuracyZ = accuracy.accuracyZ
          if ([raw.accuracyX, raw.accuracyY, raw.accuracyZ].some((v) => v != null)) {
            existing.correlationXY = accuracy.correlationXY ?? 0
            existing.correlationXZ = accuracy.correlationXZ ?? 0
            existing.correlationYZ = accuracy.correlationYZ ?? 0
            existing.accuracyStatus = hasAccuracy ? 'declared' : 'unknown'
          }
          const datum = raw.verticalDatum ?? accuracySettings.verticalDatum
          if (datum) existing.verticalDatum = datum
          waiting += addMarks(existing, marks, finder.value)
        } else {
          const point = {
            id: crypto.randomUUID(),
            name: raw.generatedName ? freeName(raw.name, reserved) : raw.name,
            role: normalizeGcpRole(raw.role),
            x,
            y,
            z: raw.z != null ? z : null,
            accuracyX: accuracy.accuracyX,
            accuracyY: accuracy.accuracyY,
            accuracyZ: accuracy.accuracyZ,
            correlationXY: accuracy.correlationXY ?? 0,
            correlationXZ: accuracy.correlationXZ ?? 0,
            correlationYZ: accuracy.correlationYZ ?? 0,
            accuracyStatus: hasAccuracy
              ? hasExplicitAccuracy || accuracySettings.preset === 'custom'
                ? 'declared'
                : `preset:${accuracySettings.preset ?? 'custom'}`
              : 'unknown',
            accuracyConvention: '1sigma',
            verticalDatum: raw.verticalDatum ?? accuracySettings.verticalDatum ?? 'unknown',
            accuracyImgX: imageDefaults.x,
            accuracyImgY: imageDefaults.y,
            observations: [],
            enabled: true,
          }
          waiting += addMarks(point, marks, finder.value)
          gcps.value.push(point)
          added++
        }
      }
      if (waiting)
        log(
          `${pluralize(waiting, 'GCP mark')} not assigned: the photo name fits more than one photo. ` +
            'Choose the photo for each in the list of marks without a photo.',
          'warn',
          'Georeferencing',
        )
      if (lost)
        log(
          `${pluralize(lost, 'GCP')} left out: ${lost === 1 ? 'its position does' : 'their positions do'} not ` +
            `transform from ${sourceCrs} to ${projCrs} (a datum shift that needs a grid file WebSfM does not ` +
            'have). Choose a CRS in a modern datum or UTM.',
          added || markers ? 'warn' : 'error',
          'Georeferencing',
        )
      if (lost && !added && !markers) return 0
      const obsCount = rawGcps.reduce((n, g) => n + (g.observations?.length || 0), 0)
      log(
        `GCPs imported: ${pluralize(added, 'point')}${markers ? ` (${pluralize(markers, 'marker')} without coordinates)` : ''}` +
          `${obsCount ? `, ${pluralize(obsCount, 'observation')}` : ''} (from ${sourceCrs})`,
        'success',
        'Georeferencing',
      )
      if (unconstrained)
        log(
          `${pluralize(unconstrained, 'imported GCP')} ${unconstrained === 1 ? 'has' : 'have'} unknown or invalid covariance and will not constrain the solution`,
          'warn',
          'Georeferencing',
        )
      await save()
      return added
    }

    // Manually create a blank reference point (no import needed). Observations are
    // marked interactively via setObservation. Returns the new point's id.
    //
    // Every kind seeds all three coordinates null: no position yet. (0, 0) would be
    // a finite coordinate, a point at the CRS origin, which the map then zooms out
    // to show; zero is a valid sea-level Z, never a missing-value sentinel. A
    // control point is ground control only once X, Y and Z are typed in
    // (isGroundControl), and the map draws it once X and Y are.
    //
    // Never create a control point and mutate its role afterwards — that is exactly
    // how a marker ends up carrying coordinates.
    function addPoint({ role = 'control', name = null } = {}) {
      const kind = normalizeGcpRole(role)
      const marker = kind === 'marker'
      const n = gcps.value.length + 1
      const id = crypto.randomUUID()
      gcps.value.push({
        id,
        name: name?.trim() || (marker ? `Marker ${n}` : `GCP ${n}`),
        role: kind,
        x: null,
        y: null,
        z: null,
        accuracyX: null,
        accuracyY: null,
        accuracyZ: null,
        correlationXY: 0,
        correlationXZ: 0,
        correlationYZ: 0,
        accuracyStatus: 'unknown',
        accuracyConvention: '1sigma',
        verticalDatum: 'unknown',
        accuracyImgX: DEFAULT_ACCURACY_IMG,
        accuracyImgY: DEFAULT_ACCURACY_IMG,
        observations: [],
        enabled: true,
      })
      const added = gcps.value[gcps.value.length - 1]
      log(`Added ${marker ? 'marker' : 'GCP'} ${added.name}`, 'info', 'Georeferencing', {
        channel: 'activity',
        command: editCommand('gcp add', [added.name, kind]),
      })
      save()
      return id
    }

    // Back-compat alias for the many call sites that mean "add a control point".
    const addGcp = () => addPoint({ role: 'control' })

    function setGcpName(id, name) {
      const g = gcps.value.find((x) => x.id === id)
      const trimmed = (name ?? '').trim()
      if (!g || !trimmed) return
      g.name = trimmed
      save()
    }

    // Right-click ▸ Note… (core/notes.js): a GCP's note; blank text removes it.
    function setGcpNote(id, text) {
      const g = gcps.value.find((x) => x.id === id)
      const note = cleanNote(text)
      if (!g || note === (g.note ?? '')) return false
      if (note) g.note = note
      else delete g.note
      log(note ? `Note on ${g.name}: ${noteGist(note)}` : `Note on ${g.name} removed`, 'info', 'Georeferencing', {
        channel: 'activity',
        command: editCommand('gcp note', note ? [g.name, noteForCommand(note)] : [g.name]),
      })
      save()
      return true
    }

    function setGcpRole(id, role) {
      const g = gcps.value.find((x) => x.id === id)
      if (!g) return
      const next = normalizeGcpRole(role)
      if (g.role === next) return
      // A marker made control keeps its null coordinates: no position until typed.
      g.role = next
      log(`${g.name} is now a ${ROLE_NOUNS[next]}`, 'info', 'Georeferencing', {
        channel: 'activity',
        command: editCommand('gcp role', [g.name, next]),
      })
      save()
    }

    function setGcpVerticalDatum(id, verticalDatum) {
      const g = gcps.value.find((x) => x.id === id)
      if (!g || !isVerticalDatum(verticalDatum)) return
      g.verticalDatum = verticalDatum
      save()
    }

    // Update one ground-position axis ('x' | 'y' | 'z') of a GCP, in project-CRS
    // units. Empty clears it; invalid input is ignored (keeps the previous value)
    // rather than silently persisting a NaN.
    function setGcpPosition(id, axis, value) {
      const g = gcps.value.find((x) => x.id === id)
      if (!g || (axis !== 'x' && axis !== 'y' && axis !== 'z')) return
      // Empty clears the axis: no coordinate (never 0, a real position).
      if (String(value ?? '').trim() === '') {
        g[axis] = null
        save()
        return
      }
      const num = Number(value)
      if (!Number.isFinite(num)) return
      g[axis] = num
      save()
    }

    // Update one accuracy field of a GCP: ground 'x'|'y'|'z' (CRS units) or image
    // 'imgx'|'imgy' (pixels). Empty clears the declaration; invalid numeric input
    // is ignored so we never persist NaN.
    const ACCURACY_FIELDS = {
      x: { prop: 'accuracyX' },
      y: { prop: 'accuracyY' },
      z: { prop: 'accuracyZ' },
      imgx: { prop: 'accuracyImgX' },
      imgy: { prop: 'accuracyImgY' },
    }
    function setGcpAccuracy(id, kind, value) {
      const field = ACCURACY_FIELDS[kind]
      const g = gcps.value.find((x) => x.id === id)
      if (!field || !g) return
      if (String(value ?? '').trim() === '') g[field.prop] = null
      else {
        const num = Number(value)
        if (!(Number.isFinite(num) && num > 0)) return
        g[field.prop] = num
      }
      if (kind === 'x' || kind === 'y' || kind === 'z') {
        g.accuracyStatus = [g.accuracyX, g.accuracyY, g.accuracyZ].every((v) => Number.isFinite(v) && v > 0)
          ? 'declared'
          : 'unknown'
      }
      save()
    }

    // A GCP's ground accuracy from a preset of GCP_ACCURACY_PRESETS (core/gcpAccuracy.js,
    // in metres, as the GCP import applies them): 'unknown' clears it, so the point no
    // longer constrains the fit. 'custom' keeps the typed values. Returns false for an
    // unknown preset or a marker, which has no ground position.
    function setGcpAccuracyPreset(id, presetId) {
      const g = gcps.value.find((x) => x.id === id)
      const preset = GCP_ACCURACY_PRESETS[presetId]
      if (!g || !preset || g.role === 'marker' || presetId === 'custom') return false
      const crs = projects.currentCrs
      g.accuracyX = preset.x == null ? null : metresToCrsUnits(preset.x, crs)
      g.accuracyY = preset.y == null ? null : metresToCrsUnits(preset.y, crs)
      g.accuracyZ = preset.z == null ? null : metresToCrsUnits(preset.z, crs)
      g.accuracyStatus = presetId === 'unknown' ? 'unknown' : `preset:${presetId}`
      save()
      return true
    }

    // Include/exclude a GCP from the georeference fit, BA anchoring and the
    // accuracy report. The visible, reversible way to drop a GCP the accuracy
    // table shows to be bad — see CLAUDE.md on why that report never rejects
    // marks on its own.
    function setGcpEnabled(id, enabled) {
      const g = gcps.value.find((x) => x.id === id)
      if (!g) return false
      g.enabled = !!enabled
      log(`GCP ${g.name} ${g.enabled ? 'enabled' : 'disabled'}`, 'info', 'Georeferencing', {
        channel: 'activity',
        command: editCommand(`gcp ${g.enabled ? 'enable' : 'disable'}`, [g.name]),
      })
      save()
      return true
    }

    function removeGcp(id) {
      const idx = gcps.value.findIndex((g) => g.id === id)
      if (idx === -1) return false
      const [removed] = gcps.value.splice(idx, 1)
      log(`Removed GCP ${removed.name}`, 'info', 'Georeferencing', {
        channel: 'activity',
        command: editCommand('gcp remove', [removed.name]),
      })
      save()
      return true
    }

    // ── Reference DEM: fill / check GCP elevations ──────────────────────────────
    //
    // The payoff of the external-reference-data feature: a GCP placed on a map has
    // no elevation, and a reference DEM has one everywhere.
    //
    // ⚠ The accuracy is not optional. `accuracyZ` feeds the bundle-adjustment
    // anchor weight and the Horn fit, so a GCP whose Z came off a 30 m COP30 tile
    // but still claims survey-grade σ will quietly dominate both. The reference
    // raster must therefore carry a *declared* vertical accuracy before it can
    // fill anything — we refuse rather than invent one.
    //
    // `sampleDem(x, y)` is injected (useExternalStore.sampleReferenceDem) so this
    // store keeps no dependency on the external store, and resolves to
    // { z, accuracy, datum, rasterName } | null.
    async function fillZFromReferenceDem(sampleDem, { ids = null, overwrite = false } = {}) {
      const targets = gcps.value.filter((g) => (ids ? ids.includes(g.id) : true))
      let filled = 0,
        skippedHasZ = 0,
        skippedNoData = 0,
        skippedNoPosition = 0,
        refused = 0

      for (const g of targets) {
        // A marker, or a point with no X/Y yet, has nowhere to sample.
        if (g.role === 'marker' || !Number.isFinite(g.x) || !Number.isFinite(g.y)) {
          skippedNoPosition++
          continue
        }
        // Null means missing; zero is a valid measured sea-level elevation.
        const hasZ = hasGcpElevation(g)
        if (hasZ && !overwrite) {
          skippedHasZ++
          continue
        }

        // In the GCP's own declared datum when the DEM's converts to it (the geoid
        // separation, core/verticalDatum.js); otherwise the GCP takes the DEM's datum.
        const hit = await sampleDem(g.x, g.y, { datum: g.verticalDatum })
        if (!hit || hit.z == null) {
          log(`GCP ${g.name}: outside the reference DEM (or on nodata) — Z left unchanged`, 'warn', 'Georeferencing')
          skippedNoData++
          continue
        }
        if (hit.accuracy == null) {
          log(
            `GCP ${g.name}: reference DEM "${hit.rasterName}" has no declared vertical ` +
              'accuracy, so filling Z would make this GCP claim survey-grade accuracy it ' +
              "does not have. Set the dataset's vertical accuracy first.",
            'warn',
            'Georeferencing',
          )
          refused++
          continue
        }

        const before = g.z,
          beforeDatum = g.verticalDatum ?? 'unknown'
        g.z = hit.z
        g.accuracyZ = hit.accuracy
        g.verticalDatum = hit.datum ?? 'unknown'
        g.accuracyStatus = [g.accuracyX, g.accuracyY, g.accuracyZ].every((v) => Number.isFinite(v) && v > 0)
          ? 'declared'
          : 'unknown'
        filled++
        log(
          `GCP ${g.name}: Z ${before == null ? '—' : fmtNum(before)} → ${fmtNum(hit.z)} ` +
            `from "${hit.rasterName}" (σ ${hit.accuracy}, ${hit.datum}${shiftNote(hit)})`,
          'debug',
          'Georeferencing',
        )
        if (beforeDatum !== 'unknown' && beforeDatum !== g.verticalDatum) {
          log(
            `GCP ${g.name}: ⚠ its height datum was ${beforeDatum}; the DEM's ${g.verticalDatum} cannot be ` +
              "converted to it, so the GCP now carries the DEM's datum.",
            'warn',
            'Georeferencing',
          )
        }
        if (hit.datum === 'unknown') {
          log(
            `GCP ${g.name}: ⚠ that DEM's vertical datum is undeclared — an ellipsoid/geoid ` +
              'mismatch is tens of metres in polar regions.',
            'warn',
            'Georeferencing',
          )
        }
      }

      log(
        `Fill Z from reference DEM: ${filled} filled` +
          `${skippedHasZ ? `, ${skippedHasZ} already had Z` : ''}` +
          `${skippedNoData ? `, ${skippedNoData} outside/nodata` : ''}` +
          `${skippedNoPosition ? `, ${skippedNoPosition} without X/Y` : ''}` +
          `${refused ? `, ${refused} refused (no declared vertical accuracy)` : ''}`,
        filled ? 'success' : 'warn',
        'Georeferencing',
      )
      if (filled) save()
      return { filled, skippedHasZ, skippedNoData, skippedNoPosition, refused }
    }

    // A ground position read off a reference raster (A-5, useExternalStore
    // pickGroundControl): X/Y and their σ from the raster's pixel size, Z and its σ
    // from a reference DEM there — but only one with a declared vertical accuracy
    // (the Fill Z rule above). Without one, Z is left as it was and the log says so.
    function setGcpFromReference(id, { x, y, sigma, rasterName, dem }) {
      const g = gcps.value.find((gg) => gg.id === id)
      if (!g || g.role === 'marker' || !Number.isFinite(x) || !Number.isFinite(y)) return false
      g.x = x
      g.y = y
      if (sigma > 0) {
        g.accuracyX = sigma
        g.accuracyY = sigma
      }
      const zUsable = dem?.z != null && dem.accuracy != null
      if (zUsable) {
        g.z = dem.z
        g.accuracyZ = dem.accuracy
        g.verticalDatum = dem.datum ?? 'unknown'
      }
      g.accuracyStatus = [g.accuracyX, g.accuracyY, g.accuracyZ].every((v) => Number.isFinite(v) && v > 0)
        ? 'declared'
        : 'unknown'
      log(
        `GCP ${g.name}: position (${fmtNum(x)}, ${fmtNum(y)}) σ ${fmtNum(sigma)} from "${rasterName}"` +
          (zUsable
            ? `, Z ${fmtNum(dem.z)} σ ${dem.accuracy} (${dem.datum}${shiftNote(dem)}) from "${dem.rasterName}"`
            : ''),
        'info',
        'Georeferencing',
      )
      if (!zUsable) {
        log(
          `GCP ${g.name}: Z ${g.z == null ? 'left empty' : 'unchanged'} — ` +
            (dem?.z != null
              ? `reference DEM "${dem.rasterName}" has no declared vertical accuracy`
              : 'no reference DEM covers this point'),
          'warn',
          'Georeferencing',
        )
      } else if (dem.datum === 'unknown') {
        log(
          `GCP ${g.name}: ⚠ that DEM's vertical datum is undeclared — an ellipsoid/geoid ` +
            'mismatch is tens of metres in polar regions.',
          'warn',
          'Georeferencing',
        )
      }
      save()
      return true
    }

    // Non-destructive counterpart: report DEM-minus-GCP per GCP without touching
    // anything. Feeds the Quality Report's reference-DEM section (A-6).
    // → [{ gcpId, name, x, y, gcpZ, demZ, dz, datum, rasterName }]
    async function checkZAgainstReferenceDem(sampleDem, { ids = null } = {}) {
      // Only points with a ground position: a marker, or one with no X/Y yet, has none.
      const targets = gcps.value.filter(
        (g) => (ids ? ids.includes(g.id) : true) && g.role !== 'marker' && Number.isFinite(g.x) && Number.isFinite(g.y),
      )
      const rows = []
      for (const g of targets) {
        const hit = await sampleDem(g.x, g.y, { datum: g.verticalDatum })
        const demZ = hit?.z ?? null
        const gcpZ = g.z ?? null
        rows.push({
          gcpId: g.id,
          name: g.name,
          x: g.x,
          y: g.y,
          gcpZ,
          demZ,
          dz: demZ != null && gcpZ != null ? demZ - gcpZ : null,
          gcpDatum: g.verticalDatum ?? 'unknown',
          datum: hit?.datum ?? null,
          rasterName: hit?.rasterName ?? null,
        })
        log(
          `GCP ${g.name}: reference DEM ${demZ == null ? 'no data' : fmtNum(demZ)}${hit ? shiftNote(hit) : ''}` +
            `, GCP ${gcpZ == null ? '—' : fmtNum(gcpZ)}` +
            `${rows.at(-1).dz != null ? `, Δ ${fmtNum(rows.at(-1).dz)}` : ''}`,
          'debug',
          'Georeferencing',
        )
        // Still different after sampling: the two could not be converted.
        if (
          hit?.datum &&
          hit.datum !== 'unknown' &&
          g.verticalDatum &&
          g.verticalDatum !== 'unknown' &&
          hit.datum !== g.verticalDatum
        ) {
          log(
            `GCP ${g.name}: height datum ${g.verticalDatum} differs from reference DEM datum ${hit.datum}, ` +
              'and the two cannot be converted',
            'warn',
            'Georeferencing',
          )
        }
      }
      const withDz = rows.filter((r) => r.dz != null)
      if (withDz.length) {
        const mean = withDz.reduce((s, r) => s + r.dz, 0) / withDz.length
        const rms = Math.sqrt(withDz.reduce((s, r) => s + r.dz * r.dz, 0) / withDz.length)
        // Scatter about the mean, i.e. what's left once a constant offset is removed.
        const sd = Math.sqrt(Math.max(0, rms * rms - mean * mean))
        // An offset that dominates the scatter is the ellipsoid-vs-geoid signature:
        // systematic and slowly varying. Worth naming, because a similarity fit
        // can't absorb it but *will* soak it into a scale/tilt error instead.
        const systematic = withDz.length >= 3 && Math.abs(mean) > 2 * sd
        log(
          `Check Z against reference DEM: ${pluralize(withDz.length, 'GCP')}, mean Δ ${fmtNum(mean)}, ` +
            `RMS ${fmtNum(rms)}, scatter ${fmtNum(sd)}` +
            `${
              systematic
                ? ' — the offset dominates the scatter, which usually means a ' +
                  'vertical datum mismatch (ellipsoid vs geoid) rather than DEM error'
                : ''
            }`,
          systematic ? 'warn' : 'info',
          'Georeferencing',
        )
      }
      return rows
    }

    const fmtNum = (v) => (v == null ? '—' : Math.abs(v) >= 1000 ? v.toFixed(2) : Number(v.toPrecision(6)))
    // " converted from geoid:EGM96, +53.38" when the sampler applied a geoid separation.
    const shiftNote = (hit) =>
      hit.shift ? `, converted from ${hit.sourceDatum}, ${hit.shift > 0 ? '+' : ''}${hit.shift.toFixed(2)}` : ''

    // Re-express GCP heights in another vertical datum (core/verticalDatum.js):
    // `shiftAt(g, from)` → metres to add, or null when that GCP's datum cannot be
    // converted (injected, like sampleDem, so the store needs no CRS or geoid grid).
    // σ Z is unchanged: the 15′ geoid grids add centimetres, not metres.
    async function convertGcpHeights(toDatum, shiftAt, { ids = null } = {}) {
      if (!isVerticalDatum(toDatum)) return { converted: 0, skipped: 0 }
      let converted = 0,
        skipped = 0
      for (const g of gcps.value.filter((gg) => (ids ? ids.includes(gg.id) : gg.role !== 'marker'))) {
        const from = g.verticalDatum ?? 'unknown'
        if (from === toDatum) continue
        const shift = g.z == null ? 0 : await shiftAt(g, from)
        if (shift == null) {
          skipped++
          continue
        }
        if (g.z != null) g.z += shift
        g.verticalDatum = toDatum
        converted++
        log(
          `GCP ${g.name}: ${from} → ${toDatum}${g.z == null ? '' : `, Z ${fmtNum(g.z - shift)} → ${fmtNum(g.z)}`}`,
          'debug',
          'Georeferencing',
        )
      }
      log(
        `Convert heights to ${toDatum}: ${converted} converted` +
          `${skipped ? `, ${skipped} skipped (only ellipsoidal and EGM96/EGM2008 heights convert)` : ''}`,
        converted ? 'success' : 'warn',
        'Georeferencing',
      )
      if (converted) save()
      return { converted, skipped }
    }

    // Upsert a pixel observation for `imageId` on a GCP (replacing any existing
    // observation for that image) — used by interactive click-to-mark.
    // `detected`: { score } for a mark Detect targets placed (flagged { source:
    // 'detected', score }); null for a mark placed or moved by hand, which drops the
    // flag; left out (a re-mapped mark, film-scan geometry) keeps what the mark had.
    function setObservation(gcpId, imageId, imageName, px, py, detected = undefined) {
      const g = gcps.value.find((x) => x.id === gcpId)
      if (!g) return
      let o = g.observations.find((x) => x.imageId === imageId)
      if (o) {
        o.px = px
        o.py = py
        o.imageName = imageName
      } else {
        o = { imageId, imageName, px, py, accuracyX: g.accuracyImgX, accuracyY: g.accuracyImgY }
        g.observations.push(o)
      }
      // Set on this photo, not found by a file's name.
      delete o.sourceName
      delete o.awaited
      pinIfShared(o, finder.value)
      if (detected) Object.assign(o, { source: 'detected', score: detected.score })
      else if (detected === null) {
        delete o.source
        delete o.score
      }
      save()
    }

    function setObservationAccuracy(gcpId, imageId, axis, value) {
      const g = gcps.value.find((x) => x.id === gcpId)
      const o = g?.observations?.find((obs) => obs.imageId === imageId)
      if (!o || (axis !== 'x' && axis !== 'y')) return
      const num = Number(value)
      if (!(Number.isFinite(num) && num > 0)) return
      o[axis === 'x' ? 'accuracyX' : 'accuracyY'] = num
      save()
    }

    function removeObservation(gcpId, imageId) {
      const g = gcps.value.find((x) => x.id === gcpId)
      if (!g) return false
      const idx = g.observations.findIndex((o) => o.imageId === imageId)
      if (idx === -1) return false
      g.observations.splice(idx, 1)
      save()
      return true
    }

    // Project-store contract: reset state; only { purge: true } deletes persisted
    // data. A plain clear (project switch/close) must leave OPFS intact — restore
    // reads it back. On a switch currentProjectId already names the project being opened.
    function clear({ purge = false } = {}) {
      gcps.value = []
      importDefaults.value = {
        accuracies: { x: null, y: null, z: null },
        imageAccuracies: { x: 1, y: 1 },
        settings: { preset: 'unknown', convention: '1sigma', unit: 'metres', verticalDatum: 'unknown' },
      }
      if (purge && isPersisting()) opfs.deleteGcps(projects.currentProjectId).catch(() => {})
    }

    // Project-store contract: load this project's GCPs, re-projecting if the stored
    // CRS differs from the project's current working CRS.
    async function restore({ projectId, projectData }) {
      const projectCrs = projectData?.crs
      gcps.value = []
      const data = await opfs.loadGcps(projectId)
      if (data?.importDefaults) importDefaults.value = data.importDefaults
      if (!data?.gcps?.length) return
      // Stored CRS may differ from the current project CRS (e.g. CRS changed elsewhere).
      if (data.crs && projectCrs && data.crs !== projectCrs) {
        await ensureProjection(data.crs).catch(() => {})
        await ensureProjection(projectCrs).catch(() => {})
        gcps.value = data.gcps.map((g) => {
          return normalize(reprojectGcpWithAccuracy(normalize({ ...g }), data.crs, projectCrs))
        })
        await opfs
          .saveGcps(projectId, { crs: projectCrs, gcps: gcps.value, importDefaults: importDefaults.value })
          .catch(() => {})
      } else {
        gcps.value = data.gcps.map(normalize)
      }
      log(`GCPs restored: ${pluralize(gcps.value.length, 'point')}`, 'info', 'Georeferencing')
    }

    // Re-project all stored GCPs when the project CRS changes.
    async function reprojectGcps(fromCrs, toCrs) {
      if (!gcps.value.length || fromCrs === toCrs) {
        await save()
        return
      }
      await ensureProjection(fromCrs).catch(() => {})
      await ensureProjection(toCrs).catch(() => {})
      gcps.value = gcps.value.map((g) => {
        return reprojectGcpWithAccuracy(g, fromCrs, toCrs)
      })
      await save()
      log(`GCPs re-projected to ${toCrs}`, 'info', 'Georeferencing')
    }

    return {
      gcps,
      importDefaults,
      addGcps,
      addPoint,
      addGcp,
      setGcpName,
      setGcpNote,
      setGcpRole,
      setGcpEnabled,
      setGcpVerticalDatum,
      setGcpPosition,
      setGcpAccuracy,
      setGcpAccuracyPreset,
      setObservation,
      setObservationAccuracy,
      removeObservation,
      pendingMarks,
      findPendingMark,
      addPendingMarks,
      resolvePendingMark,
      removePendingMark,
      removeGcp,
      fillZFromReferenceDem,
      convertGcpHeights,
      setGcpFromReference,
      checkZAgainstReferenceDem,
      reprojectGcps,
      // project-store contract
      clear,
      restore,
    }
  }),
)
