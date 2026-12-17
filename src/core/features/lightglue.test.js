import { describe, it, expect, vi, beforeEach } from 'vitest'
import { keypointsFromObjects } from './keypoints.js'

// LightGlue with ONNX Runtime mocked: the fake session matches two keypoints when they
// carry the same id (descriptor element 0) AND each sits, once its normalised input is
// taken back to pixels with the image's own size, exactly where that id lies in its
// image. So a wrong normalisation, a tile index not mapped back to the full arrays, or a
// descriptor row sliced for the wrong keypoint, all lose matches or give wrong ones.

const DIM = 256

const fake = vi.hoisted(() => ({
  scene: null, // { A: { w, h, pos: Map id → [x, y] }, B: … }
  runs: [], // { backend, nA, nB }
  sessions: [], // backends sessions were created for
  failOn: null, // a backend whose run() throws
  backend: 'wasm', // what resolveBackend answers
  delayMs: 0,
  inRun: false,
  reentered: false,
}))

vi.mock('./ort.js', () => ({
  resolveBackend: async () => fake.backend,
  tensor: async (type, data, dims) => ({ type, data, dims }),
  createSession: async (bytes, opts, onLog, backend) => {
    fake.sessions.push(backend)
    return {
      inputNames: ['kpts0', 'kpts1', 'desc0', 'desc1'],
      outputNames: ['matches0', 'mscores0'],
      async run(feeds) {
        if (fake.inRun) fake.reentered = true
        fake.inRun = true
        try {
          if (fake.delayMs) await new Promise((r) => setTimeout(r, fake.delayMs))
          if (fake.failOn === backend) throw new Error('device lost')
          const nA = feeds.kpts0.dims[1],
            nB = feeds.kpts1.dims[1]
          fake.runs.push({ backend, nA, nB })
          const placed = (img, kpts, desc, n) => {
            const { w, h, pos } = fake.scene[img]
            const s = Math.max(w, h) / 2
            const at = new Map()
            for (let i = 0; i < n; i++) {
              const id = desc.data[i * DIM]
              const p = pos.get(id)
              const x = kpts.data[2 * i] * s + w / 2,
                y = kpts.data[2 * i + 1] * s + h / 2
              if (p && Math.abs(x - p[0]) < 1e-2 && Math.abs(y - p[1]) < 1e-2) at.set(id, i)
            }
            return at
          }
          const inA = placed('A', feeds.kpts0, feeds.desc0, nA)
          const inB = placed('B', feeds.kpts1, feeds.desc1, nB)
          const pairs = []
          for (const [id, i] of inA) if (inB.has(id)) pairs.push([i, inB.get(id), id])
          const m = new BigInt64Array(pairs.length * 2)
          const sc = new Float32Array(pairs.length)
          pairs.forEach(([i, j, id], k) => {
            m[2 * k] = BigInt(i)
            m[2 * k + 1] = BigInt(j)
            sc[k] = id % 2 ? 0.3 : 0.9
          })
          return { matches0: { data: m, dims: [pairs.length, 2] }, mscores0: { data: sc, dims: [pairs.length] } }
        } finally {
          fake.inRun = false
        }
      },
    }
  },
}))
vi.mock('../models/modelCache.js', () => ({ modelBytes: async () => new Uint8Array(8) }))
vi.mock('../models/registry.js', () => ({ modelUrl: (id) => `/models/${id}.onnx` }))

// An image's keypoints and descriptors from [id, x, y] rows (in the order given,
// which the matcher takes as strongest first).
function image(w, h, rows) {
  const desc = new Float32Array(rows.length * DIM)
  rows.forEach(([id], i) => (desc[i * DIM] = id))
  return {
    w,
    h,
    pos: new Map(rows.map(([id, x, y]) => [id, [x, y]])),
    kps: keypointsFromObjects(rows.map(([, x, y]) => ({ x, y }))),
    desc,
  }
}

// A jittered grid of ids over w×h, then B: the same ids moved by (dx, dy), those still
// inside B kept, in a shuffled order (B's strongest are not A's).
function shiftedPair({ w = 2000, h = 1500, step = 40, dx = 300, dy = 100 } = {}) {
  const rows = []
  let id = 0
  for (let y = step / 2; y < h; y += step)
    for (let x = step / 2; x < w; x += step) {
      id++
      rows.push([id, x + ((id * 7) % 11) - 5, y + ((id * 13) % 9) - 4])
    }
  const moved = rows
    .map(([i, x, y]) => [i, x - dx, y - dy])
    .filter(([, x, y]) => x >= 0 && y >= 0 && x < w && y < h)
    .sort((a, b) => ((a[0] * 2654435761) % 997) - ((b[0] * 2654435761) % 997))
  return { A: image(w, h, rows), B: image(w, h, moved) }
}

const args = ({ A, B }, extra = {}) => ({
  kpsA: A.kps,
  descA: A.desc,
  wA: A.w,
  hA: A.h,
  kpsB: B.kps,
  descB: B.desc,
  wB: B.w,
  hB: B.h,
  ...extra,
})

// The id behind a match, or a mismatch.
function idsOf(pair, matches) {
  return matches.map((m) => {
    const a = pair.A.desc[m.ia * DIM],
      b = pair.B.desc[m.ib * DIM]
    return a === b ? a : NaN
  })
}

let lg
beforeEach(async () => {
  Object.assign(fake, { runs: [], sessions: [], failOn: null, backend: 'wasm', delayMs: 0, reentered: false })
  vi.resetModules() // the module's session, warm-up and pinned-backend state
  lg = await import('./lightglue.js')
})

