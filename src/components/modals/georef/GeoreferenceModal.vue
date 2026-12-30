<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, ref, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import WarnBox from '../ui/WarnBox.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import ChoiceCards from '../ui/ChoiceCards.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { DEM_HOLD_DEFAULTS } from '../../../core/defaults.user.js'
import { demHoldEffects } from '../../../core/stepEffects/demHold.js'
import {
  georeferenceMethods,
  georeferenceSource,
  georeferenceFitEffect,
} from '../../../core/stepEffects/georeference.js'
import { crsInfo, ensureProjection, isGeographic, transform } from '../../../core/crs.js'
import { fetchCopernicusDemAround } from '../../../composables/useCopernicusDem.js'
import { useLog } from '../../../composables/useLog.js'
import { t, tx, txError } from '../../../composables/useI18n.js'

// Georeference (Reconstruct ▸ Georeference…): adjust the reconstruction with GCPs, hold
// it to a reference DEM (F13: both re-run the reconstruction through the Reconstruct
// dialog, useDialogRuns.js), or only transform it.
const props = defineProps({
  canAdjustWithGcps: { type: Boolean, default: false },
  canTransform: { type: Boolean, default: false },
  hasMatches: { type: Boolean, default: false },
  // Enabled ground control with coordinates (the frame of a DEM hold).
  controlCount: { type: Number, default: 0 },
  // The enabled control points that cannot be used yet, and why (core/gcpReadiness.js).
  controlNotReady: { type: Array, default: () => [] },
  poseCount: { type: Number, default: 0 },
  projectCrs: { type: String, default: '' },
  // Imported reference DEMs, polygon layers for stable ground, and the camera
  // positions and GCPs as [x, y] in the project CRS (where to fetch a Copernicus DEM).
  references: { type: Array, default: () => [] },
  layers: { type: Array, default: () => [] },
  places: { type: Array, default: () => [] },
})

const emit = defineEmits(['close', 'run'])

// Hold to a reference DEM: the reference, its height uncertainty (its declared vertical
// accuracy, else the default), the stable ground.
const referenceId = ref(props.references[0]?.id ?? null)
const reference = computed(() => props.references.find((r) => r.id === referenceId.value) ?? null)
const declaredSigma = computed(() => (reference.value?.verticalAccuracy > 0 ? reference.value.verticalAccuracy : null))
const sigma = ref(declaredSigma.value ?? DEM_HOLD_DEFAULTS.sigma)
watch(referenceId, () => (sigma.value = declaredSigma.value ?? DEM_HOLD_DEFAULTS.sigma))
watch(
  () => props.references,
  (list) => {
    if (!list.some((r) => r.id === referenceId.value)) referenceId.value = list[0]?.id ?? null
  },
)
const stableSetId = ref('')
const stable = computed(() => props.layers.find((l) => l.id === stableSetId.value) ?? null)
const geographic = computed(() => isGeographic(props.projectCrs))

// The three methods, each disabled with its reason (core/stepEffects/georeference.js).
const project = computed(() => ({
  crs: props.projectCrs,
  crsName: props.projectCrs ? crsInfo(props.projectCrs).name : '',
  geographic: geographic.value,
  hasMatches: props.hasMatches,
  gcps: props.controlCount,
  poses: props.poseCount,
  adjustReady: props.canAdjustWithGcps,
  notReady: props.controlNotReady,
  transformReady: props.canTransform,
}))
const methods = computed(() => georeferenceMethods(project.value))
const source = computed(() => georeferenceSource(project.value))
// Start on the first method that can run: Adjust with GCPs when there is control.
const mode = ref(methods.value.find((m) => !m.disabled)?.id ?? 'transform')
const fitEffect = computed(() => georeferenceFitEffect(mode.value, project.value))
const hold = computed(() =>
  demHoldEffects(
    { sigma: sigma.value },
    {
      referenceName: reference.value?.name ?? null,
      referenceSigma: declaredSigma.value,
      stableName: stable.value?.name ?? null,
      gcps: props.controlCount,
      poses: props.poseCount,
      geographic: geographic.value,
      hasMatches: props.hasMatches,
    },
  ),
)

// Without a reference DEM of one's own: the Copernicus DEM around the camera positions
// and GCPs (composables/useCopernicusDem.js), then chosen here.
const { log } = useLog()
const fetching = ref(false),
  fetchError = ref('')
async function fetchCopDem() {
  fetching.value = true
  fetchError.value = ''
  try {
    const crs = props.projectCrs
    if (crs !== 'EPSG:4326') await ensureProjection(crs)
    const lonLats = props.places.map((p) => (crs === 'EPSG:4326' ? p : transform(p, crs, 'EPSG:4326')))
    const meta = await fetchCopernicusDemAround(lonLats, 'camera positions', { onLog: log })
    referenceId.value = meta.id
  } catch (err) {
    fetchError.value = txError(err)
  } finally {
    fetching.value = false
  }
}

