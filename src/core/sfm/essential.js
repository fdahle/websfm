// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Calibrated relative pose: the five-point essential-matrix solver (Stewénius,
// Engels & Nistér 2006, action-matrix form) inside a deterministic RANSAC.
//
// Why the SfM init needs it: matching verifies each pair with an UNCALIBRATED
// fundamental matrix, and the init used to turn that F into E = Kbᵀ F Ka. On a
// (near-)planar scene F is not determined — every F in a two-parameter family fits
// points on one plane — so RANSAC returns an arbitrary member and Kᵀ F K is no
// essential matrix at all (σ2/σ1 ≈ 0.6 instead of 1). Its decomposition is a wrong
// pose. Measured on Casa Grande 1978 aerial film (flat desert, nadir), pair 49–50:
// F → E gave a 174–800 px init reprojection median and 12/37 cameras registered,
// while the five-point E on the same matches gives 0.61 px. The calibrated
// five-point problem has no planar degeneracy, which is why COLMAP estimates E
// directly whenever K is known.
//
// All coordinates here are NORMALISED image coordinates ((u − cx)/fx, (v − cy)/fy).
// E is row-major (9 numbers) with x2ᵀ E x1 = 0.
import { solve3 } from '../mat3.js'

// ── polynomials in (x, y, z), degree ≤ 3, as Float64Array(20) over MONOMIALS ──
// Order: the ten cubics first (eliminated), then the ten monomials of degree ≤ 2,
// which form the quotient-ring basis (10 solutions).
const MONOMIALS = [
  [3, 0, 0],
  [2, 1, 0],
  [2, 0, 1],
  [1, 2, 0],
  [1, 1, 1],
  [1, 0, 2],
  [0, 3, 0],
  [0, 2, 1],
  [0, 1, 2],
  [0, 0, 3],
  [2, 0, 0],
  [1, 1, 0],
  [1, 0, 1],
  [0, 2, 0],
  [0, 1, 1],
  [0, 0, 2],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0, 0, 0],
]
const monoKey = (a, b, c) => a * 16 + b * 4 + c
const MONO_INDEX = new Map(MONOMIALS.map((m, i) => [monoKey(...m), i]))
const BASIS = MONOMIALS.slice(10)

function polyMul(p, q) {
  const out = new Float64Array(20)
  for (let i = 0; i < 20; i++) {
    if (p[i] === 0) continue
    const [a, b, c] = MONOMIALS[i]
    for (let j = 0; j < 20; j++) {
      if (q[j] === 0) continue
      const [d, e, f] = MONOMIALS[j]
      const k = MONO_INDEX.get(monoKey(a + d, b + e, c + f))
      if (k === undefined) throw new Error('five-point: degree overflow')
      out[k] += p[i] * q[j]
    }
  }
  return out
}
const polyAdd = (p, q, s = 1) => p.map((v, i) => v + s * q[i])
const polyScale = (p, s) => p.map((v) => v * s)

function polyEval(p, x, y, z) {
  let v = 0
  for (let i = 0; i < 20; i++)
    if (p[i]) {
      const [a, b, c] = MONOMIALS[i]
      v += p[i] * x ** a * y ** b * z ** c
    }
  return v
}
function polyGrad(p, x, y, z) {
  let gx = 0,
    gy = 0,
    gz = 0
  for (let i = 0; i < 20; i++) {
    if (!p[i]) continue
    const [a, b, c] = MONOMIALS[i]
    if (a) gx += p[i] * a * x ** (a - 1) * y ** b * z ** c
    if (b) gy += p[i] * b * x ** a * y ** (b - 1) * z ** c
    if (c) gz += p[i] * c * x ** a * y ** b * z ** (c - 1)
  }
  return [gx, gy, gz]
}
// Gauss–Newton on the ten cubic constraints: the eigen step gives each root to
// ~1e-4..1e-8; a few steps bring it to machine precision.
function polishRoot(eqs, x, y, z) {
  for (let it = 0; it < 6; it++) {
    const JtJ = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      Jtr = [0, 0, 0]
    let rr = 0
    for (const e of eqs) {
      const r = polyEval(e, x, y, z),
        g = polyGrad(e, x, y, z)
      rr += r * r
      for (let i = 0; i < 3; i++) {
        Jtr[i] += g[i] * r
        for (let j = 0; j < 3; j++) JtJ[i][j] += g[i] * g[j]
      }
    }
    if (rr < 1e-30) break
    const d = solve3(JtJ, Jtr, 1e-300)
    if (!d) break
    x -= d[0]
    y -= d[1]
    z -= d[2]
  }
  return [x, y, z]
}

