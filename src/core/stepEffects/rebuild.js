// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Rebuild Outdated does (RebuildModal.vue), step by step: core/rebuildPlan.js says
// which steps, this says each in words. The lines are messages (core/i18n):
// rebuild.effect.* and rebuild.short.*.
import { msg } from '../i18n/msg.js'
import { BLOCK_OF, staysOutdated } from '../rebuildPlan.js'
import { withShorts } from './format.js'

/**
 * @param {string[]} types  the steps shown, in run order (block types)
 * @param {{ outdated: { kind: string, id: string, name: string, reason?: object|null,
 *   basedOn?: string[] }[], picked: Iterable<string>, needed: string[] }} s
 *   outdated: the main products that are outdated, each with why (a message); picked: the
 *   kinds to rebuild; needed: the steps that run for them
 * @returns {Record<string, { short: object, long: object }>}
 */
export function rebuildEffects(types, { outdated, picked, needed }) {
  const chosen = new Set(picked)
  const runs = new Set(needed)
  const stays = staysOutdated(outdated, chosen)
  const longs = {},
    shorts = {}
  for (const type of types) {
    const p = outdated.find((x) => BLOCK_OF[x.kind] === type)
    if (!p) {
      const key = type === 'georeference' ? 'georeference' : 'depth'
      longs[type] = msg(`rebuild.effect.${runs.has(type) ? key : 'notNeeded'}`)
      shorts[type] = msg(`rebuild.short.${runs.has(type) ? 'needed' : 'notNeeded'}`)
    } else if (!chosen.has(p.kind)) {
      longs[type] = msg('rebuild.effect.left', { name: p.name })
      shorts[type] = msg('rebuild.short.left')
    } else if (stays.has(p.kind)) {
      longs[type] = msg('rebuild.effect.stays', { name: p.name, source: stays.get(p.kind) })
      shorts[type] = msg('rebuild.short.stays')
    } else {
      longs[type] = msg(p.reason ? 'rebuild.effect.product' : 'rebuild.effect.productPlain', {
        name: p.name,
        ...(p.reason ? { reason: p.reason } : {}),
      })
      shorts[type] = msg('rebuild.short.product')
    }
  }
  return withShorts(longs, shorts)
}
