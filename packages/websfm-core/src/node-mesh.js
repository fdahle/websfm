// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// In Node, websfm-core/products loads this beside node.js: the solver of the meshes, and its
// 64-bit build where Node has Memory64 (24 and later).
import { readFile } from 'node:fs/promises'
import { bigArrayCaps } from '../../../src/core/bigArray.js'
import { initWasm } from './index.js'

const bytes = (path) => readFile(new URL(path, import.meta.url))
await initWasm({ mesh: await bytes('./wasm/mesh/mesh_bg.wasm') })
if (bigArrayCaps().memory64) await initWasm({ 'mesh-64': await bytes('./wasm/mesh-64/mesh_bg.wasm') })
