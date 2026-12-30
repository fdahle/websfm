// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// PatchMatch MVS — WebGPU compute shader.
//
// PHASE 2b: multi-source PatchMatch ported from crates/reconstruction/src/mvs.rs.
// Slanted-plane init, red-black checkerboard propagation, decaying random
// refinement, and best-K cost aggregation over N source views (occlusion-robust).
// One `main` entry driven by `ctrl` (mode 0 = init whole grid; mode 1 = a red/black
// sweep). Red-black updates in place (a sweep reads only the other parity), so no
// ping-pong is needed.
//
// Sources are bound as a texture_2d_array: every layer is maxW×maxH, but a source's
// valid region is its own (w,h) ≤ (maxW,maxH). The warp out-of-bounds test uses the
// valid (w,h); the sample coordinate is clamped to [0,w-1]×[0,h-1] so we never
// bilinear-sample into the zero padding (which would diverge from the CPU
// reference). Texels (0..1) are scaled ×255 to match the reference's textureless
// VAR_FLOOR cutoff; ZNCC is otherwise scale-invariant.

const PI : f32 = 3.14159265359;
const HALF_PI : f32 = 1.57079632679;
const MAX_SRC : u32 = 16u;
// Sentinel: a source that provides no measurement (warp OOB / masked / <4 px /
// textureless REFERENCE patch). aggCost excludes these instead of averaging a max cost 2.0 in
// (Step 1 — adaptive best-K over *valid* sources). Test with >= INVALID_THRESH.
const INVALID : f32 = 1e9;
const INVALID_THRESH : f32 = 1e8;
// Per-patch intensity-variance floor (0..255 scale). Flat REFERENCE patch ⇒
// INVALID (unmeasurable); textured ref onto a flat SOURCE patch ⇒ max cost 2.0
// (bad hypothesis, never dropped from best-K). Identical in mvs.rs.
const VAR_FLOOR : f32 = 1e-6;

struct Params {
  refW : u32, refH : u32, radius : i32, hasSeed : u32,
  rfx : f32, rfy : f32, rcx : f32, rcy : f32,
  depthMin : f32, depthMax : f32, seed : u32, iters : u32,
  nSrc : u32, bestK : u32, maxW : u32, maxH : u32,
  // Bilateral-weighted NCC (mvs.rs Bilateral): 1/(2σs²), 1/(2σc²); bilOn 0 = every weight 1.
  bilS : f32, bilC : f32, bilOn : u32,
  // View selection: 0 = best-K over each hypothesis' cheapest sources; 1 = ACMH (Xu &
  // Tao 2019): adaptive checkerboard sampling + multi-hypothesis joint view selection.
  acmh : u32,
  // Step between window samples (mvs.rs Patch): 1 = every pixel, 2 = every other row
  // and column; the offsets stay symmetric about the centre.
  wstep : i32, hasSeedN : u32, hasPrior : u32,
  // 1 when any source has an exclusion mask; 0 skips the mask texture's read per tap.
  hasMask : u32,
  // ACMP planar prior (mvs.rs prior_cost): α, γ, 1/(2σ_d²), 1/(2σ_n²).
  priorAlpha : f32, priorGamma : f32, priorIsd : f32, priorIsn : f32,
  // The geometric pass (mvs.rs Geom): weight 0 = off, cap in px.
  geomW : f32, geomMax : f32, _r0 : u32, _r1 : u32,
};

struct Src {
  // clearX / clearY: the mask-free rectangle's x0 | x1 << 16 and y0 | y1 << 16 (maskHit).
  w : u32, h : u32, clearX : u32, clearY : u32,
  fx : f32, fy : f32, cx : f32, cy : f32,
  r0 : vec4<f32>, r1 : vec4<f32>, r2 : vec4<f32>, t : vec4<f32>,
};

// `scale` is the refinement scale for this sweep, perturbStart·0.5^iter, computed on
// the CPU (depthMapGpu.js) exactly as mvs.rs computes it.
// `rowOffset`: the first image row of this dispatch. A pass goes out in bands of rows
// (depthMapGpu.js), so no single command runs long enough to stall the screen an
// integrated GPU also draws, or to trip the OS's GPU watchdog. A sweep updates one
// checkerboard colour and reads only the other, so the bands give the same result.
struct Ctrl { mode : u32, parity : u32, iter : u32, scale : f32, rowOffset : u32, pad0 : u32, pad1 : u32, pad2 : u32 };

// Depth-proposal half-span as a fraction of the current depth at scale 1 (mvs.rs).
const DEPTH_PERTURB_REL : f32 = 0.5;

