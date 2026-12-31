// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { pairCheckVerdicts } from '../core/sfm/pairAgreement.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { GCP_ACCURACY_PRESETS } from '../core/gcpAccuracy.js'
import { VERTICAL_DATUMS, isVerticalDatum } from '../core/verticalDatum.js'
import { useMeasurementsStore } from '../stores/useMeasurementsStore.js'
import { useWorkflowsStore } from '../stores/useWorkflowsStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { useScaleBarsStore } from '../stores/useScaleBarsStore.js'
import { useVectors3dStore } from '../stores/useVectors3dStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { tuningOverrides, setTuningOverride } from '../stores/tuningOverrides.js'
import { boxFromDegrees } from '../core/areaBox.js'
import { useLog } from './useLog.js'
import { msg, render } from '../core/i18n/index.js'
import { useI18n } from './useI18n.js'
import { sensorFieldsError } from '../core/help/consoleEdits.js'

const SOURCE = 'Console'

// The environment the console's executor (core/help/console.js) acts through: the
// command dispatch and guard state App already has, the workflow runner, and the
// stores the verbs read and change. Built once in App.vue, so the runner's pauses are
// reported even while the console panel is closed.
//
// Injected: dispatch (handleCommand), commandState (useRibbonState), workflowRunner
// (useWorkflowWiring), matchStats (useWorkspaceState), isBusy (App: a run or workflow
// in flight), isComputing (a step computing: the progress window or a dialog's run, which
// an edit waits for) and workflowState (useWorkflowWiring: what the runner's preflight
// reads); the operation registry's check reads them (core/operationRun.js).
export function useConsoleEnv({
  dispatch,
  commandState,
  workflowRunner,
  matchStats,
  isBusy = () => false,
  isComputing = () => false,
  workflowState = null,
}) {
  const { log, clear } = useLog()
  const i18n = useI18n()
  const imagesStore = useImagesStore()
  const { images } = storeToRefs(imagesStore)
  const matchesStore = useMatchesStore()
  const recon = useReconstructionStore()
  const projectsStore = useProjectsStore()
  const gcps = useGcpsStore()
  const measurements = useMeasurementsStore()
  const workflows = useWorkflowsStore()
  const sensors = useSensorsStore()
  const footprints = useFootprintsStore()
  const scaleBars = useScaleBarsStore()
  const lines3d = useVectors3dStore()

  // The lists an edit command names its objects from (core/help/consoleEdits.js).
  const named = (list, nameOf = (x) => x.name) => list.map((x) => ({ id: x.id, name: nameOf(x), ref: x }))
  const LISTS = {
    images: () => named(images.value),
    groups: () => named(imagesStore.imageGroups),
    sensors: () => named(sensors.sensors, (x) => x.label),
    products: () => [...named(recon.clouds), ...named(recon.rasterProducts)],
    layers: () => named(footprints.sets),
    gcps: () => named(gcps.gcps),
    scalebars: () => named(scaleBars.bars),
    lines3d: () => named(lines3d.lines),
    workflows: () => named(workflows.workflows),
    views: () => named(recon.savedViews),
  }
  const isRaster = (p) => p.ref.kind === 'dem' || p.ref.kind === 'ortho'
  const ids = (items) => items.map((i) => i.id)

  // One edit per noun and action; the store call logs its Activity line. A return value
  // is the console's reply (for an edit the store does not confirm, or a refusal).
  const noWaitingMark = (g, x) => ({
    text:
      x == null
        ? `${g.name}: none or several of its marks wait for a photo; name one by its pixel, x and y`
        : `${g.name}: no mark at that pixel waits for a photo`,
    level: 'error',
  })
  const EDIT = {
    image: {
      rename: ([img, name]) => imagesStore.renameImage(img.id, name) || `"${img.name}" keeps its name`,
      note: ([img, text]) => imagesStore.setImageNote(img.id, text ?? '') || `"${img.name}": the note is unchanged`,
      enable: ([list]) => imagesStore.setImagesEnabled(ids(list), true) || 'Already enabled',
      disable: ([list]) => imagesStore.setImagesEnabled(ids(list), false) || 'Already disabled',
    },
    mask: {
      clear: ([list]) => (imagesStore.clearMasks(ids(list)) ? undefined : 'None of these photos has a mask'),
    },
    group: {
      create: ([name, list]) => void imagesStore.createImageGroup({ name, imageIds: ids(list) }),
      rename: ([g, name]) => void imagesStore.renameImageGroup(g.id, name),
      remove: ([g]) => void imagesStore.removeImageGroup(g.id),
      add: ([g, list]) => void imagesStore.setImagesGroup(ids(list), g.id),
      ungroup: ([list]) => void imagesStore.setImagesGroup(ids(list), null),
    },
    sensor: {
      set([sensor, fields]) {
        const bad = sensorFieldsError(fields)
        if (bad) return { text: bad, level: 'error' }
        for (const [k, v] of Object.entries(fields)) {
          if (k === 'kind') sensors.setSensorsKind([sensor.id], v)
          else sensors.updateSensor(sensor.id, k, v)
        }
        const s = sensor.ref
        const now = { kind: s.kind ?? 'digital', label: s.label, ...s.fiducialCalibration }
        const arm = s.gnssLeverArm ?? [0, 0, 0]
        const shown = Object.keys(fields).map((k) => {
          const i = ['gnssLeverArmX', 'gnssLeverArmY', 'gnssLeverArmZ'].indexOf(k)
          return `${k} ${i >= 0 ? arm[i] : (now[k] ?? '—')}`
        })
        return `Sensor "${s.label}": ${shown.join(', ')}`
      },
      film: ([sensor, mm]) =>
        mm > 0
          ? void sensors.applyFilmFormat(sensor.id, mm)
          : { text: 'The film format is a width in mm, more than 0', level: 'error' },
      assign: ([sensor, list]) =>
        sensors.assignImagesToSensor(ids(list), sensor.id) ? undefined : `These photos are on "${sensor.name}" already`,
      new: ([list]) =>
        sensors.newSensorForImages(ids(list)) ? undefined : { text: 'No photo to put on a new sensor', level: 'error' },
    },
    fiducial: {
      'accept': ([img, slot]) =>
        imagesStore.acceptFiducialDraft(img.id, slot) ? undefined : `"${img.name}" has no mark to accept at ${slot}`,
      'reject': ([img, slot]) =>
        imagesStore.rejectFiducialDraft(img.id, slot) ? undefined : `"${img.name}" has no mark waiting at ${slot}`,
      'accept-above': ([pct, list]) =>
        imagesStore.acceptFiducialDraftsAbove(pct / 100, list?.length ? ids(list) : null)
          ? undefined
          : `No fiducial mark waits at ${pct} % or more`,
    },
    product: {
      main: ([p]) => (recon.setMainProduct(p.id) === false ? `"${p.name}" is already the main one` : undefined),
      rename: ([p, name]) => void (isRaster(p) ? recon.renameProduct(p.id, name) : recon.renameCloud(p.id, name)),
      note: ([p, text]) => recon.setProductNote(p.id, text ?? '') || `"${p.name}": the note is unchanged`,
      remove: ([p]) => void (isRaster(p) ? recon.removeProduct(p.id) : recon.removeCloud(p.id)),
      show: ([p]) => (
        isRaster(p) ? recon.setProductVisible(p.id, true) : recon.setCloudVisible(p.id, true),
        `Showing "${p.name}"`
      ),
      hide: ([p]) => (
        isRaster(p) ? recon.setProductVisible(p.id, false) : recon.setCloudVisible(p.id, false),
        `Hiding "${p.name}"`
      ),
      style([p, fields]) {
        if (!isRaster(p)) return { text: 'Only a DEM or an orthophoto has a style here', level: 'error' }
        recon.setProductStyle(p.id, { ...(p.ref.style ?? {}), ...fields })
      },
    },
    layer: {
      rename: ([l, name]) => void footprints.renameSet(l.id, name),
      remove: ([l]) => void footprints.removeSet(l.id),
      show: ([l]) => void footprints.setSetVisible(l.id, true),
      hide: ([l]) => void footprints.setSetVisible(l.id, false),
      box([w, s, e, n, name]) {
        const box = boxFromDegrees([w, s, e, n])
        if (!box)
          return {
            text: 'Give west < east and south < north, in degrees; west > east only for a box over the 180° meridian',
            level: 'error',
          }
        void footprints.addSearchArea(box, name ?? undefined)
      },
    },
    gcp: {
      add: ([name, role]) => void gcps.addPoint({ name, role: role ?? 'control' }),
      set([g, fields]) {
        const bad = Object.keys(fields).filter((k) => !['x', 'y', 'z', 'accuracy', 'datum'].includes(k))
        if (bad.length)
          return { text: `A GCP takes x=, y=, z=, accuracy=, datum=, not ${bad.join(', ')}`, level: 'error' }
        if ('accuracy' in fields && !GCP_ACCURACY_PRESETS[fields.accuracy])
          return {
            text: `accuracy= is one of ${Object.keys(GCP_ACCURACY_PRESETS).join(', ')}`,
            level: 'error',
          }
        if ('datum' in fields && !isVerticalDatum(fields.datum))
          return { text: `datum= is one of ${VERTICAL_DATUMS.map((d) => d.id).join(', ')}`, level: 'error' }
        for (const axis of ['x', 'y', 'z']) if (axis in fields) gcps.setGcpPosition(g.id, axis, fields[axis])
        if ('accuracy' in fields) gcps.setGcpAccuracyPreset(g.id, fields.accuracy)
        if ('datum' in fields) gcps.setGcpVerticalDatum(g.id, fields.datum)
        const r = g.ref
        return `GCP ${g.name}: x ${r.x ?? '—'}, y ${r.y ?? '—'}, z ${r.z ?? '—'}, accuracy ${r.accuracyStatus}, datum ${r.verticalDatum}`
      },
      role: ([g, role]) => void gcps.setGcpRole(g.id, role),
      note: ([g, text]) => gcps.setGcpNote(g.id, text ?? '') || `${g.name}: the note is unchanged`,
      place([g, image, x, y]) {
        const mark = gcps.findPendingMark(g.id, x, y)
        if (!mark) return noWaitingMark(g, x)
        if (!gcps.resolvePendingMark(g.id, mark.id, image.id))
          return { text: `${g.name} already has another mark on "${image.name}"`, level: 'error' }
      },
      discard([g, x, y]) {
        const mark = gcps.findPendingMark(g.id, x, y)
        if (!mark) return noWaitingMark(g, x)
        gcps.removePendingMark(g.id, mark.id)
      },
      enable: ([list]) => list.forEach((g) => gcps.setGcpEnabled(g.id, true)),
      disable: ([list]) => list.forEach((g) => gcps.setGcpEnabled(g.id, false)),
      remove: ([list]) => list.forEach((g) => gcps.removeGcp(g.id)),
    },
    line3d: {
      'add': ([name, kind]) => void lines3d.addLine({ name, kind: kind ?? 'line' }),
      'mark'([line, vertex, image, px, py]) {
        const n = line.ref.vertices.length
        if (!Number.isInteger(vertex) || vertex < 1 || vertex > n + 1)
          return { text: `"${line.name}" has ${n} points: give 1 to ${n + 1}`, level: 'error' }
        const { width, height } = image.ref.meta ?? {}
        if (px < 0 || py < 0 || px > width || py > height)
          return { text: `${image.name} is ${width} × ${height} px: (${px}, ${py}) is outside it`, level: 'error' }
        lines3d.setMark(line.id, line.ref.vertices[vertex - 1]?.id ?? null, { imageId: image.id, px, py })
      },
      'unmark': ([line, vertex, image]) =>
        lines3d.removeMark(line.id, line.ref.vertices[vertex - 1]?.id, image.id)
          ? undefined
          : { text: `"${line.name}": point ${vertex} has no mark in ${image.name}`, level: 'error' },
      'remove-point': ([line, vertex]) =>
        lines3d.removeVertex(line.id, line.ref.vertices[vertex - 1]?.id)
          ? undefined
          : { text: `"${line.name}" has no point ${vertex}`, level: 'error' },
      'kind': ([line, kind]) => lines3d.setKind(line.id, kind) || `"${line.name}" is a ${kind} already`,
      'rename': ([line, name]) => lines3d.renameLine(line.id, name) || `"${line.name}" keeps its name`,
      'remove': ([list]) => list.forEach((l) => lines3d.removeLine(l.id)),
    },
    scalebar: {
      add: ([a, b, length, unit]) => {
        if (a.id === b.id) return { text: 'A scale bar needs two different points', level: 'error' }
        if (!(length > 0)) return { text: "A scale bar's length must be greater than zero", level: 'error' }
        scaleBars.addBar({
          a: { kind: 'marker', id: a.id },
          b: { kind: 'marker', id: b.id },
          knownDistance: length,
          unit: unit ?? 'm',
        })
      },
      enable: ([list]) => list.forEach((b) => scaleBars.setBarEnabled(b.id, true)),
      disable: ([list]) => list.forEach((b) => scaleBars.setBarEnabled(b.id, false)),
      remove: ([list]) => list.forEach((b) => scaleBars.removeBar(b.id)),
    },
    matches: {
      remove: () => void matchesStore.clear({ purge: true }),
    },
    region: {
      set: ([[x0, y0, z0, x1, y1, z1]]) =>
        void recon.setRegion({
          min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
          max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
        }),
      clear: () => void recon.clearRegion(),
    },
    orientation: {
      clear: () => void recon.clearOrientation(),
    },
    template: {
      save: ([w]) => void workflows.saveTemplate(w.id),
    },
    view: {
      save: ([name]) => void dispatch('view-save', name ?? ''),
      go: ([v]) => void dispatch('view-go', v.id),
      through: ([list]) => void dispatch('view-through', list[0].ref.uuid),
      // A refusal reads as its sentence (the console stays English).
      rename: ([v, name]) => {
        const error = recon.renameSavedView(v.id, name)
        return error ? render(msg(`view3d.views.error.${error}`)) : undefined
      },
      remove: ([v]) => void recon.removeSavedView(v.id),
    },
    cloud: {
      undo: () => void recon.undoCloudEdit(),
      redo: () => void recon.redoCloudEdit(),
    },
    project: {
      type: ([sceneType]) => void projectsStore.setSceneType(projectsStore.currentProjectId, sceneType),
    },
  }

  // A run the console started: report what the runner waits for, since the builder
  // dialog that shows it may not be open. 'blocked' is reported by the executor.
  let consoleRun = false
  const PROMPTS = {
    interactive: 'complete the opened dialog, then type "continue" (or "stop")',
    reuse: 'type "reuse" to keep it, "continue" to run it again, or "stop"',
    warning: 'type "continue" or "stop"',
  }
  watch(
    () => workflowRunner.pause.value,
    (pause) => {
      if (consoleRun && pause && PROMPTS[pause.kind])
        log(`Workflow waiting: ${render(pause.message)} — ${PROMPTS[pause.kind]}`, 'warn', SOURCE)
    },
  )

  function frameLabel() {
    const sig = recon.currentFrameSignature
    if (sig.source === 'georef') return `georeferenced in ${sig.crs} (metres)`
    if (sig.source === 'scalebars') return 'scaled by scale bars (metres, no CRS)'
    return 'model units (no georeference or scale)'
  }

  return {
    log: (message, level = 'info') => log(message, level, SOURCE),
    clear,
    state: () => commandState.value,
    dispatch,
    workflows: () => workflows.workflows,
    async startWorkflow(workflow) {
      consoleRun = true
      try {
        return await workflowRunner.start(workflow)
      } finally {
        consoleRun = false
      }
    },
    workflowStatus: () => ({ running: workflowRunner.running.value, pause: workflowRunner.pause.value }),
    workflowOutcome: () => workflowRunner.lastOutcome.value,
    busy: isBusy,
    computing: isComputing,
    ...(workflowState ? { workflowState: () => workflowState.value } : {}),
    respond: (action) => workflowRunner.respond(action),
    stopWorkflow: () => workflowRunner.stop(),
    stats() {
      const sparse = recon.mainSparseCloud
      const ms = matchStats.value
      return {
        images: images.value.length,
        detected: images.value.filter((i) => i.kpStatus === 'done').length,
        keypoints: images.value.reduce((n, i) => n + (i.kpCount || 0), 0),
        pairs: { total: ms.total, verified: ms.verified, excluded: ms.excluded, weak: ms.weak, failed: ms.error },
        sparse: sparse ? { cameras: sparse.cameras?.size ?? 0, points: sparse.points?.length ?? 0 } : null,
        depthMaps: recon.depthMapCount,
        dense: recon.clouds.filter((c) => c.kind === 'dense').map((c) => ({ name: c.name, points: c.count })),
        meshes: recon.clouds
          .filter((c) => c.kind === 'mesh')
          .map((c) => ({ name: c.name, triangles: c.count, textured: !!c.texture })),
        dem: recon.dem
          ? {
              width: recon.dem.width,
              height: recon.dem.height,
              gsd: recon.dem.gsd,
              unit: recon.dem.unit === 'model' ? 'model units' : (recon.dem.unit ?? ''),
            }
          : null,
        ortho: recon.ortho
          ? {
              width: recon.ortho.width,
              height: recon.ortho.height,
              gsd: recon.ortho.gsd,
              unit: recon.ortho.unit === 'model' ? 'model units' : (recon.ortho.unit ?? ''),
            }
          : null,
        gcps: gcps.gcps.length,
        measurements: measurements.records.length,
        frame: frameLabel(),
      }
    },
    images: () => images.value.map((i) => ({ id: i.id, uuid: i.uuid, name: i.name })),
    matchPairs() {
      const byUuid = new Map(images.value.map((i) => [i.uuid, i]))
      // The main model's check of each pair (core/sfm/pairAgreement.js), keyed as the store keys pairs.
      const verdicts = pairCheckVerdicts(recon.mainSparseCloud?.pairCheck)
      const out = []
      for (const [pid, e] of matchesStore.matchStore) {
        if (e.status !== 'done' || !(e.inlierCount > 0)) continue
        const a = byUuid.get(e.idA),
          b = byUuid.get(e.idB)
        if (!a || !b) continue
        out.push({
          nameA: a.name,
          nameB: b.name,
          idA: a.id,
          idB: b.id,
          inliers: e.inlierCount,
          enabled: e.enabled !== false,
          weak: !!e.weak,
          check: verdicts.get(pid)?.verdict ?? null,
          held: byUuid.get(verdicts.get(pid)?.held)?.name ?? null,
        })
      }
      return out
    },
    pairState(uuidA, uuidB) {
      const pid = matchesStore.pairId(uuidA, uuidB)
      const e = matchesStore.matchStore.get(pid)
      return e && e.status === 'done' && e.inlierCount > 0
        ? { pid, enabled: e.enabled !== false, inliers: e.inlierCount }
        : null
    },
    setPairEnabled: (pid, on) => matchesStore.setPairEnabled(pid, on),
    selectImage: (id) => imagesStore.selectImage(id),
    items: (list) => LISTS[list]?.() ?? [],
    edit(noun, action, args) {
      const r = EDIT[noun][action](args)
      return typeof r === 'string' || (r && typeof r === 'object' && 'text' in r) ? r : undefined
    },
    language: () => i18n.locale.value,
    languages: () => i18n.languages,
    setLanguage: (id) => i18n.setLanguage(id),
    tuning: { get: tuningOverrides, set: setTuningOverride },
  }
}
