// The package's entry in Node (package.json ▸ exports): the same API, with the WebAssembly
// read from disk, since Node's fetch does not read files.
import { readFile } from 'node:fs/promises'
import { initWasm } from './index.js'

const bytes = (path) => readFile(new URL(path, import.meta.url))
const [detection, matching, reconstruction] = await Promise.all([
  bytes('./wasm/detection/sift_bg.wasm'),
  bytes('./wasm/matching/matching_bg.wasm'),
  bytes('./wasm/reconstruction/reconstruction_bg.wasm'),
])
await initWasm({ detection, matching, reconstruction })

export * from './index.js'
