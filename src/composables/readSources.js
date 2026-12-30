// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What the reads of the operation registry take (core/operations.js, the assistant's
// tools in core/assistant/tools.js): the console's lines, the project summary (Other ▸
// Project Summary), the help and the methods document, the internal tuning values
// (Debug ▸ Flags), the dialogs' last-run settings, the tables of photos, sensors and
// GCPs (assistantProjectData.js), System info, and the processing dialog open now. The
// assistant (useAssistant.js) and a script (useOperations.js) read the same sources.
import { getAllGuideDocs, getGuideDoc } from '../core/help/guide.js'
import { getAllGlossaryEntries } from '../core/help/glossary.js'
import { methodSections } from '../core/assistant/methods.js'
import { parseTuningHelp } from '../core/tuningHelp.js'
import { tuningEntries, TUNING_GROUPS } from '../core/help/consoleSettings.js'
import { tuningOverrides } from '../stores/tuningOverrides.js'
import { useLog } from './useLog.js'
import { useQualityReport } from './useQualityReport.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { savedDialogSettings } from './useDialogSettings.js'
import { assistantProjectData } from './assistantProjectData.js'
import { boundConsoleEnv } from './useCommands.js'
import { openDialog } from './openDialogs.js'
import { collectSystemInfo } from '../utils/systemInfo.js'
import { systemSummaryText } from '../core/systemSummary.js'

// The longer texts, loaded on first use (they stay out of the app's entry chunk):
// docs/METHODS.md in sections, docs/terms.md for the assistant's system prompt, tuning.js
// for the help of the internal values (as Debug ▸ Flags reads it).
let docsPromise = null
export function loadDocs() {
  docsPromise ??= Promise.all([
    import('../../docs/METHODS.md?raw'),
    import('../../docs/terms.md?raw'),
    import('../core/tuning.js?raw'),
  ]).then(([methods, terms, tuning]) => ({
    methods: methodSections(methods.default),
    terms: terms.default,
    tuningHelp: parseTuningHelp(tuning.default),
  }))
  // A failed load is tried again with the next read.
  docsPromise.catch(() => (docsPromise = null))
  return docsPromise
}

/** The sources, as core/assistant/tools.js runTool takes them (call it once the stores exist). */
export function readSources() {
  const { entries } = useLog()
  const projects = useProjectsStore()
  return {
    log: () => entries.value,
    async summary() {
      if (!projects.currentProjectId) return 'No project is open.'
      return (await useQualityReport().computeDigest(projects.currentProjectName ?? 'untitled')).markdown
    },
    async help() {
      return { guide: getAllGuideDocs(), glossary: getAllGlossaryEntries(), methods: (await loadDocs()).methods }
    },
    async tuning() {
      const docs = await loadDocs()
      const overrides = Object.fromEntries(Object.keys(TUNING_GROUPS).map((g) => [g, tuningOverrides(g)]))
      return { entries: tuningEntries(), help: docs.tuningHelp, groups: TUNING_GROUPS, overrides }
    },
    async dialogs() {
      return projects.currentProjectId ? savedDialogSettings() : null
    },
    async projectData(table) {
      return projects.currentProjectId ? assistantProjectData(table) : {}
    },
    async system() {
      return systemSummaryText(await collectSystemInfo({ project: projects.currentProject ?? null }))
    },
    console: () => boundConsoleEnv(),
    // A processing dialog open now (openDialogs.js), as suggestions.js and read_settings
    // read it: what it holds, its defaults, its settings' labels and its steps' effects.
    openDialog(op) {
      const d = openDialog(op)
      if (!d) return null
      const doc = getGuideDoc(op)
      return {
        op,
        title: doc?.title ?? op,
        settings: { ...d.settings.value },
        defaults: d.defaults,
        labels: Object.fromEntries([...(doc?.params.values() ?? [])].map((p) => [p.key, p.label])),
        effects: [...d.effects.values()],
      }
    },
  }
}
