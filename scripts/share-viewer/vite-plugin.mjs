// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The shared page's viewer (src/shareViewer/), bundled apart from the app: Export ▸ Web Page
// puts it in the folder it writes (src/composables/exports/webPage.js). The bundle is one
// file of the app, share-viewer.json: { files: { 'index.html': text, 'viewer/main.js': … } },
// so the export needs one request, works offline (the service worker keeps it) and no host
// has to serve the parts under their own types.
//
// A second Rollup entry would split what the viewer shares with the app out of the app's
// chunks, so it is an esbuild run of its own, as pinned-notice.js is (vite.config.js).
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makeNotices } from '../licenses/vite-plugin.mjs'
import { packageOfModuleId } from '../licenses/notices.mjs'

export const SHARE_VIEWER_JSON = 'share-viewer.json'

/** → { files: { path: text }, packageDirs }: the viewer's files and the packages in them. */
export async function buildShareViewer({ root, version }) {
  const { build } = await import('esbuild')
  const src = join(root, 'src/shareViewer')
  const out = await build({
    entryPoints: [join(src, 'main.js'), join(src, 'page.css')],
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    target: 'es2022',
    legalComments: 'none', // their texts are in licenses.txt
    outdir: join(root, 'viewer'),
    chunkNames: '[name]-[hash]',
    absWorkingDir: root,
    metafile: true,
    write: false,
    logLevel: 'warning',
  })
  const dirs = new Set()
  // What ended up in the bundle, not all that was looked at.
  for (const o of Object.values(out.metafile.outputs))
    for (const [id, { bytesInOutput }] of Object.entries(o.inputs)) {
      const found = bytesInOutput > 0 ? packageOfModuleId(resolve(root, id)) : null
      if (found?.dir) dirs.add(found.dir)
    }
  const packageDirs = [...dirs].sort()
  const files = { 'index.html': readFileSync(join(src, 'index.html'), 'utf8') }
  for (const f of out.outputFiles) files[f.path.slice(root.length + 1).replace(/\\/g, '/')] = f.text
  files['viewer/licenses.txt'] = makeNotices({ root, version, packageDirs, packagesOnly: true }).txt
  return { files, packageDirs }
}

/** `addPackages`: takes the viewer's packages into the app's own notices. */
export function shareViewer({ root, version, addPackages }) {
  let building = null
  return {
    name: 'websfm:share-viewer',
    async buildStart() {
      if (this.meta.watchMode || process.env.VITEST) return
      // Before the notices are written, which list these packages too.
      building = buildShareViewer({ root, version })
      addPackages((await building).packageDirs)
    },
    async generateBundle() {
      if (building)
        this.emitFile({
          type: 'asset',
          fileName: SHARE_VIEWER_JSON,
          source: JSON.stringify({ files: (await building).files }),
        })
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!(req.url ?? '').split('?')[0].endsWith(`/${SHARE_VIEWER_JSON}`)) return next()
        try {
          const { files } = await buildShareViewer({ root, version })
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ files }))
        } catch (err) {
          next(err)
        }
      })
    },
  }
}
