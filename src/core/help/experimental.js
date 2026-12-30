// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Features that work but have not yet been checked on enough real data to trust their
// results without a second look. Each shows an "Experimental" badge where it is chosen
// (ExperimentalBadge, SettingsStep's `experimental`); the hover text says what has not
// been checked yet, in the user's terms. When a feature's checks pass, delete its entry
// and its badges (a unit test fails on an entry nothing shows, or a badge with no entry).
//
// Pure data: no Vue, no DOM.

const LEAD = 'Experimental: not yet checked on enough real data.'

export const EXPERIMENTAL = {
  rollingShutter: {
    feature: 'Rolling shutter',
    unchecked: 'drones other than the DJI Mavic Air 2, and blocks held by camera GPS alone',
  },
  cameraRig: {
    feature: 'Multispectral rig',
    unchecked: 'band registration and reflectance on a real multispectral flight',
  },
  reflectance: {
    feature: 'Reflectance map',
    unchecked: 'reflectance against a held-out calibration panel on a real flight',
  },
  textMask: {
    feature: 'Masks ▸ Text',
    unchecked: 'whether masking the text improves the tie points and cameras of a real film block',
  },
  contentMask: {
    feature: 'Masks ▸ Colour and Flat areas',
    unchecked: 'whether masking the sky, water or snow improves the cameras and the dense cloud of a real block',
  },
  objectMask: {
    feature: 'Masks ▸ Object',
    unchecked:
      'whether the object is found on every photo of a real object scan, and the cameras and dense cloud it gives',
  },
  targetTags: {
    feature: 'AprilTag and ArUco detection',
    unchecked: 'detection on real photos of printed tags',
  },
  assistant: {
    feature: 'Assistant',
    unchecked: 'whether its explanations hold on real projects of every kind',
  },
}

/** The hover text of a badge: what is experimental and what to do about it. */
export function experimentalTitle(id) {
  const e = EXPERIMENTAL[id]
  if (!e) return null
  return `${LEAD} Still open: ${e.unchecked}. Compare its results with a reference before you rely on them.`
}
