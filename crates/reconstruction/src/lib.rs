// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Hand-rolled, dependency-free (only wasm-bindgen) Structure-from-Motion compute,
// compiled to WASM. Split into focused modules; crate-internal items are re-exported
// here so the integration tests (and any in-crate caller) see a flat namespace.
//
//   linalg  — math/geometry primitives        pose    — P3P / PnP / two-view pose
//   bundle  — bundle adjustment               mvs     — dense PatchMatch stereo
//   distort — Brown undistortion of many keypoints (the self-calibration fold)
//   guided  — guided track extension's per-camera search

mod linalg;
mod pose;
mod bundle;
mod sparse_chol;
mod mvs;
mod par;
mod distort;
mod guided;

// The threaded build's pool (feature `threads`): JS awaits initThreadPool(n) once, before
// the first call that uses it (src/core/sfm/reconstruction.js).
#[cfg(all(feature = "threads", target_arch = "wasm32"))]
pub use wasm_bindgen_rayon::init_thread_pool;

#[allow(unused_imports)] pub(crate) use linalg::*;
#[allow(unused_imports)] pub(crate) use pose::*;
#[allow(unused_imports)] pub(crate) use bundle::*;
#[allow(unused_imports)] pub(crate) use mvs::*;
#[allow(unused_imports)] pub(crate) use distort::*;

