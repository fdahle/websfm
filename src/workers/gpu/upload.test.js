// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { GPU_UPLOAD_CHUNK_BYTES, writeBufferChunked, writeR8TextureLayerChunked } from './upload.js'

function mockDevice() {
  const events = []
  return {
    events,
    queue: {
      writeBuffer: vi.fn((buffer, bufferOffset, data, dataOffset, size) => {
        const slice = Array.from(data.subarray(dataOffset, dataOffset + size))
        events.push({ op: 'writeBuffer', buffer, bufferOffset, size, slice })
      }),
      writeTexture: vi.fn((dest, data, layout, extent) => {
        const len = layout.bytesPerRow * (extent.height - 1) + extent.width
        const slice = Array.from(data.subarray(layout.offset, layout.offset + len))
        events.push({ op: 'writeTexture', dest, layout, extent, slice })
      }),
      submit: vi.fn((cmds) => {
        events.push({ op: 'submit', count: cmds.length })
      }),
    },
  }
}

describe('writeBufferChunked', () => {
  it('defaults to 4 MiB slices', () => {
    expect(GPU_UPLOAD_CHUNK_BYTES).toBe(4 * 2 ** 20)
  })

  it('does nothing for an empty buffer', () => {
    const dev = mockDevice()
    expect(writeBufferChunked(dev, 'buf', new Uint8Array(0), 0, 8)).toBe(0)
    expect(dev.events).toEqual([])
  })

  it('slices TypedArray subarrays by byte offset and submits after every slice', () => {
    const dev = mockDevice()
    // Backing buffer has a 4-byte prefix and suffix that must not be uploaded.
    const backing = new Float32Array([99, 1, 2, 3, 4, 5, 88])
    const sub = backing.subarray(1, 6) // 5 floats = 20 bytes
    const submits = writeBufferChunked(dev, 'buf', sub, 16, 8)
    expect(submits).toBe(3)
    expect(dev.events.map((e) => (e.op === 'submit' ? 'submit' : `${e.bufferOffset}+${e.size}`))).toEqual([
      '16+8',
      'submit',
      '24+8',
      'submit',
      '32+4',
      'submit',
    ])
    const reassembled = new Float32Array(
      new Uint8Array(dev.events.filter((e) => e.op === 'writeBuffer').flatMap((e) => e.slice)).buffer,
    )
    expect(Array.from(reassembled)).toEqual([1, 2, 3, 4, 5])
  })

  it('pads a trailing slice whose byte length is not a multiple of 4', () => {
    const dev = mockDevice()
    const submits = writeBufferChunked(dev, 'ibuf', new Uint16Array([7, 8, 9]), 0, 16)
    expect(submits).toBe(1)
    expect(dev.events[0]).toMatchObject({ op: 'writeBuffer', bufferOffset: 0, size: 8 })
    expect(new Uint8Array(dev.events[0].slice).subarray(0, 6)).toEqual(
      new Uint8Array(new Uint16Array([7, 8, 9]).buffer),
    )
  })
})

describe('writeR8TextureLayerChunked', () => {
  it('splits a layer into row bands under chunkBytes and submits each band', () => {
    const dev = mockDevice()
    const w = 5,
      h = 5
    const backing = new Uint8Array(30)
    for (let i = 0; i < 25; i++) backing[2 + i] = i + 1
    const gray = backing.subarray(2, 27)
    // chunkBytes = 12 → floor(12 / 5) = 2 rows per band → bands of 2, 2, 1 rows.
    const submits = writeR8TextureLayerChunked(dev, 'tex', gray, w, h, 3, 12)
    expect(submits).toBe(3)
    const writes = dev.events.filter((e) => e.op === 'writeTexture')
    expect(writes.map((e) => ({ origin: e.dest.origin, offset: e.layout.offset, h: e.extent.height }))).toEqual([
      { origin: [0, 0, 3], offset: 0, h: 2 },
      { origin: [0, 2, 3], offset: 10, h: 2 },
      { origin: [0, 4, 3], offset: 20, h: 1 },
    ])
    expect(writes.flatMap((e) => e.slice)).toEqual(Array.from(gray))
    expect(dev.events.filter((e) => e.op === 'submit')).toHaveLength(3)
  })

  it('still progresses one row at a time when a single row exceeds chunkBytes', () => {
    const dev = mockDevice()
    const submits = writeR8TextureLayerChunked(dev, 'tex', new Uint8Array(12), 6, 2, 0, 4)
    expect(submits).toBe(2)
  })
})
