<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { VERTICAL_DATUMS } from '../../../core/verticalDatum.js'
import { t, tx } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'

// Confirm the DEM-vs-orthophoto classification of an already-imported reference
// raster (the parseRaster worker op ran before this opens, and the raster is
// already in the store — this modal *corrects* it rather than gating it).
//
// It opens when the sniff was LOW confidence (a 1-band int16/uint16 raster
// resolved by histogram alone, or by filename alone) — a high-confidence sniff
// (float samples, a nodata tag, ≥3 bands, 1-band uint8) imports silently and
// just logs its reasons, which is safe because the kind stays editable on the
// Reference Data row afterwards. It also opens unconditionally for the sidebar's
// manual "Convert to reference data…" action, where the auto-routing already got
// this file wrong once and its confidence is not worth trusting.
//
// With `mode: 'accuracy'` (the Reference Data row's "Accuracy & datum…") it edits
// only the declarations, whenever: a confident import never opens this modal, and
// Fill Z / GCP picking refuse a DEM height without a declared accuracy.
//
// `data` is { raster: RasterMeta, fileName, mode? } from useModalsStore.
const props = defineProps({ data: { type: Object, required: true } })
const emit = defineEmits(['close', 'set-kind', 'set-accuracy', 'import-as-image'])
const accuracyOnly = computed(() => props.data.mode === 'accuracy')

const raster = computed(() => props.data.raster)
const kind = ref(raster.value.kind)

// Vertical datum matters enough to ask for here rather than bury in a row menu:
// ellipsoid-vs-geoid is tens of metres in Antarctica, systematic and slowly
// varying — exactly the error shape a similarity fit cannot absorb but will
// silently soak into a scale/tilt error.
const verticalDatum = ref(raster.value.verticalDatum || 'unknown')
const verticalAccuracy = ref(raster.value.verticalAccuracy ?? null)
const horizontalAccuracy = ref(raster.value.horizontalAccuracy ?? null)
const vOffset = ref(raster.value.vOffset || 0)

// A datum's name, with the common products that use it.
const HINTED = new Set(['ellipsoidal', 'geoidEGM2008', 'geoidEGM96'])
const datumOption = (id) => {
  const key = id.replace(':', ''),
    label = t(`gcps.datum.${key}`)
  return HINTED.has(key) ? t(`importRaster.datumHint.${key}`, { label }) : label
}
const reasons = computed(() => raster.value.classification?.reasons || [])
const isDem = computed(() => kind.value === 'dem')

const positiveOrNull = (v) => (Number.isFinite(v) && v > 0 ? v : null)
function confirm() {
  if (kind.value !== raster.value.kind) emit('set-kind', { id: raster.value.id, kind: kind.value })
  emit('set-accuracy', {
    id: raster.value.id,
    horizontalAccuracy: positiveOrNull(horizontalAccuracy.value),
    ...(isDem.value
      ? {
          verticalDatum: verticalDatum.value,
          verticalAccuracy: positiveOrNull(verticalAccuracy.value),
          ...(accuracyOnly.value ? { vOffset: Number.isFinite(vOffset.value) ? vOffset.value : 0 } : {}),
        }
      : {}),
  })
  emit('close')
}
</script>

