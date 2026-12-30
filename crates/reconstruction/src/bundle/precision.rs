// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A posteriori precision of a solve (solver slot 14): the variance factor σ0², a variance
// component per kind of observation, each camera's position and orientation covariance,
// each tie point's horizontal and vertical variance, and a leave-one-out outlier test of
// every control item (GCP anchors, DEM anchors, camera positions). All from the inverse of
// the reduced system at the solution, on the sparse factor's pattern
// (sparse_chol.rs `selected_inverse`): about the work of one more factorisation.

#[allow(unused_imports)]
use crate::linalg::*;
#[allow(unused_imports)]
use crate::par::map_indexed;
#[allow(unused_imports)]
use super::*;
use crate::sparse_chol::{SelInv, Symbolic};

// The observation groups, in output order: tie points, GCP marks (the image observations
// of GCP points), GCP anchors, DEM anchors (F13), camera positions, camera orientations.
pub(crate) const PRECISION_GROUPS: usize = 6;
// [status, σ0², redundancy, per group (Σ v·P·v, redundancy, count)].
pub(crate) const PRECISION_HEAD: usize = 3 + 3 * PRECISION_GROUPS;
// Per camera: its centre's covariance (xx, xy, xz, yy, yz, zz, solver units²), then its
// orientation's about the camera's own axes (x right, y down, z the viewing axis; rad²).
pub(crate) const PRECISION_CAM: usize = 12;
// Per point: the trace of its covariance and its variance along the given up direction
// (NaN without one).
pub(crate) const PRECISION_PT: usize = 2;
// Per anchor or camera position: [index, T, dof, redundancy, dx, dy, dz]: the point or
// camera it is, the test statistic (χ² with `dof` degrees of freedom under σ0 = 1: the
// directions the rest of the solve checks it in), its redundancy number, and where the
// rest of the solve puts it less its target (the leave-one-out offset, solver units).
// T and the offset are NaN, dof 0, where nothing checks it.
pub(crate) const PRECISION_CONTROL: usize = 7;

// Status (the section's first float).
pub(crate) const PRECISION_OK: f64 = 0.0;
// No datum: without camera positions, anchors or two fixed cameras the block's position,
// rotation and scale are free, and a camera's precision depends on which datum is chosen.
pub(crate) const PRECISION_NO_DATUM: f64 = 1.0;
// 2.0 is not given (it was "too large", now PRECISION_APPROX).
// The reduced system at the solution is singular.
pub(crate) const PRECISION_SINGULAR: f64 = 3.0;
// The reduced system was solved implicitly (too large to store), or its factor does not fit
// the memory: the control check only, each item's
// covariance taken conditional on the rest of the block (a camera's from its own block of
// S, a GCP point's from its own C), which is never larger than its marginal, so a test can
// miss a borderline error but not fail a right value. σ0 and the weighted squares per
// group are exact; the cameras', points' and groups' redundancies are not given (n_cam and
// n_pts 0, redundancies NaN).
pub(crate) const PRECISION_APPROX: f64 = 4.0;

// A direction of a control item is tested when its observation keeps at least this share
// of its variance there in the residual (an eigenvalue of Q_vv against Σ_eff): one the solve
// takes on whole (a GCP seen in one photo, along that photo's ray) has nothing to check it.
const MIN_REDUNDANCY_SHARE: f64 = 0.05;

/// The section for a solve that gives no precision: its status, NaN, no items.
pub(crate) fn precision_failed(status: f64) -> Vec<f64> {
    let mut out = vec![f64::NAN; PRECISION_HEAD];
    out[0] = status;
    out.extend_from_slice(&[0.0; 4]);
    out
}

// Symmetric 3×3 → (xx, xy, xz, yy, yz, zz).
fn sym6(m: &M3) -> [f64; 6] { [m[0][0], m[0][1], m[0][2], m[1][1], m[1][2], m[2][2]] }

fn mat3_add(a: &M3, b: &M3, s: f64) -> M3 { [0, 1, 2].map(|i| [0, 1, 2].map(|j| a[i][j] + s * b[i][j])) }

fn trace_mul(a: &M3, b: &M3) -> f64 { (0..3).map(|i| (0..3).map(|k| a[i][k] * b[k][i]).sum::<f64>()).sum() }

fn quad(v: &V3, m: &M3) -> f64 { dot3(v, &mat3_vec(m, v)) }

