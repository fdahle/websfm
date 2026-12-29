import { test, expect } from './fixtures.js'

// The app and the websfm-core package (packages/websfm-core/) run the same algorithms, but
// each puts the steps together itself: the stores here, the package's src/ there. This test
// runs the same drawn photos through both, stage by stage, and compares what comes out, so a
// step, setting or unit that only one of them has shows up. That the package's build gives
// what its sources do is `npm run test:core`'s part.

test.describe.configure({ mode: 'parallel' })

const UTM = 'EPSG:32632'
// The drawn ground is 3 m under the cameras: at this scale the flight is 120 m high, too low for
// the air's refraction, which only the app corrects (the package's README says so).
const GROUND = { scale: 40, at: [412000, 5300000, 200] }

/** Draws the scene in the page, imports it into a new project of the app and keeps it at `window.scene`. */
async function setUp(page, { scene, type, lensKnown }) {
  await page.goto('/')
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(
    async ({ scene, type, lensKnown, crs }) => {
      const room = await import('/packages/websfm-core/test/room.js')
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const { useSensorsStore } = await import('/src/stores/useSensorsStore.js')
      const projects = useProjectsStore()
      const project = await projects.createProject('Parity', type, crs)
      const id = project?.id ?? projects.projects.at(-1).id
      if (projects.currentProjectId !== id) await projects.openProject(id)

      const photos = (scene === 'room' ? room.drawRoom(6) : room.drawGround()).map((p) => ({ ...p, id: `${p.id}.png` }))
      const files = []
      for (const { id, data, width, height } of photos) {
        const canvas = new OffscreenCanvas(width, height)
        canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0)
        files.push(new File([await canvas.convertToBlob({ type: 'image/png' })], id, { type: 'image/png' }))
      }
      await useImagesStore().addImages(files)
      const sensors = useSensorsStore()
      const lens = lensKnown ? { focal: room.ROOM.focal, ...room.ROOM.lens } : null
      if (lens)
        for (const s of sensors.sensors) {
          sensors.updateSensor(s.id, 'focalUnit', 'px')
          sensors.updateSensor(s.id, 'distortionModel', 'brown')
          for (const [k, v] of Object.entries(lens)) sensors.updateSensor(s.id, k, v)
        }
      const { focal, ...terms } = lens ?? {}
      window.scene = { photos, camera: lens ? { focal, lens: { model: 'brown', ...terms } } : undefined }
    },
    { scene, type, lensKnown, crs: UTM },
  )
}

/** One operation of the app, as a script runs it (window.websfm), at the dialog's defaults. */
async function run(page, id, input = {}) {
  const r = await page.evaluate(([id, input]) => window.websfm.run(id, input), [id, input])
  expect(r, `${id}: ${JSON.stringify(r)}`).toMatchObject({ ok: true })
}

