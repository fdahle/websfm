<script setup>
import { ref, computed, watch } from 'vue'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { useMatchesStore } from '../../../stores/useMatchesStore.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { useQualityReport } from '../../../composables/useQualityReport.js'
import { useLog } from '../../../composables/useLog.js'
import ModalShell from '../ui/ModalShell.vue'
import FlagsNote from '../../layout/FlagsNote.vue'
import EvalOverviewSection from './EvalOverviewSection.vue'
import EvalSparseSection from './EvalSparseSection.vue'
import EvalCalibrationSection from './EvalCalibrationSection.vue'
import EvalAccuracySection from './EvalAccuracySection.vue'
import EvalMatchingSection from './EvalMatchingSection.vue'
import EvalDenseSection from './EvalDenseSection.vue'
import EvalCoverageSection from './EvalCoverageSection.vue'
import EvalProductsSection from './EvalProductsSection.vue'
import { useI18n } from '../../../composables/useI18n.js'
import { LANGUAGES, loadLanguage } from '../../../core/i18n/index.js'
import { prefGet, prefSet } from '../../../utils/localPrefs.js'
import { shareCardFacts, shareCardFileName } from '../../../core/eval/shareCard.js'
import { drawShareCard } from '../../../utils/shareCard.js'
import { viewSnapshot } from '../../../composables/useProjectPreview.js'
import { placeAt } from '../../../composables/usePlaceName.js'

// The Quality Report hub (PLAN-eval-quality-hub WS0): one wide modal, a left section
// nav, an Overview landing page, and the eight former eval modals folded into section
// components. A greyed nav entry (prerequisite data missing) IS the discoverability
// mechanism that replaced the per-button ribbon gating.
const props = defineProps({
  section: { type: String, default: 'overview' },
})
const emit = defineEmits(['close', 'open-image', 'open-match-list', 'open-image-residuals', 'action'])

const recon = useReconstructionStore()
const matchesStore = useMatchesStore()
const projects = useProjectsStore()
const { buildExportReport, computeHealth } = useQualityReport()
const { log } = useLog()
const { t, tx } = useI18n()

const active = ref(props.section || 'overview')

const hasSparse = computed(() => !!recon.mainSparseCloud)
const hasMatches = computed(() => {
  for (const e of matchesStore.matchStore.values()) if (e.status === 'done' && e.inlierCount) return true
  return false
})
const hasDepth = computed(() => recon.depthMapCount > 0)
const hasDem = computed(() => !!recon.dem)

const SECTIONS = computed(() =>
  [
    { id: 'overview', avail: true, needs: null },
    { id: 'matching', avail: hasMatches.value, needs: 'matching' },
    { id: 'sparse', avail: hasSparse.value, needs: 'sparse' },
    { id: 'calibration', avail: hasSparse.value, needs: 'sparse' },
    { id: 'accuracy', avail: hasSparse.value, needs: 'accuracy' },
    { id: 'coverage', avail: hasSparse.value, needs: 'sparse' },
    { id: 'dense', avail: hasDepth.value, needs: 'dense' },
    { id: 'products', avail: hasDem.value, needs: 'products' },
  ].map((s) => ({
    ...s,
    label: t(`quality.hub.section.${s.id}`),
    prereq: s.needs ? t(`quality.hub.needs.${s.needs}`) : '',
  })),
)

const componentFor = {
  overview: EvalOverviewSection,
  matching: EvalMatchingSection,
  sparse: EvalSparseSection,
  calibration: EvalCalibrationSection,
  accuracy: EvalAccuracySection,
  coverage: EvalCoverageSection,
  dense: EvalDenseSection,
  products: EvalProductsSection,
}
const activeMeta = computed(() => SECTIONS.value.find((s) => s.id === active.value) ?? SECTIONS.value[0])
const activeComponent = computed(() => componentFor[active.value] ?? EvalOverviewSection)

function go(id) {
  active.value = id
}

// The exported report's language: English unless the user picks another (a report is
// often handed on to people who do not share the interface language), remembered here.
const REPORT_LANG_KEY = 'websfm.qualityReport.language'
const storedLang = prefGet(REPORT_LANG_KEY)
const reportLang = ref(LANGUAGES.some((l) => l.id === storedLang) ? storedLang : 'en')
watch(reportLang, (v) => prefSet(REPORT_LANG_KEY, v))