@group(0) @binding(0) var<uniform> params : Params;
@group(0) @binding(1) var refTex  : texture_2d<f32>;
@group(0) @binding(2) var samp    : sampler;
@group(0) @binding(3) var<storage, read>       seedDepth : array<f32>;
@group(0) @binding(4) var<storage, read_write> state     : array<vec4<f32>>; // (depth, nx, ny, nz)
@group(0) @binding(5) var<storage, read_write> costBuf   : array<f32>;
@group(0) @binding(6) var<storage, read>       srcs      : array<Src>;
@group(0) @binding(7) var srcTexArr : texture_2d_array<f32>;
@group(0) @binding(8) var<uniform> ctrl   : Ctrl;
// Per-source exclusion mask (film frame / fiducials), same layer layout as
// srcTexArr; texel > 0.5 means "masked" → treat the warp like out-of-bounds.
@group(0) @binding(9) var srcMaskArr : texture_2d_array<f32>;
// ACMH: each pixel's most important source view of the previous sweep (its temporal
// prior), 0xFFFFFFFF = none yet. Written by mode 0 and the ACMH sweeps only.
@group(0) @binding(10) var<storage, read_write> selView : array<u32>;
// A previous pass's normals (3 per pixel) to start from, when hasSeedN; one dummy otherwise.
@group(0) @binding(11) var<storage, read> seedNormal : array<f32>;
// ACMP planar prior per pixel: (depth, normal), depth 0 = none; one dummy unless hasPrior.
@group(0) @binding(12) var<storage, read> priorBuf : array<vec4<f32>>;
// The sources' first-pass depth planes (geometric pass), layer l at l·maxW·maxH, rows
// maxW apart; one dummy value when off.
@group(0) @binding(13) var<storage, read> srcDepth : array<f32>;

// The cost a hypothesis is compared on at pixel i: photometric, or, under a planar prior
// (d_p, n_p), c²/α − ln(γ + e^(−(d−d_p)²/2σ_d²)·e^(−θ²/2σ_n²)) (mvs.rs prior_cost).
fn priorCost(i : u32, c : f32, d : f32, n : vec3<f32>) -> f32 {
  if (params.hasPrior != 1u) { return c; }
  let p = priorBuf[i];
  if (!(p.x > 0.0)) { return c; }
  let th = acos(clamp(dot(n, p.yzw), -1.0, 1.0));
  let dd = d - p.x;
  return c * c / params.priorAlpha
    - log(params.priorGamma + exp(-dd * dd * params.priorIsd) * exp(-th * th * params.priorIsn));
}

fn pcg(s : ptr<function, u32>) -> u32 {
  let x = (*s) * 747796405u + 2891336453u;
  *s = x;
  let word = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (word >> 22u) ^ word;
}
fn randf(s : ptr<function, u32>) -> f32 { return f32(pcg(s)) * (1.0 / 4294967296.0); }
fn seedRng(i : u32, a : u32, b : u32, salt : u32) -> u32 {
  var s = i * 747796405u + a * 2654435761u + b * 40503u + salt + 1u;
  s = s ^ (s >> 16u); s = s * 2246822519u; s = s ^ (s >> 13u);
  return s;
}
// The pixel's viewing ray (unit, camera frame). A plane faces the camera when its normal
// points against the ray (n·ray < 0), not merely along −z.
fn rayAt(u : u32, v : u32) -> vec3<f32> {
  return normalize(vec3<f32>((f32(u) - params.rcx) / params.rfx, (f32(v) - params.rcy) / params.rfy, 1.0));
}
// A random unit normal facing the camera: over the whole hemisphere n·ray < 0,
// cosine-weighted about −ray (two draws). Twin: mvs.rs rand_normal.
fn randNormal(s : ptr<function, u32>, ray : vec3<f32>) -> vec3<f32> {
  let rr = sqrt(randf(s));
  let phi = randf(s) * 2.0 * PI;
  let z = sqrt(max(0.0, 1.0 - rr * rr));
  let helper = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(ray.x) < 0.9);
  let t1 = normalize(cross(helper, ray));
  let t2 = cross(ray, t1);
  return t1 * (rr * cos(phi)) + t2 * (rr * sin(phi)) - ray * z;
}
// A normal perturbed from `n`, pulled towards the camera along the ray; one that would
// no longer face the camera by a margin keeps `n` (three draws). Twin: mvs.rs perturb_normal.
fn perturbNormal(s : ptr<function, u32>, n : vec3<f32>, ray : vec3<f32>, shrink : f32) -> vec3<f32> {
  let ex = (randf(s) * 2.0 - 1.0) * 0.5 * shrink;
  let ey = (randf(s) * 2.0 - 1.0) * 0.5 * shrink;
  let pull = randf(s) * 0.3 * shrink;
  let p = normalize(vec3<f32>(n.x + ex, n.y + ey, n.z) - pull * ray);
  return select(n, p, dot(p, ray) < -0.1);
}

