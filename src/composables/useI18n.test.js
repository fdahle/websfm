import { afterEach, expect, it } from 'vitest'
import { setLanguage, tOr } from './useI18n.js'

afterEach(() => setLanguage('en'))

it('tOr names a catalogued id in the UI language and falls back to the given English', () => {
  setLanguage('de')
  expect(tOr('sensorTable.model.pinhole', 'Pinhole (none)')).toBe('Lochkamera (keine)')
  expect(tOr('sensorTable.model.notAModel', 'Some model')).toBe('Some model')
  setLanguage('en')
  expect(tOr('sensorTable.model.pinhole', 'x')).toBe('Pinhole (none)')
})
