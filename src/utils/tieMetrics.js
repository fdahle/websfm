// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A sparse model's per-point measures (core/sfm/gradualSelection.js sparsePointMetrics:
// reprojection error, views, intersection angle) for colouring its tie points (Symbology
// ▸ Colour by, core/products/cloudStyle.js TIE_FIELDS). Computed once per model in a
// worker and kept with the model's points, which a model never mutates; the viewer and
// the Symbology dialog read the same copy. `tieMetricsVersion` moves when one lands.
import { shallowRef } from 'vue'
import { sparseMetrics } from '../workers/computeClient.js'
import { packSparseCloud } from '../core/sfm/resultCodec.js'

const cache = new WeakMap() // points → metrics | Promise
export const tieMetricsVersion = shallowRef(0)

/** The measures of a sparse cloud, or null while they are not computed. */
export function tieMetricsOf(cloud) {
  const hit = cloud?.points ? cache.get(cloud.points) : null
  return hit && !(hit instanceof Promise) ? hit : null
}

/** Compute them (once per model); resolves to the measures, or null when it failed. */
export function loadTieMetrics(cloud) {
  const points = cloud?.points
  if (!points) return Promise.resolve(null)
  const hit = cache.get(points)
  if (hit) return hit instanceof Promise ? hit : Promise.resolve(hit)
  const run = sparseMetrics(packSparseCloud(cloud).result)
    .then((metrics) => {
      cache.set(points, metrics)
      tieMetricsVersion.value++
      return metrics
    })
    .catch(() => {
      cache.delete(points)
      return null
    })
  cache.set(points, run)
  return run
}
