// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

use wasm_bindgen::prelude::*;

mod magsac;
use magsac::{magsac, Model};

// ─── Descriptor matching ──────────────────────────────────────────────────────

// Nearest-neighbour matching via the GEMM identity. The brute-force NN scan over
// every descriptor pair is the matcher's hot loop; expressing the squared-L2
// distance as
//     ‖a − b‖² = ‖a‖² + ‖b‖² − 2·(a·b)
// turns it into precomputed row norms plus a dot product. The dot is a branch-free
// multiply-add (no per-candidate early-exit test to mispredict), so it vectorises
// fully and register-blocks: four queries are matched against each database row at
// once, reusing that row's SIMD load across all four. Row norms are computed once.
// `dim` is the descriptor width — 128 (SIFT) / 256 (SuperPoint), both multiples of
// 4 so the f32x4 loop covers them; a non-multiple tail is handled scalar.
//
// The distance search runs in "s-space": s(a,b) = ‖b‖² − 2·(a·b), dropping the
// query norm ‖a‖² (a per-query constant that can't change which database row is
// nearest). ‖a‖² is added back only when materialising the true squared distance
// for the ratio test and the reported distance. Because this is a difference of
// larger magnitudes rather than a direct diff-square, it can round differently
// (and go slightly negative for near-identical rows — clamped to 0); as before,
// that only perturbs borderline ratio-test ties, which RANSAC then re-filters.
//
// Cross-check needs B→A as well; it is read off the SAME dot matrix (column-wise
// top-2) rather than a second scan, so cross-checking costs one matrix, not two.

const BQ: usize = 4; // queries matched per database-row load (register blocking)

// ‖row‖² for each of `n` descriptor rows.
fn descriptor_norms(desc: &[f32], n: usize, dim: usize) -> Vec<f32> {
    let mut norms = vec![0.0f32; n];
    for (i, norm) in norms.iter_mut().enumerate() {
        let row = &desc[i * dim..(i + 1) * dim];
        *norm = row.iter().map(|&x| x * x).sum();
    }
    norms
}

#[cfg(target_feature = "simd128")]
#[inline]
fn hsum(v: core::arch::wasm32::v128) -> f32 {
    use core::arch::wasm32::*;
    f32x4_extract_lane::<0>(v) + f32x4_extract_lane::<1>(v)
        + f32x4_extract_lane::<2>(v) + f32x4_extract_lane::<3>(v)
}

// Fill `out[0..bq]` (bq ≤ BQ) with the dot products of each query row against `b`.
// SIMD path: the bq==BQ case reuses each `b` load across four accumulators.
#[cfg(target_feature = "simd128")]
fn dots_tile(qs: &[&[f32]], b: &[f32], dim: usize, out: &mut [f32]) {
    use core::arch::wasm32::*;
    let blocks = dim - dim % 4;
    // SAFETY: every `qs[t]` and `b` is a `dim`-float row; v128 loads stay within
    // `blocks` (≤ dim) and are unaligned-safe on wasm.
    if qs.len() == BQ {
        let (mut a0, mut a1, mut a2, mut a3) =
            (f32x4_splat(0.0), f32x4_splat(0.0), f32x4_splat(0.0), f32x4_splat(0.0));
        unsafe {
            let pb = b.as_ptr();
            let (p0, p1, p2, p3) =
                (qs[0].as_ptr(), qs[1].as_ptr(), qs[2].as_ptr(), qs[3].as_ptr());
            let mut k = 0usize;
            while k < blocks {
                let bv = v128_load(pb.add(k) as *const v128);
                a0 = f32x4_add(a0, f32x4_mul(v128_load(p0.add(k) as *const v128), bv));
                a1 = f32x4_add(a1, f32x4_mul(v128_load(p1.add(k) as *const v128), bv));
                a2 = f32x4_add(a2, f32x4_mul(v128_load(p2.add(k) as *const v128), bv));
                a3 = f32x4_add(a3, f32x4_mul(v128_load(p3.add(k) as *const v128), bv));
                k += 4;
            }
            out[0] = hsum(a0); out[1] = hsum(a1); out[2] = hsum(a2); out[3] = hsum(a3);
            while k < dim {
                let bk = b[k];
                out[0] += qs[0][k] * bk; out[1] += qs[1][k] * bk;
                out[2] += qs[2][k] * bk; out[3] += qs[3][k] * bk;
                k += 1;
            }
        }
        return;
    }
    // Remainder tile (1..BQ-1 queries): one branch-free SIMD dot each.
    for (t, &q) in qs.iter().enumerate() {
        let mut acc = f32x4_splat(0.0);
        unsafe {
            let (pq, pb) = (q.as_ptr(), b.as_ptr());
            let mut k = 0usize;
            while k < blocks {
                acc = f32x4_add(
                    acc,
                    f32x4_mul(v128_load(pq.add(k) as *const v128), v128_load(pb.add(k) as *const v128)),
                );
                k += 4;
            }
            let mut s = hsum(acc);
            while k < dim { s += q[k] * b[k]; k += 1; }
            out[t] = s;
        }
    }
}

// Scalar fallback (native `cargo test`/`cargo check`; no simd128 feature). Same
// math and tiling as the SIMD path, so the search/ratio logic is exercised here.
#[cfg(not(target_feature = "simd128"))]
fn dots_tile(qs: &[&[f32]], b: &[f32], dim: usize, out: &mut [f32]) {
    for (t, &q) in qs.iter().enumerate() {
        let mut s = 0.0f32;
        for k in 0..dim {
            s += q[k] * b[k];
        }
        out[t] = s;
    }
}

// Best/second nearest neighbour per query, in s-space. Updated in visiting order
// with a strict `<`, so on an exact tie the earliest-visited (lowest) index wins and
// `s2` keeps the duplicate value — the GPU backend's merge (core/features/nnSelect.js
// `mergeTop2`) reproduces exactly this rule.
struct Nn2 {
    best: Vec<usize>,
    s1: Vec<f32>,
    s2: Vec<f32>,
}

impl Nn2 {
    fn new(n: usize) -> Self {
        Self { best: vec![0usize; n], s1: vec![f32::MAX; n], s2: vec![f32::MAX; n] }
    }

    #[inline]
    fn offer(&mut self, q: usize, s: f32, idx: usize) {
        if s < self.s1[q] {
            self.s2[q] = self.s1[q];
            self.s1[q] = s;
            self.best[q] = idx;
        } else if s < self.s2[q] {
            self.s2[q] = s;
        }
    }

    // Ratio-test survivors: (dist, ok) per query, with the query norm folded back in
    // to recover true squared distances for the comparison.
    fn ratio(&self, norms_q: &[f32], ratio_sq: f32) -> (Vec<f32>, Vec<bool>) {
        let n = self.best.len();
        let mut ok = vec![false; n];
        let mut dist = vec![0.0f32; n];
        for i in 0..n {
            let d1 = (norms_q[i] + self.s1[i]).max(0.0);
            let d2 = (norms_q[i] + self.s2[i]).max(0.0);
            if d1 < ratio_sq * d2 {
                ok[i] = true;
                dist[i] = d1.sqrt();
            }
        }
        (dist, ok)
    }
}

// Best/second NN of every A row against B (s = ‖b‖² − 2·a·b) and — when `cols` —
// of every B row against A (s = ‖a‖² − 2·a·b), from ONE pass over the dot matrix
// A·Bᵀ. A rows are register-blocked in tiles of BQ; each tile streams B once.
//
// The column side is bit-identical to running the scan again with the roles swapped
// (the old two-pass cross-check, kept as `two_pass_reference` in the tests): every
// dot kernel accumulates per lane in k order and IEEE multiply commutes, so
// dot(a,b) == dot(b,a) exactly; and for a fixed column the A rows arrive in
// ascending order, so the strict-`<` tie rule picks the same index.
fn nn2_rows_cols(
    a: &[f32],
    n_a: usize,
    b: &[f32],
    n_b: usize,
    dim: usize,
    norms_a: &[f32],
    norms_b: &[f32],
    cols: bool,
) -> (Nn2, Option<Nn2>) {
    let mut rows = Nn2::new(n_a);
    let mut colnn = if cols { Some(Nn2::new(n_b)) } else { None };
    let mut dots = [0.0f32; BQ];
    let mut qrefs: Vec<&[f32]> = Vec::with_capacity(BQ);

    let mut q0 = 0usize;
    while q0 < n_a {
        let bq = BQ.min(n_a - q0);
        qrefs.clear();
        for t in 0..bq {
            qrefs.push(&a[(q0 + t) * dim..(q0 + t + 1) * dim]);
        }
        for j in 0..n_b {
            let brow = &b[j * dim..(j + 1) * dim];
            dots_tile(&qrefs, brow, dim, &mut dots[..bq]);
            let nb = norms_b[j];
            for t in 0..bq {
                rows.offer(q0 + t, nb - 2.0 * dots[t], j);
            }
            if let Some(c) = colnn.as_mut() {
                for t in 0..bq {
                    let qi = q0 + t;
                    c.offer(j, norms_a[qi] - 2.0 * dots[t], qi);
                }
            }
        }
        q0 += bq;
    }
    (rows, colnn)
}

