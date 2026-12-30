// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Before a run that writes much (Detect Features, Depth Maps, Dense Model, DEM,
// Orthophoto) into a project in browser storage: the forecast of what it writes
// (core/storageForecast.js) against the space the browser reports free. When it will
// not fit, the user chooses first: move the project to a folder on disk, run anyway, or
// not run, instead of the run failing halfway with storage full.
import { forecastRunBytes, storageShortfall } from '../core/storageForecast.js'
import { isFolderProject, folderStorageSupported } from '../core/io/folderProject.js'
import { formatBytes } from '../core/formatBytes.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import * as opfs from '../utils/opfs.js'
import { chooseDialog, confirmDialog } from './useConfirmations.js'
import { t, fmtBytes } from './useI18n.js'
import { useLog } from './useLog.js'
import { useBrowserWarning } from './useBrowserWarning.js'

// The steps, as the log names them.
const STEP = {
  detect: 'Detect Features',
  depth: 'Depth Maps',
  dense: 'Dense Model',
  dem: 'DEM',
  ortho: 'Orthophoto',
}

/** `moveCurrentProjectToFolder()` (useProjectLifecycle) → true once the project moved. */
export function useStorageForecast({ moveCurrentProjectToFolder }) {
  const { log } = useLog()
  const projects = useProjectsStore()

  /** → true to run `stage` (`input` as forecastRunBytes takes it), false not to. */
  async function roomForRun(stage, input) {
    const entry = projects.currentProject
    if (!entry || !projects.persistenceAvailable || isFolderProject(entry)) return true
    const bytes = forecastRunBytes(stage, input)
    if (!bytes) return true
    const estimate = await opfs.getQuota().catch(() => null)
    const v = storageShortfall(bytes, estimate, { chromium: useBrowserWarning().isChromium })
    if (!v.short) return true
    log(
      `${STEP[stage]} will write about ${formatBytes(v.needBytes)}, and browser storage reports ` +
        `${formatBytes(v.freeBytes)} free for this site`,
      'warn',
      'Project',
    )
    const params = { step: t(`ask.runStorage.step.${stage}`), need: fmtBytes(v.needBytes), free: fmtBytes(v.freeBytes) }
    if (!folderStorageSupported()) {
      const run = await confirmDialog({
        title: t('ask.runStorage.title'),
        message: t('ask.runStorage.messageNoFolder', params),
        confirmLabel: t('ask.runStorage.runAnyway'),
        danger: false,
      })
      if (!run) log(`${STEP[stage]} not started: not enough browser storage`, 'info', 'Project')
      return run
    }
    const choice = await chooseDialog({
      title: t('ask.runStorage.title'),
      message: t('ask.runStorage.message', params),
      confirmLabel: t('ask.runStorage.move'),
      altLabel: t('ask.runStorage.runAnyway'),
      danger: false,
    })
    if (choice === 'alt') {
      log(`${STEP[stage]} runs in browser storage all the same`, 'info', 'Project')
      return true
    }
    if (choice === 'confirm' && (await moveCurrentProjectToFolder())) return true
    log(`${STEP[stage]} not started: not enough browser storage`, 'info', 'Project')
    return false
  }

  return { roomForRun }
}
