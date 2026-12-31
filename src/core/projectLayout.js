// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Where each file of a project lives in its folder (docs/project-format.md). One home
// for the paths, so the storage code, the archive and the format migration agree.
//
// From format version 3 the folder's top holds only project.json and folders:
//   data/            the small documents of user data (sensors, GCPs, poses, …)
//   reconstruction/  reconstruction.json and the binary files of its clouds
//   internal/        what WebSfM keeps for itself: last dialog settings, the console
//                    log, run journals, migration copies
// next to the folders that were already there (images/, matches/, depthmaps/, …).
// Before version 3 all of these sat at the top; the migration of version 2 moves the
// JSON documents (core/formatMigrations.js), and the reconstruction's binary files
// are read from either place and moved by the next save (utils/opfs/reconstruction.js).

export const DATA_DIR = 'data'
export const RECONSTRUCTION_DIR = 'reconstruction'
export const INTERNAL_DIR = 'internal'

/** The data/ documents, by their file name. */
export const DATA_DOCUMENTS = [
  'sensors.json',
  'gcps.json',
  'poses.json',
  'scalebars.json',
  'measurements.json',
  'footprints.json',
  'vectors3d.json',
  'workflows.json',
]

export const RECONSTRUCTION_DOCUMENT = 'reconstruction.json'
export const DIALOGS_PATH = `${INTERNAL_DIR}/dialogs.json`
export const LOG_NAME = 'log.ndjson'
// The console log in segments (utils/opfs/log.js): LOG_NAME is the one appended to; once
// it holds LOG_SEGMENT_BYTES it moves aside as log-0001.ndjson, log-0002.ndjson …, and the
// oldest past LOG_KEEP_SEGMENTS go. The browser copies a file to append to it, so an
// append then copies one segment at most, and the record stays bounded (about 64 MB).
export const LOG_SEGMENT_BYTES = 4 * 1024 * 1024
export const LOG_KEEP_SEGMENTS = 15
export const logSegmentName = (n) => `log-${String(n).padStart(4, '0')}.ndjson`
/** A moved-aside segment's number from its file name, or null for any other name. */
export function logSegmentNumber(name) {
  const m = /^log-(\d+)\.ndjson$/.exec(name)
  return m ? Number(m[1]) : null
}
/** Whether a path in a project's folder is the console log: its segments, or where version 2 and earlier kept it. */
export function isLogPath(relPath) {
  if (relPath === LOG_NAME || relPath === 'log.json') return true
  const [dir, name, more] = String(relPath).split('/')
  return dir === INTERNAL_DIR && more === undefined && (name === LOG_NAME || logSegmentNumber(name) != null)
}
export const RUNS_DIR = 'runs' // inside internal/
export const BACKUPS_DIR = 'backups' // inside internal/
export const HISTORY_DIR = 'history' // inside internal/: earlier versions of the data/ documents (core/documentHistory.js)
export const MIGRATION_STATE = 'format-migration.json' // inside internal/

/** Where version 2 and earlier kept each of the moved documents → where it is now. */
export const MOVED_DOCUMENTS = {
  ...Object.fromEntries(DATA_DOCUMENTS.map((name) => [name, `${DATA_DIR}/${name}`])),
  [RECONSTRUCTION_DOCUMENT]: `${RECONSTRUCTION_DIR}/${RECONSTRUCTION_DOCUMENT}`,
  'dialogs.json': DIALOGS_PATH,
}