/// Match descriptors using Lowe's ratio test.
///
/// `desc_a` / `desc_b`: flat `Float32Array`s — one row of `dim` floats per keypoint
/// (`dim` = 128 for SIFT, 256 for SuperPoint). Returns flat `[idx_a, idx_b, dist,
/// ...]` triples as a `Float32Array`. `cross_check = true` requires mutual
/// nearest-neighbour consistency.
#[wasm_bindgen]
pub fn match_descriptors(
    desc_a: &[f32],
    desc_b: &[f32],
    dim: usize,
    ratio_threshold: f32,
    cross_check: bool,
) -> Vec<f32> {
    if dim == 0 {
        return vec![];
    }
    let n_a = desc_a.len() / dim;
    let n_b = desc_b.len() / dim;
    if n_a == 0 || n_b == 0 {
        return vec![];
    }
    let ratio_sq = ratio_threshold * ratio_threshold;
    let norms_a = descriptor_norms(desc_a, n_a, dim);
    let norms_b = descriptor_norms(desc_b, n_b, dim);

    // A → B rows, plus B → A columns from the same dot matrix when cross-checking.
    let (rows, cols) = nn2_rows_cols(desc_a, n_a, desc_b, n_b, dim, &norms_a, &norms_b, cross_check);
    let (fwd_d, fwd_ok) = rows.ratio(&norms_a, ratio_sq);
    let fwd_j = &rows.best;

    let Some(cols) = cols else {
        let mut out = Vec::new();
        for i in 0..n_a {
            if fwd_ok[i] {
                out.push(i as f32);
                out.push(fwd_j[i] as f32);
                out.push(fwd_d[i]);
            }
        }
        return out;
    };

    // B → A (only the argmin + ratio verdict are needed for the mutual filter)
    let (_bwd_d, bwd_ok) = cols.ratio(&norms_b, ratio_sq);
    let bwd_i = &cols.best;

    // Mutual NN filter
    let mut out = Vec::new();
    for i in 0..n_a {
        if fwd_ok[i] {
            let j = fwd_j[i];
            if bwd_ok[j] && bwd_i[j] == i {
                out.push(i as f32);
                out.push(j as f32);
                out.push(fwd_d[i]);
            }
        }
    }
    out
}

// ─── Linear algebra (f64 for numerical stability) ────────────────────────────

type M3 = [[f64; 3]; 3];
type V3 = [f64; 3];

fn mat3_mul(a: M3, b: M3) -> M3 {
    let mut c = [[0.0f64; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            for k in 0..3 {
                c[i][j] += a[i][k] * b[k][j];
            }
        }
    }
    c
}

fn mat3_t(a: M3) -> M3 {
    let mut b = [[0.0f64; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            b[i][j] = a[j][i];
        }
    }
    b
}

fn mat3_v(a: &M3, v: V3) -> V3 {
    [
        a[0][0] * v[0] + a[0][1] * v[1] + a[0][2] * v[2],
        a[1][0] * v[0] + a[1][1] * v[1] + a[1][2] * v[2],
        a[2][0] * v[0] + a[2][1] * v[1] + a[2][2] * v[2],
    ]
}

fn dot3(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Jacobi symmetric eigendecomposition — generated for N=3 and N=9.
/// Modifies `a` in-place (becomes diagonal, eigenvalues on diagonal).
/// Returns eigenvector matrix V (column k = eigenvector for eigenvalue a[k][k]).
///
/// Convergence is judged RELATIVE to ‖A‖_F (rotation-invariant, so computed once).
/// The old absolute 1e-14 stop / 1e-15 skip never rotated an input that is small in
/// absolute terms (identity returned as the eigenvectors) and could not be reached
/// by a large one (AᵀA of a several-thousand-inlier refit), which then ran all 200
/// sweeps. At unit norm the relative test is the old one exactly.
const JACOBI_REL_TOL: f64 = 1e-14;

macro_rules! make_jacobi {
    ($name:ident, $n:expr) => {
        fn $name(a: &mut [[f64; $n]; $n]) -> [[f64; $n]; $n] {
            let mut v = [[0.0f64; $n]; $n];
            for i in 0..$n {
                v[i][i] = 1.0;
            }
            let mut frob = 0.0f64;
            for i in 0..$n {
                for j in 0..$n {
                    frob += a[i][j] * a[i][j];
                }
            }
            let tol = JACOBI_REL_TOL * frob.sqrt();
            if !(tol > 0.0) {
                return v; // zero or non-finite input
            }
            'sweep: for _ in 0..200 {
                let mut max_off = 0.0f64;
                for i in 0..$n {
                    for j in (i + 1)..$n {
                        let x = a[i][j].abs();
                        if x > max_off {
                            max_off = x;
                        }
                    }
                }
                if max_off <= tol {
                    break 'sweep;
                }
                for p in 0..$n {
                    for q in (p + 1)..$n {
                        let apq = a[p][q];
                        if apq.abs() <= 0.1 * tol {
                            continue;
                        }
                        let tau = (a[q][q] - a[p][p]) / (2.0 * apq);
                        let t = if tau >= 0.0 {
                            1.0 / (tau + (1.0 + tau * tau).sqrt())
                        } else {
                            -1.0 / (-tau + (1.0 + tau * tau).sqrt())
                        };
                        let c = 1.0 / (1.0 + t * t).sqrt();
                        let s = t * c;
                        a[p][p] -= t * apq;
                        a[q][q] += t * apq;
                        a[p][q] = 0.0;
                        a[q][p] = 0.0;
                        for r in 0..$n {
                            if r == p || r == q {
                                continue;
                            }
                            let arp = a[r][p];
                            let arq = a[r][q];
                            a[r][p] = c * arp - s * arq;
                            a[p][r] = a[r][p];
                            a[r][q] = s * arp + c * arq;
                            a[q][r] = a[r][q];
                        }
                        for r in 0..$n {
                            let vrp = v[r][p];
                            let vrq = v[r][q];
                            v[r][p] = c * vrp - s * vrq;
                            v[r][q] = s * vrp + c * vrq;
                        }
                    }
                }
            }
            v
        }
    };
}

make_jacobi!(jacobi_eig_3, 3);
make_jacobi!(jacobi_eig_9, 9);

/// Enforce rank-2 on a 3×3 matrix by zeroing the smallest singular value.
fn enforce_rank2(f: M3) -> M3 {
    let mut ftf = mat3_mul(mat3_t(f), f);
    let v3 = jacobi_eig_3(&mut ftf);
    let eig = [ftf[0][0], ftf[1][1], ftf[2][2]];

    // Sort indices descending by eigenvalue (bubble sort on 3 elements)
    let mut ord = [0usize, 1, 2];
    if eig[ord[0]] < eig[ord[1]] { ord.swap(0, 1); }
    if eig[ord[1]] < eig[ord[2]] { ord.swap(1, 2); }
    if eig[ord[0]] < eig[ord[1]] { ord.swap(0, 1); }

    // F_rank2 = sv_0 * u_0 * v_0^T + sv_1 * u_1 * v_1^T  (sv_2 := 0)
    let mut result = [[0.0f64; 3]; 3];
    for k in 0..2 {
        let sv = eig[ord[k]].max(0.0).sqrt();
        if sv < 1e-10 {
            continue;
        }
        let vk: V3 = [v3[0][ord[k]], v3[1][ord[k]], v3[2][ord[k]]];
        let u_raw = mat3_v(&f, vk);
        let uk: V3 = [u_raw[0] / sv, u_raw[1] / sv, u_raw[2] / sv];
        for i in 0..3 {
            for j in 0..3 {
                result[i][j] += sv * uk[i] * vk[j];
            }
        }
    }
    result
}

// ─── Fundamental matrix (8-point algorithm) ───────────────────────────────────

// Hartley normalization: translate to centroid, scale so avg distance = sqrt(2).
fn norm_matrix(pts: &[(f64, f64)]) -> M3 {
    let n = pts.len() as f64;
    let cx = pts.iter().map(|p| p.0).sum::<f64>() / n;
    let cy = pts.iter().map(|p| p.1).sum::<f64>() / n;
    let avg_d = pts
        .iter()
        .map(|p| {
            let dx = p.0 - cx;
            let dy = p.1 - cy;
            (dx * dx + dy * dy).sqrt()
        })
        .sum::<f64>()
        / n;
    let s = 2.0f64.sqrt() / avg_d.max(1e-10);
    [[s, 0.0, -s * cx], [0.0, s, -s * cy], [0.0, 0.0, 1.0]]
}

fn apply_t(t: &M3, p: (f64, f64)) -> (f64, f64) {
    (
        t[0][0] * p.0 + t[0][1] * p.1 + t[0][2],
        t[1][0] * p.0 + t[1][1] * p.1 + t[1][2],
    )
}

fn fundamental_8pt(pts_a: &[(f64, f64)], pts_b: &[(f64, f64)]) -> Option<M3> {
    fundamental_8pt_w(pts_a, pts_b, None)
}

// The 8-point algorithm with an optional weight per correspondence: minimises
// Σ wₖ·(x_bᵀ F x_a)² in the normalised frame (MAGSAC++'s IRLS step, magsac.rs).
// `None` is the plain fit, bit for bit: wₖ = 1.0 multiplies exactly.
pub(crate) fn fundamental_8pt_w(pts_a: &[(f64, f64)], pts_b: &[(f64, f64)], w: Option<&[f64]>) -> Option<M3> {
    let n = pts_a.len().min(pts_b.len());
    if n < 8 {
        return None;
    }
    let ta = norm_matrix(pts_a);
    let tb = norm_matrix(pts_b);

    // Build A^T * A where each row of A is [x2x1, x2y1, x2, y2x1, y2y1, y2, x1, y1, 1]
    let mut ata = [[0.0f64; 9]; 9];
    for k in 0..n {
        let (x1, y1) = apply_t(&ta, pts_a[k]);
        let (x2, y2) = apply_t(&tb, pts_b[k]);
        let row = [x2 * x1, x2 * y1, x2, y2 * x1, y2 * y1, y2, x1, y1, 1.0];
        let wk = w.map_or(1.0, |w| w[k]);
        for i in 0..9 {
            for j in 0..9 {
                ata[i][j] += wk * row[i] * row[j];
            }
        }
    }

    let v9 = jacobi_eig_9(&mut ata);

    // Null vector = eigenvector of A^T*A with smallest eigenvalue
    let mut min_col = 0;
    for i in 1..9 {
        if ata[i][i] < ata[min_col][min_col] {
            min_col = i;
        }
    }

    let mut f_hat: M3 = [[0.0; 3]; 3];
    for r in 0..3 {
        for c in 0..3 {
            f_hat[r][c] = v9[r * 3 + c][min_col];
        }
    }

    // Enforce rank-2, then denormalize: F = Tb^T * F_hat * Ta
    Some(mat3_mul(mat3_t(tb), mat3_mul(enforce_rank2(f_hat), ta)))
}

