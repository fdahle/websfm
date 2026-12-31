// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'
import proj4 from 'proj4'
import { useImagesStore } from './useImagesStore.js'
import { usePosesStore } from './usePosesStore.js'
import { useProjectsStore } from './useProjectsStore.js'
import { useLog } from '../composables/useLog.js'
import * as opfs from '../utils/opfs.js'
import { projectRestoring } from './projectStores.js'
import { georefEvidenceKey } from '../core/sfm/georefEvidence.js'

describe('EXIF pose synchronization', () => {
  beforeEach(() => setActivePinia(createPinia()))

  function openTransientProject(crs = 'EPSG:32632') {
    const projects = useProjectsStore()
    projects.persistenceAvailable = false
    projects.projects = [{ id: 'project-1', name: 'test', sceneType: 'aerial', crs }]
    projects.currentProjectId = 'project-1'
    return projects
  }

  it('materializes EXIF GPS in the project CRS with altitude and accuracy', async () => {
    openTransientProject()
    const images = useImagesStore()
    const poses = usePosesStore()
    images.images = [
      {
        id: 'image-1',
        uuid: 'uuid-1',
        name: 'drone.jpg',
        meta: { gpsLat: 48, gpsLon: 9, gpsAlt: 120, gpsHorizontalAccuracy: 0.7 },
      },
    ]
    await vi.waitFor(() => expect(poses.poses).toHaveLength(1))
    expect(poses.poses[0]).toMatchObject({
      imageId: 'image-1',
      source: 'exif',
      enabled: true,
      z: 120,
      altitudeMeters: 120,
      accuracyX: 0.7,
      accuracyY: 0.7,
      accuracyZ: 20,
    })
    expect(poses.poses[0].x).toBeCloseTo(500000, 3)
  })

  it('materializes EXIF orientation and per-axis GNSS accuracies', async () => {
    openTransientProject()
    const images = useImagesStore()
    const poses = usePosesStore()
    images.images = [
      {
        id: 'image-1',
        uuid: 'uuid-1',
        name: 'drone.jpg',
        meta: {
          gpsLat: 48,
          gpsLon: 9,
          gpsAlt: 120,
          gpsAccuracyX: 0.02,
          gpsAccuracyY: 0.03,
          gpsAccuracyZ: 0.06,
          cameraOmega: 1,
          cameraPhi: 2,
          cameraKappa: 3,
          cameraAccuracyOmega: 0.2,
          cameraAccuracyPhi: 0.3,
          cameraAccuracyKappa: 0.4,
          cameraOrientationSource: 'xmp-gimbal',
        },
      },
    ]
    await vi.waitFor(() => expect(poses.poses).toHaveLength(1))
    expect(poses.poses[0]).toMatchObject({
      source: 'exif',
      accuracyZ: 0.06,
      accuracyOmega: 0.2,
      accuracyPhi: 0.3,
      accuracyKappa: 0.4,
      orientationSource: 'xmp-gimbal',
    })
    expect(poses.poses[0].omega).toBeCloseTo(1, 5)
    expect(poses.poses[0].phi).toBeCloseTo(2, 5)
    expect(poses.poses[0].kappa).toBeCloseTo(3, 5)
    expect(poses.poses[0].accuracyX).toBeCloseTo(0.02, 12)
    expect(poses.poses[0].accuracyY).toBeCloseTo(0.03, 12)
  })

  it('recomputes EXIF grid attitude and anisotropic accuracy after a CRS change', async () => {
    openTransientProject('EPSG:32632')
    const images = useImagesStore()
    const poses = usePosesStore()
    images.images = [
      {
        id: 'image-1',
        uuid: 'uuid-1',
        name: 'drone.jpg',
        meta: {
          gpsLat: 48,
          gpsLon: 12,
          gpsAlt: 120,
          gpsAccuracyX: 1,
          gpsAccuracyY: 4,
          gpsAccuracyZ: 2,
          cameraOmega: 0,
          cameraPhi: 0,
          cameraKappa: 0,
        },
      },
    ]
    await vi.waitFor(() => expect(poses.poses).toHaveLength(1))
    const firstKappa = poses.poses[0].kappa
    await poses.reprojectPoses('EPSG:32632', 'EPSG:32633')

    expect(poses.poses[0].kappa).not.toBeCloseTo(firstKappa, 2)
    expect(poses.poses[0]).toMatchObject({
      lon: 12,
      lat: 48,
      accuracyMetersEast: 1,
      accuracyMetersNorth: 4,
      accuracyMetersUp: 2,
      omegaEnu: 0,
      phiEnu: 0,
      kappaEnu: 0,
    })
  })

  it('reports a batch of EXIF positions once, after the import goes idle', async () => {
    openTransientProject('EPSG:4326')
    const images = useImagesStore()
    const poses = usePosesStore()
    const { entries } = useLog()
    const exifLines = () => entries.value.map((e) => e.message).filter((m) => m.startsWith('EXIF GPS'))
    const before = exifLines().length
    images.pendingWorkCount = 1 // an import is running
    // Metadata lands one image at a time, each triggering its own sync.
    for (let i = 0; i < 3; i++) {
      images.images = [
        ...images.images,
        {
          id: `image-${i}`,
          uuid: `uuid-${i}`,
          name: `drone-${i}.jpg`,
          meta: { gpsLat: 48 + i * 1e-4, gpsLon: 9, gpsAlt: 120 },
        },
      ]
      await vi.waitFor(() => expect(poses.poses).toHaveLength(i + 1))
    }
    expect(exifLines().length).toBe(before)
    images.pendingWorkCount = 0
    await vi.waitFor(() => expect(exifLines().length).toBe(before + 2))
    const lines = exifLines().slice(before)
    expect(lines[0]).toContain('3 camera positions added in EPSG:4326')
    expect(lines[1]).toContain('EPSG:4326 is geographic')
    expect(lines[1]).toContain('EPSG:32632')
  })

  it('warns once per import when the GPS heights are heights above take-off', async () => {
    openTransientProject('EPSG:32631')
    const images = useImagesStore()
    const poses = usePosesStore()
    const { entries } = useLog()
    const warned = () => entries.value.filter((e) => /above its take-off point/.test(e.message))
    const before = warned().length
    images.pendingWorkCount = 1
    images.images = [80, 90, 100].map((h, i) => ({
      id: `low-${i}`,
      uuid: `low-${i}`,
      name: `low-${i}.jpg`,
      meta: { gpsLat: 52 + i * 1e-4, gpsLon: 4, gpsAlt: h, altAboveTakeoff: h },
    }))
    await vi.waitFor(() => expect(poses.poses).toHaveLength(3))
    images.pendingWorkCount = 0
    await vi.waitFor(() => expect(warned()).toHaveLength(before + 1))
    expect(warned().at(-1)).toMatchObject({ level: 'warn' })
    expect(warned().at(-1).message).toContain('3 photos (median 90.0 m)')
  })

  it('an EXIF pose synced again keeps the angle accuracies a reopened project gives it', async () => {
    // The georeference's evidence includes the poses: a pose that differs after a reopen
    // (null here, the default on load) retired every pose-fitted georeference.
    openTransientProject()
    const images = useImagesStore()
    const poses = usePosesStore()
    const photo = (n) => ({
      id: `image-${n}`,
      uuid: `uuid-${n}`,
      name: `p${n}.jpg`,
      meta: { gpsLat: 48, gpsLon: 9 + n * 1e-4, gpsAlt: 120 },
    })
    images.images = [photo(1)]
    await vi.waitFor(() => expect(poses.poses).toHaveLength(1))
    // Every write is seen (the georeference's check runs synchronously): not even for a
    // moment may a pose hold a null angle accuracy.
    let sawNull = false
    watch(
      () => poses.poses.map((p) => [p.accuracyOmega, p.accuracyPhi, p.accuracyKappa]),
      (v) => (sawNull ||= v.flat().some((x) => x == null)),
      { flush: 'sync' },
    )
    images.images = [photo(1), photo(2)] // the sync runs again over the first photo
    await vi.waitFor(() => expect(poses.poses).toHaveLength(2))
    expect(sawNull).toBe(false)
    for (const p of poses.poses) {
      expect([p.accuracyOmega, p.accuracyPhi, p.accuracyKappa]).toEqual([p.accAngle, p.accAngle, p.accAngle])
      expect(p.accAngle).toBeGreaterThan(0)
    }
  })

  it('gives every pose its own id, kept through a re-import and a CRS change', async () => {
    openTransientProject()
    const poses = usePosesStore()
    await poses.addPoses(
      [
        { imageName: 'a.jpg', x: 500000, y: 5316000 },
        { imageName: 'b.jpg', x: 500010, y: 5316000 },
      ],
      'EPSG:32632',
    )
    const [a, b] = poses.poses.map((p) => p.id)
    expect(a).toBeTruthy()
    expect(a).not.toBe(b)
    await poses.addPoses([{ imageName: 'a.jpg', x: 500001, y: 5316001 }], 'EPSG:32632') // re-import updates in place
    await poses.reprojectPoses('EPSG:32632', 'EPSG:4326')
    expect(poses.poses.map((p) => p.id)).toEqual([a, b])
  })

  it('updates in place on a re-import whose names differ from the photos only by extension or case', async () => {
    // A linked pose takes its photo's own name; the next import of the same file still
    // keys the row on the name as written ("DRONE"). Matched by the photo it resolves to,
    // it replaces the pose — a second copy would count that position twice in the solve.
    openTransientProject()
    const images = useImagesStore()
    images.images = [{ id: 'image-1', uuid: 'uuid-1', name: 'drone.jpg', meta: {} }]
    const poses = usePosesStore()
    await poses.addPoses([{ imageName: 'DRONE', x: 500100, y: 5316400, z: 125 }], 'EPSG:32632')
    // Any change to the photo list relinks the poses (so does reopening the project).
    images.images = [...images.images, { id: 'image-2', uuid: 'uuid-2', name: 'other.jpg', meta: {} }]
    await vi.waitFor(() => expect(poses.poses[0]?.imageName).toBe('drone.jpg'))
    const id = poses.poses[0].id
    await poses.addPoses([{ imageName: 'DRONE', x: 500101, y: 5316401, z: 126, accuracyZ: 0.02 }], 'EPSG:32632')
    expect(poses.poses).toHaveLength(1)
    expect(poses.poses[0]).toMatchObject({ id, imageId: 'image-1', x: 500101, z: 126, accuracyZ: 0.02 })
  })

  it('lets an imported pose override EXIF for the same image', async () => {
    openTransientProject()
    const images = useImagesStore()
    images.images = [
      {
        id: 'image-1',
        uuid: 'uuid-1',
        name: 'drone.jpg',
        meta: { gpsLat: 48, gpsLon: 9, gpsAlt: 120 },
      },
    ]
    const poses = usePosesStore()
    await poses.addPoses([{ imageName: 'drone.jpg', x: 500100, y: 5316400, z: 125 }], 'EPSG:32632')
    await poses.syncExifPoses()

    expect(poses.poses).toHaveLength(1)
    expect(poses.poses[0]).toMatchObject({ source: 'imported', x: 500100, z: 125 })
  })

  it('preserves per-axis imported position and orientation accuracies', async () => {
    openTransientProject()
    const poses = usePosesStore()
    await poses.addPoses(
      [
        {
          imageName: 'survey.jpg',
          x: 500100,
          y: 5316400,
          z: 125,
          omega: 1,
          phi: 2,
          kappa: 3,
          accuracyX: 0.02,
          accuracyY: 0.03,
          accuracyZ: 0.08,
          accuracyOmega: 0.1,
          accuracyPhi: 0.2,
          accuracyKappa: 0.4,
        },
      ],
      'EPSG:32632',
    )

    expect(poses.poses[0]).toMatchObject({
      accuracyX: 0.02,
      accuracyY: 0.03,
      accuracyZ: 0.08,
      accuracyOmega: 0.1,
      accuracyPhi: 0.2,
      accuracyKappa: 0.4,
    })
  })

  it('expands legacy scalar accuracies as per-axis fallbacks', async () => {
    openTransientProject()
    const poses = usePosesStore()
    await poses.addPoses(
      [
        {
          imageName: 'legacy.jpg',
          x: 500100,
          y: 5316400,
          z: 125,
          accXYZ: 0.5,
          accAngle: 1.5,
        },
      ],
      'EPSG:32632',
    )

    expect(poses.poses[0]).toMatchObject({
      accuracyX: 0.5,
      accuracyY: 0.5,
      accuracyZ: 0.5,
      accuracyOmega: 1.5,
      accuracyPhi: 1.5,
      accuracyKappa: 1.5,
    })
  })
})

