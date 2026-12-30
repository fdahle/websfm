// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { shallowRef, watch } from 'vue'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { frameFromSpec, describeFrame } from '../core/products/frameSpec.js'

// The frame a product is built in, resolved through THE resolver (effectiveFrameSpec,
// as every product is) and rebuilt exactly as the products worker would build it
// (frameSpec.js). `georef`: the project CRS when a georeference is fitted for it (none
// is fitted on the way), else the local frame; without it, always the local frame.
// → { frame, spec, unit, crs, georef } | null (no sparse model, or no frame to be had).
// `spec` is the serialisable descriptor (describeFrame) a worker rebuilds the same frame
// from; `unit` is the CRS's linear unit, 'm' or 'model units'.
export async function resolveModelFrame(recon, { georef = false } = {}) {
  const cloud = recon.mainSparseCloud
  if (!cloud?.cameras?.size) return null
  const resolved = await recon.effectiveFrameSpec(georef ? {} : { crs: 'local' })
  const frame = frameFromSpec(resolved.frameSpec, [...cloud.cameras.values()], cloud.points ?? [])
  return {
    frame,
    spec: describeFrame(frame, resolved.frameSpec),
    unit: resolved.unit === 'model' ? 'model units' : resolved.unit,
    crs: resolved.crs,
    georef: resolved.source === 'georef' && resolved.crs !== 'local',
  }
}

// The sparse model's local frame, seen from above: the frame local products are
// built in and View ▸ Map ▸ Model Frame shows. Async because the resolver is; a token
// drops stale answers. → shallowRef({ frame, unit, … } | null), null while there is no model.
export function useModelFrame() {
  const recon = useReconstructionStore()
  const modelFrame = shallowRef(null)
  let token = 0
  watch(
    [() => recon.mainSparseCloud, () => recon.currentFrameSignature, () => recon.orientation],
    async () => {
      const t = ++token
      try {
        const resolved = await resolveModelFrame(recon)
        if (t === token) modelFrame.value = resolved
      } catch {
        if (t === token) modelFrame.value = null
      }
    },
    { immediate: true },
  )
  return modelFrame
}