describe('matchLightGlue', () => {
  it('feeds positions normalised by the image size and returns indices into the full arrays', async () => {
    const pair = shiftedPair()
    fake.scene = pair
    const { matches } = await lg.matchLightGlue(args(pair, { maxKeypoints: 0 }))
    const ids = idsOf(pair, matches)
    expect(ids.every(Number.isFinite)).toBe(true)
    expect(new Set(ids).size).toBe(pair.B.pos.size) // every id B still sees
  })

  it('takes the strongest keypoints first when capped, and drops matches below the confidence', async () => {
    const pair = shiftedPair()
    fake.scene = pair
    const { matches } = await lg.matchLightGlue(args(pair, { maxKeypoints: 500, minConf: 0.5 }))
    expect(fake.runs).toEqual([{ backend: 'wasm', nA: 500, nB: 500 }])
    for (const m of matches) {
      expect(m.ia).toBeLessThan(500)
      expect(m.ib).toBeLessThan(500)
      expect(m.score).toBeGreaterThanOrEqual(0.5)
    }
    expect(idsOf(pair, matches).every((id) => id % 2 === 0)).toBe(true)
  })

  it('never runs two pairs on the session at once', async () => {
    const pair = shiftedPair({ step: 100 })
    fake.scene = pair
    fake.delayMs = 5
    await Promise.all([1, 2, 3].map(() => lg.matchLightGlue(args(pair))))
    expect(fake.runs).toHaveLength(3)
    expect(fake.reentered).toBe(false)
  })

  it('falls back to the CPU when the graphics card fails, and stays there', async () => {
    const pair = shiftedPair({ step: 100 })
    fake.scene = pair
    fake.backend = 'webgpu'
    fake.failOn = 'webgpu'
    const first = await lg.matchLightGlue(args(pair, { useGpu: true }))
    const second = await lg.matchLightGlue(args(pair, { useGpu: true }))
    expect(first.matches.length).toBeGreaterThan(0)
    expect(second.matches).toEqual(first.matches)
    expect(fake.sessions).toEqual(['webgpu', 'wasm']) // no second GPU attempt
    expect(fake.runs.map((r) => r.backend)).toEqual(['wasm', 'wasm'])
  })
})

describe('matchLightGlueTiled', () => {
  it('matches at full density through tiles, maps tile indices back and keeps each keypoint once', async () => {
    const pair = shiftedPair()
    fake.scene = pair
    const { matches } = await lg.matchLightGlueTiled(
      args(pair, { maxKeypoints: 400, coarseKeypoints: 400, tileBudget: 300, tileMinKps: 8 }),
    )
    const ids = idsOf(pair, matches)
    expect(ids.every(Number.isFinite)).toBe(true) // no tile-local index leaked out
    expect(new Set(matches.map((m) => m.ia)).size).toBe(matches.length)
    expect(new Set(matches.map((m) => m.ib)).size).toBe(matches.length)
    // Every shared id, which the capped single pass (400 a side) could not reach.
    expect(new Set(ids).size).toBe(pair.B.pos.size)
    expect(pair.B.pos.size).toBeGreaterThan(400)
    // A coarse pass, then several tiles, none over its budget.
    expect(fake.runs.length).toBeGreaterThan(2)
    expect(fake.runs[0]).toMatchObject({ nA: 400, nB: 400 })
    for (const r of fake.runs.slice(1)) {
      expect(r.nA).toBeLessThanOrEqual(300)
      expect(r.nB).toBeLessThanOrEqual(300)
    }
  })

  it('stops at the coarse pass when the photos do not overlap', async () => {
    const pair = shiftedPair({ step: 100 })
    // B: other ids entirely.
    const rows = [...pair.B.pos].map(([id, [x, y]]) => [id + 1e5, x, y])
    pair.B = image(pair.B.w, pair.B.h, rows)
    fake.scene = pair
    const { matches } = await lg.matchLightGlueTiled(args(pair))
    expect(matches).toEqual([])
    expect(fake.runs).toHaveLength(1)
  })

  it('matches unguided, capped, when the coarse pass finds overlap too thin to guide tiles', async () => {
    const pair = shiftedPair({ step: 100 })
    // Keep 12 of B's ids (≥ the gate of 8, < the 24 a guide needs), renumber the rest.
    const rows = [...pair.B.pos].map(([id, [x, y]], i) => [i < 12 ? id : id + 1e5, x, y])
    pair.B = image(pair.B.w, pair.B.h, rows)
    fake.scene = pair
    const { matches } = await lg.matchLightGlueTiled(args(pair, { maxKeypoints: 100 }))
    expect(fake.runs).toHaveLength(2)
    expect(fake.runs[1]).toMatchObject({ nA: 100, nB: 100 })
    expect(idsOf(pair, matches).every(Number.isFinite)).toBe(true)
  })

  it('rejects a guide the coarse matches do not agree on, and matches unguided', async () => {
    const pair = shiftedPair({ step: 100 })
    // The same ids in B, scattered: plenty of coarse matches, no homography among them.
    const rows = [...pair.B.pos].map(([id], i) => [id, (i * 7919) % pair.B.w, (i * 104729) % pair.B.h])
    pair.B = image(pair.B.w, pair.B.h, rows)
    fake.scene = pair
    const log = []
    const { matches } = await lg.matchLightGlueTiled(args(pair, { onLog: (m) => log.push(m) }))
    expect(fake.runs).toHaveLength(2)
    expect(log.some((m) => /tile guide rejected/.test(m))).toBe(true)
    expect(idsOf(pair, matches).every(Number.isFinite)).toBe(true)
  })
})
