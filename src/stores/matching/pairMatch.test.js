// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { keypointsFromObjects } from '../../core/features/keypoints.js'
import { distortionOf } from '../../core/sfm/distortion.js'
import { resolveK } from '../../core/sfm/reconstruction.js'
import { makeVerifyMapper } from '../../core/features/verifyFrame.js'

// The pair matcher works in MATCHING roles (name order), which differ from the order it
// is called with and from storage order (uuid order). Each side's keypoints must go
// through that side's own lens on the way to verification. The workers and the stores
// are faked: FlexGlue (no descriptors to load) pairs keypoint i with keypoint i, and
// verification records the points it is given.

const fake = vi.hoisted(() => ({ kps: new Map(), sensors: [], verified: null }))

vi.mock('../../workers/computeClient.js', () => ({
  GPU_MATCH_WORKER: 0,
  matchDescriptors: vi.fn(),
  matchLightGlue: vi.fn(),
  matchFlexGlue: vi.fn(async ({ a }) => ({
    matches: Array.from({ length: a.kpts.length / 2 }, (_, i) => ({ ia: i, ib: i, score: 1 })),
    covisibility: 1,
    described: 0,
  })),
  verifyPointPairs: vi.fn(async (ptsA, ptsB) => {
    fake.verified = { ptsA: Array.from(ptsA), ptsB: Array.from(ptsB) }
    throw new Error('stop after verification')
  }),
}))
vi.mock('../useImagesStore.js', () => ({
  useImagesStore: () => ({
    ensureKeypoints: async (img) => fake.kps.get(img.uuid),
    whenComputeReady: async () => {},
  }),
}))
vi.mock('../useSensorsStore.js', () => ({ useSensorsStore: () => ({ sensors: fake.sensors }) }))
vi.mock('../../utils/image.js', () => ({ computeSourceOf: () => 'source' }))
vi.mock('../../utils/opfs.js', () => ({}))

const { createPairMatcher } = await import('./pairMatch.js')

function matcher() {
  return createPairMatcher({
    canonFor: () => null,
    holdMatches: () => {},
    isPersisting: () => false,
    log: () => {},
    markHeavy: () => {},
    matchCache: new Map(),
    matchStore: { value: new Map() },
    packPutatives: () => new Uint32Array(0),
    pairId: (a, b) => `${a}--${b}`,
    projects: { currentProjectId: 'p' },
    touchSoon: () => {},
  })
}

const meta = { width: 1000, height: 800 }
const lens = { id: 'lens', width: 1000, height: 800, focal: 800, focalUnit: 'px', distortionModel: 'brown', k1: -0.3 }
const plain = { id: 'plain', width: 1000, height: 800, focal: 800, focalUnit: 'px' }

describe('matchPairOnce: each side verified through its own lens', () => {
  beforeEach(() => {
    fake.verified = null
    fake.sensors = [lens, plain]
    // 20 keypoints each (the matcher skips a pair under 15), spread to the corners, where
    // the lens moves a point by many pixels.
    const grid = (dx) =>
      keypointsFromObjects(
        Array.from({ length: 20 }, (_, i) => ({ x: 60 + (i % 5) * 210 + dx, y: 50 + Math.floor(i / 5) * 230 })),
      )
    fake.kps.set('u1', grid(0))
    fake.kps.set('u2', grid(7))
  })

  for (const order of ['storage order', 'reversed']) {
    it(`when the names swap the roles (called in ${order})`, async () => {
      // Storage order is u1, u2; name order puts "a.jpg" (u2, the lens) first, so the
      // matching roles are A = u2, B = u1.
      const img1 = { uuid: 'u1', name: 'z.jpg', sensorId: 'plain', meta }
      const img2 = { uuid: 'u2', name: 'a.jpg', sensorId: 'lens', meta }
      const [first, second] = order === 'reversed' ? [img2, img1] : [img1, img2]
      await matcher().matchPairOnce(first, second, { matcher: 'flexglue', geometricVerification: true })

      expect(fake.verified).not.toBeNull()
      const undistort = makeVerifyMapper(resolveK(meta, lens), distortionOf(lens))
      const kps2 = fake.kps.get('u2'),
        kps1 = fake.kps.get('u1')
      expect(fake.verified.ptsA.length).toBe(40)
      for (const i of [0, 4, 15, 19]) {
        // A (u2, the lens): undistorted. B (u1, no lens): as detected.
        const a = undistort(kps2.x(i), kps2.y(i))
        expect(fake.verified.ptsA[2 * i]).toBeCloseTo(a.x, 3)
        expect(fake.verified.ptsA[2 * i + 1]).toBeCloseTo(a.y, 3)
        expect(Math.abs(a.x - kps2.x(i))).toBeGreaterThan(1)
        expect(fake.verified.ptsB[2 * i]).toBeCloseTo(kps1.x(i), 3)
        expect(fake.verified.ptsB[2 * i + 1]).toBeCloseTo(kps1.y(i), 3)
      }
    })
  }
})
