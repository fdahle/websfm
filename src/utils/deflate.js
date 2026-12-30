// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// zlib (deflate) bytes through the browser's CompressionStream: a TIFF tile, a
// GeoPackage or ASCII grid's sidecar. Works on the main thread and in a worker.
export async function deflateBytes(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