// ── small dense linear algebra ──
// Null space of the 5×9 epipolar system: the 4 eigenvectors of AᵀA with the smallest
// eigenvalues (Jacobi, symmetric 9×9).
function jacobiEig(Ain) {
  const n = Ain.length
  const A = Ain.map((r) => Float64Array.from(r))
  const V = Array.from({ length: n }, (_, i) => {
    const r = new Float64Array(n)
    r[i] = 1
    return r
  })
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q]
    if (off < 1e-30) break
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q])
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1))
        const c = 1 / Math.sqrt(t * t + 1),
          s = t * c
        for (let k = 0; k < n; k++) {
          const akp = A[k][p],
            akq = A[k][q]
          A[k][p] = c * akp - s * akq
          A[k][q] = s * akp + c * akq
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k],
            aqk = A[q][k]
          A[p][k] = c * apk - s * aqk
          A[q][k] = s * apk + c * aqk
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p],
            vkq = V[k][q]
          V[k][p] = c * vkp - s * vkq
          V[k][q] = s * vkp + c * vkq
        }
      }
    }
  }
  const vals = A.map((r, i) => r[i])
  const order = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b])
  return { values: order.map((i) => vals[i]), vectors: order.map((i) => V.map((r) => r[i])) }
}

// Real eigenvalues of a general real matrix: Householder reduction to Hessenberg form,
// then Francis double-shift QR. Ported from JAMA 1.0.3 (The MathWorks and NIST, public
// domain; EigenvalueDecomposition.java, orthes and hqr2, themselves after EISPACK), less
// what only the eigenvectors need. Complex pairs are dropped, except a pair so close to
// the real axis that rounding split a double root. Throws when QR does not converge.
const QR_EPS = 2 ** -52
const QR_MAX_ITERATIONS = 60 // per eigenvalue; JAMA has no limit
const PAIR_IMAG_TOL = 1e-9

export function realEigenvalues(A) {
  const H = A.map((r) => Float64Array.from(r))
  toHessenberg(H)
  return hessenbergEigenvalues(H)
}

// JAMA's orthes, in place.
function toHessenberg(H) {
  const n = H.length
  const u = new Float64Array(n)
  for (let m = 1; m < n - 1; m++) {
    let scale = 0
    for (let i = m; i < n; i++) scale += Math.abs(H[i][m - 1])
    if (scale === 0) continue
    let h = 0
    for (let i = n - 1; i >= m; i--) {
      u[i] = H[i][m - 1] / scale
      h += u[i] * u[i]
    }
    const g = u[m] > 0 ? -Math.sqrt(h) : Math.sqrt(h)
    h -= u[m] * g
    u[m] -= g
    // H = (I − u·uᵀ/h)·H·(I − u·uᵀ/h)
    for (let j = m; j < n; j++) {
      let f = 0
      for (let i = n - 1; i >= m; i--) f += u[i] * H[i][j]
      f /= h
      for (let i = m; i < n; i++) H[i][j] -= f * u[i]
    }
    for (let i = 0; i < n; i++) {
      let f = 0
      for (let j = n - 1; j >= m; j--) f += u[j] * H[i][j]
      f /= h
      for (let j = m; j < n; j++) H[i][j] -= f * u[j]
    }
    H[m][m - 1] = scale * g
    for (let i = m + 1; i < n; i++) H[i][m - 1] = 0
  }
}

