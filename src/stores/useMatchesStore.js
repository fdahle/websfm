// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../core/i18n/msg.js'
import { shallowRef, triggerRef, computed, markRaw } from 'vue'
import { defineStore } from 'pinia'
import * as opfs from '../utils/opfs.js'
import { createPairMatcher } from './matching/pairMatch.js'
import { createMatchAll } from './matching/matchAll.js'
import {
  packMatchDocument,
  packMatchMarks,
  mendMatchMarks,
  unpackMatchIndex,
  toMatchArray,
  MATCH_HEAVY_KEYS,
  MATCH_INDEX_KEYS,
  isPersistedMatchEntry,
  planMatchReads,
  matchByteRange,
} from '../core/features/matchStorage.js'
import { createByteLru } from '../utils/byteLru.js'
import { useLog } from '../composables/useLog.js'
import { showToast } from '../composables/useToasts.js'
import { siblingCanonicalMap } from '../core/features/orientationSiblings.js'
import { RESIDENT_TUNING } from '../core/tuning.js'
import { trackPersistence } from '../utils/persistence.js'
import { registerProjectStore } from './projectStores.js'
import { useProjectsStore } from './useProjectsStore.js'
import { usePosesStore } from './usePosesStore.js'
import { useImagesStore } from './useImagesStore.js'
import { pluralize } from '../core/textFormat.js'
import { editCommand } from '../core/help/consoleEdits.js'

const EMPTY_MATCHES = new Uint32Array(0)

