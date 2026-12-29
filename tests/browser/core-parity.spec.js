import { test, expect } from './fixtures.js'

// The app and the websfm-core package (packages/websfm-core/) run the same algorithms, but
// each puts the steps together itself: the stores here, the package's src/ there. This test
// runs the same drawn photos through both, stage by stage, and compares what comes out, so a
// step, setting or unit that only one of them has shows up. That the package's build gives
// what its sources do is `npm run test:core`'s part.

test.describe.configure({ mode: 'parallel' })

const UTM = 'EPSG:32632'
// The drawn ground is 3 m under the cameras: at this scale the flight is 3 km high, where the air
// bends the rays. In photos this small that is a hundredth of a pixel, which `refractAll` has both
// correct all the same.
const GROUND = { scale: 1000, at: [412000, 5300000, 200] }
const refractAll = { refractionMinShiftPx: 0 }
// The aerial photos are taken in flight and read row by row in this time (s): the ground
// moves by three pixels meanwhile.
const READOUT = 0.05

/**
 * Draws the scene in the page, imports it into a new project of the app and keeps it at
 * `window.scene`. `size`: the photos' size as a share of the drawn one's. The ground's photos
 * have their capture times on both sides.
 */
async function setUp(page, { scene, type, lensKnown, size = 1 }) {
  // On a graphics card the app may compute depth maps and texture another way.
  await page.addInitScript(() => localStorage.setItem('websfm.compute.useGpu', 'false'))
  await page.goto('/')
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(
    async ({ scene, type, lensKnown, size, crs, tuning, readout }) => {
      const room = await import('/packages/websfm-core/test/room.js')
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const { useSensorsStore } = await import('/src/stores/useSensorsStore.js')
      const { setTuningOverride } = await import('/src/stores/tuningOverrides.js')
      const { shrink } = await import('/packages/websfm-core/src/photos.js')
      for (const [key, value] of Object.entries(tuning)) setTuningOverride('sfm', [key], value)
      const projects = useProjectsStore()
      const project = await projects.createProject('Parity', type, crs)
      const id = project?.id ?? projects.projects.at(-1).id
      if (projects.currentProjectId !== id) await projects.openProject(id)

      const photos = (scene === 'room' ? room.drawRoom(6) : room.drawGround(undefined, { readout })).map((p) => {
        const [width, height] = [size * p.width, size * p.height]
        return { ...p, id: `${p.id}.png`, data: shrink(p, width, height), width, height }
      })
      const files = []
      for (const { id, data, width, height } of photos) {
        const canvas = new OffscreenCanvas(width, height)
        canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0)
        files.push(new File([await canvas.convertToBlob({ type: 'image/png' })], id, { type: 'image/png' }))
      }
      await useImagesStore().addImages(files)
      const sensors = useSensorsStore()
      const lens = lensKnown ? { focal: size * room.ROOM.focal, ...room.ROOM.lens } : null
      if (lens)
        for (const s of sensors.sensors) {
          sensors.updateSensor(s.id, 'focalUnit', 'px')
          sensors.updateSensor(s.id, 'distortionModel', 'brown')
          for (const [k, v] of Object.entries(lens)) sensors.updateSensor(s.id, k, v)
        }
      const { focal, ...terms } = lens ?? {}
      // As an EXIF reader gives them to the package, and as the app's import keeps them.
      const exif = {}
      for (const { id, seconds } of photos) {
        if (seconds == null) continue
        const DateTimeOriginal = `2026:05:01 10:00:${String(seconds % 60).padStart(2, '0')}`
        exif[id] = { DateTimeOriginal, SubSecTimeOriginal: '25' }
        const im = useImagesStore().images.find((i) => i.name === id)
        im.meta = { ...im.meta, dateTime: DateTimeOriginal, subSecTime: '25' }
      }
      window.scene = { photos, exif, camera: lens ? { focal, lens: { model: 'brown', ...terms } } : undefined }
    },
    { scene, type, lensKnown, size, crs: UTM, tuning: refractAll, readout: READOUT },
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
    const { photos, camera, exif } = window.scene
    const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i])
    const differ = []

    const images = []
    let keypoints = 0
    for (const p of photos) {
      const features = await core.detect(p, detect)
      images.push({ id: p.id, name: p.id, features, camera: exif[p.id] ? { ...camera, exif: exif[p.id] } : camera })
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
    async ({ survey, crs, settings }) => {
      const core = await import('/packages/websfm-core/src/index.js')
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      const { fitSimilarity, applySimilarity } = await import('/src/core/products/georef.js')
      const { distortPixel } = await import('/src/core/sfm/distortion.js')
      const { rollingShutterWarps } = await import('/src/core/sfm/rollingShutter.js')
      const { ensureProjection, transform } = await import('/src/core/crs.js')
      await ensureProjection(crs)
      const s = useReconstructionStore()
      const { images, pairs } = window.scene
      const own = await core.reconstruct(
        {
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
        },
        { settings },
      )
      if (survey) await s.georeference()

      const cloud = s.clouds.find((c) => c.id === s.mainSparseId)
      const warps = rollingShutterWarps(cloud.cameras, cloud.points)
      const app = useImagesStore()
        .images.filter((im) => cloud.cameras.has(im.uuid))
        .map((im) => {
          const c = cloud.cameras.get(im.uuid)
          const center = [0, 1, 2].map((j) => -(c.R[0][j] * c.t[0] + c.R[1][j] * c.t[1] + c.R[2][j] * c.t[2]))
          const { dist, refraction } = s.frameModelFor(im)
          return { id: im.name, R: c.R, center, K: c.K, dist, refraction, rs: c.rs, warp: warps.get(im.uuid) }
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
      // The bend at 45° from the vertical (its tangent is 1), and the vertical it is counted from.
      const bends = (list) => list.map((c) => c.refraction?.k ?? 0)
      out.refraction = {
        app: bends(app),
        off: max(app.map((c, i) => Math.abs((c.refraction?.k ?? 0) - (ours[i].refraction?.k ?? 0)))),
        up: max(app.map((c, i) => far(c.refraction?.up ?? [0], ours[i].refraction?.up ?? [0]))),
      }
      const shutters = ours.map((c) => c.rollingShutter)
      out.shutter = {
        app: app.map((c) => c.rs?.tau ?? 0),
        core: shutters.map((r) => r?.readout ?? 0),
        // Both velocities in the package's model, and the surface the photos are corrected on.
        velocity: max(
          app.map((c, i) => {
            const turnedV = fit.R.map((q) => fit.scale * q.reduce((sum, v, k) => sum + v * (c.rs?.v[k] ?? 0), 0))
            return far(turnedV, shutters[i]?.velocity ?? [0, 0, 0])
          }),
        ),
        depth: max(app.map((c, i) => Math.abs(fit.scale * (c.warp?.depth ?? 0) - (shutters[i]?.surface?.depth ?? 0)))),
        surfaces: shutters.filter((r) => r?.surface).length,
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
    { survey, crs: UTM, settings: refractAll },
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
  expect(r.refraction.off).toBeLessThan(1e-12)
  expect(r.refraction.up).toBeLessThan(1e-9)
  r.shutter.core.forEach((s, i) => expect(s).toBeCloseTo(r.shutter.app[i], 12))
  expect(r.shutter.velocity).toBeLessThan(1e-9)
  expect(r.shutter.depth).toBeLessThan(1e-9)
}

function expectSameGeoreference(r, method, count) {
  expect(r.georeference.app).toEqual({ method, count })
  expect(r.georeference.core).toEqual({ method, count })
  expect(r.georeference.rms).toBeLessThan(1e-5)
  expect(r.georeference.metres).toBeLessThan(1e-4)
  // 34 µrad at 3 km, by the standard atmosphere.
  for (const k of r.refraction.app) expect(k).toBeCloseTo(34e-6, 6)
  for (const s of r.shutter.app) expect(Math.abs(s - READOUT)).toBeLessThan(0.01)
  expect(r.shutter.surfaces).toBe(9)
}

/**
 * Every stage after the sparse model from both, on the app's own model so that each stage
 * starts from the same numbers. → what differs, how much there was to compare.
 */
async function compareProducts(page) {
  // Fewer steps than the dialog's defaults, for the time they take; the same on both sides.
  const quick = { quality: 'high', method: 'fast', maxSources: 3, iterations: 2 }
  await run(page, 'run_depth', { ...quick, maxDim: 320 })
  await run(page, 'run_dense')
  await run(page, 'run_dem')
  await run(page, 'run_ortho')
  await run(page, 'run_mesh', { preset: 'low', texture: false })
  await run(page, 'run_texture')
  return page.evaluate(async ({ iterations, ...quick }) => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { loadDepthFiles, loadDepthIndex } = await import('/src/utils/opfs.js')
    const { readDepthFiles } = await import('/src/core/dense/depthFileReader.js')
    const { readDepthMap } = await import('/packages/websfm-core/src/dense.js')
    const { exposureOfTags } = await import('/packages/websfm-core/src/camera.js')
    const { plainShutter } = await import('/packages/websfm-core/src/shutter.js')
    const { rollingShutterWarps } = await import('/src/core/sfm/rollingShutter.js')
    const s = useReconstructionStore()
    const { photos, exif } = window.scene
    const plain = (v) => JSON.parse(JSON.stringify(v))

    // The app's model as reconstruct() would return it.
    const cloud = s.clouds.find((c) => c.id === s.mainSparseId)
    const byUuid = new Map(useImagesStore().images.map((im) => [im.uuid, im]))
    const uuids = [...cloud.cameras.keys()]
    const { points } = cloud
    const warps = rollingShutterWarps(cloud.cameras, points)
    const toCamera = points.viewUuids.map((u) => uuids.indexOf(u))
    const model = {
      cameras: uuids.map((uuid) => {
        const im = byUuid.get(uuid)
        const { R, t, K, rs } = plain(cloud.cameras.get(uuid))
        const { dist, refraction } = plain(s.frameModelFor(im))
        const { width, height } = photos[0]
        const lens = dist && { model: 'brown', ...dist }
        return {
          id: im.name,
          name: im.name,
          width,
          height,
          R,
          t,
          K,
          lens,
          refraction,
          exposure: exposureOfTags(exif[im.name]),
          rollingShutter: plainShutter({ rs }, warps.get(uuid)),
        }
      }),
      points: {
        count: points.length,
        positions: Float64Array.from(points.pos.subarray(0, 3 * points.length)),
        observations: {
          start: Uint32Array.from(points.vstart.subarray(0, points.length + 1)),
          camera: Uint32Array.from(points.vcam.subarray(0, points.viewTotal), (v) => toCamera[v]),
        },
      },
      georeference: { ...plain(s.georef.sim), epsg: 32632, metresPerUnit: 1 },
    }

    const worker = new Worker('/tests/browser/fixtures/core-worker.js', { type: 'module' })
    const core = (module, fn, ...args) =>
      new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => (data.error ? reject(new Error(`${fn}: ${data.error}`)) : resolve(data.result))
        worker.onerror = (e) => reject(new Error(`${fn}: ${e.message}`))
        worker.postMessage({ module, fn, args })
      })
    const differ = []
    const compare = (what, app, own) => {
      if (!(app?.length > 0) || app.length !== own?.length)
        return differ.push(`${what}: ${app?.length} / ${own?.length}`)
      let count = 0,
        most = 0
      for (let i = 0; i < app.length; i++) {
        if (Object.is(app[i], own[i])) continue
        count++
        most = Math.max(most, Math.abs(app[i] - own[i]))
      }
      if (count) differ.push(`${what}: ${count} of ${app.length} values, by up to ${most}`)
    }
    const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer())

    const maps = await core(
      'dense',
      'depthMaps',
      { model, photos },
      {
        ...{ ...quick, maxSize: 320, settings: { iterations } },
        ...{ scene: 'aerial', gpu: false },
      },
    )
    const project = useProjectsStore().currentProjectId
    const saved = await loadDepthFiles(project, (await loadDepthIndex(project)).maps)
    if (saved.map((m) => byUuid.get(m.uuid).name).join() !== maps.map((m) => m.id).join())
      differ.push('maps: their order')
    for (const [i, m] of maps.entries()) {
      const [a, b] = [await readDepthFiles(saved[i]), await readDepthMap(m)]
      compare(`${m.id}: depth`, a.depth, b.depth)
      compare(`${m.id}: cost`, a.cost, b.cost)
      compare(`${m.id}: colours`, a.rgb, b.colors)
    }

    const dense = await core('dense', 'fuseDepthMaps', maps, { scene: 'aerial' })
    const appDense = s.clouds.find((c) => c.kind === 'dense')
    compare('cloud: positions', appDense.pos, dense.positions)
    compare('cloud: colours', appDense.col, dense.colors)
    compare('cloud: normals', appDense.nrm, dense.normals)

    const place = (r) => [r.width, r.height, r.gsd, r.originX, r.originY]
    const dem = await core('products', 'buildDem', { cloud: dense, model }, {})
    compare('DEM: place', place(s.dem), place(dem))
    compare('DEM: heights', s.dem.data, dem.heights)

    const ortho = await core('products', 'buildOrthophoto', { surface: dem, maps, model, photos }, {})
    compare('orthophoto: place', place(s.ortho), place(ortho))
    compare('orthophoto: photo of each cell', s.ortho.sourceLabels, ortho.sources.labels)
    compare('orthophoto: file', await bytes(s.ortho.cog), await bytes(ortho.geotiff))

    const mesh = await core('products', 'buildMesh', dense, { quality: 'low' })
    const [appMesh, appTextured] = [false, true].map((t) =>
      s.clouds.find((c) => c.kind === 'mesh' && !!c.texture === t),
    )
    compare('mesh: positions', appMesh.pos, mesh.positions)
    compare('mesh: triangles', appMesh.idx, mesh.indices)
    compare('mesh: colours', appMesh.col, mesh.colors)

    const textured = await core('products', 'textureMesh', { mesh, model, photos }, { gpu: false })
    compare('texture: positions', appTextured.pos, textured.positions)
    compare('texture: coordinates', appTextured.uv, textured.uvs)
    const { data, pages } = appTextured.texture
    if (pages.length !== textured.texture.pages.length) differ.push('texture: pages')
    for (const [i, { offset, length }] of pages.entries())
      compare(
        `texture: page ${i}`,
        data.subarray(offset, offset + length),
        await bytes(textured.texture.pages[i].image),
      )
    worker.terminate()
    return {
      differ,
      refracted: model.cameras.filter((c) => c.refraction).length,
      moving: model.cameras.filter((c) => c.rollingShutter?.surface).length,
      maps: maps.length,
      points: dense.count,
      cells: dem.heights.filter((h) => !Number.isNaN(h)).length,
      triangles: mesh.triangleCount,
    }
  }, quick)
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
  expect(r.shutter.app).toEqual(Array(6).fill(0))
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
      photos.map((p) => [p.id, { ...Object.fromEntries(world(p.center).map((v, i) => ['xyz'[i], v])), accuracy: 1 }]),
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
      return { name: `G${i}`, x, y, z, accuracy: 0.5, marks, check: i === 5 }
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
  expect(byGcps.offTruth).toBeLessThan(2.5)

  await page.evaluate(async () => {
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    for (const g of useGcpsStore().gcps) useGcpsStore().setGcpEnabled(g.id, false)
  })
  const byPositions = await compareModels(page, { ...survey, gcps: [] })
  expectSameModel(byPositions)
  expectSameGeoreference(byPositions, 'poses', 9)
  expect(byPositions.offTruth).toBeLessThan(0.5)
})