// Squared Sampson (symmetric epipolar) distance.
fn sampson_sq(f: &M3, pa: (f64, f64), pb: (f64, f64)) -> f64 {
    let x1: V3 = [pa.0, pa.1, 1.0];
    let x2: V3 = [pb.0, pb.1, 1.0];
    let fx1 = mat3_v(f, x1);
    let ftx2 = mat3_v(&mat3_t(*f), x2);
    let num = dot3(x2, fx1);
    let den = fx1[0] * fx1[0] + fx1[1] * fx1[1] + ftx2[0] * ftx2[0] + ftx2[1] * ftx2[1];
    if den < 1e-14 {
        return 1e18;
    }
    num * num / den
}

// ─── RANSAC ───────────────────────────────────────────────────────────────────

struct Xorshift {
    state: u32,
}

impl Xorshift {
    fn new(seed: u32) -> Self {
        Self { state: if seed == 0 { 0x9e3779b9 } else { seed } }
    }
    fn next(&mut self) -> u32 {
        let mut x = self.state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.state = x;
        x
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() as usize) % n
    }
}

fn sample8(rng: &mut Xorshift, n: usize) -> [usize; 8] {
    let mut s = [0usize; 8];
    let mut k = 0;
    while k < 8 {
        let idx = rng.below(n);
        if s[..k].iter().all(|&x| x != idx) {
            s[k] = idx;
            k += 1;
        }
    }
    s
}

fn sample4(rng: &mut Xorshift, n: usize) -> [usize; 4] {
    let mut s = [0usize; 4];
    let mut k = 0;
    while k < 4 {
        let idx = rng.below(n);
        if s[..k].iter().all(|&x| x != idx) {
            s[k] = idx;
            k += 1;
        }
    }
    s
}

// Adaptive RANSAC stopping rule: the number of iterations needed to draw at least
// one all-inlier minimal sample with probability `p`, given inlier ratio `w` and
// sample size `s`:  N = ln(1−p) / ln(1−w^s). Returns `usize::MAX` when `w` is too
// small to bound the count (keep iterating up to the caller's cap); `1` once a
// single sample is essentially certain to be clean (`w^s ≈ 1`). A good pair with
// a high inlier ratio collapses this to well under 100 iterations.
fn adaptive_iters(w: f64, s: u32, p: f64) -> usize {
    if w <= 0.0 {
        return usize::MAX;
    }
    let ws = w.powi(s as i32);
    if ws >= 1.0 {
        return 1;
    }
    let denom = (1.0 - ws).ln();
    if denom >= 0.0 {
        return usize::MAX;
    }
    let n = (1.0 - p).ln() / denom;
    if !n.is_finite() || n < 0.0 {
        return usize::MAX;
    }
    (n.ceil() as usize).max(1)
}

// RANSAC confidence for the adaptive stop (probability of having sampled a clean
// minimal set). 0.99 is the COLMAP/OpenCV default.
const RANSAC_CONFIDENCE: f64 = 0.99;

// PROSAC's T_N: the draws after which its sampling set holds every correspondence
// (the paper's 200,000). Most draws before that come from the best few dozen.
const PROSAC_T_N: usize = 200_000;
// PROSAC's stop looks at prefixes of at least this many points, after at least this
// many draws: with fewer, an early model on the very best matches stopped the run
// before local optimisation had grown it to the whole inlier set.
const PROSAC_MIN_PREFIX: usize = 20;
const PROSAC_MIN_DRAWS: usize = 100;
// A pair whose best model still explains no prefix beyond chance after this many draws
// has no geometry PROSAC can find: stop, as the 1,000-draw cap of uniform sampling
// did, rather than spend the whole cap on a pair that matched nothing real.
const PROSAC_GIVE_UP: usize = 1000;

// PROSAC (Chum & Matas 2005): with the correspondences ranked best first, the early
// samples are drawn from a small, growing set of the best ones, so a pair whose good
// matches are a minority still finds a clean 8-point sample in a few hundred draws.
// The set grows on the schedule T_n (the expected draws a uniform RANSAC spends on
// samples within the first n), reaching all n points after `t_n_max` draws, and from
// there it samples uniformly, as RANSAC does.
struct Prosac {
    order: Vec<usize>,
    n: usize,   // size of the current sampling set
    t_n: f64,   // T_n, the expected draws inside the first n
    t_n_prime: usize,
}

impl Prosac {
    const M: usize = 8;
    fn new(order: Vec<usize>, t_n_max: usize) -> Self {
        let total = order.len();
        // T_m = T_N · Π_{i<m} (m − i)/(N − i), the draws a uniform sampler of T_N
        // draws spends on samples within the best m.
        let mut t_n = t_n_max as f64;
        for i in 0..Self::M {
            t_n *= (Self::M - i) as f64 / (total - i) as f64;
        }
        Prosac { order, n: Self::M, t_n, t_n_prime: 1 }
    }
    fn sample(&mut self, rng: &mut Xorshift, t: usize) -> [usize; 8] {
        let total = self.order.len();
        if t >= self.t_n_prime && self.n < total {
            // T_{n+1} = T_n · (n + 1)/(n + 1 − m)
            let next = self.t_n * (self.n + 1) as f64 / (self.n + 1 - Self::M) as f64;
            self.t_n_prime += (next - self.t_n).ceil().max(1.0) as usize;
            self.t_n = next;
            self.n += 1;
        }
        let local = if self.t_n_prime < t || self.n >= total {
            // Past the schedule (or the whole set): uniform within the first n.
            sample8(rng, self.n)
        } else {
            // The n-th best point and 7 from the n − 1 better ones.
            let mut s = sample8(rng, self.n - 1);
            s[7] = self.n - 1;
            s
        };
        local.map(|i| self.order[i])
    }

    // PROSAC's stop (maximality under non-randomness): for each prefix n* of the order,
    // the inliers I_{n*} the best model has among the n* best points. A prefix whose
    // count no wrong model would reach by chance (I ≥ I_min(n*), from the chance β that
    // an unrelated point falls within the threshold of a wrong model) gives the draws
    // k(n*) after which a better model within it would have been found with confidence
    // `RANSAC_CONFIDENCE`; the run may stop at the smallest such k.
    fn stop_after(&self, mask: &[bool], beta: f64) -> usize {
        let m = Self::M as f64;
        let mut best = usize::MAX;
        let mut inl = 0usize;
        for (k, &i) in self.order.iter().enumerate() {
            if mask[i] { inl += 1; }
            let n = k + 1;
            // A handful of points that agree says little about the rest: judge prefixes
            // of at least PROSAC_MIN_PREFIX (all of them on a smaller pair).
            if n < PROSAC_MIN_PREFIX.min(self.order.len()) { continue; }
            let free = (n - Self::M) as f64;
            // Normal approximation of the binomial tail at ψ ≈ 1 % (χ = 2.33).
            let i_min = m + beta * free + 2.33 * (beta * (1.0 - beta) * free).sqrt();
            if (inl as f64) < i_min { continue; }
            best = best.min(adaptive_iters(inl as f64 / n as f64, 8, RANSAC_CONFIDENCE));
        }
        best
    }
}

// The chance that an unrelated point falls within `thresh` of a wrong epipolar line: the
// band's area (2·thresh wide, the image's diagonal long) over the image's area, the
// image taken as the second view's points' bounding box.
fn chance_inlier(pb: &[(f64, f64)], thresh_sq: f64) -> f64 {
    let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for &(x, y) in pb {
        x0 = x0.min(x); y0 = y0.min(y); x1 = x1.max(x); y1 = y1.max(y);
    }
    let (w, h) = ((x1 - x0).max(1.0), (y1 - y0).max(1.0));
    (2.0 * thresh_sq.sqrt() * w.hypot(h) / (w * h)).clamp(1e-4, 0.5)
}

// `order`: the correspondences best first (a ratio-test score, or the matcher's
// confidence), for PROSAC sampling; empty ⇒ uniform sampling.
fn ransac_fundamental(
    pa: &[(f64, f64)],
    pb: &[(f64, f64)],
    thresh_sq: f64,
    max_iters: usize,
) -> Option<(M3, Vec<bool>, usize)> {
    ransac_fundamental_ordered(pa, pb, thresh_sq, max_iters, &[])
}

