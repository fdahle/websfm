// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

use super::*;
use super::f32_entry::{bundle_adjust, wide};

// Deterministic pseudo-random numbers in [-1, 1).
struct Lcg(u64);
impl Lcg {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((self.0 >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
    }
}

// A reduced-camera-like system: 6×6 camera blocks coupled through shared points
// (each "point" links a few cameras), two intrinsics groups coupled to every
// camera, plus LM-style damping on the diagonal. A = JᵀJ + damping, SPD.
fn ba_like(n_cam: usize, seed: u64) -> (usize, Vec<f64>, Vec<f64>, Vec<(usize, usize)>) {
    let kdim = 6;
    let n = 6 * n_cam + 2 * kdim;
    let mut rng = Lcg(seed);
    let mut a = vec![0f64; n * n];
    let add_row = |row: &[(usize, f64)], a: &mut Vec<f64>| {
        for &(i, vi) in row { for &(j, vj) in row { a[i * n + j] += vi * vj; } }
    };
    for p in 0..n_cam * 40 {
        let c0 = p % n_cam;
        let cams = [c0, (c0 + 1 + p % 3) % n_cam, (c0 + 5 + p % 7) % n_cam];
        for _ in 0..2 {
            let mut row = Vec::new();
            for &c in &cams { for k in 0..6 { row.push((6 * c + k, rng.next())); } }
            let g = 6 * n_cam + (p % 2) * kdim;
            for k in 0..kdim { row.push((g + k, 0.3 * rng.next())); }
            add_row(&row, &mut a);
        }
    }
    for i in 0..n { a[i * n + i] = a[i * n + i] * 1.001 + 1e-3; }
    let b: Vec<f64> = (0..n).map(|_| rng.next()).collect();
    let blocks = (0..n_cam).map(|c| (6 * c, 6))
        .chain((0..2).map(|g| (6 * n_cam + g * kdim, kdim))).collect();
    (n, a, b, blocks)
}

#[test]
fn pcg_matches_cholesky_on_a_reduced_camera_system() {
    let (n, a, b, blocks) = ba_like(100, 7);
    assert!(n >= PCG_MIN_N);
    let exact = chol_solve(n, &a, &b).unwrap();
    let x = match pcg_solve(n, &a, &b, &blocks, 1e-10, 2000) {
        PcgResult::Converged(x, _) => x,
        _ => panic!("PCG did not converge"),
    };
    let err = x.iter().zip(&exact).map(|(u, v)| (u - v) * (u - v)).sum::<f64>().sqrt();
    let norm = exact.iter().map(|v| v * v).sum::<f64>().sqrt();
    assert!(err <= 1e-7 * norm, "relative error {}", err / norm);
    // And through the dispatcher, which takes the PCG path at this size.
    let mut st = SolveStats::default();
    let y = solve_reduced(n, &a, &b, &blocks, &SolverOpts::DEFAULT, &mut st).unwrap();
    let err2 = y.iter().zip(&exact).map(|(u, v)| (u - v) * (u - v)).sum::<f64>().sqrt();
    assert!(err2 <= 1e-7 * norm);
    assert_eq!((st.solves, st.pcg_converged, st.cholesky, st.pcg_fallback), (1, 1, 0, 0));
    assert!(st.pcg_iters > 0 && st.pcg_iters as u32 == st.pcg_iters_max);
}

#[test]
fn solver_opts_parse_with_per_slot_defaults() {
    assert_eq!(SolverOpts::from_flat(&[]), SolverOpts::DEFAULT);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN]), SolverOpts::DEFAULT);
    let o = SolverOpts::from_flat(&[f32::INFINITY, 1e-6, 200.0, 1.0]);
    assert_eq!(o.pcg_min_n, usize::MAX); // "never PCG"
    assert!((o.rel_tol - 1e-6).abs() < 1e-12);
    assert_eq!((o.max_iter, o.accept_partial), (200, true));
    // Nonsense values keep the default rather than producing a degenerate solver.
    let bad = SolverOpts::from_flat(&[-1.0, 0.0, 0.0, f32::NAN]);
    assert_eq!(bad, SolverOpts::DEFAULT);
    // The function tolerance is the fifth slot; absent, NaN or negative ⇒ 0 (off).
    assert!((SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1e-6]).function_tol - 1e-6).abs() < 1e-12);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, -1.0]).function_tol, 0.0);
    // The direct solve is the seventh slot: 1 on, anything else off.
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1.0]).direct, 1);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 0.0]).direct, 0);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1.0]).warm, 1);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN; 7]).warm, 0);
    // The robust loss is the ninth slot: absent / NaN / negative ⇒ adaptive (None),
    // 0 ⇒ none, > 0 ⇒ a fixed threshold.
    assert_eq!(SolverOpts::from_flat(&[f32::NAN; 8]).huber, None);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, -1.0]).huber, None);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 0.0]).huber, Some(0.0));
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 2.0]).huber, Some(2.0));
    // Slot 6 = 2: always the implicit solve. Slot 10: the memory budget in MiB.
    assert_eq!(SolverOpts::from_flat(&[f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 2.0]).direct, 2);
    assert_eq!(SolverOpts::from_flat(&[f32::NAN; 10]).memory, BA_MEMORY_BUDGET);
    let mut f = [f32::NAN; 11];
    f[10] = 512.0;
    assert_eq!(SolverOpts::from_flat(&f).memory, 512 << 20);
}

#[test]
fn capped_pcg_falls_back_or_returns_its_iterate() {
    let (n, a, b, blocks) = ba_like(100, 7);
    let exact = chol_solve(n, &a, &b).unwrap();
    let rel = |x: &[f64]| {
        let e = x.iter().zip(&exact).map(|(u, v)| (u - v) * (u - v)).sum::<f64>().sqrt();
        e / exact.iter().map(|v| v * v).sum::<f64>().sqrt()
    };
    // A 3-iteration cap cannot reach 1e-10: the default falls back to Cholesky…
    let capped = SolverOpts { max_iter: 3, ..SolverOpts::DEFAULT };
    let mut st = SolveStats::default();
    let x = solve_reduced(n, &a, &b, &blocks, &capped, &mut st).unwrap();
    assert_eq!((st.pcg_fallback, st.pcg_partial, st.pcg_iters), (1, 0, 3));
    assert!(rel(&x) < 1e-9);
    // …while accept_partial returns the CG iterate: inexact, but a descent step for
    // the quadratic model ½xᵀAx − bᵀx (lower than at x = 0), which is all LM needs.
    let mut st = SolveStats::default();
    let y = solve_reduced(n, &a, &b, &blocks, &SolverOpts { accept_partial: true, ..capped }, &mut st).unwrap();
    assert_eq!((st.pcg_fallback, st.pcg_partial), (0, 1));
    assert!(rel(&y) > 1e-6);
    let model = |x: &[f64]| {
        let mut q = 0.0;
        for i in 0..n { let ax: f64 = (0..n).map(|j| a[i * n + j] * x[j]).sum(); q += 0.5 * x[i] * ax - b[i] * x[i]; }
        q
    };
    assert!(model(&y) < 0.0);
    // pcg_min_n = ∞ keeps everything on Cholesky.
    let mut st = SolveStats::default();
    let z = solve_reduced(n, &a, &b, &blocks, &SolverOpts { pcg_min_n: usize::MAX, ..SolverOpts::DEFAULT }, &mut st).unwrap();
    assert_eq!(z, chol_solve_owned(n, a.to_vec(), &b).unwrap());
    assert_eq!((st.cholesky, st.pcg_iters), (1, 0));
}

#[test]
fn pcg_reports_an_indefinite_matrix() {
    let n = 3;
    let a = vec![1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 1.0];
    let blocks = [(0usize, 1usize), (1, 1), (2, 1)];
    assert!(matches!(pcg_solve(n, &a, &[1.0, 1.0, 1.0], &blocks, 1e-10, 10), PcgResult::NotPositiveDefinite(_)));
}

// cargo test -p reconstruction --release -- --ignored --nocapture reduced_solve_timing
#[test]
#[ignore]
fn reduced_solve_timing() {
    let (n, a, b, blocks) = ba_like(522, 11);
    let t = std::time::Instant::now();
    let exact = chol_solve(n, &a, &b).unwrap();
    let chol = t.elapsed();
    let t = std::time::Instant::now();
    let x = solve_reduced(n, &a, &b, &blocks, &SolverOpts::DEFAULT, &mut SolveStats::default()).unwrap();
    let pcg = t.elapsed();
    let err = x.iter().zip(&exact).map(|(u, v)| (u - v).abs()).fold(0.0, f64::max);
    println!("n = {n}: cholesky {chol:?}, pcg {pcg:?}, max |dx| {err:e}");
}

