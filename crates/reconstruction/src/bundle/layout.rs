// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The reduced system's variables: which pose blocks are free (6 slots each, in order),
// then each sensor group's self-calibration parameters (kdim slots each), and the block
// sparsity between them.

#[allow(unused_imports)]
use crate::linalg::*;
#[allow(unused_imports)]
use super::*;
use crate::par::{for_each_index, SyncPtr};

// The slot of a pose block held fixed: it has none.
pub(crate) const FIXED: usize = usize::MAX;
// The bits of `hold_of_cam` (bundle_adjust_held): the refine bits, with cx and cy, p1 and
// p2 apart (an entered principal point may be held on one axis).
pub(crate) const HOLD_F: u32 = 1;
pub(crate) const HOLD_CX: u32 = 2;
pub(crate) const HOLD_CY: u32 = 512;
pub(crate) const HOLD_K1: u32 = 4; // k1 4, k2 8, k3 16, k4 32: HOLD_K1 << j
pub(crate) const HOLD_RS: u32 = 64;
pub(crate) const HOLD_RIG: u32 = 128;
pub(crate) const HOLD_P1: u32 = 256;
pub(crate) const HOLD_P2: u32 = 1024;
pub(crate) const HOLD_B1: u32 = 2048;
pub(crate) const HOLD_B2: u32 = 4096;
// Cameras per pool task when the pattern is built.
const PATTERN_CAMS: usize = 32;

pub(crate) struct Layout {
    // The per-group param vector is the ordered subset [s?, dcx?, dcy?, k1?, k2?, k3?, k4?,
    // p1?, p2?, b1?, b2?, τ?, ω?] of the refine bits; `idx_*` is a param's slot in it (−1:
    // bit clear).
    pub kdim: usize,
    pub idx_s: isize,
    pub idx_dcx: isize,
    pub idx_dcy: isize,
    pub idx_k: [isize; 4],
    pub idx_p1: isize,
    pub idx_p2: isize,
    pub idx_b1: isize,
    pub idx_b2: isize,
    pub idx_rs: isize,
    // The offset rotation ω: three consecutive slots from here.
    pub idx_rig: isize,
    // Each camera's sensor group, and how many groups.
    pub grp: Vec<usize>,
    pub g_count: usize,
    // Self-calibration on: some param is refined and there is a group.
    pub refine: bool,
    // Each group's lens (its first camera's; a sensor group shares one).
    pub group_lens: Vec<(usize, [f64; 4], [f64; 2])>,
    // Each group's seed readout time (its first rolling-shutter camera's τ0).
    pub group_tau0: Vec<f64>,
    // Which groups have a lens offset to refine (the others' ω slots are pinned).
    pub group_has_off: Vec<bool>,
    // Each group's held terms (HOLD_* bits, the OR over its cameras' `hold_of_cam`): a held
    // slot has no Jacobian and is pinned, as a term the group's lens lacks is.
    pub group_hold: Vec<u32>,
    // Reduced slot of each pose block (FIXED: none); with no fixed camera the slot is the
    // block index, so the system is exactly the all-free one. A block is fixed when all
    // its cameras are.
    pub slot: Vec<usize>,
    pub free_cams: Vec<usize>,
    pub n_free: usize,
    // Where the intrinsic params start (after the poses), the system's size, and the
    // number of group blocks in it (0 without self-calibration).
    pub group_off: usize,
    pub n: usize,
    pub n_groups: usize,
}