// ZNCC cost of plane (depth at (u,v), normal n) against source `si`.
fn planeCost(si : u32, u : u32, v : u32, depth : f32, n : vec3<f32>) -> f32 {
  let s = srcs[si];
  let pu = (f32(u) - params.rcx) / params.rfx;
  let pv = (f32(v) - params.rcy) / params.rfy;
  let P  = vec3<f32>(pu * depth, pv * depth, depth);
  let d  = dot(n, P);
  if (abs(d) < 1e-9) { return 2.0; }

  let R0 = s.r0.xyz; let R1 = s.r1.xyz; let R2 = s.r2.xyz; let T = s.t.xyz;
  // The plane-induced homography R + t·nᵀ/d for n·X = d (d = n·P), once per call: the
  // "+" (not the H&Z "−") is required by this d-sign convention (mvs.rs). Folded with
  // the reference intrinsics, a tap's source point is xs = A·x + B·y + C, two FMAs a
  // tap instead of building the ray and both dot products every time.
  let tn = T / d;
  let M0 = R0 + tn.x * n; let M1 = R1 + tn.y * n; let M2 = R2 + tn.z * n;
  // The source intrinsics go in too (row x·fx + z·cx, y·fy + z·cy): su = xs.x / xs.z.
  let H0 = M0 * s.fx + M2 * s.cx; let H1 = M1 * s.fy + M2 * s.cy;
  let A = vec3<f32>(H0.x, H1.x, M2.x) / params.rfx;
  let B = vec3<f32>(H0.y, H1.y, M2.y) / params.rfy;
  let C = vec3<f32>(H0.z, H1.z, M2.z) - A * params.rcx - B * params.rcy;
  let layer = i32(si);
  let mw = f32(params.maxW); let mh = f32(params.maxH);
  let sw = f32(s.w); let sh = f32(s.h);
  var sumR = 0.0; var sumS = 0.0; var sumRR = 0.0; var sumSS = 0.0; var sumRS = 0.0; var cnt = 0.0;
  // Sums are over values SHIFTED by the first contributing sample. ZNCC is
  // shift-invariant, but raw f32 sums (Σx² up to 255²·121 ≈ 7.9e6) minus n·mean²
  // cancel catastrophically on bright low-contrast patches. Same in mvs.rs.
  var kR = 0.0; var kS = 0.0;
  var sumW = 0.0;
  let rc = textureLoad(refTex, vec2<i32>(i32(u), i32(v)), 0).r * 255.0;

  let w0 = -((params.radius / params.wstep) * params.wstep);
  for (var y = w0; y <= params.radius; y = y + params.wstep) {
    for (var x = w0; x <= params.radius; x = x + params.wstep) {
      let xi = i32(u) + x;
      let yi = i32(v) + y;
      if (xi < 0 || yi < 0 || xi >= i32(params.refW) || yi >= i32(params.refH)) { continue; }
      let xs = A * f32(xi) + B * f32(yi) + C;
      if (abs(xs.z) < 1e-9) { continue; }
      // As mvs.rs plane_cost: xs = (n·ray / d) · X_src, so a plane point behind the source
      // (xs.z · (n·ray / d) < 0) would project mirrored: no measurement from this source.
      let nr = n.x * (f32(xi) - params.rcx) / params.rfx + n.y * (f32(yi) - params.rcy) / params.rfy + n.z;
      if (xs.z * (nr / d) < 0.0) { return INVALID; }
      let iz = 1.0 / xs.z;
      let su = xs.x * iz;
      let sv = xs.y * iz;
      if (su < 0.0 || sv < 0.0 || su >= sw || sv >= sh) { return INVALID; } // warp left source → no measurement
      // Clamp to the valid region so bilinear never reaches the layer's zero pad.
      let cu = clamp(su, 0.0, sw - 1.0);
      let cv = clamp(sv, 0.0, sh - 1.0);
      // Masked source texel (frame/fiducial) — reject like an out-of-bounds warp: any of
      // the four the bilinear sample weighs (mvs.rs mask_hit).
      if (params.hasMask == 1u && maskHit(s, layer, cu, cv)) { return INVALID; }
      let r0 = textureLoad(refTex, vec2<i32>(xi, yi), 0).r * 255.0;
      let s0 = textureSampleLevel(srcTexArr, samp,
                 vec2<f32>((cu + 0.5) / mw, (cv + 0.5) / mh), layer, 0.0).r * 255.0;
      var wt = 1.0;
      if (params.bilOn == 1u) {
        let dc = r0 - rc;
        wt = exp(-f32(x * x + y * y) * params.bilS - dc * dc * params.bilC);
      }
      if (cnt == 0.0) { kR = r0; kS = s0; }
      let rval = r0 - kR;
      let sval = s0 - kS;
      sumR += wt * rval; sumS += wt * sval;
      sumRR += wt * rval * rval; sumSS += wt * sval * sval; sumRS += wt * rval * sval;
      cnt += 1.0; sumW += wt;
    }
  }
  if (cnt < 4.0) { return INVALID; } // too little overlap → no measurement
  let mr = sumR / sumW; let ms = sumS / sumW;
  let vr = sumRR / sumW - mr * mr; let vs = sumSS / sumW - ms * ms;
  let cov = sumRS / sumW - mr * ms;
  if (vr < VAR_FLOOR) { return INVALID; } // textureless REFERENCE patch → no measurement
  if (vs < VAR_FLOOR) { return 2.0; }     // textured ref onto flat source → bad hypothesis
  let denom = sqrt(vr * vs);
  return 1.0 - clamp(cov / denom, -1.0, 1.0);
}