// A georeference is kept for the exact poses it was fitted on, so a project whose photos
// did not change has to give the same numbers after a reload or in another browser.
describe('reopening a project with EXIF poses after a CRS change', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  const FEET = 'EPSG:3734'
  beforeAll(() => {
    proj4.defs(
      FEET,
      '+proj=lcc +lat_1=41.7 +lat_2=40.43333333333333 +lat_0=39.66666666666666 +lon_0=-82.5 ' +
        '+x_0=600000 +y_0=0 +datum=NAD83 +units=us-ft +no_defs',
    )
  })

  const photos = () =>
    [
      { gpsLat: 41.30382155555555, gpsLon: -81.75046644444444, gpsAlt: 346.315, gpsHorizontalAccuracy: 1.442 },
      { gpsLat: 41.30419086111111, gpsLon: -81.75048794444444, gpsAlt: 344.956, gpsHorizontalAccuracy: 1.438 },
      { gpsLat: 41.304789944444444, gpsLon: -81.75332866666666, gpsAlt: 347.083, gpsHorizontalAccuracy: 1.558 },
      { gpsLat: 41.305, gpsLon: -81.7541, gpsAlt: 346.2, cameraOmega: 1, cameraPhi: 2, cameraKappa: 30 },
    ].map((meta, i) => ({ id: `image-${i}`, uuid: `uuid-${i}`, name: `p${i}.jpg`, meta }))

  // The poses of a project that was made in EPSG:4326 and changed to `crs`, as saved.
  async function savedAfterChange(crs) {
    const projects = useProjectsStore()
    projects.persistenceAvailable = true
    projects.projects = [{ id: 'project-1', name: 'test', sceneType: 'aerial', crs: 'EPSG:4326' }]
    projects.currentProjectId = 'project-1'
    let saved = null
    const save = vi.spyOn(opfs, 'savePoses').mockImplementation(async (_pid, doc) => {
      saved = JSON.stringify(doc)
    })
    useImagesStore().images = photos()
    const poses = usePosesStore()
    await vi.waitFor(() => expect(poses.poses).toHaveLength(4))
    projects.projects[0].crs = crs
    await poses.reprojectPoses('EPSG:4326', crs)
    await vi.waitFor(() => expect(JSON.parse(saved).crs).toBe(crs))
    return { poses, save, saved: JSON.parse(saved) }
  }

  // `by`: metres the saved easting is off what this browser computes now.
  it.each([
    { name: 'in metres', crs: 'EPSG:32617', kept: true },
    { name: 'in feet', crs: FEET, kept: true },
    { name: 'by a browser that rounds the projection differently', crs: 'EPSG:32617', by: 2e-9, kept: true },
    { name: 'before a datum grid moved the position', crs: 'EPSG:32617', by: 0.02, kept: false },
  ])('saved $name: the poses are kept: $kept', async ({ crs, by = 0, kept }) => {
    const { poses, save, saved } = await savedAfterChange(crs)
    for (const p of saved.poses) p.x += by
    const key = (list) => georefEvidenceKey({ poses: list })
    const before = key(saved.poses)
    save.mockClear()
    vi.spyOn(opfs, 'loadPoses').mockResolvedValue(structuredClone(saved))
    let changed = false
    await poses.restore({ projectId: 'project-1', projectData: { crs } })
    watch(
      () => key(poses.poses),
      () => (changed = true),
      { flush: 'sync' },
    )
    // A photo whose metadata is read again gives the same record.
    useImagesStore().images = photos()
    await poses.syncExifPoses()
    expect(key(poses.poses) === before).toBe(kept)
    expect(changed).toBe(false)
    // Nothing to write: the project does not count as changed since it was saved.
    expect(save.mock.calls.length === 0).toBe(kept)
  })
})

