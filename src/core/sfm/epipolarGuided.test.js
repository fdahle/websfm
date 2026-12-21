import { describe, expect, it } from 'vitest'
import { epipolarGuidedMatches, depthRanges } from './epipolarGuided.js'
import { createTrackStore, makeImageIds } from './trackStore.js'

// Two cameras a metre apart looking down z at points 8–12 m away. 40 points are tie points
// already; 10 more were missed by matching, and each has an exact twin descriptor in B far
// from its epipolar line (a repeated feature), which made the global ratio test fail.
const K = { fx: 500, fy: 500, cx: 320, cy: 240 }
const I = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const cameras = new Map([
  ['a', { R: I, t: [0, 0, 0], K }],
  ['b', { R: I, t: [-1, 0, 0], K }],
])
const project = (cam, [x, y, z]) => {
  const X = x + cam.t[0]
  return [K.fx * (X / z) + K.cx, K.fy * (y / z) + K.cy]
}

function scene() {
  let seed = 7
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
  const points = []
  for (let i = 0; i < 50; i++) points.push([rnd() * 4 - 2, rnd() * 3 - 1.5, 8 + rnd() * 4])
  const desc = points.map(() => Uint8Array.from({ length: 128 }, () => Math.floor(rnd() * 200)))
  const xyA = [],
    xyB = [],
    dA = [],
    dB = []
  points.forEach((P, i) => {
    xyA.push(...project(cameras.get('a'), P))
    xyB.push(...project(cameras.get('b'), P))
    dA.push(...desc[i])
    dB.push(...desc[i])
  })
  // The twins: in B, 60 px below each missed point's true position.
  for (let i = 40; i < 50; i++) {
    const [u, v] = project(cameras.get('b'), points[i])
    xyB.push(u, v + 60)
    dB.push(...desc[i])
  }
  const kps = [
    { xy: Float32Array.from(xyA), n: xyA.length / 2 },
    { xy: Float32Array.from(xyB), n: xyB.length / 2 },
  ]
  const descs = [Uint8Array.from(dA), Uint8Array.from(dB)]
  const tracks = createTrackStore([kps[0].n, kps[1].n])
  for (let i = 0; i < 40; i++) {
    const p = tracks.addPoint(...points[i])
    tracks.addView(p, 0, i)
    tracks.addView(p, 1, i)
  }
  return { tracks, kps, descs }
}

const run = ({ tracks, kps, descs }, opts = {}) =>
  epipolarGuidedMatches({
    tracks,
    ids: makeImageIds(['a', 'b']),
    cameras,
    pairs: [{ idA: 'a', idB: 'b' }],
    keypointsAt: (img) => kps[img],
    descriptorsAt: (img) => descs[img],
    gatePx: 2,
    maxDist2: 1000,
    ...opts,
  })

describe('epipolarGuidedMatches', () => {
  it('finds the missed matches on their epipolar stretch, not their twins elsewhere', () => {
    const { pairs, stats } = run(scene())
    expect(pairs).toHaveLength(1)
    const m = pairs[0].matches
    const found = []
    for (let i = 0; i < m.length; i += 2) found.push([m[i], m[i + 1]])
    expect(found.sort((x, y) => x[0] - y[0])).toEqual(Array.from({ length: 10 }, (_, k) => [40 + k, 40 + k]))
    expect(stats.searched).toBe(10) // only the keypoints no tie point uses
  })

  it('finds nothing with a gate of zero or no descriptor threshold', () => {
    expect(run(scene(), { gatePx: 0 }).pairs).toEqual([])
    expect(run(scene(), { maxDist2: null }).pairs).toEqual([])
  })

  it('needs both photos registered', () => {
    const s = scene()
    const res = epipolarGuidedMatches({
      tracks: s.tracks,
      ids: makeImageIds(['a', 'b']),
      cameras: new Map([['a', cameras.get('a')]]),
      pairs: [{ idA: 'a', idB: 'b' }],
      keypointsAt: (img) => s.kps[img],
      descriptorsAt: (img) => s.descs[img],
      gatePx: 2,
      maxDist2: 1000,
    })
    expect(res.pairs).toEqual([])
  })
})

describe('depthRanges', () => {
  it('spans the depths a camera sees its tie points at, widened', () => {
    const { tracks } = scene()
    const r = depthRanges(tracks, (img) => cameras.get(img === 0 ? 'a' : 'b'), { widen: 1 })
    const [lo, hi] = r.get(0)
    expect(lo).toBeGreaterThanOrEqual(8)
    expect(hi).toBeLessThanOrEqual(12)
    expect(hi - lo).toBeGreaterThan(3)
  })
})