fn ransac_fundamental_ordered(
    pa: &[(f64, f64)],
    pb: &[(f64, f64)],
    thresh_sq: f64,
    max_iters: usize,
    order: &[u32],
) -> Option<(M3, Vec<bool>, usize)> {
    let n = pa.len().min(pb.len());
    if n < 8 {
        return None;
    }
    let mut rng = Xorshift::new(n as u32 * 1031 + 7);
    let mut best_count = 0usize;
    let mut best_mask = vec![false; n];
    let mut best_f: Option<M3> = None;
    // A valid permutation of 0..n, or uniform sampling.
    let mut prosac = {
        let mut seen = vec![false; n];
        let ok = order.len() == n
            && order.iter().all(|&i| (i as usize) < n && !std::mem::replace(&mut seen[i as usize], true));
        ok.then(|| Prosac::new(order.iter().map(|&i| i as usize).collect(), PROSAC_T_N))
    };
    let beta = if prosac.is_some() { chance_inlier(&pb[..n], thresh_sq) } else { 0.0 };

    // Adaptive termination: `limit` starts at the cap and shrinks as the best inlier
    // ratio improves. Monotone (best_count only grows), so recompute on each new best.
    let mut limit = max_iters;
    let mut iters = 0usize;
    let mut beyond_chance = false;
    while iters < limit {
        if prosac.is_some() && !beyond_chance && iters >= PROSAC_GIVE_UP { break; }
        iters += 1;
        let idx = match prosac.as_mut() {
            Some(p) => p.sample(&mut rng, iters),
            None => sample8(&mut rng, n),
        };
        let sub_a: Vec<_> = idx.iter().map(|&i| pa[i]).collect();
        let sub_b: Vec<_> = idx.iter().map(|&i| pb[i]).collect();
        let Some(f) = fundamental_8pt(&sub_a, &sub_b) else { continue };

        let (mask, count) = inliers_f(&f, pa, pb, thresh_sq);
        if count > best_count {
            let (f, mask, count) = local_optimize_f(pa, pb, thresh_sq, f, mask, count);
            best_count = count;
            best_mask = mask;
            best_f = Some(f);
            let w = best_count as f64 / n as f64;
            let stop = match prosac.as_ref() {
                Some(p) => {
                    // Beyond chance over the whole set, judged strictly (4β, χ = 3): a
                    // model fitted to 8 random points often clears a lax test on some
                    // prefix, and the give-up must not wait on those.
                    let free = (n - 8) as f64;
                    let b4 = (4.0 * beta).min(0.5);
                    beyond_chance |= best_count as f64 >= 8.0 + b4 * free + 3.0 * (b4 * (1.0 - b4) * free).sqrt();
                    // PROSAC's own stop waits for PROSAC_MIN_DRAWS; uniform RANSAC's rule
                    // still ends a clean pair at once (a handful of draws at w ≈ 0.9).
                    adaptive_iters(w, 8, RANSAC_CONFIDENCE).min(p.stop_after(&best_mask, beta).max(PROSAC_MIN_DRAWS))
                }
                None => adaptive_iters(w, 8, RANSAC_CONFIDENCE),
            };
            limit = max_iters.min(stop);
        }
    }

    if best_count < 8 {
        return None;
    }
    Some((best_f?, best_mask, iters))
}

fn inliers_f(f: &M3, pa: &[(f64, f64)], pb: &[(f64, f64)], thresh_sq: f64) -> (Vec<bool>, usize) {
    let n = pa.len().min(pb.len());
    let mut mask = vec![false; n];
    let mut count = 0;
    for i in 0..n {
        if sampson_sq(f, pa[i], pb[i]) < thresh_sq {
            mask[i] = true;
            count += 1;
        }
    }
    (mask, count)
}

// Refit rounds per new RANSAC best (stop earlier once the inlier set is stable).
const LO_ROUNDS: usize = 4;

// Local optimisation of a new RANSAC best (the simple LO-RANSAC step): refit F by
// the 8-point algorithm on the current inliers, recount, and repeat while the set
// changes. A refit is ACCEPTED ONLY IF IT KEEPS AT LEAST AS MANY INLIERS. The code
// this replaces refitted once after the loop and returned that model whatever its
// count: the algebraic fit weights every inlier alike, so borderline points can
// tilt it until it explains fewer points than the minimal sample it came from.
// Running it on each new best (not only at the end) also lets the adaptive stop
// see the polished inlier ratio.
fn local_optimize_f(
    pa: &[(f64, f64)],
    pb: &[(f64, f64)],
    thresh_sq: f64,
    f: M3,
    mask: Vec<bool>,
    count: usize,
) -> (M3, Vec<bool>, usize) {
    let (mut f, mut mask, mut count) = (f, mask, count);
    for _ in 0..LO_ROUNDS {
        if count < 8 {
            break;
        }
        let sa: Vec<_> = mask.iter().zip(pa).filter(|(m, _)| **m).map(|(_, p)| *p).collect();
        let sb: Vec<_> = mask.iter().zip(pb).filter(|(m, _)| **m).map(|(_, p)| *p).collect();
        let Some(f_ref) = fundamental_8pt(&sa, &sb) else { break };
        let (m_ref, c_ref) = inliers_f(&f_ref, pa, pb, thresh_sq);
        if c_ref < count {
            break;
        }
        let stable = m_ref == mask;
        f = f_ref;
        mask = m_ref;
        count = c_ref;
        if stable {
            break;
        }
    }
    (f, mask, count)
}

// ─── Homography (4-point DLT + RANSAC) — H-vs-F degeneracy test ────────────────
// A homography explains a pair whose scene is planar or whose motion is a pure
// rotation. When H captures nearly as many inliers as F, the pair is degenerate
// for triangulation (a near-planar building façade, a spin-in-place). The ratio
// H_inliers / F_inliers is the signal COLMAP uses to down-rank such pairs as SfM
// seeds; we compute it here and let the store/reconstruction flag the pair.

// Inverse of a Hartley normalization matrix [[s,0,-s·cx],[0,s,-s·cy],[0,0,1]].
fn inv_norm_matrix(t: &M3) -> M3 {
    let s = t[0][0];
    let cx = -t[0][2] / s;
    let cy = -t[1][2] / s;
    [[1.0 / s, 0.0, cx], [0.0, 1.0 / s, cy], [0.0, 0.0, 1.0]]
}

// Homography H mapping pts_a → pts_b via the normalized DLT (2 rows/correspondence,
// null vector of AᵀA, then denormalized H = Tb⁻¹·Ĥ·Ta). Returns None if < 4 points.
fn homography_dlt(pts_a: &[(f64, f64)], pts_b: &[(f64, f64)]) -> Option<M3> {
    homography_dlt_w(pts_a, pts_b, None)
}

// The DLT with an optional weight per correspondence (both of its rows), as
// `fundamental_8pt_w`. `None` is the plain fit, bit for bit.
pub(crate) fn homography_dlt_w(pts_a: &[(f64, f64)], pts_b: &[(f64, f64)], w: Option<&[f64]>) -> Option<M3> {
    let n = pts_a.len().min(pts_b.len());
    if n < 4 {
        return None;
    }
    let ta = norm_matrix(pts_a);
    let tb = norm_matrix(pts_b);

    let mut ata = [[0.0f64; 9]; 9];
    for k in 0..n {
        let (x, y) = apply_t(&ta, pts_a[k]);
        let (xp, yp) = apply_t(&tb, pts_b[k]);
        let row1 = [-x, -y, -1.0, 0.0, 0.0, 0.0, xp * x, xp * y, xp];
        let row2 = [0.0, 0.0, 0.0, -x, -y, -1.0, yp * x, yp * y, yp];
        let wk = w.map_or(1.0, |w| w[k]);
        for i in 0..9 {
            for j in 0..9 {
                ata[i][j] += wk * (row1[i] * row1[j] + row2[i] * row2[j]);
            }
        }
    }

    let v9 = jacobi_eig_9(&mut ata);
    let mut min_col = 0;
    for i in 1..9 {
        if ata[i][i] < ata[min_col][min_col] {
            min_col = i;
        }
    }
    let mut h_hat: M3 = [[0.0; 3]; 3];
    for r in 0..3 {
        for c in 0..3 {
            h_hat[r][c] = v9[r * 3 + c][min_col];
        }
    }
    Some(mat3_mul(inv_norm_matrix(&tb), mat3_mul(h_hat, ta)))
}

// Forward transfer squared error ‖(H·pa)_xy − pb‖² in pixel space — directly
// comparable to the Sampson threshold used for F inliers.
fn transfer_sq(h: &M3, pa: (f64, f64), pb: (f64, f64)) -> f64 {
    let hp = mat3_v(h, [pa.0, pa.1, 1.0]);
    if hp[2].abs() < 1e-12 {
        return 1e18;
    }
    let dx = hp[0] / hp[2] - pb.0;
    let dy = hp[1] / hp[2] - pb.1;
    dx * dx + dy * dy
}

// The homography's squared gate against F's (see ransac_homography).
const H_GATE_FACTOR: f64 = 3.0;