const exporting = ref(false)
async function onExport() {
  exporting.value = true
  try {
    const lang = reportLang.value
    await loadLanguage(lang)
    const html = await buildExportReport(projects.currentProjectName, lang)
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(projects.currentProjectName || 'project').replace(/\s+/g, '_')}_quality_report.html`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    log(`Exported quality report (HTML, ${lang})`, 'success', 'Evaluate')
  } catch (err) {
    log(`Quality report export failed: ${err?.message ?? err}`, 'error', 'Evaluate')
  } finally {
    exporting.value = false
  }
}

// Save summary image: the 3D view (when it is in front) with the project's main
// figures, as a PNG for the user to show (core/eval/shareCard.js, utils/shareCard.js).
const savingCard = ref(false)
async function onSaveCard() {
  savingCard.value = true
  try {
    const { snapshot, rows } = await computeHealth()
    const facts = shareCardFacts({
      imageCount: snapshot.imageCount,
      registeredCount: snapshot.registeredCount,
      tiePoints: recon.mainSparseCloud?.points?.length ?? 0,
      reproj: snapshot.reproj,
      rows,
    })
    const shot = await viewSnapshot()
    const view = shot ? await createImageBitmap(shot.blob) : null
    const place = await placeAt(projects.currentProject?.location ?? null)
    const blob = await drawShareCard({
      view,
      title: projects.currentProjectName || t('shareCard.untitled'),
      place: place ? tx(place) : '',
      facts: facts.map((f) => ({ label: tx(f.label), value: tx(f.value) })),
      footer: t('shareCard.made'),
    })
    view?.close()
    const name = shareCardFileName(projects.currentProjectName)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    log(`Saved summary image "${name}" (${view ? 'with' : 'without'} the 3D view)`, 'success', 'Evaluate')
  } catch (err) {
    log(`Saving the summary image failed: ${err?.message ?? err}`, 'error', 'Evaluate')
  } finally {
    savingCard.value = false
  }
}
</script>

<template>
  <ModalShell :title="t('quality.hub.title')" width="920px" height="640px" flush @close="emit('close')">
    <div class="qbody">
      <nav class="qnav">
        <button
          v-for="s in SECTIONS"
          :key="s.id"
          class="qnav-item"
          :class="{ active: active === s.id, disabled: !s.avail }"
          :title="s.avail ? '' : s.prereq"
          @click="go(s.id)"
        >
          {{ s.label }}
        </button>
      </nav>

      <div class="qsection">
        <FlagsNote />
        <div v-if="!activeMeta.avail" class="qempty">
          <div class="qempty-icon">◔</div>
          <div class="qempty-text">{{ activeMeta.prereq }}</div>
        </div>
        <component
          v-else
          :is="activeComponent"
          @go="go"
          @open-image="emit('open-image', $event)"
          @open-image-residuals="emit('open-image-residuals', $event)"
          @open-match-list="emit('open-match-list')"
          @action="emit('action', $event)"
        />
      </div>
    </div>

    <template #footer>
      <label class="report-lang" :title="t('qualityExport.languageTitle')">
        {{ t('qualityExport.language') }}
        <select v-model="reportLang" class="field-select">
          <option v-for="l in LANGUAGES" :key="l.id" :value="l.id">{{ l.label }}</option>
        </select>
      </label>
      <button
        class="btn"
        :disabled="exporting"
        :title="exporting ? t('quality.hub.exporting') : null"
        @click="onExport"
      >
        {{ exporting ? t('quality.hub.exporting') : t('quality.hub.export') }}
      </button>
      <button
        class="btn"
        :disabled="savingCard"
        :title="savingCard ? t('shareCard.saving') : t('shareCard.saveTitle')"
        @click="onSaveCard"
      >
        {{ t('shareCard.save') }}
      </button>
      <button class="btn" @click="emit('close')">{{ t('common.close') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.report-lang {
  margin-right: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.qbody {
  flex: 1;
  display: flex;
  min-height: 0;
}
.qnav {
  width: 150px;
  flex-shrink: 0;
  border-right: 1px solid var(--panel-border);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
}
.qnav-item {
  text-align: left;
  background: none;
  border: none;
  border-radius: 6px;
  color: var(--text-dim);
  font: inherit;
  font-size: 13px;
  padding: 7px 10px;
  cursor: pointer;
}
.qnav-item:hover:not(.active) {
  background: var(--hover-bg);
  color: var(--text);
}
.qnav-item.active {
  background: var(--accent);
  color: #fff;
}
.qnav-item.disabled {
  color: var(--text-dim);
  opacity: 0.45;
}
.qnav-item.disabled.active {
  background: var(--panel-border);
  color: var(--text-dim);
}
.qsection {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
/* A section's parts keep their own height and the section scrolls. Shrunk to the
   space left, a table's overflow wrapper became its own tiny scroll box (a short
   window showed no full row of the Sparse image table). */
.qsection > :deep(*) {
  flex-shrink: 0;
}
.qempty {
  margin: auto;
  text-align: center;
  color: var(--text-dim);
}
.qempty-icon {
  font-size: 34px;
  opacity: 0.5;
}
.qempty-text {
  font-size: 13px;
  margin-top: 8px;
}
</style>
