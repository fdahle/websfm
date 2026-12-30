// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { useFeatureImport } from './useFeatureImport.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'

beforeEach(() => {
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
})

// More items than a function call takes as arguments (list.push(...items)).
it('reads files of hundreds of thousands of keypoints and matched points', async () => {
  const N = 200_000
  useImagesStore().images = ['a', 'b'].map((u) => ({ id: u, uuid: u, name: `${u}.jpg`, meta: {} }))
  const file = (name, lines) => ({ name, text: async () => lines.join('\n') })
  const keypoints = ['image,x,y', 'a.jpg,0.5,0.5']
  const matched = ['image_a,image_b,x1,y1,x2,y2']
  for (let i = 0; i < N; i++)
    matched.push(`a.jpg,b.jpg,${i % 5000},${(i / 5000) | 0},${i % 5000},${((i / 5000) | 0) + 1}`)
  const { openFeatureImport, featureImportSession } = useFeatureImport()
  await openFeatureImport([file('kps.csv', keypoints), file('matches.csv', matched)])
  const { status, warnings, keypoints: kps } = featureImportSession.value
  expect({ status, warnings }).toEqual({ status: 'ready', warnings: [] })
  expect(kps.get('a').x).toHaveLength(N + 1)
}, 30_000)