// The block-sparse system against the dense one it replaced: same nonzeros in the
// same order, so matvec, PCG and Cholesky must agree to the bit.
#[test]
fn block_sparse_solves_bit_identically_to_dense() {
    let n_cam = 120;
    let kdim = 3;
    let mut rng = Lcg(5);
    // Cameras couple in a ring of four neighbours; two intrinsics groups.
    let mut dims = vec![6usize; n_cam];
    dims.extend([kdim, kdim]);
    let pat = BlockPattern::new(dims, |r, touch| {
        // Every camera couples with both groups (as when each group's cameras
        // share points with all others), so the pattern is symmetric.
        if r < n_cam { for d in 1..=4 { touch((r + d) % n_cam); touch((r + n_cam - d) % n_cam); } }
        else { for c in 0..n_cam { touch(c); } }
        touch(n_cam); touch(n_cam + 1);
    });
    let n = pat.n;
    // A symmetric SPD fill: random blocks mirrored, then a dominant diagonal.
    let mut vals = vec![0f64; pat.n_vals];
    for r in 0..pat.dims.len() {
        for k in pat.row_ptr[r]..pat.row_ptr[r + 1] {
            let c = pat.cols[k] as usize;
            if c > r { continue; }
            let (rd, cd) = (pat.dims[r], pat.dims[c]);
            let (rc, cr) = (pat.val_at[k], pat.at(c, r));
            for i in 0..rd { for j in 0..cd {
                let v = if c == r && j < i { vals[rc + j * cd + i] } else { 0.1 * rng.next() };
                vals[rc + i * cd + j] = v;
                vals[cr + j * rd + i] = v;
            }}
        }
    }
    for r in 0..pat.dims.len() { let (d, b) = (pat.dims[r], pat.diag_at[r]); for i in 0..d { vals[b + i * d + i] += 40.0; } }
    let a = pat.to_dense(&vals);
    let x: Vec<f64> = (0..n).map(|_| rng.next()).collect();
    let (mut y1, mut y2) = (vec![0f64; n], vec![0f64; n]);
    pat.matvec(&vals, &x, &mut y1);
    dense_matvec(n, &a, &x, &mut y2);
    assert_eq!(y1, y2);
    let blocks: Vec<(usize, usize)> = (0..pat.dims.len()).map(|r| (pat.offs[r], pat.dims[r])).collect();
    for opts in [SolverOpts::DEFAULT, SolverOpts { pcg_min_n: 0, ..SolverOpts::DEFAULT }, SolverOpts { pcg_min_n: usize::MAX, ..SolverOpts::DEFAULT }] {
        let (mut s1, mut s2) = (SolveStats::default(), SolveStats::default());
        let dense = solve_reduced(n, &a, &x, &blocks, &opts, &mut s1).unwrap();
        let sparse = solve_reduced_with(n, |u, v| pat.matvec(&vals, u, v), &pat.diag_blocks(&vals), None,
                                        || pat.to_dense(&vals), true, &x, &opts, &mut s2).unwrap();
        assert_eq!(dense, sparse);
        assert_eq!(s1, s2);
    }
    // No dense fallback allowed: a capped CG returns its iterate instead.
    let mut st = SolveStats::default();
    let capped = SolverOpts { pcg_min_n: usize::MAX, max_iter: 2, ..SolverOpts::DEFAULT };
    assert!(solve_reduced_with(n, |u, v| pat.matvec(&vals, u, v), &pat.diag_blocks(&vals), None,
                               || panic!("dense copy built above DENSE_MAX_N"), false, &x, &capped, &mut st).is_some());
    assert_eq!((st.pcg_partial, st.cholesky, st.pcg_fallback), (1, 0, 0));
}

// A random SPD fill of a pattern (mirrored blocks, dominant diagonal).
fn spd_fill(pat: &BlockPattern, seed: u64, diag: f64) -> Vec<f64> {
    let mut rng = Lcg(seed);
    let mut vals = vec![0f64; pat.n_vals];
    for r in 0..pat.dims.len() {
        for k in pat.row_ptr[r]..pat.row_ptr[r + 1] {
            let c = pat.cols[k] as usize;
            if c > r { continue; }
            let (rd, cd) = (pat.dims[r], pat.dims[c]);
            let (rc, cr) = (pat.val_at[k], pat.at(c, r));
            for i in 0..rd { for j in 0..cd {
                let v = if c == r && j < i { vals[rc + j * cd + i] } else { 0.1 * rng.next() };
                vals[rc + i * cd + j] = v;
                vals[cr + j * rd + i] = v;
            }}
        }
    }
    // Diagonal = the row's absolute off-diagonal sum · (1 + diag): strictly dominant, so SPD.
    for r in 0..pat.dims.len() {
        let (d, b) = (pat.dims[r], pat.diag_at[r]);
        for i in 0..d {
            let mut sum = 0.0;
            for k in pat.row_ptr[r]..pat.row_ptr[r + 1] {
                let c = pat.cols[k] as usize; let cd = pat.dims[c];
                for j in 0..cd { if !(c == r && j == i) { sum += vals[pat.val_at[k] + i * cd + j].abs(); } }
            }
            vals[b + i * d + i] = sum * (1.0 + diag);
        }
    }
    vals
}

// An aerial block's camera graph: a rows×cols grid, each camera coupled with those
// within `radius` (Chebyshev), plus one intrinsics group coupled with all.
fn aerial_pattern(rows: usize, cols: usize, radius: isize, kdim: usize) -> BlockPattern {
    let n_cam = rows * cols;
    let mut dims = vec![6usize; n_cam];
    dims.push(kdim);
    BlockPattern::new(dims, |r, touch| {
        if r == n_cam { for c in 0..=n_cam { touch(c) } return }
        let (y, x) = ((r / cols) as isize, (r % cols) as isize);
        for dy in -radius..=radius { for dx in -radius..=radius {
            let (yy, xx) = (y + dy, x + dx);
            if yy >= 0 && xx >= 0 && (yy as usize) < rows && (xx as usize) < cols { touch(yy as usize * cols + xx as usize) }
        }}
        touch(n_cam);
    })
}

#[test]
fn sparse_cholesky_solves_as_the_dense_one() {
    use crate::sparse_chol::Symbolic;
    for (pat, seed) in [(aerial_pattern(9, 7, 2, 4), 3u64), (aerial_pattern(1, 40, 3, 6), 5)] {
        let vals = spd_fill(&pat, seed, 0.05);
        let n = pat.n;
        let mut rng = Lcg(seed + 1);
        let b: Vec<f64> = (0..n).map(|_| rng.next()).collect();
        let exact = chol_solve(n, &pat.to_dense(&vals), &b).unwrap();
        let sym = Symbolic::new(&pat, usize::MAX).unwrap();
        let x = sym.factor(&pat, &vals).unwrap().solve(&pat, &b);
        let err = x.iter().zip(&exact).map(|(u, v)| (u - v).abs()).fold(0.0, f64::max);
        let norm = exact.iter().map(|v| v.abs()).fold(0.0, f64::max);
        assert!(err <= 1e-10 * norm, "max error {err:e} of {norm:e}");
    }
    // Not positive-definite: no factor (the LM loop then raises its damping).
    let pat = aerial_pattern(4, 4, 1, 3);
    let mut vals = spd_fill(&pat, 9, 0.05);
    vals[pat.diag_at[5]] = -1.0;
    assert!(Symbolic::new(&pat, usize::MAX).unwrap().factor(&pat, &vals).is_none());
    // A fill bound refuses the ordering rather than blowing memory.
    assert!(Symbolic::new(&aerial_pattern(20, 20, 3, 4), 100).is_none());
}

// A call that reuses the ordering kept by the call before it (same camera graph) gives
// the bits of one that orders afresh.
#[test]
fn a_kept_ordering_gives_the_same_bits() {
    let TimingProblem { cams, intr, pts, idx, px, prior, policy, sensors, refine_mask, .. } = timing_problem_of(12, "3-5", 5);
    let run = || bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &prior, 30, &sensors, refine_mask, &policy, &[], &[]);
    crate::sparse_chol::Symbolic::forget();
    let (a, b) = (run(), run());
    crate::sparse_chol::Symbolic::forget();
    let c = run();
    assert!(a.iter().zip(&b).all(|(x, y)| x.to_bits() == y.to_bits()) && a.len() == b.len());
    assert!(a.iter().zip(&c).all(|(x, y)| x.to_bits() == y.to_bits()) && a.len() == c.len());
}

