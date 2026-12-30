// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

use super::*;

// Three nadir strips 50–62 m over hilly ground (as lens_sigma_tests), f 1000 px on a
// 1000 × 750 frame, with camera positions in the solve and optionally GCP anchors.
const F: f64 = 1000.0;
const W: f64 = 1000.0;
const H: f64 = 750.0;

struct Rng(u64);
impl Rng {
    fn uniform(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^= z >> 31;
        ((z >> 11) as f64 + 0.5) / (1u64 << 53) as f64
    }
    fn gauss(&mut self) -> f64 { (-2.0 * self.uniform().ln()).sqrt() * (std::f64::consts::TAU * self.uniform()).cos() }
}

fn truth() -> (Vec<(M3, V3)>, Vec<V3>) {
    let nadir: M3 = [[1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, -1.0]];
    let mut cams = Vec::new();
    for strip in 0..3 {
        for k in 0..8 {
            let a = 6f64.to_radians() * if (k + strip) % 2 == 0 { 1.0 } else { -1.0 };
            let r = mat3_mul(&[[1.0, 0.0, 0.0], [0.0, a.cos(), -a.sin()], [0.0, a.sin(), a.cos()]], &nadir);
            let c = [8.0 * k as f64, 15.0 * strip as f64, 50.0 + 6.0 * ((k + strip) % 3) as f64];
            let t = mat3_vec(&r, &c);
            cams.push((r, [-t[0], -t[1], -t[2]]));
        }
    }
    let mut pts = Vec::new();
    for ix in 0..20 { for iy in 0..14 {
        let (x, y) = (-12.0 + 4.0 * ix as f64, -14.0 + 4.2 * iy as f64);
        pts.push([x, y, 8.0 * (0.15 * x).sin() * (0.2 * y).cos()]);
    }}
    (cams, pts)
}

struct Setup {
    // Observation noise and the σ the weights declare for it (px).
    noise_px: f64, declared_px: f64,
    // Camera positions: noise and declared σ (m); a blunder on one of them.
    prior_noise: f64, prior_sigma: f64, prior_blunder: Option<(usize, V3)>,
    // GCP anchors on these points: noise and declared σ (m), a blunder on one.
    gcps: Vec<usize>, gcp_noise: f64, gcp_sigma: f64, gcp_blunder: Option<(usize, V3)>,
    // Self-calibrate the focal.
    refine: bool,
    solver_slots: Vec<(usize, f32)>,
}

impl Default for Setup {
    fn default() -> Self {
        Setup { noise_px: 0.5, declared_px: 0.5, prior_noise: 0.05, prior_sigma: 0.05, prior_blunder: None,
                gcps: Vec::new(), gcp_noise: 0.02, gcp_sigma: 0.02, gcp_blunder: None, refine: false, solver_slots: Vec::new() }
    }
}

struct Solved { cams: Vec<V3>, pts: Vec<V3>, prec: Vec<f64>, n_cam: usize, n_pts: usize, out: Vec<f64> }

const UP: V3 = [0.0, 0.0, 1.0];