/** Features and matches from both. → what differs, and how much there was to compare. */
async function compareMatching(page, detect) {
  await run(page, 'run_detect', detect)
  await run(page, 'run_match', { strategy: 'exhaustive' })
  return page.evaluate(async (detect) => {
    const core = await import('/packages/websfm-core/src/index.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const { useMatchesStore } = await import('/src/stores/useMatchesStore.js')
    const { packMatchPairs } = await import('/src/core/sfm/matchCodec.js')
    const { loadDescriptors } = await import('/src/utils/opfs.js')
    const imagesStore = useImagesStore(),
      matches = useMatchesStore()
    const { photos, camera } = window.scene
    const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i])
    const differ = []

    const images = []
    let keypoints = 0
    for (const p of photos) {
      const features = await core.detect(p, detect)
      images.push({ id: p.id, name: p.id, features, camera })
      keypoints += features.count
      const im = imagesStore.images.find((i) => i.name === p.id)
      const kps = await imagesStore.readKeypoints(im)
      const descriptors = (await loadDescriptors(useProjectsStore().currentProjectId, im.uuid)) ?? im.descriptors
      if (!same(kps.data, features.keypoints)) differ.push(`${p.id}: keypoints ${kps.length} / ${features.count}`)
      if (!same(kps.rgb, features.colors)) differ.push(`${p.id}: colours`)
      if (!same(descriptors, features.descriptors)) differ.push(`${p.id}: descriptors`)
      if (im.detectScale !== features.detectScale) differ.push(`${p.id}: detectScale`)
    }

    const pairs = []
    let matched = 0
    const nameOf = new Map(imagesStore.images.map((i) => [i.uuid, i.name]))
    const byNames = new Map(
      [...matches.matchStore.values()].map((e) => [[nameOf.get(e.idA), nameOf.get(e.idB)].sort().join(' '), e]),
    )
    for (const { a, b } of core.selectPairs(images)) {
      const [A, B] = [a, b].map((id) => images.find((im) => im.id === id))
      const pair = { a, b, ...(await core.match(A.features, B.features, { cameraA: camera, cameraB: camera })) }
      pairs.push(pair)
      const e = byNames.get([a, b].sort().join(' '))
      const status = !e?.nMatches ? 'rejected' : e.weak ? 'weak' : 'accepted'
      if (status !== pair.status) {
        differ.push(`${a}, ${b}: ${status} / ${pair.status}`)
        continue
      }
      if (status === 'rejected') continue
      // The app keeps a pair by its photos' ids; the package in the order given.
      const swapped = nameOf.get(e.idA) !== a
      const found = packMatchPairs(await matches.readPairMatches(matches.pairId(e.idA, e.idB)))
      const inOrder = swapped ? found.map((_, i, all) => all[i ^ 1]) : found
      matched += pair.matches.length / 2
      if (!same(inOrder, pair.matches))
        differ.push(`${a}, ${b}: matches ${found.length / 2} / ${pair.matches.length / 2}`)
      const F = pair.F.map((row, r) => row.map((v, c) => (swapped ? pair.F[c][r] : v)))
      const size = Math.max(...F.flat().map(Math.abs))
      if (e.F.flat().some((v, i) => Math.abs(v - F.flat()[i]) > 1e-9 * size)) differ.push(`${a}, ${b}: F`)
    }
    Object.assign(window.scene, { images, pairs })
    return { differ, keypoints, pairs: pairs.length, matched }
  }, detect)
}

/**
 * The model from both, the app's from `run_sparse` on its project, the package's from
 * window.scene with `survey` ({ positions, gcps }, EPSG:32632). → how far they are apart, in
 * pixels, metres or as a share, and what there was to compare.
 */
