// The small per-project JSON documents: control points, shapefiles, scale bars,
// measurements, workflows, sensors and camera poses. They live in the project's data/
// folder (core/projectLayout.js); a project saved before format version 3 had them at
// its top, and its migration moved them.
import { trackPersistence, ignoreMissing } from '../persistence.js'
import { getProjectDir, readJsonDocument, writeJson } from './base.js'
import { DATA_DIR } from '../../core/projectLayout.js'

// data/, created by a write; a read of a project without it finds nothing (NotFoundError).
async function dataDir(projectId, create = false) {
  return (await getProjectDir(projectId, create)).getDirectoryHandle(DATA_DIR, { create })
}

// A document there but unreadable when the project opened (base.js readJsonDocument)
// loads as none, and the store goes on without it, so it is never taken for missing
// and written over: its bytes are set aside as <stem>.unreadable.json first, and one
// whose bytes could not even be copied is held (`${projectId}/${name}`): a save or
// delete of it fails, which the Unsaved changes card shows, until a later open reads it.
const held = new Set()
let unreadableSink = null
/** Who to tell of an unreadable document: ({ name, error, keptAs }) => void (the log). */
export function onUnreadableDocument(fn) {
  unreadableSink = fn
}

async function loadDoc(projectId, name) {
  let dir
  try {
    dir = await dataDir(projectId)
  } catch {
    return null
  }
  const key = `${projectId}/${name}`
  const read = await readJsonDocument(dir, name)
  if (!read.error) {
    held.delete(key)
    return read.data
  }
  if (!read.keptAs) held.add(key)
  unreadableSink?.({ name: `${DATA_DIR}/${name}`, error: read.error, keptAs: read.keptAs })
  return null
}

function checkNotHeld(projectId, name) {
  if (held.has(`${projectId}/${name}`))
    throw new Error(
      `${DATA_DIR}/${name} could not be read when the project opened and is left as it was; reopen the project to load it`,
    )
}

// ── Ground Control Points ───────────────────────────────────────────────────────
// JSON: { crs, importDefaults, gcps: [{ coordinates, covariance metadata,
// observations with pixel sigmas, role, enabled }] }

export async function saveGcps(projectId, data) {
  return trackPersistence('saveGcps:' + String(projectId), async () => {
    checkNotHeld(projectId, 'gcps.json')
    const dir = await dataDir(projectId, true)
    await writeJson(dir, 'gcps.json', data)
  })
}

export async function loadGcps(projectId) {
  return loadDoc(projectId, 'gcps.json')
}

export async function deleteGcps(projectId) {
  return trackPersistence('deleteGcps:' + String(projectId), async () => {
    checkNotHeld(projectId, 'gcps.json')
    try {
      const dir = await dataDir(projectId)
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
    checkNotHeld(projectId, 'footprints.json')
    const dir = await dataDir(projectId, true)
    await writeJson(dir, 'footprints.json', data)
  })
}

export async function loadFootprints(projectId) {
  return loadDoc(projectId, 'footprints.json')
}

export async function deleteFootprints(projectId) {
  return trackPersistence('deleteFootprints:' + String(projectId), async () => {
    checkNotHeld(projectId, 'footprints.json')
    try {
      const dir = await dataDir(projectId)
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
    checkNotHeld(projectId, 'scalebars.json')
    const dir = await dataDir(projectId, true)
    await writeJson(dir, 'scalebars.json', data)
  })
}

export async function loadScaleBars(projectId) {
  return loadDoc(projectId, 'scalebars.json')
}

export async function deleteScaleBars(projectId) {
  return trackPersistence('deleteScaleBars:' + String(projectId), async () => {
    checkNotHeld(projectId, 'scalebars.json')
    try {
      const dir = await dataDir(projectId)
      await dir.removeEntry('scalebars.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

export async function saveMeasurements(projectId, data) {
  return trackPersistence('saveMeasurements:' + String(projectId), async () => {
    checkNotHeld(projectId, 'measurements.json')
    await writeJson(await dataDir(projectId, true), 'measurements.json', data)
  })
}
export async function loadMeasurements(projectId) {
  return loadDoc(projectId, 'measurements.json')
}
export async function deleteMeasurements(projectId) {
  return trackPersistence('deleteMeasurements:' + String(projectId), async () => {
    checkNotHeld(projectId, 'measurements.json')
    try {
      await (await dataDir(projectId)).removeEntry('measurements.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// ── Workflow builder ──────────────────────────────────────────────────────────
// JSON: { workflows: Workflow[], activeId, runs: immutable execution snapshots[] }

export async function saveWorkflows(projectId, data) {
  return trackPersistence('saveWorkflows:' + String(projectId), async () => {
    checkNotHeld(projectId, 'workflows.json')
    const dir = await dataDir(projectId, true)
    await writeJson(dir, 'workflows.json', data)
  })
}

export async function loadWorkflows(projectId) {
  return loadDoc(projectId, 'workflows.json')
}

export async function deleteWorkflows(projectId) {
  return trackPersistence('deleteWorkflows:' + String(projectId), async () => {
    checkNotHeld(projectId, 'workflows.json')
    try {
      const dir = await dataDir(projectId)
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
    checkNotHeld(projectId, 'sensors.json')
    const dir = await dataDir(projectId, true)
    await writeJson(dir, 'sensors.json', data)
  })
}

export async function loadSensors(projectId) {
  return loadDoc(projectId, 'sensors.json')
}

export async function deleteSensors(projectId) {
  return trackPersistence('deleteSensors:' + String(projectId), async () => {
    checkNotHeld(projectId, 'sensors.json')
    try {
      const dir = await dataDir(projectId)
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
    checkNotHeld(projectId, 'poses.json')
    const dir = await dataDir(projectId, true)
    await writeJson(dir, 'poses.json', data)
  })
}

export async function loadPoses(projectId) {
  return loadDoc(projectId, 'poses.json')
}

export async function deletePoses(projectId) {
  return trackPersistence('deletePoses:' + String(projectId), async () => {
    checkNotHeld(projectId, 'poses.json')
    try {
      const dir = await dataDir(projectId)
      await dir.removeEntry('poses.json')
    } catch (error) {
      ignoreMissing(error)
    }
  })
}