<template>
  <ModalShell
    :title="accuracyOnly ? t('importRaster.title.accuracy', { name: raster.name }) : t('importRaster.title.confirm')"
    :aria-label="accuracyOnly ? t('importRaster.aria.accuracy') : t('importRaster.aria.confirm')"
    width="460px"
    @close="emit('close')"
  >
    <div class="filename">{{ data.fileName }}</div>
    <div class="stats">
      <span>{{ t('importRaster.size', { w: raster.width, h: raster.height }) }}</span>
      <span>{{ t('importRaster.bands', { n: raster.bands }) }}</span>
      <span>{{ raster.dtype }}</span>
      <span>{{ raster.crs || t('importRaster.noCrs') }}</span>
    </div>

    <template v-if="!accuracyOnly">
      <img v-if="raster.previewDataUrl" :src="raster.previewDataUrl" class="preview" alt="" />

      <!-- The reasons are the point of this modal: a guess you can't audit is
         a guess you have to reverse-engineer later. -->
      <div class="why">
        <div class="why-hd">
          <I18nText
            k="importRaster.guessed"
            :params="{ kind: raster.kind, confidence: raster.classification?.confidence ?? 'low' }"
          />
        </div>
        <ul>
          <li v-for="(r, i) in reasons" :key="i">{{ tx(r) }}</li>
        </ul>
      </div>

      <div class="field">
        <label class="field-label">{{ t('importRaster.isLabel') }}</label>
        <div class="seg">
          <button class="seg-btn" :class="{ active: kind === 'dem' }" @click="kind = 'dem'">
            {{ t('importRaster.dem') }}
          </button>
          <button class="seg-btn" :class="{ active: kind === 'ortho' }" @click="kind = 'ortho'">
            {{ t('importRaster.ortho') }}
          </button>
        </div>
      </div>
    </template>

    <div class="field">
      <label class="field-label" for="hacc">
        <FieldHelp op="georeferencing" param="horizontalAccuracy" :value="horizontalAccuracy">{{
          t('importRaster.hAcc')
        }}</FieldHelp>
      </label>
      <input
        id="hacc"
        v-model.number="horizontalAccuracy"
        type="number"
        min="0"
        step="any"
        :placeholder="t('importRaster.unknown')"
        class="field-input short"
      />
      <span class="field-hint">
        {{ t('importRaster.hAccHint') }}
      </span>
    </div>

    <template v-if="isDem">
      <div class="field">
        <label class="field-label" for="vdatum">{{ t('importRaster.vDatum') }}</label>
        <select id="vdatum" v-model="verticalDatum" class="field-input">
          <option v-for="d in VERTICAL_DATUMS" :key="d.id" :value="d.id">
            {{ datumOption(d.id) }}
          </option>
        </select>
        <span v-if="verticalDatum === 'unknown'" class="field-hint warn">
          {{ t('importRaster.unknownWarn') }}
        </span>
      </div>

      <div class="field">
        <label class="field-label" for="vacc">{{ t('importRaster.vAcc') }}</label>
        <input
          id="vacc"
          v-model.number="verticalAccuracy"
          type="number"
          min="0"
          step="any"
          :placeholder="t('importRaster.vAccPlaceholder')"
          class="field-input short"
        />
        <span class="field-hint"><I18nText k="importRaster.vAccHint" /></span>
      </div>

      <div v-if="accuracyOnly" class="field">
        <label class="field-label" for="voff">{{ t('importRaster.vOffset') }}</label>
        <input id="voff" v-model.number="vOffset" type="number" step="any" class="field-input short" />
      </div>
    </template>

    <!-- The escape hatch the routing fork promises: a georeferenced source
         photo is unusual but not impossible. -->
    <button v-if="!accuracyOnly" class="link-btn" @click="emit('import-as-image', { id: raster.id })">
      {{ t('importRaster.asImage') }}
    </button>

    <template #footer>
      <button class="btn btn-primary" @click="confirm">{{ t('importRaster.done') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.filename {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  word-break: break-all;
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 12px;
  color: var(--text-dim);
}
.preview {
  max-width: 100%;
  max-height: 180px;
  align-self: center;
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  image-rendering: pixelated;
  background: var(--bg);
}
.why {
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  padding: 8px 10px;
  font-size: 11px;
  color: var(--text-dim);
}
.why-hd {
  margin-bottom: 4px;
  color: var(--text);
}
.why ul {
  margin: 0;
  padding-left: 16px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.field-hint {
  font-size: 11px;
  color: var(--text-dim);
}
.field-hint.warn {
  color: var(--warn, #d9a441);
}
.field-input {
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  padding: 4px 8px;
}
.field-input.short {
  width: 140px;
}
.field-input:focus {
  outline: none;
  border-color: var(--accent);
}
.seg {
  display: flex;
  gap: 0;
}
.seg-btn {
  flex: 1;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  color: var(--text-dim);
  font: inherit;
  font-size: 12px;
  padding: 6px 10px;
  cursor: pointer;
}
.seg-btn:first-child {
  border-radius: 5px 0 0 5px;
}
.seg-btn:last-child {
  border-radius: 0 5px 5px 0;
  border-left: none;
}
.seg-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.link-btn {
  background: none;
  border: none;
  color: var(--accent);
  font: inherit;
  font-size: 11px;
  text-align: left;
  padding: 0;
  cursor: pointer;
}
.link-btn:hover {
  text-decoration: underline;
}
</style>