fn solve(rng: &mut Rng, s: &Setup) -> Solved {
    let (cams, pts) = truth();
    let (n_cam, n_pts) = (cams.len(), pts.len());
    let (mut obs_idx, mut obs_px) = (Vec::new(), Vec::new());
    for (ci, (r, t)) in cams.iter().enumerate() {
        for (pi, x) in pts.iter().enumerate() {
            let p = mat3_vec(r, x);
            let c = [p[0] + t[0], p[1] + t[1], p[2] + t[2]];
            let (u, v) = (F * c[0] / c[2] + W / 2.0, F * c[1] / c[2] + H / 2.0);
            if u < 0.0 || u > W || v < 0.0 || v > H { continue; }
            obs_idx.extend_from_slice(&[ci as u32, pi as u32]);
            obs_px.extend_from_slice(&[(u + s.noise_px * rng.gauss()) as f32, (v + s.noise_px * rng.gauss()) as f32]);
        }
    }
    let cam_flat: Vec<f64> = cams.iter().flat_map(|(r, t)| r.iter().flatten().chain(t.iter()).copied().collect::<Vec<_>>()).collect();
    let k_flat: Vec<f64> = (0..n_cam).flat_map(|_| [F, F, W / 2.0, H / 2.0]).collect();
    let pt_flat: Vec<f64> = pts.iter().flat_map(|x| *x).collect();
    let obs_w = vec![(1.0 / (s.declared_px * s.declared_px)) as f32; obs_px.len()];
    let mut prior_flat = Vec::new();
    for (ci, (r, t)) in cams.iter().enumerate() {
        let c = mat3_vec(&mat3_transpose(r), t);
        let off = match s.prior_blunder { Some((b, d)) if b == ci => d, _ => [0.0; 3] };
        prior_flat.push(ci as f64);
        for k in 0..3 { prior_flat.push(-c[k] + s.prior_noise * rng.gauss() + off[k]); }
        let w = 1.0 / (s.prior_sigma * s.prior_sigma);
        prior_flat.extend_from_slice(&[w, 0.0, 0.0, 0.0, w, 0.0, 0.0, 0.0, w]);
        prior_flat.extend(std::iter::repeat_n(0f64, 18));
    }
    let (mut anchor_flat, mut anchor_w) = (Vec::new(), Vec::new());
    for &pi in &s.gcps {
        let off = match s.gcp_blunder { Some((b, d)) if b == pi => d, _ => [0.0; 3] };
        anchor_flat.push(pi as f64);
        for k in 0..3 { anchor_flat.push(pts[pi][k] + s.gcp_noise * rng.gauss() + off[k]); }
        let w = (1.0 / (s.gcp_sigma * s.gcp_sigma)) as f32;
        anchor_w.extend_from_slice(&[w, 0.0, 0.0, 0.0, w, 0.0, 0.0, 0.0, w]);
    }
    let mut solver = vec![f32::NAN; 18];
    solver[8] = 0.0; // plain least squares: Gaussian noise has no outliers to bound
    solver[14] = 1.0;
    solver[15] = UP[0] as f32; solver[16] = UP[1] as f32; solver[17] = UP[2] as f32;
    for &(i, v) in &s.solver_slots { solver[i] = v; }
    let sensor = vec![0i32; n_cam];
    let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &obs_idx, &obs_px, &obs_w, &anchor_flat, &anchor_w, &prior_flat,
                            50, &sensor, if s.refine { 1 } else { 0 }, &solver, &[], &[]);
    let centres = (0..n_cam).map(|c| {
        let b = c * 12;
        let r: M3 = [[out[b], out[b + 1], out[b + 2]], [out[b + 3], out[b + 4], out[b + 5]], [out[b + 6], out[b + 7], out[b + 8]]];
        camera_center(&(r, [out[b + 9], out[b + 10], out[b + 11]]))
    }).collect();
    let pts_out = (0..n_pts).map(|i| { let b = n_cam * 12 + i * 3; [out[b], out[b + 1], out[b + 2]] }).collect();
    let at = n_cam * 12 + n_pts * 3 + n_cam * 8 + 4 + BA_STATS_LEN;
    Solved { cams: centres, pts: pts_out, prec: out[at..].to_vec(), n_cam, n_pts, out }
}

