// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// View ▸ Present ▸ Summary Image: the 3D view with the project's name, where it was taken
// and its main figures, as a PNG for the user to show (core/eval/shareCard.js says which
// figures, utils/shareCard.js draws it). It is saved, never sent anywhere.
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { shareCardFacts, shareCardFileName } from '../core/eval/shareCard.js'
import { drawShareCard } from '../utils/shareCard.js'
import { downloadBlob } from '../utils/download.js'
import { viewSnapshot } from './useProjectPreview.js'
import { placeAt } from './usePlaceName.js'
import { useQualityReport } from './useQualityReport.js'
import { useLog } from './useLog.js'
import { t, tx } from './useI18n.js'

export function useSummaryImage() {
  const projects = useProjectsStore()
  const recon = useReconstructionStore()
  const { computeHealth } = useQualityReport()
  const { log } = useLog()
  let saving = false

  async function saveSummaryImage() {
    if (saving) return
    saving = true
    let view = null
    try {
      // The view first, as it is at the click.
      const shot = await viewSnapshot()
      view = shot ? await createImageBitmap(shot.blob) : null
      const { snapshot, rows } = await computeHealth()
      const facts = shareCardFacts({
        imageCount: snapshot.imageCount,
        registeredCount: snapshot.registeredCount,
        tiePoints: recon.mainSparseCloud?.points?.length ?? 0,
        reproj: snapshot.reproj,
        rows,
      })
      const place = await placeAt(projects.currentProject?.location ?? null)
      const blob = await drawShareCard({
        view,
        title: projects.currentProjectName || t('shareCard.untitled'),
        place: place ? tx(place) : '',
        facts: facts.map((f) => ({ label: tx(f.label), value: tx(f.value) })),
        footer: t('shareCard.made'),
      })
      const name = shareCardFileName(projects.currentProjectName)
      downloadBlob(name, blob, 'image/png')
      log(`Saved summary image "${name}" (${view ? 'with' : 'without'} the 3D view)`, 'success', 'Export')
    } catch (err) {
      log(`Saving the summary image failed: ${err?.message ?? err}`, 'error', 'Export')
    } finally {
      view?.close()
      saving = false
    }
  }

  return { saveSummaryImage }
}
