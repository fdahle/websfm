// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { projectIndexChanges } from './projectIndexChanges.js'

const a = { id: 'a', name: 'Quarry' }
const b = { id: 'b', name: 'Bridge' }

describe('projectIndexChanges', () => {
  it('finds nothing when the list is the same, whatever else changed', () => {
    expect(projectIndexChanges([a, b], [{ ...a, lastModified: 'later' }, b])).toEqual([])
  })

  it('names a rename with the old and the new name', () => {
    expect(projectIndexChanges([a], [{ ...a, name: 'Quarry 2024' }])).toEqual([
      { kind: 'renamed', id: 'a', name: 'Quarry 2024', from: 'Quarry' },
    ])
  })

  it('tells a move to a folder from a move back into the browser', () => {
    const inFolder = { ...a, storage: 'folder', folderName: 'quarry' }
    expect(projectIndexChanges([a], [inFolder])).toEqual([{ kind: 'moved', id: 'a', name: 'Quarry', to: 'folder' }])
    expect(projectIndexChanges([inFolder], [a])).toEqual([{ kind: 'moved', id: 'a', name: 'Quarry', to: 'browser' }])
  })

  it('lists added and deleted projects', () => {
    expect(projectIndexChanges([a], [b])).toEqual([
      { kind: 'added', id: 'b', name: 'Bridge' },
      { kind: 'deleted', id: 'a', name: 'Quarry' },
    ])
  })

  it('reads a missing list as empty', () => {
    expect(projectIndexChanges(null, [a])).toEqual([{ kind: 'added', id: 'a', name: 'Quarry' }])
    expect(projectIndexChanges([a], undefined)).toEqual([{ kind: 'deleted', id: 'a', name: 'Quarry' }])
  })
})