// Any of the four source-mask texels a bilinear sample at (cu, cv) (clamped to the
// valid region) weighs is masked (mvs.rs mask_hit). The layer holds that test already
// made per texel, so one load at the floor answers it, and none inside the source's
// mask-free rectangle (depthMapGpu.js maskTexels).
fn maskHit(s : Src, layer : i32, cu : f32, cv : f32) -> bool {
  let x = u32(cu); let y = u32(cv);
  if (x >= (s.clearX & 0xffffu) && x <= (s.clearX >> 16u) && y >= (s.clearY & 0xffffu) && y <= (s.clearY >> 16u)) {
    return false;
  }
  return textureLoad(srcMaskArr, vec2<i32>(i32(x), i32(y)), layer, 0).r > 0.5;
}

// Source si's first-pass depth at (su, sv): bilinear in inverse depth where the four
// neighbours have one, else the nearest pixel's (mvs.rs depth_at).
fn srcDepthAt(si : u32, w : u32, h : u32, su : f32, sv : f32) -> f32 {
  let base = si * params.maxW * params.maxH;
  let xi = min(u32(su + 0.5), w - 1u);
  let yi = min(u32(sv + 0.5), h - 1u);
  let near = srcDepth[base + yi * params.maxW + xi];
  if (!(near > 0.0)) { return near; }
  let x0 = floor(su); let y0 = floor(sv);
  if (x0 < 0.0 || y0 < 0.0 || u32(x0) + 1u >= w || u32(y0) + 1u >= h) { return near; }
  let i0 = base + u32(y0) * params.maxW + u32(x0);
  let a = srcDepth[i0]; let b = srcDepth[i0 + 1u];
  let c = srcDepth[i0 + params.maxW]; let d = srcDepth[i0 + params.maxW + 1u];
  if (!(a > 0.0 && b > 0.0 && c > 0.0 && d > 0.0)) { return near; }
  let tx = su - x0; let ty = sv - y0;
  return 1.0 / ((1.0 - tx) * (1.0 - ty) / a + tx * (1.0 - ty) / b + (1.0 - tx) * ty / c + tx * ty / d);
}