// The timing test's problem (env knobs BA_SIDE, BA_VIEWS, BA_REFINE, BA_PTS, see below):
// cameras, intrinsics, points, observation indices and pixels, the prior, the policy,
// the sensors, and (side, views, refine_mask) for the print.
struct TimingProblem {
    cams: Vec<f32>, intr: Vec<f32>, pts: Vec<f32>, idx: Vec<u32>, px: Vec<f32>, prior: Vec<f32>, policy: [f32; 7],
    sensors: Vec<i32>, side: usize, views: String, refine_mask: u32,
}

fn timing_problem() -> TimingProblem {
    let env = |k: &str| std::env::var(k).ok();
    timing_problem_of(env("BA_SIDE").and_then(|v| v.parse().ok()).unwrap_or(40), &env("BA_VIEWS").unwrap_or_else(|| "9".into()),
        env("BA_REFINE").and_then(|v| v.parse().ok()).unwrap_or(0))
}

fn timing_problem_of(side: usize, views: &str, refine_mask: u32) -> TimingProblem {
    let views = views.to_string();
    let (v_lo, v_hi): (usize, usize) = match views.split_once('-') {
        Some((a, b)) => (a.parse().unwrap(), b.parse().unwrap()),
        None => { let v = views.parse().unwrap(); (v, v) }
    };
    let n_cam = side * side;
    let mut rng = Lcg(17);
    let mut cams = Vec::new();
    let mut intr = Vec::new();
    for c in 0..n_cam {
        let (x, y) = ((c % side) as f32, (c / side) as f32);
        cams.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, -x, -y, 10.0]);
        intr.extend_from_slice(&[800.0, 800.0, 320.0, 240.0]);
    }
    let (mut pts, mut idx, mut px) = (Vec::new(), Vec::new(), Vec::new());
    let n_pts = n_cam * std::env::var("BA_PTS").ok().and_then(|v| v.parse().ok()).unwrap_or(70);
    let mut nb: Vec<(isize, isize)> = Vec::new();
    for p in 0..n_pts {
        let (x, y, z) = (rng.next() * 0.5 * side as f64 + 0.5 * side as f64, rng.next() * 0.5 * side as f64 + 0.5 * side as f64, 0.5 * rng.next());
        let (cx0, cy0) = (x.round() as isize, y.round() as isize);
        nb.clear();
        for dy in -1..=1 { for dx in -1..=1 {
            let (gx, gy) = (cx0 + dx, cy0 + dy);
            if gx < 0 || gy < 0 || gx >= side as isize || gy >= side as isize { continue }
            nb.push((gx, gy));
        }}
        if v_hi < 9 {
            // k of the neighbourhood's cameras, drawn without replacement, kept in grid order.
            let k = (v_lo + ((rng.next() * 0.5 + 0.5) * (v_hi - v_lo + 1) as f64) as usize).min(v_hi).min(nb.len());
            for i in 0..k {
                let j = i + (((rng.next() * 0.5 + 0.5) * (nb.len() - i) as f64) as usize).min(nb.len() - i - 1);
                nb.swap(i, j);
            }
            nb.truncate(k);
            nb.sort_unstable_by_key(|&(gx, gy)| (gy, gx));
        }
        assert!(!nb.is_empty());
        for &(gx, gy) in &nb {
            let c = gy as usize * side + gx as usize;
            let (u, v) = (800.0 * (x - gx as f64) / (z + 10.0) + 320.0, 800.0 * (y - gy as f64) / (z + 10.0) + 240.0);
            idx.extend_from_slice(&[c as u32, p as u32]);
            px.extend_from_slice(&[(u + 0.3 * rng.next()) as f32, (v + 0.3 * rng.next()) as f32]);
        }
        pts.extend_from_slice(&[(x + 0.01 * rng.next()) as f32, (y + 0.01 * rng.next()) as f32, (z + 0.01 * rng.next()) as f32]);
    }
    let mut prior = vec![0f32; 31];
    prior[3] = -10.0; prior[4] = 1e4; prior[8] = 1e4; prior[12] = 1e4;
    let policy = [f32::NAN, 1e-6, 200.0, 1.0, 1e-6, f32::NAN, 1.0];
    let sensors = if refine_mask != 0 { vec![0i32; n_cam] } else { Vec::new() };
    TimingProblem { cams, intr, pts, idx, px, prior, policy, sensors, side, views, refine_mask }
}

// A realistic aerial bundle adjustment, timed by phase:
// cargo test -p reconstruction --release -- --ignored --nocapture bundle_adjust_timing
// Knobs (env): BA_SIDE (grid side, 40 ⇒ 1,600 cameras), BA_VIEWS (views per point: 9, the
// 3×3 neighbourhood, or a range such as 3-5, drawn per point), BA_REFINE (refine_mask;
// with it every camera shares sensor 0), BA_PTS (points per camera, 70), BA_REPS. It
// prints an FNV-1a hash of the whole output (the f32 bits), which a same-bits change must
// leave as it was.
#[test]
#[ignore]
fn bundle_adjust_timing() {
    let env = |k: &str| std::env::var(k).ok();
    let TimingProblem { cams, intr, pts, idx, px, prior, policy, sensors, side, views, refine_mask } = timing_problem();
    let n_cam = side * side;
    let n_pts = pts.len() / 3;
    // BA_REPS: run it that many times and report the fastest (the phases of that run).
    let reps: usize = env("BA_REPS").and_then(|v| v.parse().ok()).unwrap_or(1);
    // BA_WEIGHT: every observation's weight (both axes), as a run with a detection scale
    // factor f passes 1/f² for its ties; unset ⇒ no weights. BA_WEIGHT_MIX: that share of
    // the points (every k-th) gets 1/4 of it, as coarse keypoints under the scale weight.
    let wt: Option<f32> = env("BA_WEIGHT").and_then(|v| v.parse().ok());
    let mix: usize = env("BA_WEIGHT_MIX").and_then(|v| v.parse().ok()).unwrap_or(0);
    let weights: Vec<f32> = match wt {
        None => Vec::new(),
        Some(w) => (0..idx.len() / 2).flat_map(|o| {
            let v = if mix > 0 && (idx[2 * o + 1] as usize).is_multiple_of(mix) { 0.25 * w } else { w };
            [v, v]
        }).collect(),
    };
    let mut best: Option<(std::time::Duration, [f64; prof::N], Vec<f32>)> = None;
    // The first run orders the camera graph; the later ones reuse its ordering
    // (sparse_chol.rs `new_or_kept`), as a sparse run's later calls on one graph do.
    crate::sparse_chol::Symbolic::forget();
    let mut first = 0.0;
    for rep in 0..reps {
        prof::take();
        let t = std::time::Instant::now();
        let out = bundle_adjust(&cams, &intr, &pts, &idx, &px, &weights, &[], &[], &prior, 30, &sensors, refine_mask, &policy, &[], &[]);
        let (total, ph) = (t.elapsed(), prof::take());
        if rep == 0 { first = total.as_secs_f64() }
        if let Some((_, _, o)) = &best { assert!(o.iter().zip(&out).all(|(a, b)| a.to_bits() == b.to_bits()), "runs differ"); }
        if best.as_ref().is_none_or(|b| total < b.0) { best = Some((total, ph, out)); }
    }
    let (total, ph, out) = best.unwrap();
    let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
    let hash = out.iter().fold(0xcbf29ce484222325u64, |h, v| {
        v.to_bits().to_le_bytes().iter().fold(h, |h, &b| (h ^ b as u64).wrapping_mul(0x100000001b3))
    });
    println!("{n_cam} cameras, {n_pts} points, {} observations, views {views}, refine {refine_mask}, weight {wt:?} mix {mix}: {total:?}, rms {:.3} → {:.3}, {} solves",
        idx.len() / 2, out[base], out[base + 1], out[base + 5]);
    // Setup (prof slots 5–14): Plan::new (slot 12) holds the pattern, the ordering, the
    // Schur order and the RangePlan; its rest is what is left of it.
    let phases: f64 = ph[..5].iter().sum();
    let setup = ph[5] + ph[6] + ph[12] + ph[13] + ph[14];
    let mut parts = ph[5..].to_vec();
    parts[7] = ph[12] - ph[7..12].iter().sum::<f64>();
    let untimed = total.as_secs_f64() - phases - setup;
    println!("  phases (s): cost {:.2}, assemble {:.2}, schur {:.2}, solve {:.2}, back-substitute + trial cost {:.2}, setup {setup:.3}, untimed {untimed:.2}",
        ph[0], ph[1], ph[2], ph[3], ph[4]);
    println!("  setup (s): {}", prof::SETUP.iter().zip(&parts).map(|(k, v)| format!("{k} {v:.4}")).collect::<Vec<_>>().join(", "));
    println!("  output hash {hash:016x}");
    println!("TIMING side={side} views={views} refine={refine_mask} total={:.3} cost={:.3} assemble={:.3} schur={:.3} solve={:.3} back={:.3} untimed={untimed:.3} setup={setup:.3} first={first:.3} {} hash={hash:016x}",
        total.as_secs_f64(), ph[0], ph[1], ph[2], ph[3], ph[4], prof::SETUP.iter().zip(&parts).map(|(k, v)| format!("s_{k}={v:.4}")).collect::<Vec<_>>().join(" "));
}

