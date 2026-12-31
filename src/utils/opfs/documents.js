// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The small per-project JSON documents: control points, shapefiles, scale bars,
// measurements, workflows, sensors and camera poses. They live in the project's data/
// folder (core/projectLayout.js); a project saved before format version 3 had them at
// its top, and its migration moved them.
import { trackPersistence, ignoreMissing } from '../persistence.js'
import { getProjectDir, writeJson, writeFileIn, removeFileIn } from './base.js'
import { checkNotHeld, loadGuarded } from './unreadable.js'
import { DATA_DIR, INTERNAL_DIR, HISTORY_DIR } from '../../core/projectLayout.js'
import {
  HISTORY_DOCUMENTS,
  parseVersionName,
  shouldKeepVersion,
  versionName,
  versionsToDrop,
} from '../../core/documentHistory.js'

// data/, created by a write; a read of a project without it finds nothing (NotFoundError).
async function dataDir(projectId, create = false) {
  return (await getProjectDir(projectId, create)).getDirectoryHandle(DATA_DIR, { create })
}

async function loadDoc(projectId, name) {
  let dir
  try {
    dir = await dataDir(projectId)
  } catch {
    return null
  }
  return loadGuarded(projectId, dir, DATA_DIR, name)
}

// ── Earlier versions ───────────────────────────────────────────────────────────
// Before a document is written over, the version on disk is copied to
// internal/history/ when the newest copy there is old enough (core/documentHistory.js).
// A copy that fails never stops the save. `newestKept` remembers the newest copy's time
// per document, so most saves look at the history folder not at all.

const newestKept = new Map() // `${projectId}/${doc}` → time, or null for none

async function historyDir(projectId, create = false) {
  const internal = await (await getProjectDir(projectId, create)).getDirectoryHandle(INTERNAL_DIR, { create })
  return internal.getDirectoryHandle(HISTORY_DIR, { create })
}

async function versionTimes(hist, doc) {
  const times = []
  for await (const name of hist.keys()) {
    const v = parseVersionName(name)
    if (v?.doc === doc) times.push(v.time)
  }
  return times
}

/** Copy `doc` as it is on disk into the history; `force` copies it whatever its age. */
async function keepVersion(projectId, doc, dir, { force = false } = {}) {
  let file
  try {
    file = await (await dir.getFileHandle(doc)).getFile()
  } catch {
    return false
  }
  const key = `${projectId}/${doc}`
  const time = file.lastModified
  if (!force && newestKept.has(key) && !shouldKeepVersion(time, newestKept.get(key))) return false
  const hist = await historyDir(projectId, true)
  const times = await versionTimes(hist, doc)
  const newest = times.length ? Math.max(...times) : null
  newestKept.set(key, newest)
  if (times.includes(time) || (!force && !shouldKeepVersion(time, newest))) return false
  await writeFileIn(hist, versionName(doc, time), await file.arrayBuffer())
  newestKept.set(key, Math.max(time, newest ?? time))
  for (const t of versionsToDrop([...times, time])) await removeFileIn(hist, versionName(doc, t))
  return true
}

async function writeDoc(projectId, doc, data) {
  const dir = await dataDir(projectId, true)
  if (HISTORY_DOCUMENTS.includes(doc)) await keepVersion(projectId, doc, dir).catch(() => {})
  await writeJson(dir, doc, data)
}

/** The earlier versions kept: [{ doc, time, name, bytes }], newest first. */
export async function listDocumentVersions(projectId) {
  let hist
  try {
    hist = await historyDir(projectId)
  } catch {
    return []
  }
  const out = []
  for await (const [name, handle] of hist.entries()) {
    const v = parseVersionName(name)
    if (!v || handle.kind !== 'file') continue
    out.push({ ...v, name, bytes: (await handle.getFile()).size })
  }
  return out.sort((a, b) => b.time - a.time)
}

/** The document `doc` (gcps.json …) as it is saved now, or null for none. */
export async function loadDocument(projectId, doc) {
  return HISTORY_DOCUMENTS.includes(doc) ? loadDoc(projectId, doc) : null
}

