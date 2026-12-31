// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useGcpsStore } from './useGcpsStore.js'
import { useImagesStore } from './useImagesStore.js'
import { useProjectsStore } from './useProjectsStore.js'
import { parseOdmGcp } from '../core/io/odmGcp.js'

// A mark whose photo name fits more than one photo waits for the user's choice.
beforeEach(() => {
  setActivePinia(createPinia())
  const projects = useProjectsStore()
  projects.persistenceAvailable = false
  projects.projects = [{ id: 'p', name: 'p', crs: 'EPSG:32617' }]
  projects.currentProjectId = 'p'
})

const north = { id: 'n', name: 'DJI_0001.JPG' }
const south = { id: 's', name: 'DJI_0001 (2).JPG', sourceName: 'DJI_0001.JPG' }
const other = { id: 'o', name: 'DJI_0002.JPG' }

async function setup(photos) {
  const images = useImagesStore()
  const store = useGcpsStore()
  const show = async (list) => {
    images.images = list.map((p) => ({ ...p }))
    await nextTick()
  }
  await show(photos)
  const read = (text, settings = { fileNames: true }) =>
    store.addGcps(parseOdmGcp(`EPSG:32617\n${text}`).gcps, 'EPSG:32617', {}, settings)
  const links = () => store.gcps.map((g) => [g.name, g.observations.map((o) => o.imageId)])
  return { store, show, read, links }
}

it('does not assign a mark to one of two namesakes, and keeps the choice', async () => {
  const { store, show, read, links } = await setup([north, south, other])
  await read('1 2 3 10 20 DJI_0001.JPG P\n1 2 3 30 40 DJI_0002.JPG P\n')
  expect(links()).toEqual([['P', ['o']]])
  expect(store.pendingMarks.map((m) => [m.imageName, m.candidates.map((c) => c.image.id)])).toEqual([
    ['DJI_0001.JPG', ['n', 's']],
  ])

  // Reading the file again adds nothing.
  await read('1 2 3 10 20 DJI_0001.JPG P\n')
  expect(store.pendingMarks).toHaveLength(1)

  const { gcpId, id } = store.pendingMarks[0]
  expect(store.resolvePendingMark(gcpId, id, 's')).toBe(true)
  expect(store.pendingMarks).toEqual([])
  await show([north, south, other, { id: 'x', name: 'new.jpg' }])
  await read('1 2 3 10 20 DJI_0001.JPG P\n')
  expect(links()).toEqual([['P', ['o', 's']]])
  expect(store.pendingMarks).toEqual([])

  // The chosen photo goes: its namesake does not take the mark.
  await show([north, other])
  expect(links()).toEqual([['P', ['o']]])
  expect(store.pendingMarks).toHaveLength(1)
})

it('takes back a link made while only the first namesake had arrived', async () => {
  const { store, show, read, links } = await setup([])
  await read('1 2 3 10 20 DJI_0001.JPG P\n')
  await show([north])
  expect(links()).toEqual([['P', ['n']]])
  await show([north, south])
  expect(links()).toEqual([['P', []]])
  expect(store.pendingMarks).toHaveLength(1)
})

it('keeps a link to a photo a namesake joins later, and does not move it there', async () => {
  const { store, show, read, links } = await setup([north, other])
  await read('1 2 3 10 20 DJI_0001.JPG P\n')
  await show([north, south])
  expect(links()).toEqual([['P', ['n']]])
  await show([south])
  expect(links()).toEqual([['P', []]])
  expect(store.pendingMarks).toHaveLength(1)
})

it('trusts the photo a caller names, and reads other names as project labels', async () => {
  const { store, links } = await setup([north, south])
  const raw = { name: 'P', x: 1, y: 2, z: 3 }
  await store.addGcps([{ ...raw, observations: [{ imageName: 'DJI_0001.JPG', px: 1, py: 1 }] }], 'EPSG:32617')
  await store.addGcps(
    [{ ...raw, name: 'Q', observations: [{ imageId: 's', imageName: south.name, px: 1, py: 1 }] }],
    'EPSG:32617',
  )
  expect(links()).toEqual([
    ['P', ['n']],
    ['Q', ['s']],
  ])
})

it('finds a nameless point by its place, not by the name it was given', async () => {
  const { store, read } = await setup([north, other])
  await read('1 2 3 10 20 DJI_0001.JPG\n')
  await read('7 8 9 10 20 DJI_0002.JPG\n')
  await read('7 8 9 30 40 DJI_0001.JPG\n')
  expect(store.gcps.map((g) => [g.name, g.x, g.observations.length])).toEqual([
    ['GCP-1', 1, 1],
    ['GCP-2', 7, 2],
  ])
})

it('finds a waiting mark by its pixel, and takes the ones of another project', async () => {
  const { store, read, links } = await setup([north, south])
  await read('1 2 3 10 20 DJI_0001.JPG P\n1 2 3 30 40 DJI_0001.JPG P\n')
  const id = store.gcps[0].id
  expect(store.findPendingMark(id)).toBe(null) // two wait: which one is not said
  expect(store.findPendingMark(id, 30, 40)).toMatchObject({ px: 30, py: 40 })
  expect(store.findPendingMark(id, 99, 40)).toBe(null)
  store.resolvePendingMark(id, store.findPendingMark(id, 30, 40).id, 's')
  expect(links()).toEqual([['P', ['s']]])
  expect(store.findPendingMark(id)).toMatchObject({ px: 10, py: 20 })

  store.addPendingMarks('P', [
    { id: 'x', imageName: 'DJI_0001.JPG', sourceName: 'DJI_0001.JPG', px: 10, py: 20 }, // waits here already
    { id: 'y', imageName: 'DJI_0001.JPG', sourceName: 'DJI_0001.JPG', px: 50, py: 60 },
  ])
  expect(store.pendingMarks.map((m) => m.px)).toEqual([10, 50])
})
