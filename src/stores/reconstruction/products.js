// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import {
  resolveOrthoStyle,
  isDefaultOrthoStyle,
  resolveDemStyle,
  describeDemStyle,
} from '../../core/products/productStyle.js'
import { demPreview as workerDemPreview, isAbort } from '../../workers/computeClient.js'
import * as opfs from '../../utils/opfs.js'
import { productMapBlocker } from '../../core/products/productLayers.js'
import { editCommand } from '../../core/help/consoleEdits.js'
import { cleanNote, noteGist, noteForCommand } from '../../core/notes.js'
import { render } from '../../core/i18n/index.js'

// The computed raster products (DEMs and orthophotos, several of each, one of each
// kind the main one) as records, split out of useReconstructionStore: renaming,
// symbology, the main product, their map-layer state, saving and removal. Generating
// them is reconstruction/productRuns.js.
//
// Every product opens in its own tab and can go on the map (`productLayers` is keyed
// by product id); the MAIN one of a kind is what the next step uses.
//
// Deps are the store's own refs and helpers; the store keeps the state.
export function createProducts({
  rasterProducts,
  mainProductIds,
  putRasterProduct,
  dem,
  ortho,
  isPersisting,
  log,
  save,
  productLayers,
  projects,
  withPreviewUrl,
}) {
  const fallbackName = (kind) => (kind === 'ortho' ? 'Orthophoto' : 'DEM')
  const productById = (id) => rasterProducts.value.find((p) => p.id === id) ?? null
  function productForKind(kind) {
    if (kind === 'dem') return dem.value
    if (kind === 'ortho') return ortho.value
    return null
  }
  // Swap one record for its new version (a new object, so shallow-ref users update).
  function replaceRecord(next) {
    rasterProducts.value = rasterProducts.value.map((p) => (p.id === next.id ? next : p))
  }

  // Names are labels only: tabs, layers and files key off the id.
  function renameProduct(id, name) {
    const product = productById(id)
    const trimmed = name?.trim()
    if (!product || !trimmed || trimmed === product.name) return false
    const previous = product.name || fallbackName(product.kind)
    const renamed = { ...product, name: trimmed }
    replaceRecord(renamed)
    log(`Renamed product "${previous}" → "${trimmed}"`, 'info', 'Products', {
      channel: 'activity',
      command: editCommand('product rename', [previous, trimmed]),
    })
    saveProductRecord(renamed)
    return true
  }

  // Right-click ▸ Note… (core/notes.js): a DEM's or orthophoto's note; blank removes it.
  function setProductNote(id, text) {
    const product = productById(id)
    const note = cleanNote(text)
    if (!product || note === (product.note ?? '')) return false
    const name = product.name || fallbackName(product.kind)
    const next = { ...product, note: note || null }
    replaceRecord(next)
    log(note ? `Note on "${name}": ${noteGist(note)}` : `Note on "${name}" removed`, 'info', 'Products', {
      channel: 'activity',
      command: editCommand('product note', note ? [name, noteForCommand(note)] : [name]),
    })
    saveProductRecord(next)
    return true
  }

  // Right-click ▸ Set as main: what the next build uses.
  function setMainProduct(id) {
    const product = productById(id)
    if (!product || mainProductIds.value[product.kind] === id) return false
    mainProductIds.value = { ...mainProductIds.value, [product.kind]: id }
    log(`Main ${product.kind === 'ortho' ? 'orthophoto' : 'DEM'} → "${product.name}"`, 'info', 'Products', {
      channel: 'activity',
      command: editCommand('product main', [product.name]),
    })
    save()
    return true
  }

  // Products ▸ Symbology… — display only (core/products/productStyle.js). An ortho's
  // adjustments apply at draw time, so the record just carries them; a DEM's preview
  // PNG is re-baked from its heights in the worker, and the record (with its new
  // preview URL) replaces the old one only if the DEM was not rebuilt meanwhile AND
  // no newer style was applied since: two quick Applies bake concurrently, and the
  // older one finishing last must not overwrite the newer (per-product sequence token).
  const productStyleSeq = new Map()
  // A style as the console's `product style` takes it: its plain fields as key=value.
  const styleFields = (style) =>
    Object.entries(style)
      .filter(([, v]) => v != null && typeof v !== 'object')
      .map(([k, v]) => `${k}=${v}`)

  async function setProductStyle(id, style, { retry = true } = {}) {
    const product = productById(id)
    if (!product) return false
    const seq = (productStyleSeq.get(id) ?? 0) + 1
    productStyleSeq.set(id, seq)
    const label = product.name || fallbackName(product.kind)
    if (product.kind === 'ortho') {
      const next = resolveOrthoStyle(style)
      const { style: _old, ...rest } = product
      const styled = isDefaultOrthoStyle(next) ? rest : { ...rest, style: next }
      replaceRecord(styled)
      log(
        `${label}: brightness ${next.brightness}, contrast ${next.contrast}, gamma ${next.gamma}`,
        'info',
        'Products',
        { channel: 'activity', command: editCommand('product style', [label, styleFields(next)]) },
      )
      saveProductRecord(styled)
      return true
    }
    const next = resolveDemStyle(style)
    try {
      const { previewBlob } = await workerDemPreview({
        style: next,
        grid: {
          width: product.width,
          height: product.height,
          data: product.data,
          mask: product.mask,
          gsd: product.gsd,
          zMin: product.zMin,
          zMax: product.zMax,
        },
      })
      const now = productById(id)
      if (seq !== productStyleSeq.get(id) || now?.createdAt !== product.createdAt) return false
      const { previewUrl: _url, ...rest } = now
      const styled = withPreviewUrl({ ...rest, style: next, previewBlob })
      replaceRecord(styled)
      log(`${label}: ${describeDemStyle(next, product)}`, 'info', 'Products', {
        channel: 'activity',
        command: editCommand('product style', [label, styleFields(next)]),
      })
      saveProductRecord(styled)
      return true
    } catch (err) {
      // The Cancel of a run beside it ended the workers, not the user this: baked again.
      if (isAbort(err) && retry && seq === productStyleSeq.get(id)) return setProductStyle(id, style, { retry: false })
      // A superseded bake's failure is moot — the newer Apply reports its own.
      if (seq === productStyleSeq.get(id)) log(`${label} symbology failed: ${err?.message ?? err}`, 'error', 'Products')
      return false
    }
  }

  // Persist a DEM/ortho. A record with a COG (every ortho; a DEM past one plane) is
  // then pointed at the committed file (if it is still the same build), so the
  // worker's in-memory Blob can go and the next save reuses the file instead of
  // rewriting it.
  // Only the LATEST save of a product may do that: an earlier one's file is collected
  // by the next.
  const productSaveSeq = new Map()
  function saveProductRecord(record) {
    if (!isPersisting()) return
    const projectId = projects.currentProjectId
    const seq = (productSaveSeq.get(record.id) ?? 0) + 1
    productSaveSeq.set(record.id, seq)
    opfs
      .saveProduct(projectId, record.kind, record)
      .then((saved) => {
        if (!saved?.cogSaved || seq !== productSaveSeq.get(record.id) || projectId !== projects.currentProjectId) return
        const now = productById(record.id)
        if (now && now.createdAt === record.createdAt)
          replaceRecord({ ...now, cog: saved.cog, cogSaved: saved.cogSaved })
      })
      .catch(() => {})
  }

  // Show/hide a DEM/ortho on the map. Refused (logged, false) when the product
  // cannot be placed — the ribbon and sidebar grey the toggle for the same reason,
  // from the same productMapBlocker.
  function setProductVisible(id, visible) {
    const product = productById(id)
    if (!product) return false
    const blocker = visible ? productMapBlocker(product) : null
    if (blocker) {
      log(`Map: ${render(blocker)}`, 'warn', 'Products')
      return false
    }
    const prev = productLayers.value[id] ?? { visible: false, opacity: 1 }
    if (prev.visible === !!visible) return true
    productLayers.value = { ...productLayers.value, [id]: { ...prev, visible: !!visible } }
    log(
      `${product.name || fallbackName(product.kind)} ${visible ? 'shown on' : 'hidden from'} the map`,
      'info',
      'Products',
      { channel: 'activity', command: editCommand(`product ${visible ? 'show' : 'hide'}`, [product.name]) },
    )
    save()
    return true
  }
  function setProductOpacity(id, opacity) {
    const prev = productLayers.value[id] ?? { visible: false, opacity: 1 }
    const next = Math.min(1, Math.max(0, Number(opacity)))
    if (!Number.isFinite(next) || next === prev.opacity) return
    productLayers.value = { ...productLayers.value, [id]: { ...prev, opacity: next } }
    save()
  }

  // Removing the main product makes the newest one left of its kind the main one
  // (core/products/productSet.js mainOf).
  async function removeProduct(id) {
    const product = productById(id)
    if (!product) return false
    const { kind } = product
    const name = product.name || fallbackName(kind)
    rasterProducts.value = rasterProducts.value.filter((p) => p.id !== id)
    if (productLayers.value[id]) {
      const { [id]: _removed, ...rest } = productLayers.value
      productLayers.value = rest
    }
    if (mainProductIds.value[kind] === id) {
      const { [kind]: _main, ...rest } = mainProductIds.value
      mainProductIds.value = rest
    }
    save()
    if (isPersisting()) await opfs.deleteProduct(projects.currentProjectId, id).catch(() => {})
    log(`Removed product "${name}"`, 'info', 'Products', {
      channel: 'activity',
      command: editCommand('product remove', [name]),
    })
    return true
  }

  // Co-register DEM… applied to the DEM: a copy of `source` with the co-registered
  // origin and heights (core/products/demCoregistration.js coregisterDemGrid), added as
  // the main DEM beside it, its preview in the source's symbology. `coregistration`
  // records what moved it (Show information). → the new record.
  async function addCoregisteredDem(source, grid, coregistration) {
    const style = resolveDemStyle(source.style)
    const { previewBlob } = await workerDemPreview({
      style,
      grid: {
        width: source.width,
        height: source.height,
        data: grid.data,
        mask: source.mask,
        gsd: grid.gsd ?? source.gsd,
        zMin: grid.zMin,
        zMax: grid.zMax,
      },
    })
    const { id: _id, name: _name, previewUrl: _url, ...rest } = source
    const record = putRasterProduct(
      withPreviewUrl({ ...rest, ...grid, previewBlob, createdAt: Date.now(), coregistration }),
      { name: `${source.name || fallbackName('dem')} (co-registered)` },
    )
    saveProductRecord(record)
    return record
  }

  return {
    productById,
    productForKind,
    addCoregisteredDem,
    renameProduct,
    setProductNote,
    setMainProduct,
    setProductStyle,
    saveProductRecord,
    setProductVisible,
    setProductOpacity,
    removeProduct,
    productSaveSeq,
  }
}
