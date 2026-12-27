// One image pair through the matcher: descriptors or LightGlue, the subset gate,
// the ratio test and cross-check, the fundamental-matrix verification and the
// acceptance gate, and the entry it leaves in the match store. Split out of
// useMatchesStore; `deps` are the store's own state and helpers.
import {
  matchDescriptors,
  matchFlexGlue,
  matchLightGlue,
  verifyPointPairs,
  GPU_MATCH_WORKER,
} from '../../workers/computeClient.js'
import { flexGlueKeypoints, selectQueryKeypoints } from '../../core/features/flexglue.js'
import { computeSourceOf } from '../../utils/image.js'
import { inlierSpread, packMatchedPoints, qualityOrder } from '../../core/features/verify.js'
import { makeVerifyMapper, mapVerifyPoints, expandInlierMask } from '../../core/features/verifyFrame.js'
import { distortionOf } from '../../core/sfm/distortion.js'
import { resolveK } from '../../core/sfm/reconstruction.js'
import { evaluatePairAcceptance, inlierConfidenceMedian } from '../../core/features/pairGate.js'
import { filterStationaryMatches, stationaryTolPx } from '../../core/features/stationary.js'
import {
  pickSpreadIndices,
  sliceDescriptorRows,
  resolveSubsetGateSize,
  subsetGateSceneScale,
  SUBSET_GATE_SIZE_DEFAULTS,
} from '../../core/features/subsetGate.js'
import { canonicalizeMatches } from '../../core/features/orientationSiblings.js'
import { toMatchSpace } from '../../core/features/siftDescriptors.js'
import { swapMatchRoles, transposeF } from '../../core/sfm/matchCodec.js'
import { learnedDetector, lightGlueModelIdFor } from '../../core/features/learnedDetectors.js'
import { MATCH_DEFAULTS } from '../../core/defaults.user.js'
import { MATCH_TUNING } from '../../core/tuning.js'
import { applyTuningOverrides } from '../tuningOverrides.js'
import { pairScaleContext, resolveScaledPx } from '../../core/scaleContext.js'
import { useImagesStore } from '../useImagesStore.js'
import { useSensorsStore } from '../useSensorsStore.js'
import * as opfs from '../../utils/opfs.js'

const EMPTY_MATCHES = new Uint32Array(0)

// Each image's subset-gate sample (spread indices + their descriptor rows), per size,
// kept as long as its descriptor buffer lives: a run tests every image against hundreds
// of others with the same sample.
const gateSamples = new WeakMap()
function gateSample(kps, desc, size, dim) {
  let bySize = gateSamples.get(desc)
  if (!bySize) gateSamples.set(desc, (bySize = new Map()))
  let sample = bySize.get(size)
  if (!sample) {
    const idx = pickSpreadIndices(kps, size)
    sample = { idx, desc: sliceDescriptorRows(desc, idx, dim) }
    bySize.set(size, sample)
  }
  return sample
}

// Original image dimensions (px) in the same space as keypoint x,y — needed by
// LightGlue's coord normalization. Prefer EXIF meta; else recover from a keypoint
// (x = nx·natW, where nx is the detect-normalized coord stored alongside).
function imageDims(img, kps) {
  const w = img.meta?.width,
    h = img.meta?.height
  if (w && h) return [w, h]
  for (let i = 0; i < (kps?.length ?? 0); i++) {
    if (kps.nx(i) > 0 && kps.ny(i) > 0) return [Math.round(kps.x(i) / kps.nx(i)), Math.round(kps.y(i) / kps.ny(i))]
  }
  return [1, 1]
}

