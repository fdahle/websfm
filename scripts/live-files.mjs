// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Whether websfm.app serves the files a deploy leaves out (the models and ONNX Runtime's
// large wasm, in the R2 bucket), the same bytes as the build has. deploy-cloudflare.mjs
// asks before it uploads a model, and before it deploys a site that needs them.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

function md5(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('md5')
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject)
  })
}

// The file as it is stored: Cloudflare compresses a .wasm for a client that takes it, and
// the answer then has no size. A network error or a 5xx is tried again, so a hiccup does not stop a deploy.
async function head(url, { attempts, waitMs }) {
  for (let n = 1; ; n++) {
    let problem
    try {
      const res = await fetch(url, { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' } })
      if (res.ok || res.status === 404) return res
      problem = new Error(`HEAD ${url}: HTTP ${res.status}`)
      if (res.status < 500) throw Object.assign(problem, { final: true })
    } catch (err) {
      if (err.final) throw err
      problem = err
    }
    if (n >= attempts) throw problem
    await new Promise((resolve) => setTimeout(resolve, waitMs * n))
  }
}

/**
 * 'new' (not there), 'same' (these bytes are there) or the reason it differs. R2's ETag is
 * the MD5 of a single-part upload; a multipart one ("…-N") is compared by size.
 */
export async function compareWithLive(live, file, path, { attempts = 3, waitMs = 2000 } = {}) {
  const res = await head(`${live}/${file}`, { attempts, waitMs })
  if (res.status === 404) return 'new'
  // A missing file outside models/ is answered with the app's page, not a 404.
  if ((res.headers.get('Content-Type') ?? '').startsWith('text/html')) return 'new'
  const etag = (res.headers.get('ETag') ?? '').replace(/^W\//, '').replaceAll('"', '')
  const length = res.headers.get('Content-Length')
  if (length == null) throw new Error(`HEAD ${live}/${file}: the answer has no size`)
  const size = Number(length)
  const local = (await stat(path)).size
  if (local !== size) return `${size.toLocaleString('en')} bytes there, ${local.toLocaleString('en')} here`
  if (/^[0-9a-f]{32}$/.test(etag) && etag !== (await md5(path))) return 'same size, different bytes'
  return 'same'
}

/** The files of `files` that `live` does not serve as they are in `dir`: [{ file, state }]. */
export async function filesNotLive(live, files, dir, options) {
  const states = await Promise.all(files.map((file) => compareWithLive(live, file, dir + file, options)))
  return files.map((file, i) => ({ file, state: states[i] })).filter((f) => f.state !== 'same')
}