/** An earlier version's document, or null when it is gone or unreadable. */
export async function readDocumentVersion(projectId, name) {
  try {
    const file = await (await (await historyDir(projectId)).getFileHandle(name)).getFile()
    return JSON.parse(await file.text())
  } catch {
    return null
  }
}

/**
 * Put the earlier version `name` back as its document. The document as it is now is
 * kept as a version first, so the restore can itself be undone.
 */
export async function restoreDocumentVersion(projectId, name) {
  const v = parseVersionName(name)
  if (!v) throw new Error(`${name} is not an earlier version of a document`)
  return trackPersistence('restoreDocumentVersion:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/${v.doc}`)
    const file = await (await (await historyDir(projectId)).getFileHandle(name)).getFile()
    const text = await file.text()
    JSON.parse(text) // never put back what cannot be read
    const dir = await dataDir(projectId, true)
    await keepVersion(projectId, v.doc, dir, { force: true })
    await writeFileIn(dir, v.doc, text)
    return v.doc
  })
}

// ── Ground Control Points ───────────────────────────────────────────────────────
// JSON: { crs, importDefaults, gcps: [{ coordinates, covariance metadata,
// observations with pixel sigmas, role, enabled }] }

export async function saveGcps(projectId, data) {
  return trackPersistence('saveGcps:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/gcps.json`)
    await writeDoc(projectId, 'gcps.json', data)
  })
}

export async function loadGcps(projectId) {
  return loadDoc(projectId, 'gcps.json')
}

