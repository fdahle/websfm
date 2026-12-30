// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Datum grid files (core/crs.js ▸ Datum grids): a grid the user picks for the grid name a
// CRS definition gives, read into proj4, stored in app storage for every later session
// and project, and removed again from Settings ▸ Storage.
import { ref } from 'vue'
import { addDatumGrid, forgetDatumGrids } from '../core/crs.js'
import * as opfs from '../utils/opfs.js'
import { useLog } from './useLog.js'
import { pluralize } from '../core/textFormat.js'
import { pickFiles, FILE_PICKERS } from '../utils/pickFiles.js'

// Bumped whenever a grid is added or removed, so what shows a CRS's grid state redraws.
export const datumGridTick = ref(0)

// A file the user chooses, or null when the picker is closed without one.
const chooseFile = () =>
  new Promise((resolve) => {
    pickFiles(FILE_PICKERS.datumGrid, (e) => resolve(e.target.files?.[0] ?? null))
    // The picker gives no event on every browser when closed empty: a later pick wins.
    window.addEventListener('focus', () => setTimeout(() => resolve(null), 1000), { once: true })
  })

/**
 * Load a grid file for `name` (the grid a definition names): `file` as given, else
 * one the user picks. → the codes that now use it, or null when nothing was chosen.
 * Throws a message when the file is not a grid; storing it may fail on its own (the
 * grid then serves this session only, and the log says so).
 */
export async function loadDatumGridFile(name, file = null) {
  const { log } = useLog()
  file ??= await chooseFile()
  if (!file) return null
  const bytes = await file.arrayBuffer()
  const { subgrids, nodes, codes } = await addDatumGrid(name, bytes)
  let stored = true
  try {
    await opfs.writeDatumGrid(name, bytes)
  } catch (err) {
    stored = false
    log(`Saving datum grid "${name}" failed: ${err?.message ?? err}; it serves this session only`, 'warn', 'Import')
  }
  datumGridTick.value++
  log(
    `Datum grid "${name}" loaded from "${file.name}": ${pluralize(subgrids, 'subgrid')}, ` +
      `${nodes.toLocaleString('en')} nodes` +
      (codes.length ? `; ${codes.join(', ')} now ${codes.length > 1 ? 'transform' : 'transforms'} with it` : '') +
      (stored ? '' : ' (not saved)'),
    'info',
    'Import',
  )
  return codes
}

/** Remove every stored grid; the CRSs that used one go back to their Helmert stand-in. */
export async function removeDatumGrids() {
  await opfs.removeDatumGrids()
  forgetDatumGrids()
  datumGridTick.value++
}
