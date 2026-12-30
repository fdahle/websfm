// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

function check(ok, what) {
  if (!ok) throw new Error(`E57 read back: ${what}`)
}

// An E57 file read back by the standard's rules, written independently of the writer
// (core/io/e57.js) for its tests and the octree export's: the page checksums (bit by bit, checked on the standard check value), the
// header, the CompressedVector section and its data packets, and the XML.

export function crc32cBitwise(bytes) {
  let c = 0xffffffff
  for (const b of bytes) {
    c ^= b
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1
  }
  return (c ^ 0xffffffff) >>> 0
}

export function join(source) {
  const parts = [...source]
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

// → { file, logical (the content without checksums), header, xml, records }
export function readE57(file) {
  check(file.length % 1024 === 0, 'whole pages')
  const logical = new Uint8Array((file.length / 1024) * 1020)
  for (let p = 0; p < file.length / 1024; p++) {
    const page = file.subarray(p * 1024, p * 1024 + 1020)
    const stored = new DataView(file.buffer, file.byteOffset + p * 1024 + 1020, 4).getUint32(0, false)
    check(stored === crc32cBitwise(page), `page ${p} checksum`)
    logical.set(page, p * 1020)
  }
  const dv = new DataView(logical.buffer)
  const toLogical = (phys) => Math.floor(phys / 1024) * 1020 + (phys % 1024)
  const header = {
    signature: new TextDecoder().decode(logical.subarray(0, 8)),
    major: dv.getUint32(8, true),
    minor: dv.getUint32(12, true),
    length: Number(dv.getBigUint64(16, true)),
    xmlOffset: Number(dv.getBigUint64(24, true)),
    xmlLength: Number(dv.getBigUint64(32, true)),
    pageSize: Number(dv.getBigUint64(40, true)),
  }
  const xmlStart = toLogical(header.xmlOffset)
  const xml = new TextDecoder().decode(logical.subarray(xmlStart, xmlStart + header.xmlLength))
  // The XML ends where the header says: its root element closes, then whitespace only.
  check(xml.startsWith('<?xml') && /<\/e57Root>\s*$/.test(xml), 'the XML where the header says')
  const fileOffset = Number(/<points type="CompressedVector" fileOffset="(\d+)"/.exec(xml)[1])
  const recordCount = Number(/recordCount="(\d+)"/.exec(xml)[1])
  const s = toLogical(fileOffset)
  check(logical[s] === 1, 'a CompressedVector section')
  const sectionLength = Number(dv.getBigUint64(s + 8, true))
  const dataStart = toLogical(Number(dv.getBigUint64(s + 16, true)))
  check(Number(dv.getBigUint64(s + 24, true)) === 0, 'no index packet')
  // Data packets, one bytestream per field.
  const streams = []
  let o = dataStart
  while (o < s + sectionLength) {
    check(logical[o] === 1, 'a data packet')
    const len = dv.getUint16(o + 2, true) + 1
    check(len % 4 === 0 && len <= 65536, 'packet length')
    const count = dv.getUint16(o + 4, true)
    let b = o + 6 + 2 * count
    for (let k = 0; k < count; k++) {
      const n = dv.getUint16(o + 6 + 2 * k, true)
      ;(streams[k] ??= []).push(logical.slice(b, b + n))
      b += n
    }
    o += len
  }
  check(o === s + sectionLength, 'packets fill the section')
  const bytes = streams.map(join)
  for (let k = 0; k < 3; k++) bytes[k] ??= new Uint8Array(0) // no packet: an empty cloud
  const doubles = (u8) => new Float64Array(u8.buffer, 0, u8.length / 8)
  return {
    header,
    xml,
    recordCount,
    x: doubles(bytes[0]),
    y: doubles(bytes[1]),
    z: doubles(bytes[2]),
    rgb: bytes.slice(3),
  }
}
