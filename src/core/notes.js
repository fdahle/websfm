// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Notes on photos, GCPs and products (right-click ▸ Note…, or `image note`, `gcp note`,
// `product note` in the console): free text saved with the project, for what the
// field crew or the next person should know ("GCP 7 moved by the farmer", "flown at
// low sun"). Pure.

// The longest note kept: a paragraph or two, not a document.
export const NOTE_MAX = 2000

// A note as kept: trimmed, at most NOTE_MAX characters, line breaks kept; '' when blank.
export function cleanNote(text) {
  const t = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
  return t.length > NOTE_MAX ? t.slice(0, NOTE_MAX).trimEnd() : t
}

// A note's first line, shortened, for a log line or a hover.
export function noteGist(note, max = 60) {
  const first = String(note ?? '').split('\n')[0]
  return first.length > max ? `${first.slice(0, max - 1)}…` : first
}

// A note as one console argument: on one line, and with one kind of quote, so the
// Activity line's command can be typed back.
export function noteForCommand(note) {
  const line = String(note ?? '')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
  return line.includes('"') && line.includes("'") ? line.replace(/"/g, "'") : line
}
