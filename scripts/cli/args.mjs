// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The command line's arguments (websfm.mjs): plain functions, tested in args.test.mjs.
import { parseRunArgs, stageName } from '../../src/core/help/consoleRun.js'
import { SCRIPT_EXPORTS, scriptExportSettings } from '../../src/core/exportFormats.js'

export const HELP = `websfm: photos in, clouds, maps and meshes out, without a window.

  npm run cli -- <folder of photos> [options]

  --run "<steps>"      What to run, as the app's console takes it after "run":
                         "detect preset=low match sparse depth quality=low dense"
                       Default for aerial photos:  ${'detect match sparse depth dense dem ortho'}
                       and for an object:          ${'detect match sparse depth dense mesh texture'}
                       "--run help" lists the steps, "--run help <step>" its settings.
  --out <folder>       Where the files go. Default: <folder of photos>-websfm
  --export <list>      What to write, as kind or kind:format, with commas: "cloud:laz,dem,ortho:cog"
                       Default: all that was made. "--export help" lists kinds and formats.
  --type <type>        aerial (default) or object
  --crs <EPSG:code>    Coordinates of the results. Default: the UTM zone of the photos' GPS
  --name <name>        The project's name, which the files get. Default: the folder's name
  --show               Show the app while it works; the graphics card is then used (Linux)
  --no-gpu             Compute on the processor
  --workers <number>   Photos and maps worked on at a time. Default: by the processor's cores
  --app <address>      A running WebSfM to use, instead of building this copy
  --help`

export const DEFAULT_RUN = {
  aerial: 'detect match sparse depth dense dem ortho',
  object: 'detect match sparse depth dense mesh texture',
}
// What each step leaves to write, in its usual format.
const MADE = { sparse: ['sensors:csv', 'poses:csv'], dense: ['cloud:laz'], dem: ['dem:cog'], ortho: ['ortho:cog'] }
MADE.mesh = ['mesh:glb']

const VALUES = ['run', 'out', 'export', 'type', 'crs', 'name', 'app', 'workers']
const FLAGS = ['show', 'no-gpu', 'help']

/**
 * → { photos, run: [{ id, settings }], exports: [{ kind, format }], out, type, crs, name, app,
 *     workers, show, gpu } | { help: text } | { error }
 * `run`'s ids are window.websfm's (run_detect).
 */
export function parseCli(argv) {
  const o = {}
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--([a-z-]+)(?:=(.*))?$/s)
    if (!m) {
      rest.push(argv[i])
      continue
    }
    const [, key, inline] = m
    if (FLAGS.includes(key) && inline === undefined) o[key] = true
    else if (VALUES.includes(key)) {
      const value = inline ?? argv[++i]
      if (value === undefined) return { error: `--${key} needs a value` }
      o[key] = value
    } else return { error: `Unknown option ${argv[i]}. --help lists them` }
  }
  if (o.help) return { help: HELP }
  if (/^help\b/.test(o.run ?? '')) return { help: o.run }
  if (o.export === 'help')
    return { help: SCRIPT_EXPORTS.map((k) => `${k}: ${scriptExportSettings(k, null).formats.join(', ')}`).join('\n') }

  if (!rest.length) return { error: 'Which folder of photos? --help shows how it is used' }
  if (rest.length > 1) return { error: `One folder of photos, not ${rest.length}: ${rest.join(', ')}` }
  const type = o.type ?? 'aerial'
  if (!DEFAULT_RUN[type]) return { error: `--type is aerial or object, not "${type}"` }
  if (o.crs && !/^EPSG:\d+$/i.test(o.crs)) return { error: `--crs is a code such as EPSG:32632, not "${o.crs}"` }

  if (o.workers && !/^[1-9]\d*$/.test(o.workers)) return { error: `--workers is a whole number, not "${o.workers}"` }

  const tokens = (o.run ?? DEFAULT_RUN[type]).split(/\s+/).filter(Boolean)
  const { stages, error } = parseRunArgs(tokens)
  if (error) return { error }
  if (!stages.length) return { error: '--run names no step' }
  const names = stages.map((s) => stageName(s.id))

  const wanted = o.export ? o.export.split(/[\s,]+/).filter(Boolean) : names.flatMap((n) => MADE[n] ?? [])
  const exports = []
  for (const w of new Set(wanted)) {
    const [kind, format = null] = w.split(':')
    const r = scriptExportSettings(kind, format)
    if (r.error) return { error: r.error }
    exports.push({ kind, format: r.settings.format })
  }
  return {
    photos: rest[0],
    run: stages.map((s, i) => ({ id: `run_${names[i]}`, settings: s.settings })),
    exports,
    out: o.out ?? null,
    type,
    crs: o.crs?.toUpperCase() ?? null,
    name: o.name ?? null,
    app: o.app ?? null,
    workers: o.workers ? Number(o.workers) : null,
    show: !!o.show,
    gpu: !o['no-gpu'],
  }
}
