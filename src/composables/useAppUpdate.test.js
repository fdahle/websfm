// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { createAppUpdate, fetchDeployed } from './useAppUpdate.js'

function setup() {
  const reload = vi.fn()
  const apply = vi.fn()
  const app = createAppUpdate({ reload })
  app.setApplyUpdate(apply)
  return { app, reload, apply }
}

describe('createAppUpdate', () => {
  it('a part of the tab that failed to load makes it reload, once its work ends', () => {
    const reload = vi.fn()
    const u = createAppUpdate({ reload })
    u.setBusy(true)
    u.onStaleCode()
    expect(u.updateReady.value).toBe(true)
    expect(u.updateStale.value).toBe(true)
    expect(reload).not.toHaveBeenCalled()
    u.setBusy(false)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('shows the prompt for a waiting version and activates it on Reload', () => {
    const { app, reload, apply } = setup()
    app.onNeedRefresh()
    expect(app.updateReady.value).toBe(true)
    app.reloadIntoUpdate()
    expect(apply).toHaveBeenCalledWith(true)
    expect(reload).not.toHaveBeenCalled()
    // The new worker takes control of this (idle) tab: reload now.
    app.onNeedReload()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('knows the switch is this tab’s own, not another tab’s, while its reload waits', () => {
    const { app, reload } = setup()
    app.onNeedRefresh()
    expect(app.updateRequested.value).toBe(false)
    app.reloadIntoUpdate()
    expect(app.updateRequested.value).toBe(true)
    // A save starts before the new worker takes control: the reload waits for it.
    app.setBusy(true)
    app.onNeedReload()
    expect(reload).not.toHaveBeenCalled()
    expect(app.updateRequested.value).toBe(true)
    app.setBusy(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('a switch made in another tab is not this tab’s request', () => {
    const { app } = setup()
    app.onNeedRefresh()
    app.setBusy(true)
    app.onNeedReload()
    expect(app.updateActive.value).toBe(true)
    expect(app.updateRequested.value).toBe(false)
  })

  it('does not activate the update from a busy tab', () => {
    const { app, apply } = setup()
    app.onNeedRefresh()
    app.setBusy(true)
    app.reloadIntoUpdate()
    expect(apply).not.toHaveBeenCalled()
  })

  it('defers the reload a new worker forces on a busy tab until its work ends', () => {
    const { app, reload } = setup()
    app.onNeedRefresh()
    app.setBusy(true)
    // Another tab clicked Reload: the new worker now controls this one too.
    app.onNeedReload()
    expect(reload).not.toHaveBeenCalled()
    expect(app.updateReady.value).toBe(true)
    expect(app.updateActive.value).toBe(true)
    app.setBusy(true)
    expect(reload).not.toHaveBeenCalled()
    app.setBusy(false)
    expect(reload).toHaveBeenCalledTimes(1)
    // Only once, however often the state is reported afterwards.
    app.setBusy(false)
    app.onNeedReload()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads an idle tab when another tab switched', () => {
    const { app, reload } = setup()
    app.setBusy(false)
    app.onNeedReload()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('Later hides a waiting update but not one already active in this tab', () => {
    const { app } = setup()
    app.onNeedRefresh()
    app.postponeUpdate()
    expect(app.updateReady.value).toBe(false)
    app.setBusy(true)
    app.onNeedReload()
    app.postponeUpdate()
    expect(app.updateReady.value).toBe(true)
  })

  it('Reload on an already active update reloads directly once idle', () => {
    const { app, reload, apply } = setup()
    app.setBusy(true)
    app.onNeedReload()
    app.setBusy(false) // reloads here already
    app.reloadIntoUpdate()
    expect(apply).not.toHaveBeenCalled()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

// A sessionStorage stand-in.
function memoryStorage() {
  const items = new Map()
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, String(v)) }
}

describe('a newer deploy seen in version.json', () => {
  const running = { version: '1.1.0', build: 'aaaaaaa' }
  function deployed(version, build) {
    return { kind: 'deployed', version, build }
  }

  it('the same build changes nothing', () => {
    const u = createAppUpdate({ running })
    u.onDeployed(deployed('1.1.0', 'aaaaaaa'))
    expect(u.updateReady.value).toBe(false)
    expect(u.updateDeployed.value).toBe(null)
  })

  it('another build shows the prompt, with what is deployed', () => {
    const u = createAppUpdate({ running })
    u.onDeployed(deployed('1.1.0', 'bbbbbbb'))
    expect(u.updateReady.value).toBe(true)
    expect(u.updateDeployed.value).toEqual({ version: '1.1.0', build: 'bbbbbbb' })
    // A release without a build id, against a release.
    const r = createAppUpdate({ running: { version: '1.1.0', build: null } })
    r.onDeployed(deployed('1.2.0', null))
    expect(r.updateDeployed.value).toEqual({ version: '1.2.0', build: null })
  })

  it('with no worker waiting, Reload leaves the stuck worker and reloads from the site', () => {
    const reload = vi.fn()
    const hardReload = vi.fn()
    const apply = vi.fn()
    const u = createAppUpdate({ running, reload, hardReload })
    u.setApplyUpdate(apply)
    u.endStartup()
    u.onDeployed(deployed('1.1.0', 'bbbbbbb'))
    u.setBusy(true)
    u.reloadIntoUpdate()
    expect(hardReload).not.toHaveBeenCalled()
    u.setBusy(false)
    u.reloadIntoUpdate()
    expect(hardReload).toHaveBeenCalledOnce()
    expect(apply).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    u.reloadIntoUpdate()
    expect(hardReload).toHaveBeenCalledOnce()
  })

  it('with a worker waiting, Reload switches to it as before', () => {
    const hardReload = vi.fn()
    const apply = vi.fn()
    const u = createAppUpdate({ running, hardReload })
    u.setApplyUpdate(apply)
    u.endStartup()
    u.onDeployed(deployed('1.1.0', 'bbbbbbb'))
    u.onNeedRefresh()
    u.reloadIntoUpdate()
    expect(apply).toHaveBeenCalledWith(true)
    expect(hardReload).not.toHaveBeenCalled()
  })

  it('a refused check says the sign-in expired; offline or no file says nothing', () => {
    const u = createAppUpdate({ running })
    u.onDeployed({ kind: 'offline' })
    u.onDeployed({ kind: 'none' })
    expect(u.updateReady.value).toBe(false)
    u.onDeployed({ kind: 'signIn' })
    expect(u.updateReady.value).toBe(true)
    expect(u.updateSignIn.value).toBe(true)
    // The next check that gets through clears it.
    u.onDeployed(deployed('1.1.0', 'aaaaaaa'))
    expect(u.updateSignIn.value).toBe(false)
  })
})

describe('the automatic switch on the dev and experimental sites', () => {
  const running = { version: '1.1.0', build: 'aaaaaaa' }
  const newer = { kind: 'deployed', version: '1.1.0', build: 'bbbbbbb' }

  it('switches at once while the page starts and is idle', () => {
    const hardReload = vi.fn()
    const u = createAppUpdate({ running, hardReload, autoSwitch: true, storage: memoryStorage() })
    u.onDeployed(newer)
    expect(hardReload).toHaveBeenCalledOnce()
  })

  it('activates a waiting worker at start the same way', () => {
    const apply = vi.fn()
    const u = createAppUpdate({ running, autoSwitch: true, storage: memoryStorage() })
    u.setApplyUpdate(apply)
    u.onNeedRefresh()
    expect(apply).toHaveBeenCalledWith(true)
  })

  it('waits for the prompt once the page has started, or while it is busy, or on a release', () => {
    const hardReload = vi.fn()
    const started = createAppUpdate({ running, hardReload, autoSwitch: true, storage: memoryStorage() })
    started.endStartup()
    started.onDeployed(newer)
    const busy = createAppUpdate({ running, hardReload, autoSwitch: true, storage: memoryStorage() })
    busy.setBusy(true)
    busy.setBusy(false) // work began: the page is no longer starting
    busy.onDeployed(newer)
    const release = createAppUpdate({ running, hardReload, storage: memoryStorage() })
    release.onDeployed(newer)
    expect(hardReload).not.toHaveBeenCalled()
    expect(started.updateReady.value && busy.updateReady.value && release.updateReady.value).toBe(true)
  })

  it('does not switch again soon after, so a stale version.json cannot loop', () => {
    const storage = memoryStorage()
    let t = 1_000_000
    const now = () => t
    const first = vi.fn()
    createAppUpdate({ running, hardReload: first, autoSwitch: true, storage, now }).onDeployed(newer)
    expect(first).toHaveBeenCalledOnce()
    // The reloaded page still sees the same mismatch.
    t += 5_000
    const second = vi.fn()
    const again = createAppUpdate({ running, hardReload: second, autoSwitch: true, storage, now })
    again.onDeployed(newer)
    expect(second).not.toHaveBeenCalled()
    expect(again.updateReady.value).toBe(true)
    // Much later (a newer deploy), it may again.
    t += 10 * 60 * 1000
    const third = vi.fn()
    createAppUpdate({ running, hardReload: third, autoSwitch: true, storage, now }).onDeployed(newer)
    expect(third).toHaveBeenCalledOnce()
  })
})

describe('fetchDeployed', () => {
  const url = '/version.json'
  const response = (props) => async () => ({ ok: true, status: 200, type: 'basic', ...props })

  it('reads the version and build, never from a cache, never following a redirect', async () => {
    const f = vi.fn(response({ json: async () => ({ version: '1.2.0', build: 'abc1234' }) }))
    expect(await fetchDeployed(url, f)).toEqual({ kind: 'deployed', version: '1.2.0', build: 'abc1234' })
    expect(f).toHaveBeenCalledWith(url, expect.objectContaining({ cache: 'no-store', redirect: 'manual' }))
    const release = response({ json: async () => ({ version: '1.2.0', build: null }) })
    expect(await fetchDeployed(url, release)).toEqual({ kind: 'deployed', version: '1.2.0', build: null })
  })

  it('a redirect or a refusal is a sign-in', async () => {
    expect(await fetchDeployed(url, response({ ok: false, status: 0, type: 'opaqueredirect' }))).toEqual({
      kind: 'signIn',
    })
    expect(await fetchDeployed(url, response({ ok: false, status: 403 }))).toEqual({ kind: 'signIn' })
  })

  it('offline, a missing file or a page instead of JSON is no answer', async () => {
    const offline = async () => {
      throw new TypeError('Failed to fetch')
    }
    expect(await fetchDeployed(url, offline)).toEqual({ kind: 'offline' })
    expect(await fetchDeployed(url, response({ ok: false, status: 404 }))).toEqual({ kind: 'none' })
    const page = response({
      json: async () => {
        throw new SyntaxError('Unexpected token <')
      },
    })
    expect(await fetchDeployed(url, page)).toEqual({ kind: 'none' })
  })
})
