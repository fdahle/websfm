// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, expect, it } from 'vitest'
import { setLanguage, tOr, txError } from './useI18n.js'
import { msg, userError } from '../core/i18n/msg.js'

afterEach(() => setLanguage('en'))

it('tOr names a catalogued id in the UI language and falls back to the given English', () => {
  setLanguage('de')
  expect(tOr('sensorTable.model.pinhole', 'Pinhole (none)')).toBe('Lochkamera (keine)')
  expect(tOr('sensorTable.model.notAModel', 'Some model')).toBe('Some model')
  setLanguage('en')
  expect(tOr('sensorTable.model.pinhole', 'x')).toBe('Pinhole (none)')
})

it('a userError reads in English in the log and in the UI language on screen', () => {
  const err = userError(msg('toast.offline'))
  expect(err).toBeInstanceOf(Error)
  const en = err.message
  expect(en).toBe('WebSfM is ready to work offline')
  expect(txError(err)).toBe(en)
  setLanguage('de')
  expect(err.message).toBe(en)
  expect(txError(err)).toBe('WebSfM ist bereit für die Offline-Nutzung')
  expect(txError(new Error('plain text'))).toBe('plain text')
})

it('a userError that code adds to becomes plain text', () => {
  const err = userError(msg('toast.offline'))
  err.message = `${err.message} (more)`
  expect(err.message).toBe('WebSfM is ready to work offline (more)')
  setLanguage('de')
  expect(txError(err)).toBe('WebSfM is ready to work offline (more)')
})