async function compareModels(page, survey = null) {
  await run(page, 'run_sparse')
  return page.evaluate(
    async ({ survey, crs }) => {
      const core = await import('/packages/websfm-core/src/index.js')
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      const { fitSimilarity, applySimilarity } = await import('/src/core/products/georef.js')
      const { distortPixel } = await import('/src/core/sfm/distortion.js')
      const { ensureProjection, transform } = await import('/src/core/crs.js')
      await ensureProjection(crs)
      const s = useReconstructionStore()
      const { images, pairs } = window.scene
      const own = await core.reconstruct({
        images: images.map((im) => ({ ...im, position: survey?.positions?.[im.id] })),
        pairs,
        scene: useProjectsStore().currentSceneType,
        ...(survey
          ? {
              gcps: survey.gcps ?? [],
              crs: {
                epsg: 32632,
                toLonLat: (p) => transform(p, crs, 'EPSG:4326'),
                fromLonLat: (p) => transform(p, 'EPSG:4326', crs),
              },
            }
          : {}),
      })
      if (survey) await s.georeference()

      const cloud = s.clouds.find((c) => c.id === s.mainSparseId)
      const app = useImagesStore()
        .images.filter((im) => cloud.cameras.has(im.uuid))
        .map((im) => {
          const c = cloud.cameras.get(im.uuid)
          const center = [0, 1, 2].map((j) => -(c.R[0][j] * c.t[0] + c.R[1][j] * c.t[1] + c.R[2][j] * c.t[2]))
          return { id: im.name, R: c.R, center, K: c.K, dist: s.frameModelFor(im).dist }
        })
        .sort((a, b) => (a.id < b.id ? -1 : 1))
      const ours = [...own.cameras].sort((a, b) => (a.id < b.id ? -1 : 1))
      const placed = { app: app.map((c) => c.id), core: ours.map((c) => c.id) }
      if (placed.app.join() !== placed.core.join()) return { placed }

      const max = (list) => list.reduce((m, v) => Math.max(m, v), 0)
      const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
      // The app turns a model upright, so the two may lie differently: fitted onto each other.
      const fit = fitSimilarity(app.map((c, i) => ({ src: c.center, dst: ours[i].center })))
      const extent = max(ours.map((c) => far(c.center, ours[0].center)))
      const turned = (c) => c.R.map((r) => fit.R.map((q) => q[0] * r[0] + q[1] * r[1] + q[2] * r[2]))
      const { width, height } = own.cameras[0]
      // Where each camera's lens puts the corners and the edges' middles of the picture.
      const seen = (K, dist) =>
        [0, 0.5, 1].flatMap((u) =>
          [0, 0.5, 1].flatMap((v) => {
            const x = (u - 0.5) * (width / 560),
              y = (v - 0.5) * (height / 560)
            const p = { x: K.fx * x + K.cx, y: K.fy * y + K.cy }
            const d = dist ? distortPixel(p.x, p.y, K, dist) : p
            return [d.x, d.y]
          }),
        )
      const out = {
        placed,
        points: { app: cloud.points.length, core: own.points.count },
        observations: { app: cloud.points.viewTotal, core: own.points.observations.camera.length },
        centers: max(app.map((c, i) => far(applySimilarity(fit, c.center), ours[i].center))) / extent,
        rotations: max(app.map((c, i) => far(turned(c).flat(), ours[i].R.flat()))),
        lensPx: max(
          app.map((c, i) =>
            far(
              seen(c.K, c.dist),
              seen(ours[i].K, ours[i].lens && { ...ours[i].lens, fisheye: ours[i].lens.model === 'fisheye' }),
            ),
          ),
        ),
      }
      if (!survey) return out
      const world = core.toWorld(own.georeference, Float64Array.from(ours.flatMap((c) => c.center)))
      const inWorld = ours.map((_, i) => [...world.subarray(3 * i, 3 * i + 3)])
      out.georeference = {
        app: { method: s.georef.method, count: s.georef.count },
        core: {
          method: own.georeference.from === 'positions' ? 'poses' : own.georeference.from,
          count: own.georeference.count,
        },
        rms: Math.abs(s.georef.rms - own.georeference.rms),
        metres: max(app.map((c, i) => far(applySimilarity(s.georef.sim, c.center), inWorld[i]))),
      }
      out.offTruth = max(ours.map((c, i) => far(inWorld[i], survey.truth[c.id])))
      return out
    },
    { survey, crs: UTM },
  )
}

// Both run the same code on the same numbers, so the results agree to the rounding of a double.
function expectSameModel(r) {
  expect(r.placed.core).toEqual(r.placed.app)
  expect(r.points.core).toBe(r.points.app)
  expect(r.observations.core).toBe(r.observations.app)
  expect(r.centers).toBeLessThan(1e-9)
  expect(r.rotations).toBeLessThan(1e-9)
  expect(r.lensPx).toBeLessThan(1e-6)
}

function expectSameGeoreference(r, method, count) {
  expect(r.georeference.app).toEqual({ method, count })
  expect(r.georeference.core).toEqual({ method, count })
  expect(r.georeference.rms).toBeLessThan(1e-6)
  expect(r.georeference.metres).toBeLessThan(1e-5)
}