// The shape of the sparse factor's elimination tree on the timing test's problem (same
// knobs): cargo test -p reconstruction --release -- --ignored --nocapture elimination_tree_shape
#[test]
#[ignore]
fn elimination_tree_shape() {
    let TimingProblem { cams, intr, pts, idx, px, prior, sensors, side, views, refine_mask, .. } = timing_problem();
    let (problem, _, _) = Problem::parse(&wide(&cams), &wide(&intr), &wide(&pts), &idx, &px, &[], &[], &[], &wide(&prior), &[], &[], &[], &[]).unwrap();
    let layout = Layout::new(&problem, &sensors, refine_mask, &[], &[]);
    let pattern = layout.pattern(&problem, true);
    let t = std::time::Instant::now();
    let mut sym = crate::sparse_chol::Symbolic::new(&pattern, usize::MAX).unwrap();
    if let Some(share) = std::env::var("BA_TASK_SHARE").ok().and_then(|v| v.parse().ok()) { sym.set_task_share(share) }
    crate::sparse_chol::Symbolic::forget();
    let _ = crate::sparse_chol::Symbolic::new_or_kept(&pattern, usize::MAX);
    let kept = crate::sparse_chol::Symbolic::kept_bytes();
    println!("{} cameras, views {views}, refine {refine_mask}: n {}, ordering {:?}, {:.0} MB of factor, {:.2} MB kept between calls\n{}",
        side * side, pattern.n, t.elapsed(), sym.factor_bytes() as f64 / 1e6, kept as f64 / 1e6, sym.tree_shape());
    // One factorisation of a random SPD fill of the same pattern, best of 5: the scatter,
    // the factor one supernode after another and by the tree, and the substitutions.
    let vals = spd_fill(&pattern, 1, 0.05);
    let b: Vec<f64> = (0..pattern.n).map(|i| (i as f64 * 0.37).sin()).collect();
    let mut best = [f64::MAX; 4];
    let mut bits: Option<Vec<u64>> = None;
    for _ in 0..5 {
        for tree in [false, true] {
            let (ts, tf, v) = sym.factor_timed(&pattern, &vals, tree);
            best[0] = best[0].min(ts);
            best[1 + tree as usize] = best[1 + tree as usize].min(tf);
            let vb: Vec<u64> = v.iter().map(|x| x.to_bits()).collect();
            if let Some(w) = &bits { assert!(*w == vb, "tree and loop factors differ") } else { bits = Some(vb) }
            let t = std::time::Instant::now();
            let _ = sym.with_vals_solve(v, &pattern, &b);
            best[3] = best[3].min(t.elapsed().as_secs_f64());
        }
    }
    println!("  one factorisation (s): scatter {:.4}, factor by supernode {:.4}, by tree {:.4}, substitutions {:.4}",
        best[0], best[1], best[2], best[3]);
}

// cargo test -p reconstruction --release -- --ignored --nocapture sparse_cholesky_timing
#[test]
#[ignore]
fn sparse_cholesky_timing() {
    use crate::sparse_chol::Symbolic;
    for (rows, cols, radius) in [(30, 30, 3), (40, 40, 3), (50, 50, 3), (55, 55, 3)] {
        let pat = aerial_pattern(rows, cols, radius, 6);
        let vals = spd_fill(&pat, 1, 0.05);
        let mut rng = Lcg(2);
        let b: Vec<f64> = (0..pat.n).map(|_| rng.next()).collect();
        let t = std::time::Instant::now();
        let sym = Symbolic::new(&pat, usize::MAX).unwrap();
        let t_sym = t.elapsed();
        let t = std::time::Instant::now();
        let f = sym.factor(&pat, &vals).unwrap();
        let t_fac = t.elapsed();
        let t = std::time::Instant::now();
        let _x = f.solve(&pat, &b);
        let t_sol = t.elapsed();
        let a_blocks = pat.cols.len();
        let t = std::time::Instant::now();
        let mut y = vec![0f64; pat.n];
        for _ in 0..20 { pat.matvec(&vals, &b, &mut y) }
        let t_mv = t.elapsed() / 20;
        let (n_sn, mean_w) = sym.supernode_stats();
        println!("{} cameras (n {}): A {} blocks, L {} blocks ({:.0} MB), {n_sn} supernodes ({mean_w:.1} blocks wide); ordering {t_sym:?}, factor {t_fac:?} ({:.2} GFLOP/s of {:.2} GFLOP), solve {t_sol:?}; one matvec {t_mv:?}",
            rows * cols, pat.n, a_blocks, sym.fill_blocks, sym.factor_bytes() as f64 / 1e6,
            sym.flops() / t_fac.as_secs_f64() / 1e9, sym.flops() / 1e9);
    }
}

#[test]
fn block_ic0_is_exact_without_fill_and_beats_jacobi_with_it() {
    // A chain (block tridiagonal) has no fill: IC(0) is the Cholesky factor itself.
    let chain = BlockPattern::new(vec![6; 50], |r, touch| {
        if r > 0 { touch(r - 1); }
        if r + 1 < 50 { touch(r + 1); }
    });
    let vals = spd_fill(&chain, 3, 0.05);
    let b: Vec<f64> = (0..chain.n).map(|i| (i as f64 * 0.37).sin()).collect();
    let exact = chol_solve(chain.n, &chain.to_dense(&vals), &b).unwrap();
    let ic = BlockIc::new(&chain, &vals).expect("SPD chain factorises");
    match pcg_core_with(chain.n, |x, y| chain.matvec(&vals, x, y), &chain.diag_blocks(&vals), Some(&ic), &b, 1e-10, 50) {
        PcgResult::Converged(x, it) => {
            assert!(it <= 2, "IC(0) is exact on a chain, took {it} iterations");
            let err = x.iter().zip(&exact).map(|(u, v)| (u - v).abs()).fold(0.0, f64::max);
            assert!(err < 1e-9, "max error {err}");
        }
        _ => panic!("did not converge"),
    }
    // A ring with groups (fill dropped): same answer as Cholesky, fewer iterations.
    let n_cam = 200;
    let mut dims = vec![6usize; n_cam];
    dims.extend([3, 3]);
    let ring = BlockPattern::new(dims, |r, touch| {
        if r < n_cam { for d in 1..=6 { touch((r + d) % n_cam); touch((r + n_cam - d) % n_cam); } }
        else { for c in 0..n_cam { touch(c); } }
        touch(n_cam); touch(n_cam + 1);
    });
    let vals = spd_fill(&ring, 8, 0.02);
    let b: Vec<f64> = (0..ring.n).map(|i| (i as f64 * 0.11).cos()).collect();
    let exact = chol_solve(ring.n, &ring.to_dense(&vals), &b).unwrap();
    let iters = |ic: Option<&BlockIc>| match pcg_core_with(ring.n, |x, y| ring.matvec(&vals, x, y), &ring.diag_blocks(&vals), ic, &b, 1e-10, 5000) {
        PcgResult::Converged(x, it) => {
            let err = x.iter().zip(&exact).map(|(u, v)| (u - v).abs()).fold(0.0, f64::max);
            assert!(err < 1e-7, "max error {err}");
            it
        }
        _ => panic!("did not converge"),
    };
    let ic = BlockIc::new(&ring, &vals).expect("factorises");
    let (jac, icn) = (iters(None), iters(Some(&ic)));
    assert!(icn < jac, "IC(0) {icn} vs block-Jacobi {jac} iterations");
}