impl Solved {
    fn status(&self) -> f64 { self.prec[0] }
    fn s0(&self) -> f64 { self.prec[1] }
    fn redundancy(&self) -> f64 { self.prec[2] }
    fn group(&self, k: usize) -> [f64; 3] { [self.prec[3 + 3 * k], self.prec[4 + 3 * k], self.prec[5 + 3 * k]] }
    fn cam(&self, c: usize) -> &[f64] { let b = PRECISION_HEAD + 1 + c * PRECISION_CAM; &self.prec[b..b + PRECISION_CAM] }
    fn pt(&self, i: usize) -> &[f64] {
        let b = PRECISION_HEAD + 2 + self.n_cam * PRECISION_CAM + i * PRECISION_PT;
        &self.prec[b..b + PRECISION_PT]
    }
    // By the section's own counts (0 cameras and points when approximate).
    fn anchors_at(&self) -> usize {
        let n_cam = self.prec[PRECISION_HEAD] as usize;
        let at_pts = PRECISION_HEAD + 1 + n_cam * PRECISION_CAM;
        at_pts + 1 + self.prec[at_pts] as usize * PRECISION_PT
    }
    fn anchor(&self, i: usize) -> &[f64] { let b = self.anchors_at() + 1 + i * PRECISION_CONTROL; &self.prec[b..b + PRECISION_CONTROL] }
    fn prior(&self, i: usize) -> &[f64] {
        let n_anchor = self.prec[self.anchors_at()] as usize;
        let b = self.anchors_at() + 1 + n_anchor * PRECISION_CONTROL + 1 + i * PRECISION_CONTROL;
        &self.prec[b..b + PRECISION_CONTROL]
    }
}

// Over 40 noise draws, each camera centre's and each point's reported variance (a priori:
// the weights are the noise's, so σ0 ≈ 1) is the spread its solved value has about the
// truth, on the dense path (a small reduced system) and the sparse direct one.
fn check_spread(refine: bool, solver_slots: Vec<(usize, f32)>) {
    let (cams, pts) = truth();
    let true_c: Vec<V3> = cams.iter().map(camera_center).collect();
    let mut rng = Rng(5);
    let setup = Setup { refine, solver_slots, ..Setup::default() };
    let runs: Vec<Solved> = (0..40).map(|_| solve(&mut rng, &setup)).collect();
    for r in &runs { assert_eq!(r.status(), PRECISION_OK); }
    let n = runs.len() as f64;
    // Camera centres, per axis, pooled over the cameras.
    for (axis, idx) in [(0usize, 0usize), (1, 3), (2, 5)] {
        let (mut seen, mut said) = (0.0, 0.0);
        for c in 0..cams.len() {
            seen += runs.iter().map(|r| (r.cams[c][axis] - true_c[c][axis]).powi(2)).sum::<f64>() / n;
            said += runs.iter().map(|r| r.cam(c)[idx]).sum::<f64>() / n;
        }
        let ratio = (said / seen).sqrt();
        assert!((0.85..1.18).contains(&ratio), "refine {refine}: camera axis {axis}: reported σ ×{ratio:.2} the spread");
    }
    // Points: trace and vertical variance, pooled over those the photos fix (a point at the
    // block's edge seen by one photo is free along its ray: NaN, said so).
    let (mut seen_t, mut said_t, mut seen_v, mut said_v) = (0.0, 0.0, 0.0, 0.0);
    let fixed: Vec<usize> = (0..pts.len()).filter(|&i| runs.iter().all(|r| r.pt(i)[0].is_finite())).collect();
    assert!(fixed.len() > pts.len() * 3 / 4, "{} of {} points have a precision", fixed.len(), pts.len());
    for &i in &fixed {
        let d = |r: &Solved| [0, 1, 2].map(|k| r.pts[i][k] - pts[i][k]);
        seen_t += runs.iter().map(|r| dot3(&d(r), &d(r))).sum::<f64>() / n;
        seen_v += runs.iter().map(|r| d(r)[2].powi(2)).sum::<f64>() / n;
        said_t += runs.iter().map(|r| r.pt(i)[0]).sum::<f64>() / n;
        said_v += runs.iter().map(|r| r.pt(i)[1]).sum::<f64>() / n;
    }
    for (what, said, seen) in [("trace", said_t, seen_t), ("vertical", said_v, seen_v)] {
        let ratio = (said / seen).sqrt();
        assert!((0.85..1.18).contains(&ratio), "refine {refine}: point {what}: reported σ ×{ratio:.2} the spread");
    }
    // σ0² near 1: the weights are the noise's.
    let s0 = runs.iter().map(|r| r.s0()).sum::<f64>() / n;
    assert!((0.9..1.1).contains(&s0), "σ0² {s0:.3}");
}

