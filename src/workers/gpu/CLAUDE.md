# Notes for agents: WebGPU kernels

Read [README.md](README.md) ▸ *Invariants* before touching the maths.

- PatchMatch exists twice, in WGSL here and in Rust (`crates/reconstruction`, `mvs.rs`).
  A change to one is a change to both; `tests/bench/patchmatchCases.js` holds both to
  the same accuracy.
- The unit tests and the Playwright suite run on SwiftShader (software WebGPU): they
  check results, never speed. Time a kernel headed, on the real GPU
  (`scripts/bench/checks/gpu-depth-check.mjs`, or the bench).
- A read in `planeCost`'s tap loop is paid per window sample, per source, per hypothesis:
  four mask loads a tap doubled depth-map time on every lens photo (2026-12-04). Make such
  a test once per texel on the CPU (`maskTexels.js`), and time a kernel change on a real
  block (the bench, 40 quarry photos, ~4 min): the synthetic cases have no masks.
- Firefox answers `onSubmittedWorkDone()` and `mapAsync` on a 100 ms timer. A loop that
  waits once per item, or times work by those waits, is 100 ms per item slower there;
  the depth-map band timing subtracts the wait.
- Firefox's `wgpu` stages `queue.writeBuffer` and `queue.writeTexture` in the Vulkan
  BAR1 heap without falling back to host RAM, and loses the device with `Out of memory`
  when live staging crosses `VK_EXT_memory_budget` (~25 MiB on a 256 MiB non-ReBAR
  NVIDIA card). Send large uploads through `upload.js` (`writeBufferChunked`,
  `writeR8TextureLayerChunked`) while the GPU queue is idle, never queued behind an
  in-flight compute dispatch.
- Firefox's WGSL compiler (naga) keeps a `var` array indexed by a loop counter in
  bounds-checked function memory: `match.wgsl`'s 4×4 micro-tile as `array<array<f32,4>,4>`
  ran ~6× slower there than in Chrome. Hold per-thread tiles in named `vec4` registers,
  and time a kernel change in Firefox too (`gpu-match-check.mjs --firefox` for results).
