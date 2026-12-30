// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { MODELS, modelLabel } from './registry.js'
import { render } from '../i18n/index.js'

describe('modelLabel', () => {
  it('names every model in English, as its log label, and in German', () => {
    for (const [id, m] of Object.entries(MODELS)) {
      expect(render(modelLabel(id))).toBe(m.label)
      expect(render(modelLabel(id), 'de'), id).not.toMatch(/^modelDownload\./)
    }
    expect(render(modelLabel('sam2_decoder'), 'de')).toBe('SAM2-Maskendecoder')
  })
})