// JAMA's hqr2 up to its back-substitution, on rows and columns l…n of the active block
// only: the rest of the Schur form serves the eigenvectors. Destroys H.
function hessenbergEigenvalues(H) {
  const real = []
  let norm = 0
  for (let i = 0; i < H.length; i++) for (let j = Math.max(i - 1, 0); j < H.length; j++) norm += Math.abs(H[i][j])

  let n = H.length - 1
  let shifted = 0 // what the exceptional shifts have taken off the diagonal so far
  let iter = 0
  while (n >= 0) {
    // A single small subdiagonal element splits the active block off at l. (JAMA tests
    // with <, which never ends on a zero matrix.)
    let l = n
    while (l > 0) {
      const s = Math.abs(H[l - 1][l - 1]) + Math.abs(H[l][l]) || norm
      if (Math.abs(H[l][l - 1]) <= QR_EPS * s) break
      l--
    }

    if (l === n) {
      real.push(H[n][n] + shifted)
      n--
      iter = 0
      continue
    }
    if (l === n - 1) {
      const w = H[n][n - 1] * H[n - 1][n]
      const p = (H[n - 1][n - 1] - H[n][n]) / 2
      const q = p * p + w
      const x = H[n][n] + shifted
      let z = Math.sqrt(Math.abs(q))
      if (q >= 0) {
        z = p >= 0 ? p + z : p - z
        real.push(x + z, z !== 0 ? x - w / z : x)
      } else if (z <= PAIR_IMAG_TOL * (1 + Math.abs(x + p))) real.push(x + p, x + p)
      n -= 2
      iter = 0
      continue
    }

    if (iter === QR_MAX_ITERATIONS) throw new Error('five-point: QR did not converge')
    let x = H[n][n]
    let y = H[n - 1][n - 1]
    let w = H[n][n - 1] * H[n - 1][n]
    if (iter === 10) {
      // Wilkinson's exceptional shift
      shifted += x
      for (let i = 0; i <= n; i++) H[i][i] -= x
      const s = Math.abs(H[n][n - 1]) + Math.abs(H[n - 1][n - 2])
      x = y = 0.75 * s
      w = -0.4375 * s * s
    }
    if (iter === 30) {
      // MATLAB's exceptional shift
      const half = (y - x) / 2
      let s = half * half + w
      if (s > 0) {
        s = y < x ? -Math.sqrt(s) : Math.sqrt(s)
        s = x - w / (half + s)
        for (let i = 0; i <= n; i++) H[i][i] -= s
        shifted += s
        x = y = w = 0.964
      }
    }
    iter++

    // Two consecutive small subdiagonal elements let the step start at m > l.
    let p = 0
    let q = 0
    let r = 0
    let m = n - 2
    for (; m >= l; m--) {
      const z = H[m][m]
      const dx = x - z
      const dy = y - z
      p = (dx * dy - w) / H[m + 1][m] + H[m][m + 1]
      q = H[m + 1][m + 1] - z - dx - dy
      r = H[m + 2][m + 1]
      const s = Math.abs(p) + Math.abs(q) + Math.abs(r)
      p /= s
      q /= s
      r /= s
      if (m === l) break
      const beside = Math.abs(H[m - 1][m - 1]) + Math.abs(z) + Math.abs(H[m + 1][m + 1])
      if (Math.abs(H[m][m - 1]) * (Math.abs(q) + Math.abs(r)) < QR_EPS * Math.abs(p) * beside) break
    }
    for (let i = m + 2; i <= n; i++) {
      H[i][i - 2] = 0
      if (i > m + 2) H[i][i - 3] = 0
    }

    // Double QR step on rows l…n and columns m…n
    for (let k = m; k < n; k++) {
      const three = k !== n - 1 // the last reflector spans two rows
      let size = 1
      if (k !== m) {
        p = H[k][k - 1]
        q = H[k + 1][k - 1]
        r = three ? H[k + 2][k - 1] : 0
        size = Math.abs(p) + Math.abs(q) + Math.abs(r)
        if (size === 0) continue
        p /= size
        q /= size
        r /= size
      }
      const s = (p < 0 ? -1 : 1) * Math.sqrt(p * p + q * q + r * r)
      if (s === 0) continue
      if (k !== m) H[k][k - 1] = -s * size
      else if (l !== m) H[k][k - 1] = -H[k][k - 1]
      p += s
      const vx = p / s
      const vy = q / s
      const vz = r / s
      q /= p
      r /= p
      for (let j = k; j <= n; j++) {
        let f = H[k][j] + q * H[k + 1][j]
        if (three) {
          f += r * H[k + 2][j]
          H[k + 2][j] -= f * vz
        }
        H[k][j] -= f * vx
        H[k + 1][j] -= f * vy
      }
      for (let i = l; i <= Math.min(n, k + 3); i++) {
        let f = vx * H[i][k] + vy * H[i][k + 1]
        if (three) {
          f += vz * H[i][k + 2]
          H[i][k + 2] -= f * r
        }
        H[i][k] -= f
        H[i][k + 1] -= f * q
      }
    }
  }
  return real
}

