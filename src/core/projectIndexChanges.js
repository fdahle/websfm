// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What another tab changed in the project list: the difference between the index this
// tab last read and the one in storage now (stores/useProjectsStore.js syncIndex). The
// project list then shows it, and a notice says what happened to a project.
import { isFolderProject } from './io/folderProject.js'

const storageOf = (p) => (isFolderProject(p) ? 'folder' : 'browser')

/**
 * The changes from `before` to `after` (lists of project index entries), in the order
 * of `after`, then the deleted ones:
 * [{ kind: 'added' | 'renamed' | 'moved' | 'deleted', id, name, from?, to? }]
 * (`from` the old name of a renamed project, `to` the storage of a moved one).
 */
export function projectIndexChanges(before, after) {
  const old = new Map((before ?? []).map((p) => [p.id, p]))
  const now = new Set()
  const changes = []
  for (const p of after ?? []) {
    now.add(p.id)
    const o = old.get(p.id)
    if (!o) {
      changes.push({ kind: 'added', id: p.id, name: p.name })
      continue
    }
    if (o.name !== p.name) changes.push({ kind: 'renamed', id: p.id, name: p.name, from: o.name })
    if (storageOf(o) !== storageOf(p)) changes.push({ kind: 'moved', id: p.id, name: p.name, to: storageOf(p) })
  }
  for (const o of before ?? []) if (!now.has(o.id)) changes.push({ kind: 'deleted', id: o.id, name: o.name })
  return changes
}
