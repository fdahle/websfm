// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The page a shared result opens in (Export ▸ Web Page): a header, the map and the 3D view,
// each loaded when it is first shown. A small program of its own, bundled apart from the app
// (scripts/share-viewer/vite-plugin.mjs): the export puts it in the folder beside the data,
// so a page works without websfm.app and keeps the viewer it was made with.
import { $, el, press, toggle } from './dom.js'
import { pickLanguage, words } from './text.js'

const lang = pickLanguage(navigator.languages)
const w = words(lang)
document.documentElement.lang = lang

const say = (text) => ($('message').textContent = text)

async function main() {
  // A page opened from disk may not read the files beside it.
  if (location.protocol === 'file:') return say(w.t('file'))
  say(w.t('loading'))
  const res = await fetch('share.json')
  if (!res.ok) throw new Error(`share.json: ${res.status}`)
  const share = await res.json()
  header(share)

  const views = {}
  const tabs = {}
  const names = [share.map && 'map', share.models?.length && 'model'].filter(Boolean)
  const show = async (name) => {
    for (const n of names) {
      $(n).hidden = n !== name
      if (tabs[n]) press(tabs[n], n === name)
      views[n]?.setActive(n === name)
    }
    if (!views[name]) {
      say(w.t('loading'))
      const page = { panel: el('div', { className: 'tools' }), readout: $('readout'), say, w }
      $('panel').append(page.panel)
      const open = name === 'map' ? (await import('./map.js')).openMap : (await import('./model.js')).openModel
      views[name] = open($(name), share, page)
      views[name].panel = page.panel
      say('')
      // Another tab may have been opened while this one loaded.
      views[name].setActive(!$(name).hidden)
    }
    for (const n of names) if (views[n]) views[n].panel.hidden = $(n).hidden
    $('readout').textContent = ''
  }
  if (names.length > 1)
    for (const n of names) {
      tabs[n] = toggle(w.t(n), () => show(n).catch(failed))
      $('tabs').append(tabs[n])
    }
  if (names.length) await show(names[0])
  // For the export's browser test, and for a page that embeds this one.
  window.websfmShare = { share, views, ready: true }
}

function header(share) {
  $('title').textContent = share.title
  $('note').textContent = share.note ?? ''
  const { ortho, dem } = share.map ?? {}
  $('facts').textContent = [
    share.date,
    share.crs && `${w.t('crs')} ${share.crs}`,
    ortho && w.t('orthoCell', w.cell(ortho.cell)),
    dem && w.t('demCell', w.cell(dem.cell)),
    dem?.datum && w.t('heights', dem.datum === 'ellipsoidal' ? w.t('ellipsoidal') : dem.datum),
    share.credit,
  ]
    .filter(Boolean)
    .join(' · ')
  for (const d of share.downloads ?? [])
    $('links').append(
      el('a', {
        href: d.url,
        download: '',
        textContent: w.t(d.kind === 'dem' ? 'downloadDem' : 'downloadOrtho', w.bytes(d.bytes)),
      }),
    )
  if (share.map?.background)
    $('links').append(
      el('a', { href: 'https://www.openstreetmap.org/copyright', textContent: '© OpenStreetMap contributors' }),
    )
  $('links').append(el('a', { href: 'viewer/licenses.txt', textContent: w.t('licenses') }))
  if (share.madeWith) $('links').append(el('a', { href: 'https://websfm.app', textContent: w.t('madeWith') }))
}

const failed = (e) => say(w.t('failed', e?.message ?? String(e)))
main().catch(failed)