// Project-scoped store: pairwise feature matches. Reads persistence flags from the
// projects store; restore/clear run through the project-store registry.
export const useMatchesStore = registerProjectStore(
  defineStore('matches', () => {
    const { log } = useLog()
    const projects = useProjectsStore()
    const posesStore = usePosesStore()

    // pairId → { idA, idB, rawCount, inlierCount, F, nMatches, src, status, enabled,
    //            weak }. The entry is the pair's SUMMARY; its matches (a flat Uint32Array
    //            [ia0, ib0, ia1, ib1, …], read as pairs via core/sfm/matchCodec.js) are
    //            not on it. They live in the committed match document (`src` = { file,
    //            off }: the matches column as a File and the pair's element offset, null
    //            until saved) and, when something has asked for them, in the byte-bounded
    //            `matchCache` below. Gate on `nMatches`, never on whether
    //            the matches are resident. `enabled: false` is a user override that
    //            excludes an otherwise-verified pair from reconstruction (obviously-wrong
    //            matches) — reversible.
    // shallowRef + in-place mutation + triggerRef (NOT a whole-Map copy per write):
    // this is what makes concurrent matchPair() calls safe — copying the Map on every
    // write races (one writer's snapshot clobbers another's set). See P2 in HANDOVER.
    const matchStore = shallowRef(new Map())
    const touch = () => triggerRef(matchStore)

    // ── A pair's matches, on demand ──────────────────────────────────────────────
    // pairId → { entry, matches }. A fresh result (matchPair, import) is
    // PINNED until a document commit holds it, and forever in a project
    // that cannot persist; a copy read back from the document is clean and evictable.
    // `entry` is kept with it because a re-match replaces the entry under the same id.
    //   ensurePairMatches(pid) — cached (the match preview)
    //   readPairMatches(pid)   — read through, not cached
    //   streamPairMatches(entries, onPair) — a bulk pass in the caller's order, one read
    //     per run of adjacent pairs (SfM input, exports, fingerprints)
    const matchCache = createByteLru({ budgetBytes: RESIDENT_TUNING.matchCacheMiB * 2 ** 20 })
    const matchLoads = new Map() // pairId → { entry, promise }
    const pairIdOf = (e) => `${e.idA}--${e.idB}` // entries keep idA < idB
    function holdMatches(pid, entry, matches) {
      entry.nMatches = matches.length >>> 1
      if (!entry.nMatches) {
        matchCache.delete(pid)
        return
      }
      matchCache.set(pid, { entry, matches: markRaw(matches) }, matches.byteLength, { pinned: true })
    }
    function residentFor(pid, entry, touchIt = true) {
      const v = touchIt ? matchCache.get(pid) : matchCache.peek(pid)
      return v && v.entry === entry ? v.matches : null
    }
    /** The pair's matches if they are in memory now, else null (never reads). */
    function residentPairMatches(pid) {
      const entry = matchStore.value.get(pid)
      return entry ? residentFor(pid, entry) : null
    }
    // The committed generation's matches column as a File (restore / adoptCommit), and
    // a re-fetch of it by name from the CURRENT project root. A File is a handle to one
    // file: moving the project between browser storage and a folder deletes (or leaves
    // behind) the one every entry points at, and the copy in the new root has the same
    // name. Shared, so concurrent failed reads rebind once.
    let matchesFile = null,
      rebinding = null
    function rebindMatchesFile() {
      rebinding ??= (async () => {
        const c = committed
        if (!c?.files?.matches || c.projectId !== projects.currentProjectId) return false
        let file
        try {
          file = await opfs.loadMatchesFile(c.projectId, c.files.matches)
        } catch {
          return false
        }
        const old = matchesFile
        for (const e of matchStore.value.values()) if (e.src?.file === old) e.src = { file, off: e.src.off }
        matchesFile = file
        return true
      })().finally(() => {
        rebinding = null
      })
      return rebinding
    }
    // One pair from the committed document. A save commits a new generation and then
    // collects the old one, so a read that loses that race retries once on the entry's
    // new location; a read whose file went away otherwise (a storage move) rebinds.
    async function readFromDocument(entry) {
      for (let attempt = 0; ; attempt++) {
        const src = entry.src
        if (!src) return null
        try {
          const [start, end] = matchByteRange(src.off, entry.nMatches)
          return new Uint32Array(await src.file.slice(start, end).arrayBuffer())
        } catch (err) {
          if (attempt > 0) throw err
          if (saving) await saving.catch(() => {})
          if (entry.src === src && !(await rebindMatchesFile())) throw err
        }
      }
    }
    function unavailable(pid) {
      return new Error(`Matches of pair ${pid} are neither in memory nor in the saved match document — re-run matching`)
    }
    async function loadPair(pid, cache) {
      const entry = matchStore.value.get(pid)
      if (!entry || !(entry.nMatches > 0)) return EMPTY_MATCHES
      const hit = residentFor(pid, entry, cache)
      if (hit) return hit
      const pending = matchLoads.get(pid)
      if (pending?.entry === entry) return pending.promise
      if (!entry.src) throw unavailable(pid)
      const promise = readFromDocument(entry)
        .then((m) => {
          if (!m) throw unavailable(pid)
          if (cache && matchStore.value.get(pid) === entry && !residentFor(pid, entry, false)) {
            matchCache.set(pid, { entry, matches: markRaw(m) }, m.byteLength)
          }
          return m
        })
        .finally(() => {
          if (matchLoads.get(pid)?.promise === promise) matchLoads.delete(pid)
        })
      matchLoads.set(pid, { entry, promise })
      return promise
    }
    /** The pair's matches (flat Uint32Array), read and kept (LRU) on first use. */
    const ensurePairMatches = (pid) => loadPair(pid, true)
    /** The pair's matches for a one-off read: resident, else straight from the document. */
    const readPairMatches = (pid) => loadPair(pid, false)
    /**
     * Visit `entries` in the given order with their matches: `await onPair(entry,
     * matches)`. `matches` may be a VIEW into a shared read window, valid only during the
     * call — copy it to keep it. Adjacent pairs in the document share one read
     * (core/features/matchStorage.js planMatchReads), so a pass in document order (the
     * store's own order after a reopen) costs a few large reads, not one per pair.
     */
    async function streamPairMatches(entries, onPair) {
      const windowBytes = RESIDENT_TUNING.matchReadWindowMiB * 2 ** 20
      let run = []
      const flush = async () => {
        if (!run.length) return
        const items = run.map((e) => ({ file: e.src.file, off: e.src.off, n: e.nMatches, entry: e }))
        run = []
        for (const w of planMatchReads(items, { windowBytes })) {
          let buf
          try {
            buf = new Uint32Array(await w.file.slice(w.start, w.end).arrayBuffer())
          } catch {
            buf = null
          }
          for (const it of w.items) {
            if (buf) {
              const s = it.off - w.start / 4
              await onPair(it.entry, buf.subarray(s, s + 2 * it.n))
            } else {
              const m = await readFromDocument(it.entry) // the generation moved under us
              if (!m) throw unavailable(pairIdOf(it.entry))
              await onPair(it.entry, m)
            }
          }
        }
      }
      for (const e of entries) {
        const n = e.nMatches ?? 0
        const pid = pairIdOf(e)
        const hit = n > 0 ? residentFor(pid, e, false) : EMPTY_MATCHES
        if (hit) {
          await flush()
          await onPair(e, hit)
          continue
        }
        if (!e.src) {
          await flush()
          throw unavailable(pid)
        }
        run.push(e)
      }
      await flush()
    }
    const matchCacheStats = () => matchCache.stats()
    // SIFT orientation-sibling maps (core/features/orientationSiblings.js), keyed by the
    // keypoint array itself: re-detection replaces the array, so an entry can never go
    // stale, and a dropped array takes its map with it.
    const siblingCanon = new WeakMap()
    const canonFor = (kps) => {
      if (!kps) return null
      if (!siblingCanon.has(kps)) siblingCanon.set(kps, siblingCanonicalMap(kps))
      return siblingCanon.get(kps)
    }
    // matchPair's per-pair updates are THROTTLED to ≤10 Hz. Every trigger re-runs each
    // computed that walks the whole Map (App.vue `matchStats`/`matchSummaries`,
    // `usableMatchCount`) and re-renders their components, so 3–4 synchronous triggers
    // per pair made a run O(pairs²) on the main thread — on the 8128-pair SB run the
    // per-pair pace slowed from ~33 ms to ~90 ms as the Map filled. Entries are still
    // mutated in place immediately (getMatch/direct readers see them at once); only the
    // reactive notification is batched. matchAll flushes with `touch()` when it ends.
    let touchTimer = null
    const touchSoon = () => {
      if (touchTimer != null) return
      touchTimer = setTimeout(() => {
        touchTimer = null
        touch()
      }, 100)
    }

    // The last completed matchAll run: its settings and its gate accounting (accepted /
    // weak / rejected / raw-skipped / subset-gated). Kept because the accounting is what
    // diagnoses a graph problem — "542 of 1280 sequential pairs gated" was the whole
    // 2026-07-25 bug, and no per-pair record shows it. Session-scoped on purpose: match
    // *pairs* persist per file, there is no run-level file, and a re-opened project has
    // no run to describe. Null until a run completes; a cancelled run leaves it alone.
    const matchRun = shallowRef(null)
    let restoreGeneration = 0

    // Persist only when a project is open and OPFS is usable (see useProjectsStore).
    const isPersisting = () => projects.isPersisting

    // ── Persistence: the whole store is ONE packed document ────────────────────────
    // (core/features/matchStorage.js; one JSON file per pair before). Writes are
    // coalesced: one in flight, one trailing re-run that picks up whatever changed
    // meanwhile. `heavyVersion` bumps whenever a pair's matches/F/counts change, or a
    // pair is added or removed; a save at the version of the last commit (excluding a
    // pair) rewrites only the marks of the pairs (their flags) and reuses that commit's
    // other buffers. The marks stand row by row beside those buffers, so they are only
    // reused for the very pairs they were written for, in the same order, whatever the
    // version says. Inside matchAll (`batchDepth` > 0) pairs save periodically and once at
    // the end; a lone matchPair saves before it returns, so a superseded result never
    // resurrects.
    let heavyVersion = 0
    let committed = null // { projectId, heavyVersion, meta, files, pairs: the entries it holds }
    let saving = null,
      savingProjectId = null,
      saveAgain = false,
      saveTimer = null,
      batchDepth = 0
    const markHeavy = () => {
      heavyVersion++
    }
    const persistable = isPersistedMatchEntry
    // A pair's matches for a full rewrite: the resident copy, else a slice of the
    // committed matches column (a Blob part — referenced, not read into memory).
    const documentPart = (pid, e) => {
      if (!(e.nMatches > 0)) return EMPTY_MATCHES // a rejected pair: kept, with no matches
      const hit = residentFor(pid, e, false)
      if (hit) return hit
      if (!e.src) throw unavailable(pid)
      const [start, end] = matchByteRange(e.src.off, e.nMatches)
      return e.src.file.slice(start, end)
    }
    // After a commit: every packed pair now lives at `off` of the new matches file, and
    // its resident copy (if any) is no longer the only one.
    async function adoptCommit(projectId, files, layout) {
      if (!layout || !files?.matches) return
      let file
      try {
        file = await opfs.loadMatchesFile(projectId, files.matches)
      } catch {
        return
      }
      matchesFile = file
      for (const { pairId, entry, off } of layout) {
        entry.src = { file, off }
        const v = matchCache.peek(pairId)
        if (v?.entry === entry) matchCache.unpin(pairId, v)
      }
    }
    // The project whose saved matches were there but could not be read when it opened.
    // They stay on disk until new matches replace them: save() declines an empty document.
    let unreadableProjectId = null
    // → whether the document on disk is what the store holds.
    function save() {
      if (!isPersisting()) return Promise.resolve(true)
      if (saveTimer != null) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
      // One project per save: a rerun queued while a commit was in flight must not
      // pick up the next project's id (and its just-cleared store) after a switch. A
      // request from the next project waits for the old save, then runs its own.
      if (saving) {
        if (savingProjectId !== projects.currentProjectId) return saving.then(() => save())
        saveAgain = true
        return saving
      }
      const projectId = (savingProjectId = projects.currentProjectId)
      saving = trackPersistence(`matches:${projectId}`, () => writeDocument(projectId))
        .then(
          () => true,
          (err) => {
            log(`Saving the matches failed: ${err?.message ?? err}`, 'warn', 'Matching')
            return false
          },
        )
        .finally(() => {
          saving = null
        })
      return saving
    }
    // The save itself, and a failed one done again (Retry, or once the project has moved to a
    // folder): always the pairs of now. One at a time; another asked for meanwhile runs after it.
    let writing = null
    function writeDocument(projectId) {
      if (writing) saveAgain = true
      writing ??= writePairs(projectId).finally(() => {
        writing = null
      })
      return writing
    }
    async function writePairs(projectId) {
      do {
        saveAgain = false
        if (projectId !== projects.currentProjectId) return
        // Never an empty document over one that could not be read (restore).
        if (projectId === unreadableProjectId && ![...matchStore.value.values()].some(persistable)) return
        const version = heavyVersion
        const pairs = [...matchStore.value.values()].filter(persistable)
        const reuse =
          committed?.projectId === projectId &&
          committed.heavyVersion === version &&
          committed.pairs.length === pairs.length &&
          committed.pairs.every((e, p) => e === pairs[p])
        let meta,
          buffers,
          layout = null
        if (reuse) {
          meta = committed.meta
          buffers = packMatchMarks(pairs)
          for (const key of MATCH_HEAVY_KEYS) buffers[key] = { reuse: committed.files[key] }
        } else {
          const packed = packMatchDocument(matchStore.value, { matchesOf: documentPart })
          meta = packed.meta
          layout = packed.layout
          // One Blob over resident arrays and slices of the previous generation: the
          // writer streams it, so a rewrite never holds every pair's matches at once.
          buffers = { ...packed.buffers, matches: new Blob(packed.matchParts) }
        }
        const res = await opfs.saveMatchDocument(projectId, meta, buffers)
        if (res?.stale) {
          committed = null
          saveAgain = true
          continue
        } // a reused file went: write in full
        if (res?.files) {
          committed = { projectId, heavyVersion: version, meta, files: res.files, pairs }
          unreadableProjectId = null
          await adoptCommit(projectId, res.files, layout)
        }
      } while (saveAgain)
    }
    // During a run: a save at most every 60 s, so a crash loses at most a minute of
    // matching without rewriting the document per pair.
    const schedulePersist = () => {
      if (saveTimer != null || !isPersisting()) return
      saveTimer = setTimeout(() => {
        saveTimer = null
        save()
      }, 60_000)
    }
    // A flat Uint32Array of the putatives kept by `keep(i)` (all when omitted).
    const packPutatives = (raw, keep = null) => {
      let n = 0
      for (let i = 0; i < raw.length; i++) if (!keep || keep(i)) n++
      const out = new Uint32Array(2 * n)
      let o = 0
      for (let i = 0; i < raw.length; i++)
        if (!keep || keep(i)) {
          out[o++] = raw[i].ia
          out[o++] = raw[i].ib
        }
      return out
    }

    function pairId(uuidA, uuidB) {
      return [uuidA, uuidB].sort().join('--')
    }

    function getMatch(uuidA, uuidB) {
      return matchStore.value.get(pairId(uuidA, uuidB)) ?? null
    }

    const verifiedPairs = computed(() => {
      let n = 0
      // Weak pairs (PnP bridges) don't count as verified geometry — they carry inliers but
      // failed the accept gate, so they're excluded here and from matchStats (reported apart).
      for (const v of matchStore.value.values()) if (v.status === 'done' && v.inlierCount > 0 && !v.weak) n++
      return n
    })
    const usableMatchCount = computed(() => {
      let n = 0
      for (const entry of matchStore.value.values()) {
        if (entry.status === 'done' && entry.enabled !== false && entry.inlierCount > 0) n++
      }
      return n
    })

    const { matchPairOnce } = createPairMatcher({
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
    })

    // Every way out of a pair — accepted, rejected, gated, missing descriptors, an
    // error — saves, so the document holds the result the store does (a replaced one can
    // never come back at the next open): inside matchAll on the periodic schedule, alone
    // before returning.
    async function matchPair(...args) {
      const projectId = projects.currentProjectId
      try {
        await matchPairOnce(...args)
      } finally {
        if (projectId === projects.currentProjectId) {
          if (batchDepth > 0) schedulePersist()
          else await save()
        }
      }
    }

    // matchAll's hold on the store's counters (see `batchDepth` and `restoreGeneration`).
    const beginBatch = () => {
      batchDepth++
    }
    const endBatch = () => {
      batchDepth--
    }
    const bumpGeneration = () => {
      restoreGeneration++
    }
    const { matchAll } = createMatchAll({
      log,
      matchPair,
      matchRun,
      matchStore,
      pairId,
      posesStore,
      projects,
      save,
      touch,
      beginBatch,
      endBatch,
      bumpGeneration,
      holdMatches,
      readPairMatches,
    })

    // Drop every pair involving `uuid`. Re-detecting an image (or clearing its
    // keypoints) renumbers its keypoint indices, so any stored match referencing
    // the old indices is now wrong — invalidate them rather than let stale indices
    // corrupt a later match/reconstruct run.
    // `quiet`: the caller matches the pairs again itself (Detect gaps again), so the
    // warning would ask for what is already happening.
    function removeMatchesForImage(uuid, { quiet = false } = {}) {
      restoreGeneration++
      let removed = 0
      for (const [pid, e] of matchStore.value) {
        if (e.idA === uuid || e.idB === uuid) {
          matchStore.value.delete(pid)
          matchCache.delete(pid)
          removed++
        }
      }
      // The other photo of a pair can have taken it already, in a save under way.
      if (!removed) return saving ?? Promise.resolve(true)
      markHeavy()
      const saved = save()
      touch()
      if (!quiet)
        log(
          `Matches invalidated: ${pluralize(removed, 'pair')} — keypoints changed, re-match these`,
          'warn',
          'Matching',
        )
      return saved
    }

    // Bulk import pairs whose feature indices already refer to the current image
    // keypoint arrays. External image ordering is normalized to the store's sorted
    // uuid ordering here; when it flips, each [ia,ib] pair flips with it.
    async function importMatches(entries, { replace = false } = {}) {
      restoreGeneration++
      let imported = 0,
        skipped = 0
      for (const src of entries || []) {
        if (!src.uuidA || !src.uuidB || src.uuidA === src.uuidB) {
          skipped++
          continue
        }
        const [idA, idB] = [src.uuidA, src.uuidB].sort()
        const pid = pairId(idA, idB)
        if (!replace && matchStore.value.has(pid)) {
          skipped++
          continue
        }
        const flip = idA !== src.uuidA
        const matches = toMatchArray(src.matches).slice()
        if (flip)
          for (let i = 0; i < matches.length; i += 2) {
            const t = matches[i]
            matches[i] = matches[i + 1]
            matches[i + 1] = t
          }
        const entry = {
          idA,
          idB,
          rawCount: src.rawCount ?? matches.length / 2,
          inlierCount: src.verified === false ? 0 : (src.inlierCount ?? matches.length / 2),
          F: flip && src.F ? transpose3(src.F) : (src.F ?? null),
          nMatches: 0,
          src: null,
          status: 'done',
          // A replaced pair the user excluded stays excluded (see pairMatch.js).
          enabled: matchStore.value.get(pid)?.enabled !== false,
          // A pair the gate kept as a registration bridge only (pairGate.js), or one never verified.
          weak: src.weak ?? src.verified === false,
          // The H/F inlier ratio, when the import verified the pair (symmetric: no flip).
          hfRatio: src.hfRatio ?? null,
          source: src.source ?? 'external',
        }
        holdMatches(pid, entry, matches)
        matchStore.value.set(pid, entry)
        imported++
      }
      touch()
      if (imported) {
        markHeavy()
        await save()
      }
      log(
        `Matches imported: ${pluralize(imported, 'pair')}${skipped ? `, ${skipped} skipped` : ''}`,
        imported ? 'success' : 'warn',
        'Import',
      )
      return { imported, skipped }
    }

    // Import ▸ Project into this project (stores/projectMerge.js): the pairs of another
    // project that `keep(idA, idB)` admits, as they are. Each entry points into that
    // project's matches file (`src`), and the save after it streams those slices into
    // this project's document, so no pair's matches are read into memory. A pair this
    // project already has keeps its own. → the number adopted.
    async function adoptProjectPairs(projectId, keep) {
      let doc
      try {
        doc = await opfs.loadMatchIndex(projectId, MATCH_INDEX_KEYS)
      } catch (err) {
        log(`Reading the other project's matches failed: ${err?.message ?? err}`, 'warn', 'Matching')
        doc = null
      }
      if (!doc) return 0
      const { buffers } = mendMatchMarks(doc.meta, doc.buffers)
      const entries = unpackMatchIndex(doc.meta, buffers, { matchBytes: doc.matchesFile?.size ?? 0 })
      let adopted = 0
      for (const [pid, e] of entries) {
        if (!keep(e.idA, e.idB) || matchStore.value.has(pid)) {
          continue
        }
        e.src = doc.matchesFile ? { file: doc.matchesFile, off: e.off } : null
        delete e.off
        matchStore.value.set(pid, e)
        adopted++
      }
      if (adopted) {
        touch()
        markHeavy()
        await save()
      }
      return adopted
    }

    function transpose3(m) {
      return [
        [m[0][0], m[1][0], m[2][0]],
        [m[0][1], m[1][1], m[2][1]],
        [m[0][2], m[1][2], m[2][2]],
      ]
    }

    // Include or exclude a verified pair from reconstruction. A reversible user
    // override for obviously-wrong matches that clear every automatic gate; an
    // excluded pair stays stored (and re-enablable) but is filtered out at
    // reconstruct time. Like GCPs, poses and scale bars: `enabled` = takes part.
    function setPairEnabled(pid, enabled) {
      const entry = matchStore.value.get(pid)
      if (!entry || (entry.enabled !== false) === !!enabled) return false
      entry.enabled = !!enabled
      touch()
      save() // flags only: the matches buffers are reused
      const nameOf = (uuid) => useImagesStore().images.find((img) => img.uuid === uuid)?.name ?? uuid
      log(`Pair ${enabled ? 'restored to' : 'excluded from'} reconstruction`, 'info', 'Matching', {
        channel: 'activity',
        command: editCommand(`pair ${enabled ? 'enable' : 'disable'}`, [nameOf(entry.idA), nameOf(entry.idB)]),
      })
      return true
    }

    // Project-store contract.
    async function restore({ projectId, report = () => {} }) {
      const generation = ++restoreGeneration
      unreadableProjectId = null
      matchStore.value = new Map()
      matchCache.clear()
      matchLoads.clear()
      committed = null
      matchesFile = null
      // Project open reads the match graph's INDEX only — pairs, counts, flags, F: every
      // summary the UI and the gates need, ~93 B per pair. Each pair's matches stay in
      // the document's matches column (a File, nothing read) until something asks for
      // them (ensurePairMatches / streamPairMatches). Descriptors stay lazy too.
      report(msg('progress.label.readingPairs'))
      let doc = null,
        unreadable = null
      try {
        doc = await opfs.loadMatchIndex(projectId, MATCH_INDEX_KEYS)
      } catch (err) {
        unreadable = err
      }
      if (generation !== restoreGeneration || projectId !== projects.currentProjectId) return
      let restored = []
      if (doc || unreadable) {
        try {
          if (unreadable) throw unreadable
          const { buffers, lost } = mendMatchMarks(doc.meta, doc.buffers)
          restored = unpackMatchIndex(doc.meta, buffers, { matchBytes: doc.matchesFile?.size ?? 0 })
          for (const [, e] of restored) {
            e.src = doc.matchesFile ? { file: doc.matchesFile, off: e.off } : null
            delete e.off
          }
          // A mended document is written whole by the next save.
          if (!lost)
            committed = { projectId, heavyVersion, meta: doc.meta, files: doc.files, pairs: restored.map(([, e]) => e) }
          else
            log(
              `The saved matches were incomplete and have been mended: ${pluralize(lost, 'pair')} without matches ` +
                `left out, ${pluralize(restored.length, 'pair')} complete. Match only new pairs in Match Features ` +
                'tries the others again',
              'warn',
              'Matching',
            )
          matchesFile = doc.matchesFile
        } catch (err) {
          restored = []
          unreadableProjectId = projectId
          const detail = String(err?.message ?? err)
          log(
            `Reading the saved matches failed: ${detail}. They are left on disk unchanged: reopen the project ` +
              'to try again, or run Match Features to replace them',
            'error',
            'Matching',
          )
          showToast(msg('toast.matchesUnreadable'), { detail, kind: 'error', ms: 8000 })
        }
      } else {
        // No match document: a project saved before it (format 1) may still hold one
        // file per pair, which this version does not read. Say so rather than open the
        // project as if it had never been matched.
        const legacy = await opfs.countLegacyPairFiles(projectId)
        if (generation !== restoreGeneration || projectId !== projects.currentProjectId) return
        if (legacy > 0) {
          log(
            `The matches of ${legacy.toLocaleString('en')} ${legacy === 1 ? 'pair' : 'pairs'} were saved in an older layout this version no longer reads — run Match Features again`,
            'warn',
            'Matching',
          )
        }
      }
      matchStore.value = new Map(restored)
      if (restored.length > 0) log(`Matches restored: ${pluralize(restored.length, 'pair')}`, 'info', 'Matching')
    }

    // Reset in-memory matches. Only purge deletes the persisted match files — a plain
    // clear (project switch/close) must leave them, since restore reads them back. On
    // a switch currentProjectId already names the project being opened.
    function clear({ purge = false } = {}) {
      const removed = matchStore.value.size
      restoreGeneration++
      matchStore.value.clear()
      matchStore.value = new Map()
      matchCache.clear()
      matchLoads.clear()
      matchRun.value = null
      unreadableProjectId = null
      committed = null
      matchesFile = null
      if (saveTimer != null) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
      if (purge && isPersisting()) {
        opfs.clearAllMatches(projects.currentProjectId).catch(() => {})
      }
      if (purge && removed) {
        log(`Removed ${removed} match pair${removed === 1 ? '' : 's'}`, 'info', 'Matching', {
          channel: 'activity',
          command: 'matches remove',
        })
      }
    }

    return {
      matchStore,
      matchRun,
      pairId,
      getMatch,
      verifiedPairs,
      usableMatchCount,
      matchPair,
      matchAll,
      importMatches,
      adoptProjectPairs,
      removeMatchesForImage,
      saveMatches: save,
      setPairEnabled,
      restore,
      clear,
      // A pair's matches on demand (the "A pair's matches" section at the top).
      ensurePairMatches,
      readPairMatches,
      residentPairMatches,
      streamPairMatches,
      matchCacheStats,
      // After the project root moved (browser storage ⇄ folder): re-point at the copy.
      rebindMatchesFile,
    }
  }),
)