// RANSAC homography; returns the best inlier count (the model itself is unused
// downstream — only the count feeds the H-vs-F degeneracy ratio).
fn ransac_homography(pa: &[(f64, f64)], pb: &[(f64, f64)], thresh_sq: f64, max_iters: usize) -> usize {
    let n = pa.len().min(pb.len());
    if n < 4 {
        return 0;
    }
    let mut rng = Xorshift::new(n as u32 * 2657 + 13);
    let mut best_count = 0usize;
    // Same adaptive stop as F-RANSAC, with the 4-point minimal-sample size.
    let mut limit = max_iters;
    let mut iters = 0usize;
    while iters < limit {
        iters += 1;
        let idx = sample4(&mut rng, n);
        let sub_a: Vec<_> = idx.iter().map(|&i| pa[i]).collect();
        let sub_b: Vec<_> = idx.iter().map(|&i| pb[i]).collect();
        let Some(h) = homography_dlt(&sub_a, &sub_b) else { continue };
        let mut count = 0;
        for i in 0..n {
            // The one-sided transfer error carries both points' noise (variance ×2) in
            // two dimensions, the Sampson distance F is gated by one: equal 95 % points
            // take 2 × 5.99/3.84 ≈ 3 on the squared threshold. At F's own threshold a
            // truly planar pair read H/F ≈ 0.63 at 1 px noise, below the 0.8 flag.
            if transfer_sq(&h, pa[i], pb[i]) < H_GATE_FACTOR * thresh_sq {
                count += 1;
            }
        }
        if count > best_count {
            // Local optimisation, as F gets (local_optimize_f): refit H on its inliers
            // while that keeps more. Without it a clean pair stopped after a few draws
            // with an H fitted to four noisy points, and under-read its planarity.
            let mut h_best = h;
            for _ in 0..LO_ROUNDS {
                let (ia, ib): (Vec<_>, Vec<_>) = (0..n)
                    .filter(|&i| transfer_sq(&h_best, pa[i], pb[i]) < H_GATE_FACTOR * thresh_sq)
                    .map(|i| (pa[i], pb[i]))
                    .unzip();
                let Some(h2) = homography_dlt(&ia, &ib) else { break };
                let c2 = (0..n).filter(|&i| transfer_sq(&h2, pa[i], pb[i]) < H_GATE_FACTOR * thresh_sq).count();
                if c2 <= count { break; }
                count = c2;
                h_best = h2;
            }
            best_count = count;
            let w = best_count as f64 / n as f64;
            limit = max_iters.min(adaptive_iters(w, 4, RANSAC_CONFIDENCE));
        }
    }
    best_count
}

// ─── Exported WASM API ────────────────────────────────────────────────────────

/// RANSAC fundamental matrix estimation on a set of putative matches.
///
/// `pts_a` / `pts_b`: flat `[x0, y0, x1, y1, ...]` pixel coordinates.
/// Returns `[F00..F22, inlier_0, inlier_1, ...]` — first 9 values are the fundamental
/// matrix (row-major, f32), the rest are 1.0/0.0 inlier flags.
/// Returns empty if < 8 correspondences or RANSAC finds no valid solution.
#[wasm_bindgen]
pub fn verify_matches(
    pts_a: &[f32],
    pts_b: &[f32],
    ransac_thresh_px: f32,
    max_iters: u32,
) -> Vec<f32> {
    let n = pts_a.len() / 2;
    if n != pts_b.len() / 2 || n < 8 {
        return vec![];
    }
    let pa: Vec<(f64, f64)> =
        (0..n).map(|i| (pts_a[i * 2] as f64, pts_a[i * 2 + 1] as f64)).collect();
    let pb: Vec<(f64, f64)> =
        (0..n).map(|i| (pts_b[i * 2] as f64, pts_b[i * 2 + 1] as f64)).collect();
    let thresh_sq = (ransac_thresh_px as f64).powi(2);

    let Some((f, mask, _iters)) = ransac_fundamental(&pa, &pb, thresh_sq, max_iters as usize) else {
        return vec![];
    };

    let mut out = Vec::with_capacity(9 + n);
    for row in &f {
        for &v in row {
            out.push(v as f32);
        }
    }
    for &flag in &mask {
        out.push(if flag { 1.0 } else { 0.0 });
    }
    out
}

/// Like `verify_matches`, but also fits a homography via RANSAC and reports its
/// inlier count so the caller can compute the H-vs-F degeneracy ratio.
///
/// `verifier`: 0 = RANSAC with local optimisation (the default path above), 1 =
/// MAGSAC++ (magsac.rs) for both F and H. Either way the inliers are the points
/// within `ransac_thresh_px` of the returned model.
///
/// `h_skip_below`: skip the (expensive) homography RANSAC entirely when the F
/// inlier count is below this value, reporting `h_inlier_count = 0`. The caller
/// MUST pass its own hard acceptance floor (`minMatches`): a pair below that floor
/// is rejected regardless of H, so its degeneracy label is never consulted, and the
/// H/F ratio of 0 (= "non-degenerate") can never mislabel a pair that survives.
/// Pass 0 (or ≤8) to disable the skip and reproduce the pre-adaptive behaviour.
///
/// `order`: the correspondences best first (a permutation of 0..n), for PROSAC
/// sampling in the RANSAC path; empty (or not a permutation) ⇒ uniform sampling.
///
/// Output layout: `[F00..F22, h_inlier_count, inlier_0, inlier_1, ...]` — the
/// fundamental matrix (9), then the homography inlier count (1), then the F
/// inlier flags (n). Empty if < 8 correspondences or RANSAC finds no F.
#[wasm_bindgen]
pub fn verify_matches_hf(
    pts_a: &[f32],
    pts_b: &[f32],
    ransac_thresh_px: f32,
    max_iters: u32,
    h_skip_below: u32,
    verifier: u32,
    order: &[u32],
) -> Vec<f32> {
    let n = pts_a.len() / 2;
    if n != pts_b.len() / 2 || n < 8 {
        return vec![];
    }
    let pa: Vec<(f64, f64)> =
        (0..n).map(|i| (pts_a[i * 2] as f64, pts_a[i * 2 + 1] as f64)).collect();
    let pb: Vec<(f64, f64)> =
        (0..n).map(|i| (pts_b[i * 2] as f64, pts_b[i * 2 + 1] as f64)).collect();
    let thresh_sq = (ransac_thresh_px as f64).powi(2);

    let use_magsac = verifier == 1;
    let fit = if use_magsac {
        magsac(Model::Fundamental, &pa, &pb, thresh_sq, max_iters as usize)
    } else {
        ransac_fundamental_ordered(&pa, &pb, thresh_sq, max_iters as usize, order)
    };
    let Some((f, mask, _iters)) = fit else {
        return vec![];
    };
    // Skip H on a pair the caller will reject anyway (F inliers below its floor):
    // the H/F degeneracy label only matters for pairs that survive to seed SfM.
    let f_inliers = mask.iter().filter(|&&x| x).count();
    let h_inliers = if (f_inliers as u32) < h_skip_below {
        0
    } else if use_magsac {
        // At the gate RANSAC's H uses (H_GATE_FACTOR, see ransac_homography): at F's own
        // threshold a planar pair read H/F ≈ 0.66 here too, below the 0.8 flag.
        magsac(Model::Homography, &pa, &pb, H_GATE_FACTOR * thresh_sq, max_iters as usize)
            .map_or(0, |(_, m, _)| m.iter().filter(|&&x| x).count())
    } else {
        ransac_homography(&pa, &pb, thresh_sq, max_iters as usize)
    };

    let mut out = Vec::with_capacity(9 + 1 + n);
    for row in &f {
        for &v in row {
            out.push(v as f32);
        }
    }
    out.push(h_inliers as f32);
    for &flag in &mask {
        out.push(if flag { 1.0 } else { 0.0 });
    }
    out
}

// ─── Tests ────────────────────────────────────────────────────────────────────
#[cfg(test)]
mod tests {
    use super::*;

    // Tiny deterministic LCG for reproducible synthetic scenes.
    struct Lcg(u64);
    impl Lcg {
        fn f(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((self.0 >> 33) as f64) / (1u64 << 31) as f64 // ∈ [0,1)
        }
        fn range(&mut self, a: f64, b: f64) -> f64 {
            a + (b - a) * self.f()
        }
    }

    fn roty(a: f64) -> M3 {
        [[a.cos(), 0.0, a.sin()], [0.0, 1.0, 0.0], [-a.sin(), 0.0, a.cos()]]
    }

    // Pinhole projection of a world point through (R, t) with focal f, principal c.
    fn proj(r: &M3, t: &V3, x: V3, f: f64, c: f64) -> (f64, f64) {
        let xc = mat3_v(r, x);
        let z = xc[2] + t[2];
        (f * (xc[0] + t[0]) / z + c, f * (xc[1] + t[1]) / z + c)
    }

    // Two-view scene: camera A at identity, camera B rotated + translated. `planar`
    // pins all points to one depth (near-planar → a homography fits the whole pair);
    // otherwise depth varies widely (general motion → no single homography fits).
    fn scene(planar: bool) -> (Vec<f32>, Vec<f32>) {
        let mut rng = Lcg(0x1234_5678);
        let ra: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
        let ta: V3 = [0.0, 0.0, 0.0];
        let rb = roty(0.12);
        let tb: V3 = [0.6, 0.0, 0.0];
        let (f, c) = (1000.0, 500.0);
        let (mut pa, mut pb) = (Vec::new(), Vec::new());
        for _ in 0..60 {
            let z = if planar { 6.0 + rng.range(-0.03, 0.03) } else { rng.range(3.0, 10.0) };
            let x: V3 = [rng.range(-2.0, 2.0), rng.range(-2.0, 2.0), z];
            let (ax, ay) = proj(&ra, &ta, x, f, c);
            let (bx, by) = proj(&rb, &tb, x, f, c);
            pa.push(ax as f32);
            pa.push(ay as f32);
            pb.push(bx as f32);
            pb.push(by as f32);
        }
        (pa, pb)
    }

    #[test]
    fn homography_dominates_on_planar_scene() {
        let (pa, pb) = scene(true);
        let out = verify_matches_hf(&pa, &pb, 2.0, 2000, 0, 0, &[]);
        assert!(!out.is_empty(), "verification should succeed on a planar scene");
        let h = out[9];
        let f_inliers: f32 = out[10..].iter().sum();
        assert!(h / f_inliers > 0.9, "planar H/F ratio too low: {h} / {f_inliers}");
    }

    #[test]
    fn homography_underfits_general_scene() {
        let (pa, pb) = scene(false);
        let out = verify_matches_hf(&pa, &pb, 2.0, 2000, 0, 0, &[]);
        assert!(!out.is_empty(), "verification should succeed on a general scene");
        let h = out[9];
        let f_inliers: f32 = out[10..].iter().sum();
        assert!(f_inliers > 40.0, "general F should fit most points: {f_inliers}");
        assert!(h / f_inliers < 0.8, "general H/F ratio too high: {h} / {f_inliers}");
    }

