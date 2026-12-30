// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Build the table of towns the app names a project's place from (core/places.js):
// GeoNames' "cities5000", every populated place of 5,000 people or more (CC BY 4.0,
// https://www.geonames.org):
//
//   curl -O https://download.geonames.org/export/dump/cities5000.zip && unzip cities5000.zip
//   node scripts/build-places.mjs cities5000.txt
//
// Output public/places/places5000.bin.z, zlib-compressed:
//   Uint32 n
//   Int32 lat[n]  in 1e-4 degrees, sorted south to north, each stored as the difference
//                 from the one before (the first whole), which compresses far better
//   Int32 lon[n]  in 1e-4 degrees, in the same order
//   UTF-8 text    n lines "CC<tab>name": the ISO country code and the place's name
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { zlibSync } from 'fflate'

const [src] = process.argv.slice(2)
if (!src) throw new Error('usage: node scripts/build-places.mjs cities5000.txt')
const rows = []
for (const line of (await readFile(src, 'utf8')).split('\n')) {
  if (!line) continue
  const f = line.split('\t')
  // 1 name, 4 latitude, 5 longitude, 8 country code
  const lat = Math.round(Number(f[4]) * 1e4)
  const lon = Math.round(Number(f[5]) * 1e4)
  const name = f[1].replace(/[\t\n]/g, ' ').trim()
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !name) continue
  rows.push({ lat, lon, cc: f[8] || '', name })
}
rows.sort((a, b) => a.lat - b.lat || a.lon - b.lon)
const n = rows.length
const head = new Uint32Array([n])
const lat = new Int32Array(n)
const lon = new Int32Array(n)
for (let i = 0; i < n; i++) {
  lat[i] = i ? rows[i].lat - rows[i - 1].lat : rows[i].lat
  lon[i] = rows[i].lon
}
const text = new TextEncoder().encode(rows.map((r) => `${r.cc}\t${r.name}`).join('\n'))
const raw = new Uint8Array(4 + 8 * n + text.length)
raw.set(new Uint8Array(head.buffer), 0)
raw.set(new Uint8Array(lat.buffer), 4)
raw.set(new Uint8Array(lon.buffer), 4 + 4 * n)
raw.set(text, 4 + 8 * n)
const out = zlibSync(raw, { level: 9 })
await mkdir('public/places', { recursive: true })
await writeFile('public/places/places5000.bin.z', out)
console.log(`${n} places, ${(raw.length / 1e6).toFixed(2)} MB → ${(out.length / 1e6).toFixed(2)} MB`)
