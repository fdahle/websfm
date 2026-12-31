// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as opfs from '../opfs.js'
import { discardAllPersistenceFailures } from '../persistence.js'
import { memoryDir, memoryNavigator } from '../testing/memoryFs.js'
import { descriptorLoader } from '../../stores/matching/retrievalRun.js'

const PROJECT = 'p1'
let root
const full = () => {
  throw new DOMException('The disk is full', 'QuotaExceededError')
}
beforeEach(() => {
  root = memoryDir()
  vi.stubGlobal('navigator', memoryNavigator(root))
})
afterEach(() => {
  discardAllPersistenceFailures()
  vi.unstubAllGlobals()
})

it('a write that failed leaves no empty file, which would read as a photo without features', async () => {
  root.disk.refuse = full
  await expect(opfs.saveDescriptors(PROJECT, 'a', new Uint8Array(128))).rejects.toThrow(/Storage is full/)
  root.disk.refuse = null
  expect(await opfs.loadDescriptors(PROJECT, 'a')).toBeNull()
})

it('a write that failed leaves the file that was there', async () => {
  await opfs.saveDescriptors(PROJECT, 'a', new Uint8Array(128).fill(7))
  root.disk.refuse = full
  await expect(opfs.saveDescriptors(PROJECT, 'a', new Uint8Array(256))).rejects.toThrow()
  root.disk.refuse = null
  expect(await opfs.loadDescriptors(PROJECT, 'a')).toEqual(new Uint8Array(128).fill(7))
})

it('descriptors still in memory are read before the file, which holds those of an earlier detection', async () => {
  await opfs.saveDescriptors(PROJECT, 'a', new Uint8Array(128).fill(7))
  const load = descriptorLoader({ projectId: PROJECT, persisting: true })
  const photo = { uuid: 'a', detector: 'superpoint', descDim: 128 }
  expect((await load(photo))[0]).not.toBe((await load({ ...photo, descriptors: new Float32Array(128).fill(0.5) }))[0])
  expect((await load({ ...photo, descriptors: new Float32Array(128).fill(0.5) }))[0]).toBe(0.5)
})