// LM gives up only on a step rejected at the largest damping (or one too small to
// move the model): one iteration's tries reach LAMBDA_MAX from λ's floor. A fixed 8
// tries reached ~20 from λ's working level, and left BAL's largest Ladybug problems at
// ×28 Ceres' cost (docs/METHODS.md §4.5).
// The lens's derivatives against central differences of the projection itself, for
// Brown (radial + decentring) and Kannala–Brandt, over points across a wide frame.
#[test]
fn the_lens_jacobian_is_the_projections_derivative() {
    let value = |a: f64, b: f64, k: &[f64; 4], p: &[f64; 2], fe: bool| -> (f64, f64) {
        let (m, _, _) = lens_factor(a * a + b * b, k, fe);
        distort_norm(a, b, m, p)
    };
    let h = 1e-6;
    let cases: [([f64; 4], [f64; 2], bool); 3] = [
        ([-0.12, 0.05, -0.01, 0.0], [0.0021, -0.0008], false),
        ([0.04, -0.22, 0.33, 0.0], [-0.003, 0.0015], false),
        ([0.02, -0.01, 0.003, -0.0005], [0.0, 0.0], true),
    ];
    for (k, p, fe) in cases {
        for &(a, b) in &[(0.31, -0.22), (-0.6, 0.45), (0.05, 0.9), (-0.8, -0.7)] {
            let dj = distort_jac(a, b, &k, &p, fe);
            let (x0, y0) = value(a, b, &k, &p, fe);
            assert!((dj.xd - x0).abs() < 1e-15 && (dj.yd - y0).abs() < 1e-15);
            let near = |num: f64, ana: f64, what: &str| {
                assert!((num - ana).abs() < 1e-6 * (1.0 + ana.abs()), "{what} at ({a},{b}) fisheye {fe}: {num} vs {ana}");
            };
            let (xp, yp) = value(a + h, b, &k, &p, fe); let (xm, ym) = value(a - h, b, &k, &p, fe);
            near((xp - xm) / (2.0 * h), dj.j[0][0], "dxd/da"); near((yp - ym) / (2.0 * h), dj.j[1][0], "dyd/da");
            let (xp, yp) = value(a, b + h, &k, &p, fe); let (xm, ym) = value(a, b - h, &k, &p, fe);
            near((xp - xm) / (2.0 * h), dj.j[0][1], "dxd/db"); near((yp - ym) / (2.0 * h), dj.j[1][1], "dyd/db");
            for i in 0..4 {
                let (mut kp, mut km) = (k, k); kp[i] += h; km[i] -= h;
                let (xp, yp) = value(a, b, &kp, &p, fe); let (xm, ym) = value(a, b, &km, &p, fe);
                near((xp - xm) / (2.0 * h), a * dj.dk[i], "dxd/dk"); near((yp - ym) / (2.0 * h), b * dj.dk[i], "dyd/dk");
            }
            if !fe {
                for i in 0..2 {
                    let (mut pp, mut pm) = (p, p); pp[i] += h; pm[i] -= h;
                    let (xp, yp) = value(a, b, &k, &pp, fe); let (xm, ym) = value(a, b, &k, &pm, fe);
                    near((xp - xm) / (2.0 * h), dj.dp[0][i], "dxd/dp"); near((yp - ym) / (2.0 * h), dj.dp[1][i], "dyd/dp");
                }
            }
        }
    }
}

#[test]
fn lm_tries_reach_the_largest_damping() {
    let (mut lambda, mut tries) = (LAMBDA_MIN, 1);
    while lambda < LAMBDA_MAX { lambda = (lambda * 4.0).min(LAMBDA_MAX); tries += 1; }
    assert!(tries <= LM_MAX_TRIES, "{tries} tries from {LAMBDA_MIN:e} to {LAMBDA_MAX:e}, {LM_MAX_TRIES} allowed");
}

// Points started at 1 % of their depth, on camera 0's rays: the first steps throw
// them far off, and LM has to damp its way back to the exact solution.
#[test]
fn lm_converges_from_points_started_near_a_camera() {
    let n_cam = 8;
    let mut rng = Lcg(5);
    let (mut cams, mut intr) = (Vec::new(), Vec::new());
    for c in 0..n_cam {
        cams.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, -(c as f32), 0.0, 0.0]);
        intr.extend_from_slice(&[1000.0, 1000.0, 0.0, 0.0]);
    }
    let (mut pts, mut idx, mut px) = (Vec::new(), Vec::new(), Vec::new());
    let n_pts = 200;
    for p in 0..n_pts {
        let truth = [3.5 + 4.0 * rng.next(), 3.0 * rng.next(), 10.0 + 2.0 * rng.next()];
        for c in 0..n_cam {
            let x = truth[0] - c as f64;
            idx.extend_from_slice(&[c as u32, p as u32]);
            px.extend_from_slice(&[(1000.0 * x / truth[2]) as f32, (1000.0 * truth[1] / truth[2]) as f32]);
        }
        // Every 10th point at 1 % of its depth along camera 0's ray; the rest close.
        let s = if p % 10 == 0 { 0.01 } else { 1.0 + 0.01 * rng.next() };
        pts.extend(truth.iter().map(|v| (v * s) as f32));
    }
    let mut fixed = vec![0u8; n_cam];
    fixed[0] = 1;
    fixed[1] = 1; // two fixed cameras hold the gauge, scale included
    let solver = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1e-12, f32::NAN, f32::NAN, f32::NAN, 0.0];
    let out = bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &[], 100, &[], 0, &solver, &fixed, &[]);
    let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
    let (before, after) = (out[base], out[base + 1]);
    assert!(after < 1e-2, "rms {before} → {after} px after {} iterations", out.len() - base - 4 - BA_STATS_LEN);
}

// The state crosses the call in f64 both ways: a solved block handed back starts exactly
// where the solve ended, its cost to the last bit. In f32 a block 1 km from the origin
// rounds by ~6e-5 m, ~0.006 px at this focal and depth, and the second call starts
// elsewhere.
#[test]
fn a_solved_state_comes_back_at_full_precision() {
    let n_cam = 8;
    let n_pts = 200;
    let off = [1000.0, -700.0, 300.0];
    let mut rng = Lcg(17);
    let (mut cams, mut intr) = (Vec::new(), Vec::new());
    for c in 0..n_cam {
        // R = I, t = −C: the centres along x, the block `off` from the origin.
        cams.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, -(c as f64) - off[0], -off[1], -off[2]]);
        intr.extend_from_slice(&[1000.0, 1000.0, 0.0, 0.0]);
    }
    let (mut pts, mut idx, mut px) = (Vec::new(), Vec::new(), Vec::new());
    for p in 0..n_pts {
        let x = [3.5 + 4.0 * rng.next(), 3.0 * rng.next(), 10.0 + 2.0 * rng.next()];
        for c in 0..n_cam {
            idx.extend_from_slice(&[c as u32, p as u32]);
            px.extend_from_slice(&[(1000.0 * (x[0] - c as f64) / x[2] + 0.5 * rng.next()) as f32,
                                   (1000.0 * x[1] / x[2] + 0.5 * rng.next()) as f32]);
        }
        pts.extend((0..3).map(|k| x[k] + off[k] + 0.01 * rng.next()));
    }
    let fixed = { let mut f = vec![0u8; n_cam]; f[0] = 1; f[1] = 1; f };
    let solver = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1e-12, f32::NAN, f32::NAN, f32::NAN, 0.0];
    let solve = |c: &[f64], p: &[f64]| crate::bundle::bundle_adjust(c, &intr, p, &idx, &px, &[], &[], &[], &[], 100, &[], 0,
        &solver, &fixed, &[]);
    let first = solve(&cams, &pts);
    let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
    let again = solve(&first[..n_cam * 12], &first[n_cam * 12..n_cam * 12 + n_pts * 3]);
    assert!(first[base + 1] < first[base] && first[base + 1] > 0.1, "rms {} → {} px", first[base], first[base + 1]);
    assert_eq!(again[base].to_bits(), first[base + 1].to_bits(),
        "the second call starts at {} px, the first ended at {} px", again[base], first[base + 1]);
}