    // The adaptive-iters formula itself: high inlier ratio ⇒ tiny count; low ratio
    // ⇒ unbounded (fall back to the cap); saturated ratio ⇒ a single sample.
    #[test]
    fn adaptive_iters_shrinks_with_inlier_ratio() {
        // Clean pair (w=0.9, s=8): well under 100 iterations at 99% confidence.
        assert!(adaptive_iters(0.9, 8, 0.99) < 100);
        // Noisy pair (w=0.2, s=8): a huge finite count → clamped to the cap by the
        // caller (min(max_iters, …)), i.e. "keep going", never an early stop.
        assert!(adaptive_iters(0.2, 8, 0.99) > 100_000);
        // All inliers ⇒ one sample suffices; zero inliers ⇒ unbounded.
        assert_eq!(adaptive_iters(1.0, 8, 0.99), 1);
        assert_eq!(adaptive_iters(0.0, 8, 0.99), usize::MAX);
        // Monotone: a better ratio never needs more iterations.
        assert!(adaptive_iters(0.8, 8, 0.99) <= adaptive_iters(0.5, 8, 0.99));
    }

    // A high-inlier pair terminates in far fewer than max_iters, and its inlier set
    // is unchanged from a full-length run (adaptive stop only cuts wasted iterations).
    #[test]
    fn fundamental_terminates_early_on_clean_pair() {
        let (pa, pb) = scene(false); // general motion → most points are F inliers
        let n = pa.len() / 2;
        let a: Vec<(f64, f64)> =
            (0..n).map(|i| (pa[i * 2] as f64, pa[i * 2 + 1] as f64)).collect();
        let b: Vec<(f64, f64)> =
            (0..n).map(|i| (pb[i * 2] as f64, pb[i * 2 + 1] as f64)).collect();

        let (_, mask_cap, iters) = ransac_fundamental(&a, &b, 4.0, 5000).unwrap();
        assert!(iters < 200, "clean pair should stop early, took {iters} iters");
        // Same inlier set as a short run — adaptive stop is behaviour-preserving.
        let (_, mask_short, _) = ransac_fundamental(&a, &b, 4.0, iters.max(50)).unwrap();
        assert_eq!(mask_cap, mask_short, "adaptive stop changed the inlier set");
    }

    // Jacobi used to stop on an absolute 1e-14: a small-norm input returned the
    // identity as its eigenvectors. Pin A·V = V·Λ across scales.
    #[test]
    fn jacobi_eig_9_is_scale_invariant() {
        let mut rng = Lcg(0xfeed);
        for &scale in &[1e-8, 1e-3, 1.0, 1e4] {
            for _ in 0..200 {
                let mut a = [[0.0f64; 9]; 9];
                for i in 0..9 {
                    for j in i..9 {
                        let x = rng.range(-1.0, 1.0) * scale;
                        a[i][j] = x;
                        a[j][i] = x;
                    }
                }
                let orig = a;
                let v = jacobi_eig_9(&mut a);
                let mut worst = 0.0f64;
                for k in 0..9 {
                    for i in 0..9 {
                        let av: f64 = (0..9).map(|j| orig[i][j] * v[j][k]).sum();
                        worst = worst.max((av - a[k][k] * v[i][k]).abs());
                    }
                }
                assert!(worst < 1e-10 * scale, "A·v ≠ λ·v at scale {scale}: {worst}");
            }
        }
    }

    // Weak pairs (inlier ratio 0.3 and 0.15) with a quality order that ranks the true
    // matches only loosely ahead of the outliers (a ratio-test score: each match's rank
    // key is its truth plus wide noise). PROSAC at the 10,000 cap must find nearly
    // every true inlier, where uniform 8-point sampling at 1,000 rarely does; a clean
    // pair still stops as early as before.
    // A truly planar pair with 1 px noise: H must explain about as many matches as F
    // (H/F ≥ 0.9), or its degeneracy flag (0.8) never fires.
    #[test]
    fn a_planar_pair_reads_as_planar_at_1px_noise() {
        let mut rng = Lcg(0x9a9a);
        let (rb, tb, f, c) = (roty(0.12), [0.6, 0.0, 0.0], 1000.0, 500.0);
        let ra: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
        let (mut pa, mut pb) = (Vec::new(), Vec::new());
        let g = |rng: &mut Lcg| (-2.0 * (rng.f() + 1e-12).ln()).sqrt() * (2.0 * std::f64::consts::PI * rng.f()).cos();
        for _ in 0..400 {
            let x: V3 = [rng.range(-2.0, 2.0), rng.range(-2.0, 2.0), 6.0];
            let (ax, ay) = proj(&ra, &[0.0, 0.0, 0.0], x, f, c);
            let (bx, by) = proj(&rb, &tb, x, f, c);
            pa.extend_from_slice(&[(ax + g(&mut rng)) as f32, (ay + g(&mut rng)) as f32]);
            pb.extend_from_slice(&[(bx + g(&mut rng)) as f32, (by + g(&mut rng)) as f32]);
        }
        // Both verifiers: RANSAC (0) and MAGSAC++ (1, bridge repair's).
        for verifier in [0, 1] {
            let out = verify_matches_hf(&pa, &pb, 2.0, 2000, 0, verifier, &[]);
            let f_inliers = out[10..].iter().filter(|&&v| v > 0.5).count() as f64;
            let ratio = out[9] as f64 / f_inliers;
            assert!(ratio >= 0.9, "H/F {ratio:.2} on a planar pair (verifier {verifier})");
        }
    }

    #[test]
    fn prosac_finds_low_inlier_pairs() {
        for &(outliers, need) in &[(0.7, 95), (0.85, 90)] {
            let mut found = 0;
            for seed in 0..100u64 {
                let mut rng = Lcg(0xbeef + seed);
                let (a, b, truth) = noisy_scene(&mut rng, 300, 0.5, outliers);
                let key: Vec<f64> = truth.iter().map(|&t| if t { 1.0 } else { 0.0 } + rng.range(0.0, 1.6)).collect();
                let mut order: Vec<u32> = (0..a.len() as u32).collect();
                order.sort_by(|&i, &j| key[j as usize].total_cmp(&key[i as usize]));
                let (_, mask, _) = ransac_fundamental_ordered(&a, &b, 4.0, 10_000, &order).unwrap_or(([[0.0; 3]; 3], vec![], 0));
                let true_n = truth.iter().filter(|&&t| t).count();
                let kept = mask.iter().zip(&truth).filter(|(&m, &t)| m && t).count();
                if kept as f64 >= 0.8 * true_n as f64 { found += 1; }
            }
            assert!(found >= need, "outliers {outliers}: {found}/100 pairs recovered");
        }
        // A clean pair: no more draws than uniform sampling needs.
        let mut rng = Lcg(0x5eed);
        let (a, b, _) = noisy_scene(&mut rng, 300, 0.5, 0.2);
        let order: Vec<u32> = (0..a.len() as u32).collect();
        let (_, _, uniform) = ransac_fundamental(&a, &b, 4.0, 10_000).unwrap();
        let (_, _, ordered) = ransac_fundamental_ordered(&a, &b, 4.0, 10_000, &order).unwrap();
        assert!(ordered <= uniform + 5, "clean pair: {ordered} draws with PROSAC, {uniform} without");
    }

    // Noisy general-motion scene with a fraction of random outliers.
    fn noisy_scene(rng: &mut Lcg, n: usize, noise: f64, outliers: f64) -> (Vec<(f64, f64)>, Vec<(f64, f64)>, Vec<bool>) {
        let (pa, pb, truth, _) = noisy_scene_gt(rng, n, noise, outliers);
        (pa, pb, truth)
    }

    // `noisy_scene` plus the noise-free projections of every true correspondence
    // (to score an estimated F against the geometry rather than against the noise).
    #[allow(clippy::type_complexity)]
    fn noisy_scene_gt(rng: &mut Lcg, n: usize, noise: f64, outliers: f64)
        -> (Vec<(f64, f64)>, Vec<(f64, f64)>, Vec<bool>, Vec<((f64, f64), (f64, f64))>) {
        let rb = roty(rng.range(-0.2, 0.2));
        let tb: V3 = [rng.range(0.3, 0.8), rng.range(-0.2, 0.2), rng.range(-0.1, 0.1)];
        let id: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
        let (f, c) = (1500.0, 1000.0);
        let (mut pa, mut pb, mut truth, mut clean) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for _ in 0..n {
            let outlier = rng.f() < outliers;
            truth.push(!outlier);
            if outlier {
                pa.push((rng.range(0.0, 2000.0), rng.range(0.0, 2000.0)));
                pb.push((rng.range(0.0, 2000.0), rng.range(0.0, 2000.0)));
                continue;
            }
            let x: V3 = [rng.range(-3.0, 3.0), rng.range(-3.0, 3.0), rng.range(4.0, 12.0)];
            let (ax, ay) = proj(&id, &[0.0, 0.0, 0.0], x, f, c);
            let (bx, by) = proj(&rb, &tb, x, f, c);
            clean.push(((ax, ay), (bx, by)));
            let g = |rng: &mut Lcg| (rng.f() + rng.f() + rng.f() - 1.5) * 2.0 * noise;
            pa.push((ax + g(rng), ay + g(rng)));
            pb.push((bx + g(rng), by + g(rng)));
        }
        (pa, pb, truth, clean)
    }