const fetchReason = computed(() =>
  fetching.value
    ? t('georeference.hold.fetching')
    : geographic.value
      ? t('georeference.reason.degrees')
      : !props.places.length
        ? t('georeference.hold.noPlaces')
        : null,
)

// Why the chosen method cannot run, or null.
const blocked = computed(() =>
  mode.value === 'dem' ? hold.value.blocked : (methods.value.find((m) => m.id === mode.value)?.reason ?? null),
)
const canRun = computed(() => !blocked.value)
function run() {
  if (mode.value !== 'dem') return emit('run', { mode: mode.value })
  emit('run', {
    mode: 'dem',
    demHold: { referenceId: referenceId.value, stableSetId: stableSetId.value || null, sigma: sigma.value },
  })
}
</script>

<template>
  <ModalShell :title="t('georeference.title')" @close="emit('close')">
    <SettingsGroup :title="t('georeference.source.title')">
      <SettingsField :label="t('georeference.source.crs')" :hint="t('georeference.source.crsHint')">
        <span class="readout">{{ tx(source.crs) }}</span>
      </SettingsField>
      <SettingsField :label="t('georeference.source.control')">
        <span class="readout">{{ tx(source.control) }}</span>
      </SettingsField>
    </SettingsGroup>

    <SettingsField>
      <template #label
        ><FieldHelp op="georeferencing" param="method">{{ t('georeference.method') }}</FieldHelp></template
      >
      <ChoiceCards v-model="mode" :options="methods" class="method-cards" :aria-label="t('georeference.method')" />
    </SettingsField>

    <template v-if="mode === 'dem'">
      <SettingsStep step="1" :title="t('georeference.step.reference')" :effect="hold.reference">
        <SettingsField label-for="hold-ref">
          <template #label
            ><FieldHelp op="georeferencing" param="holdReference">{{
              t('georeference.hold.reference')
            }}</FieldHelp></template
          >
          <select
            id="hold-ref"
            v-model="referenceId"
            class="field-select"
            :disabled="!references.length"
            :title="references.length ? null : t('georeference.hold.noReference')"
          >
            <option v-if="!references.length" :value="null">{{ t('georeference.hold.noneImported') }}</option>
            <option v-for="r in references" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select>
        </SettingsField>
        <SettingsField :hint="t('georeference.hold.fetchHint')">
          <button
            class="btn"
            type="button"
            :disabled="!places.length || geographic || fetching"
            :title="fetchReason"
            @click="fetchCopDem"
          >
            {{ fetching ? t('georeference.hold.fetchingCop') : t('georeference.hold.copernicus') }}
          </button>
        </SettingsField>
        <p v-if="fetchError" class="hold-error" role="alert">{{ fetchError }}</p>
        <SettingsField label-for="hold-sigma">
          <template #label
            ><FieldHelp
              op="georeferencing"
              param="holdSigma"
              :value="sigma"
              :default-value="declaredSigma ?? DEM_HOLD_DEFAULTS.sigma"
              >{{ t('georeference.hold.sigma') }}</FieldHelp
            ></template
          >
          <input id="hold-sigma" v-model.number="sigma" type="number" min="0.05" step="0.1" class="field-input" />
        </SettingsField>
      </SettingsStep>
      <SettingsStep step="2" :title="t('georeference.step.stable')" :effect="hold.stable">
        <SettingsField label-for="hold-stable">
          <template #label
            ><FieldHelp op="georeferencing" param="holdStable">{{ t('georeference.hold.stable') }}</FieldHelp></template
          >
          <select id="hold-stable" v-model="stableSetId" class="field-select">
            <option value="">{{ t('georeference.hold.everywhere') }}</option>
            <option v-for="l in layers" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
        </SettingsField>
      </SettingsStep>
    </template>
    <SettingsStep
      v-else
      step="1"
      :title="t(mode === 'adjust' ? 'georeference.step.adjust' : 'georeference.step.fit')"
      :effect="fitEffect"
    />

    <WarnBox v-if="blocked">{{ tx(blocked) }}</WarnBox>
    <WarnBox v-else-if="mode !== 'transform'">{{ t('georeference.replaces') }}</WarnBox>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!canRun" :title="tx(blocked) || null" @click="run">
        {{ t(mode === 'transform' ? 'georeference.run.transform' : 'georeference.run.adjust') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.readout {
  font-size: 13px;
  color: var(--text);
}
.method-cards.choice-cards {
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
}
.hold-error {
  margin: 0;
  font-size: 12px;
  color: var(--danger);
}
</style>
