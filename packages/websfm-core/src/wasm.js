// Loading the WebAssembly modules. Each one loads itself on first use, from the file next
// to the package's code; initWasm is for a page that serves them from somewhere else, and
// for Node (node.js), whose fetch cannot read a file.
import initDetection from '../../../src/wasm/detection/sift.js'
import initMatching from '../../../src/wasm/matching/matching.js'
import initReconstruction from '../../../src/wasm/reconstruction/reconstruction.js'

const INIT = { detection: initDetection, matching: initMatching, reconstruction: initReconstruction }

export async function initWasm(sources = {}) {
  for (const name of Object.keys(sources)) if (!INIT[name]) throw new TypeError(`Unknown WebAssembly module: ${name}`)
  const names = Object.keys(sources).length ? Object.keys(sources) : Object.keys(INIT)
  await Promise.all(
    names.map((name) => (sources[name] == null ? INIT[name]() : INIT[name]({ module_or_path: sources[name] }))),
  )
}