    // The refit after RANSAC used to be accepted whatever it scored, so the
    // returned model could explain FEWER points than the sample that won (1 run in
    // 400 on these scenes, measured 2026-10-08). The local optimisation must never
    // lose inliers.
    #[test]
    fn local_optimisation_never_loses_inliers() {
        let mut rng = Lcg(0xbeef);
        let thresh_sq = 2.0f64 * 2.0;
        let mut trials = 0;
        for _ in 0..300 {
            let (pa, pb, _) = noisy_scene(&mut rng, 200, 1.0, 0.3);
            let n = pa.len();
            let idx = sample8(&mut Xorshift::new((rng.f() * 1e9) as u32 + 1), n);
            let sa: Vec<_> = idx.iter().map(|&i| pa[i]).collect();
            let sb: Vec<_> = idx.iter().map(|&i| pb[i]).collect();
            let Some(f) = fundamental_8pt(&sa, &sb) else { continue };
            let (mask, count) = inliers_f(&f, &pa, &pb, thresh_sq);
            if count < 20 {
                continue;
            }
            trials += 1;
            let (_, m_lo, c_lo) = local_optimize_f(&pa, &pb, thresh_sq, f, mask, count);
            assert!(c_lo >= count, "LO lost inliers: {count} → {c_lo}");
            assert_eq!(c_lo, m_lo.iter().filter(|&&x| x).count());
        }
        assert!(trials > 50, "too few usable trials: {trials}");
    }

    // End to end: with 30 % outliers and 0.7 px noise, RANSAC + LO keeps nearly
    // every true correspondence and few outliers (a random pair lands in the 2 px
    // band around its epipolar line now and then, so not zero).
    #[test]
    fn ransac_recovers_noisy_inliers() {
        let mut rng = Lcg(0xcafe);
        let (mut true_n, mut true_kept, mut out_n, mut out_kept) = (0, 0, 0, 0);
        for _ in 0..40 {
            let (pa, pb, truth) = noisy_scene(&mut rng, 300, 0.7, 0.3);
            let (f, mask, _) = ransac_fundamental(&pa, &pb, 4.0, 5000).unwrap();
            for (m, t) in mask.iter().zip(&truth) {
                if *t { true_n += 1; if *m { true_kept += 1; } } else { out_n += 1; if *m { out_kept += 1; } }
            }
            // The returned mask is exactly the returned model's inlier set.
            assert_eq!(inliers_f(&f, &pa, &pb, 4.0).0, mask);
        }
        let recall = true_kept as f64 / true_n as f64;
        let leak = out_kept as f64 / out_n as f64;
        assert!(recall > 0.9, "kept {:.1} % of true correspondences", recall * 100.0);
        assert!(leak < 0.1, "kept {:.1} % of outliers", leak * 100.0);
    }

    // MAGSAC++ on the same kind of scenes: it keeps the true correspondences as
    // RANSAC does, its mask is its model's inlier set, and its F lies closer to the
    // noise-free geometry (RMS Sampson distance of the clean projections). 60 scenes
    // at 1 px noise and 20 / 40 / 60 % outliers, at a 3 px and a loose 5 px gate;
    // both the mean and the median must be lower. Measured 2026-10-18 (5000
    // samples): 3 px median 0.40 → 0.30, mean 0.80 → 0.60; 5 px median 0.40 → 0.23,
    // mean 0.78 → 0.58 (MAGSAC++ closer on 29 and 33 of 60 scenes).
    #[test]
    fn magsac_is_at_least_as_accurate_as_ransac() {
        for &thr in &[3.0f64, 5.0] {
            let mut rng = Lcg(0x5eed);
            let (mut true_n, mut true_kept, mut out_n, mut out_kept) = (0, 0, 0, 0);
            let (mut er, mut em) = (Vec::new(), Vec::new());
            for scene in 0..60 {
                let (pa, pb, truth, clean) = noisy_scene_gt(&mut rng, 400, 1.0, [0.2, 0.4, 0.6][scene % 3]);
                let thr_sq = thr * thr;
                let (fr, _, _) = ransac_fundamental(&pa, &pb, thr_sq, 5000).unwrap();
                let (fm, mask, _) = magsac(Model::Fundamental, &pa, &pb, thr_sq, 5000).unwrap();
                assert_eq!(inliers_f(&fm, &pa, &pb, thr_sq).0, mask);
                for (m, t) in mask.iter().zip(&truth) {
                    if *t { true_n += 1; if *m { true_kept += 1; } } else { out_n += 1; if *m { out_kept += 1; } }
                }
                let rms = |f: &M3| (clean.iter().map(|&(a, b)| sampson_sq(f, a, b)).sum::<f64>() / clean.len() as f64).sqrt();
                er.push(rms(&fr));
                em.push(rms(&fm));
            }
            let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len() as f64;
            let median = |v: &mut Vec<f64>| { v.sort_by(|a, b| a.partial_cmp(b).unwrap()); v[v.len() / 2] };
            let (mean_r, mean_m) = (mean(&er), mean(&em));
            let (med_r, med_m) = (median(&mut er), median(&mut em));
            let recall = true_kept as f64 / true_n as f64;
            let leak = out_kept as f64 / out_n as f64;
            eprintln!("{thr} px: RANSAC median {med_r:.3} mean {mean_r:.3}, MAGSAC++ median {med_m:.3} mean {mean_m:.3}; \
                recall {recall:.3}, leak {leak:.3}");
            assert!(recall > 0.9, "kept {:.1} % of true correspondences", recall * 100.0);
            assert!(leak < 0.1, "kept {:.1} % of outliers", leak * 100.0);
            assert!(med_m < med_r && mean_m < mean_r, "MAGSAC++ not closer to the true geometry at {thr} px");
        }
    }

    // Deterministic: the same putatives give the same model and mask, bit for bit.
    #[test]
    fn magsac_is_deterministic() {
        let mut rng = Lcg(0xd00d);
        let (pa, pb, _) = noisy_scene(&mut rng, 500, 1.0, 0.5);
        let a = magsac(Model::Fundamental, &pa, &pb, 4.0, 2000).unwrap();
        let b = magsac(Model::Fundamental, &pa, &pb, 4.0, 2000).unwrap();
        assert_eq!(a.1, b.1);
        assert_eq!(a.2, b.2);
        for i in 0..3 { for j in 0..3 { assert_eq!(a.0[i][j].to_bits(), b.0[i][j].to_bits()); } }
    }

    // The H-vs-F label behaves the same under MAGSAC++: a planar pair is explained
    // by H, a general one is not.
    #[test]
    fn magsac_homography_label_matches_ransac() {
        let (pa, pb) = scene(true);
        let out = verify_matches_hf(&pa, &pb, 2.0, 2000, 0, 1, &[]);
        let f_inliers: f32 = out[10..].iter().sum();
        assert!(out[9] / f_inliers > 0.9, "planar H/F ratio too low: {} / {f_inliers}", out[9]);
        let (pa, pb) = scene(false);
        let out = verify_matches_hf(&pa, &pb, 2.0, 2000, 0, 1, &[]);
        let f_inliers: f32 = out[10..].iter().sum();
        assert!(f_inliers > 40.0, "general F should fit most points: {f_inliers}");
        assert!(out[9] / f_inliers < 0.8, "general H/F ratio too high: {} / {f_inliers}", out[9]);
    }

    // The weighted fits with unit weights are the plain fits, bit for bit (the
    // RANSAC path calls them with None).
    #[test]
    fn unit_weights_reproduce_the_plain_fits() {
        let mut rng = Lcg(0x77);
        let (pa, pb, _) = noisy_scene(&mut rng, 60, 0.5, 0.0);
        let ones = vec![1.0; pa.len()];
        let bits = |m: M3| m.iter().flatten().map(|v| v.to_bits()).collect::<Vec<_>>();
        assert_eq!(bits(fundamental_8pt(&pa, &pb).unwrap()), bits(fundamental_8pt_w(&pa, &pb, Some(&ones)).unwrap()));
        assert_eq!(bits(homography_dlt(&pa, &pb).unwrap()), bits(homography_dlt_w(&pa, &pb, Some(&ones)).unwrap()));
    }

    // ── Descriptor matching (GEMM kernel vs naive reference) ─────────────────

    fn random_descriptors(rng: &mut Lcg, n: usize, dim: usize) -> Vec<f32> {
        (0..n * dim).map(|_| rng.range(-1.0, 1.0) as f32).collect()
    }

    // Straightforward diff-square ratio-test matcher, the ground truth the GEMM
    // kernel must reproduce. Returns the sorted set of (i, j) matches.
    fn naive_match(
        a: &[f32], b: &[f32], dim: usize, ratio: f32, cross: bool,
    ) -> Vec<(usize, usize)> {
        let n_a = a.len() / dim;
        let n_b = b.len() / dim;
        let d2 = |x: &[f32], y: &[f32]| -> f32 {
            (0..dim).map(|k| (x[k] - y[k]) * (x[k] - y[k])).sum()
        };
        let nn2 = |q: &[f32], db: &[f32], n_db: usize| -> (usize, f32, f32) {
            let (mut bi, mut best, mut second) = (0usize, f32::MAX, f32::MAX);
            for j in 0..n_db {
                let d = d2(q, &db[j * dim..(j + 1) * dim]);
                if d < best { second = best; best = d; bi = j; }
                else if d < second { second = d; }
            }
            (bi, best, second)
        };
        let ratio_sq = ratio * ratio;
        let mut fwd = vec![None; n_a];
        for i in 0..n_a {
            let (j, d1, dd2) = nn2(&a[i * dim..(i + 1) * dim], b, n_b);
            if d1 < ratio_sq * dd2 { fwd[i] = Some(j); }
        }
        let mut out = Vec::new();
        if !cross {
            for i in 0..n_a {
                if let Some(j) = fwd[i] { out.push((i, j)); }
            }
        } else {
            let mut bwd = vec![None; n_b];
            for j in 0..n_b {
                let (i, d1, dd2) = nn2(&b[j * dim..(j + 1) * dim], a, n_a);
                if d1 < ratio_sq * dd2 { bwd[j] = Some(i); }
            }
            for i in 0..n_a {
                if let Some(j) = fwd[i] {
                    if bwd[j] == Some(i) { out.push((i, j)); }
                }
            }
        }
        out.sort_unstable();
        out
    }

