// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { DETECT_SIFT_DEFAULTS } from '../../../src/core/defaults.user.js'
import { DETECT_TUNING, SIFT_TUNING } from '../../../src/core/tuning.js'
import { packFeatures, siftWithRetry, SIFT_DESC_LEN } from '../../../src/core/features/siftFeatures.js'
import { rootSiftInPlace, rootSiftToU8 } from '../../../src/core/features/siftDescriptors.js'

/** SIFT on one decoded photo, as Detect Features runs it. */
export async function detect(image, options = {}) {
  const { data, width, height } = image ?? {}
  if (!(Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0))
    throw new TypeError('detect needs { data, width, height }: RGBA pixels, as ImageData holds them')
  if (!ArrayBuffer.isView(data) || data.BYTES_PER_ELEMENT !== 1 || data.byteLength !== width * height * 4)
    throw new TypeError(`detect needs ${width} × ${height} × 4 bytes of RGBA pixels`)
  if (width * height > DETECT_TUNING.siftOnePassMaxPx)
    throw new RangeError(
      `${width} × ${height} pixels are more than one detection can hold: ` +
        `resize the photo and pass its own size as nativeWidth and nativeHeight`,
    )
  const nativeWidth = image.nativeWidth ?? width,
    nativeHeight = image.nativeHeight ?? height
  if (!(nativeWidth >= width && nativeHeight >= height))
    throw new RangeError('nativeWidth and nativeHeight are the size of the photo before it was made smaller')
  const {
    maxKeypoints = DETECT_SIFT_DEFAULTS.maxKeypoints,
    contrastThreshold = DETECT_SIFT_DEFAULTS.contrastThreshold,
    faintRetry = DETECT_SIFT_DEFAULTS.faintRetry,
    mask = null,
  } = options
  if (mask && mask.length !== width * height)
    throw new TypeError(`mask needs ${width} × ${height} values, one per pixel (1 = leave out)`)

  const feats = await siftWithRetry(data, width, height, {
    contrastThreshold,
    maxKeypoints,
    faintRetry,
    maxOrientations: SIFT_TUNING.siftMaxOrientations,
    subpixel: SIFT_TUNING.siftSubpixel,
    capRule: SIFT_TUNING.siftCapRule,
    maskLut: mask,
  })
  const scale = Math.max(width, height) / Math.max(nativeWidth, nativeHeight)
  const { keypoints, descriptors, kept } = packFeatures(feats, {
    data,
    width,
    height,
    detectWidth: width,
    detectHeight: height,
    sx: width / nativeWidth,
    sy: height / nativeHeight,
    scale,
    maskLut: mask,
  })
  return {
    width: nativeWidth,
    height: nativeHeight,
    count: kept,
    keypoints: keypoints.data,
    colors: keypoints.rgb,
    descriptors: rootSiftToU8(rootSiftInPlace(descriptors, SIFT_DESC_LEN)),
    detectScale: scale,
  }
}
