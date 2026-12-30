// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Runs websfm-core's functions off the page (core-parity.spec.js): they compute on the
// thread that calls them, and their threads need a worker to wait in.
// { module, fn, args } → { result } or { error }.
self.onmessage = async ({ data: { module, fn, args } }) => {
  try {
    const api = await import(/* @vite-ignore */ `/packages/websfm-core/src/${module}.js`)
    self.postMessage({ result: await api[fn](...args) })
  } catch (err) {
    self.postMessage({ error: String(err?.stack ?? err) })
  }
}
