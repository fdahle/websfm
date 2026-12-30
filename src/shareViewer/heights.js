// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The reduced height grid of a shared page (core/products/webTiles.js packHeights): 16-bit
// steps on the pixels of one Web Mercator zoom. Pure.
import { HEIGHT_NONE, TILE, lonLatToTile } from '../core/products/webTiles.js'

/** grid: share.json's map.heights; data: its Uint16Array. → the height at (lon°, lat°), or null. */
export function heightAt(grid, data, lon, lat) {
  const [tx, ty] = lonLatToTile(lon, lat, grid.zoom)
  const world = TILE * 2 ** grid.zoom
  // Over the 180° meridian the grid's columns run past an end of the map.
  const c = (((Math.floor(tx * TILE) - grid.x0) % world) + world) % world
  const r = Math.floor(ty * TILE) - grid.y0
  if (c >= grid.width || r < 0 || r >= grid.height) return null
  const v = data[r * grid.width + c]
  return v === HEIGHT_NONE ? null : grid.min + v * grid.step
}
