// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A timer that runs `fn` once things have been quiet for `quietMs`, but never later
// than `maxWaitMs` after the first poke of a burst: a steady stream of pokes (a line
// logged per matched pair, several a second, for a whole stage) would otherwise put
// it off for as long as the stream lasts. `poke()` (re)arms it, `cancel()` disarms it,
// `pending()` says whether it is armed.
export function quietTimer(fn, { quietMs, maxWaitMs, now = () => Date.now() }) {
  let timer = null,
    firstAt = 0
  const cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const fire = () => {
    timer = null
    fn()
  }
  return {
    poke() {
      const t = now()
      if (!timer) firstAt = t
      cancel()
      timer = setTimeout(fire, Math.max(0, Math.min(quietMs, firstAt + maxWaitMs - t)))
    },
    cancel,
    pending: () => timer !== null,
  }
}
