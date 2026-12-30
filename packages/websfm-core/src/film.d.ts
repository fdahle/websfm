// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/film.
import type { FiducialMark, FilmCamera, Photo } from './index.js'

export interface FilmScan {
  id: string | number
  /** The scan's marks known already, placed by hand for instance: they lead the search. */
  marks?: FiducialMark[]
}

export interface FiducialScan {
  id: string | number
  width: number
  height: number
  /**
   * The marks found, named by where they are on the scan: 'corner-tl', 'corner-tr',
   * 'corner-br', 'corner-bl', 'side-top', 'side-right', 'side-bottom', 'side-left'.
   */
  marks: (FiducialMark & { /** How sure, up to 1. */ score: number })[]
  /** Where the other scans say a mark should be that was not found here. */
  missing: FiducialMark[]
  /** The picture on the film, inside its border, in the scan's pixels. */
  frame: { left: number; top: number; right: number; bottom: number }
}

/**
 * Finds the fiducial marks of scans from one film camera. Give all its scans at once: a
 * mark one scan shows badly is found by what it looks like on the others.
 */
export function findFiducials(
  scans: (FilmScan &
    (
      | Pick<Photo, 'data' | 'width' | 'height'>
      | {
          /** For sets too large to hold: reads the scan when it is needed, up to three times. */ load():
            Photo | Promise<Photo>
        }
    ))[],
  options?: {
    /** Where the camera has marks. Default 'corners+sides'. */
    positions?: 'corners' | 'sides' | 'corners+sides'
    onProgress?: (progress: { fraction: number }) => void
    onLog?: (entry: { level: 'debug' | 'info' | 'warn' | 'error'; message: string }) => void
  },
): Promise<FiducialScan[]>

/** A mask of the film's border for `detect`, depth maps and texture: 1 outside `frame`. */
export function frameMask(scan: Pick<FiducialScan, 'width' | 'height' | 'frame'>): Uint8Array

/**
 * A film camera from its scans, for one without a calibration certificate: the marks where
 * they lie on most scans.
 */
export function filmFromScans(
  scans: { marks: FiducialMark[] }[],
  options: {
    /** Millimetres of film in one pixel of the scans: 0.021 for 21 µm. */
    pixelSize: number
    /** In millimetres. */
    focal: number
    /** In millimetres from the middle of the marks. Default [0, 0]. */
    principalPoint?: [number, number]
  },
): FilmCamera
