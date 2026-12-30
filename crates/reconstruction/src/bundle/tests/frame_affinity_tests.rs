// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

use super::*;
use super::f32_entry::bundle_adjust;

// The frame's affinity and non-orthogonality (b1, b2: camera.rs frame_u) against a scene
// projected with known ones: u = (f + b1)·a + b2·b + cx, v = f·b + cy (Metashape's frame
// model). Two strips over hilly ground with tilted photos and camera priors, f 1000 px.
const F: f64 = 1000.0;
const W: f64 = 1000.0;
const H: f64 = 750.0;
const B1: f64 = 20.0;
const B2: f64 = -15.0;

fn scene() -> (Vec<(M3, V3)>, Vec<V3>) {
    let nadir: M3 = [[1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, -1.0]];
    let mut cams = Vec::new();
    for strip in 0..3 {
        for k in 0..8 {
            let a = 10f64.to_radians() * if (k + strip) % 2 == 0 { 1.0 } else { -1.0 };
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

// A solve of the scene seen through (B1, B2), from seeds `b_seed`, refining `mask`:
// → (fx, b1, b2, rms).
fn solve(b_seed: [f64; 2], mask: u32) -> (f64, f64, f64, f64) {
    let (cams, pts) = scene();
    let (n_cam, n_pts) = (cams.len(), pts.len());
    let (mut obs_idx, mut obs_px) = (Vec::new(), Vec::new());
    // A fixed pseudo-noise of ±0.2 px, so the solve has a floor to reach.
    let mut s = 0u32;
    let mut noise = || { s = s.wrapping_mul(1103515245).wrapping_add(12345); ((s >> 8) % 1000) as f64 / 2500.0 - 0.2 };
    for (ci, (r, t)) in cams.iter().enumerate() {
        for (pi, x) in pts.iter().enumerate() {
            let p = mat3_vec(r, x);
            let c = [p[0] + t[0], p[1] + t[1], p[2] + t[2]];
            let (a, b) = (c[0] / c[2], c[1] / c[2]);
            let (u, v) = ((F + B1) * a + B2 * b + W / 2.0, F * b + H / 2.0);
            if u < 0.0 || u > W || v < 0.0 || v > H { continue; }
            obs_idx.extend_from_slice(&[ci as u32, pi as u32]);
            obs_px.extend_from_slice(&[(u + noise()) as f32, (v + noise()) as f32]);
        }
    }
    let cam_flat: Vec<f32> = cams.iter().flat_map(|(r, t)| r.iter().flatten().chain(t.iter()).map(|&v| v as f32).collect::<Vec<_>>()).collect();
    let k_flat: Vec<f32> = (0..n_cam).flat_map(|_| [F as f32, F as f32, (W / 2.0) as f32, (H / 2.0) as f32]).collect();
    let pt_flat: Vec<f32> = pts.iter().flat_map(|x| x.map(|v| v as f32)).collect();
    let obs_w = vec![1f32; obs_px.len()];
    // Camera priors at the true centres fix the datum and the scale.
    let mut prior_flat = Vec::new();
    for (ci, (r, t)) in cams.iter().enumerate() {
        let c = mat3_vec(&mat3_transpose(r), t);
        prior_flat.push(ci as f32);
        for k in 0..3 { prior_flat.push(-c[k] as f32); }
        prior_flat.extend_from_slice(&[100.0, 0.0, 0.0, 0.0, 100.0, 0.0, 0.0, 0.0, 100.0]);
        prior_flat.extend(std::iter::repeat_n(0f32, 18));
    }
    // A Brown camera's 9 lens floats: [terms 0, k1–k4, p1, p2, b1, b2].
    let lens: Vec<f32> = (0..n_cam).flat_map(|_| [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, b_seed[0] as f32, b_seed[1] as f32]).collect();
    let mut solver = vec![f32::NAN; 11];
    solver[8] = 0.0;
    let out = bundle_adjust(&cam_flat, &k_flat, &pt_flat, &obs_idx, &obs_px, &obs_w, &[], &[], &prior_flat, 60,
                            &vec![0i32; n_cam], mask, &solver, &[], &lens);
    let at = n_cam * 12 + n_pts * 3;
    // 12 intrinsics a camera with a 9-float lens list: fx fy cx cy k1–k4 p1 p2 b1 b2.
    let (fx, b1, b2) = (out[at] as f64, out[at + 10] as f64, out[at + 11] as f64);
    let rms = out[at + n_cam * 12 + 1] as f64;
    (fx, b1, b2, rms)
}

// Solved from zero, b1 and b2 come back as the scene has them, and the residual falls
// to the noise floor.
#[test]
fn the_solve_recovers_the_frames_b1_and_b2() {
    let (fx, b1, b2, rms) = solve([0.0, 0.0], 1 | 512 | 1024);
    assert!((b1 - B1).abs() < 0.3, "b1 {b1}, truth {B1}");
    assert!((b2 - B2).abs() < 0.3, "b2 {b2}, truth {B2}");
    assert!((fx - F).abs() < 1.0, "fx {fx}");
    assert!(rms < 0.2, "rms {rms} px");
}

// Held at the truth as seeds (not refined), the projection uses them: the focal stays
// and the residual is at the floor. Left out, the residual is not: the poses and points
// take up most of an affinity (these terms are weakly determined), not all of it.
#[test]
fn seeded_b1_and_b2_are_part_of_the_projection() {
    let (fx, b1, b2, rms) = solve([B1, B2], 1);
    assert!((b1 - B1).abs() < 1e-4 && (b2 - B2).abs() < 1e-4, "seeds kept: {b1}, {b2}");
    assert!((fx - F).abs() < 1.0 && rms < 0.2, "fx {fx}, rms {rms}");
    let (_, _, _, rms0) = solve([0.0, 0.0], 1);
    assert!(rms0 > rms + 0.05, "without them the residual stays: {rms0} vs {rms}");
}
