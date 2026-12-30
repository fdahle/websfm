// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A film scan's camera is that of the film, not of the scan: its K holds in a frame of film
// millimetres shared by the photos of one camera (core/sfm/fiducials.js canonicalFrame),
// and `camera.film` says how the scan lies in it. For any other camera the two are one.
import { canonicalToScan, scanToCanonical } from '../../../src/core/sfm/fiducials.js'

/** The size of the pictures a camera's K describes. */
export const frameSize = ({ film, width, height }) =>
  film ? { width: film.frame.width, height: film.frame.height } : { width, height }

const same = (x, y) => ({ x, y })

/** A pixel of the photo as given → its place in the camera's frame, the lens still in it. */
export const intoFrame = ({ film }) => (film ? (x, y) => scanToCanonical(x, y, film.transform, film.frame) : same)

/** intoFrame undone. */
export const outOfFrame = ({ film }) => (film ? (x, y) => canonicalToScan(x, y, film.transform, film.frame) : same)
