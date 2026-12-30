// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { createScriptProject } from './scriptProject.js'

// The app as far as a script's project calls see it.
function app({
  createFails = false,
  exportLines = [{ source: 'Export', level: 'success', message: 'Exported' }],
} = {}) {
  const calls = []
  const state = {
    currentProjectId: ref(null),
    images: ref([]),
    clouds: ref([]),
    dem: ref(null),
    ortho: ref(null),
    running: false,
    suggestion: { code: 'EPSG:32632' },
  }
  const project = createScriptProject({
    ...state,
    busy: () => state.running,
    createProject: async (p) => {
      calls.push(['create', p])
      if (!createFails) state.currentProjectId.value = `id${calls.length}`
    },
    addImages: async (files) => {
      for (const f of files)
        state.images.value.push({ name: f.name, sourceBytes: f.size, size: f.size, file: f, meta: {} })
    },
    suggestCrs: () => state.suggestion,
    setCrs: async (crs) => calls.push(['crs', crs]),
    runExport: async (kind, settings, id) => calls.push(['export', kind, settings.format, id]),
    tapLog: () => () => exportLines,
  })
  return { ...state, state, calls, project }
}
const photos = (...names) => names.map((n) => new File([n], n, { type: 'image/jpeg' }))

describe('window.websfm: a project from photos to files', () => {
  it('takes the coordinate system of the first photos, once, unless one was given', async () => {
    const { project, calls } = app()
    expect(await project.newProject({ name: ' Flight ' })).toMatchObject({ ok: true })
    expect(calls[0]).toEqual(['create', { name: 'Flight', sceneType: 'aerial', crs: 'EPSG:4326' }])
    expect(await project.addPhotos(photos('a.jpg'))).toMatchObject({ added: 1, photos: 1, crs: 'EPSG:32632' })
    expect(await project.addPhotos(photos('b.jpg'))).toMatchObject({ added: 1, photos: 2, crs: null })

    await project.newProject({ crs: 'EPSG:25832' })
    expect((await project.addPhotos(photos('c.jpg'))).crs).toBeNull()
    expect(calls.filter((c) => c[0] === 'crs')).toEqual([['crs', 'EPSG:32632']])
  })

  it('gives an object no coordinate system', async () => {
    const { project, calls } = app()
    await project.newProject({ type: 'object' })
    expect(calls[0][1].crs).toBeNull()
    expect((await project.addPhotos(photos('a.jpg'))).crs).toBeNull()
  })

  it('exports the newest cloud or mesh, and the main raster', async () => {
    const { project, calls, state } = app()
    state.clouds.value = [
      { id: 's', kind: 'sparse' },
      { id: 'd1', kind: 'dense' },
      { id: 'd2', kind: 'dense' },
    ]
    state.dem.value = { id: 'r' }
    expect(await project.exportResult('cloud', { format: 'laz' })).toEqual({ ok: true, message: 'Exported' })
    expect(await project.exportResult('dem')).toMatchObject({ ok: true })
    expect(calls).toEqual([
      ['export', 'cloud', 'laz', 'd2'],
      ['export', 'dem', 'geotiff', null],
    ])
    expect(await project.exportResult('mesh')).toEqual({ ok: false, reason: 'There is no mesh' })
    expect(await project.exportResult('ortho')).toEqual({ ok: false, reason: 'There is no orthophoto' })
  })

  it('says that nothing was written, and why', async () => {
    const sparse = [{ id: 's', kind: 'sparse' }]
    const failing = app({ exportLines: [{ source: 'Export', level: 'error', message: 'Export failed: no space' }] })
    failing.state.clouds.value = sparse
    expect(await failing.project.exportResult('poses')).toEqual({ ok: false, reason: 'Export failed: no space' })
    const silent = app({ exportLines: [{ source: 'Export', level: 'warn', message: 'No registered cameras' }] })
    silent.state.clouds.value = sparse
    expect(await silent.project.exportResult('poses')).toEqual({ ok: false, reason: 'No registered cameras' })
  })

  it('refuses while a run holds the app, without a project, and what is not a file', async () => {
    const { project, state } = app()
    expect((await project.addPhotos(photos('a.jpg'))).reason).toMatch(/No project/)
    expect((await app({ createFails: true }).project.newProject()).ok).toBe(false)
    expect((await project.newProject({ type: 'indoor' })).reason).toMatch(/aerial or object/)
    expect((await project.newProject({ crs: 'utm' })).reason).toMatch(/EPSG/)
    await project.newProject()
    expect((await project.addPhotos(['a.jpg'])).reason).toMatch(/File objects/)
    state.running = true
    for (const r of [project.newProject(), project.addPhotos(photos('a.jpg')), project.exportResult('dem')])
      expect((await r).reason).toMatch(/Another run/)
  })
})
