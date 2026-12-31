// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore, storeToRefs } from 'pinia'
import { useLog } from '../composables/useLog.js'
import * as opfs from '../utils/opfs.js'
import { createDocumentSaver } from '../utils/documentSaver.js'
import { registerProjectStore } from './projectStores.js'
import { useProjectsStore } from './useProjectsStore.js'
import { useImagesStore } from './useImagesStore.js'
import { useReconstructionStore } from './useReconstructionStore.js'
import { applySimilarity } from '../core/products/georef.js'
import { editCommand } from '../core/help/consoleEdits.js'
import { LINE3D_KINDS, digitizeViews, digitizedSet, normalizeLines3d, solveLines3d } from '../core/sfm/digitize3d.js'

const NO_VIEWS = new Map()
/** The layer's name in a file or on the map: the user's data, so not the interface's language. */
export const LINES3D_LAYER = '3D lines'

// Project-scoped store: 3D lines and polygons digitized in the photos (Tools ▸ Digitize
// 3D), persisted to `vectors3d.json`. What is saved is what was clicked, every vertex's
// marks (core/sfm/digitize3d.js says what a line is); `solved` is where they lie in 3D,
// triangulated through the current cameras and never saved, so a new alignment moves the
// lines, and `layerSet` the lines in the project CRS through the current georeference.
export const useVectors3dStore = registerProjectStore(
  defineStore('vectors3d', () => {
    const { log } = useLog()
    const projects = useProjectsStore()
    const lines = ref([])
    let restoreGeneration = 0

    const save = createDocumentSaver({
      label: 'vectors3d',
      currentProjectId: () => projects.currentProjectId,
      isPersisting: () => projects.isPersisting,
      build: () => JSON.parse(JSON.stringify({ lines: lines.value })),
      write: opfs.saveVectors3d,
      onError: (err) => log(`Saving the 3D lines failed: ${err?.message ?? err}`, 'error', 'Products'),
    })

    const lineOf = (id) => lines.value.find((l) => l.id === id) ?? null
    const imageName = (id) => useImagesStore().images.find((i) => i.id === id)?.name ?? 'a removed photo'
    // A mark's pixel to a hundredth, as its console command writes it.
    const px2 = (v) => Math.round(v * 100) / 100

    function addLine({ name = null, kind = 'line' } = {}) {
      const k = LINE3D_KINDS.includes(kind) ? kind : 'line'
      const taken = new Set(lines.value.map((l) => l.name))
      const word = k === 'polygon' ? 'Polygon' : 'Line'
      let n = 1
      while (taken.has(`${word} ${n}`)) n++
      const line = { id: crypto.randomUUID(), name: name?.trim() || `${word} ${n}`, kind: k, vertices: [] }
      lines.value.push(line)
      log(`Added 3D ${k} "${line.name}"`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('line3d add', [line.name, k]),
      })
      save()
      return line.id
    }

    function renameLine(id, name) {
      const line = lineOf(id),
        to = String(name ?? '').trim()
      if (!line || !to || to === line.name) return false
      const from = line.name
      line.name = to
      log(`Renamed 3D line "${from}" to "${to}"`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('line3d rename', [from, to]),
      })
      save()
      return true
    }

    function setKind(id, kind) {
      const line = lineOf(id)
      if (!line || !LINE3D_KINDS.includes(kind) || line.kind === kind) return false
      line.kind = kind
      log(`"${line.name}" is now a ${kind === 'polygon' ? 'closed polygon' : 'line'}`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('line3d kind', [line.name, kind]),
      })
      save()
      return true
    }

    function removeLine(id) {
      const line = lineOf(id)
      if (!line) return false
      lines.value = lines.value.filter((l) => l.id !== id)
      log(`Removed 3D ${line.kind} "${line.name}"`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('line3d remove', [line.name]),
      })
      save()
      return true
    }

    // Mark a vertex in a photo, moving the mark it had there; without `vertexId` the mark
    // starts a new vertex at the end. → the vertex's id, or null.
    function setMark(lineId, vertexId, { imageId, px, py }) {
      const line = lineOf(lineId)
      if (!line || imageId == null || !Number.isFinite(px) || !Number.isFinite(py)) return null
      let vertex = vertexId == null ? null : line.vertices.find((v) => v.id === vertexId)
      if (vertexId != null && !vertex) return null
      if (!vertex) {
        line.vertices.push({ id: crypto.randomUUID(), marks: [] })
        vertex = line.vertices.at(-1)
      }
      const mark = { imageId, px, py }
      const at = vertex.marks.findIndex((m) => m.imageId === imageId)
      if (at < 0) vertex.marks.push(mark)
      else vertex.marks[at] = mark
      const n = line.vertices.indexOf(vertex) + 1
      log(`${at < 0 ? 'Marked' : 'Moved'} vertex ${n} of "${line.name}" in ${imageName(imageId)}`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('line3d mark', [line.name, n, imageName(imageId), px2(px), px2(py)]),
      })
      save()
      return vertex.id
    }

    // A vertex without a mark has no place, so its last mark takes it along.
    function removeMark(lineId, vertexId, imageId) {
      const line = lineOf(lineId)
      const vertex = line?.vertices.find((v) => v.id === vertexId)
      if (!vertex?.marks.some((m) => m.imageId === imageId)) return false
      const n = line.vertices.indexOf(vertex) + 1
      vertex.marks = vertex.marks.filter((m) => m.imageId !== imageId)
      if (!vertex.marks.length) line.vertices = line.vertices.filter((v) => v !== vertex)
      log(`Removed the mark of vertex ${n} of "${line.name}" in ${imageName(imageId)}`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('line3d unmark', [line.name, n, imageName(imageId)]),
      })
      save()
      return true
    }

    function removeVertex(lineId, vertexId) {
      const line = lineOf(lineId)
      const i = line?.vertices.findIndex((v) => v.id === vertexId) ?? -1
      if (i < 0) return false
      line.vertices.splice(i, 1)
      log(`Removed vertex ${i + 1} of "${line.name}"`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('line3d remove-vertex', [line.name, i + 1]),
      })
      save()
      return true
    }

    // ── 3D positions ──────────────────────────────────────────────────────────
    const recon = useReconstructionStore()
    const { images } = storeToRefs(useImagesStore())
    const loading = computed(() => images.value.some((i) => i.loading || i.previewPending))
    // Digitize 3D is on (composables/useDigitize3d.js): it needs the photos' cameras before
    // there is a line.
    const drawing = ref(false)
    // The aligned photos. None while there is nothing to compute, nor while the photos load:
    // each one that arrives changes the list.
    const views = computed(() => {
      if (loading.value || !(drawing.value || lines.value.length)) return NO_VIEWS
      void recon.healthDirty // a model edited in place keeps its camera map
      return digitizeViews({ images: images.value, cameras: recon.sparseCameras, frameModel: recon.frameModelFor })
    })
    const solved = shallowRef([])
    let known = { views: null, byLine: new Map() }
    let request = 0
    // Only the lines whose marks changed, or all of them when the cameras did (`views` is
    // another Map then). The newest request wins.
    async function solve() {
      const mine = ++request
      const v = views.value
      const byLine = new Map()
      const plain = JSON.parse(JSON.stringify(lines.value))
      for (const l of plain) {
        const key = JSON.stringify(l.vertices)
        const had = known.views === v ? known.byLine.get(l.id) : null
        const positions = had?.key === key ? had.positions : (await solveLines3d([l], v))[0]
        if (mine !== request) return
        byLine.set(l.id, { key, positions })
      }
      known = { views: v, byLine }
      solved.value = plain.map((l) => ({ ...byLine.get(l.id).positions, name: l.name, kind: l.kind }))
    }
    watch(views, solve)
    watch(lines, solve, { deep: true })

    // The lines as a vector set in the project CRS, for the map and the web page; null
    // without a georeference or a line that has a shape.
    const layerSet = computed(() => {
      const sim = recon.validGeoref?.sim
      if (!sim || !solved.value.length) return null
      const { set } = digitizedSet(solved.value, { place: (p) => applySimilarity(sim, p), name: LINES3D_LAYER })
      return set.footprints.length ? set : null
    })

    // ── project-store contract ────────────────────────────────────────────────
    async function restore({ projectId }) {
      const generation = ++restoreGeneration
      const restored = normalizeLines3d(await opfs.loadVectors3d(projectId))
      if (generation !== restoreGeneration || projectId !== projects.currentProjectId) return
      lines.value = restored
      if (restored.length) log(`3D lines restored: ${restored.length.toLocaleString('en')}`, 'info', 'Products')
    }

    function clear({ purge = false } = {}) {
      restoreGeneration++
      lines.value = []
      if (purge && projects.isPersisting) opfs.deleteVectors3d(projects.currentProjectId).catch(() => {})
    }

    return {
      lines,
      drawing,
      views,
      solved,
      solve,
      layerSet,
      addLine,
      renameLine,
      setKind,
      removeLine,
      setMark,
      removeMark,
      removeVertex,
      save,
      restore,
      clear,
    }
  }),
)