#[test]
fn camera_and_point_sigmas_are_their_spread() { check_spread(false, vec![]); }

#[test]
fn camera_and_point_sigmas_are_their_spread_with_self_calibration() { check_spread(true, vec![]); }

// Slot 0 = 0 puts the small block where the large-system solves run: the sparse direct one.
#[test]
fn the_sparse_direct_solve_reports_the_dense_solves_precision() {
    // The same stopping rule on both (slot 4), so both reach the same solution.
    let dense = solve(&mut Rng(9), &Setup { refine: true, solver_slots: vec![(4, 1e-12)], ..Setup::default() });
    let sparse = solve(&mut Rng(9), &Setup { refine: true, solver_slots: vec![(0, 0.0), (4, 1e-12), (6, 1.0)], ..Setup::default() });
    for (a, b) in dense.prec.iter().zip(&sparse.prec) {
        if a.is_nan() { assert!(b.is_nan()); continue; }
        assert!((a - b).abs() <= 1e-5 * a.abs() + 1e-9, "{a} vs {b}");
    }
}

// The implicit solve (past the memory budget) stores no S: it says so, gives the exact σ0
// and the control check from conditional covariances. Those are never larger than the
// marginals, so each item's statistic is at most the full one's: a wrong camera position
// still fails and is found, a right one never fails where the full check passes it.
#[test]
fn past_the_memory_the_control_check_is_conservative_and_still_finds_a_blunder() {
    let blunder = [0.0, 0.6, 0.0];
    let gcps = vec![0, 13, 140, 153, 266, 279, 70, 210];
    let setup = |slots: Vec<(usize, f32)>| Setup {
        prior_blunder: Some((9, blunder)),
        gcps: gcps.clone(),
        gcp_blunder: Some((140, [0.0, 0.0, 0.2])),
        solver_slots: slots,
        ..Setup::default()
    };
    let full = solve(&mut Rng(31), &setup(vec![(0, 0.0), (4, 1e-12), (6, 1.0)]));
    let approx = solve(&mut Rng(31), &setup(vec![(0, 0.0), (4, 1e-12), (6, 2.0)]));
    assert_eq!(full.status(), PRECISION_OK);
    assert_eq!(approx.status(), PRECISION_APPROX);
    assert_eq!(approx.prec[PRECISION_HEAD], 0.0, "no camera σ");
    assert!((approx.s0() - full.s0()).abs() < 1e-3 * full.s0(), "σ0² {} vs {}", approx.s0(), full.s0());
    assert!(approx.group(0)[1].is_nan(), "no redundancy per group");
    for c in 0..24 {
        let (a, f) = (approx.prior(c), full.prior(c));
        assert_eq!(a[0], c as f64);
        assert!(a[3].is_nan(), "no redundancy per item");
        assert!(a[1] <= f[1] * 1.001 + 1e-9, "position {c}: approximate T {} above the full {}", a[1], f[1]);
        if c != 9 { assert!(a[1] < 16.3, "position {c}: T {}", a[1]); }
    }
    let bad = approx.prior(9);
    assert!(bad[1] > 16.3, "the wrong position: T {}", bad[1]);
    for k in 0..3 { assert!((bad[4 + k] + blunder[k]).abs() < 0.3, "offset {:?}", &bad[4..7]); }
    for i in 0..gcps.len() {
        let (a, f) = (approx.anchor(i), full.anchor(i));
        assert!(a[1].is_nan() || a[1] <= f[1] * 1.001 + 1e-9, "GCP {}: approximate T {} above the full {}", gcps[i], a[1], f[1]);
    }
}

