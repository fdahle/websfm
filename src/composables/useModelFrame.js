import { shallowRef, watch } from 'vue'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { frameFromSpec } from '../core/products/frameSpec.js'

// The sparse model's local frame, seen from above: the frame local products are
// built in and View ▸ Map ▸ Model Frame shows. Resolved through THE resolver
// (effectiveFrameSpec, as every product is) and rebuilt exactly as the products worker
// would build it (frameSpec.js). Async because the resolver is; a token drops stale
// answers. → shallowRef({ frame, unit } | null), null while there is no model.
export function useModelFrame() {
  const recon = useReconstructionStore()
  const modelFrame = shallowRef(null)
  let token = 0
  watch(
    [() => recon.mainSparseCloud, () => recon.currentFrameSignature, () => recon.orientation],
    async () => {
      const t = ++token
      const cloud = recon.mainSparseCloud
      if (!cloud?.cameras?.size) {
        modelFrame.value = null
        return
      }
      try {
        const resolved = await recon.effectiveFrameSpec({ crs: 'local' })
        if (t !== token) return
        const frame = frameFromSpec(resolved.frameSpec, [...cloud.cameras.values()], cloud.points ?? [])
        modelFrame.value = { frame, unit: resolved.unit === 'm' ? 'm' : 'model units' }
      } catch {
        if (t === token) modelFrame.value = null
      }
    },
    { immediate: true },
  )
  return modelFrame
}