// Right null vector of (M − λI) (10×10): smallest-eigenvalue eigenvector of BᵀB.
function nullVector(M, lambda) {
  const n = M.length
  const B = M.map((r, i) => r.map((v, j) => v - (i === j ? lambda : 0)))
  const BtB = Array.from({ length: n }, (_, i) => {
    const r = new Float64Array(n)
    for (let j = 0; j < n; j++) {
      let s = 0
      for (let k = 0; k < n; k++) s += B[k][i] * B[k][j]
      r[j] = s
    }
    return r
  })
  return jacobiEig(BtB).vectors[0]
}

/**
 * Essential matrices consistent with five normalised correspondences.
 * x1, x2: arrays of [x, y] (≥ 5; exactly the first five are used).
 * Returns up to 10 row-major 9-arrays (real solutions only).
 */
export function fivePoint(x1, x2) {
  // Epipolar constraint rows: coefficient of E_ij is x2_i · x1_j (homogeneous).
  const A = []
  for (let k = 0; k < 5; k++) {
    const [u1, v1] = x1[k],
      [u2, v2] = x2[k]
    A.push([u2 * u1, u2 * v1, u2, v2 * u1, v2 * v1, v2, u1, v1, 1])
  }
  const AtA = Array.from({ length: 9 }, (_, i) =>
    Array.from({ length: 9 }, (_, j) => {
      let s = 0
      for (let k = 0; k < 5; k++) s += A[k][i] * A[k][j]
      return s
    }),
  )
  const ns = jacobiEig(AtA).vectors.slice(0, 4) // X, Y, Z, W
  // E entries as linear polynomials x·X + y·Y + z·Z + W.
  const iX = MONO_INDEX.get(monoKey(1, 0, 0)),
    iY = MONO_INDEX.get(monoKey(0, 1, 0))
  const iZ = MONO_INDEX.get(monoKey(0, 0, 1)),
    i1 = MONO_INDEX.get(monoKey(0, 0, 0))
  const E = Array.from({ length: 3 }, (_, r) =>
    Array.from({ length: 3 }, (_, c) => {
      const p = new Float64Array(20)
      p[iX] = ns[0][3 * r + c]
      p[iY] = ns[1][3 * r + c]
      p[iZ] = ns[2][3 * r + c]
      p[i1] = ns[3][3 * r + c]
      return p
    }),
  )
  // Constraints: det(E) = 0 and 2 E Eᵀ E − tr(E Eᵀ) E = 0.
  const eqs = []
  const det = polyAdd(
    polyAdd(
      polyMul(E[0][0], polyAdd(polyMul(E[1][1], E[2][2]), polyMul(E[1][2], E[2][1]), -1)),
      polyMul(E[0][1], polyAdd(polyMul(E[1][0], E[2][2]), polyMul(E[1][2], E[2][0]), -1)),
      -1,
    ),
    polyMul(E[0][2], polyAdd(polyMul(E[1][0], E[2][1]), polyMul(E[1][1], E[2][0]), -1)),
  )
  eqs.push(det)
  const EEt = Array.from({ length: 3 }, (_, r) =>
    Array.from({ length: 3 }, (_, c) => {
      let p = polyMul(E[r][0], E[c][0])
      p = polyAdd(p, polyMul(E[r][1], E[c][1]))
      return polyAdd(p, polyMul(E[r][2], E[c][2]))
    }),
  )
  const tr = polyAdd(polyAdd(EEt[0][0], EEt[1][1]), EEt[2][2])
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      let p = polyMul(EEt[r][0], E[0][c])
      p = polyAdd(p, polyMul(EEt[r][1], E[1][c]))
      p = polyAdd(p, polyMul(EEt[r][2], E[2][c]))
      eqs.push(polyAdd(polyScale(p, 2), polyMul(tr, E[r][c]), -1))
    }
  }
  // Gauss–Jordan on the 10×20 system: each cubic monomial in terms of the basis.
  const M = eqs.map((e) => Float64Array.from(e))
  for (let col = 0; col < 10; col++) {
    let piv = col
    for (let r = col + 1; r < 10; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r
    if (Math.abs(M[piv][col]) < 1e-14) return []
    ;[M[col], M[piv]] = [M[piv], M[col]]
    const d = M[col][col]
    for (let j = col; j < 20; j++) M[col][j] /= d
    for (let r = 0; r < 10; r++) {
      if (r === col || M[r][col] === 0) continue
      const f = M[r][col]
      for (let j = col; j < 20; j++) M[r][j] -= f * M[col][j]
    }
  }
  // Action matrix of multiplication by x on the basis (row i: x·b_i in the basis).
  const act = BASIS.map(([a, b, c]) => {
    const row = new Float64Array(10)
    const k = MONO_INDEX.get(monoKey(a + 1, b, c))
    if (k >= 10) row[k - 10] = 1
    else for (let j = 0; j < 10; j++) row[j] = -M[k][10 + j]
    return row
  })
  const out = []
  const bx = MONO_INDEX.get(monoKey(1, 0, 0)) - 10,
    by = MONO_INDEX.get(monoKey(0, 1, 0)) - 10
  const bz = MONO_INDEX.get(monoKey(0, 0, 1)) - 10,
    b1 = MONO_INDEX.get(monoKey(0, 0, 0)) - 10
  let lambdas
  try {
    lambdas = realEigenvalues(act.map((r) => Array.from(r)))
  } catch {
    return []
  }
  for (const lam of lambdas) {
    const v = nullVector(
      act.map((r) => Array.from(r)),
      lam,
    )
    if (Math.abs(v[b1]) < 1e-12) continue
    const [x, y, z] = polishRoot(eqs, v[bx] / v[b1], v[by] / v[b1], v[bz] / v[b1])
    const e = new Array(9)
    for (let i = 0; i < 9; i++) e[i] = x * ns[0][i] + y * ns[1][i] + z * ns[2][i] + ns[3][i]
    const nrm = Math.hypot(...e)
    if (!(nrm > 0) || !Number.isFinite(nrm)) continue
    out.push(e.map((w) => w / nrm))
  }
  return out
}

