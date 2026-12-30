// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// An assistant's answer, Markdown → HTML for the chat. The answer is the model's text,
// which can echo what the log or a file name held, so it is treated as untrusted:
//   - raw HTML in it shows as text, never as markup;
//   - an image is never loaded (its URL could carry the conversation to a server): it
//     shows as its description;
//   - a link leaves the app only to http(s); `guide:<id>` and `help:<id>` open the help
//     (the panel intercepts them, as the help dialogs do); anything else is plain text.
// The help's own renderer (core/help/helpMarkdown.js) trusts its input and is not used.
import { Marked } from 'marked'

const escapeHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const ID_RE = /^[a-z0-9][a-z0-9-]*$/i

const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text)
    },
    image({ text }) {
      return escapeHtml(text ?? '')
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens)
      const h = String(href ?? '')
      if (h.startsWith('guide:') && ID_RE.test(h.slice(6)))
        return `<a href="#" class="guide-link" data-guide-id="${escapeHtml(h.slice(6))}">${text}</a>`
      if (h.startsWith('help:') && ID_RE.test(h.slice(5)))
        return `<a href="#" class="glossary-link" data-help-id="${escapeHtml(h.slice(5))}">${text}</a>`
      if (/^https?:\/\//i.test(h))
        return `<a href="${escapeHtml(h)}" target="_blank" rel="noopener noreferrer">${text}</a>`
      return text
    },
  },
})

/** The answer as HTML, safe to put into the page. */
export function answerHtml(text) {
  return markdown.parse(String(text ?? ''), { async: false })
}
