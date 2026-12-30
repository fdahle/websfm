// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The published methods one project's run used, for the Quality Report's "Methods and
// references" section — what a methods section of a paper would cite. Pure: the
// composable (useQualityReport.js) reads the project's state into the flags below.
//
// Each step names what WebSfM ran and the keys of core/help/references.js it follows;
// a step the project has not reached is left out. The words are in the language the
// report is exported in (`lang`, English by default); a method's own name stays as published.
import { msg } from '../i18n/msg.js'
import { render } from '../i18n/index.js'

const DETECTORS = {
  sift: { method: msg('qualityExport.method.sift'), refs: ['lowe2004', 'arandjelovic2012'] },
  superpoint: { method: 'SuperPoint', refs: ['detone2018'] },
  disk: { method: 'DISK', refs: ['tyszkiewicz2020'] },
  aliked: { method: 'ALIKED', refs: ['zhao2023'] },
}

/**
 * @param {{
 *   detector?: string|null, matcher?: string|null, verifier?: string|null, pairing?: string|null,
 *   sparse?: boolean, fisheye?: boolean, georef?: boolean, demHold?: boolean, dense?: boolean,
 *   denseViewSelection?: string|null, densePlanarPrior?: boolean, denseGeomPass?: boolean,
 *   mesh?: boolean, textured?: boolean, dem?: boolean, demFill?: string|null,
 *   coregistration?: { horizontal?: boolean, vertical?: boolean, tilt?: string }|null,
 *   ortho?: { blend?: string, seamline?: string, seamBlend?: string, colourBalance?: boolean }|null,
 *   groundClassified?: boolean, aboveGroundClassified?: boolean,
 * }} f
 * @param {string} [lang] the report's language
 * @returns {{ step: string, method: string, refs: string[] }[]}
 */
export function methodsUsed(f = {}, lang = 'en') {
  const say = (key, p) => render(msg(`qualityExport.method.${key}`, p), lang)
  const out = []
  const push = (step, method, refs) =>
    out.push({ step: render(msg(`qualityExport.step.${step}`), lang), method: render(method, lang), refs })
  const det = DETECTORS[f.detector]
  if (det) push('features', det.method, det.refs)
  if (f.pairing === 'retrieval') push('pairs', say('retrieval'), ['jegou2010', 'arandjelovic2013'])
  if (f.matcher) {
    if (f.matcher === 'lightglue') push('matching', 'LightGlue', ['lindenberger2023'])
    else if (f.matcher === 'flexglue') push('matching', 'FlexGlue', ['lindenberger2026'])
    else push('matching', say('nn'), ['lowe2004'])
    const magsac = f.verifier === 'magsac'
    push(
      'verification',
      say(magsac ? 'magsac' : 'ransac'),
      magsac ? ['barath2020', 'hartley1997'] : ['fischler1981', 'hartley1997'],
    )
  }
  if (f.sparse) {
    push('sfm', say('sfm'), [
      'schonberger2016',
      'nister2004',
      'stewenius2006',
      'persson2018',
      'triggs2000',
      'agarwal2010',
      'hartley2004',
    ])
    push('lens', say(f.fisheye ? 'fisheye' : 'brown'), [f.fisheye ? 'kannala2006' : 'brown1966'])
  }
  if (f.rollingShutter) push('rollingShutter', say('rollingShutter'), ['vautherin2016'])
  if (f.demHold) push('demHold', say('demHold'), [])
  if (f.georef) push('georef', say('georef'), ['horn1987'])
  if (f.dense) {
    const acmh = f.denseViewSelection === 'acmh'
    const parts =
      say(acmh ? 'acmh' : 'checkerboard') +
      (f.densePlanarPrior ? say('planar') : '') +
      (f.denseGeomPass ? say('geomPass') : '')
    push('dense', say('dense', { parts }), [
      'bleyer2011',
      'galliani2015',
      'schonberger2016b',
      ...(acmh ? ['xu2019'] : []),
      ...(f.densePlanarPrior ? ['xu2020'] : []),
    ])
  }
  if (f.groundClassified) push('ground', say('csf'), ['zhang2016'])
  if (f.aboveGroundClassified) push('classes', say('classes'), ['weinmann2015', 'woebbecke1995'])
  if (f.mesh) push('mesh', say('poisson'), ['kazhdan2013'])
  if (f.textured) push('texture', say('texture'), ['waechter2014'])
  if (f.dem && f.demFill === 'idw') push('dem', say('idw'), ['shepard1968'])
  if (f.coregistration) {
    const c = f.coregistration
    const parts = [
      c.horizontal && say('coregH'),
      c.vertical && say('coregV'),
      c.tilt && c.tilt !== 'off' && say(c.tilt === 'plane' ? 'tiltPlane' : 'tiltQuad'),
    ].filter(Boolean)
    push('coreg', say('coreg', { parts: parts.join(', ') }), [...(c.horizontal ? ['nuth2011'] : []), 'xdem2026'])
  }
  if (f.ortho) {
    const o = f.ortho
    if (o.blend && o.blend !== 'mosaic') {
      push('ortho', say('blend', { blend: o.blend }), [])
    } else {
      const parts = [],
        refs = []
      if (o.seamline === 'graphcut') {
        parts.push(say('graphcut'))
        refs.push('boykov2001', 'boykov2004')
      } else if (o.seamline) parts.push(say('seamlines', { name: o.seamline }))
      if (o.colourBalance) {
        parts.push(say('gains'))
        refs.push('brown2007')
      }
      if (o.seamBlend === 'multiband') {
        parts.push(say('multiband'))
        refs.push('burt1983')
      } else if (o.seamBlend) parts.push(say('seams', { name: o.seamBlend }))
      push('ortho', say('mosaic', { parts: parts.join(', ') || say('mosaicPlain') }), refs)
    }
  }
  return out
}
