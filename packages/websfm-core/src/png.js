// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// RGBA pixels as a PNG, for where there is no canvas to encode a picture (Node).
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  let crc = 0xffffffff
  for (let i = 4; i < 8 + data.length; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8)
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0)
  return out
}

/** { data, width, height } → a PNG Blob. */
export async function pngBlob({ data, width, height }) {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 6], 8) // 8 bits, RGBA
  // Each row says how it is filtered: here as the difference to the pixel on its left.
  const rows = new Uint8Array((4 * width + 1) * height)
  for (let y = 0, o = 0, i = 0; y < height; y++) {
    rows[o++] = 1
    for (let x = 0; x < 4 * width; x++, i++) rows[o++] = data[i] - (x < 4 ? 0 : data[i - 4])
  }
  const packed = new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate')))
  const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)
  const parts = [signature, chunk('IHDR', header), chunk('IDAT', new Uint8Array(await packed.arrayBuffer()))]
  return new Blob([...parts, chunk('IEND', new Uint8Array(0))], { type: 'image/png' })
}
