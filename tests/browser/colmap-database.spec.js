// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Export ▸ SfM Project ▸ COLMAP database through the app's SQLite worker, then the file
// read back by the app's own database import (the same worker): the cameras, photos,
// keypoints and match pairs written are the ones read. COLMAP itself reads the same
// writer's output in the interop check (scripts/interop).
test('a COLMAP database written by the worker reads back through the import', async ({ page }) => {
  await page.goto('/')
  const out = await page.evaluate(async () => {
    const { exportColmapDatabase, inspectColmapDatabase, disposeColmapDatabase } =
      await import('/src/workers/colmapDbClient.js')
    const { imageIdsToPairId } = await import('/src/core/io/colmapDatabase.js')
    const kp = (n, dx) => Array.from({ length: n }, (_, i) => ({ x: 10 + i + dx, y: 20 + 2 * i }))
    const bytes = await exportColmapDatabase({
      cameras: [{ cameraId: 1, width: 640, height: 480, params: [500, 500, 320.5, 240.5] }],
      images: [
        { imageId: 1, name: 'a.jpg', cameraId: 1 },
        { imageId: 2, name: 'b.jpg', cameraId: 1 },
        { imageId: 3, name: 'c.jpg', cameraId: 1 },
      ],
      features: [
        { imageId: 1, keypoints: kp(40, 0), descriptors: new Uint8Array(40 * 128).fill(7) },
        { imageId: 2, keypoints: kp(30, 1), descriptors: null },
        { imageId: 3, keypoints: kp(20, 2), descriptors: null },
      ],
      pairs: [
        { pairId: imageIdsToPairId(1, 2), matches: Uint32Array.from([0, 0, 1, 1, 2, 2]), F: null, E: null, H: null },
        { pairId: imageIdsToPairId(2, 3), matches: Uint32Array.from([5, 4]), F: null, E: null, H: null },
      ],
    })
    const info = await inspectColmapDatabase(new File([bytes], 'out.db'))
    disposeColmapDatabase()
    return {
      header: new TextDecoder().decode(bytes.slice(0, 15)),
      cameras: info.cameras.map((c) => [c.model, c.width, c.height]),
      images: info.images.map((i) => i.name),
      features: info.features.map((f) => [f.imageId, f.keypointCount, f.descriptorType]),
      pairs: info.pairs.map((p) => [p.imageIds, p.verifiedCount]),
    }
  })
  expect(out.header).toBe('SQLite format 3')
  expect(out.cameras).toEqual([['PINHOLE', 640, 480]])
  expect(out.images).toEqual(['a.jpg', 'b.jpg', 'c.jpg'])
  expect(out.features).toEqual([
    [1, 40, 'SIFT uint8'],
    [2, 30, null],
    [3, 20, null],
  ])
  expect(out.pairs).toEqual([
    [[1, 2], 3],
    [[2, 3], 1],
  ])
})
