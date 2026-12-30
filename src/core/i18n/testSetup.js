// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The unit tests read every language's catalogue at once (the app loads one on demand).
import { LANGUAGES, loadLanguage } from './index.js'

await Promise.all(LANGUAGES.map((l) => loadLanguage(l.id)))