// Forward–backward reprojection error (reference px) of the hypothesis through source
// `si`'s first-pass depth, capped at geomMax (mvs.rs geom_error, same steps).
fn geomError(si : u32, u : u32, v : u32, depth : f32) -> f32 {
  let s = srcs[si];
  let gmax = params.geomMax;
  let X = vec3<f32>((f32(u) - params.rcx) / params.rfx * depth, (f32(v) - params.rcy) / params.rfy * depth, depth);
  let R0 = s.r0.xyz; let R1 = s.r1.xyz; let R2 = s.r2.xyz; let T = s.t.xyz;
  let xs = vec3<f32>(dot(R0, X) + T.x, dot(R1, X) + T.y, dot(R2, X) + T.z);
  if (xs.z <= 1e-9) { return gmax; }
  let su = s.fx * (xs.x / xs.z) + s.cx;
  let sv = s.fy * (xs.y / xs.z) + s.cy;
  if (su < 0.0 || sv < 0.0 || su >= f32(s.w) || sv >= f32(s.h)) { return gmax; }
  let ds = srcDepthAt(si, s.w, s.h, su, sv);
  if (!(ds > 0.0)) { return gmax; }
  let a = vec3<f32>((su - s.cx) / s.fx * ds - T.x, (sv - s.cy) / s.fy * ds - T.y, ds - T.z);
  let x2 = vec3<f32>(R0.x * a.x + R1.x * a.y + R2.x * a.z,
                     R0.y * a.x + R1.y * a.y + R2.y * a.z,
                     R0.z * a.x + R1.z * a.y + R2.z * a.z);
  if (x2.z <= 1e-9) { return gmax; }
  let u2 = params.rfx * (x2.x / x2.z) + params.rcx;
  let v2 = params.rfy * (x2.y / x2.z) + params.rcy;
  return min(length(vec2<f32>(u2 - f32(u), v2 - f32(v))), gmax);
}

// Aggregate cost over the best-K *valid* source views (robust to occlusion).
// No-measurement sources (INVALID sentinel) are compacted out before selection,
// so a source whose footprint doesn't cover the pixel can't floor the cost.
fn aggCost(u : u32, v : u32, depth : f32, n : vec3<f32>, useGeom : bool) -> f32 {
  if (depth <= 0.0) { return 2.0; }
  let ns = min(params.nSrc, MAX_SRC);
  if (ns == 0u) { return 2.0; }
  var costs : array<f32, 16>;
  var nv = 0u;
  for (var s = 0u; s < ns; s = s + 1u) {
    var c = planeCost(s, u, v, depth, n);
    if (c < INVALID_THRESH) {
      if (useGeom && params.geomW > 0.0) { c = c + params.geomW * geomError(s, u, v, depth); }
      costs[nv] = c; nv = nv + 1u;
    }
  }
  if (nv == 0u) { return 2.0; } // no source measured this pixel

  let k = min(max(params.bestK, 1u), nv);
  var sum = 0.0;
  // Partial selection sort over the valid prefix: pull the k smallest to front.
  for (var a = 0u; a < k; a = a + 1u) {
    var mi = a;
    for (var b = a + 1u; b < nv; b = b + 1u) {
      if (costs[b] < costs[mi]) { mi = b; }
    }
    let tmp = costs[a]; costs[a] = costs[mi]; costs[mi] = tmp;
    sum = sum + costs[a];
  }
  return sum / f32(k);
}

// ── ACMH (Xu & Tao, CVPR 2019) ───────────────────────────────────────────────
// Candidate planes from 8 regions of the other checkerboard colour — 4 near V-shapes
// (7 samples each) and 4 far strips (11 samples, out to 23 px) — each region giving the
// sample with the lowest stored cost. Then the 9 hypotheses (own + 8) are scored against
// every source, a source is selected when > ACMH_N1 hypotheses match well in it
// (cost < τ(t)) and < ACMH_N2 badly (> ACMH_BAD), and weighted by the mean importance
// exp(−c²/2β²) of its good costs. The pixel's most important view of the previous sweep
// keeps weight: doubled when selected again, 0.2 when not (the paper's w′, eq. 5). A
// hypothesis' cost is the w′-weighted mean over the sources (eq. 6); the 8 sampled ones
// vote, the pixel's own plane is scored as the incumbent. Refinement draws a random and
// a perturbed depth and normal and tests the 6 combinations with the current ones (§4.4),
// under the same weights. Parameters are the paper's {τ0, τ1, α, β, n1, n2} =
// {0.8, 1.2, 90, 0.3, 2, 3} (Xu & Tao 2019, §7.1).
const ACMH_H : u32 = 9u;
const ACMH_TAU0 : f32 = 0.8;
const ACMH_ALPHA : f32 = 90.0;
const ACMH_BAD : f32 = 1.2;
const ACMH_N1 : u32 = 2u;
const ACMH_N2 : u32 = 3u;
const ACMH_BETA : f32 = 0.3;

