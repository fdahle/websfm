// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// In Node, every entry of the package loads this first (package.json ▸ exports): the
// WebAssembly read from disk, since Node's fetch does not read files.
import { readFile } from 'node:fs/promises'
import { initWasm } from './index.js'

const bytes = (path) => readFile(new URL(path, import.meta.url))
const [detection, matching, reconstruction] = await Promise.all([
  bytes('./wasm/detection/sift_bg.wasm'),
  bytes('./wasm/matching/matching_bg.wasm'),
  bytes('./wasm/reconstruction/reconstruction_bg.wasm'),
])
await initWasm({ detection, matching, reconstruction })