// Asking for the precision changes nothing in the solve.
#[test]
fn the_precision_leaves_the_solution_as_it_is() {
    let with = solve(&mut Rng(4), &Setup { refine: true, ..Setup::default() });
    let without = solve(&mut Rng(4), &Setup { refine: true, solver_slots: vec![(14, 0.0)], ..Setup::default() });
    let n = with.n_cam * 12 + with.n_pts * 3 + with.n_cam * 8 + 4;
    assert!(with.out[..n].iter().zip(&without.out[..n]).all(|(a, b)| a.to_bits() == b.to_bits()));
}

// Each group's variance component recovers its own noise: with every weight the noise's,
// each is near 1; the groups' redundancies add up to the solve's and each item's lies
// within its rank. Then, with the tie points twice as precise as their weights declare,
// theirs is near 0.25. (One step of variance-component estimation: it is unbiased for a
// group when the others are weighted right, so only the tie points are judged there.)
#[test]
fn variance_components_recover_each_groups_noise() {
    let gcps = vec![0, 13, 140, 153, 266, 279, 70, 210];
    let comp = |runs: &[Solved], k: usize| {
        let (v, r): (f64, f64) = runs.iter().map(|s| { let g = s.group(k); (g[0], g[1]) }).fold((0.0, 0.0), |a, b| (a.0 + b.0, a.1 + b.1));
        v / r
    };
    let mut rng = Rng(21);
    let right = Setup { gcps: gcps.clone(), ..Setup::default() };
    let runs: Vec<Solved> = (0..20).map(|_| solve(&mut rng, &right)).collect();
    for (k, what, lo, hi) in [(0, "tie points", 0.9, 1.1), (4, "camera positions", 0.8, 1.25), (2, "GCPs", 0.6, 1.5)] {
        let c = comp(&runs, k);
        assert!((lo..hi).contains(&c), "{what} σ̂² {c:.3}");
    }
    for s in &runs {
        let sum: f64 = (0..PRECISION_GROUPS).map(|k| s.group(k)[1]).sum();
        assert!((sum - s.redundancy()).abs() < 1e-6 * s.redundancy());
        assert_eq!(s.group(2)[2], gcps.len() as f64);
        assert_eq!(s.group(4)[2], 24.0);
        for i in 0..gcps.len() { let r = s.anchor(i)[3]; assert!((0.0..=3.0).contains(&r), "GCP r {r}"); }
        for c in 0..24 { let r = s.prior(c)[3]; assert!((0.0..=3.0).contains(&r), "position r {r}"); }
    }
    let loose = Setup { noise_px: 0.5, declared_px: 1.0, gcps, ..Setup::default() };
    let runs: Vec<Solved> = (0..10).map(|_| solve(&mut rng, &loose)).collect();
    let ties = comp(&runs, 0);
    assert!((0.22..0.28).contains(&ties), "tie points σ̂² {ties:.3} with half the declared noise");
}

// A camera position 12 σ off along one axis fails its test far past the χ²(3) 0.1 %
// value (16.3) and is located by its leave-one-out offset, whether the robust loss on the
// control weighs it down (the default) or not; the others sit at χ²(3)'s typical values.
#[test]
fn a_wrong_camera_position_fails_its_test_and_is_located() {
    let blunder = [0.0, 0.6, 0.0];
    for control in [f32::NAN, 0.0] {
        let setup = Setup { prior_blunder: Some((9, blunder)), solver_slots: vec![(13, control)], ..Setup::default() };
        let s = solve(&mut Rng(31), &setup);
        let bad = s.prior(9);
        assert_eq!(bad[0], 9.0);
        assert!(bad[1] > 60.0, "control {control}: T {}", bad[1]);
        assert_eq!(bad[2], 3.0, "tested in all three directions");
        for k in 0..3 { assert!((bad[4 + k] + blunder[k]).abs() < 0.15, "control {control}: offset {:?}", &bad[4..7]); }
        let mut others: Vec<f64> = (0..24).filter(|&c| c != 9).map(|c| s.prior(c)[1]).collect();
        others.sort_by(f64::total_cmp);
        let median = others[others.len() / 2];
        assert!((0.8..5.0).contains(&median), "control {control}: the others' median T {median:.2}");
        assert!(others.iter().all(|&t| t < 16.3), "control {control}: a right position failed: {others:?}");
    }
}