// The k-th sample offset of region r (0..3 near V up/down/left/right, 4..7 far strips),
// for k < regionSize(r). Every offset has dx + dy odd: the other checkerboard colour.
fn regionSize(r : u32) -> u32 { return select(11u, 7u, r < 4u); }
fn regionOffset(r : u32, k : u32) -> vec2<i32> {
  var o : vec2<i32>;
  if (r < 4u) {
    // V: (0,-1), (±1,-2), (±2,-3), (±3,-4), pointing up; rotated for the others.
    let kk = i32(k);
    let row = (kk + 1) / 2;                       // 0,1,1,2,2,3,3
    let side = select(-1, 1, (kk & 1) == 1);      // alternate left/right
    o = vec2<i32>(select(side * row, 0, kk == 0), -(row + 1));
  } else {
    o = vec2<i32>(0, -(3 + 2 * i32(k)));          // (0,-3), (0,-5), …, (0,-23)
  }
  let d = r % 4u;
  if (d == 1u) { o = vec2<i32>(-o.x, -o.y); }      // down
  if (d == 2u) { o = vec2<i32>(o.y, o.x); }        // left
  if (d == 3u) { o = vec2<i32>(-o.y, -o.x); }      // right
  return o;
}

// Per-source photometric costs of one hypothesis (INVALID → the max cost 2).
fn sourceCosts(u : u32, v : u32, depth : f32, n : vec3<f32>, out : ptr<function, array<f32, 16>>) {
  let ns = min(params.nSrc, MAX_SRC);
  for (var s = 0u; s < ns; s = s + 1u) {
    var c = 2.0;
    if (depth > 0.0) {
      c = planeCost(s, u, v, depth, n);
      if (c >= INVALID_THRESH) { c = 2.0; }
      else if (params.geomW > 0.0) { c = c + params.geomW * geomError(s, u, v, depth); }
    }
    (*out)[s] = c;
  }
}

fn weightedCost(c : ptr<function, array<f32, 16>>, w : ptr<function, array<f32, 16>>) -> f32 {
  let ns = min(params.nSrc, MAX_SRC);
  var sw = 0.0; var sc = 0.0;
  for (var s = 0u; s < ns; s = s + 1u) { sw += (*w)[s]; sc += (*w)[s] * (*c)[s]; }
  return select(2.0, sc / sw, sw > 0.0);
}