describe('reopening a project with imported poses', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  // The image list appears at once on an open, and the EXIF sync follows it after a
  // short debounce. Reading poses.json can take longer while a large project loads its
  // photos and matches: a sync then saw no poses, added EXIF ones and saved them over
  // the file not yet read, and the imported poses were gone if the read landed after.
  it('holds the EXIF sync from the start of an open, before the pose restore has begun', async () => {
    const projects = useProjectsStore()
    projects.persistenceAvailable = true
    projects.projects = [{ id: 'project-1', name: 'test', sceneType: 'aerial', crs: 'EPSG:4326' }]
    projects.currentProjectId = 'project-1'
    const saves = []
    vi.spyOn(opfs, 'savePoses').mockImplementation(async (_pid, doc) => {
      saves.push(JSON.parse(JSON.stringify(doc)))
    })
    vi.spyOn(opfs, 'loadPoses').mockResolvedValue({
      crs: 'EPSG:4326',
      poses: [
        { id: 'p-1', imageId: 'image-1', imageName: 'a.jpg', source: 'imported', x: 9, y: 48, z: 100.5, enabled: true },
      ],
    })
    const images = useImagesStore()
    const poses = usePosesStore()
    // The project stores' restore has been asked for (it queues behind an earlier one),
    // and the photos appear, past the sync's debounce.
    projectRestoring.value = true
    try {
      images.images = [{ id: 'image-1', uuid: 'uuid-1', name: 'a.jpg', meta: { gpsLat: 48, gpsLon: 9, gpsAlt: 120 } }]
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(saves).toEqual([])
      expect(poses.poses).toEqual([])
      // Then the pose restore runs: the imported pose stays, and the sync follows it.
      await poses.restore({ projectId: 'project-1', projectData: { crs: 'EPSG:4326' } })
      expect(poses.poses).toHaveLength(1)
      expect(poses.poses[0]).toMatchObject({ source: 'imported', z: 100.5 })
    } finally {
      projectRestoring.value = false
    }
  })

  // An open restores the photos and the poses side by side (useProjectLifecycle ▸
  // openProject). If the poses landed first and saw no photos, the EXIF sync dropped
  // every camera position as belonging to a removed photo, saved that, and made them
  // again from the photos' GPS, switched on.
  it('keeps a camera position switched off when the photos restore alongside the poses', async () => {
    const projects = useProjectsStore()
    projects.persistenceAvailable = true
    projects.projects = [{ id: 'project-1', name: 'test', sceneType: 'aerial', crs: 'EPSG:4326' }]
    projects.currentProjectId = 'project-1'
    const saves = []
    vi.spyOn(opfs, 'savePoses').mockImplementation(async (_pid, doc) => {
      saves.push(JSON.parse(JSON.stringify(doc)))
    })
    vi.spyOn(opfs, 'loadPoses').mockResolvedValue({
      crs: 'EPSG:4326',
      poses: [
        { id: 'p-1', imageId: 'image-1', imageName: 'a.jpg', source: 'exif', x: 9, y: 48, z: 120, enabled: false },
      ],
    })
    // The photos' storage answers slowly, as a large project's does.
    let finishListing
    vi.spyOn(opfs, 'listKeypointFiles').mockReturnValue(new Promise((resolve) => (finishListing = resolve)))
    vi.spyOn(opfs, 'writeImageIndex').mockResolvedValue()
    vi.spyOn(opfs, 'projectSubDirs').mockResolvedValue(null)
    vi.spyOn(opfs, 'loadImageBlob').mockResolvedValue(new Blob(['pixels'], { type: 'image/jpeg' }))
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:restored-image')
    const images = useImagesStore()
    const poses = usePosesStore()

    projectRestoring.value = true
    try {
      const imagesDone = images.restoreImages(
        [
          {
            id: 'image-1',
            uuid: 'uuid-1',
            name: 'a.jpg',
            meta: { gpsLat: 48, gpsLon: 9, gpsAlt: 120 },
            kpStatus: 'done',
          },
        ],
        'project-1',
      )
      await poses.restore({ projectId: 'project-1', projectData: { crs: 'EPSG:4326' } })
      finishListing(new Set(['uuid-1']))
      await imagesDone
    } finally {
      projectRestoring.value = false
    }
    // Past the EXIF sync's debounce.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(poses.poses).toHaveLength(1)
    expect(poses.poses[0]).toMatchObject({ id: 'p-1', source: 'exif', enabled: false })
    expect(saves.filter((doc) => doc.poses.length === 0)).toEqual([])
  })

  it('writes nothing to poses.json before the restore has read it, and keeps the imported pose', async () => {
    const projects = useProjectsStore()
    projects.persistenceAvailable = true
    projects.projects = [{ id: 'project-1', name: 'test', sceneType: 'aerial', crs: 'EPSG:4326' }]
    projects.currentProjectId = 'project-1'
    let finishRead
    const read = new Promise((resolve) => (finishRead = resolve))
    vi.spyOn(opfs, 'loadPoses').mockReturnValue(read)
    const saves = []
    vi.spyOn(opfs, 'savePoses').mockImplementation(async (_pid, doc) => {
      saves.push(JSON.parse(JSON.stringify(doc)))
    })
    const images = useImagesStore()
    const poses = usePosesStore()
    const restoring = poses.restore({ projectId: 'project-1', projectData: { crs: 'EPSG:4326' } })
    images.images = [
      { id: 'image-1', uuid: 'uuid-1', name: 'a.jpg', meta: { gpsLat: 48, gpsLon: 9, gpsAlt: 120 } },
      { id: 'image-2', uuid: 'uuid-2', name: 'b.jpg', meta: { gpsLat: 48.001, gpsLon: 9, gpsAlt: 120 } },
    ]
    // Past the EXIF sync's debounce, with poses.json still being read.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(saves).toEqual([])

    // The file holds an imported (RTK) pose for a.jpg.
    finishRead({
      crs: 'EPSG:4326',
      poses: [
        {
          id: 'p-1',
          imageId: 'image-1',
          imageName: 'a.jpg',
          source: 'imported',
          x: 9.00001,
          y: 48.00001,
          z: 100.5,
          enabled: true,
        },
      ],
    })
    await restoring
    await vi.waitFor(() => expect(poses.poses).toHaveLength(2))
    const a = poses.poses.find((p) => p.imageId === 'image-1')
    expect(a).toMatchObject({ source: 'imported', z: 100.5 })
    expect(poses.poses.find((p) => p.imageId === 'image-2')).toMatchObject({ source: 'exif' })
    await vi.waitFor(() => expect(saves.length).toBeGreaterThan(0))
    expect(saves.at(-1).poses.find((p) => p.imageId === 'image-1')).toMatchObject({ source: 'imported', z: 100.5 })
  })
})
