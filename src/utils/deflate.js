// zlib (deflate) bytes through the browser's CompressionStream: a TIFF tile, a
// GeoPackage or ASCII grid's sidecar. Works on the main thread and in a worker.
export async function deflateBytes(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
