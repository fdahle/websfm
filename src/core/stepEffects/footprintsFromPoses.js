// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Footprints from Poses does (FootprintFromPosesModal.vue): the ground
// the corner rays are cast onto, then which cameras can cast them (stores/
// useFootprintsStore.js ▸ computeFromPoses, whose skip reasons the modal counts).
import { msg } from '../i18n/msg.js'

// The reasons a pose gets no footprint, in the order the run tests them.
const REASONS = ['noPose', 'noElevation', 'noAngles', 'noSensor', 'belowPlane']

// project: { demName (the terrain model's name), demDatum / poseDatum (datum labels;
//   poseDatum null = Unknown), unit (the project's height unit), breakdown ({ ok, noPose,
//   noElevation, noAngles, noSensor, belowPlane }), total (poses), fallback (the manual
//   intrinsics are complete) }
export function footprintsEffects(
  s,
  {
    demName = msg('footprints.effect.theTerrain'),
    demDatum = 'unknown',
    poseDatum = null,
    unit = 'm',
    breakdown = { ok: 0 },
    total = 0,
    fallback = false,
  } = {},
) {
  const ground =
    s.ground === 'absolute'
      ? msg('footprints.effect.absolute', { elev: s.groundElev, unit })
      : s.ground === 'agl'
        ? msg('footprints.effect.agl', { agl: s.agl, unit })
        : msg('footprints.effect.dem', {
            dem: demName,
            datum: poseDatum == null ? 'assumed' : poseDatum === demDatum ? 'same' : 'other',
            demDatum,
            poseDatum: poseDatum ?? '',
          })

  const skipped = REASONS.filter((k) => breakdown[k] > 0).map((k) =>
    msg('footprints.effect.reason', { n: breakdown[k], why: k }),
  )
  const cameras = !total
    ? msg('footprints.effect.noPoses')
    : msg('footprints.effect.cameras', {
        ok: breakdown.ok,
        total,
        skipped: skipped.length ? msg('footprints.effect.skipped', { list: skipped }) : msg('footprints.effect.none'),
        fill: breakdown.noSensor > 0 && !fallback ? 'yes' : 'no',
      })
  return { ground, cameras }
}