// The lower Cholesky factor of a symmetric positive-definite 3×3, and its inverse.
fn chol3(m: &M3) -> Option<(M3, M3)> {
    let mut l = [[0f64; 3]; 3];
    for j in 0..3 {
        let d = m[j][j] - (0..j).map(|k| l[j][k] * l[j][k]).sum::<f64>();
        if !(d > 0.0) { return None; }
        l[j][j] = d.sqrt();
        for i in j + 1..3 { l[i][j] = (m[i][j] - (0..j).map(|k| l[i][k] * l[j][k]).sum::<f64>()) / l[j][j]; }
    }
    let mut li = [[0f64; 3]; 3];
    for c in 0..3 {
        li[c][c] = 1.0 / l[c][c];
        for i in c + 1..3 { li[i][c] = -(c..i).map(|k| l[i][k] * li[k][c]).sum::<f64>() / l[i][i]; }
    }
    Some((l, li))
}

/// The leave-one-out test of a 3-D control observation l = target with covariance Σ_ll,
/// given v = l − l̂ (its residual), the robust weight w it had in the solve (Σ_eff = Σ_ll / w)
/// and Σ_l̂, the estimate's covariance there. Whitened by Σ_eff = L·Lᵀ, Q_vv = Σ_eff − Σ_l̂
/// becomes M = L⁻¹·Q_vv·L⁻ᵀ, whose eigenvalues s_j ∈ [0, 1] are the share of the
/// observation's variance the rest of the solve checks along each eigenvector. Along those
/// with s_j past MIN_REDUNDANCY_SHARE, the rest of the solve puts it at l − e, e_j = v_j / s_j,
/// with variance 1/s_j − 1 (Σ_l̂⁻ = Σ_eff·Q_vv⁻¹·Σ_eff − Σ_eff), so
/// T = Σ_j e_j² / (w + 1/s_j − 1) is χ² with that many degrees of freedom under σ0 = 1. With
/// w = 1 and every direction kept it is Baarda's vᵀ·Q_vv⁻¹·v; unlike that, it does not
/// depend on the weight the robust loss gave the observation. → (T, degrees of freedom,
/// −e: the leave-one-out estimate less the target), None when no direction is checked.
pub(crate) fn loo_test(v: &V3, sigma_ll: &M3, w: f64, sigma_hat: &M3) -> Option<(f64, usize, V3)> {
    let eff = sigma_ll.map(|r| r.map(|x| x / w));
    let (l, li) = chol3(&eff)?;
    let qvv = mat3_add(&eff, sigma_hat, -1.0);
    let mut mm = mat3_mul(&mat3_mul(&li, &qvv), &mat3_transpose(&li));
    for i in 0..3 { for j in 0..i { let x = 0.5 * (mm[i][j] + mm[j][i]); mm[i][j] = x; mm[j][i] = x; } }
    let (_, s, vecs) = svd3(&mm);
    let vt = mat3_vec(&li, v);
    let (mut t, mut dof, mut ew) = (0.0, 0usize, [0f64; 3]);
    for j in 0..3 {
        let sj = s[j].min(1.0);
        if !(sj > MIN_REDUNDANCY_SHARE) { continue; }
        let u = [vecs[0][j], vecs[1][j], vecs[2][j]];
        let ej = dot3(&u, &vt) / sj;
        t += ej * ej / (w + 1.0 / sj - 1.0);
        dof += 1;
        for k in 0..3 { ew[k] += ej * u[k]; }
    }
    if dof == 0 || !t.is_finite() { return None; }
    let e = mat3_vec(&l, &ew);
    Some((t, dof, [-e[0], -e[1], -e[2]]))
}

// The scalar case, along one direction u (a DEM anchor's vertical): the same test.
fn loo_test_1d(v: f64, var_ll: f64, w: f64, var_hat: f64) -> Option<(f64, f64)> {
    let eff = var_ll / w;
    let s = ((eff - var_hat) / eff).min(1.0);
    if !(s > MIN_REDUNDANCY_SHARE) { return None; }
    let e = v / s;
    let t = e * e / eff / (w + 1.0 / s - 1.0);
    t.is_finite().then_some((t, -e))
}

thread_local! {
    static ELIST: std::cell::RefCell<EList> = std::cell::RefCell::new(EList::default());
}

// What a point's covariance needs: its blocks' E·C⁻¹ rows (one 3-vector a variable).
struct PointParts { blocks: Vec<(usize, usize, usize)>, y: Vec<[f64; 3]>, cinv: M3 }