fn acmhSweep(u : u32, v : u32, i : u32) {
  let W = i32(params.refW);
  let H = i32(params.refH);
  let ns = min(params.nSrc, MAX_SRC);
  let rxI = (f32(u) - params.rcx) / params.rfx;
  let ryI = (f32(v) - params.rcy) / params.rfy;

  // 1. Hypotheses: own plane, then the cheapest sample of each region, intersected with
  // this pixel's ray (the same plane transfer as the 4-neighbour propagation).
  var hD : array<f32, 9>;
  var hN : array<vec3<f32>, 9>;
  hD[0] = state[i].x; hN[0] = state[i].yzw;
  var nh = 1u;
  for (var r = 0u; r < 8u; r = r + 1u) {
    var best = 1e30; var bj = -1;
    for (var k = 0u; k < regionSize(r); k = k + 1u) {
      let o = regionOffset(r, k);
      let nu = i32(u) + o.x; let nv = i32(v) + o.y;
      if (nu < 0 || nv < 0 || nu >= W || nv >= H) { continue; }
      let j = nv * W + nu;
      if (costBuf[j] < best) { best = costBuf[j]; bj = j; }
    }
    if (bj < 0) { continue; }
    let j = u32(bj);
    let candN = state[j].yzw;
    let nu = f32(j % params.refW); let nv = f32(j / params.refW);
    let dPlane = state[j].x * (candN.x * (nu - params.rcx) / params.rfx + candN.y * (nv - params.rcy) / params.rfy + candN.z);
    let denom = candN.x * rxI + candN.y * ryI + candN.z;
    if (abs(denom) < 1e-9) { continue; }
    let candD = dPlane / denom;
    if (candD <= params.depthMin || candD >= params.depthMax) { continue; }
    hD[nh] = candD; hN[nh] = candN; nh = nh + 1u;
  }

  // 2. The cost matrix, then the view weights (eqs. 2–5).
  var C : array<array<f32, 16>, 9>;
  for (var h = 0u; h < nh; h = h + 1u) {
    var row : array<f32, 16>;
    sourceCosts(u, v, hD[h], hN[h], &row);
    C[h] = row;
  }
  let t = f32(ctrl.iter);
  let tau = ACMH_TAU0 * exp(-t * t / ACMH_ALPHA);
  let prev = selView[i];
  var w : array<f32, 16>;
  var anySel = false;
  for (var s = 0u; s < ns; s = s + 1u) {
    var good = 0u; var bad = 0u; var sumImp = 0.0;
    for (var h = 1u; h < nh; h = h + 1u) {
      let c = C[h][s];
      if (c < tau) { good = good + 1u; sumImp += exp(-c * c / (2.0 * ACMH_BETA * ACMH_BETA)); }
      if (c > ACMH_BAD) { bad = bad + 1u; }
    }
    let isPrev = select(0.0, 1.0, s == prev);
    if (good > ACMH_N1 && bad < ACMH_N2) {
      w[s] = (isPrev + 1.0) * sumImp / f32(good);
      anySel = true;
    } else {
      w[s] = 0.2 * isPrev;
    }
  }
  if (!anySel) {
    // No view passes the vote (early sweeps, weak texture): weigh each by its best match
    // among the hypotheses, the remembered view still doubled, rather than score the
    // pixel on that one view alone (mvs.rs).
    for (var s = 0u; s < ns; s = s + 1u) {
      var m = 2.0;
      for (var h = 0u; h < nh; h = h + 1u) { m = min(m, C[h][s]); }
      let isPrev = select(0.0, 1.0, s == prev);
      w[s] = (isPrev + 1.0) * exp(-m * m / (2.0 * ACMH_BETA * ACMH_BETA));
    }
  }
  // This sweep's most important view: the next sweep's temporal prior.
  var top = 0xFFFFFFFFu; var topW = 0.0;
  for (var s = 0u; s < ns; s = s + 1u) { if (w[s] > topW) { topW = w[s]; top = s; } }
  selView[i] = top;

  // 3. The cheapest hypothesis under those weights (eq. 6).
  var bestH = 0u;
  var row0 = C[0];
  var bestC = priorCost(i, weightedCost(&row0, &w), hD[0], hN[0]);
  for (var h = 1u; h < nh; h = h + 1u) {
    var rowh = C[h];
    let c = priorCost(i, weightedCost(&rowh, &w), hD[h], hN[h]);
    if (c < bestC) { bestC = c; bestH = h; }
  }
  var bestD = hD[bestH];
  var bestN = hN[bestH];

  // 4. Refinement (§4.4): a random and a perturbed depth and normal, combined with the
  // current ones into 6 hypotheses, scored with the same weights.
  var rng = seedRng(i, ctrl.iter + 1u, ctrl.parity + 1u, params.seed);
  let shrink = ctrl.scale;
  let dspan = min(bestD, params.depthMax - params.depthMin) * DEPTH_PERTURB_REL * shrink;
  let dRand = params.depthMin + randf(&rng) * (params.depthMax - params.depthMin);
  let ray = rayAt(u, v);
  let nRand = randNormal(&rng, ray);
  let dPert = clamp(bestD + (randf(&rng) * 2.0 - 1.0) * dspan, params.depthMin, params.depthMax);
  let nPert = perturbNormal(&rng, bestN, ray, shrink);
  var pD = array<f32, 6>(dRand, bestD, dRand, dPert, bestD, dPert);
  var pN = array<vec3<f32>, 6>(bestN, nRand, nRand, bestN, nPert, nPert);
  let d0 = bestD; let n0 = bestN;
  var cr : array<f32, 16>;
  for (var k = 0u; k < 6u; k = k + 1u) {
    let dk = select(pD[k], d0, k == 1u || k == 4u);
    let nk = select(pN[k], n0, k == 0u || k == 3u);
    sourceCosts(u, v, dk, nk, &cr);
    let c = priorCost(i, weightedCost(&cr, &w), dk, nk);
    if (c < bestC) { bestC = c; bestD = dk; bestN = nk; }
  }

  state[i]   = vec4<f32>(bestD, bestN.x, bestN.y, bestN.z);
  costBuf[i] = bestC;
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let v = gid.y + ctrl.rowOffset;
  // A sweep (mode 1) updates one checkerboard colour, so it is dispatched over half the
  // columns and thread x takes the x-th pixel of this row in that colour. One thread per
  // pixel with the other colour returning at once left every warp half idle.
  var u = gid.x;
  if (ctrl.mode == 1u) { u = 2u * gid.x + ((v + ctrl.parity) & 1u); }
  if (u >= params.refW || v >= params.refH) { return; }
  let i = v * params.refW + u;

  if (ctrl.mode == 0u) {
    var rng = seedRng(i, 0u, 0u, params.seed);
    let seeded = select(0.0, seedDepth[i], params.hasSeed == 1u);
    var d0 : f32;
    if (seeded > 0.0) { d0 = clamp(seeded, params.depthMin, params.depthMax); }
    else { d0 = params.depthMin + randf(&rng) * (params.depthMax - params.depthMin); }
    let ray = rayAt(u, v);
    var n0 = randNormal(&rng, ray);
    if (params.hasSeedN == 1u) {
      // The previous pass's plane, when it is one (a hole keeps the random draw).
      let sn = vec3<f32>(seedNormal[i * 3u], seedNormal[i * 3u + 1u], seedNormal[i * 3u + 2u]);
      if (dot(sn, ray) < 0.0 && dot(sn, sn) > 0.5) { n0 = normalize(sn); }
    }
    state[i]   = vec4<f32>(d0, n0.x, n0.y, n0.z);
    costBuf[i] = priorCost(i, aggCost(u, v, d0, n0, true), d0, n0);
    if (params.acmh == 1u) { selView[i] = 0xFFFFFFFFu; }
    return;
  }

  // mode 2 (ACMH or a prior pass, after the last sweep): the best-K photometric cost of the final plane,
  // the cost every later gate and the CPU validation are denominated in.
  if (ctrl.mode == 2u) {
    costBuf[i] = aggCost(u, v, state[i].x, state[i].yzw, false);
    return;
  }

  if (params.acmh == 1u) {
    acmhSweep(u, v, i);
    return;
  }
  let it = ctrl.iter;

  var bestD = state[i].x;
  var bestN = state[i].yzw;
  var bestC = costBuf[i];

  let W = i32(params.refW);
  let H = i32(params.refH);
  // 1. Spatial propagation from the 4-neighbours' PLANES: intersect THIS pixel's
  // viewing ray with the neighbour's plane rather than copying its raw depth (which
  // only holds fronto-parallel — the depth-map "freckle" bug). Kept in lockstep with
  // mvs.rs.
  let rxI = (f32(u) - params.rcx) / params.rfx;
  let ryI = (f32(v) - params.rcy) / params.rfy;
  var off = array<vec2<i32>, 4>(vec2<i32>(-1, 0), vec2<i32>(1, 0), vec2<i32>(0, -1), vec2<i32>(0, 1));
  for (var k = 0; k < 4; k = k + 1) {
    let nu = i32(u) + off[k].x;
    let nv = i32(v) + off[k].y;
    if (nu < 0 || nv < 0 || nu >= W || nv >= H) { continue; }
    let j = u32(nv) * params.refW + u32(nu);
    let candN = state[j].yzw;
    let rxJ = (f32(nu) - params.rcx) / params.rfx;
    let ryJ = (f32(nv) - params.rcy) / params.rfy;
    let dPlane = state[j].x * (candN.x * rxJ + candN.y * ryJ + candN.z);
    let denom = candN.x * rxI + candN.y * ryI + candN.z;
    if (abs(denom) < 1e-9) { continue; }
    let candD = dPlane / denom;
    if (candD <= params.depthMin || candD >= params.depthMax) { continue; }
    let c = priorCost(i, aggCost(u, v, candD, candN, true), candD, candN);
    if (c < bestC) { bestC = c; bestD = candD; bestN = candN; }
  }

  // 2. Refinement: decoupled (a) random normal, (b) depth-only, then (c) joint.
  var rng = seedRng(i, it + 1u, ctrl.parity + 1u, params.seed);
  // Relative to this pixel's depth, decaying across iterations AND pyramid levels
  // (see mvs.rs); kept in lockstep with mvs.rs.
  let shrink = ctrl.scale;
  let dspan = min(bestD, params.depthMax - params.depthMin) * DEPTH_PERTURB_REL * shrink;
  // (a) current depth + random new normal.
  let ray = rayAt(u, v);
  let randN = randNormal(&rng, ray);
  let ca = priorCost(i, aggCost(u, v, bestD, randN, true), bestD, randN);
  if (ca < bestC) { bestC = ca; bestN = randN; }
  // (b) current normal + perturbed depth.
  let pertDonly = clamp(bestD + (randf(&rng) * 2.0 - 1.0) * dspan, params.depthMin, params.depthMax);
  let cb = priorCost(i, aggCost(u, v, pertDonly, bestN, true), pertDonly, bestN);
  if (cb < bestC) { bestC = cb; bestD = pertDonly; }
  // (c) joint perturbation.
  let pertD = clamp(bestD + (randf(&rng) * 2.0 - 1.0) * dspan, params.depthMin, params.depthMax);
  let pertN = perturbNormal(&rng, bestN, ray, shrink);
  let pc = priorCost(i, aggCost(u, v, pertD, pertN, true), pertD, pertN);
  if (pc < bestC) { bestC = pc; bestD = pertD; bestN = pertN; }

  state[i]   = vec4<f32>(bestD, bestN.x, bestN.y, bestN.z);
  costBuf[i] = bestC;
}
