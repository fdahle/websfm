// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Report a problem (Other ▸ App, the bug button): the report's text and the open issues
// to check first. Pure. Nothing here sends anything: the dialog loads the list of open
// issues (titles only, nothing of the user's goes with the request), ranks them here by
// the words the user typed, and copies or saves the report for the user to paste.
// Bug reports stay in English (docs/conventions.md ▸ Text in the UI).

export const REPO_URL = 'https://github.com/fdahle/websfm'
export const ISSUES_URL = `${REPO_URL}/issues`
/** The open issues, most recently updated first (GitHub's REST API, no sign-in). */
export const OPEN_ISSUES_API = 'https://api.github.com/repos/fdahle/websfm/issues?state=open&sort=updated&per_page=100'
/** A new issue on the form made for a pasted report (.github/ISSUE_TEMPLATE/app-report.yml). */
export const NEW_ISSUE_URL = `${ISSUES_URL}/new?template=app-report.yml`

// GitHub refuses an issue or comment body longer than this many characters.
export const GITHUB_BODY_MAX = 65536
// Room left under GitHub's limit for what the user adds on the page.
const BODY_MARGIN = 2000

/** A code fence longer than any run of backticks in the text, so a log cannot close it. */
function fenced(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length))
  const fence = '`'.repeat(Math.max(3, longest + 1))
  return `${fence}text\n${text}\n${fence}`
}

const folded = (summary, body) => `<details><summary>${summary}</summary>\n\n${body}\n\n</details>`

/**
 * The report as Markdown for a GitHub issue or comment.
 *   description  what the user wrote ('' leaves the section out)
 *   system       core/systemSummary.js lines, or null
 *   log          formatted log lines (utils/logFormat.js formatLogLines), or null
 *   summary      the Project Summary's Markdown, or null
 *   max          the longest text to return: the log keeps its newest lines to fit
 * → { text, logKept, logTotal }
 */
export function buildReport({ description = '', system = null, log = null, summary = null, max = GITHUB_BODY_MAX }) {
  const parts = []
  const what = description.trim()
  if (what) parts.push(`### What happened\n\n${what}`)
  if (system?.length) parts.push(`### System\n\n${fenced(system.join('\n'))}`)
  if (summary?.trim()) parts.push(folded('Project summary', summary.trim()))
  const head = parts.join('\n\n')
  const logTotal = log?.length ?? 0
  if (!logTotal) return { text: head, logKept: 0, logTotal: 0 }

  const room = max - BODY_MARGIN - head.length
  const logSection = (lines) => {
    const title =
      lines.length === logTotal
        ? `Log (${logTotal.toLocaleString('en')} lines)`
        : `Log (the last ${lines.length.toLocaleString('en')} of ${logTotal.toLocaleString('en')} lines)`
    return folded(title, fenced(lines.join('\n')))
  }
  // Keep the newest lines that fit: the end of a log is where a run failed.
  let kept = log
  if (logSection(kept).length + 2 > room) {
    let size = 200 // the fold, the fence and the title
    let i = log.length
    while (i > 0 && size + log[i - 1].length + 1 <= room) size += log[--i].length + 1
    kept = log.slice(i)
  }
  const text = kept.length ? [head, logSection(kept)].filter(Boolean).join('\n\n') : head
  return { text, logKept: kept.length, logTotal }
}

/** The saved report's file name, from the local time it is saved at. */
export function reportFileName(now = new Date()) {
  const pad = (n) => n.toString().padStart(2, '0')
  return `websfm-report-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.md`
}

/** GitHub's issue list → the open issues, without pull requests (the API lists both). */
export function parseIssues(json) {
  if (!Array.isArray(json)) return []
  return json
    .filter((i) => i && !i.pull_request && Number.isInteger(i.number) && typeof i.title === 'string')
    .map((i) => ({
      number: i.number,
      title: i.title,
      body: typeof i.body === 'string' ? i.body : '',
      url: i.html_url ?? `${ISSUES_URL}/${i.number}`,
      comments: i.comments ?? 0,
      labels: (i.labels ?? []).map((l) => (typeof l === 'string' ? l : l?.name)).filter(Boolean),
      updatedAt: i.updated_at ?? '',
    }))
}

// Words that say nothing about which problem it is.
const STOP = new Set(
  (
    'the and for with that this from have has had was were are not but when then than what which while ' +
    "into onto out off its it's can can't cannot could would should does doesn't did didn't don't " +
    'there their they them you your yours our all any some one two get got just also only very more most ' +
    'before again still even here how why who whom where will been being about after over under ' +
    'websfm app error problem issue bug works work working'
  ).split(' '),
)

/** The words of a text worth matching: lower case, at least three letters, no filler. */
export function keywords(text) {
  const words = (text ?? '').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []
  return [...new Set(words.map((w) => w.replace(/['’-]+$/, '')).filter((w) => w.length >= 3 && !STOP.has(w)))]
}

// Two words match when they are equal or one starts the other and both have four letters
// or more ("crash" and "crashes", "georef" and "georeference").
const same = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))

/**
 * The issues in the order to show them: by how many of the description's words their
 * title (three points each) and text (one) contain, then the most recently updated.
 * With no words to match, the list keeps GitHub's order. → [{ ...issue, score, hits }]
 */
export function rankIssues(issues, description) {
  const query = keywords(description)
  const scored = issues.map((issue, order) => {
    if (!query.length) return { ...issue, score: 0, hits: [], order }
    const inTitle = keywords(issue.title)
    const inBody = keywords(issue.body)
    let score = 0
    const hits = []
    for (const q of query) {
      if (inTitle.some((w) => same(q, w))) {
        score += 3
        hits.push(q)
      } else if (inBody.some((w) => same(q, w))) {
        score += 1
        hits.push(q)
      }
    }
    return { ...issue, score, hits, order }
  })
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).map(({ order: _o, ...i }) => i)
}
