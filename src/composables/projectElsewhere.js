// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// One tab has a project at a time (utils/projectLease.js). Whoever opens or replaces one that
// another tab has is told so at once, before anything of it is read or changed.
import { projectsOpenElsewhere } from '../utils/projectLease.js'
import { confirmDialog } from './useConfirmations.js'
import { t } from './useI18n.js'

export const isOpenElsewhere = async (id) => (await projectsOpenElsewhere().catch(() => [])).includes(id)

/**
 * Wait until no other tab has project `id`: the user closes it there and tries again.
 * @returns {Promise<boolean>} false when the user gave up
 */
export async function closedElsewhere(id, { name, confirm = confirmDialog }) {
  while (await isOpenElsewhere(id)) {
    const again = await confirm({
      title: t('ask.openElsewhere.title'),
      message: t('ask.openElsewhere.message', { name }),
      confirmLabel: t('ask.openElsewhere.confirm'),
      danger: false,
    })
    if (!again) return false
  }
  return true
}
