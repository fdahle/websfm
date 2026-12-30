// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { REPO_URL } from '../core/bugReport.js'
import { APP_VERSION, BUILD_ID, BUILD_SITE } from './appBuild.js'

// docs/METHODS.md on GitHub, at a section (its heading's anchor) or the top: the
// Guide's For experts boxes and About link here. A release reads the methods of its own
// tag; the dev and experimental sites, which run ahead of any tag, read their branch.
export function methodsUrl(anchor = '') {
  const ref = BUILD_ID ? (BUILD_SITE === 'experimental' ? 'experimental' : 'main') : `v${APP_VERSION}`
  return `${REPO_URL}/blob/${ref}/docs/METHODS.md${anchor ? `#${anchor}` : ''}`
}
