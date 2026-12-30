// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The words for a column role in Import ▸ Camera Parameters' column mapping
// (core/io/pose.js POSE_ROLES, sensor.js SENSOR_ROLES), as a message: one catalogue
// entry per kind of column (importCameras.role), with the axis, the distortion
// coefficient or the fiducial position as its parameter. A pose's position columns
// are named by the source CRS's axes, which the dialog knows (importCameras.abs).
import { msg } from '../i18n/msg.js'

const ACCURACY_AXES = new Set(['X', 'Y', 'Z', 'Omega', 'Phi', 'Kappa'])
// 'corner-tl' → 'cornerTl', the key of fiducialDetect.slot.
const slotKey = (slot) => slot.replace(/-(\w)/g, (_, c) => c.toUpperCase())

export function cameraRoleLabel(id) {
  const fid = /^fid:(.+):([xy])$/.exec(id)
  if (fid) {
    return msg('importCameras.role.fiducial', {
      axis: fid[2].toUpperCase(),
      slot: msg(`fiducialDetect.slot.${slotKey(fid[1])}`),
    })
  }
  const acc = /^accuracy(\w+)$/.exec(id)
  if (acc && ACCURACY_AXES.has(acc[1])) return msg('importCameras.role.accuracy', { axis: acc[1] })
  if (/^[kpb]\d$/.test(id)) return msg('importCameras.role.distortion', { coeff: id })
  return msg(`importCameras.role.${id}`)
}
