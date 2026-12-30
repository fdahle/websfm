# websfm-core

Photogrammetry as a JavaScript library: photos in; camera poses, point clouds, elevation
models, orthophotos and textured meshes out. It runs in the browser and in Node, in
WebAssembly, on the GPU where there is WebGPU, and has no dependencies.

It is the processing of [WebSfM](https://github.com/fdahle/websfm), the photogrammetry app,
without its interface, built from the same source files.

> **Preview.** The interface may change in any 0.x version. Pin the exact version you test
> with.

## Install

```bash
npm install websfm-core
```

## Use

```js
import { detect, match, reconstruct, selectPairs } from 'websfm-core'

// photos: [{ name, data, width, height }], RGBA pixels as ImageData holds them
const images = []
for (const photo of photos) {
  images.push({ id: photo.name, name: photo.name, features: await detect(photo) })
}

const features = new Map(images.map((image) => [image.id, image.features]))
const pairs = []
for (const { a, b } of selectPairs(images)) {
  pairs.push({ a, b, ...(await match(features.get(a), features.get(b), { quickReject: true })) })
}

const model = await reconstruct(
  { images, pairs },
  { onProgress: ({ fraction }) => console.log(`${Math.round(100 * fraction)} %`) },
)

model.cameras[0].center // [x, y, z]
model.points.positions // Float64Array: x, y, z of every point
```

| Function | Does |
| --- | --- |
| `detect(photo, options)` | finds SIFT keypoints and their descriptors in one photo |
| `selectPairs(images, options)` | says which photos to match: all, neighbours in order, by position, or those that look alike |
| `match(a, b, options)` | matches two photos' descriptors and verifies the matches |
| `verify(a, b, pairs, options)` | verifies matches your own matcher found |
| `reconstruct({ images, pairs, gcps, crs }, options)` | solves the poses, focal lengths, lenses and points |
| `localFrame(origin)`, `toWorld`, `fromWorld` | convert GPS positions to metres, and the model to the world and back |
| `initWasm(sources)` | loads the WebAssembly early, or from another address |

Every option and result is described in the types (`index.d.ts`), which your editor shows.

What comes after the cameras, and what few projects need, is in entries of its own, so a
bundler takes only what you import:

| Entry | Has |
| --- | --- |
| [`websfm-core/dense`](#depth-maps-and-the-dense-cloud) | depth maps and the dense cloud |
| [`websfm-core/products`](#dem-orthophoto-and-mesh) | DEM, orthophoto, mesh, texture, ground classes |
| [`websfm-core/tools`](#tools) | filter, crop, merge, align and compare clouds; clean and measure meshes; contours |
| [`websfm-core/formats`](#file-formats) | PLY, LAS, OBJ, STL, glTF, GeoTIFF, transforms.json |
| [`websfm-core/colmap`](#file-formats) | COLMAP's model files |
| [`websfm-core/gpu`](#what-takes-the-time) | matching on the graphics card |
| [`websfm-core/learned`](#learned-detectors-and-lightglue) | ALIKED, DISK, SuperPoint and LightGlue |
| [`websfm-core/film`](#scanned-film) | the fiducial marks of film scans |

### The result

What `reconstruct` returns is the package's output, complete and tied to no other tool:

- `cameras`: each photo's rotation, translation, position, focal length and lens;
- `points`: the sparse points' positions, colours and errors, and which photo sees each of
  them at which pixel;
- `unregistered`: the photos that are not in the model;
- `others`: photos that form models of their own, each in its own coordinates;
- `georeference`: where the model lies in the world, if you gave positions or control points.

It is plain data, so you can write any format from it.

### Depth maps and the dense cloud

```js
import { depthMaps, fuseDepthMaps } from 'websfm-core/dense'

// photos: [{ id, data, width, height, mask }], the ids those of the model's cameras
const maps = await depthMaps({ model, photos }, { quality: 'medium' })
const cloud = await fuseDepthMaps(maps)
cloud.positions // Float32Array: x, y, z in the model's coordinates
```

- **Many photos:** pass a function, `photos: (camera) => decode(camera.name)`, and each photo
  is read when it is needed. `memoryMB` (4,096) is what a run may hold; the size of the maps
  follows from it.
- **On disk:** a map's values are Blobs. Write them to files and pass the files back in
  `map.files` to keep them out of memory.
- **Several workers:** give each some of the cameras in `only`, then pass all maps to
  `filterDepthMaps`, which drops what the maps contradict in each other. `only` needs
  `method: 'fast'`.
- **Speed:** on WebGPU, else on the threads of an isolated page. Node computes on one
  thread, so use small maps there, or `only` in worker threads.

A run differs from the app's only in how it makes photos smaller: the app lets the browser
do it, the package averages the pixels itself, the same everywhere.

### DEM, orthophoto and mesh

```js
import { buildDem, buildMesh, buildOrthophoto, textureMesh } from 'websfm-core/products'

const dem = await buildDem({ cloud, model }, { gsd: 0.05 })
const ortho = await buildOrthophoto({ surface: dem, maps, model, photos })
ortho.geotiff // a Blob: a Cloud-Optimized GeoTIFF

const mesh = await buildMesh(cloud)
const textured = await textureMesh({ mesh, model, photos })
```

A DEM and an orthophoto are in the coordinates of your survey when the model has a
`georeference`, and otherwise in the model's own, turned upright by its cameras. Clouds and
meshes stay in the model's; `toWorld` moves them. `classifyPoints` finds the ground, so
`buildDem` with `classes: [2]` makes a terrain model without houses and trees.

### Tools

`websfm-core/tools` works on clouds and meshes from here or anywhere else: `filterCloud`,
`cropCloud`, `mergeClouds`, `estimateNormals`, `alignCloud` (ICP), `measureDistances`,
`cleanMesh`, `smoothMesh`, `cropMesh`, `sampleMesh`, `measureMesh` (area and volume) and
`traceContourLines` with `contoursToGeoJson` and `contoursToDxf`.

### Learned detectors and LightGlue

They can match photos that SIFT cannot, of plain walls or from very different views. The
package has neither ONNX Runtime nor the models: you load both and pass them.

```js
import * as ort from 'onnxruntime-web/webgpu'
import { createDetector, createLightGlue } from 'websfm-core/learned'

const aliked = createDetector({ ort, detector: 'aliked', model: await bytes('aliked.onnx'), gpu: true })
const glue = createLightGlue({ ort, detector: 'aliked', model: await bytes('lightglue_aliked.onnx'), gpu: true })

const a = await aliked.detect(photoA) // takes the photo at full size
const b = await aliked.detect(photoB)
const pair = await glue.match(a, b) // verified, for reconstruct
```

The model files are in the
[`models-v1` release](https://github.com/fdahle/websfm/releases/tag/models-v1) of WebSfM,
each under its own license; SuperPoint's is not there, since its license allows only
research. SIFT has a LightGlue too (`detector: 'sift'`), for what `detect` finds. `onnxruntime-web` runs in
Node as well; `onnxruntime-node` has the same interface but is not tested.

### Scanned film

A film camera is described by its calibration certificate, and each scan by where its
fiducial marks are:

```js
import { filmFromScans, findFiducials, frameMask } from 'websfm-core/film'

const scans = await findFiducials(photos) // all scans of one camera together
const film = {
  focal: 153.21, // millimetres, as all of it
  principalPoint: [0.004, -0.011],
  marks: [{ name: 'corner-tl', x: -106.0, y: 106.0 }, /* … */],
}
// Without a certificate: filmFromScans(scans, { pixelSize: 0.021, focal: 153 })

images[0].camera = { film }
images[0].fiducials = scans[0].marks
images[0].features = await detect(photos[0], { mask: frameMask(scans[0]) }) // not the film's border
```

Every scan may lie differently on the scanner. The cameras' `K` then holds in a frame of the
film that all scans of a camera share, and `camera.film` says how the scan lies in it; the
package's other functions take the scans as they are. For other programs,
`undistortPhoto(scan, camera)` of `websfm-core/formats` lays a scan straight.

### File formats

`websfm-core/formats` writes `cloudToPly`, `cloudToLas`, `meshToPly`, `meshToObj`,
`meshToStl`, `meshToGlb`, `demToGeotiff` and `transformsJson` (nerfstudio, Gaussian
splatting). An orthophoto is a GeoTIFF already. `undistortPhoto` takes the lens out of a photo
for programs that know none.

COLMAP's model, which many other tools read too, has an entry of its own:

```js
import { colmapFiles } from 'websfm-core/colmap'

colmapFiles(model) // { 'cameras.bin', 'images.bin', 'points3D.bin' }
colmapFiles(model, { format: 'txt' }) // the same as text
```

`toColmap(model)` gives the same tables as data. Both write each lens as COLMAP's own model of
it; with `{ undistorted: true }` they write pinhole cameras instead, for photos you have
undistorted yourself. A lens with a `b2` needs that, since COLMAP has no term for it.

### Run it in a worker

The functions compute on the thread that calls them, and a solve takes seconds to minutes,
so call them from a web worker. What they take and return is plain data, typed arrays
included, so it can be posted between workers: give each worker some of the photos to
detect and some of the pairs to match, and solve in one. To stop a run, terminate its
worker.

The solver itself uses several threads when it runs in a worker of a
[cross-origin isolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated)
page, and one thread anywhere else, Node included. The result is the same. Between Chrome or
Node and Firefox or Safari, whose arithmetic rounds differently, it can differ in the last
digits.

### What takes the time

Matching: at 10,000 keypoints a photo, a pair takes one to two seconds on one thread.
`quickReject` compares a sample first and drops most pairs that do not overlap in a small
part of that. Fewer keypoints (`maxKeypoints`) help more than anything else, and pairs you
know do not overlap need no matching at all.

In a browser with WebGPU, match on the graphics card, with the same result:

```js
import { createGpuMatcher } from 'websfm-core/gpu'

const gpu = await createGpuMatcher() // null where there is no WebGPU
const result = await (gpu?.match ?? match)(a, b, { quickReject: true })
gpu?.close()
```

Its first pair is checked against the CPU, which takes over if the card fails or answers
differently. A matcher of your own goes through `verify`.

Make large photos smaller before `detect` (WebSfM uses 2,400 px on the long side) and pass
their own size as `nativeWidth` and `nativeHeight`: keypoints and cameras then come back in
the pixels of the full photo.

### Focal length and lens

Give each image what you know in `camera`: the EXIF tags (`camera.exif`), or a focal length
in pixels and a lens. A lens you give with its distortion counts as calibrated, and the
solver keeps it with its focal length. Any other camera's focal length and lens it refines,
except what is `fixed`. Without any of it, it starts from a common field of view, which
often works and sometimes does not. Photos with the same `camera.id` share one lens;
without ids, photos of the same size with the same camera data do; of the EXIF tags, only
those of the camera and its lens count. An orthophoto and a texture also use the exposure in
the tags, to match the photos' colours.

Most drones and phones read a photo row by row while the camera moves on, which bends a model
that takes the photo as one instant. The solver corrects this by itself when the EXIF tags say
when each photo was taken (`DateTimeOriginal`, and `SubSecTimeOriginal` where the camera writes
it): it takes the speed from neighbouring photos and estimates one readout time per camera. Each
photo it holds for has both in `camera.rollingShutter`, and the depth maps and products use them.
`settings: { rollingShutter: 'off' }` turns it off. The files for other programs have no term for
it, so give those photos from `undistortPhoto` and `colmapFiles(model, { undistorted: true })`,
which take it out with the lens.

A calibration from Metashape fits in, its `b1` and `b2` for a sensor with uneven or skewed
pixels included. The principal point and `p1`, `p2` are written differently:

```js
const camera = {
  focal: f,
  cx: width / 2 + cx - 0.5, // Metashape counts from the photo's middle
  cy: height / 2 + cy - 0.5,
  lens: { model: 'brown', k1, k2, k3, p1: p2, p2: p1, b1, b2 }, // p1 and p2 exchanged
}
```

The solver never estimates `b1` and `b2` by itself. The `k4` of a Metashape frame camera has
no counterpart: `k4` here is a term of another lens model.

### Real scale and position

Give the photos a `position`, or `reconstruct` ground control points, and the model gets its
real scale and place. Both also hold the solve itself, which keeps a long block from bending.

```js
const frame = localFrame({ lon: 8.55, lat: 47.37, height: 400 }) // metres around this place
images[0].position = { ...frame.toLocal(gps), accuracy: 3 } // metres, 1 sigma

const model = await reconstruct({
  images,
  pairs,
  crs: frame, // what the coordinates are in
  gcps: [
    { name: 'P1', x: 12.31, y: 40.02, z: 1.5, accuracy: 0.02, marks: [{ image: 'a.jpg', x: 812.4, y: 1033.9 }] },
    { name: 'C1', x: 55.1, y: 9.7, z: 1.2, accuracy: 0.02, marks: [], check: true }, // measured, not used
  ],
})
model.georeference.rms // metres
toWorld(model.georeference, model.points.positions)
```

Three control points, each marked in two photos or more, place the model; without them the
positions do, unless they lie in one line. For coordinates of a map projection pass `crs` with
its conversions, from [proj4](https://github.com/proj4js/proj4js) for instance:
`{ epsg: 32632, toLonLat: (p) => proj4(utm, 'WGS84', p) }`. Its scale factor and the Earth's
curvature are then taken into account.

Air bends the rays of photos from high above the ground, which matters from about a
kilometre up. With a `crs`, a projection or the `localFrame`, the heights are known and the
solver takes the bend out; each photo it matters for has it in `camera.refraction`, and the
depth maps and products use it. `undistortPhoto` and `colmapFiles(model, { undistorted: true })`
take it out with the lens. The other files have no term for it, so for photos from high up
export undistorted ones. `settings: { atmosphericRefraction: 'off' }` turns it off.

### Coordinates

- Pixels count from the centre of the top-left pixel, (0, 0), as in OpenCV. COLMAP calls
  that point (0.5, 0.5); `websfm-core/colmap` converts.
- `R` and `t` take a world point to the camera: `x = R · X + t`, with x to the right, y down
  and z along the view.
- Without positions or control points the model has no real scale, position or orientation:
  nothing in photos alone gives them.

## Bundlers

The WebAssembly files are found through `new URL('…', import.meta.url)`, which Vite and
webpack 5 understand, as does a browser without a bundler. In Vite's development server,
leave the package out of the dependency pre-bundling, which would separate the code from
those files:

```js
// vite.config.js
export default {
  optimizeDeps: { exclude: ['websfm-core'] },
  worker: { format: 'es' },
}
```

## What is not in it

Reading photos: decode them yourself (`createImageBitmap` and a canvas, or `sharp` in Node)
and pass the pixels. Of WebSfM's processing, these are only in the app: FlexGlue, réseau and
panoramic film, reflectance, cross sections, 3D Tiles and COPC, and everything you edit by hand.

## Development

The package is built from the WebSfM repository, from
[`packages/websfm-core/`](https://github.com/fdahle/websfm/tree/main/packages/websfm-core):
`npm run build:core` writes `dist/`, `npm run test:core` packs it, installs it into an empty
project and runs it in Node and in Chromium (`npm run test:core -- --all`: in Firefox and
WebKit too). Please report problems in the
[WebSfM issues](https://github.com/fdahle/websfm/issues).

## License

MIT. `dist/THIRD_PARTY_NOTICES.txt` lists the Rust crates and the code by others that the
package contains, with their licenses.

Please say where your users can see it that your project is built with
[WebSfM](https://github.com/fdahle/websfm), and cite it in papers
([CITATION.cff](https://github.com/fdahle/websfm/blob/main/CITATION.cff)).
