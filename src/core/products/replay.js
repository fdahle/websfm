// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The replay of a sparse model (View ▸ Present ▸ Replay, Viewer3D.vue): its photos join
// the model one after another, in the order the reconstruction added them, and each
// tie point appears as soon as two of its photos are in. Pure: the order and the
// counts, which the view draws step by step.

// `cameraUuids`: the model's cameras in the order they were added (the order of its
// cameras map). `points`: SparsePoints (vstart, vcam, viewUuids). →
//   order   point indices, in the order they appear
//   counts  counts[k]: how many points show once cameras 0…k are in (k = 0…C−1)
// A point seen by fewer than two of these cameras appears with the last one.
export function replayOrder(cameraUuids, points) {
  const C = cameraUuids.length
  const N = points.length
  const rankOf = new Map(cameraUuids.map((u, i) => [u, i]))
  const viewRank = points.viewUuids.map((u) => (rankOf.has(u) ? rankOf.get(u) : -1))
  const step = new Uint32Array(N)
  for (let i = 0; i < N; i++) {
    let first = Infinity,
      second = Infinity
    for (let s = points.vstart[i]; s < points.vstart[i + 1]; s++) {
      const r = viewRank[points.vcam[s]]
      if (r < 0) continue
      if (r < first) {
        second = first
        first = r
      } else if (r < second) second = r
    }
    step[i] = Number.isFinite(second) ? second : Math.max(0, C - 1)
  }
  // Counting sort by step: stable, so points keep their order within a step.
  const counts = new Uint32Array(Math.max(1, C))
  for (let i = 0; i < N; i++) counts[step[i]]++
  const start = new Uint32Array(counts.length)
  for (let k = 1; k < counts.length; k++) start[k] = start[k - 1] + counts[k - 1]
  const order = new Uint32Array(N)
  for (let i = 0; i < N; i++) order[start[step[i]]++] = i
  for (let k = 1; k < counts.length; k++) counts[k] += counts[k - 1]
  return { order, counts }
}

// How long the replay takes: a quarter of a second a photo, within 4 to 12 s.
export function replaySeconds(cameraCount) {
  return Math.min(12, Math.max(4, cameraCount * 0.25))
}

// The step to draw at time t (s) into a replay of `cameraCount` photos lasting
// `seconds`: the seed pair shows at once, then the others at an even pace, and the
// whole model holds for the last half second. → 1…cameraCount, the photos shown.
export function replayStep(t, cameraCount, seconds) {
  if (cameraCount <= 2) return cameraCount
  const run = Math.max(0.1, seconds - 0.5)
  const k = 2 + Math.floor((Math.max(0, t) / run) * (cameraCount - 2))
  return Math.min(cameraCount, k)
}
