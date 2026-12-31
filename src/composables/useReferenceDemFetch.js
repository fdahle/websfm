// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { useExternalStore } from '../stores/useExternalStore.js'
import { fetchGem15Mosaic } from '../workers/computeClient.js'
import { aroundPole, paddedBox } from '../core/copernicusDem.js'
import {
  GEM15_DATUM,
  GEM15_SIGMA,
  GEM15_VERSION,
  gem15Attribution,
  gem15Cells,
  gem15Url,
  utmOf,
} from '../core/gem15.js'
import { COP_DEM_TUNING } from '../core/tuning.js'
import { formatBytes } from '../core/formatBytes.js'
import { msg, userError } from '../core/i18n/msg.js'
import { demLonLatBox, fetchCopernicusDem, fetchCopernicusDemAround } from './useCopernicusDem.js'

// A free reference DEM fetched over a DEM (Co-register DEM) or around a project's camera
// positions and GCPs (Georeference ▸ Hold to a reference DEM), and imported with its datum
// and accuracy declared: the Copernicus DEM (useCopernicusDem.js), which covers all land,
// or GEM-15 (core/gem15.js), finer and newer but not everywhere.
export const REFERENCE_DEM_SOURCES = ['copernicus', 'gem15Dsm', 'gem15Dtm']

/**
 * `source`: one of REFERENCE_DEM_SOURCES; `over`: { dem } or { lonLats, name }.
 * → the imported reference DEM's record.
 */
export async function fetchReferenceDem(source, over, { onLog } = {}) {
  if (source === 'copernicus')
    return over.dem
      ? fetchCopernicusDem(over.dem, { onLog })
      : fetchCopernicusDemAround(over.lonLats, over.name, { onLog })
  const surface = source === 'gem15Dtm' ? 'dtm' : 'dsm'
  const bbox = over.dem ? await demLonLatBox(over.dem) : paddedBox(over.lonLats, { ...COP_DEM_TUNING, pad: 0.5 })
  if (!bbox) throw userError(msg('error.copernicus.noArea'))
  if (aroundPole(bbox)) throw userError(msg('error.gem15.noCell'))
  return fetchGem15(bbox, surface, over.dem?.name ?? over.name, { onLog })
}

// Whether a cell has a file: 404 is no coverage, and anything else a failure to say.
async function hasFile(href) {
  let res
  try {
    res = await fetch(href, { method: 'HEAD' })
  } catch {
    throw userError(msg('error.gem15.offline'))
  }
  if (res.status === 404) return false
  if (!res.ok) throw new Error(`GEM-15: the server answered ${res.status}`)
  return true
}

async function fetchGem15(bbox, surface, name, { onLog }) {
  const t0 = performance.now()
  // Asked before any file is, as a box can hold thousands of cells.
  const km = Math.max(bbox[3] - bbox[1], (bbox[2] - bbox[0]) * Math.cos((((bbox[1] + bbox[3]) / 2) * Math.PI) / 180))
  const maxKm = (COP_DEM_TUNING.gem15MaxPx * 15) / 1000
  if (km * 111.32 > maxKm) throw userError(msg('error.gem15.tooWide', { km: Math.round(km * 111.32), max: maxKm }))
  const cells = gem15Cells(bbox)
  const hrefs = cells.map((c) => gem15Url(c, surface))
  const there = await Promise.all(hrefs.map(hasFile))
  const found = hrefs.filter((_, i) => there[i])
  if (!found.length) throw userError(msg('error.gem15.noCell'))
  const crs = utmOf(bbox)
  const r = await fetchGem15Mosaic({ hrefs: found, bbox, crs, maxPx: COP_DEM_TUNING.gem15MaxPx })
  if (r.tooWide) throw userError(msg('error.gem15.tooWide', { km: r.tooWide, max: maxKm }))
  if (r.empty) throw userError(msg('error.gem15.noCell'))

  const external = useExternalStore()
  const label = surface === 'dtm' ? 'GEM-15 terrain' : 'GEM-15 surface'
  const file = new File([r.bytes], `${label} (${name}).tif`, { type: 'image/tiff' })
  const meta = await external.importRaster(file, { forceKind: 'dem', origin: `gem15-${surface}` })
  if (!meta) throw new Error('The fetched GEM-15 DEM could not be imported')
  await external.setRasterAccuracy(meta.id, { verticalAccuracy: GEM15_SIGMA[surface], verticalDatum: GEM15_DATUM })
  const missing = cells.length - found.length
  if (r.filled < 0.995)
    onLog?.(
      `${label} over "${name}" has no height for ${Math.max(1, Math.round((1 - r.filled) * 100))} % of the area` +
        `${missing ? ` (${missing} of ${cells.length} one-degree cells have no file)` : ''}: water, snow, or not ` +
        'covered. Tie points and DEM cells there are not compared with it',
      'warn',
      'Import',
    )
  onLog?.(
    `${label} over "${name}": ${r.width.toLocaleString('en')} × ${r.height.toLocaleString('en')} cells of 15 m in ${crs} ` +
      `from ${found.length} file${found.length === 1 ? '' : 's'} of ${GEM15_VERSION}, heights ${r.min.toFixed(0)}–` +
      `${r.max.toFixed(0)} m above EGM2008, ${formatBytes(r.bytes.byteLength)} in ` +
      `${((performance.now() - t0) / 1000).toFixed(1)} s, read on one worker. ${gem15Attribution()}.`,
    'success',
    'Import',
  )
  return meta
}
