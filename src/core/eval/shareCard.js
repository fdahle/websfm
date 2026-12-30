// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The figures on a project's summary image (View ▸ Present ▸ Summary Image;
// utils/shareCard.js draws it): how many photos aligned, the tie points, the mean
// reprojection error and, with GCPs, the checkpoint (or control) RMSE. Pure: plain
// numbers in, messages out; a figure the project does not have is left out.
import { msg } from '../i18n/msg.js'

/**
 * @param {object} s
 * @param {number} s.imageCount       photos in the project
 * @param {number} s.registeredCount  photos with a camera in the sparse model
 * @param {number} s.tiePoints        tie points of the sparse model
 * @param {{ mean: number|null }|null} s.reproj  reprojection errors (px)
 * @param {{ id: string, label: object, value: number|null, unit: string }[]} [s.rows]
 *   the Quality Report's health rows, for the GCP row
 * @returns {{ label: object, value: object }[]}
 */
export function shareCardFacts({ imageCount, registeredCount, tiePoints, reproj, rows = [] }) {
  const out = []
  if (imageCount > 0)
    out.push({
      label: msg('shareCard.photos'),
      value: msg('shareCard.photosValue', { k: registeredCount ?? 0, n: imageCount }),
    })
  if (tiePoints > 0) out.push({ label: msg('shareCard.tiePoints'), value: msg('shareCard.count', { n: tiePoints }) })
  if (reproj?.mean != null && Number.isFinite(reproj.mean))
    out.push({ label: msg('shareCard.reproj'), value: msg('shareCard.px', { v: reproj.mean }) })
  const gcp = rows.find((r) => r.id === 'gcp' && r.value != null && Number.isFinite(r.value))
  if (gcp) out.push({ label: gcp.label, value: msg('shareCard.length', { v: gcp.value, unit: gcp.unit || '' }) })
  return out
}

// The file name for the image: the project's name, made safe for a file system.
export function shareCardFileName(projectName) {
  const base = (projectName || 'project').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_') || 'project'
  return `${base}_summary.png`
}
