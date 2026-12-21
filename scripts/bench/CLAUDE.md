# Notes for agents: the bench

[README.md](README.md) is the reference (config keys, stages, accuracy checks, *Linux:
reaching the GPU*). The traps below each cost a run before they were written down.

- Start every run with `npm run bench -- run <tool> <config> --exp <topic>` (or `scoreboard`,
  `gate`), never `run-bench.mjs` with an `out` of your own: it picks the folder, writes
  `record.json` and `ls` finds it. One topic per question; write the answer in its `NOTE.md`
  when it is known. Never put anything at the top of `/data1/websfm_eval` (README.txt there).
  `--exp` takes the topic alone (`--exp fusion-slabs`): the bench adds the date itself.
- Start a multi-minute run with the shell tool's background mode and wait for its exit
  notice. Never wait with `until ! pgrep -f X` or `while pgrep -f X`: the loop's own
  command line matches. `pgrep` takes an extended regex (`"a|b"`, not `"a\|b"`).
- `pkill -f <pattern>` kills the shell running it when the pattern is on its command
  line. Kill by pid, and the whole tree (node → Vite → Chrome).
- Stop a capped bench by its own scope: `cat /proc/<pid>/cgroup` must end in
  `run-p<pid>-….scope`, then `systemctl --user stop` that unit. Never stop the scope of a
  `pgrep -f` match unchecked: the match can be your own shell, whose scope is VS Code's
  (`app-org.chromium.Chromium-….scope`), and stopping it kills VS Code (2026-11-30).
- Two runs at once need their own `"port"`. A kept `profile` reopens only on the port
  that saved it (OPFS is per origin). Avoid ports Fetch blocks (4190 is one).
- Keep `out` and `profile` off `/tmp` (a tmpfs: runs die with QuotaExceededError). Never
  delete a profile after an ABORTED stage: it is the only way to resume. Without a
  `"profile"` key the run deletes its own when a stage fails: set one on a long run.
- Runs use the GPU by default. Before quoting a timing, check the log's
  `backend = WebGPU (…)` line: a run that fell back to SwiftShader is slow without error.
- From a git worktree, symlink the gitignored `public/models` in, and never `git add -A`
  there (the symlink gets committed and replaces the real folder on merge). The GPU gate
  also needs `public/examples` (example-aukerman fails with ENOENT): symlink it too, and add
  `/public/examples` to `.git/info/exclude` (the ignore rule matches the folder, not a link,
  and the gate wants a clean tree).
- A worktree has no `scripts/bench/paths.local.json` (gitignored): copy it in, or its runs
  and the gate's `--write-baseline` run land in the worktree's own `bench-out/`.
- Don't edit `src/` or `package.json` while a bench or Playwright suite runs: Vite reloads
  the page, or re-optimizes its dependencies and a page gets two Pinias ("no active
  Pinia"), and the failures are false. Rerun a failure on a settled tree.
- Store runs take run units, not dialog units: build settings with `core/runSettings.js`
  (`{ ...ORTHO_DEFAULTS }` passed straight to a run gives an empty orthophoto).
- Headed Chrome with `--enable-features=Vulkan` (the bench's GPU flag) reads a GPU-backed
  canvas back all black: a profile built before 2026-11-18 has black thumbnails (rebuild it).
  Any canvas the app encodes or reads must be CPU-backed (`utils/canvasReadback.test.js`).
- ETH3D's evaluator (`eth3d_official.py`) won't build against PCL 1.13 as cloned: its
  CMakeLists forces `-std=c++11`; change it to `-std=c++17` (the conda env `eth3d-eval`).
- A copied `"profile"` opens its project only on the port it was saved on (storage is per
  origin, port included): a `reopen` on another port fails with "project.json missing".
- Every heavy job (a bench, Python over a dense cloud or DEM, a script that starts Docker)
  runs in `systemd-run --user --scope -q -p MemoryMax=40G -p MemorySwapMax=0 <cmd>`, a
  one-off background command too: in VS Code's cgroup, a job that fills RAM gets the whole of
  VS Code (and the Claude session) killed by systemd-oomd.
- Google Chrome leaves that scope: it moves itself into `app-com.google.Chrome-<pid>.scope`,
  so `MemoryMax` caps node and Vite but not the browser. Read the browser's memory there
  (`systemctl --user show <scope> -p MemoryCurrent -p MemoryPeak`) and keep the app's own
  limit (`memBudgetGb`) under what the machine can spare.
- `systemd-run --scope` runs a bench outside the unit that started it: stopping that unit
  leaves the bench running; kill the bench's node process too. And never wait with
  `until ! pgrep -f "<pattern>"`: the waiting shell's own command line matches, so it never ends.
- Never compare DEMs on a decimated read (rasterio `out_shape` with nearest, or overviews):
  each raster picks a pixel up to (F−1)/2 source cells off its block's centre, so two DEMs
  with different origins come out misregistered by metres, which fakes a horizontal shift
  and inflates the error on slopes. Sample full-resolution windows, bilinear onto one grid.
- A `reopen` profile keeps every run's dense cloud. The next run's fusion counts them
  against its memory and drops to a coarser step (fewer points), so runs in sequence are
  not comparable: put `pruneclouds` after `reopen` with `"pruneclouds": { "all": true }`
  (without it the main dense cloud stays open). `export:dense` without `cloudName` takes
  the newest computed cloud.
- A Firefox time is only right with its profile on an SSD: Firefox syncs each OPFS file to
  disk on close (~500 ms a file on /data1's HDD, ~25 ms on the NVMe). run-bench puts a
  Firefox run's own profile in `~/.cache/websfm-bench` since 2026-12-17; Firefox runs from
  before that, and any config with a `profile` on /data1, carry the disk's time.
- A kept `profile` keeps localStorage. Since 2026-12-20 run-bench clears the stored pool size
  and memory budget when a config has no `workers` / `memBudgetGb`; before, one `workers: 1`
  config held every later run on that profile to one worker (CG MC fusion 12-17 … 12-19).
  Check a parallel run's log says how many workers it used.
- A `depth` tuning key read by the depth filter (`filterFreeSpace`, 2026-12-21) reached the
  run but not the streamed filter's workers: the "off" runs came out bit-identical to "on".
  Measure a filter change against a worktree at the base commit (copy the untracked
  `configs/sb-*` in), and check its log line says what you set.
