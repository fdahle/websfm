// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The status colours for what is drawn in script (canvas overlays): good, warning and
// bad, in the palette Settings ▸ General ▸ Colour-blind-safe colours picks. The same
// colours as style.css --tone-good/--tone-warn/--tone-bad, for the DOM.
import { colourSafe } from '../composables/useUiSettings.js'

const STANDARD = { good: '#3fca77', warn: '#e6a01e', bad: '#e0533d' }
// Okabe & Ito's colour-blind-safe set: sky blue, orange, vermillion.
const COLOUR_SAFE = { good: '#56b4e9', warn: '#e69f00', bad: '#d55e00' }

/** { good, warn, bad } as CSS colours, for the palette in use. */
export const statusColours = () => (colourSafe.value ? COLOUR_SAFE : STANDARD)