/** Squared Sampson distance of one normalised correspondence to E. */
export function sampsonSq(E, p1, p2) {
  const [x1, y1] = p1,
    [x2, y2] = p2
  const Ex1 = [E[0] * x1 + E[1] * y1 + E[2], E[3] * x1 + E[4] * y1 + E[5], E[6] * x1 + E[7] * y1 + E[8]]
  const Etx2 = [E[0] * x2 + E[3] * y2 + E[6], E[1] * x2 + E[4] * y2 + E[7], E[2] * x2 + E[5] * y2 + E[8]]
  const r = x2 * Ex1[0] + y2 * Ex1[1] + Ex1[2]
  const d = Ex1[0] * Ex1[0] + Ex1[1] * Ex1[1] + Etx2[0] * Etx2[0] + Etx2[1] * Etx2[1]
  return d > 0 ? (r * r) / d : Infinity
}

/**
 * RANSAC over the five-point solver. x1, x2: normalised [x, y] correspondences.
 * `thresh`: Sampson inlier threshold in normalised units (pixels / focal).
 * Deterministic (LCG seeded by the input size) so runs reproduce.
 * Returns { E, inliers (Uint8Array), count, alternatives } or null.
 *
 * `alternatives`: the distinct models (up to sign) that scored within `altFrac` of the
 * best, best first. Over a plane the calibrated problem has TWO exact solutions (the
 * "twin": camera moving along the plane normal instead of across it), and their
 * inlier counts differ by noise — which one RANSAC returns is a coin flip. Casa Grande
 * 1978: one seed took the twin, the whole block registered onto it at 0.75 px, and
 * no similarity could fit the GCPs (9 km). The caller disambiguates (initPair.js);
 * `minIters` keeps the adaptive stop from ending before both twins were sampled.
 */
