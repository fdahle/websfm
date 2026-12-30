// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Report a problem (components/modals/app/ReportProblemModal.vue): the bug button and
// Other ▸ App ▸ Report a problem. The report itself stays in English (core/bugReport.js).
export default {
  title: 'Report a problem',
  describe: {
    label: 'What happened?',
    placeholder: 'What you did, what you expected, and what happened instead.',
  },
  issues: {
    heading: 'Is it already reported?',
    lede:
      'The open issues on GitHub, those that share words with your description first. If one is your ' +
      'problem, add your report to it instead of opening a new one.',
    loading: 'Loading the open issues from GitHub…',
    failed: 'The open issues could not be loaded: you may be offline, or GitHub is busy.',
    retry: 'Try again',
    openList: 'Open the issue list',
    none: 'There are no open issues.',
    count: '{n, plural, one {# open issue} other {# open issues}}',
    matching: '{n, plural, =0 {none shares your words} one {# shares your words} other {# share your words}}',
    comments: '{n, plural, one {# comment} other {# comments}}',
    number: '#{n}',
    openTitle: 'Read issue #{n} on GitHub',
    add: 'Add to this issue',
    addTitle: 'Copy the report and open issue #{n}, to paste it there as a comment',
    privacy: 'Only the list comes from GitHub. What you write here stays in WebSfM until you paste it.',
  },
  include: {
    heading: 'Include',
    system: 'System info',
    systemHint: 'Browser, operating system, GPU, memory and storage. Nothing about your project.',
    log: 'The log',
    logHint: "{n, plural, one {# line} other {# lines}} of the console, with this project's file names and settings.",
    logDetail: 'With detail lines',
    summary: 'Project summary',
    summaryHint: "The Quality Report's numbers, with the names of the worst photos.",
    summaryNeedsProject: 'Open a project first',
    summaryLoading: 'Making the project summary…',
    summaryFailed: 'The project summary could not be made: {error}',
  },
  preview: {
    heading: 'Preview',
    empty: 'Write what happened, or choose something to include.',
    logCut:
      'The log is cut to its last {kept, number} of {total, number} lines to fit on GitHub. Save as file keeps ' +
      'them all.',
  },
  copy: 'Copy',
  copyTitle: 'Copy the report, to paste it wherever you like',
  copied: 'the report',
  save: 'Save as file',
  saveTitle: 'Save the report as a text file, with the whole log, to attach it',
  newIssue: 'New issue',
  newIssueTitle: 'Copy the report and open a new issue on GitHub, to paste it there',
  needsText: 'Write what happened, or choose something to include',
  pasteNow: 'The report is copied. Paste it into the page that GitHub opened.',
}