// A far point (its block's entries ~(f/z)² ≈ 1e-8) is as invertible as a near one:
// an absolute determinant floor refused it at every iteration's first try, so the
// damping never fell and the whole model crept. With the scale-free test LM reaches
// the exact solution in the iterations a model without the point needs.
#[test]
fn a_far_point_does_not_hold_back_the_damping() {
    let n_cam = 8;
    let run = |far: bool| {
        let mut rng = Lcg(11);
        let (mut cams, mut intr) = (Vec::new(), Vec::new());
        for c in 0..n_cam {
            cams.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, -(c as f32), 0.0, 0.0]);
            intr.extend_from_slice(&[1000.0, 1000.0, 0.0, 0.0]);
        }
        let (mut pts, mut idx, mut px) = (Vec::new(), Vec::new(), Vec::new());
        let mut truths: Vec<[f64; 3]> = (0..100).map(|_| [3.5 + 4.0 * rng.next(), 3.0 * rng.next(), 10.0 + 2.0 * rng.next()]).collect();
        if far { truths.push([2e5, 1e5, 1e7]); }
        for (p, truth) in truths.iter().enumerate() {
            for c in 0..n_cam {
                let x = truth[0] - c as f64;
                idx.extend_from_slice(&[c as u32, p as u32]);
                px.extend_from_slice(&[(1000.0 * x / truth[2]) as f32, (1000.0 * truth[1] / truth[2]) as f32]);
            }
            pts.extend(truth.iter().map(|v| (v * (1.0 + 0.01 * rng.next())) as f32));
        }
        let mut fixed = vec![0u8; n_cam];
        fixed[0] = 1;
        fixed[1] = 1;
        let solver = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1e-12, f32::NAN, f32::NAN, f32::NAN, 0.0];
        let out = bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &[], 50, &[], 0, &solver, &fixed, &[]);
        let base = n_cam * 12 + truths.len() * 3 + n_cam * 8;
        (out[base + 1], out.len() - base - 4 - BA_STATS_LEN)
    };
    let ((near_rms, near_it), (far_rms, far_it)) = (run(false), run(true));
    assert!(near_rms < 1e-2 && far_rms < 1e-2, "rms {near_rms} / {far_rms} px");
    assert!(far_it <= near_it + 2, "{far_it} iterations with the far point, {near_it} without");
}

// A point whose block cannot be inverted refuses the try and is counted in the solver
// stats (point_fail_tries, point_fail_points). The multiplicative damping keeps a rank-2
// block invertible down to the damping floor (det/diag ≈ λ); a rank-1 one fails inv3 below
// λ ≈ 6e-8 (det/diag ≈ 3λ²): a point seen once, by a turned camera (all three of its
// Jacobian's entries non-zero), its observation weighted along x alone.
#[test]
fn a_point_that_cannot_be_inverted_is_counted() {
    let n_cam = 9;
    // Camera 8: turned 0.3 rad about (1, 1, 1)/√3, centre at (4, 1, 0).
    let r8 = so3_exp(&[0.3 / 3f64.sqrt(); 3]);
    let t8 = { let c = mat3_vec(&r8, &[4.0, 1.0, 0.0]); [-c[0], -c[1], -c[2]] };
    let project = |c: usize, x: &[f64; 3]| -> [f64; 2] {
        let q = if c < 8 { [x[0] - c as f64, x[1], x[2]] } else {
            let q = mat3_vec(&r8, x);
            [q[0] + t8[0], q[1] + t8[1], q[2] + t8[2]]
        };
        [1000.0 * q[0] / q[2], 1000.0 * q[1] / q[2]]
    };
    let run = |degenerate: bool| {
        let mut rng = Lcg(11);
        let (mut cams, mut intr) = (Vec::new(), Vec::new());
        for c in 0..n_cam {
            if c < 8 { cams.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, -(c as f32), 0.0, 0.0]); }
            else {
                for row in &r8 { for &v in row { cams.push(v as f32); } }
                for &v in &t8 { cams.push(v as f32); }
            }
            intr.extend_from_slice(&[1000.0, 1000.0, 0.0, 0.0]);
        }
        let (mut pts, mut idx, mut px, mut wt) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        let truths: Vec<[f64; 3]> = (0..100).map(|_| [3.5 + 4.0 * rng.next(), 3.0 * rng.next(), 10.0 + 2.0 * rng.next()]).collect();
        for (p, truth) in truths.iter().enumerate() {
            for c in 0..n_cam {
                let uv = project(c, truth);
                idx.extend_from_slice(&[c as u32, p as u32]);
                px.extend_from_slice(&[uv[0] as f32, uv[1] as f32]);
                wt.extend_from_slice(&[1.0, 1.0]);
            }
            pts.extend(truth.iter().map(|v| (v * (1.0 + 0.2 * rng.next())) as f32));
        }
        let mut n_pts = truths.len();
        if degenerate {
            let uv = project(8, &[5.0, 2.0, 11.0]);
            idx.extend_from_slice(&[8, n_pts as u32]);
            px.extend_from_slice(&[uv[0] as f32 + 3.0, uv[1] as f32]);
            wt.extend_from_slice(&[1.0, 1e-20]); // (a weight of 0 reads as 1)
            pts.extend_from_slice(&[5.0, 2.0, 11.0]);
            n_pts += 1;
        }
        let mut fixed = vec![0u8; n_cam];
        fixed[0] = 1;
        fixed[1] = 1;
        // Slot 4 = 0: no stop rule, so the damping falls far enough for the rank-1 block to
        // fail (a positive tolerance is floored at DIRECT_FUNCTION_TOL on an exact solve).
        let solver = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, 0.0, f32::NAN, f32::NAN, f32::NAN, 0.0];
        let out = bundle_adjust(&cams, &intr, &pts, &idx, &px, &wt, &[], &[], &[], 50, &[], 0, &solver, &fixed, &[]);
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        (out[base + 1], out[base + 4 + 10], out[base + 4 + 11])
    };
    let (rms, tries, points) = run(false);
    assert_eq!((tries, points), (0.0, 0.0), "no refused try without the degenerate point (rms {rms})");
    let (rms, tries, points) = run(true);
    assert!(tries > 0.0, "the rank-1 point refuses a try (rms {rms})");
    assert_eq!(points, tries, "one point refused each try");
}

// A camera ring above DENSE_MAX_N (PCG only, no dense matrix ever built) still
// converges: 900 cameras, each point seen by 3–4 neighbours, noisy start.
#[test]
fn large_bundle_adjust_converges_without_a_dense_system() {
    let n_cam = 900;
    let mut rng = Lcg(9);
    let mut cams = Vec::new();
    let mut intr = Vec::new();
    for c in 0..n_cam {
        let x = c as f32 * 0.5;
        cams.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, -x, 0.0, 10.0]);
        intr.extend_from_slice(&[800.0, 800.0, 320.0, 240.0]);
    }
    let (mut pts, mut idx, mut px) = (Vec::new(), Vec::new(), Vec::new());
    let n_pts = n_cam * 6;
    for p in 0..n_pts {
        let c0 = p / 6;
        let (x, y, z) = (c0 as f64 * 0.5 + 0.2 * rng.next(), 2.0 * rng.next(), 1.0 * rng.next());
        for c in c0..(c0 + 3 + p % 2).min(n_cam) {
            let cx = c as f64 * 0.5;
            let (u, v) = (800.0 * (x - cx) / (z + 10.0) + 320.0, 800.0 * y / (z + 10.0) + 240.0);
            idx.extend_from_slice(&[c as u32, p as u32]);
            px.extend_from_slice(&[u as f32, v as f32]);
        }
        pts.extend_from_slice(&[(x + 0.02 * rng.next()) as f32, (y + 0.02 * rng.next()) as f32, (z + 0.02 * rng.next()) as f32]);
    }
    // The first camera's pose anchors the gauge loosely through a prior.
    let mut prior = vec![0f32; 31];
    prior[1] = 0.0; prior[2] = 0.0; prior[3] = -10.0; prior[4] = 1e4; prior[8] = 1e4; prior[12] = 1e4;
    let out = bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &prior, 10, &[], 0, &[], &[], &[]);
    let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
    let (before, after) = (out[base], out[base + 1]);
    let n_red = out[base + 4] as usize;
    assert!(n_red > DENSE_MAX_N, "test must exercise the PCG-only path (n = {n_red})");
    assert_eq!(out[base + 6], 0.0, "no Cholesky solve above DENSE_MAX_N");
    assert!(after < 0.2 * before && after < 0.5, "rms {before} → {after}");
    // An all-zero fixed mask is the all-free solve, bit for bit.
    let zeros = vec![0u8; n_cam];
    assert_eq!(bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &prior, 10, &[], 0, &[], &zeros, &[]), out);
    // A local window: cameras outside 300..340 fixed. They keep their exact poses,
    // and the window still converges against them.
    let mut fixed = vec![1u8; n_cam];
    for c in 300..340 { fixed[c] = 0; }
    let loc = bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &[], 10, &[], 0, &[], &fixed, &[]);
    for c in [0usize, 299, 340, 899] { assert_eq!(&loc[c * 12..c * 12 + 12], &cams[c * 12..c * 12 + 12], "fixed camera {c} moved"); }
    assert_ne!(&loc[310 * 12..310 * 12 + 12], &cams[310 * 12..310 * 12 + 12], "a window camera should move");
    assert_eq!(loc[base + 4] as usize, 6 * 40, "the reduced system holds the window only");
    assert!(loc[base + 1] < loc[base], "window RMS {} → {}", loc[base], loc[base + 1]);
    // The IC(0) preconditioner (solver slot 5) converges too, with fewer CG iterations.
    let solver = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1.0];
    let ic = bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &prior, 10, &[], 0, &solver, &[], &[]);
    let after_ic = ic[base + 1];
    assert!(after_ic < 0.2 * before && after_ic < 0.5, "IC rms {before} → {after_ic}");
    assert!(ic[base + 11] < out[base + 11], "CG iterations: IC {} vs Jacobi {}", ic[base + 11], out[base + 11]);
    // The sparse direct solve (slot 6): converges, every solve direct, no CG at all.
    let direct = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1.0];
    let d = bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &prior, 10, &[], 0, &direct, &[], &[]);
    assert!(d[base + 1] < 0.2 * before && d[base + 1] < 0.5, "direct rms {before} → {}", d[base + 1]);
    assert_eq!(d[base + 6], d[base + 5], "every solve direct");
    assert_eq!(d[base + 11], 0.0, "no CG iterations");
}