export function ransacEssential(
  x1,
  x2,
  { thresh = 1e-3, maxIters = 400, minIters = 64, confidence = 0.999, altFrac = 0.9, maxAlternatives = 4 } = {},
) {
  const n = Math.min(x1.length, x2.length)
  if (n < 5) return null
  const t2 = thresh * thresh
  let seed = (0x2545f491 ^ n) >>> 0
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  let bestCount = 0,
    iters = maxIters
  const top = [] // { E, count }, distinct up to sign, best first
  const same = (a, b) => Math.abs(a.reduce((acc, v, i) => acc + v * b[i], 0)) > 0.999
  const note = (E, c) => {
    const j = top.findIndex((t) => same(t.E, E))
    if (j >= 0) {
      if (c > top[j].count) top[j] = { E, count: c }
    } else top.push({ E, count: c })
    top.sort((a, b) => b.count - a.count)
    if (top.length > maxAlternatives * 2) top.length = maxAlternatives * 2
  }
  const s1 = new Array(5),
    s2 = new Array(5)
  for (let it = 0; it < iters; it++) {
    const idx = new Set()
    while (idx.size < 5) idx.add(Math.floor(rnd() * n))
    let k = 0
    for (const i of idx) {
      s1[k] = x1[i]
      s2[k] = x2[i]
      k++
    }
    for (const E of fivePoint(s1, s2)) {
      let c = 0
      for (let i = 0; i < n; i++) if (sampsonSq(E, x1[i], x2[i]) <= t2) c++
      if (c >= altFrac * bestCount) note(E, c)
      if (c > bestCount) {
        bestCount = c
        const w = c / n
        const need = Math.log(1 - confidence) / Math.log(Math.max(1e-12, 1 - w ** 5))
        // Never stop before minIters: at a 97 % inlier ratio the adaptive bound is ~3
        // samples, and the planar twin's partner may not be among their roots (Casa
        // Grande pair 48–49: only the twin was found, 74° off the true baseline).
        iters = Math.min(maxIters, Math.max(it + 1, minIters, Math.ceil(need)))
      }
    }
  }
  if (!top.length) return null
  const best = top[0].E
  const inliers = new Uint8Array(n)
  for (let i = 0; i < n; i++) inliers[i] = sampsonSq(best, x1[i], x2[i]) <= t2 ? 1 : 0
  const alternatives = top.filter((t) => t.count >= altFrac * bestCount).slice(0, maxAlternatives)
  return { E: best, inliers, count: bestCount, alternatives }
}
