// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The caller's photos as the app's worker operations read theirs: the operations ask for an
// address and a size (workers/compute.worker.js rasterize), and here the address is a photo's
// id and the pixels are the caller's own.
import { resampleArea } from '../../../src/core/features/imageQuality.js'
import { upsampleLookupNearest } from '../../../src/core/mask.js'
import { resizeScale } from '../../../src/core/sfm/geometry.js'

/** RGBA pixels made smaller, each new pixel the mean of those it covers. */
export function shrink({ data, width, height }, w, h) {
  if (w === width && h === height) return data
  const out = new Uint8ClampedArray(4 * w * h)
  const plane = new Uint8Array(width * height)
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < plane.length; i++) plane[i] = data[4 * i + c]
    const small = resampleArea(plane, width, height, w, h, 1)
    for (let i = 0; i < small.length; i++) out[4 * i + c] = small[i]
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255
  return out
}

function checked(photo, id) {
  const { data, width, height, mask } = photo ?? {}
  if (!(width > 0 && height > 0) || !ArrayBuffer.isView(data) || data.byteLength !== 4 * width * height)
    throw new TypeError(`The photo "${id}" needs { data, width, height }: RGBA pixels, as ImageData holds them`)
  if (mask && mask.length !== width * height)
    throw new TypeError(`The mask of the photo "${id}" needs one value per pixel (1 = leave out)`)
  return photo
}

/**
 * `photos` as the operations read them: a list of { id, data, width, height, mask }, or a
 * function that gives one camera's photo when it is needed, for sets too large to hold.
 * `cameras` are the model's: a photo may be a smaller copy of its camera's size.
 * → { rasterize, urlOf, maskOf, longSide }
 */
export function photoSource(photos, cameras) {
  const byKey = new Map(cameras.map((c) => [String(c.id), c]))
  const list = typeof photos === 'function' ? null : new Map()
  if (list) {
    if (!photos?.[Symbol.iterator]) throw new TypeError('photos is a list of photos or a function that gives one')
    for (const p of photos) list.set(String(p?.id), checked(p, p?.id))
    for (const [key, c] of byKey) if (!list.has(key)) throw new Error(`There is no photo for the camera "${c.id}"`)
  }
  // The last photo read is kept: its pixels and its mask are asked for one after the other.
  let last = null
  const read = (key) => {
    if (list) return list.get(key)
    if (last?.key !== key) {
      const camera = byKey.get(key)
      last = { key, photo: Promise.resolve(photos(camera)).then((p) => checked(p, camera.id)) }
    }
    return last.photo
  }

  return {
    urlOf: (camera) => `photo:${camera.id}`,
    maskOf: (camera) => {
      const key = String(camera.id)
      if (list && !list.get(key).mask) return null
      return {
        async lookup(w, h) {
          const { mask, width, height } = await read(key)
          return mask ? upsampleLookupNearest(mask, width, height, w, h) : new Uint8Array(w * h)
        },
      }
    },
    /** The long side of the largest photo given, or null when they are read one by one. */
    longSide: list && Math.max(...[...byKey.keys()].map((k) => Math.max(list.get(k).width, list.get(k).height))),
    async rasterize(url, maxDim) {
      const key = url.slice('photo:'.length)
      const { width: natW, height: natH } = byKey.get(key)
      const photo = await read(key)
      const scale = Math.min(
        1,
        maxDim / Math.max(natW, natH),
        Math.max(photo.width, photo.height) / Math.max(natW, natH),
      )
      const width = Math.round(natW * scale),
        height = Math.round(natH * scale)
      // The operations take over the buffer they are given, so never the caller's own.
      const small = shrink(photo, width, height)
      const data = small === photo.data ? Uint8ClampedArray.from(small) : small
      return { data, width, height, scale, scaleXY: resizeScale(width, height, natW, natH), natW, natH }
    },
  }
}