#[test]
fn small_systems_stay_on_cholesky() {
    let (n, a, b, blocks) = ba_like(10, 3);
    assert!(n < PCG_MIN_N);
    let mut st = SolveStats::default();
    assert_eq!(solve_reduced(n, &a, &b, &blocks, &SolverOpts::DEFAULT, &mut st).unwrap(), chol_solve_owned(n, a.to_vec(), &b).unwrap());
    assert_eq!((st.solves, st.cholesky), (1, 1));
}

// The dense reduced solve factors in place with four-lane sums: the solution of A·x = b
// to rounding (residual against A itself, and the scalar chol_solve's answer), and None
// where A is not positive-definite, as chol_solve.
#[test]
fn the_in_place_dense_cholesky_solves_the_system() {
    for (cams, seed) in [(10usize, 3u64), (40, 7), (1, 2)] {
        let (n, a, b, _) = ba_like(cams, seed);
        let x = chol_solve_owned(n, a.to_vec(), &b).expect("SPD");
        let r = (0..n).map(|i| ((0..n).map(|j| a[i * n + j] * x[j]).sum::<f64>() - b[i]).abs()).fold(0.0, f64::max);
        let bmax = b.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        assert!(r <= 1e-10 * bmax, "n {n}: residual {r:e}");
        let x0 = chol_solve(n, &a, &b).unwrap();
        let d = x.iter().zip(&x0).map(|(u, v)| (u - v).abs()).fold(0.0, f64::max);
        let xmax = x0.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        assert!(d <= 1e-9 * xmax, "n {n}: differs from the scalar factor by {d:e}");
    }
    // Indefinite: a 2×2 with a negative eigenvalue.
    assert!(chol_solve_owned(2, vec![1.0, 2.0, 2.0, 1.0], &[1.0, 1.0]).is_none());
    assert!(chol_solve(2, &[1.0, 2.0, 2.0, 1.0], &[1.0, 1.0]).is_none());
}

// A grid of cameras 10 above rough ground, each tilted up to 0.15 rad about x and y, a
// point seen by its 3×3 neighbourhood; the shared focal 1 % off and refined (one
// intrinsics group): (cameras, intrinsics, points, observation index, pixels). The tilts
// matter: cameras of one orientation on a plane leave the focal free (depths and focal
// scale together and every pixel stays), so a solve would wander along that valley.
fn focal_grid(side: usize, seed: u64) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<u32>, Vec<f32>) {
    let n_cam = side * side;
    let mut rng = Lcg(seed);
    let (mut cams, mut intr, mut rot) = (Vec::new(), Vec::new(), Vec::new());
    for c in 0..n_cam {
        let (x, y) = ((c % side) as f64, (c / side) as f64);
        let (a, b) = (0.15 * rng.next(), 0.15 * rng.next());
        let (ca, sa, cb, sb) = (a.cos(), a.sin(), b.cos(), b.sin());
        // R = Rx(a)·Ry(b); t = −R·C with the centre C = (x, y, −10).
        let r = [[cb, 0.0, sb], [sa * sb, ca, -sa * cb], [-ca * sb, sa, ca * cb]];
        let ctr = [x, y, -10.0];
        let t: Vec<f64> = (0..3).map(|i| -(r[i][0] * ctr[0] + r[i][1] * ctr[1] + r[i][2] * ctr[2])).collect();
        for row in &r { cams.extend(row.iter().map(|v| *v as f32)); }
        cams.extend(t.iter().map(|v| *v as f32));
        rot.push((r, t));
        intr.extend_from_slice(&[808.0, 808.0, 320.0, 240.0]); // truth 800
    }
    let (mut pts, mut idx, mut px) = (Vec::new(), Vec::new(), Vec::new());
    for p in 0..n_cam * 30 {
        let (x, y, z) = (rng.next() * 0.5 * side as f64 + 0.5 * side as f64 - 0.5, rng.next() * 0.5 * side as f64 + 0.5 * side as f64 - 0.5, 1.5 * rng.next());
        let (cx0, cy0) = (x.round() as isize, y.round() as isize);
        for dy in -1..=1 { for dx in -1..=1 {
            let (gx, gy) = (cx0 + dx, cy0 + dy);
            if gx < 0 || gy < 0 || gx >= side as isize || gy >= side as isize { continue }
            let c = gy as usize * side + gx as usize;
            let (r, t) = &rot[c];
            let q: Vec<f64> = (0..3).map(|i| r[i][0] * x + r[i][1] * y + r[i][2] * z + t[i]).collect();
            let (u, v) = (800.0 * q[0] / q[2] + 320.0, 800.0 * q[1] / q[2] + 240.0);
            idx.extend_from_slice(&[c as u32, p as u32]);
            px.extend_from_slice(&[(u + 0.3 * rng.next()) as f32, (v + 0.3 * rng.next()) as f32]);
        }}
        pts.extend_from_slice(&[(x + 0.02 * rng.next()) as f32, (y + 0.02 * rng.next()) as f32, (z + 0.02 * rng.next()) as f32]);
    }
    (cams, intr, pts, idx, px)
}

#[test]
fn the_implicit_solve_reaches_the_direct_solves_minimum() {
    let side = 8;
    let (cams, intr, pts, idx, px) = focal_grid(side, 21);
    let (n_cam, n_pts) = (side * side, pts.len() / 3);
    let sensor = vec![0i32; n_cam];
    let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
    // Slot 0 = 0 puts this small system where the large-system solves run; slot 4 a tight
    // stop, so each run ends at the minimum, not wherever its steps happened to stop.
    let run = |direct: f32, memory_mb: f32| {
        let solver = [0.0, f32::NAN, f32::NAN, f32::NAN, 1e-12, f32::NAN, direct, f32::NAN, f32::NAN, f32::NAN, memory_mb];
        bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &[], 60, &sensor, 1, &solver, &[], &[])
    };
    let d = run(1.0, f32::NAN);
    assert!(d[base + 6] > 0.0 && d[base + 13] == 0.0, "the reference is the direct solve");
    // With the Jacobian cache (the default budget holds it) and without (no budget).
    for (memory_mb, what) in [(f32::NAN, "cached"), (0.0, "re-derived")] {
        let i = run(2.0, memory_mb);
        assert_eq!(i[base + 6], 0.0, "{what}: no Cholesky");
        assert_eq!(i[base + 13], i[base + 5], "{what}: every solve implicit");
        // Preconditioned by S's diagonal blocks (Schur-Jacobi) it takes 271 CG iterations
        // in all here; by B's alone (the points' terms left out) 453.
        assert!(i[base + 11] > 0.0 && i[base + 11] <= 350.0, "{what}: {} CG iterations", i[base + 11]);
        // The direct solve's stop is floored at DIRECT_FUNCTION_TOL, so it may end a
        // little higher; never lower.
        let (rd, ri) = (d[base + 1] as f64, i[base + 1] as f64);
        assert!(rd < 0.5 && ri <= rd * (1.0 + 1e-5) && ri >= rd * (1.0 - 1e-3), "{what}: rms {ri} vs direct {rd}");
        // The refined focal agrees (the camera's effective fx).
        let (fd, fi) = (d[n_cam * 12 + n_pts * 3] as f64, i[n_cam * 12 + n_pts * 3] as f64);
        assert!((fd - 800.0).abs() < 2.0 && (fi - fd).abs() < 0.05, "{what}: focal {fi} vs direct {fd}");
    }
}