impl Layout {
    /// `refine_mask`: 1 = f, 2 = cx/cy, 4 = k1, 8 = k2, 16 = k3, 32 = k4, 64 = τ
    /// (bundle_adjust_rs), 128 = ω (bundle_adjust_rig), 256 = p1, p2, 512 = b1, 1024 = b2.
    /// `hold_of_cam`: per camera, HOLD_* bits its group keeps at the seed (empty: none).
    pub(crate) fn new(p: &Problem, sensor_of_cam: &[i32], refine_mask: u32, fixed_cam: &[u8], hold_of_cam: &[u32]) -> Layout {
        let n_cam = p.n_cam;
        let has_f = refine_mask & 1 != 0;
        let has_cxcy = refine_mask & 2 != 0;
        let has_k1 = refine_mask & 4 != 0;
        let has_k2 = refine_mask & 8 != 0;
        let has_k3 = refine_mask & 16 != 0;
        let has_k4 = refine_mask & 32 != 0;
        let has_p = refine_mask & 256 != 0;
        let has_b1 = refine_mask & 512 != 0;
        let has_b2 = refine_mask & 1024 != 0;
        let has_rs = refine_mask & 64 != 0 && p.rs_any;
        let has_rig = refine_mask & 128 != 0 && p.off.iter().any(|o| o.is_some());
        let mut kdim = 0usize;
        let mut alloc = |on: bool| -> isize { if on { let i = kdim as isize; kdim += 1; i } else { -1 } };
        let idx_s   = alloc(has_f);
        let idx_dcx = alloc(has_cxcy);
        let idx_dcy = alloc(has_cxcy);
        let idx_k1  = alloc(has_k1);
        let idx_k2  = alloc(has_k2);
        let idx_k3  = alloc(has_k3);
        let idx_k4  = alloc(has_k4);
        let idx_p1  = alloc(has_p);
        let idx_p2  = alloc(has_p);
        let idx_b1  = alloc(has_b1);
        let idx_b2  = alloc(has_b2);
        let idx_rs  = alloc(has_rs);
        let idx_rig = alloc(has_rig); alloc(has_rig); alloc(has_rig);
        let idx_k = [idx_k1, idx_k2, idx_k3, idx_k4];
        let (grp, g_count) = if kdim > 0 { build_groups(sensor_of_cam, n_cam) } else { (vec![0usize; n_cam], 0) };
        let refine = kdim > 0 && g_count > 0;
        let mut group_lens: Vec<(usize, [f64; 4], [f64; 2])> = vec![(0, [0.0; 4], [0.0; 2]); g_count];
        { let mut seen = vec![false; g_count];
          for c in 0..n_cam { if refine && !seen[grp[c]] { seen[grp[c]] = true; group_lens[grp[c]] = p.lens[c]; } } }
        let mut group_tau0 = vec![0.0f64; g_count];
        { let mut seen = vec![false; g_count];
          for c in 0..n_cam { if refine && !seen[grp[c]] { if let Some((_, _, t0, _)) = p.rs[c] { seen[grp[c]] = true; group_tau0[grp[c]] = t0; } } } }
        let mut group_has_off = vec![false; g_count];
        for c in 0..n_cam { if refine && p.off[c].is_some() { group_has_off[grp[c]] = true; } }
        let mut group_hold = vec![0u32; g_count];
        for c in 0..n_cam { if refine { group_hold[grp[c]] |= hold_of_cam.get(c).copied().unwrap_or(0); } }

        let n_pb = p.n_pb;
        let mut slot = vec![FIXED; n_pb];
        let mut free_cams: Vec<usize> = Vec::with_capacity(n_pb);
        let mut block_free = vec![false; n_pb];
        for c in 0..n_cam { if fixed_cam.get(c).copied().unwrap_or(0) == 0 { block_free[p.pb[c]] = true; } }
        for b in 0..n_pb {
            if block_free[b] { slot[b] = free_cams.len(); free_cams.push(b); }
        }
        let n_free = free_cams.len();
        let group_off = 6 * n_free;
        let n = group_off + if refine { g_count * kdim } else { 0 };
        let n_groups = if refine { g_count } else { 0 };
        Layout {
            kdim, idx_s, idx_dcx, idx_dcy, idx_k, idx_p1, idx_p2, idx_b1, idx_b2, idx_rs, idx_rig, grp, g_count, refine, group_lens,
            group_tau0, group_has_off, group_hold, slot, free_cams, n_free, group_off, n, n_groups,
        }
    }

    /// Whether group g's lens has k slot j: k1–k3 for Brown, the first `terms` for a fisheye.
    #[inline]
    pub(crate) fn k_live(&self, g: usize, j: usize) -> bool {
        let terms = self.group_lens[g].0;
        if terms == 0 { j < 3 } else { j < terms }
    }

    /// Whether group g holds the term(s) of `bit` (HOLD_*) at the seed.
    #[inline]
    pub(crate) fn held(&self, g: usize, bit: u32) -> bool { self.group_hold.get(g).is_some_and(|h| h & bit != 0) }

    /// The decentring pair is Brown's: a fisheye group has none.
    #[inline]
    pub(crate) fn p_live(&self, g: usize) -> bool { self.group_lens[g].0 == 0 }