// For native harnesses over the same code the app runs (examples/bal.rs, the BAL bench).
pub use bundle::bundle_adjust;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bundle::f32_entry::bundle_adjust;

    // The tests build observations as [cam, pt, x, y] floats; bundle_adjust takes the
    // indices as u32 and the pixels as f32.
    fn split_obs(obs: &[f32]) -> (Vec<u32>, Vec<f32>) {
        let idx = obs.chunks(4).flat_map(|o| [o[0] as u32, o[1] as u32]).collect();
        let px = obs.chunks(4).flat_map(|o| [o[2], o[3]]).collect();
        (idx, px)
    }

    // Frobenius distance between two 3×3 matrices.
    fn mat_diff(a: &M3, b: &M3) -> f64 {
        let mut s = 0.0;
        for i in 0..3 { for j in 0..3 { s += (a[i][j] - b[i][j]).powi(2); } }
        s.sqrt()
    }

    fn vec_diff(a: &V3, b: &V3) -> f64 {
        ((a[0]-b[0]).powi(2) + (a[1]-b[1]).powi(2) + (a[2]-b[2]).powi(2)).sqrt()
    }

    // Project world point X through a known (R, t) and intrinsics to a pixel.
    fn project_px(r: &M3, t: &V3, fx: f64, fy: f64, cx: f64, cy: f64, x: &V3) -> (f64, f64) {
        let p = mat3_vec(r, x);
        let xc = p[0] + t[0]; let yc = p[1] + t[1]; let zc = p[2] + t[2];
        (fx * xc / zc + cx, fy * yc / zc + cy)
    }

    #[test]
    fn p3p_recovers_known_pose() {
        let r_true = so3_exp(&[0.1, -0.2, 0.15]);
        let t_true = [0.5, -0.3, 4.0];
        let world = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.2], [0.0, 1.0, -0.1]];
        // Bearings = unit camera-frame rays.
        let mut bearings = [[0.0; 3]; 3];
        for i in 0..3 {
            let p = mat3_vec(&r_true, &world[i]);
            let cam = [p[0] + t_true[0], p[1] + t_true[1], p[2] + t_true[2]];
            bearings[i] = normalize3(&cam);
        }
        let sols = p3p_lambda_twist(&world, &bearings);
        assert!(!sols.is_empty(), "P3P returned no solutions");
        let best = sols.iter()
            .map(|(r, t)| mat_diff(r, &r_true) + vec_diff(t, &t_true))
            .fold(f64::INFINITY, f64::min);
        assert!(best < 1e-6, "P3P did not recover the true pose (best err {best})");
    }

    // Deterministic LCG in [0,1) so a failure reproduces.
    struct Lcg(u64);
    impl Lcg {
        fn f(&mut self) -> f64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (self.0 >> 11) as f64 / (1u64 << 53) as f64
        }
        fn sym(&mut self, a: f64) -> f64 { (self.f() * 2.0 - 1.0) * a }
    }
    fn is_rotation(r: &M3) -> bool {
        let rtr = mat3_mul(&mat3_transpose(r), r);
        let mut off = 0.0;
        for i in 0..3 { for j in 0..3 { off += (rtr[i][j] - if i == j { 1.0 } else { 0.0 }).abs(); } }
        off < 1e-8 && (det3(r) - 1.0).abs() < 1e-8
    }

    // Single-pose tests passed by luck: a randomized sweep is what exposed the
    // absolute svd3 rank threshold (rank-2 inputs → a non-rotation R) and P3P
    // discarding every root whose direction came out with a negative sign.
    #[test]
    fn p3p_recovers_random_minimal_sets() {
        let mut rng = Lcg(7);
        let (mut ok, mut n) = (0, 0);
        for _ in 0..2000 {
            let r_true = so3_exp(&[rng.sym(1.5), rng.sym(1.5), rng.sym(1.5)]);
            let t_true = [rng.sym(1.0), rng.sym(1.0), 4.0 + rng.f() * 4.0];
            let world = [[rng.sym(2.0), rng.sym(2.0), rng.sym(2.0)],
                         [rng.sym(2.0), rng.sym(2.0), rng.sym(2.0)],
                         [rng.sym(2.0), rng.sym(2.0), rng.sym(2.0)]];
            let e1 = [world[1][0] - world[0][0], world[1][1] - world[0][1], world[1][2] - world[0][2]];
            let e2 = [world[2][0] - world[0][0], world[2][1] - world[0][1], world[2][2] - world[0][2]];
            if norm3(&cross3(&e1, &e2)) < 0.5 { continue; } // near-collinear: genuinely ill-posed
            let mut bearings = [[0.0; 3]; 3];
            let mut behind = false;
            for i in 0..3 {
                let p = mat3_vec(&r_true, &world[i]);
                let c = [p[0] + t_true[0], p[1] + t_true[1], p[2] + t_true[2]];
                if c[2] < 0.5 { behind = true; }
                bearings[i] = normalize3(&c);
            }
            if behind { continue; }
            n += 1;
            let best = p3p_lambda_twist(&world, &bearings).iter()
                .map(|(r, t)| mat_diff(r, &r_true) + vec_diff(t, &t_true))
                .fold(f64::INFINITY, f64::min);
            if best < 1e-5 { ok += 1; }
        }
        assert!(ok as f64 >= 0.995 * n as f64, "P3P recovered {ok}/{n} random poses");
    }

    // The same sweep with the whole scene (points and camera distance) scaled from 1e-4
    // to 1e4: the pose is scale-free, so every scale must solve as scale 1 does. Before
    // P3P conditioned its inputs, scale 0.01 at a narrow field of view found nothing.
    #[test]
    fn p3p_solves_at_any_scene_scale() {
        for &scale in &[1e-4, 1e-2, 1.0, 1e2, 1e4] {
            let mut rng = Lcg(19);
            let (mut ok, mut n) = (0, 0);
            for _ in 0..600 {
                let r_true = so3_exp(&[rng.sym(1.5), rng.sym(1.5), rng.sym(1.5)]);
                // A narrow (about 20°) field of view: points 0.5 apart, 8 away.
                let t_true = [rng.sym(0.2) * scale, rng.sym(0.2) * scale, (8.0 + rng.f()) * scale];
                let world: [V3; 3] = [0, 1, 2].map(|_| [rng.sym(1.0), rng.sym(1.0), rng.sym(1.0)].map(|v| v * scale));
                let e1 = [world[1][0] - world[0][0], world[1][1] - world[0][1], world[1][2] - world[0][2]];
                let e2 = [world[2][0] - world[0][0], world[2][1] - world[0][1], world[2][2] - world[0][2]];
                if norm3(&cross3(&e1, &e2)) < 0.5 * scale * scale { continue; }
                let mut bearings = [[0.0; 3]; 3];
                for i in 0..3 {
                    let p = mat3_vec(&r_true, &world[i]);
                    bearings[i] = normalize3(&[p[0] + t_true[0], p[1] + t_true[1], p[2] + t_true[2]]);
                }
                n += 1;
                let best = p3p_lambda_twist(&world, &bearings).iter()
                    .map(|(r, t)| mat_diff(r, &r_true) + vec_diff(t, &t_true) / scale)
                    .fold(f64::INFINITY, f64::min);
                if best < 1e-6 { ok += 1; }
            }
            assert!(ok as f64 >= 0.995 * n as f64, "scale {scale}: P3P recovered {ok}/{n} poses");
        }
    }

    #[test]
    fn procrustes_recovers_random_rigid_triples() {
        let mut rng = Lcg(11);
        let mut ok = 0;
        for _ in 0..2000 {
            let r_true = so3_exp(&[rng.sym(2.0), rng.sym(2.0), rng.sym(2.0)]);
            let t_true = [rng.sym(5.0), rng.sym(5.0), rng.sym(5.0)];
            let scale = [0.1, 1.0, 50.0][(rng.f() * 3.0) as usize % 3];
            let world: [V3; 3] = [0, 1, 2].map(|_| [rng.sym(scale), rng.sym(scale), rng.sym(scale)]);
            let cam: [V3; 3] = world.map(|w| { let p = mat3_vec(&r_true, &w); [p[0] + t_true[0], p[1] + t_true[1], p[2] + t_true[2]] });
            if let Some((r, _)) = procrustes3(&world, &cam) {
                if is_rotation(&r) && mat_diff(&r, &r_true) < 1e-6 { ok += 1; }
            }
        }
        assert!(ok >= 1990, "procrustes3 recovered {ok}/2000 rigid triples");
    }

    #[test]
    fn decompose_essential_yields_proper_rotations_at_realistic_norms() {
        // ‖E‖ ≈ 3–4 is what E = KᵀFK produces for f = 1000–8000 px — the range the
        // absolute threshold failed in.
        let mut rng = Lcg(23);
        for _ in 0..500 {
            let r_true = so3_exp(&[rng.sym(0.5), rng.sym(0.5), rng.sym(0.5)]);
            let t = normalize3(&[rng.sym(1.0), rng.sym(1.0), rng.sym(1.0)]);
            let k = 2.0 + rng.f() * 2.0;
            let tx = skew(&t);
            let e0 = mat3_mul(&tx, &r_true);
            let e: M3 = e0.map(|row| row.map(|v| v * k));
            let cands = decompose_essential(&e);
            for (r, _) in cands.iter() { assert!(is_rotation(r), "non-rotation candidate {:?}", r); }
            let best = cands.iter().map(|(r, _)| mat_diff(r, &r_true)).fold(f64::INFINITY, f64::min);
            assert!(best < 1e-6, "true rotation not among the candidates (err {best})");
        }
    }

    #[test]
    fn solve_pnp_recovers_pose_and_rejects_outliers() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let r_true = so3_exp(&[0.05, 0.1, -0.08]);
        let t_true = [0.2, -0.1, 5.0];

        // Deterministic grid of world points (all in front of the camera given t.z=5).
        let mut world: Vec<V3> = Vec::new();
        for ix in -2..=2 {
            for iy in -2..=2 {
                let z = 0.3 * ((ix + iy) as f64).sin();
                world.push([ix as f64 * 0.8, iy as f64 * 0.8, z]);
            }
        }
        let n_in = world.len();

        let mut flat3: Vec<f32> = Vec::new();
        let mut flat2: Vec<f32> = Vec::new();
        for x in &world {
            let (u, v) = project_px(&r_true, &t_true, fx, fy, cx, cy, x);
            flat3.extend_from_slice(&[x[0] as f32, x[1] as f32, x[2] as f32]);
            flat2.extend_from_slice(&[u as f32, v as f32]);
        }
        // Append 5 gross outliers (same 3D points, pixels shifted far off).
        let n_out = 5;
        for k in 0..n_out {
            let x = world[k];
            let (u, v) = project_px(&r_true, &t_true, fx, fy, cx, cy, &x);
            flat3.extend_from_slice(&[x[0] as f32, x[1] as f32, x[2] as f32]);
            flat2.extend_from_slice(&[(u + 80.0) as f32, (v - 70.0) as f32]);
        }

        let out = solve_pnp(&flat3, &flat2, fx as f32, fy as f32, cx as f32, cy as f32, 2.0, 500, 0);
        assert!(out.len() >= 12 + n_in + n_out, "solve_pnp failed to return a pose");

        let r_est: M3 = [
            [out[0] as f64, out[1] as f64, out[2] as f64],
            [out[3] as f64, out[4] as f64, out[5] as f64],
            [out[6] as f64, out[7] as f64, out[8] as f64],
        ];
        let t_est: V3 = [out[9] as f64, out[10] as f64, out[11] as f64];
        assert!(mat_diff(&r_est, &r_true) < 1e-3, "rotation off: {}", mat_diff(&r_est, &r_true));
        assert!(vec_diff(&t_est, &t_true) < 1e-3, "translation off: {}", vec_diff(&t_est, &t_true));

        let mask = &out[12..];
        let inlier_total: usize = mask[..n_in].iter().filter(|&&b| b > 0.5).count();
        let outlier_flagged: usize = mask[n_in..n_in + n_out].iter().filter(|&&b| b > 0.5).count();
        assert!(inlier_total >= n_in - 2, "too few true inliers kept: {inlier_total}/{n_in}");
        assert_eq!(outlier_flagged, 0, "an outlier was accepted as inlier");
    }

    #[test]
    fn bundle_adjust_reduces_reprojection() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        // Ground-truth cameras (a small arc looking toward the scene).
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),       [0.0, 0.0, 6.0]),
            (so3_exp(&[0.05, -0.1, 0.02]),    [0.5, 0.1, 6.2]),
            (so3_exp(&[-0.08, 0.06, -0.03]),  [-0.4, 0.2, 5.8]),
            (so3_exp(&[0.03, 0.12, 0.05]),    [0.2, -0.3, 6.1]),
        ];
        let n_cam = gt_cams.len();
        // Ground-truth points (a 5×5 grid with mild relief).
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 {
            for iy in -2..=2 {
                gt_pts.push([ix as f64 * 0.5, iy as f64 * 0.5, 0.2 * ((ix * iy) as f64).cos()]);
            }
        }
        let n_pts = gt_pts.len();

        // Noise-free observations: every camera sees every point.
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, fx, fy, cx, cy, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        let mut k_flat: Vec<f32> = Vec::new();
        for _ in 0..n_cam { k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]); }

        // Perturb the initial cameras and points away from ground truth.
        let mut cam_flat: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            let w = [0.03 * (ci as f64 + 1.0).sin(), -0.025 * (ci as f64).cos(), 0.02];
            let rp = mat3_mul(&so3_exp(&w), r);
            let tp = [t[0] + 0.1, t[1] - 0.08, t[2] + 0.12];
            for row in &rp { for &v in row { cam_flat.push(v as f32); } }
            for &v in &tp { cam_flat.push(v as f32); }
        }
        let mut pt_flat: Vec<f32> = Vec::new();
        for (pi, x) in gt_pts.iter().enumerate() {
            let d = 0.08;
            pt_flat.push((x[0] + d * (pi as f64).sin()) as f32);
            pt_flat.push((x[1] - d * (pi as f64 * 1.3).cos()) as f32);
            pt_flat.push((x[2] + d * 0.5) as f32);
        }

        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &[], 60, &[], 0, &[], &[], &[]);
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        // cameras + points + intrinsics (7 each: fx,fy,cx,cy,k1,k2,k3) + [cost_before, cost_after] + trace.
        assert!(out.len() >= base + 4, "unexpected BA output length");
        let cost_before = out[base];
        let cost_after = out[base + 1];
        let trace = &out[base + 4 + crate::bundle::BA_STATS_LEN..];
        assert!(!trace.is_empty(), "no convergence trace emitted");
        assert!(*trace.last().unwrap() <= cost_after + 1e-3, "trace tail should match final RMS");
        assert!(cost_before > 1.0, "test setup too easy: before {cost_before}px");
        assert!(cost_after < cost_before * 0.1,
            "BA barely improved: {cost_before}px -> {cost_after}px");
        assert!(cost_after < 0.5, "BA did not converge: {cost_after}px");
    }

    // Noisy variant: perturbed cameras + points AND ±0.5px observation noise. The
    // LM solver must (a) never let an accepted step raise the cost — the whole
    // point of the guard the old finite-difference solver lacked — and (b) settle
    // near the injected noise floor rather than the >1px perturbed start.
    #[test]
    fn bundle_adjust_converges_under_noise() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),       [0.0, 0.0, 6.0]),
            (so3_exp(&[0.05, -0.1, 0.02]),    [0.5, 0.1, 6.2]),
            (so3_exp(&[-0.08, 0.06, -0.03]),  [-0.4, 0.2, 5.8]),
            (so3_exp(&[0.03, 0.12, 0.05]),    [0.2, -0.3, 6.1]),
        ];
        let n_cam = gt_cams.len();
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 {
            for iy in -2..=2 {
                gt_pts.push([ix as f64 * 0.5, iy as f64 * 0.5, 0.2 * ((ix * iy) as f64).cos()]);
            }
        }
        let n_pts = gt_pts.len();

        // Deterministic LCG noise in [-0.5, 0.5) px on every observation.
        let mut seed: u64 = 0x1234_5678;
        let mut noise = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as f64 / (1u64 << 31) as f64 - 0.5
        };

        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, fx, fy, cx, cy, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, (u + noise()) as f32, (v + noise()) as f32]);
            }
        }
        let mut k_flat: Vec<f32> = Vec::new();
        for _ in 0..n_cam { k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]); }

        let mut cam_flat: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            let w = [0.03 * (ci as f64 + 1.0).sin(), -0.025 * (ci as f64).cos(), 0.02];
            let rp = mat3_mul(&so3_exp(&w), r);
            let tp = [t[0] + 0.1, t[1] - 0.08, t[2] + 0.12];
            for row in &rp { for &v in row { cam_flat.push(v as f32); } }
            for &v in &tp { cam_flat.push(v as f32); }
        }
        let mut pt_flat: Vec<f32> = Vec::new();
        for (pi, x) in gt_pts.iter().enumerate() {
            let d = 0.08;
            pt_flat.push((x[0] + d * (pi as f64).sin()) as f32);
            pt_flat.push((x[1] - d * (pi as f64 * 1.3).cos()) as f32);
            pt_flat.push((x[2] + d * 0.5) as f32);
        }

        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &[], 80, &[], 0, &[], &[], &[]);
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        let cost_before = out[base];
        let cost_after = out[base + 1];
        let trace = &out[base + 4 + crate::bundle::BA_STATS_LEN..];
        assert!(!trace.is_empty(), "no convergence trace emitted");
        // The accepted-step RMS trace is monotonically non-increasing (LM never
        // commits a worsening step — the property Q2's guard relies on).
        for w in trace.windows(2) {
            assert!(w[1] <= w[0] + 1e-4, "cost rose across an accepted step: {} -> {}", w[0], w[1]);
        }
        assert!(cost_after < cost_before, "BA did not reduce cost under noise: {cost_before} -> {cost_after}");
        // ±0.5px uniform noise ⇒ RMS floor ≈ 0.41px; converge near it, not the start.
        assert!(cost_after < 0.7, "BA did not reach the noise floor: {cost_after}px");

        // The function-tolerance stop (solver slot 4): the same problem must reach the
        // same floor in fewer iterations — without it, LM keeps accepting ever-smaller
        // improvements until max_iters, which on St Nazaire (1.45 M observations) cost
        // ~4 s per wasted iteration.
        let tol = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, 1e-6];
        let out_tol = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &[], 80, &[], 0, &tol, &[], &[]);
        let cost_after_tol = out_tol[base + 1];
        let trace_tol = &out_tol[base + 4 + crate::bundle::BA_STATS_LEN..];
        assert!(trace_tol.len() < trace.len(),
            "tolerance did not stop early: {} vs {} iterations", trace_tol.len(), trace.len());
        assert!((cost_after_tol - cost_after).abs() < 1e-3,
            "early stop changed the result: {cost_after_tol} vs {cost_after} px");
    }

    // Self-calibration (A2): a scene rendered with the TRUE focal, but BA seeded
    // with a focal 10% too small and asked to refine one shared focal
    // (refine_mode = 1, all cameras on sensor id 0). It must pull the focal back to
    // ~1.1× within 1% — the check the intrinsics-refinement path exists to pass.
    #[test]
    fn bundle_adjust_refines_shared_focal() {
        let (cx, cy) = (320.0_f64, 240.0_f64);
        let f_true = 880.0_f64;  // ground truth
        let f_seed = 800.0_f64;  // 10% low prior
        // Four genuinely different viewpoints so the focal is well observed (a
        // single strip would leave it degenerate with scene depth).
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),      [0.0, 0.0, 6.0]),
            (so3_exp(&[0.10, -0.14, 0.03]),  [0.8, 0.15, 6.3]),
            (so3_exp(&[-0.12, 0.10, -0.05]), [-0.7, 0.25, 5.7]),
            (so3_exp(&[0.05, 0.18, 0.06]),   [0.3, -0.4, 6.2]),
        ];
        let n_cam = gt_cams.len();
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 {
            for iy in -2..=2 {
                gt_pts.push([ix as f64 * 0.6, iy as f64 * 0.6, 0.3 * ((ix + 2 * iy) as f64).sin()]);
            }
        }
        let n_pts = gt_pts.len();

        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, f_true, f_true, cx, cy, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        // A fifth camera of the same sensor whose tie points are all gone (a track filter can
        // take them): it has no observation, and must stay where it is.
        let lone: (M3, V3) = (so3_exp(&[0.2, 0.1, 0.0]), [1.5, -0.5, 6.5]);
        // Seed intrinsics 10% low; all cameras share sensor id 0 → one shared focal.
        let mut k_flat: Vec<f32> = Vec::new();
        for _ in 0..=n_cam { k_flat.extend_from_slice(&[f_seed as f32, f_seed as f32, cx as f32, cy as f32]); }
        let sensor_of_cam: Vec<i32> = vec![0; n_cam + 1];

        // Seed poses + points at ground truth (only the focal is wrong).
        let mut cam_flat: Vec<f32> = Vec::new();
        for (r, t) in gt_cams.iter().chain([&lone]) {
            for row in r { for &v in row { cam_flat.push(v as f32); } }
            for &v in t { cam_flat.push(v as f32); }
        }
        let mut pt_flat: Vec<f32> = Vec::new();
        for x in &gt_pts { for &v in x { pt_flat.push(v as f32); } }

        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &[], 100, &sensor_of_cam, 1, &[], &[], &[]);
        let intr_base = (n_cam + 1) * 12 + n_pts * 3;
        let cost_after = out[intr_base + (n_cam + 1) * 8 + 1];
        for k in n_cam * 12..(n_cam + 1) * 12 {
            assert!((out[k] - cam_flat[k]).abs() < 1e-6, "the camera without observations moved");
        }
        // Refined focal is returned per camera; sharing ⇒ all equal, ≈ f_true.
        for c in 0..=n_cam {
            let fx = out[intr_base + c * 8] as f64;
            let fy = out[intr_base + c * 8 + 1] as f64;
            assert!((fx - f_true).abs() / f_true < 0.01, "focal not recovered: cam {c} fx {fx} vs {f_true}");
            assert!((fy - fx).abs() < 1e-3, "fx and fy diverged: {fx} vs {fy}");
        }
        assert!(cost_after < 0.2, "BA did not fit the refined focal: {cost_after}px");
    }

    // Held terms per group (bundle_adjust_held): two sensors, the first seeded 10 % low
    // and free, the second seeded at the truth with its focal held. The first must recover
    // its focal while the second keeps its seed to the last bit; with nothing held the call
    // is bundle_adjust_rig to the last bit.
    #[test]
    fn bundle_adjust_holds_one_groups_focal_while_another_moves() {
        let (cx, cy) = (320.0_f64, 240.0_f64);
        let (f_true, f_seed) = (880.0_f64, 800.0_f64);
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),      [0.0, 0.0, 6.0]),
            (so3_exp(&[0.10, -0.14, 0.03]),  [0.8, 0.15, 6.3]),
            (so3_exp(&[-0.12, 0.10, -0.05]), [-0.7, 0.25, 5.7]),
            (so3_exp(&[0.05, 0.18, 0.06]),   [0.3, -0.4, 6.2]),
        ];
        let n_cam = gt_cams.len();
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 { for iy in -2..=2 {
            gt_pts.push([ix as f64 * 0.6, iy as f64 * 0.6, 0.3 * ((ix + 2 * iy) as f64).sin()]);
        } }
        let n_pts = gt_pts.len();
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, f_true, f_true, cx, cy, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        // Sensor 0: cameras 0 and 2, seeded low. Sensor 1: cameras 1 and 3, at the truth.
        let sensor_of_cam: Vec<i32> = vec![0, 1, 0, 1];
        let mut k_flat: Vec<f64> = Vec::new();
        for c in 0..n_cam {
            let f = if sensor_of_cam[c] == 0 { f_seed } else { f_true };
            k_flat.extend_from_slice(&[f, f, cx, cy]);
        }
        let mut cam_flat: Vec<f64> = Vec::new();
        for (r, t) in &gt_cams { for row in r { cam_flat.extend_from_slice(row); } cam_flat.extend_from_slice(t); }
        let pt_flat: Vec<f64> = gt_pts.iter().flat_map(|x| x.iter().copied()).collect();
        let (oi, op) = split_obs(&obs);
        let run = |hold: &[u32]| crate::bundle::bundle_adjust_held(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[],
            &[], 100, &sensor_of_cam, 1, &[], &[], &[], &[], &[], &[], hold);
        let held = run(&[0, 1, 0, 0]); // 1 = the focal (bundle_adjust_held)
        let intr = n_cam * 12 + n_pts * 3;
        for c in 0..n_cam {
            let fx = held[intr + c * 8];
            if sensor_of_cam[c] == 1 {
                assert_eq!(fx, f_true, "held focal moved: cam {c} fx {fx}");
            } else {
                assert!((fx - f_true).abs() / f_true < 0.01, "free focal not recovered: cam {c} fx {fx}");
            }
        }
        // Nothing held: the rig entry's result, bit for bit.
        let none = run(&[0, 0, 0, 0]);
        let rig = crate::bundle::bundle_adjust_rig(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[], &[], 100,
            &sensor_of_cam, 1, &[], &[], &[], &[], &[], &[]);
        assert_eq!(none.len(), rig.len());
        let ms = n_cam * 12 + n_pts * 3 + n_cam * 8 + 4;
        assert!(none[..ms].iter().zip(&rig[..ms]).all(|(a, b)| a.to_bits() == b.to_bits()), "an empty hold changed the solve");
    }

    // The control's Huber loss (solver slot 13): sixteen nadir cameras held to their
    // positions at 3 cm, one of them typed 50 m off. With the loss no other camera moves
    // more than its σ; with plain least squares (slot 13 = 0) the wrong one drags them.
    #[test]
    fn bundle_adjust_bounds_the_pull_of_one_wrong_camera_position() {
        let (f, cx, cy) = (500.0_f64, 320.0_f64, 240.0_f64);
        let r_down = so3_exp(&[std::f64::consts::PI, 0.0, 0.0]); // looking down −Z
        let mut gt_cams: Vec<(M3, V3)> = Vec::new();
        for i in 0..4 { for j in 0..4 {
            let c = [i as f64 * 3.0, j as f64 * 3.0, 20.0];
            let t = mat3_vec(&r_down, &c).map(|v| -v);
            gt_cams.push((r_down, t));
        } }
        let n_cam = gt_cams.len();
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -3..=12 { for iy in -3..=12 {
            gt_pts.push([ix as f64, iy as f64, 0.2 * ((ix * 7 + iy * 3) as f64).sin()]);
        } }
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, f, f, cx, cy, x);
                if u > 0.0 && u < 640.0 && v > 0.0 && v < 480.0 {
                    obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
                }
            }
        }
        let (oi, op) = split_obs(&obs);
        let cam_flat: Vec<f64> = gt_cams.iter().flat_map(|(r, t)| r.iter().flatten().copied().chain(t.iter().copied())).collect();
        let k_flat: Vec<f64> = (0..n_cam).flat_map(|_| [f, f, cx, cy]).collect();
        let pt_flat: Vec<f64> = gt_pts.iter().flat_map(|x| x.iter().copied()).collect();
        let centre = |c: usize| [(c / 4) as f64 * 3.0, (c % 4) as f64 * 3.0, 20.0];
        let w = 1.0 / (0.03f64 * 0.03);
        let mut prior: Vec<f64> = Vec::new();
        for c in 0..n_cam {
            let mut tgt = centre(c);
            if c == 5 { tgt[0] += 50.0; }
            prior.push(c as f64);
            prior.extend_from_slice(&tgt);
            prior.extend_from_slice(&[w, 0.0, 0.0, 0.0, w, 0.0, 0.0, 0.0, w]);
            prior.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
            prior.extend_from_slice(&[0.0; 9]);
        }
        let worst_other = |control: f32| {
            let solver = [f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN, f32::NAN,
                f32::NAN, f32::NAN, f32::NAN, f32::NAN, control];
            let out = crate::bundle::bundle_adjust(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[], &prior, 30,
                &[], 0, &solver, &[], &[]);
            (0..n_cam).filter(|&c| c != 5).map(|c| {
                let b = c * 12;
                let r = [[out[b], out[b+1], out[b+2]], [out[b+3], out[b+4], out[b+5]], [out[b+6], out[b+7], out[b+8]]];
                let t = [out[b+9], out[b+10], out[b+11]];
                // C = −Rᵀ·t
                let cc = [0, 1, 2].map(|k| -(r[0][k] * t[0] + r[1][k] * t[1] + r[2][k] * t[2]));
                let g = centre(c);
                ((cc[0]-g[0]).powi(2) + (cc[1]-g[1]).powi(2) + (cc[2]-g[2]).powi(2)).sqrt()
            }).fold(0.0f64, f64::max)
        };
        let robust = worst_other(f32::NAN);
        let plain = worst_other(0.0);
        assert!(robust < 0.03, "with the control loss a camera moved {robust} m");
        assert!(plain > 0.03, "plain least squares should show the pull ({plain} m)");
    }

    // GCP anchor: a point pulled toward a known target position via the anchor
    // residual, on top of its normal reprojection observations. The scene is the
    // same 4-camera/25-point rig as `bundle_adjust_reduces_reprojection`, but one
    // point's *observations* are rendered from a slightly WRONG position (so
    // reprojection alone would settle it there) while the anchor pulls it back
    // toward the true position — this is exactly the GCP-in-BA use case: the
    // anchor should measurably win given a high weight.
    #[test]
    fn bundle_adjust_gcp_anchor_pulls_point() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),       [0.0, 0.0, 6.0]),
            (so3_exp(&[0.05, -0.1, 0.02]),    [0.5, 0.1, 6.2]),
            (so3_exp(&[-0.08, 0.06, -0.03]),  [-0.4, 0.2, 5.8]),
            (so3_exp(&[0.03, 0.12, 0.05]),    [0.2, -0.3, 6.1]),
        ];
        let n_cam = gt_cams.len();
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 {
            for iy in -2..=2 {
                gt_pts.push([ix as f64 * 0.5, iy as f64 * 0.5, 0.2 * ((ix * iy) as f64).cos()]);
            }
        }
        let n_pts = gt_pts.len();

        // Point 0's true ("GCP") position, vs. a nearby but wrong position its
        // observations are actually rendered from (simulating a slightly
        // mis-triangulated SIFT track sharing that index).
        let anchor_target = gt_pts[0];
        let mut render_pts = gt_pts.clone();
        render_pts[0] = [anchor_target[0] + 0.3, anchor_target[1] - 0.2, anchor_target[2] + 0.1];

        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in render_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, fx, fy, cx, cy, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        let mut k_flat: Vec<f32> = Vec::new();
        for _ in 0..n_cam { k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]); }

        // Seed cameras/points at ground truth (so only point 0's error is at play).
        let mut cam_flat: Vec<f32> = Vec::new();
        for (r, t) in &gt_cams {
            for row in r { for &v in row { cam_flat.push(v as f32); } }
            for &v in t { cam_flat.push(v as f32); }
        }
        let mut pt_flat: Vec<f32> = Vec::new();
        for x in &render_pts { for &v in x { pt_flat.push(v as f32); } }

        let anchor_flat: Vec<f64> = vec![0.0, anchor_target[0], anchor_target[1], anchor_target[2]];
        let anchor_weight: Vec<f32> = vec![1e4, 0.0, 0.0, 0.0, 1e4, 0.0, 0.0, 0.0, 1e4];

        let out_no_anchor = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &[], 60, &[], 0, &[], &[], &[]);
        let out_anchor = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &anchor_flat, &anchor_weight, &[], 60, &[], 0, &[], &[], &[]);

        let pts_base = n_cam * 12;
        let dist = |out: &Vec<f32>| -> f64 {
            let p = [out[pts_base] as f64, out[pts_base+1] as f64, out[pts_base+2] as f64];
            vec_diff(&p, &anchor_target)
        };
        let d_no_anchor = dist(&out_no_anchor);
        let d_anchor = dist(&out_anchor);
        assert!(d_anchor < d_no_anchor * 0.1,
            "anchor should pull point 0 much closer to the target: {d_anchor} vs (no anchor) {d_no_anchor}");
        assert!(d_anchor < 0.05, "anchored point not close enough to target: {d_anchor}");

        // anchor_rms_after is reported right after cost_after.
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        let anchor_rms_after = out_anchor[base + 2];
        assert!(anchor_rms_after < 0.05, "anchor_rms_after too high: {anchor_rms_after}");
        let anchor_rms_no_anchor = out_no_anchor[base + 2];
        assert_eq!(anchor_rms_no_anchor, 0.0, "anchor_rms_after must be 0 with no anchors");
    }

    // Camera-centre priors resolve the otherwise free global translation gauge.
    // Translate every camera centre and point together: reprojections remain
    // exactly unchanged, so ordinary BA has no reason to undo it. Position priors
    // should pull the whole reconstruction back without spoiling reprojection.
    #[test]
    fn bundle_adjust_camera_priors_constrain_centres() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),       [0.0, 0.0, 6.0]),
            (so3_exp(&[0.05, -0.1, 0.02]),    [0.5, 0.1, 6.2]),
            (so3_exp(&[-0.08, 0.06, -0.03]),  [-0.4, 0.2, 5.8]),
            (so3_exp(&[0.03, 0.12, 0.05]),    [0.2, -0.3, 6.1]),
        ];
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 { for iy in -2..=2 {
            gt_pts.push([ix as f64 * 0.5, iy as f64 * 0.5, 0.2 * ((ix * iy) as f64).cos()]);
        }}
        let n_cam = gt_cams.len(); let n_pts = gt_pts.len();

        let mut obs = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, fx, fy, cx, cy, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        let mut k_flat = Vec::new();
        for _ in 0..n_cam { k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]); }

        let shift = [1.5, -0.8, 0.6];
        let mut cam_flat = Vec::new();
        let mut prior_flat = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            let rs = mat3_vec(r, &shift);
            let shifted_t = [t[0] - rs[0], t[1] - rs[1], t[2] - rs[2]];
            for row in r { for &v in row { cam_flat.push(v as f32); } }
            for &v in &shifted_t { cam_flat.push(v as f32); }
            let centre = mat3_vec(&mat3_transpose(r), &[-t[0], -t[1], -t[2]]);
            prior_flat.extend_from_slice(&[
                ci as f32, centre[0] as f32, centre[1] as f32, centre[2] as f32,
                1e4, 0.0, 0.0, 0.0, 1e4, 0.0, 0.0, 0.0, 1e4,
                1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0,
                0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
            ]);
        }
        let mut pt_flat = Vec::new();
        for p in &gt_pts { pt_flat.extend_from_slice(&[
            (p[0] + shift[0]) as f32, (p[1] + shift[1]) as f32, (p[2] + shift[2]) as f32,
        ]); }

        let out = bundle_adjust(
            &cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &prior_flat, 80, &[], 0, &[], &[], &[],
        );
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        assert!(out[base + 3] < 1e-3,
            "camera-centre priors did not resolve translation: RMS {}", out[base + 3]);
        assert!(out[base + 1] < 1e-3,
            "camera priors spoiled reprojection: {}px", out[base + 1]);
    }

    // Orientation priors resolve the free global rotation gauge while preserving
    // exact reprojection: rotate the entire scene coordinate frame, then ask BA
    // to recover the original camera rotations.
    #[test]
    fn bundle_adjust_camera_orientation_priors_constrain_rotations() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]), [0.0, 0.0, 6.0]),
            (so3_exp(&[0.04, -0.08, 0.02]), [0.5, 0.1, 6.1]),
            (so3_exp(&[-0.06, 0.05, -0.03]), [-0.4, 0.2, 5.9]),
        ];
        let gt_pts: Vec<V3> = (-2..=2).flat_map(|ix| (-2..=2).map(move |iy|
            [ix as f64 * 0.45, iy as f64 * 0.45, 0.15 * ((ix * iy) as f64).cos()]
        )).collect();
        let n_cam = gt_cams.len(); let n_pts = gt_pts.len();
        let mut obs = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = project_px(r, t, fx, fy, cx, cy, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        let q = so3_exp(&[0.14, -0.10, 0.08]);
        let qt = mat3_transpose(&q);
        let mut cam_flat = Vec::new(); let mut prior_flat = Vec::new();
        let mut k_flat = Vec::new();
        for (ci, (target_r, t)) in gt_cams.iter().enumerate() {
            let initial_r = mat3_mul(target_r, &qt);
            for row in &initial_r { for &v in row { cam_flat.push(v as f32); } }
            for &v in t { cam_flat.push(v as f32); }
            k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]);
            let centre = mat3_vec(&mat3_transpose(&initial_r), &[-t[0], -t[1], -t[2]]);
            prior_flat.extend_from_slice(&[
                ci as f32, centre[0] as f32, centre[1] as f32, centre[2] as f32,
                1e-9, 0.0, 0.0, 0.0, 1e-9, 0.0, 0.0, 0.0, 1e-9,
            ]);
            for row in target_r { for &v in row { prior_flat.push(v as f32); } }
            prior_flat.extend_from_slice(&[
                1e5, 0.0, 0.0, 0.0, 1e5, 0.0, 0.0, 0.0, 1e5,
            ]);
        }
        let mut pt_flat = Vec::new();
        for p in &gt_pts {
            let rotated = mat3_vec(&q, p);
            pt_flat.extend_from_slice(&[rotated[0] as f32, rotated[1] as f32, rotated[2] as f32]);
        }
        let out = bundle_adjust(
            &cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &prior_flat, 80, &[], 0, &[], &[], &[],
        );
        let mut angular_sse = 0.0;
        for (ci, (target_r, _)) in gt_cams.iter().enumerate() {
            let b = ci * 12;
            let fitted: M3 = [
                [out[b] as f64, out[b+1] as f64, out[b+2] as f64],
                [out[b+3] as f64, out[b+4] as f64, out[b+5] as f64],
                [out[b+6] as f64, out[b+7] as f64, out[b+8] as f64],
            ];
            let e = super::bundle::so3_log(&mat3_mul(&fitted, &mat3_transpose(target_r)));
            angular_sse += dot3(&e, &e);
        }
        let angular_rms = (angular_sse / n_cam as f64).sqrt();
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        assert!(angular_rms < 1e-3, "orientation priors left {angular_rms} rad RMS");
        assert!(out[base + 1] < 1e-3, "orientation priors spoiled reprojection: {}px", out[base + 1]);
    }

    // Dense MVS (Poisson prep): compute_depth_map must export per-pixel converged
    // plane normals in the trailing 3·npix f32 (camera-frame, unit, nz<0). Render a
    // slanted textured plane into a reference + one source view with known geometry,
    // seed the true depth, and check the recovered normals match the plane normal to
    // within a few degrees over the central region (borders clip the ZNCC window).
    #[test]
    fn compute_depth_map_exports_slanted_normals() {
        let (w, h) = (64usize, 48usize);
        let (fx, fy, cx, cy) = (80.0_f64, 80.0_f64, 32.0_f64, 24.0_f64);
        let npix = w * h;
        // Ground-truth plane normal in the reference/world frame (ref cam = identity
        // at origin). nz<0 ⇒ facing the camera; nonzero nx ⇒ slanted about the y axis.
        let n_true = normalize3(&[0.30, 0.0, -1.0]);
        // Plane n·X = c chosen so the principal ray hits depth 5.
        let c = 5.0 * n_true[2];

        // Deterministic surface texture as a function of the 3D point (world frame).
        let bright = |p: &V3| -> u8 {
            let s = 128.0 + 60.0 * (2.0 * p[0] + 1.0).sin()
                + 60.0 * (2.5 * p[1] - 0.5).sin()
                + 40.0 * (1.5 * (p[0] + p[1])).sin();
            s.clamp(0.0, 255.0) as u8
        };

        // Reference view: each pixel's ray hits the plane directly.
        let ray = |u: usize, v: usize| -> V3 {
            [(u as f64 - cx) / fx, (v as f64 - cy) / fy, 1.0]
        };
        let mut ref_gray = vec![0u8; npix];
        let mut seed = vec![0.0f32; npix];
        for v in 0..h {
            for u in 0..w {
                let r = ray(u, v);
                let depth = c / dot3(&n_true, &r); // n·(t·r)=c
                let p = [r[0] * depth, r[1] * depth, r[2] * depth];
                ref_gray[v * w + u] = bright(&p);
                seed[v * w + u] = depth as f32;
            }
        }

        // Source view: R = I, camera centre offset sideways (baseline). t = -R·C.
        let r_s: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
        let c_s: V3 = [-0.6, 0.1, 0.0];
        let t_s: V3 = [-c_s[0], -c_s[1], -c_s[2]];
        let r_st = mat3_transpose(&r_s);
        let mut src_gray = vec![0u8; npix];
        for v in 0..h {
            for u in 0..w {
                // Ray in source frame → world direction, intersect the plane.
                let rs = ray(u, v);
                let dir = mat3_vec(&r_st, &rs);
                let denom = dot3(&n_true, &dir);
                if denom.abs() < 1e-9 { continue; }
                let s = (c - dot3(&n_true, &c_s)) / denom;
                if s <= 0.0 { continue; }
                let p = [c_s[0] + s * dir[0], c_s[1] + s * dir[1], c_s[2] + s * dir[2]];
                src_gray[v * w + u] = bright(&p);
            }
        }

        let ref_k = [fx as f32, fy as f32, cx as f32, cy as f32];
        let src_dims = [w as u32, h as u32];
        let src_k = [fx as f32, fy as f32, cx as f32, cy as f32];
        let mut src_rel = Vec::new();
        for row in &r_s { for &x in row { src_rel.push(x as f32); } }
        for &x in &t_s { src_rel.push(x as f32); }

        let out = compute_depth_map(
            &ref_gray, w as u32, h as u32, &ref_k,
            &src_gray, &src_dims, &src_k, &src_rel, &[],
            &seed, 3.0, 8.0,
            3, 8, 1, 12345, 1.0,
            0.0, 0.0, 0, 1, &[], &[], 0.0, 0.0, 0.0, 0.0, &[], 0.0, 0.0,
        );
        assert_eq!(out.len(), npix * 5, "output must be depth+cost+3·normals");

        // Average recovered normal over the central region; borders clip the window.
        let (mut ax, mut ay, mut az, mut cnt) = (0.0f64, 0.0f64, 0.0f64, 0usize);
        for v in 8..h - 8 {
            for u in 8..w - 8 {
                let i = v * w + u;
                let n = [
                    out[npix * 2 + i * 3] as f64,
                    out[npix * 2 + i * 3 + 1] as f64,
                    out[npix * 2 + i * 3 + 2] as f64,
                ];
                ax += n[0]; ay += n[1]; az += n[2]; cnt += 1;
            }
        }
        let avg = normalize3(&[ax / cnt as f64, ay / cnt as f64, az / cnt as f64]);
        let ang = dot3(&avg, &n_true).clamp(-1.0, 1.0).acos().to_degrees();
        assert!(ang < 12.0, "recovered normal off by {ang:.1}° (avg {avg:?} vs {n_true:?})");
    }

    // Self-calibration (R6): a scene rendered with a known radial distortion k1, but
    // BA seeded with a pinhole model (k1 = 0) and asked to refine one shared radial
    // coefficient (refine_mode = 3). It must recover k1 and drive the fit to sub-pixel
    // — the check the k1-refinement path exists to pass.
    #[test]
    fn bundle_adjust_refines_shared_k1() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let k1_true = -0.15_f64; // barrel distortion
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),      [0.0, 0.0, 6.0]),
            (so3_exp(&[0.10, -0.14, 0.03]),  [0.8, 0.15, 6.3]),
            (so3_exp(&[-0.12, 0.10, -0.05]), [-0.7, 0.25, 5.7]),
            (so3_exp(&[0.05, 0.18, 0.06]),   [0.3, -0.4, 6.2]),
        ];
        let n_cam = gt_cams.len();
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 {
            for iy in -2..=2 {
                gt_pts.push([ix as f64 * 0.7, iy as f64 * 0.7, 0.3 * ((ix + 2 * iy) as f64).sin()]);
            }
        }
        let n_pts = gt_pts.len();

        // Distorted projection with the true k1 (Brown r² model; matches project_full).
        let proj_d = |r: &M3, t: &V3, x: &V3| -> (f64, f64) {
            let p = mat3_vec(r, x);
            let (xc, yc, zc) = (p[0] + t[0], p[1] + t[1], p[2] + t[2]);
            let (a, b) = (xc / zc, yc / zc);
            let d = 1.0 + k1_true * (a * a + b * b);
            (fx * a * d + cx, fy * b * d + cy)
        };
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = proj_d(r, t, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        // Seed intrinsics with the true focal but no distortion; one shared sensor.
        let mut k_flat: Vec<f32> = Vec::new();
        for _ in 0..n_cam { k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]); }
        let sensor_of_cam: Vec<i32> = vec![0; n_cam];

        // Seed poses + points at ground truth (only the distortion is unmodelled).
        let mut cam_flat: Vec<f32> = Vec::new();
        for (r, t) in &gt_cams {
            for row in r { for &v in row { cam_flat.push(v as f32); } }
            for &v in t { cam_flat.push(v as f32); }
        }
        let mut pt_flat: Vec<f32> = Vec::new();
        for x in &gt_pts { for &v in x { pt_flat.push(v as f32); } }

        // refine_mask 5 = f | k1 (bits 1 and 4).
        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &[], 100, &sensor_of_cam, 5, &[], &[], &[]);
        let intr_base = n_cam * 12 + n_pts * 3;
        let cost_before = out[intr_base + n_cam * 8];
        let cost_after = out[intr_base + n_cam * 8 + 1];
        assert!(cost_before > 1.0, "test setup too easy: before {cost_before}px");
        // Refined k1 is returned per camera (index 4 of the 7-wide K); sharing ⇒ all equal.
        for c in 0..n_cam {
            let k1 = out[intr_base + c * 8 + 4] as f64;
            assert!((k1 - k1_true).abs() < 0.02, "k1 not recovered: cam {c} k1 {k1} vs {k1_true}");
        }
        assert!(cost_after < 0.2, "BA did not fit the refined k1: {cost_after}px");
    }

    // Brown's decentring terms (OpenCV's p1, p2), on the 4-view rig of the k1 test. The
    // scene is rendered with OpenCV's published model, written out here on its own:
    //   x' = x·(1 + k1·r²) + 2p1·xy + p2·(r² + 2x²),  y' = y·(1 + k1·r²) + p1·(r² + 2y²) + 2p2·xy.
    fn tangential_scene(k1: f64, p1: f64, p2: f64) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<f32>, usize, usize) {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),      [0.0, 0.0, 6.0]),
            (so3_exp(&[0.10, -0.14, 0.03]),  [0.8, 0.15, 6.3]),
            (so3_exp(&[-0.12, 0.10, -0.05]), [-0.7, 0.25, 5.7]),
            (so3_exp(&[0.05, 0.18, 0.06]),   [0.3, -0.4, 6.2]),
            (so3_exp(&[-0.08, -0.12, 0.10]), [-0.4, -0.3, 5.9]),
        ];
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -3..=3 {
            for iy in -3..=3 {
                gt_pts.push([ix as f64 * 0.55, iy as f64 * 0.45, 0.3 * ((ix + 2 * iy) as f64).sin()]);
            }
        }
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let p = mat3_vec(r, x);
                let (a, b) = ((p[0] + t[0]) / (p[2] + t[2]), (p[1] + t[1]) / (p[2] + t[2]));
                let r2 = a * a + b * b;
                let xd = a * (1.0 + k1 * r2) + 2.0 * p1 * a * b + p2 * (r2 + 2.0 * a * a);
                let yd = b * (1.0 + k1 * r2) + p1 * (r2 + 2.0 * b * b) + 2.0 * p2 * a * b;
                obs.extend_from_slice(&[ci as f32, pi as f32, (fx * xd + cx) as f32, (fy * yd + cy) as f32]);
            }
        }
        let mut k_flat = Vec::new();
        let mut cam_flat = Vec::new();
        for (r, t) in &gt_cams {
            k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]);
            for row in r { for &v in row { cam_flat.push(v as f32); } }
            for &v in t { cam_flat.push(v as f32); }
        }
        let mut pt_flat = Vec::new();
        for x in &gt_pts { for &v in x { pt_flat.push(v as f32); } }
        (obs, k_flat, cam_flat, pt_flat, gt_cams.len(), gt_pts.len())
    }

    #[test]
    fn bundle_adjust_projects_with_opencv_decentring() {
        // Seeded with the true lens and refining nothing, the scene fits exactly: the
        // solver's p1, p2 are OpenCV's, not swapped and not of the other sign.
        let (k1, p1, p2) = (-0.12, 0.0021, -0.0008);
        let (obs, k_flat, cam_flat, pt_flat, n_cam, n_pts) = tangential_scene(k1, p1, p2);
        let lens: Vec<f32> = (0..n_cam).flat_map(|_| [0.0, k1 as f32, 0.0, 0.0, 0.0, p1 as f32, p2 as f32]).collect();
        let (oi, op) = split_obs(&obs);
        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[], &[], 5, &vec![0; n_cam], 0, &[], &[], &lens);
        let base = n_cam * 12 + n_pts * 3 + n_cam * 10;
        assert!(out[base] < 1e-3, "true lens does not fit: {}px before", out[base]);
        // The 7-float lens list returns p1, p2 after k1–k4.
        assert!((out[n_cam * 12 + n_pts * 3 + 8] as f64 - p1).abs() < 1e-7);
        assert!((out[n_cam * 12 + n_pts * 3 + 9] as f64 - p2).abs() < 1e-7);
    }

    #[test]
    fn bundle_adjust_recovers_decentring_from_a_pinhole_seed() {
        let (k1, p1, p2) = (-0.12, 0.0021, -0.0008);
        let (obs, k_flat, cam_flat, pt_flat, n_cam, n_pts) = tangential_scene(k1, p1, p2);
        let lens: Vec<f32> = vec![0.0; n_cam * 7];
        let (oi, op) = split_obs(&obs);
        // refine_mask f | k1 | p1,p2 (1 | 4 | 256).
        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[], &[], 100, &vec![0; n_cam], 261, &[], &[], &lens);
        let ib = n_cam * 12 + n_pts * 3;
        let (before, after) = (out[ib + n_cam * 10], out[ib + n_cam * 10 + 1]);
        assert!(before > 0.5, "test setup too easy: {before}px");
        for c in 0..n_cam {
            let (rk1, rp1, rp2) = (out[ib + c * 10 + 4] as f64, out[ib + c * 10 + 8] as f64, out[ib + c * 10 + 9] as f64);
            assert!((rk1 - k1).abs() < 0.01, "k1 {rk1} vs {k1}");
            assert!((rp1 - p1).abs() < 2e-4, "p1 {rp1} vs {p1}");
            assert!((rp2 - p2).abs() < 2e-4, "p2 {rp2} vs {p2}");
        }
        assert!(after < 0.05, "did not fit the decentring: {after}px");
        // Without the p bit the same seed cannot fit it: the terms are what closes the gap.
        let radial = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[], &[], 100, &vec![0; n_cam], 5, &[], &[], &lens);
        assert!(radial[ib + n_cam * 10 + 1] > 5.0 * after, "radial alone fits as well: {}px", radial[ib + n_cam * 10 + 1]);
    }

    #[test]
    fn a_zero_decentring_list_is_the_five_float_lens_exactly() {
        // Seven floats a camera with p = 0 and no p bit: the same solve, bit for bit, as
        // the five-float list (only the output's intrinsics stride differs).
        let (obs, k_flat, cam_flat, pt_flat, n_cam, n_pts) = tangential_scene(-0.12, 0.0, 0.0);
        let (oi, op) = split_obs(&obs);
        let five = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[], &[], 50, &vec![0; n_cam], 5, &[], &[], &vec![0.0; n_cam * 5]);
        let seven = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &oi, &op, &[], &[], &[], &[], 50, &vec![0; n_cam], 5, &[], &[], &vec![0.0; n_cam * 7]);
        let head = n_cam * 12 + n_pts * 3;
        assert_eq!(five[..head], seven[..head]);
        for c in 0..n_cam { assert_eq!(five[head + c * 8..head + c * 8 + 8], seven[head + c * 10..head + c * 10 + 8]); }
        assert_eq!(five[head + n_cam * 8..], seven[head + n_cam * 10..]);
    }

    // Full radial polynomial: recover k1 AND k2 from a scene rendered with both. Same
    // 4-view rig; refine_mask = f|k1|k2 (1|4|8 = 13). Guards the k2 Jacobian + the
    // nCam×7 output stride.
    #[test]
    fn bundle_adjust_refines_k1_k2() {
        let (fx, fy, cx, cy) = (800.0_f64, 800.0_f64, 320.0_f64, 240.0_f64);
        let (k1_true, k2_true) = (-0.15_f64, 0.05_f64);
        let gt_cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),      [0.0, 0.0, 6.0]),
            (so3_exp(&[0.10, -0.14, 0.03]),  [0.8, 0.15, 6.3]),
            (so3_exp(&[-0.12, 0.10, -0.05]), [-0.7, 0.25, 5.7]),
            (so3_exp(&[0.05, 0.18, 0.06]),   [0.3, -0.4, 6.2]),
        ];
        let n_cam = gt_cams.len();
        let mut gt_pts: Vec<V3> = Vec::new();
        for ix in -2..=2 {
            for iy in -2..=2 {
                gt_pts.push([ix as f64 * 0.7, iy as f64 * 0.7, 0.3 * ((ix + 2 * iy) as f64).sin()]);
            }
        }
        let n_pts = gt_pts.len();
        let proj_d = |r: &M3, t: &V3, x: &V3| -> (f64, f64) {
            let p = mat3_vec(r, x);
            let (xc, yc, zc) = (p[0] + t[0], p[1] + t[1], p[2] + t[2]);
            let (a, b) = (xc / zc, yc / zc);
            let r2 = a * a + b * b;
            let d = 1.0 + k1_true * r2 + k2_true * r2 * r2;
            (fx * a * d + cx, fy * b * d + cy)
        };
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in gt_cams.iter().enumerate() {
            for (pi, x) in gt_pts.iter().enumerate() {
                let (u, v) = proj_d(r, t, x);
                obs.extend_from_slice(&[ci as f32, pi as f32, u as f32, v as f32]);
            }
        }
        let mut k_flat: Vec<f32> = Vec::new();
        for _ in 0..n_cam { k_flat.extend_from_slice(&[fx as f32, fy as f32, cx as f32, cy as f32]); }
        let sensor_of_cam: Vec<i32> = vec![0; n_cam];
        let mut cam_flat: Vec<f32> = Vec::new();
        for (r, t) in &gt_cams {
            for row in r { for &v in row { cam_flat.push(v as f32); } }
            for &v in t { cam_flat.push(v as f32); }
        }
        let mut pt_flat: Vec<f32> = Vec::new();
        for x in &gt_pts { for &v in x { pt_flat.push(v as f32); } }

        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &split_obs(&obs).0, &split_obs(&obs).1, &[], &[], &[], &[], 120, &sensor_of_cam, 13, &[], &[], &[]);
        let intr_base = n_cam * 12 + n_pts * 3;
        let cost_after = out[intr_base + n_cam * 8 + 1];
        for c in 0..n_cam {
            let k1 = out[intr_base + c * 8 + 4] as f64;
            let k2 = out[intr_base + c * 8 + 5] as f64;
            assert!((k1 - k1_true).abs() < 0.02, "k1 not recovered: cam {c} k1 {k1} vs {k1_true}");
            assert!((k2 - k2_true).abs() < 0.02, "k2 not recovered: cam {c} k2 {k2} vs {k2_true}");
        }
        assert!(cost_after < 0.2, "BA did not fit the refined k1,k2: {cost_after}px");
    }

    // A wide fisheye rig for the Kannala–Brandt tests: rays out to ~55° off-axis.
    // Returns (cameras, points, observations rendered through `lens`, intrinsics flat).
    fn fisheye_scene(f: f64, lens: [f64; 4]) -> (Vec<(M3, V3)>, Vec<V3>, Vec<f32>) {
        let (cx, cy) = (320.0_f64, 240.0_f64);
        let cams: Vec<(M3, V3)> = vec![
            (so3_exp(&[0.0, 0.0, 0.0]),      [0.0, 0.0, 2.5]),
            (so3_exp(&[0.10, -0.14, 0.03]),  [0.6, 0.15, 2.7]),
            (so3_exp(&[-0.12, 0.10, -0.05]), [-0.5, 0.25, 2.4]),
            (so3_exp(&[0.05, 0.18, 0.06]),   [0.3, -0.4, 2.6]),
            (so3_exp(&[-0.08, -0.12, 0.10]), [-0.2, 0.5, 2.8]),
        ];
        let mut pts: Vec<V3> = Vec::new();
        for ix in -3..=3 { for iy in -3..=3 {
            pts.push([ix as f64 * 1.2, iy as f64 * 1.2, 0.4 * ((ix + 2 * iy) as f64).sin()]);
        } }
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in cams.iter().enumerate() {
            for (pi, x) in pts.iter().enumerate() {
                let p = mat3_vec(r, x);
                let (xc, yc, zc) = (p[0] + t[0], p[1] + t[1], p[2] + t[2]);
                let (a, b) = (xc / zc, yc / zc);
                let rr = (a * a + b * b).sqrt();
                let th = rr.atan(); let t2 = th * th;
                let m = if rr < 1e-12 { 1.0 } else { th * (1.0 + t2 * (lens[0] + t2 * (lens[1] + t2 * (lens[2] + t2 * lens[3])))) / rr };
                obs.extend_from_slice(&[ci as f32, pi as f32, (f * a * m + cx) as f32, (f * b * m + cy) as f32]);
            }
        }
        (cams, pts, obs)
    }
    fn flat_scene(cams: &[(M3, V3)], pts: &[V3], f: f64) -> (Vec<f32>, Vec<f32>, Vec<f32>) {
        let mut cam_flat = Vec::new();
        for (r, t) in cams { for row in r { for &v in row { cam_flat.push(v as f32); } } for &v in t { cam_flat.push(v as f32); } }
        let pt_flat = pts.iter().flat_map(|x| x.iter().map(|&v| v as f32)).collect();
        let k_flat = (0..cams.len()).flat_map(|_| [f as f32, f as f32, 320.0, 240.0]).collect();
        (cam_flat, pt_flat, k_flat)
    }

    // A calibrated fisheye: observations in the recorded pixels, the seed lens exact.
    // Perturbed points must settle back to zero residual — which only happens if the
    // Kannala–Brandt projection and its pose/point Jacobians are right. Read as pinhole
    // (no fisheye_flat) the same observations cannot be fitted.
    #[test]
    fn bundle_adjust_fits_a_calibrated_fisheye() {
        let lens = [0.05, -0.01, 0.002, -0.0003];
        let (cams, pts, obs) = fisheye_scene(300.0, lens);
        let (n_cam, n_pts) = (cams.len(), pts.len());
        let noisy: Vec<V3> = pts.iter().enumerate()
            .map(|(i, p)| [p[0] + 0.03 * ((i % 5) as f64 - 2.0), p[1] - 0.02 * ((i % 3) as f64 - 1.0), p[2] + 0.04]).collect();
        let (cam_flat, pt_flat, k_flat) = flat_scene(&cams, &noisy, 300.0);
        let fish: Vec<f32> = (0..n_cam).flat_map(|_| [4.0, lens[0] as f32, lens[1] as f32, lens[2] as f32, lens[3] as f32]).collect();
        let (idx, px) = split_obs(&obs);
        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &idx, &px, &[], &[], &[], &[], 60, &[], 0, &[], &[], &fish);
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        assert!(out[base] > 0.5, "test setup too easy: before {}px", out[base]);
        assert!(out[base + 1] < 1e-3, "fisheye BA did not converge: {}px", out[base + 1]);
        // The seed lens comes back unchanged when nothing is refined.
        for j in 0..4 { assert!((out[n_cam * 12 + n_pts * 3 + 4 + j] as f64 - lens[j]).abs() < 1e-6); }

        let pinhole = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &idx, &px, &[], &[], &[], &[], 60, &[], 0, &[], &[], &[]);
        assert!(pinhole[base + 1] > 1.0, "a pinhole fitted fisheye pixels: {}px", pinhole[base + 1]);
    }

    // A pinhole camera's Brown k1, k2 seeded through `fisheye_flat` with terms 0 (the BAL
    // bench, examples/bal.rs): observations rendered through a distorting pinhole fit with
    // the seed and nothing refined, and the seed comes back; without it they cannot.
    #[test]
    fn bundle_adjust_seeds_a_pinhole_brown_lens() {
        let (f, k1, k2, cx, cy) = (300.0f64, 0.08f64, -0.02f64, 320.0f64, 240.0f64);
        let (cams, pts, _) = fisheye_scene(f, [0.0; 4]);
        let mut obs: Vec<f32> = Vec::new();
        for (ci, (r, t)) in cams.iter().enumerate() {
            for (pi, x) in pts.iter().enumerate() {
                let p = mat3_vec(r, x);
                let (a, b) = ((p[0] + t[0]) / (p[2] + t[2]), (p[1] + t[1]) / (p[2] + t[2]));
                let r2 = a * a + b * b;
                let m = 1.0 + k1 * r2 + k2 * r2 * r2;
                obs.extend_from_slice(&[ci as f32, pi as f32, (f * a * m + cx) as f32, (f * b * m + cy) as f32]);
            }
        }
        let (n_cam, n_pts) = (cams.len(), pts.len());
        let noisy: Vec<V3> = pts.iter().enumerate().map(|(i, p)| [p[0] + 0.02 * ((i % 5) as f64 - 2.0), p[1], p[2] + 0.03]).collect();
        let (cam_flat, pt_flat, k_flat) = flat_scene(&cams, &noisy, f);
        let (idx, px) = split_obs(&obs);
        let seed: Vec<f32> = (0..n_cam).flat_map(|_| [0.0, k1 as f32, k2 as f32, 0.0, 0.0]).collect();
        let base = n_cam * 12 + n_pts * 3 + n_cam * 8;
        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &idx, &px, &[], &[], &[], &[], 60, &[], 0, &[], &[], &seed);
        assert!(out[base + 1] < 1e-3, "seeded pinhole BA did not converge: {}px", out[base + 1]);
        let ib = n_cam * 12 + n_pts * 3;
        assert!((out[ib + 4] as f64 - k1).abs() < 1e-6 && (out[ib + 5] as f64 - k2).abs() < 1e-6, "seed not returned");
        let unseeded = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &idx, &px, &[], &[], &[], &[], 60, &[], 0, &[], &[], &[]);
        assert!(unseeded[base + 1] > 0.1, "an undistorted pinhole fitted distorted pixels: {}px", unseeded[base + 1]);
    }

    // Self-calibrating a fisheye: seeded equidistant (all k = 0) with a 3% focal error,
    // two refinable terms. BA must recover f, k1, k2 and hold k3/k4 — terms the
    // two-term lens does not have — at their seed, even with the k3/k4 bits set.
    #[test]
    fn bundle_adjust_self_calibrates_a_fisheye() {
        let (f_true, lens) = (300.0, [0.06, -0.012, 0.0, 0.0]);
        let (cams, pts, obs) = fisheye_scene(f_true, lens);
        let (n_cam, n_pts) = (cams.len(), pts.len());
        let (cam_flat, pt_flat, k_flat) = flat_scene(&cams, &pts, f_true * 1.03);
        let fish: Vec<f32> = (0..n_cam).flat_map(|_| [2.0f32, 0.0, 0.0, 0.0, 0.0]).collect();
        let (idx, px) = split_obs(&obs);
        // 1|4|8|16|32: f, k1, k2, k3, k4.
        let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &idx, &px, &[], &[], &[], &[], 150, &vec![0; n_cam], 61, &[], &[], &fish);
        let ib = n_cam * 12 + n_pts * 3;
        let cost_after = out[ib + n_cam * 8 + 1];
        assert!(cost_after < 0.05, "fisheye self-calibration did not fit: {cost_after}px");
        for c in 0..n_cam {
            let k = &out[ib + c * 8..ib + c * 8 + 8];
            assert!((k[0] as f64 - f_true).abs() < 0.5, "f not recovered: {}", k[0]);
            assert!((k[4] as f64 - lens[0]).abs() < 0.005, "k1 not recovered: {}", k[4]);
            assert!((k[5] as f64 - lens[1]).abs() < 0.005, "k2 not recovered: {}", k[5]);
            assert_eq!(k[6], 0.0, "k3 moved on a two-term fisheye");
            assert_eq!(k[7], 0.0, "k4 moved on a two-term fisheye");
        }
    }

    // Jacobi's stop test was an absolute 1e-14 on the largest off-diagonal. Any
    // input whose AᵀA is small in absolute terms (a cross-covariance of mm-scale
    // points, DLT rows in small units) stopped before the first rotation and
    // returned the identity as "eigenvectors". The test must hold at every scale.
    #[test]
    fn svd3_is_scale_invariant() {
        let mut rng = Lcg(31);
        for &scale in &[1e-7, 1e-4, 1e-2, 1.0, 1e3, 1e6] {
            for _ in 0..500 {
                let a: M3 = [0, 1, 2].map(|_| [rng.sym(scale), rng.sym(scale), rng.sym(scale)]);
                let (u, s, v) = svd3(&a);
                let mut us = u;
                for i in 0..3 { for j in 0..3 { us[i][j] *= s[j]; } }
                let back = mat3_mul(&us, &mat3_transpose(&v));
                let norm = mat_diff(&a, &[[0.0; 3]; 3]);
                // κ(A) can be large for a random A, and U's columns are only formed
                // for s_j > 1e-6·s₁; judge V (the eigenvectors) and the reconstruction.
                let vtv = mat3_mul(&mat3_transpose(&v), &v);
                let mut off = 0.0;
                for i in 0..3 { for j in 0..3 { off += (vtv[i][j] - if i == j { 1.0 } else { 0.0 }).abs(); } }
                assert!(off < 1e-9, "V not orthonormal at scale {scale}: {off}");
                if s[2] > 1e-3 * s[0] {
                    assert!(mat_diff(&a, &back) < 1e-9 * norm, "A ≠ USVᵀ at scale {scale}: {}", mat_diff(&a, &back) / norm);
                }
            }
        }
    }

    #[test]
    fn null4_is_scale_invariant() {
        let mut rng = Lcg(37);
        for &scale in &[1e-7, 1e-4, 1.0, 1e4] {
            for _ in 0..500 {
                // Rows orthogonal to a known null vector x: r = y − (y·x)x.
                let mut x = [rng.sym(1.0), rng.sym(1.0), rng.sym(1.0), rng.sym(1.0)];
                let xn = (x.iter().map(|v| v * v).sum::<f64>()).sqrt();
                for v in x.iter_mut() { *v /= xn; }
                let rows: Vec<[f64; 4]> = (0..4).map(|_| {
                    let y = [rng.sym(scale), rng.sym(scale), rng.sym(scale), rng.sym(scale)];
                    let d: f64 = (0..4).map(|i| y[i] * x[i]).sum();
                    [y[0] - d * x[0], y[1] - d * x[1], y[2] - d * x[2], y[3] - d * x[3]]
                }).collect();
                let n = null4(&rows);
                let cos: f64 = (0..4).map(|i| n[i] * x[i]).sum::<f64>().abs();
                assert!(cos > 1.0 - 1e-9, "null4 missed the null vector at scale {scale}: |cos| {cos}");
            }
        }
    }
}