// Likewise a GCP 10 σ of its own off; its test reads it against its own σ and the 3–4 cm
// to which the photos and the other control place it, about 5 σ of that. The camera
// positions stay quiet.
#[test]
fn a_wrong_gcp_fails_its_test_and_is_located() {
    let gcps = vec![0, 13, 140, 153, 266, 279, 70, 210];
    let blunder = [0.0, 0.0, 0.2];
    let setup = Setup { gcps: gcps.clone(), gcp_blunder: Some((140, blunder)), ..Setup::default() };
    let s = solve(&mut Rng(41), &setup);
    let bad = s.anchor(2);
    assert_eq!(bad[0], 140.0);
    assert!(bad[1] > 16.3, "T {}", bad[1]);
    for k in 0..3 { assert!((bad[4 + k] + blunder[k]).abs() < 0.06, "offset {:?}", &bad[4..7]); }
    // A corner GCP one photo sees is checked across that photo's ray, not along it: two
    // degrees of freedom. (χ²(2) at 0.1 %: 13.8.)
    for i in (0..gcps.len()).filter(|&i| i != 2) {
        let (t, dof) = (s.anchor(i)[1], s.anchor(i)[2]);
        let crit = [f64::NAN, 10.8, 13.8, 16.3][dof as usize];
        assert!(t < crit, "GCP {} T {t} dof {dof}", gcps[i]);
    }
    assert_eq!(s.anchor(0)[2], 2.0, "the corner GCP");
    for c in 0..24 { assert!(s.prior(c)[1] < 16.3, "position {c} T {}", s.prior(c)[1]); }
}

// Without control the block's datum is free and so is a camera's precision: none, said so.
#[test]
fn a_block_without_control_has_no_precision() {
    let (cams, pts) = truth();
    let mut obs_idx = Vec::new();
    let mut obs_px = Vec::new();
    for (ci, (r, t)) in cams.iter().enumerate() {
        for (pi, x) in pts.iter().enumerate() {
            let p = mat3_vec(r, x);
            let c = [p[0] + t[0], p[1] + t[1], p[2] + t[2]];
            let (u, v) = (F * c[0] / c[2] + W / 2.0, F * c[1] / c[2] + H / 2.0);
            if u < 0.0 || u > W || v < 0.0 || v > H { continue; }
            obs_idx.extend_from_slice(&[ci as u32, pi as u32]);
            obs_px.extend_from_slice(&[u as f32, v as f32]);
        }
    }
    let cam_flat: Vec<f64> = cams.iter().flat_map(|(r, t)| r.iter().flatten().chain(t.iter()).copied().collect::<Vec<_>>()).collect();
    let k_flat: Vec<f64> = (0..cams.len()).flat_map(|_| [F, F, W / 2.0, H / 2.0]).collect();
    let pt_flat: Vec<f64> = pts.iter().flat_map(|x| *x).collect();
    let mut solver = vec![f32::NAN; 15];
    solver[14] = 1.0;
    let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &obs_idx, &obs_px, &[], &[], &[], &[], 5, &[], 0, &solver, &[], &[]);
    let at = cams.len() * 12 + pts.len() * 3 + cams.len() * 8 + 4 + BA_STATS_LEN;
    assert_eq!(out[at], PRECISION_NO_DATUM);
    assert_eq!(&out[at + PRECISION_HEAD..at + PRECISION_HEAD + 4], &[0.0; 4], "the section's items are empty");
}