    /// Group g's slots with no Jacobian, pinned in S (unit diagonal, zero gradient) so
    /// their offsets solve to exactly 0: a k, p or b term its lens lacks, ω for a group with no
    /// lens offset (the rig's reference lens), and whatever the group holds
    /// (bundle_adjust_held). The rest are the unknowns the solve frees.
    pub(crate) fn pinned(&self, g: usize, mut f: impl FnMut(usize)) {
        let mut pin = |idx: isize, on: bool| if idx >= 0 && on { f(idx as usize) };
        for j in 0..4 { pin(self.idx_k[j], !self.k_live(g, j) || self.held(g, HOLD_K1 << j)); }
        pin(self.idx_p1, !self.p_live(g) || self.held(g, HOLD_P1));
        pin(self.idx_p2, !self.p_live(g) || self.held(g, HOLD_P2));
        // The frame's b1, b2 are a Brown camera's (a fisheye's frame has none).
        pin(self.idx_b1, !self.p_live(g) || self.held(g, HOLD_B1));
        pin(self.idx_b2, !self.p_live(g) || self.held(g, HOLD_B2));
        let rig_off = !self.group_has_off[g] || self.held(g, HOLD_RIG);
        if self.idx_rig >= 0 { for k in 0..3 { pin(self.idx_rig + k, rig_off); } }
        pin(self.idx_s, self.held(g, HOLD_F));
        pin(self.idx_dcx, self.held(g, HOLD_CX));
        pin(self.idx_dcy, self.held(g, HOLD_CY));
        pin(self.idx_rs, self.held(g, HOLD_RS));
    }

    /// The reduced system's sparsity: camera c couples with every camera that shares a
    /// point with it, and with those cameras' intrinsics groups; a group with whatever its
    /// cameras couple with. Built once, the observations do not change. Uncoupled
    /// (`coupled` false) it is B's alone, the reduced variables before the points are
    /// eliminated: a camera with its own group, a group with its cameras (the implicit
    /// solve keeps only that).
    pub(crate) fn pattern(&self, p: &Problem, coupled: bool) -> BlockPattern {
        let (n_cam, n_free, n_groups, refine) = (p.n_cam, self.n_free, self.n_groups, self.refine);
        let (grp, slot, pb, obs) = (&self.grp, &self.slot, &p.pb, &p.obs);
        let (pt_start, pt_obs) = (&p.pt_start, &p.pt_obs);
        let (cam_start, cam_obs) = csr(n_cam, obs.iter().map(|o| o.0 as usize));
        let (grp_start, grp_cams) = csr(n_groups, (0..if refine { n_cam } else { 0 }).map(|c| grp[c]));
        let (blk_start, blk_cams) = csr(p.n_pb, (0..n_cam).map(|c| pb[c]));
        let mut dims = vec![6usize; n_free];
        dims.extend(std::iter::repeat_n(self.kdim, n_groups));
        // Each camera's blocks, on the pool (a camera's own work: its points' cameras): a
        // row is then the union of its cameras' lists (a group's, of all its cameras'),
        // which BlockPattern sorts. The same pattern as visiting the cameras row by row.
        let nb = dims.len();
        let mut cam_cols: Vec<Vec<u32>> = vec![Vec::new(); n_cam];
        let cp = SyncPtr::of(&mut cam_cols);
        for_each_index(n_cam.div_ceil(PATTERN_CAMS), |k| {
            let mut mark = vec![u32::MAX; nb];
            for c in k * PATTERN_CAMS..((k + 1) * PATTERN_CAMS).min(n_cam) {
                // SAFETY: camera c's list is this task's alone.
                let list = unsafe { cp.at(c) };
                let mut touch = |b: usize| if mark[b] != c as u32 { mark[b] = c as u32; list.push(b as u32) };
                // Its own group and pose couple whatever it observes: a camera that lost
                // every tie point still has both blocks in the system.
                if n_groups > 0 { touch(n_free + grp[c]); }
                if slot[pb[c]] != FIXED { touch(slot[pb[c]]); }
                if !coupled { continue; }
                for e in cam_start[c]..cam_start[c + 1] {
                    let pt = obs[cam_obs[e as usize] as usize].1 as usize;
                    for q in pt_start[pt]..pt_start[pt + 1] {
                        let c2 = obs[pt_obs[q as usize] as usize].0 as usize;
                        if slot[pb[c2]] != FIXED { touch(slot[pb[c2]]); }
                        if n_groups > 0 { touch(n_free + grp[c2]); }
                    }
                }
            }
        });
        BlockPattern::new(dims, |r, touch| {
            let cams = if r < n_free { let b = self.free_cams[r]; &blk_cams[blk_start[b] as usize..blk_start[b + 1] as usize] }
                else { &grp_cams[grp_start[r - n_free] as usize..grp_start[r - n_free + 1] as usize] };
            for &c in cams { for &b in &cam_cols[c as usize] { touch(b as usize) } }
        })
    }
}
