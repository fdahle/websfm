// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// scripts/live-files.mjs: the deploy stops when the site lacks a model the build needs.
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { filesNotLive } from '../../scripts/live-files.mjs'

const BYTES = Buffer.from('model weights')
const md5 = (b) => createHash('md5').update(b).digest('hex')
const FILE = 'models/a.onnx'
const FAST = { attempts: 3, waitMs: 1 }

let dir, server, live, answers, asked, encodings
beforeAll(async () => {
  dir = (await mkdtemp(join(tmpdir(), 'live-files-'))) + '/'
  await mkdir(dir + 'models')
  await writeFile(dir + FILE, BYTES)
  server = createServer((req, res) => {
    encodings.push(req.headers['accept-encoding'])
    const { status = 200, headers = {} } = answers[Math.min(asked++, answers.length - 1)]
    res.writeHead(status, headers).end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  live = `http://127.0.0.1:${server.address().port}`
})
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  await rm(dir, { recursive: true, force: true })
})
beforeEach(() => {
  asked = 0
  encodings = []
})

const served = (bytes, etag = md5(bytes)) => ({
  headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length, 'ETag': `"${etag}"` },
})
const check = () => filesNotLive(live, [FILE], dir, FAST)

describe('filesNotLive', () => {
  it('passes a file served with the same bytes', async () => {
    answers = [served(BYTES)]
    expect(await check()).toEqual([])
  })
  it('asks for the file uncompressed, as a compressed answer has no size', async () => {
    answers = [served(BYTES)]
    await check()
    expect(encodings).toEqual(['identity'])
  })
  it('names a file the site does not have', async () => {
    answers = [{ status: 404 }]
    expect(await check()).toEqual([{ file: FILE, state: 'new' }])
  })
  it("takes the app's page in place of a file for a missing file", async () => {
    answers = [{ headers: { 'Content-Type': 'text/html' } }]
    expect(await check()).toEqual([{ file: FILE, state: 'new' }])
  })
  it('names a file with other bytes, of another size or the same', async () => {
    answers = [served(Buffer.from('short'))]
    expect((await check())[0].state).toMatch(/5 bytes there, 13 here/)
    asked = 0
    answers = [served(Buffer.from('MODEL WEIGHTS'))]
    expect((await check())[0].state).toBe('same size, different bytes')
  })
  it('compares a multipart upload by its size, as its ETag is no MD5', async () => {
    answers = [served(BYTES, `${md5(Buffer.from('x'))}-2`)]
    expect(await check()).toEqual([])
  })
  it('asks again after a server error, and fails when it stays', async () => {
    answers = [{ status: 503 }, served(BYTES)]
    expect(await check()).toEqual([])
    asked = 0
    answers = [{ status: 503 }]
    await expect(check()).rejects.toThrow('HTTP 503')
    expect(asked).toBe(3)
  })
})