export function createPairMatcher({
  canonFor,
  holdMatches,
  isPersisting,
  log,
  markHeavy,
  matchCache,
  matchStore,
  packPutatives,
  pairId,
  projects,
  touchSoon,
}) {
  // `descCache` (optional): id → descriptors, shared across a matchAll run so each
  // image's descriptors are loaded from OPFS once instead of once per pair (an
  // image appears in N−1 pairs, so this turns O(N²) loads into O(N)).
  // `gpuRun` (optional): matchAll's WebGPU router (stores/matching/gpuMatchRun.js);
  // null ⇒ brute-force runs on the WASM pool exactly as before.
  // The pinhole-frame mapper an image's putatives are verified through, or null
  // (core/features/verifyFrame.js): a sensor with a known lens gets one. Same K and lens
  // as SfM ingest (resolveK + distortionOf), so the verified F is that frame's. Film
  // keypoints are scan pixels; their frame comes from the fiducials at ingest.
  function verifyMapperFor(img) {
    const sensor = img?.sensorId ? useSensorsStore().sensors.find((s) => s.id === img.sensorId) : null
    const dist = distortionOf(sensor)
    if (!dist || sensor.kind === 'film') return null
    return makeVerifyMapper(resolveK(img.meta, sensor), dist)
  }

  async function matchPairOnce(imgA, imgB, settings = {}, onDone, descCache = null, gpuRun = null) {
    // Resolve every knob from the single source of truth (defaults.user.js +
    // tuning.js), caller's `settings` winning, then the console's session overrides
    // (stores/tuningOverrides.js). Downstream reads `settings.X` directly.
    settings = applyTuningOverrides('match', { ...MATCH_DEFAULTS, ...MATCH_TUNING, ...settings })
    const [idA, idB] = [imgA.uuid, imgB.uuid].sort()
    const pid = pairId(idA, idB)

    // `matches` is this run's result; it reaches the entry (as `nMatches`) and the
    // match cache together, once the pair is done (holdMatches).
    let matches
    const entry = {
      idA,
      idB,
      rawCount: 0,
      inlierCount: 0,
      F: null,
      nMatches: 0,
      src: null,
      status: 'running',
      // An exclusion is the user's verdict on the two photos, not on one result: a
      // re-match keeps it (setPairEnabled).
      enabled: matchStore.value.get(pid)?.enabled !== false,
      weak: false,
    }
    entry.timing = {
      descriptorLoadMs: 0,
      descriptorBytes: 0,
      postMessageMs: 0,
      matchingMs: 0,
      verificationMs: 0,
      roundTripMs: 0,
    }
    const timing = (stage) => ({
      onTiming: (t) => {
        entry.timing.postMessageMs += t.postMessageMs
        entry.timing[stage] += t.workerMs
        entry.timing.roundTripMs += t.roundTripMs
      },
    })
    // Brute-force NN: through the GPU router when this run has one (it validates,
    // caches descriptors by image id and falls back to WASM per pair), else WASM.
    // While a GPU run is active, WASM work keeps off the GPU-pinned worker.
    const avoidWorker = gpuRun ? GPU_MATCH_WORKER : undefined
    const bruteForce = (dA, dB, opts, kind, ids = [null, null]) =>
      gpuRun
        ? gpuRun.match(dA, dB, { ...opts, kind, idA: ids[0], idB: ids[1] }, timing('matchingMs'))
        : matchDescriptors(dA, dB, opts, timing('matchingMs'))
    // A pair matched before keeps that result, in memory and on disk, until this one is
    // there (`land`, at every way out with an outcome: accepted, rejected, skipped or
    // gated). A pair that fails or is cancelled changes nothing. A first match shows as
    // running, and its failure as an error.
    const known = matchStore.value.get(pid)
    const earlier = known?.status === 'done' ? known : null
    if (!earlier) {
      matchStore.value.set(pid, entry)
      matchCache.delete(pid)
      markHeavy()
      touchSoon()
    }
    const land = () => {
      // Gone meanwhile (its photo removed or detected again, another project opened):
      // the new result belongs to nothing in the store either.
      if (!earlier || matchStore.value.get(pid) !== earlier) return
      entry.enabled = earlier.enabled !== false
      matchStore.value.set(pid, entry)
      matchCache.delete(pid)
      markHeavy()
    }

    const projectId = projects.currentProjectId
    try {
      // STORAGE order is by uuid (idA/idB, the pair id, the packed [ia, ib] layout),
      // but uuids are random per project, so matching in that order made which image
      // plays "A" a coin flip per pair per project — and brute-force matching is
      // asymmetric (the ratio test runs from A's side, RANSAC samples in A's match
      // order): two fresh runs of the same images differed on ~8 % of pairs. Match in
      // NAME order instead (the files' names, stable across projects; uuid order on a
      // tie), and turn the result back into storage order below (`swapRoles`).
      const storeA = idA === imgA.uuid ? imgA : imgB
      const storeB = idA === imgA.uuid ? imgB : imgA
      const swapRoles = (storeB.name ?? '') < (storeA.name ?? '')
      // From here srcA/kpsA/descA are the MATCHING roles.
      const srcA = swapRoles ? storeB : storeA
      const srcB = swapRoles ? storeA : storeB
      const images = useImagesStore()
      // Cache the in-flight PROMISE (not just the result) so that concurrent pairs
      // sharing an image load its descriptors from OPFS exactly once.
      const loadDesc = (id, src) => {
        if (descCache?.has(id)) return descCache.get(id)
        // Persistent: OPFS is the copy (detection drops its in-memory one once
        // saved); the in-memory copy only survives a failed save.
        const t0 = performance.now()
        let t1 = t0
        const p = (
          isPersisting()
            ? opfs.loadDescriptors(projectId, id).then((d) => d ?? src.descriptors ?? null)
            : Promise.resolve(src.descriptors ?? null)
        )
          // SIFT matches in RootSIFT; legacy L2 detections convert here, once per run
          // (core/features/siftDescriptors.js). Never in place: `src.descriptors` is
          // the image's live copy. Stored bytes stay bytes (a quarter of the floats in
          // this cache and on the way to a worker); the matchers widen them.
          .then((d) => {
            t1 = performance.now()
            return toMatchSpace(d, src, src.descDim ?? 128)
          })
          .then((d) => {
            descCache?.noteLoad?.({
              readMs: t1 - t0,
              convertMs: performance.now() - t1,
              bytes: d instanceof Uint8Array,
            })
            return d
          })
        descCache?.set(id, p)
        return p
      }

      // Subset gate (brute-force only): a cheap coarse pre-test that rejects
      // non-overlapping pairs before the full O(Na·Nb) match. Match a small
      // spatially-uniform subset of each image's descriptors; if too few survive,
      // skip the pair entirely. Keeps exhaustive *coverage* (loop closures are
      // still found anywhere in the graph) at a fraction of the cost per pair —
      // the win when there are no poses for proximity preselection. Only kicks in
      // when both images have meaningfully more keypoints than the subset, so
      // small images just pay the full match. See core/features/subsetGate.js.
      //
      // `_skipSubsetGate` is matchAll's per-run veto (see there): preselection already
      // being the overlap prefilter, or too few pairs for the saving to be worth the
      // false-negative risk. Set on the settings object rather than checked here
      // because both reasons are properties of the *run*, not of this pair.
      // Neither learned matcher takes the gate: LightGlue has its own coarse pass, and
      // FlexGlue is chosen for the pairs whose descriptors agree too little to pass it.
      const gateEnabled =
        settings.subsetGate !== false &&
        settings.matcher !== 'lightglue' &&
        settings.matcher !== 'flexglue' &&
        !settings._skipSubsetGate
      // Size each image's sample from its OWN keypoint count (fraction × N, within the
      // floor and ceiling): a real pair then reads (sA/NA)(sB/NB)·M = fraction²·M
      // putatives whatever the counts, as the per-pair size did, but each image's sample
      // is picked and sliced once per run (gateSample) instead of once per pair: the
      // per-pair pick and slice were most of PUTI's matching time (444 images, 98k pairs:
      // 112 of 251 s on the main thread). See core/features/subsetGate.js.
      // An aerial project tests a larger sample than an object one (subsetGateSceneScale).
      // `_gateScale` (matchAll's rescue pass): the same test on a k× larger sample —
      // k² more expected putatives on a real pair, still a few % of the full match.
      const k = (settings._gateScale > 1 ? settings._gateScale : 1) * subsetGateSceneScale(settings.sceneType)
      const sizing = (n) =>
        resolveSubsetGateSize(n, n, {
          floorSize: settings.subsetGateSize,
          ...(k > 1
            ? {
                fraction: SUBSET_GATE_SIZE_DEFAULTS.fraction * k,
                minSize: SUBSET_GATE_SIZE_DEFAULTS.minSize * k,
                maxSize: SUBSET_GATE_SIZE_DEFAULTS.maxSize * k,
              }
            : {}),
        })
      const dim = srcA.descDim ?? 128
      // The gate on two images' samples: true when it skipped the pair (then done).
      const gateSkips = async (sampleA, sampleB, sizeA, sizeB) => {
        const gate = await bruteForce(
          sampleA,
          sampleB,
          {
            ratioThreshold: settings.ratioThreshold,
            crossCheck: settings.crossCheck,
            dim,
          },
          'gate',
          // The GPU keeps each image's sample for the run, as it does full descriptors.
          [`${srcA.uuid}@gate${sizeA}`, `${srcB.uuid}@gate${sizeB}`],
        )
        const gateThreshold = settings._gateThreshold ?? settings.subsetGateThreshold
        entry.gateScore = gate.matches.length
        if (gate.matches.length >= gateThreshold) return false
        entry.rawCount = 0
        entry.status = 'done'
        entry.gated = true
        land()
        // No line per gated pair: on PUTI the 96k of them cost 28 s of main thread.
        // The count goes into the run's summary; the score stays on the entry.
        touchSoon()
        onDone?.(pid, entry)
        return true
      }

      // A run's cache (matchAll) keeps each image's gate sample for the run, with its
      // keypoint count, so a pair the gate skips (95 % of an exhaustive aerial block's)
      // reads neither keypoints nor descriptors: the full sets load only for a pair that
      // passes. Reading both for every pair was most of matching's time once the
      // descriptors outgrew the cache (PUTI at 4,000 px). A sample that cannot be built
      // (keypoints or descriptors missing or not agreeing) is null, and the full path
      // below reports why.
      let gateDone = false
      const sameKind =
        (srcA.descDim ?? 128) === (srcB.descDim ?? 128) &&
        (srcA.detector ?? 'sift') === (srcB.detector ?? 'sift') &&
        Number.isSafeInteger(dim) &&
        dim > 0
      if (gateEnabled && descCache && sameKind) {
        const sampleOf = (src) => {
          const key = `${src.uuid}@gate×${k}/${settings.subsetGateSize}`
          if (descCache.has(key)) return descCache.get(key)
          const p = (async () => {
            const kps = await images.ensureKeypoints(src)
            const desc = kps ? await loadDesc(src.uuid, src) : null
            if (!kps || !desc || desc.length !== kps.length * dim) return null
            const { size } = sizing(kps.length)
            const sample = kps.length > size * 1.5 ? gateSample(kps, desc, size, dim).desc : null
            return { n: kps.length, size, desc: sample, byteLength: sample?.byteLength ?? 0 }
          })()
          descCache.set(key, p, { owner: src.uuid })
          return p
        }
        const sampleStarted = performance.now()
        const [sA, sB] = await Promise.all([sampleOf(srcA), sampleOf(srcB)])
        entry.timing.descriptorLoadMs += performance.now() - sampleStarted
        if (sA && sB) {
          gateDone = true
          if (sA.desc && sB.desc && (await gateSkips(sA.desc, sB.desc, sA.size, sB.size))) return
        }
      }

      // Keypoints load per image on demand (useImagesStore.ensureKeypoints; LRU-kept
      // across a run's pairs), ordered the same way as the ids.
      const [kpsA, kpsB] = await Promise.all([images.ensureKeypoints(srcA), images.ensureKeypoints(srcB)])
      if (!kpsA || !kpsB) {
        entry.status = 'error'
        log(
          `Match failed: keypoints missing for ${imgA.name} / ${imgB.name} — run Detect Features again`,
          'error',
          'Matching',
        )
        touchSoon()
        onDone?.(pid, entry)
        return
      }

      // FlexGlue reads keypoints and pixels, never descriptors: any detector, even two.
      const flexGlue = settings.matcher === 'flexglue'
      let descA = null,
        descB = null
      if (!flexGlue) {
        const loadStarted = performance.now()
        descA = await loadDesc(srcA.uuid, srcA)
        descB = await loadDesc(srcB.uuid, srcB)

        entry.timing.descriptorLoadMs += performance.now() - loadStarted
        entry.timing.descriptorBytes = (descA?.byteLength ?? 0) + (descB?.byteLength ?? 0)
        if (!descA || !descB) {
          entry.status = 'error'
          const names = `${imgA.name} / ${imgB.name}`
          log(`Match failed: descriptors missing for ${names} — run Detect Features again`, 'error', 'Matching')
          touchSoon()
          onDone?.(pid, entry)
          return
        }

        const dimA = srcA.descDim ?? 128
        const dimB = srcB.descDim ?? 128
        if (
          dimA !== dimB ||
          (srcA.detector ?? 'sift') !== (srcB.detector ?? 'sift') ||
          !Number.isSafeInteger(dimA) ||
          dimA <= 0 ||
          descA.length !== kpsA.length * dimA ||
          descB.length !== kpsB.length * dimB
        ) {
          throw new Error('Incompatible descriptors — detect both images with the same detector before matching')
        }
      }

      // Without a run's cache (one pair matched again), the gate on this pair's own load.
      if (gateEnabled && !gateDone) {
        const sizingA = sizing(kpsA.length)
        const sizingB = sizing(kpsB.length)
        if (kpsA.length > sizingA.size * 1.5 && kpsB.length > sizingB.size * 1.5) {
          const sampleA = gateSample(kpsA, descA, sizingA.size, dim)
          const sampleB = gateSample(kpsB, descB, sizingB.size, dim)
          if (await gateSkips(sampleA.desc, sampleB.desc, sizingA.size, sizingB.size)) return
        }
      }

      // Putative correspondences: LightGlue (learned joint matcher) or brute-force
      // NN + Lowe ratio. LightGlue needs keypoints + image sizes (it normalizes
      // coords internally); brute-force needs only descriptors. Either way `raw`
      // is a [{ia,ib}] list that flows through the same verify/gate path below.
      let raw
      if (settings.matcher === 'lightglue') {
        const [wA, hA] = imageDims(srcA, kpsA)
        const [wB, hB] = imageDims(srcB, kpsB)
        const res = await matchLightGlue(
          {
            kpsA,
            descA,
            wA,
            hA,
            kpsB,
            descB,
            wB,
            hB,
            // The quarter turns each photo was detected at (core/features/turn.js).
            turnA: srcA.detectSettings?.turn || 0,
            turnB: srcB.detectSettings?.turn || 0,
            // LightGlue weights are trained per detector (SIFT ≠ SuperPoint ≠ DISK ≠
            // ALIKED); SIFT's also reads each keypoint's scale and orientation.
            modelId: lightGlueModelIdFor(srcA.detector),
            scaleOri: !learnedDetector(srcA.detector),
            minConf: settings.lgMinConf,
            maxKeypoints: settings.lgMaxKeypoints,
            useGpu: settings.useGpu,
            // Coarse-to-fine tiled guided matching (opt-in). When off, `tiled` is
            // falsy and the worker routes to the plain capped path. The guide
            // thresholds come from MATCH_TUNING via the settings merge above.
            tiled: settings.lgTiled,
            coarseKeypoints: settings.lgCoarseKeypoints,
            coarseGateMin: settings.lgCoarseGateMin,
            tileBudget: settings.lgTileBudget,
            guideMinMatches: settings.lgGuideMinMatches,
            guideMinInliers: settings.lgGuideMinInliers,
            guideMinInlierRatio: settings.lgGuideMinInlierRatio,
            guideRelThresh: settings.lgGuideRelThresh,
            tileMinKps: settings.lgTileMinKps,
          },
          { ...timing('matchingMs'), onLog: (msg, level = 'info') => log(msg, level, 'Matching') },
        )
        // SIFT detected with secondary orientations: one index per physical feature, as below.
        const sib = canonicalizeMatches(res.matches, canonFor(kpsA), canonFor(kpsB))
        raw = sib.matches
        entry.siblingMerged = sib.merged
        entry.siblingAmbiguous = sib.ambiguous
      } else if (flexGlue) {
        // FlexGlue (core/features/flexglue.js): each photo's keypoints (one per physical
        // point, spread when capped) in its turned frame, and the pixels it reads on a
        // feature-cache miss. The worker returns indices into the lists fed.
        const side = async (src, kps) => {
          const [natW, natH] = imageDims(src, kps)
          const turn = src.detectSettings?.turn || 0
          const idx = selectQueryKeypoints(kps, { canon: canonFor(kps), max: settings.fgMaxKeypoints })
          const { kpts, size } = flexGlueKeypoints(kps, idx, natW, natH, turn)
          await images.whenComputeReady(src)
          const source = computeSourceOf(src)
          const sourceKey = typeof source === 'string' ? source : (source?.key ?? '')
          return { idx, img: { key: `${src.uuid}|${turn}|${sourceKey}`, source, natW, natH, turn, kpts, size } }
        }
        const [a, b] = await Promise.all([side(srcA, kpsA), side(srcB, kpsB)])
        const res = await matchFlexGlue(
          {
            a: a.img,
            b: b.img,
            depth: settings.fgDepth,
            minConf: settings.fgMinConf,
            maxDistancePx: settings.fgMaxDistancePx,
            cacheSize: settings.fgFeatureCache,
            decodeMaxDim: settings.fgDecodeMaxDim,
          },
          { ...timing('matchingMs'), onLog: (msg, level = 'info') => log(msg, level, 'Matching') },
        )
        raw = res.matches.map((m) => ({ ia: a.idx[m.ia], ib: b.idx[m.ib], score: m.score }))
      } else {
        const res = await bruteForce(
          descA,
          descB,
          {
            ratioThreshold: settings.ratioThreshold,
            crossCheck: settings.crossCheck,
            // Descriptor width must match the detector: 128 (SIFT) vs 256 (SuperPoint).
            // The crate slices the flat buffer by `dim`; a wrong dim yields phantom
            // rows and out-of-range match indices → the `reading 'x'` crash in verify.
            dim: srcA.descDim ?? 128,
          },
          'full',
          [srcA.uuid, srcB.uuid],
        )
        // One index per physical feature from here on: matches made through a
        // secondary SIFT orientation are re-expressed on the dominant keypoint and
        // deduplicated, so verification and SfM never see a feature twice (a split
        // track). No-op for images detected with one orientation.
        const sib = canonicalizeMatches(res.matches, canonFor(kpsA), canonFor(kpsB))
        raw = sib.matches
        entry.siblingMerged = sib.merged
        entry.siblingAmbiguous = sib.ambiguous
      }
      if (settings.filterStationary) {
        const [w, h] = imageDims(srcA, kpsA)
        const st = filterStationaryMatches(kpsA, kpsB, raw, { tolPx: stationaryTolPx(w, h, settings.stationaryTolPct) })
        raw = st.matches
        entry.stationaryDropped = st.dropped
      }
      entry.rawCount = raw.length

      const minMatches = settings.minMatches
      // Decoupled raw-putative skip (WS1): skipping below `rawSkipFloor` raw matches saves
      // the verify cost on pairs that clearly can't produce enough inliers — but it must
      // never be wider than the accept floor, or raising minMatches would silently kill
      // pairs before they're even verified (and before the weak-pair fallback can see them).
      const rawSkipFloor = Math.min(settings.rawSkipFloor, minMatches)

      if (raw.length < rawSkipFloor) {
        entry.status = 'done'
        entry.skipped = true
        land()
        const label = `${imgA.name} ↔ ${imgB.name}`
        log(`Skip: ${label} — only ${raw.length} raw matches (need ${rawSkipFloor})`, 'debug', 'Matching')
        touchSoon()
        onDone?.(pid, entry)
        return
      }

      if (settings.geometricVerification !== false) {
        // The RANSAC gate is in DETECTION pixels, but kpsA/kpsB are in native
        // pixels (detect.js maps them back), so resolve it against this pair's
        // detection scale. Per pair, not per run: two images may have been detected
        // at different scales, and the coarser one sets the epipolar noise floor.
        // Both at full resolution ⇒ factor 1 ⇒ the configured value, unchanged.
        const scaleCtx = pairScaleContext(srcA, srcB)
        const ransacPx = resolveScaledPx(settings.ransacThreshPx, scaleCtx)
        // A fisheye image verifies in its pinhole frame (core/features/verifyFrame.js);
        // `keep` maps the verified rows back to `raw` when off-axis putatives were left out.
        // Each side through its own lens: the matching roles (srcA/srcB, whose keypoints
        // these are), not the order matchPairOnce was called with.
        const packed = packMatchedPoints(kpsA, kpsB, raw)
        const { ptsA, ptsB, keep } = mapVerifyPoints(
          packed.ptsA,
          packed.ptsB,
          verifyMapperFor(srcA),
          verifyMapperFor(srcB),
        )
        const verified = await verifyPointPairs(
          ptsA,
          ptsB,
          {
            ransacThreshPx: ransacPx,
            maxIters: settings.maxIters,
            verifier: settings.verifier,
            // Skip H-RANSAC on pairs below the hard acceptance floor: they're rejected
            // regardless of H, so the H/F degeneracy label is never consulted (see
            // verify_matches_hf). minMatches is the one un-overridable accept gate.
            hSkipBelow: minMatches,
            // Uniform sampling unless MATCH_TUNING.prosacSampling (best first, PROSAC):
            // see its note for why it is off.
            order: MATCH_TUNING.prosacSampling ? qualityOrder(raw, keep) : null,
          },
          { ...timing('verificationMs'), avoidWorker },
        )
        const result =
          verified && keep
            ? { ...verified, inlierMask: expandInlierMask(verified.inlierMask, keep, raw.length) }
            : verified
        // Classify via the pure gate (core/features/pairGate.js): accept / weak / reject.
        // `spread` is computed here (needs the store's keypoints); everything else is a
        // plain-data decision the gate owns so it can be unit-tested in isolation.
        const spread = result ? inlierSpread(kpsA, kpsB, raw, result.inlierMask) : null
        // LightGlue scores its matches: the inliers' median confidence exposes repeated
        // structure matched to the wrong stretch (core/features/pairGate.js).
        const confMedian =
          result && settings.matcher === 'lightglue' ? inlierConfidenceMedian(raw, result.inlierMask) : null
        const verdict = evaluatePairAcceptance({ result, rawCount: raw.length, spread, settings, confMedian })
        const { ratio, hfRatio, overrode } = verdict
        entry.hInlierCount = verdict.hInlierCount
        entry.hfRatio = hfRatio
        entry.degenerate = verdict.degenerate
        if (verdict.accept || verdict.weak) {
          // Both keep F + the inlier match list. A WEAK pair (valid F, enough inliers,
          // but below the accept gate) is preserved as a registration-only bridge:
          // sfm.js feeds it to PnP but never seeds init or triangulates from it.
          entry.F = result.F
          entry.inlierCount = result.inlierCount
          matches = packPutatives(raw, (i) => result.inlierMask[i] > 0.5)
          entry.weak = verdict.weak
          if (verdict.weak) entry.rejectReason = verdict.reason
        } else {
          entry.inlierCount = 0
          matches = EMPTY_MATCHES
          entry.rejectRatio = ratio // for the run summary stats
          entry.rejectReason = verdict.reason
        }
        // Detailed diagnostics (debug level): putatives, inliers, the ratio, and
        // the gate/threshold that decided the outcome — for every verified pair,
        // not just rejects (marginal accepts are the interesting ones to audit).
        log(
          `Match ${imgA.name} ↔ ${imgB.name} — ${raw.length} putatives → ` +
            `${result?.inlierCount ?? 0} inliers (ratio ${ratio.toFixed(2)}, gate ${settings.minInlierRatio}` +
            `${overrode ? `, ratio-override on ${result.inlierCount}≥${settings.overrideInliers} inliers` : ''}), ` +
            `H/F ${hfRatio == null ? 'not fitted' : hfRatio.toFixed(2)}${entry.degenerate ? ' (degenerate — planar/pure-rotation, poor seed)' : ''}, ` +
            `${spread ? `spread ${spread.uniqueA}/${spread.uniqueB} unique, ${spread.extentA.toFixed(0)}/${spread.extentB.toFixed(0)}px` : 'spread n/a'}` +
            `${verdict.spreadDegenerate ? ' (positional collapse: rejected)' : ''}` +
            `${verdict.weak ? ' (WEAK — PnP bridge only)' : ''}, ` +
            `${settings.verifier === 'magsac' ? 'MAGSAC++' : 'RANSAC'} ${ransacPx.toFixed(2)}px` +
            `${
              scaleCtx.factor === 1
                ? ''
                : ` (${settings.ransacThreshPx} detect-px ×${scaleCtx.factor.toFixed(2)} ` +
                  `for detection scale ${scaleCtx.medianScale.toFixed(3)})`
            }`,
          'debug',
          'Matching',
        )
      } else {
        matches = packPutatives(raw)
        entry.inlierCount = raw.length
      }

      // Back into storage order: swap each [ia, ib] and transpose F (x_B·F·x_A = 0
      // becomes x_A·Fᵀ·x_B = 0). Every other entry field is symmetric in the roles.
      if (swapRoles) {
        matches = swapMatchRoles(matches)
        if (entry.F) entry.F = transposeF(entry.F)
      }
      land()
      holdMatches(pid, entry, matches)
      entry.status = 'done'

      // Every done pair persists — accepted, weak (a weak bridge must survive a reload
      // or the graph re-severs on restore) and rejected (packMatchDocument keeps any
      // done pair, so a reload counts it and matching does not try it again).
      markHeavy()

      const label = `${imgA.name} ↔ ${imgB.name}`
      // A pair with 0 inliers failed geometric verification — it is not a usable
      // match, so don't report it in green as a success. Weak pairs get their own line.
      if (entry.weak) {
        log(
          `Weak: ${label} — ${entry.inlierCount}/${entry.rawCount} inliers, ${entry.rejectReason}`,
          'info',
          'Matching',
        )
      } else if (entry.inlierCount > 0) {
        log(`Matched: ${label} — ${entry.inlierCount}/${entry.rawCount} inliers`, 'debug', 'Matching')
      } else {
        // Report the recorded cause (ratio-gate vs absolute-inlier floor vs no model),
        // not a blanket "ratio too low" that misreads floor rejections.
        log(
          `Rejected: ${label} — ${entry.rawCount} raw matches, ` +
            `${entry.rejectReason ?? 'none passed geometric verification'}`,
          'debug',
          'Matching',
        )
      }
    } catch (err) {
      // A cancelled run hard-terminates the worker pool, so the in-flight worker
      // call rejects here — that's an expected user action, not a failure. Mark the
      // pair and return quietly (warn, not error) rather than throwing out of the
      // drain loop.
      entry.status = 'error'
      const msg = err?.message ?? String(err)
      const cancelled = /cancel/i.test(msg)
      log(
        `Match ${cancelled ? 'cancelled' : 'failed'}: ${imgA.name} ↔ ${imgB.name}` + `${cancelled ? '' : ` — ${msg}`}`,
        cancelled ? 'debug' : 'error',
        'Matching',
      )
    }

    touchSoon()
    markHeavy()
    onDone?.(pairId(imgA.uuid, imgB.uuid), entry)
  }

  return { verifyMapperFor, matchPairOnce }
}