test('the later stages: the app and websfm-core make the same products from one model', async ({
  page,
  browserName,
}) => {
  // About one run in five stops there inside the app's first depth map, with one thread or
  // several, and never ends; the others give the same products too.
  test.skip(browserName === 'webkit', "Playwright's WebKit on Linux sometimes hangs in a depth map")
  test.setTimeout(240_000)
  await setUp(page, { scene: 'ground', type: 'aerial', lensKnown: true, size: 0.5 })
  await page.evaluate(async ({ scale, at }) => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const { usePosesStore } = await import('/src/stores/usePosesStore.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { photos } = window.scene
    // The photos are equally bright, so exposures that say otherwise show in the colours: both
    // start their matching of them from there.
    photos.forEach((p, i) =>
      Object.assign(window.scene.exif[p.id], { ExposureTime: 1 / (200 + 40 * i), ISO: 100, FNumber: 4 }),
    )
    for (const im of useImagesStore().images) {
      const { ExposureTime: exposureTime, ISO: iso, FNumber: fNumber } = window.scene.exif[im.name]
      im.meta = { ...im.meta, exposureTime, iso, fNumber }
    }
    await usePosesStore().addPoses(
      photos.map((p) => {
        const [x, y, z] = p.center.map((v, i) => at[i] + scale * v)
        return { imageName: p.id, x, y, z, accXYZ: 1 }
      }),
      useProjectsStore().currentCrs,
    )
  }, GROUND)
  await run(page, 'run_detect', { maxKeypoints: 800 })
  await run(page, 'run_match', { strategy: 'exhaustive' })
  await run(page, 'run_sparse')
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    await useReconstructionStore().georeference()
  })
  const r = await compareProducts(page)
  expect(r.differ).toEqual([])
  expect(r).toMatchObject({ refracted: 9, moving: 9, maps: 9 })
  expect(r.points).toBeGreaterThan(50_000)
  expect(r.cells).toBeGreaterThan(50_000)
  expect(r.triangles).toBeGreaterThan(2000)
})