test('photos alone: the app and websfm-core give the same model', async ({ page }) => {
  test.setTimeout(180_000)
  await setUp(page, { scene: 'room', type: 'object', lensKnown: false })
  const m = await compareMatching(page, { maxKeypoints: 1500 })
  expect(m.differ).toEqual([])
  expect(m.matched).toBeGreaterThan(3000)
  const r = await compareModels(page)
  expectSameModel(r)
  expect(r.placed.app).toHaveLength(6)
  expect(r.points.app).toBeGreaterThan(800)
})

test('an aerial block: the app and websfm-core place it the same by GCPs and by camera positions', async ({ page }) => {
  test.setTimeout(240_000)
  await setUp(page, { scene: 'ground', type: 'aerial', lensKnown: true })
  const m = await compareMatching(page, { maxKeypoints: 800 })
  expect(m.differ).toEqual([])
  expect(m.matched).toBeGreaterThan(5000)
  const survey = await page.evaluate(async ({ scale, at }) => {
    const { trueModel, groundHeight } = await import('/packages/websfm-core/test/room.js')
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { usePosesStore } = await import('/src/stores/usePosesStore.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const crs = useProjectsStore().currentCrs
    const { photos } = window.scene
    const world = (P) => P.map((v, i) => at[i] + scale * v)
    const truth = Object.fromEntries(photos.map((p) => [p.id, world(p.center)]))
    const positions = Object.fromEntries(
      photos.map((p) => [
        p.id,
        { ...Object.fromEntries(world(p.center).map((v, i) => ['xyz'[i], v])), accuracy: 0.05 },
      ]),
    )
    const targets = [
      [-0.9, -0.8],
      [0.9, -0.7],
      [0.8, 0.9],
      [-0.8, 0.8],
      [0, 0],
      [0.6, 0.1],
    ].map(([x, y]) => [x, y, groundHeight(x, y)])
    const { observations: o } = trueModel(photos, targets).points
    const gcps = targets.map((P, i) => {
      const [x, y, z] = world(P)
      const marks = []
      for (let k = o.start[i]; k < o.start[i + 1]; k++)
        marks.push({ image: photos[o.camera[k]].id, x: o.pixels[2 * k], y: o.pixels[2 * k + 1], accuracy: 0.5 })
      return { name: `G${i}`, x, y, z, accuracy: 0.02, marks, check: i === 5 }
    })
    await usePosesStore().addPoses(
      photos.map((p) => {
        const { x, y, z, accuracy } = positions[p.id]
        return { imageName: p.id, x, y, z, accXYZ: accuracy }
      }),
      crs,
    )
    await useGcpsStore().addGcps(
      gcps.map((g) => ({
        ...g,
        role: g.check ? 'checkpoint' : 'control',
        accuracyX: g.accuracy,
        accuracyY: g.accuracy,
        accuracyZ: g.accuracy,
        // The app counts a mark's pixels from the picture's corner, the package from the
        // centre of its first pixel.
        observations: g.marks.map((m) => ({
          imageName: m.image,
          px: m.x + 0.5,
          py: m.y + 0.5,
          accuracyX: m.accuracy,
          accuracyY: m.accuracy,
        })),
      })),
      crs,
    )
    return { truth, positions, gcps }
  }, GROUND)

  const byGcps = await compareModels(page, survey)
  expectSameModel(byGcps)
  expectSameGeoreference(byGcps, 'gcps', 5)
  // Both could be wrong alike: the model also lies where the photos were drawn from (m).
  expect(byGcps.offTruth).toBeLessThan(0.1)

  await page.evaluate(async () => {
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    for (const g of useGcpsStore().gcps) useGcpsStore().setGcpEnabled(g.id, false)
  })
  const byPositions = await compareModels(page, { ...survey, gcps: [] })
  expectSameModel(byPositions)
  expectSameGeoreference(byPositions, 'poses', 9)
  expect(byPositions.offTruth).toBeLessThan(0.02)
})