    fn kernel_pairs(out: &[f32]) -> Vec<(usize, usize)> {
        let mut v: Vec<(usize, usize)> = out
            .as_chunks::<3>().0.iter()
            .map(|c| (c[0] as usize, c[1] as usize))
            .collect();
        v.sort_unstable();
        v
    }

    // On continuous random descriptors (ties are measure-zero), the GEMM kernel
    // must produce exactly the same match set as the naive diff-square matcher —
    // across cross-check on/off and a `dim` with a non-multiple-of-4 tail.
    #[test]
    fn match_descriptors_agrees_with_naive() {
        let mut rng = Lcg(0xC0FFEE);
        for &dim in &[128usize, 130, 8] {
            let a = random_descriptors(&mut rng, 37, dim);
            let b = random_descriptors(&mut rng, 41, dim);
            for &cross in &[false, true] {
                let got = kernel_pairs(&match_descriptors(&a, &b, dim, 0.8, cross));
                let want = naive_match(&a, &b, dim, 0.8, cross);
                assert_eq!(got, want, "dim={dim} cross={cross}");
            }
        }
    }

    // The pre-2026-10 cross-check, verbatim: a full A→B scan, then a second full
    // B→A scan with the roles swapped. The single-matrix version must reproduce its
    // output bit for bit (indices, order AND distances).
    fn two_pass_reference(a: &[f32], b: &[f32], dim: usize, ratio: f32) -> Vec<f32> {
        fn nn2_all(
            queries: &[f32], n_q: usize, db: &[f32], n_db: usize, dim: usize, norms_db: &[f32],
        ) -> (Vec<usize>, Vec<f32>, Vec<f32>) {
            let mut best_j = vec![0usize; n_q];
            let mut best_s = vec![f32::MAX; n_q];
            let mut second_s = vec![f32::MAX; n_q];
            let mut dots = [0.0f32; BQ];
            let mut qrefs: Vec<&[f32]> = Vec::with_capacity(BQ);
            let mut q0 = 0usize;
            while q0 < n_q {
                let bq = BQ.min(n_q - q0);
                qrefs.clear();
                for t in 0..bq {
                    qrefs.push(&queries[(q0 + t) * dim..(q0 + t + 1) * dim]);
                }
                for j in 0..n_db {
                    dots_tile(&qrefs, &db[j * dim..(j + 1) * dim], dim, &mut dots[..bq]);
                    let nb = norms_db[j];
                    for t in 0..bq {
                        let s = nb - 2.0 * dots[t];
                        let qi = q0 + t;
                        if s < best_s[qi] {
                            second_s[qi] = best_s[qi];
                            best_s[qi] = s;
                            best_j[qi] = j;
                        } else if s < second_s[qi] {
                            second_s[qi] = s;
                        }
                    }
                }
                q0 += bq;
            }
            (best_j, best_s, second_s)
        }
        fn ratio_pass(
            queries: &[f32], n_q: usize, db: &[f32], n_db: usize, dim: usize,
            norms_q: &[f32], norms_db: &[f32], ratio_sq: f32,
        ) -> (Vec<usize>, Vec<f32>, Vec<bool>) {
            let (best_j, best_s, second_s) = nn2_all(queries, n_q, db, n_db, dim, norms_db);
            let mut ok = vec![false; n_q];
            let mut dist = vec![0.0f32; n_q];
            for i in 0..n_q {
                let d1 = (norms_q[i] + best_s[i]).max(0.0);
                let d2 = (norms_q[i] + second_s[i]).max(0.0);
                if d1 < ratio_sq * d2 {
                    ok[i] = true;
                    dist[i] = d1.sqrt();
                }
            }
            (best_j, dist, ok)
        }
        let (n_a, n_b) = (a.len() / dim, b.len() / dim);
        let ratio_sq = ratio * ratio;
        let norms_a = descriptor_norms(a, n_a, dim);
        let norms_b = descriptor_norms(b, n_b, dim);
        let (fwd_j, fwd_d, fwd_ok) = ratio_pass(a, n_a, b, n_b, dim, &norms_a, &norms_b, ratio_sq);
        let (bwd_i, _, bwd_ok) = ratio_pass(b, n_b, a, n_a, dim, &norms_b, &norms_a, ratio_sq);
        let mut out = Vec::new();
        for i in 0..n_a {
            if fwd_ok[i] {
                let j = fwd_j[i];
                if bwd_ok[j] && bwd_i[j] == i {
                    out.push(i as f32);
                    out.push(j as f32);
                    out.push(fwd_d[i]);
                }
            }
        }
        out
    }

    fn bits(v: &[f32]) -> Vec<u32> {
        v.iter().map(|x| x.to_bits()).collect()
    }

    // Single-matrix cross-check ≡ old two-pass cross-check, bit for bit. Covers
    // continuous descriptors (dims incl. a non-multiple-of-4 tail and SuperPoint's
    // 256, row counts not a multiple of BQ) and coarsely quantised ones, where exact
    // distance ties are common and the lowest-index tie rule is actually exercised.
    #[test]
    fn single_matrix_cross_check_matches_two_pass() {
        let mut rng = Lcg(0xBADC0DE);
        for &dim in &[128usize, 256, 130, 8] {
            for &(n_a, n_b) in &[(37usize, 41usize), (64, 3), (1, 9), (50, 50)] {
                let a = random_descriptors(&mut rng, n_a, dim);
                let b = random_descriptors(&mut rng, n_b, dim);
                for &ratio in &[0.75f32, 0.9, 1.0] {
                    let got = match_descriptors(&a, &b, dim, ratio, true);
                    let want = two_pass_reference(&a, &b, dim, ratio);
                    assert_eq!(bits(&got), bits(&want), "dim={dim} {n_a}x{n_b} ratio={ratio}");
                }
            }
        }
        // Quantised to {0,1,2}: many duplicate rows ⇒ exact ties in best and second.
        let mut ties_seen = 0usize;
        for &dim in &[4usize, 8, 128] {
            for _ in 0..20 {
                let quant = |rng: &mut Lcg, n: usize| -> Vec<f32> {
                    (0..n * dim).map(|_| (rng.f() * 3.0).floor() as f32).collect()
                };
                let a = quant(&mut rng, 23);
                let b = quant(&mut rng, 29);
                for &ratio in &[0.8f32, 1.0, 1.5] {
                    let got = match_descriptors(&a, &b, dim, ratio, true);
                    let want = two_pass_reference(&a, &b, dim, ratio);
                    assert_eq!(bits(&got), bits(&want), "quantised dim={dim} ratio={ratio}");
                    // ratio > 1 lets a tied best survive the ratio test, so the tie
                    // rule decides the match index.
                    if ratio > 1.0 && !got.is_empty() { ties_seen += 1; }
                }
            }
        }
        assert!(ties_seen > 0, "quantised cases never produced a surviving match");
    }

    // Reported distances are the true L2 (√ of squared) to each matched row.
    #[test]
    fn match_descriptors_reports_l2_distance() {
        let dim = 16;
        // Two A rows; B row 0 equals A row 0 (dist 0), B row 1 offset from A row 1.
        let a: Vec<f32> = (0..2 * dim).map(|k| (k % dim) as f32).collect();
        let mut b = a.clone();
        for k in 0..dim { b[dim + k] += 3.0; } // B row 1 = A row 1 + 3 per dim
        let out = match_descriptors(&a, &b, dim, 0.99, false);
        let pairs = kernel_pairs(&out);
        assert!(pairs.contains(&(0, 0)), "identical row should match itself");
        // Find the (0,0) triple and confirm distance ≈ 0.
        for c in out.as_chunks::<3>().0 {
            if c[0] as usize == 0 && c[1] as usize == 0 {
                assert!(c[2].abs() < 1e-3, "self-match distance should be ~0, got {}", c[2]);
            }
        }
    }

    // h_skip_below suppresses the homography count once F inliers fall below the
    // floor, and leaves it intact above the floor.
    #[test]
    fn h_skip_below_suppresses_homography_on_weak_pairs() {
        let (pa, pb) = scene(true); // planar → strong H
        let full = verify_matches_hf(&pa, &pb, 2.0, 2000, 0, 0, &[]);
        let f_inliers: f32 = full[10..].iter().sum();
        assert!(full[9] > 0.0, "baseline H should be non-zero on a planar pair");

        // Floor just above this pair's F-inlier count ⇒ H skipped ⇒ reported 0.
        let skipped = verify_matches_hf(&pa, &pb, 2.0, 2000, f_inliers as u32 + 1, 0, &[]);
        assert_eq!(skipped[9], 0.0, "H should be skipped below the floor");
        // F side is untouched by the skip.
        assert_eq!(&skipped[10..], &full[10..], "skip must not affect F inliers");

        // Floor at/below the count ⇒ H still computed.
        let kept = verify_matches_hf(&pa, &pb, 2.0, 2000, f_inliers as u32, 0, &[]);
        assert!(kept[9] > 0.0, "H should run when F inliers meet the floor");
    }
}