fn point_parts(m: &Model, st: &State, dh: f64, cmat: &[M3], pi: usize) -> Option<PointParts> {
    let cinv = inv3(&cmat[pi])?;
    ELIST.with(|el| {
        let el = &mut *el.borrow_mut();
        m.eblocks(pi, st, dh, el);
        let blocks = el.blocks.iter().map(|b| (b.blk, b.dim, b.at)).collect();
        let y = el.rows.iter().map(|r| [0, 1, 2].map(|j| r[0] * cinv[0][j] + r[1] * cinv[1][j] + r[2] * cinv[2][j])).collect();
        Some(PointParts { blocks, y, cinv })
    })
}

// What the covariances come from: the selected inverse of S, or (past the memory) S's own
// diagonal blocks, for covariances conditional on the rest of the block (PRECISION_APPROX).
enum Inverse<'a> { Selected(SelInv<'a>), Conditional(&'a BlockPattern, &'a [f64]) }

impl Inverse<'_> {
    // Block (a, b) of S⁻¹ (conditional: only a == b, and only a pose block, inverted).
    fn block(&self, a: usize, b: usize, out: &mut [f64]) -> bool {
        match self {
            Inverse::Selected(z) => z.block(a, b, out),
            Inverse::Conditional(pat, s) => {
                if a != b || pat.dims[a] != 6 { return false; }
                let base = pat.diag_at[a];
                let m: [[f64; 6]; 6] = std::array::from_fn(|i| std::array::from_fn(|j| s[base + i * 6 + j]));
                for c in 0..6 {
                    let mut e = [0f64; 6];
                    e[c] = 1.0;
                    let Some(x) = solve6(&m, &e) else { return false };
                    for r in 0..6 { out[r * 6 + c] = x[r]; }
                }
                true
            }
        }
    }
    fn approx(&self) -> bool { matches!(self, Inverse::Conditional(..)) }
}

// Σ_X = C⁻¹ + Σ_ab (E_a·C⁻¹)ᵀ·Z_ab·(E_b·C⁻¹), and with `cross` each block's Cov(θ_a, X) =
// −Σ_b Z_ab·(E_b·C⁻¹), its rows at the block's `at`. Conditional: C⁻¹ alone.
fn point_cov(z: &Inverse, pp: &PointParts, mut cross: Option<&mut Vec<[f64; 3]>>) -> M3 {
    let mut sig = pp.cinv;
    if let Some(c) = cross.as_deref_mut() { c.clear(); c.resize(pp.y.len(), [0.0; 3]); }
    if z.approx() { return sig; }
    let mut zb = [0f64; BLK_MAX * BLK_MAX];
    for &(a, da, at_a) in &pp.blocks {
        for &(b, db, at_b) in &pp.blocks {
            if !z.block(a, b, &mut zb) { continue; }
            // Z_ab·Y_b (da × 3)
            for i in 0..da {
                let mut zy = [0f64; 3];
                for k in 0..db { let zv = zb[i * db + k]; for j in 0..3 { zy[j] += zv * pp.y[at_b + k][j]; } }
                let ya = pp.y[at_a + i];
                for r in 0..3 { for c in 0..3 { sig[r][c] += ya[r] * zy[c]; } }
                if let Some(c) = cross.as_deref_mut() { for j in 0..3 { c[at_a + i][j] -= zy[j]; } }
            }
        }
    }
    sig
}