// Both exact solves stop by one rule. Points seen by two cameras with both pixels 2 px off
// in opposite directions (δ is 1 px here) sit in Huber's linear part on both views: each
// iteration slides them a little further along their rays (an IRLS step under-shoots on
// |e|) and lowers the robust cost by a few 10⁻⁶, for as long as the solve runs. The sparse direct solve
// stops that tail at DIRECT_FUNCTION_TOL (WARM_FUNCTION_TOL when warm); the dense
// Cholesky of a small reduced system, as exact, must stop at the same iteration, not run
// to the cap at the caller's looser 10⁻⁶.
#[test]
fn the_dense_solve_stops_where_the_sparse_direct_solve_does() {
    let side = 4;
    let (cams, intr, mut pts, mut idx, mut px) = focal_grid(side, 9);
    let n_cam = side * side;
    let mut rng = Lcg(77);
    for k in 0..30 {
        let c = (k * 5) % (n_cam - 1);
        let p = (pts.len() / 3) as u32;
        let (x, y) = ((c % side) as f64 + 0.5, (c / side) as f64 + 0.2 * rng.next());
        pts.extend_from_slice(&[x as f32, y as f32, (0.5 * rng.next()) as f32]);
        for (cc, sgn) in [(c, 1.0), (c + 1, -1.0)] {
            let r = &cams[cc * 12..cc * 12 + 9];
            let t = &cams[cc * 12 + 9..cc * 12 + 12];
            let q: Vec<f64> = (0..3).map(|i| r[3 * i] as f64 * x + r[3 * i + 1] as f64 * y + r[3 * i + 2] as f64 * pts[pts.len() - 1] as f64 + t[i] as f64).collect();
            let (u, v) = (808.0 * q[0] / q[2] + 320.0, 808.0 * q[1] / q[2] + 240.0);
            idx.extend_from_slice(&[cc as u32, p]);
            px.extend_from_slice(&[(u + sgn * 2.0) as f32, (v - sgn * 2.0) as f32]);
        }
    }
    let n_pts = pts.len() / 3;
    let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
    let sensor = vec![0i32; n_cam];
    // Slot 0 = 0 and slot 6 = 1: the same small system on the sparse direct solve.
    let run = |sparse: bool, warm: bool| {
        let nan = f32::NAN;
        let solver = [if sparse { 0.0 } else { nan }, nan, nan, nan, 1e-6, nan, if sparse { 1.0 } else { nan },
                      if warm { 1.0 } else { nan }];
        let out = bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &[], 40, &sensor, 1, &solver, &[], &[]);
        let trace = out.len() - (base + 4 + BA_STATS_LEN);
        (trace, out[base + 5], out[base + 6])
    };
    for warm in [false, true] {
        let (dense_it, dense_solves, _) = run(false, warm);
        let (sparse_it, _, sparse_chol) = run(true, warm);
        assert!(sparse_chol > 0.0, "the reference runs the sparse direct solve");
        assert!(dense_it < 40, "warm {warm}: the dense solve ran to the cap ({dense_solves} solves)");
        assert_eq!(dense_it, sparse_it, "warm {warm}: dense {dense_it} iterations, sparse direct {sparse_it}");
    }
}

#[test]
fn the_direct_solve_turns_implicit_past_the_memory_budget() {
    let side = 6;
    let (cams, intr, pts, idx, px) = focal_grid(side, 5);
    let (n_cam, n_pts) = (side * side, pts.len() / 3);
    let sensor = vec![0i32; n_cam];
    let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
    let run = |memory_mb: f32| {
        let solver = [0.0, f32::NAN, f32::NAN, f32::NAN, 1e-6, f32::NAN, 1.0, f32::NAN, f32::NAN, f32::NAN, memory_mb];
        bundle_adjust(&cams, &intr, &pts, &idx, &px, &[], &[], &[], &[], 20, &sensor, 1, &solver, &[], &[])
    };
    // This scene's direct solve holds a few MB (direct_bytes): within 64 MiB, not 1 MiB.
    let fits = run(64.0);
    assert!(fits[base + 6] > 0.0 && fits[base + 13] == 0.0, "direct within the budget");
    let over = run(1.0);
    assert!(over[base + 6] == 0.0 && over[base + 13] == over[base + 5], "implicit past it");
    assert!(over[base + 1] < 0.5, "and still converges: rms {}", over[base + 1]);
}

#[test]
fn truncated_cg_stops_early_on_a_descent_step() {
    let (n, a, b, blocks) = ba_like(30, 11);
    let diag = dense_diag_blocks(n, &a, &blocks);
    let exact = chol_solve(n, &a, &b).unwrap();
    let q = |x: &[f64]| -> f64 { // xᵀAx − 2bᵀx
        let mut ax = vec![0f64; n];
        dense_matvec(n, &a, x, &mut ax);
        (0..n).map(|i| x[i] * ax[i] - 2.0 * b[i] * x[i]).sum()
    };
    let (PcgResult::Converged(loose, k_loose), PcgResult::Converged(tight, k_tight)) =
        (pcg_truncated(n, |x, y| dense_matvec(n, &a, x, y), &diag, &b, 0.1, 1000),
         pcg_truncated(n, |x, y| dense_matvec(n, &a, x, y), &diag, &b, 1e-12, 1000))
        else { panic!("truncated CG should converge") };
    assert!(k_loose < k_tight, "η 0.1 stops sooner: {k_loose} vs {k_tight} iterations");
    // CG lowers Q monotonically from Q(0) = 0 toward Q(x*) = −bᵀx*: a loose step has
    // gone most of the way, a tight one all of it.
    let (q_loose, q_star) = (q(&loose), q(&exact));
    assert!(q_loose < 0.0 && q_loose > q_star && q_loose < 0.5 * q_star, "Q {q_loose} vs optimum {q_star}");
    let err = tight.iter().zip(&exact).map(|(u, v)| (u - v).abs()).fold(0.0, f64::max);
    assert!(err < 1e-6, "η 1e-12 is the exact step (max |dx| {err:e})");
}

// The memory decision sizes the Schur step's group partials from the pattern alone
// (range_parts_len); it must be what a RangePlan then holds, with many lens groups (each
// camera its own, as BAL) and with one.
#[test]
fn range_parts_len_is_what_the_range_plan_holds() {
    for (n_cam, own_groups) in [(40usize, true), (40, false), (300, true), (7, true)] {
        let n_groups = if own_groups { n_cam } else { 1 };
        let grp = |c: usize| if own_groups { c } else { 0 };
        let mut dims = vec![6usize; n_cam];
        dims.extend(std::iter::repeat_n(3, n_groups));
        // A camera couples with its neighbours within 3 and their groups; a group with
        // what its cameras couple with (bundle.rs build_pattern).
        let near = |c: usize| c.saturating_sub(3)..(c + 4).min(n_cam);
        let pat = BlockPattern::new(dims, |r, touch| {
            let cams: Vec<usize> = if r < n_cam { vec![r] } else { (0..n_cam).filter(|&c| grp(c) == r - n_cam).collect() };
            for c in cams { for c2 in near(c) { touch(c2); touch(n_cam + grp(c2)); } }
        });
        let rp = RangePlan::new(&pat, n_cam, &[], |_, _| {});
        assert_eq!(range_parts_len(&pat, n_cam), (rp.n - 1) * rp.part_len(), "{n_cam} cameras, own groups {own_groups}");
    }
}
