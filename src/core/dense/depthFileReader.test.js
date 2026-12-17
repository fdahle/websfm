import { describe, it, expect } from 'vitest'
import { readWhole } from './depthFileReader.js'

// A large plane is read in pieces into one array: every byte where it was, whatever the
// chunk size, also when the last chunk is short.
describe('readWhole', () => {
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 37 + 11) % 251)
  it.each([
    [7, 0],
    [100, 0],
    [1000, 0],
    [64, 10_000],
  ])('chunks of %i B (whole up to %i B) give the file as it is', async (chunkBytes, wholeMax) => {
    const out = await readWhole(new Blob([bytes]), { chunkBytes, wholeMax })
    expect(out).toBeInstanceOf(ArrayBuffer)
    expect([...new Uint8Array(out)]).toEqual([...bytes])
  })
})
