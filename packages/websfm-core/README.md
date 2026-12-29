# websfm-core

Structure-from-Motion as a JavaScript library: photos in, camera poses and a sparse point
cloud out. It runs in the browser and in Node, in WebAssembly, with matching on the GPU where
there is WebGPU, and has no dependencies.

It is the detector, matcher and solver of [WebSfM](https://github.com/fdahle/websfm), the
photogrammetry app, built from the same source files, so both give the same results from
the same input.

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

### The result

What `reconstruct` returns is the package's output, complete and tied to no other tool:

- `cameras`: each photo's rotation, translation, position, focal length and lens;
- `points`: the sparse points' positions, colours and errors, and which photo sees each of
  them at which pixel;
- `unregistered`: the photos that are not in the model;
- `others`: photos that form models of their own, each in its own coordinates;
- `georeference`: where the model lies in the world, if you gave positions or control points.

It is plain data, so you can write any format from it.

### File formats

Writers for other tools' files are extras, each in an entry of its own that the solver does
not need. There is one so far, for COLMAP, whose format many other tools read too:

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
without ids, photos of the same size with the same camera data do.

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

The learned detectors and matchers, film cameras, and everything after the sparse model (depth
maps, dense cloud, mesh, DEM, orthophoto). WebSfM has them.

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