/// The section (see PRECISION_*) at the solution `st`: `s` the reduced matrix there
/// (undamped, its lower triangle at least; in the implicit solve its diagonal blocks only),
/// `cmat` the points' C (with their anchors), `dh` the loss threshold of that pass, `up` a
/// unit vertical in solver axes for the points' vertical variance, `memory` the bytes a
/// factor of `s` may take when the solve had none. Past that, or implicit: PRECISION_APPROX.
#[allow(clippy::too_many_arguments)]
pub(crate) fn precision(m: &Model, plan: &Plan, st: &State, s: &[f64], cmat: &[M3], dh: f64, up: Option<V3>, memory: u64) -> Vec<f64> {
    let (p, l) = (m.p, m.l);
    let n_fixed = p.n_pb - l.n_free;
    if p.camera_priors.is_empty() && p.anchors.is_empty() && n_fixed < 2 { return precision_failed(PRECISION_NO_DATUM); }
    let own;
    let sym = if plan.implicit { None } else {
        match plan.direct.as_ref() {
            Some(sym) => Some(sym),
            None => {
                let max_blocks = (memory / (8 * 36)).min(usize::MAX as u64) as usize;
                match Symbolic::new(&plan.pattern, max_blocks) {
                    Some(sym) if sym.factor_bytes() as u64 <= memory => { own = sym; Some(&own) }
                    _ => None,
                }
            }
        }
    };
    let z = match sym {
        Some(sym) => match sym.factor(&plan.pattern, s) {
            Some(f) => Inverse::Selected(f.selected_inverse()),
            None => return precision_failed(PRECISION_SINGULAR),
        },
        None => Inverse::Conditional(&plan.pattern, s),
    };
    let approx = z.approx();
    let (n_free, slot, pb) = (l.n_free, &l.slot, &p.pb);
    let mut g = [[0f64; 3]; PRECISION_GROUPS]; // (Σ v·P·v, redundancy, count)
    const TIES: usize = 0; const MARKS: usize = 1; const GCPS: usize = 2; const DEM: usize = 3; const POS: usize = 4; const ORI: usize = 5;

    // The GCP points: those a full-rank anchor holds. Their image observations are marks.
    let mut gcp_point = vec![false; p.n_pts];
    for (i, a) in p.anchors.iter().enumerate() { if p.anchor_range[i].0 == 3 { gcp_point[a.0] = true; } }

    // ── Each observation's weighted square at the solution, with the loss's weight.
    let vpv = map_indexed(p.obs.len(), |o| {
        let r = m.resid(o, st);
        if r[1] < 0.0 { return f64::NAN; }
        m.loss.weight(r[2].sqrt(), dh) * r[0]
    });
    let mut n_valid = 0usize;
    for (o, &v) in vpv.iter().enumerate() {
        if v.is_nan() { continue; }
        n_valid += 1;
        let k = if gcp_point[p.obs[o].1 as usize] { MARKS } else { TIES };
        g[k][0] += v;
        g[k][2] += 1.0;
    }

    // ── Cameras: Z's 6×6 block of each free pose; the centre through C = −Rᵀt.
    let pose_cov = |b: usize| -> Option<([[f64; 6]; 6], M3, M3)> {
        let k = slot[b];
        if k == FIXED { return None; }
        let mut zb = [0f64; 36];
        if !z.block(k, k, &mut zb) { return None; }
        let zz: [[f64; 6]; 6] = std::array::from_fn(|i| std::array::from_fn(|j| zb[i * 6 + j]));
        let (r, t) = &st.cams[b];
        let sk = skew(t);
        let mut jc = [[0f64; 6]; 3];
        for row in 0..3 { for col in 0..3 {
            jc[row][col] = -r[col][row];
            jc[row][3 + col] = -(r[0][row] * sk[0][col] + r[1][row] * sk[1][col] + r[2][row] * sk[2][col]);
        } }
        let centre: M3 = std::array::from_fn(|i| std::array::from_fn(|j|
            (0..6).map(|a| jc[i][a] * (0..6).map(|b2| zz[a][b2] * jc[j][b2]).sum::<f64>()).sum()));
        let rot: M3 = std::array::from_fn(|i| std::array::from_fn(|j| zz[3 + i][3 + j]));
        Some((zz, centre, rot))
    };
    let mut cams_out = Vec::with_capacity(p.n_cam * PRECISION_CAM);
    for c in 0..if approx { 0 } else { p.n_cam } {
        match pose_cov(pb[c]) {
            None => cams_out.extend_from_slice(&[f64::NAN; PRECISION_CAM]),
            Some((_, centre, rot)) => {
                // A lens with an offset (a rig) turns by R_o from its capture's frame.
                let rot = match m.offset_rot(c, &st.gpar) {
                    Some((ro, _)) => mat3_mul(&mat3_mul(&ro, &rot), &mat3_transpose(&ro)),
                    None => rot,
                };
                cams_out.extend_from_slice(&sym6(&centre));
                cams_out.extend_from_slice(&sym6(&rot));
            }
        }
    }

    // ── Points: trace and vertical variance of each.
    let pts_cov = map_indexed(if approx { 0 } else { p.n_pts }, |pi| -> [f64; 2] {
        let Some(pp) = point_parts(m, st, dh, cmat, pi) else { return [f64::NAN; 2] };
        let sig = point_cov(&z, &pp, None);
        [sig[0][0] + sig[1][1] + sig[2][2], up.map_or(f64::NAN, |u| quad(&u, &sig))]
    });

    // ── Anchored points: their whole covariance, and the redundancy of their marks.
    let anchored: Vec<usize> = { let mut v: Vec<usize> = p.anchors.iter().map(|a| a.0).collect(); v.sort_unstable(); v.dedup(); v };
    let anchored_cov = map_indexed(anchored.len(), |k| -> (Option<M3>, f64) {
        let pi = anchored[k];
        let Some(pp) = point_parts(m, st, dh, cmat, pi) else { return (None, 0.0) };
        let mut cross = Vec::new();
        let sig = point_cov(&z, &pp, Some(&mut cross));
        if !gcp_point[pi] || approx { return (Some(sig), 0.0); }
        // Each mark: Σ_l̂ = J·Cov(pose, lens, X)·Jᵀ (2×2), r = 2 − tr(W·Σ_l̂).
        let mut r_marks = 0.0;
        let mut zb = [0f64; BLK_MAX * BLK_MAX];
        for q in p.pt_start[pi]..p.pt_start[pi + 1] {
            let o = p.pt_obs[q as usize] as usize;
            let Some(j) = m.jac(o, st, dh) else { continue };
            // The variables this observation sees: its pose block and its lens group.
            let mut vars: Vec<(usize, usize, [f64; BLK_MAX], [f64; BLK_MAX])> = Vec::new();
            let sj = slot[pb[j.ci]];
            if sj != FIXED {
                let mut ju = [0f64; BLK_MAX]; let mut jv = [0f64; BLK_MAX];
                ju[..6].copy_from_slice(&j.ju); jv[..6].copy_from_slice(&j.jv);
                vars.push((sj, 6, ju, jv));
            }
            if l.refine { vars.push((n_free + l.grp[j.ci], l.kdim, j.jku, j.jkv)); }
            let mut sl = [[0f64; 2]; 2];
            let jx = [j.jpu, j.jpv];
            for (a, da, au, av) in &vars {
                let ja = [au, av];
                for (b, db, bu, bv) in &vars {
                    if !z.block(*a, *b, &mut zb) { continue; }
                    let jb = [bu, bv];
                    for r in 0..2 { for c in 0..2 {
                        let mut acc = 0.0;
                        for i in 0..*da { for k2 in 0..*db { acc += ja[r][i] * zb[i * db + k2] * jb[c][k2]; } }
                        sl[r][c] += acc;
                    } }
                }
                // Cross terms with X, both ways.
                if let Some(&(_, _, at)) = pp.blocks.iter().find(|bb| bb.0 == *a) {
                    for r in 0..2 { for c in 0..2 {
                        let mut acc = 0.0;
                        for i in 0..*da { for k2 in 0..3 { acc += ja[r][i] * cross[at + i][k2] * jx[c][k2]; } }
                        sl[r][c] += acc;
                        sl[c][r] += acc;
                    } }
                }
            }
            for r in 0..2 { for c in 0..2 { sl[r][c] += dot3(&jx[r], &mat3_vec(&sig, &jx[c])); } }
            r_marks += 2.0 - (j.wu * sl[0][0] + j.wv * sl[1][1]);
        }
        (Some(sig), r_marks)
    });
    let cov_of_point = |pi: usize| anchored.binary_search(&pi).ok().and_then(|k| anchored_cov[k].0);
    for (_, r) in &anchored_cov { g[MARKS][1] += r; }

    // ── Anchors: redundancy, weighted square and test.
    let mut anchors_out = Vec::with_capacity(p.anchors.len() * PRECISION_CONTROL);
    for (i, &(pi, target, prec)) in p.anchors.iter().enumerate() {
        let x = st.pts[pi];
        let v = [target[0] - x[0], target[1] - x[1], target[2] - x[2]];
        let m2 = quad(&v, &prec);
        let w = huber_control(m2, m.cdelta.anchor(p, i)).0;
        let rank = p.anchor_range[i].0 as usize;
        let k = if rank == 3 { GCPS } else { DEM };
        g[k][0] += w * m2;
        g[k][2] += 1.0;
        let mut row = [pi as f64, f64::NAN, 0.0, f64::NAN, f64::NAN, f64::NAN, f64::NAN];
        if let Some(sig) = cov_of_point(pi) {
            let r = rank as f64 - w * trace_mul(&prec, &sig);
            g[k][1] += r;
            row[3] = if approx { f64::NAN } else { r };
            if rank == 3 {
                if let Some((t, dof, d)) = inv3(&prec).and_then(|sll| loo_test(&v, &sll, w, &sig)) {
                    row[1] = t; row[2] = dof as f64; row[4..7].copy_from_slice(&d);
                }
            } else if rank == 1 {
                // P = λ·u·uᵀ: u is the projector's strongest column.
                let proj = p.anchor_range[i].1;
                let c = (0..3).max_by(|&a, &b| proj[a][a].total_cmp(&proj[b][b])).unwrap_or(2);
                let u = normalize3(&[proj[0][c], proj[1][c], proj[2][c]]);
                let lam = quad(&u, &prec);
                if lam > 0.0 {
                    if let Some((t, e)) = loo_test_1d(dot3(&u, &v), 1.0 / lam, w, quad(&u, &sig)) {
                        row[1] = t; row[2] = 1.0;
                        for a in 0..3 { row[4 + a] = e * u[a]; }
                    }
                }
            }
        }
        anchors_out.extend_from_slice(&row);
    }

    // ── Camera positions and orientations.
    let mut priors_out = Vec::with_capacity(p.camera_priors.len() * PRECISION_CONTROL);
    for (&(b, target, wmat, orientation), &cam) in p.camera_priors.iter().zip(&p.camera_prior_cams) {
        let mut row = [cam as f64, f64::NAN, 0.0, f64::NAN, f64::NAN, f64::NAN, f64::NAN];
        let c = camera_center(&st.cams[b]);
        let v = [target[0] - c[0], target[1] - c[1], target[2] - c[2]];
        let m2 = quad(&v, &wmat);
        let w = huber_control(m2, m.cdelta.camera).0;
        g[POS][0] += w * m2;
        g[POS][2] += 1.0;
        if let Some(e) = orientation {
            let res = orientation_residual(&st.cams[b].0, &e.0);
            g[ORI][0] += quad(&res, &e.1);
            g[ORI][2] += 1.0;
        }
        if let Some((_, centre, rot)) = pose_cov(b) {
            let r = 3.0 - w * trace_mul(&wmat, &centre);
            g[POS][1] += r;
            row[3] = if approx { f64::NAN } else { r };
            if let Some((t, dof, d)) = inv3(&wmat).and_then(|sll| loo_test(&v, &sll, w, &centre)) {
                row[1] = t; row[2] = dof as f64; row[4..7].copy_from_slice(&d);
            }
            if let Some(e) = orientation { g[ORI][1] += 3.0 - trace_mul(&e.1, &rot); }
        }
        priors_out.extend_from_slice(&row);
    }

    // ── Redundancy: observations and control directions less the unknowns the solve frees.
    let mut lens_live = 0usize;
    if l.refine {
        for gi in 0..l.g_count { let mut pinned = 0; l.pinned(gi, |_| pinned += 1); lens_live += l.kdim - pinned; }
    }
    let rows = 2 * n_valid + p.anchor_dof() + p.camera_priors.iter().map(|c| if c.3.is_some() { 6 } else { 3 }).sum::<usize>();
    let unknowns = 6 * n_free + 3 * p.n_pts + lens_live;
    let redundancy = rows as f64 - unknowns as f64;
    g[TIES][1] = redundancy - (1..PRECISION_GROUPS).map(|k| g[k][1]).sum::<f64>();
    // Conditional covariances overstate each item's redundancy: none is given.
    if approx { for x in g.iter_mut() { x[1] = f64::NAN; } }
    let total: f64 = g.iter().map(|x| x[0]).sum();
    let s0 = if redundancy > 0.0 { total / redundancy } else { f64::NAN };

    let mut out = Vec::with_capacity(PRECISION_HEAD + 4 + cams_out.len() + pts_cov.len() * PRECISION_PT + anchors_out.len() + priors_out.len());
    out.extend_from_slice(&[if approx { PRECISION_APPROX } else { PRECISION_OK }, s0, redundancy]);
    for x in &g { out.extend_from_slice(x); }
    out.push((cams_out.len() / PRECISION_CAM) as f64);
    out.extend_from_slice(&cams_out);
    out.push(pts_cov.len() as f64);
    for x in &pts_cov { out.extend_from_slice(x); }
    out.push(p.anchors.len() as f64);
    out.extend_from_slice(&anchors_out);
    out.push(p.camera_priors.len() as f64);
    out.extend_from_slice(&priors_out);
    out
}
