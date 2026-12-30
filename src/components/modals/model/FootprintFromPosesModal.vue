<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { checkNumberFields } from '../../../utils/numberFields.js'
import { ref, computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import WarnBox from '../ui/WarnBox.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { focalPx } from '../../../core/footprint.js'
import { isGeographic, linearCrsUnit } from '../../../core/crs.js'
import { VERTICAL_DATUMS, isVerticalDatum } from '../../../core/verticalDatum.js'
import { t } from '../../../composables/useI18n.js'
import { TERRAIN_DATUM } from '../../../core/terrainHeights.js'
import { useFootprintsStore } from '../../../stores/useFootprintsStore.js'
import { useExternalStore } from '../../../stores/useExternalStore.js'
import { FOOTPRINT_DEFAULTS } from '../../../core/defaults.user.js'
import { footprintsEffects } from '../../../core/stepEffects/footprintsFromPoses.js'

const props = defineProps({
  poses: { type: Array, default: () => [] },
  sensors: { type: Array, default: () => [] },
  images: { type: Array, default: () => [] },
  projectCrs: { type: String, default: null },
})

// A geographic (lat/lon) project CRS is fine — the store ray-casts in a local
// metric frame and maps the result back. Just note it so the units aren't a surprise.
const geographicCrs = computed(() => isGeographic(props.projectCrs))
// Heights are in the project's vertical unit, as the camera heights are (feet in a
// US-feet CRS; metres in a geographic one).
const heightUnit = computed(() => (props.projectCrs && !geographicCrs.value ? linearCrsUnit(props.projectCrs) : 'm'))
const emit = defineEmits(['close', 'run'])
// A vertical datum's name, in the user's language.
const datumText = (id) => t(`gcps.datum.${(isVerticalDatum(id) ? id : 'unknown').replace(':', '')}`)

const { resolveIntrinsics } = useFootprintsStore()

// Defaults live in core/defaults.user.js (single source of truth).
const settings = ref({ ...FOOTPRINT_DEFAULTS })

// Terrain models: the global terrain tiles, or any imported reference DEM.
const external = useExternalStore()
const demOptions = computed(() => [
  { value: 'terrain', label: t('footprints.globalTerrain'), datum: TERRAIN_DATUM },
  ...external.demRasters.map((r) => ({ value: r.id, label: r.name, datum: r.verticalDatum || 'unknown' })),
])
const demDatum = computed(() => demOptions.value.find((o) => o.value === settings.value.demSource)?.datum ?? 'unknown')
// Manual intrinsics override, for poses with no calibrated sensor (e.g. poses
// imported without their images). Prefilled from the first known sensor.
const seed = props.sensors[0] || null
const ov = ref({
  // On only when no pose resolves as-is (same resolver the breakdown uses, so the
  // manual fallback doesn't default-on for EXIF-derivable focals).
  enabled: !props.poses.some((p) => resolveIntrinsics(p, null) != null),
  focal: seed?.focal ?? null,
  unit: seed?.focalUnit === 'px' ? 'px' : 'mm',
  pixelSize: seed?.pixelSize ?? null,
  width: seed?.width ?? null,
  height: seed?.height ?? null,
})

// The override resolved to a { focal(px), width, height } fallback, or null when
// disabled/incomplete (e.g. a mm focal with no pixel size).
const fallback = computed(() => {
  if (!ov.value.enabled) return null
  const f = focalPx({ focal: ov.value.focal, focalUnit: ov.value.unit, pixelSize: ov.value.pixelSize })
  if (!(f > 0) || !(ov.value.width > 0) || !(ov.value.height > 0)) return null
  return { focal: f, width: ov.value.width, height: ov.value.height }
})

// Per-reason eligibility breakdown over all poses, mirroring the store.
// Blank or out-of-range numbers would place footprints at NaN.
const numbers = computed(() => {
  const s = settings.value
  const o = ov.value
  const ground = checkNumberFields(s, {
    groundElev: { label: t('footprints.field.groundElev'), when: s.ground === 'absolute' },
    agl: { label: t('footprints.field.agl'), min: 1, when: s.ground === 'agl' },
  })
  const over = checkNumberFields(o, {
    focal: { label: t('footprints.field.focal'), min: 0.000001, when: o.enabled },
    pixelSize: { label: t('footprints.field.pixelSize'), min: 0.000001, when: o.enabled && o.unit === 'mm' },
    width: { label: t('footprints.field.width'), min: 1, integer: true, when: o.enabled },
    height: { label: t('footprints.field.height'), min: 1, integer: true, when: o.enabled },
  })
  return { valid: ground.valid && over.valid, reason: [ground.reason, over.reason].filter(Boolean).join('; ') }
})
const breakdown = computed(() => {
  const b = { ok: 0, noPose: 0, noElevation: 0, noAngles: 0, noSensor: 0, belowPlane: 0 }
  const s = settings.value
  for (const p of props.poses) {
    if (p.enabled === false) continue
    if (p.x == null || p.y == null) {
      b.noPose++
      continue
    }
    if (p.z == null) {
      b.noElevation++
      continue
    }
    if (!s.assumeNadir && (p.omega == null || p.phi == null || p.kappa == null)) {
      b.noAngles++
      continue
    }
    if (!resolveIntrinsics(p, fallback.value)) {
      b.noSensor++
      continue
    }
    // The terrain under a camera is only known once it is read, at run time.
    const groundZ = s.ground === 'agl' ? p.z - s.agl : s.ground === 'absolute' ? s.groundElev : null
    if (groundZ != null && groundZ >= p.z) {
      b.belowPlane++
      continue
    }
    b.ok++
  }
  return b
})

const groundOptions = computed(() => [
  { id: 'dem', label: t('footprints.ground.dem') },
  { id: 'absolute', label: t('footprints.ground.absolute') },
  { id: 'agl', label: t('footprints.ground.agl') },
])

// What each step does with these poses (core/stepEffects/footprintsFromPoses.js).
const effects = computed(() =>
  footprintsEffects(settings.value, {
    demName: demOptions.value.find((o) => o.value === settings.value.demSource)?.label,
    demDatum: datumText(demDatum.value),
    poseDatum: settings.value.poseDatum === 'unknown' ? null : datumText(settings.value.poseDatum),
    unit: heightUnit.value,
    breakdown: breakdown.value,
    total: props.poses.filter((p) => p.enabled !== false).length,
    fallback: !!fallback.value,
  }),
)

function run() {
  emit('run', { ...settings.value, intrinsics: fallback.value })
}
</script>

<template>
  <ModalShell :title="t('footprints.title')" @close="emit('close')">
    <p class="intro">{{ t('footprints.intro') }}</p>
    <p v-if="geographicCrs" class="intro">{{ t('footprints.geographic', { crs: projectCrs }) }}</p>

    <SettingsStep step="1" :title="t('footprints.step.ground')" :effect="effects.ground">
      <SettingsField>
        <template #label
          ><FieldHelp op="footprints-from-poses" param="ground">{{ t('footprints.ground.label') }}</FieldHelp></template
        >
        <SegmentedControl v-model="settings.ground" :options="groundOptions" />
      </SettingsField>
      <template v-if="settings.ground === 'dem'">
        <SettingsField label-for="fp-dem">
          <template #label
            ><FieldHelp op="footprints-from-poses" param="demSource">{{ t('footprints.terrain') }}</FieldHelp></template
          >
          <select id="fp-dem" v-model="settings.demSource" class="field-select">
            <option v-for="o in demOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </SettingsField>
        <SettingsField label-for="fp-datum">
          <template #label
            ><FieldHelp op="footprints-from-poses" param="poseDatum">{{
              t('footprints.cameraHeights')
            }}</FieldHelp></template
          >
          <select id="fp-datum" v-model="settings.poseDatum" class="field-select">
            <option v-for="d in VERTICAL_DATUMS" :key="d.id" :value="d.id">{{ datumText(d.id) }}</option>
          </select>
        </SettingsField>
      </template>
      <SettingsField
        v-else-if="settings.ground === 'absolute'"
        label-for="fp-elev"
        :unit="t('footprints.elevationUnit', { unit: heightUnit })"
      >
        <template #label>
          <FieldHelp
            op="footprints-from-poses"
            param="groundElev"
            :value="settings.groundElev"
            :default-value="FOOTPRINT_DEFAULTS.groundElev"
            >{{ t('footprints.elevation') }}</FieldHelp
          >
        </template>
        <input id="fp-elev" v-model.number="settings.groundElev" type="number" step="any" class="field-input" />
      </SettingsField>
      <SettingsField v-else label-for="fp-agl" :unit="t('footprints.aglUnit', { unit: heightUnit })">
        <template #label>
          <FieldHelp
            op="footprints-from-poses"
            param="agl"
            :value="settings.agl"
            :default-value="FOOTPRINT_DEFAULTS.agl"
            >{{ t('footprints.flyingHeight') }}</FieldHelp
          >
        </template>
        <input id="fp-agl" v-model.number="settings.agl" type="number" min="1" step="any" class="field-input" />
      </SettingsField>
    </SettingsStep>

    <SettingsStep step="2" :title="t('footprints.step.cameras')" :effect="effects.cameras">
      <SettingsField>
        <template #label>
          <FieldHelp
            op="footprints-from-poses"
            param="assumeNadir"
            :value="settings.assumeNadir"
            :default-value="FOOTPRINT_DEFAULTS.assumeNadir"
            >{{ t('footprints.assumeNadir') }}</FieldHelp
          >
        </template>
        <label class="checkbox-row"
          ><input v-model="settings.assumeNadir" type="checkbox" class="checkbox" />
          {{ t('footprints.assumeNadirFor') }}</label
        >
      </SettingsField>
      <SettingsField>
        <template #label
          ><FieldHelp op="footprints-from-poses" param="intrinsics">{{
            t('footprints.intrinsics')
          }}</FieldHelp></template
        >
        <label class="checkbox-row"
          ><input v-model="ov.enabled" type="checkbox" class="checkbox" /> {{ t('footprints.intrinsicsFor') }}</label
        >
        <div v-if="ov.enabled" class="override">
          <div class="ov-row">
            <label class="ov-field"
              ><span class="ov-label">{{ t('footprints.focal') }}</span>
              <input v-model.number="ov.focal" type="number" min="0" step="any" class="field-input sm"
            /></label>
            <label class="ov-field"
              ><span class="ov-label">{{ t('footprints.unit') }}</span>
              <select v-model="ov.unit" class="field-select sm">
                <option value="px">{{ t('footprints.pixels') }}</option>
                <option value="mm">mm</option>
              </select></label
            >
            <label v-if="ov.unit === 'mm'" class="ov-field"
              ><span class="ov-label">{{ t('footprints.pixelSize') }}</span>
              <input v-model.number="ov.pixelSize" type="number" min="0" step="any" class="field-input sm"
            /></label>
          </div>
          <div class="ov-row">
            <label class="ov-field"
              ><span class="ov-label">{{ t('footprints.width') }}</span>
              <input v-model.number="ov.width" type="number" min="1" step="1" class="field-input sm"
            /></label>
            <label class="ov-field"
              ><span class="ov-label">{{ t('footprints.height') }}</span>
              <input v-model.number="ov.height" type="number" min="1" step="1" class="field-input sm"
            /></label>
          </div>
          <span v-if="ov.unit === 'mm' && !ov.pixelSize" class="field-hint warn">
            {{ t('footprints.mmNeedsPitch') }}
          </span>
        </div>
      </SettingsField>
    </SettingsStep>

    <WarnBox v-if="breakdown.ok === 0">{{ t('footprints.noPose') }}</WarnBox>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!numbers.valid || breakdown.ok === 0"
        :title="!numbers.valid ? numbers.reason : breakdown.ok === 0 ? t('footprints.noPoseTitle') : null"
        @click="run"
      >
        {{ t('footprints.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.intro {
  font-size: 12px;
  color: var(--text-dim);
  margin: 0;
  line-height: 1.45;
}
.field-hint.warn {
  color: #d89a3a;
}
.override {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-left: 22px;
  margin-top: 6px;
}
.ov-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.ov-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ov-label {
  font-size: 11px;
  color: var(--text-dim);
}
.field-input.sm {
  width: 92px;
}
.field-select.sm {
  min-width: 92px;
}
</style>
