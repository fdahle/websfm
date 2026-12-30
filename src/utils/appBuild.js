// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// This build of WebSfM: its version, and whether it is the pinned copy of a release
// (/v/<version>/, core/appVersion.js) rather than the newest one at the site's root.
import { version } from '../../package.json'
import { pinnedVersionOf } from '../core/appVersion.js'

export const APP_VERSION = version
export const PINNED = pinnedVersionOf(import.meta.env.BASE_URL) != null

// The commit a build of the dev or experimental site was made from, and which site:
// the deploy sets VITE_BUILD_ID (the short commit id) and VITE_BUILD_SITE ('dev' |
// 'experimental') for those two only (.github/workflows/verify.yml ▸ deploy), so the
// page in front can be told apart from an older one the browser still holds. Null in a
// release and a local build.
export const BUILD_ID = import.meta.env.VITE_BUILD_ID || null
export const BUILD_SITE = BUILD_ID ? import.meta.env.VITE_BUILD_SITE || 'dev' : null

/** What projectFormatProblem needs to know about this build. */
export const APP_BUILD = { appVersion: APP_VERSION, pinned: PINNED }
