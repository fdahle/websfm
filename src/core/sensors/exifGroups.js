// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The sensors photos join as they are added (stores/useSensorsStore ensureExifSensors):
// each photo not yet bound to a sensor joins the sensor of its group (core/io/sensor.js
// sensorGroupOf), and a group with no sensor yet gets a new one. A sensor the user
// bound by hand is never touched: only photos without a live sensor are planned.
// Pure: plain data in, plain data out.
import { exifLabel, sameScanFormat, sensorFromExif, sensorGroupOf } from '../io/sensor.js'
import { centredPrincipalPoint } from '../imageFrame.js'

// images: [{ id, name, meta, sensorId }]; sensors: the project's sensors.
// opts: { tolFrac (SENSOR_TUNING.formatTolFrac), newId () → id, nextNumber () → the
// next free "Sensor N" number }.
// → { created: [sensor], assign: [[imageId, sensorId]] }, `created` in the order made.
export function planExifSensors(images, sensors, { tolFrac, newId, nextNumber }) {
  const live = new Set(sensors.map((s) => s.id))
  const all = [...sensors]
  const created = []
  const assign = []
  for (const img of images) {
    if ((img.sensorId && live.has(img.sensorId)) || !img.meta) continue
    const group = sensorGroupOf(img.meta, img.name)
    if (!group) continue
    const sameKey = all.filter((s) => s.signature === group.key)
    let sensor = group.roll ? sameKey.find((s) => sameScanFormat(s, img.meta, tolFrac)) : sameKey[0]
    if (!sensor) {
      const seed = sensorFromExif(img.meta)
      sensor = {
        id: newId(),
        ...seed,
        label: groupLabel(img.meta, group, sameKey.length, nextNumber),
        // EXIF carries no lens coefficients: start pinhole; the user opts into a
        // distortion model (and self-calibration) in the sensor table.
        distortionModel: 'pinhole',
        signature: group.key,
        source: 'exif',
      }
      all.push(sensor)
      live.add(sensor.id)
      created.push(sensor)
    }
    assign.push([img.id, sensor.id])
  }
  return { created, assign }
}

// A camera's make and model; a scan's roll ("CA214732V", "CA214732V (2)" for a second
// scan format of it); otherwise a numbered "Sensor N". exifLabel adds the focal length.
function groupLabel(meta, group, sameRoll, nextNumber) {
  const label = exifLabel(meta)
  if (meta.make || meta.model || meta.videoSource) return label
  const name = group.roll ? (sameRoll ? `${group.roll} (${sameRoll + 1})` : group.roll) : `Sensor ${nextNumber()}`
  return label.replace('Unknown camera', name)
}

// The size a roll's sensor takes: the median width and height of its photos (the lower
// middle one), not the size of the photo whose tags were read first. Frames cropped one
// by one differ by a few pixels, and the tags arrive in whatever order the photos
// decode, so the first photo's size, and with it the principal point every K starts
// from, changed from one import of the same photos to the next.
// Only a sensor still on what the tags gave it moves: one made from them for a roll
// (`source` 'exif', a `roll:` signature), centred, with no fiducials marked. Centred is
// (W − 1) / 2 (core/imageFrame.js), or W / 2 for a sensor made before that convention.
// sensors: those to look at; images: [{ meta, sensorId }].
// → [{ id, width, height, cx, cy }] for each sensor whose size changes.
export function rollFormatUpdates(sensors, images) {
  const out = []
  for (const s of sensors) {
    if (s.source !== 'exif' || !String(s.signature ?? '').startsWith('roll:')) continue
    if (s.fiducialCalibration?.marks?.length) continue
    if (!(s.width > 0 && s.height > 0)) continue
    const centre = centredPrincipalPoint(s.width, s.height)
    const centred = (s.cx === centre.cx && s.cy === centre.cy) || (s.cx === s.width / 2 && s.cy === s.height / 2)
    if (!centred) continue
    const ws = [],
      hs = []
    for (const img of images) {
      if (img.sensorId !== s.id || !(img.meta?.width > 0 && img.meta?.height > 0)) continue
      ws.push(img.meta.width)
      hs.push(img.meta.height)
    }
    if (!ws.length) continue
    const mid = (v) => v.sort((a, b) => a - b)[(v.length - 1) >> 1]
    const width = mid(ws),
      height = mid(hs)
    if (width === s.width && height === s.height) continue
    out.push({ id: s.id, width, height, ...centredPrincipalPoint(width, height) })
  }
  return out
}
