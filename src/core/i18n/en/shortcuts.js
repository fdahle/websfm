// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The Keyboard Shortcuts dialog's words, read from the table the key handlers use
// (core/help/shortcuts.js), so its English is written once: shortcuts.group.<group id>
// and shortcuts.does.<shortcut id>. Another language words them in <lang>/shortcuts.js.
import { SHORTCUT_GROUPS, SHORTCUTS } from '../../help/shortcuts.js'

const does = {}
for (const s of SHORTCUTS) {
  const [area, name] = s.id.split('.')
  ;(does[area] ??= {})[name] = s.does
}

export default {
  group: Object.fromEntries(SHORTCUT_GROUPS.map((g) => [g.id, g.title])),
  does,
}