export async function deleteGcps(projectId) {
  return trackPersistence('deleteGcps:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/gcps.json`)
    try {
      const dir = await dataDir(projectId)
      // Its last version goes into the history first, whatever its age.
      await keepVersion(projectId, 'gcps.json', dir, { force: true }).catch(() => {})
      await dir.removeEntry('gcps.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// ── Vector sets (image footprints, contour lines, polygon files) ───────────────────
// JSON: { crs, sets: [{ id, name, source, kind?, visible, opacity?,
//         footprints: [{ id, imageId, imageName, rings }] }] }

export async function saveFootprints(projectId, data) {
  return trackPersistence('saveFootprints:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/footprints.json`)
    await writeDoc(projectId, 'footprints.json', data)
  })
}

export async function loadFootprints(projectId) {
  return loadDoc(projectId, 'footprints.json')
}

export async function deleteFootprints(projectId) {
  return trackPersistence('deleteFootprints:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/footprints.json`)
    try {
      const dir = await dataDir(projectId)
      // Its last version goes into the history first, whatever its age.
      await keepVersion(projectId, 'footprints.json', dir, { force: true }).catch(() => {})
      await dir.removeEntry('footprints.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// ── Scale bars (known-distance constraints) ──────────────────────────────────────
// JSON: { bars: [{ id, name, a:{kind,id}, b:{kind,id}, knownDistanceM, accuracyM,
//                  displayUnit, enabled }] }
// This is *evidence* — what the user measured — and is deliberately separate from
// the derived fit, which lives in reconstruction.json as `scaleFit`. A scale is a
// cached result of (model × bars × marks); keeping the two apart is what lets the
// fit go stale without the measurements going with it.
// No `crs` field: a bar's distance is metres, which is CRS-independent — and a
// scale-bar project characteristically has no CRS at all.

export async function saveScaleBars(projectId, data) {
  return trackPersistence('saveScaleBars:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/scalebars.json`)
    await writeDoc(projectId, 'scalebars.json', data)
  })
}

export async function loadScaleBars(projectId) {
  return loadDoc(projectId, 'scalebars.json')
}

export async function deleteScaleBars(projectId) {
  return trackPersistence('deleteScaleBars:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/scalebars.json`)
    try {
      const dir = await dataDir(projectId)
      // Its last version goes into the history first, whatever its age.
      await keepVersion(projectId, 'scalebars.json', dir, { force: true }).catch(() => {})
      await dir.removeEntry('scalebars.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

export async function saveMeasurements(projectId, data) {
  return trackPersistence('saveMeasurements:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/measurements.json`)
    await writeDoc(projectId, 'measurements.json', data)
  })
}
export async function loadMeasurements(projectId) {
  return loadDoc(projectId, 'measurements.json')
}
export async function deleteMeasurements(projectId) {
  return trackPersistence('deleteMeasurements:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/measurements.json`)
    try {
      await (await dataDir(projectId)).removeEntry('measurements.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// ── Lines digitized in the photos (Tools ▸ Measure ▸ Digitize 3D) ───────────────────────
// JSON: { lines: [{ id, name, kind, vertices: [{ id, marks: [{ imageId, px, py }] }] }] }
// The marks alone: a vertex's 3D position is triangulated from them, never stored.
export async function saveVectors3d(projectId, data) {
  return trackPersistence('saveVectors3d:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/vectors3d.json`)
    await writeDoc(projectId, 'vectors3d.json', data)
  })
}
export async function loadVectors3d(projectId) {
  return loadDoc(projectId, 'vectors3d.json')
}
export async function deleteVectors3d(projectId) {
  return trackPersistence('deleteVectors3d:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/vectors3d.json`)
    try {
      const dir = await dataDir(projectId)
      // Its last version goes into the history first, whatever its age.
      await keepVersion(projectId, 'vectors3d.json', dir, { force: true }).catch(() => {})
      await dir.removeEntry('vectors3d.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// ── Workflow builder ──────────────────────────────────────────────────────────
// JSON: { workflows: Workflow[], activeId, runs: immutable execution snapshots[] }

export async function saveWorkflows(projectId, data) {
  return trackPersistence('saveWorkflows:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/workflows.json`)
    await writeDoc(projectId, 'workflows.json', data)
  })
}

export async function loadWorkflows(projectId) {
  return loadDoc(projectId, 'workflows.json')
}

export async function deleteWorkflows(projectId) {
  return trackPersistence('deleteWorkflows:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/workflows.json`)
    try {
      const dir = await dataDir(projectId)
      // Its last version goes into the history first, whatever its age.
      await keepVersion(projectId, 'workflows.json', dir, { force: true }).catch(() => {})
      await dir.removeEntry('workflows.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// ── Sensors (shared camera intrinsics) ──────────────────────────────────────────
// JSON: { sensors: [{ id, label, width, height, pixelSize, focal, cx, cy,
//                      k1, k2, k3, p1, p2, fixed, source }] }
// Intrinsics are CRS-free, so (unlike GCPs/footprints/poses) no `crs` field.

export async function saveSensors(projectId, data) {
  return trackPersistence('saveSensors:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/sensors.json`)
    await writeDoc(projectId, 'sensors.json', data)
  })
}

export async function loadSensors(projectId) {
  return loadDoc(projectId, 'sensors.json')
}

export async function deleteSensors(projectId) {
  return trackPersistence('deleteSensors:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/sensors.json`)
    try {
      const dir = await dataDir(projectId)
      // Its last version goes into the history first, whatever its age.
      await keepVersion(projectId, 'sensors.json', dir, { force: true }).catch(() => {})
      await dir.removeEntry('sensors.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// ── Camera poses (exterior orientation / extrinsics) ────────────────────────────
// JSON: { crs, poses: [{ imageId, imageName, x, y, z, omega, phi, kappa,
//                        accuracyX/Y/Z, accXYZ, accuracyOmega/Phi/Kappa,
//                        accAngle, source, enabled }] }
// Positions live in the project CRS; angles (deg) pass through CRS changes
// unchanged and are consumed as camera-orientation priors during BA.

export async function savePoses(projectId, data) {
  return trackPersistence('savePoses:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/poses.json`)
    await writeDoc(projectId, 'poses.json', data)
  })
}

export async function loadPoses(projectId) {
  return loadDoc(projectId, 'poses.json')
}

export async function deletePoses(projectId) {
  return trackPersistence('deletePoses:' + String(projectId), async () => {
    checkNotHeld(projectId, `${DATA_DIR}/poses.json`)
    try {
      const dir = await dataDir(projectId)
      // Its last version goes into the history first, whatever its age.
      await keepVersion(projectId, 'poses.json', dir, { force: true }).catch(() => {})
      await dir.removeEntry('poses.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}
