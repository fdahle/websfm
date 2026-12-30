<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch } from 'vue'
import {
  STRETCH_MODES,
  INDEX_PRESETS,
  resolveRasterStyle,
  styleMessage,
  indexBands,
} from '../../../core/io/rasterStyle.js'
import { RAMPS } from '../../../core/products/colormap.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import ModalShell from '../ui/ModalShell.vue'
import I18nText from '../../I18nText.vue'
import { t, tx } from '../../../composables/useI18n.js'

// Band math + contrast stretch for a multi-band / high-bit-depth reference
// raster. Opens from the Reference Data row's "Style bands…".
//
// Applying is a RE-DECODE of the original file (the stored plane is baked 8-bit
// RGBA — see useExternalStore.setRasterStyle), which on a 5000×5000 uint16 scene
// is seconds, not milliseconds. That is why this modal has an explicit Apply
// rather than a live preview on every dropdown change: a preview that re-reads
// 300 MB per keystroke would be worse than no preview. The header preview is the
// CURRENT style's thumbnail, so the user can see what they're changing away from.
const props = defineProps({ raster: { type: Object, required: true } })
const emit = defineEmits(['close', 'apply'])

const bandCount = computed(() => Math.max(1, props.raster.bands || 1))
const bandOptions = computed(() =>
  Array.from({ length: bandCount.value }, (_, i) => ({
    value: i,
    // A raster that names its bands (a reflectance map) shows the names.
    label: props.raster.bandNames?.[i]
      ? t('rasterStyle.bandNamed', { n: i + 1, name: props.raster.bandNames[i] })
      : t('rasterStyle.bandN', { n: i + 1 }),
  })),
)

// Seed from the raster's current style, normalised against its band count.
const s = ref(resolveRasterStyle(props.raster.style, props.raster))
watch(
  () => props.raster,
  (r) => {
    s.value = resolveRasterStyle(r.style, r)
  },
)

const isIndex = computed(() => s.value.mode === 'index')
const preset = computed(() => INDEX_PRESETS[s.value.index] || INDEX_PRESETS.ndvi)
// With named bands, picking an index picks its bands too.
watch(
  () => s.value.index,
  (index) => {
    const bands = indexBands(props.raster.bandNames, index)
    if (bands) Object.assign(s.value, bands)
  },
)
const rampNames = Object.keys(RAMPS)
// The roles an index preset names (rasterStyle.js: NIR, Red edge …), as the catalogue words them.
const roleLabel = (role) => t(`rasterStyle.role.${role.toLowerCase().replace(/\s+/g, '')}`)
const CHANNELS = ['R', 'G', 'B']
const channel = (i) => (s.value.mode === 'rgb' ? CHANNELS[i] : 'V')

// Manual limits are per channel, and only meaningful once the user picks
// 'manual' — prefill them from the ranges the last decode actually resolved so
// the numbers start somewhere sane instead of at 0/1.
watch(
  () => s.value.stretch,
  (mode) => {
    if (mode !== 'manual' || s.value.manual) return
    const ranges = props.raster.style?.ranges
    s.value.manual = (ranges?.length ? ranges : [[0, 1]]).map((r) => (r ? [r[0], r[1]] : [0, 1]))
  },
)

const summary = computed(() => tx(styleMessage(s.value)))

// Apply stays disabled while a number is blank or out of range (rules = the inputs'
// own min/max). The manual limits are free-valued but must be numbers; a field the
// current display mode hides is not checked.
const numbers = computed(() => {
  const st = s.value
  const stretched = !isIndex.value
  const values = { loPct: st.loPct, hiPct: st.hiPct, gamma: st.gamma }
  const rules = {
    loPct: { label: { key: 'rasterStyle.lowPct' }, min: 0, max: 100, when: stretched && st.stretch === 'percentile' },
    hiPct: { label: { key: 'rasterStyle.highPct' }, min: 0, max: 100, when: stretched && st.stretch === 'percentile' },
    gamma: { label: { key: 'rasterStyle.gamma' }, min: 0.1, max: 5 },
  }
  if (stretched && st.stretch === 'manual') {
    ;(st.manual ?? []).forEach((m, i) => {
      const chan = channel(i)
      values[`m${i}lo`] = m[0]
      rules[`m${i}lo`] = { label: t('rasterStyle.lower', { chan }) }
      values[`m${i}hi`] = m[1]
      rules[`m${i}hi`] = { label: t('rasterStyle.upper', { chan }) }
    })
  }
  return checkNumberFields(values, rules)
})

const applyReason = computed(() =>
  numbers.value.valid ? null : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

function apply() {
  // Strip the echoed-back ranges: they describe the PREVIOUS decode, and
  // carrying them into the next one would pin a percentile stretch to stale
  // limits. Manual limits are the user's input and do carry.
  const { ranges: _ranges, ...style } = s.value
  emit('apply', { id: props.raster.id, style })
}
</script>

<template>
  <ModalShell :title="t('rasterStyle.title')" :aria-label="t('rasterStyle.aria')" width="460px" @close="emit('close')">
    <div class="filename">{{ raster.name }}</div>
    <div class="stats">
      <span>{{ t('rasterStyle.bands', { n: raster.bands }) }}</span>
      <span>{{
        t('rasterStyle.format', { float: raster.sampleFormat === 3 ? 'yes' : 'no', bits: raster.bitsPerSample })
      }}</span>
      <span>{{ t('rasterStyle.size', { w: raster.width, h: raster.height }) }}</span>
    </div>

    <img v-if="raster.previewDataUrl" :src="raster.previewDataUrl" class="preview" alt="" />
    <div class="preview-cap">{{ t('rasterStyle.current', { style: styleMessage(raster.style) }) }}</div>

    <div class="field">
      <label class="field-label">{{ t('rasterStyle.display') }}</label>
      <div class="seg">
        <button class="seg-btn" :class="{ active: s.mode === 'gray' }" @click="s.mode = 'gray'">
          {{ t('rasterStyle.mode.gray') }}
        </button>
        <button
          class="seg-btn"
          :class="{ active: s.mode === 'rgb' }"
          :disabled="bandCount < 3"
          :title="bandCount < 3 ? t('rasterStyle.needsThree') : null"
          @click="s.mode = 'rgb'"
        >
          {{ t('rasterStyle.mode.rgb') }}
        </button>
        <button
          class="seg-btn"
          :class="{ active: s.mode === 'index' }"
          :disabled="bandCount < 2"
          :title="bandCount < 2 ? t('rasterStyle.needsTwo') : null"
          @click="s.mode = 'index'"
        >
          {{ t('rasterStyle.mode.index') }}
        </button>
      </div>
    </div>

    <!-- Greyscale -->
    <div v-if="s.mode === 'gray'" class="field">
      <label class="field-label" for="b-gray">{{ t('rasterStyle.band') }}</label>
      <select id="b-gray" v-model.number="s.band" class="field-input short">
        <option v-for="b in bandOptions" :key="b.value" :value="b.value">{{ b.label }}</option>
      </select>
    </div>

    <!-- RGB composite -->
    <template v-if="s.mode === 'rgb'">
      <div class="band-grid">
        <label class="field-label" for="b-r">{{ t('rasterStyle.red') }}</label>
        <select id="b-r" v-model.number="s.bandR" class="field-input short">
          <option v-for="b in bandOptions" :key="b.value" :value="b.value">{{ b.label }}</option>
        </select>
        <label class="field-label" for="b-g">{{ t('rasterStyle.green') }}</label>
        <select id="b-g" v-model.number="s.bandG" class="field-input short">
          <option v-for="b in bandOptions" :key="b.value" :value="b.value">{{ b.label }}</option>
        </select>
        <label class="field-label" for="b-b">{{ t('rasterStyle.blue') }}</label>
        <select id="b-b" v-model.number="s.bandB" class="field-input short">
          <option v-for="b in bandOptions" :key="b.value" :value="b.value">{{ b.label }}</option>
        </select>
      </div>
      <span class="field-hint">{{ t('rasterStyle.rgbHint') }}</span>
    </template>

    <!-- Normalised-difference index -->
    <template v-if="isIndex">
      <div class="field">
        <label class="field-label" for="idx">{{ t('rasterStyle.index') }}</label>
        <select id="idx" v-model="s.index" class="field-input">
          <option v-for="k in Object.keys(INDEX_PRESETS)" :key="k" :value="k">
            {{ t(`rasterStyle.preset.${k}`) }}
          </option>
        </select>
      </div>
      <div class="band-grid">
        <label class="field-label" for="b-a">{{ roleLabel(preset.roleA) }}</label>
        <select id="b-a" v-model.number="s.bandA" class="field-input short">
          <option v-for="b in bandOptions" :key="b.value" :value="b.value">{{ b.label }}</option>
        </select>
        <label class="field-label" for="b-b2">{{ roleLabel(preset.roleB) }}</label>
        <select id="b-b2" v-model.number="s.bandB2" class="field-input short">
          <option v-for="b in bandOptions" :key="b.value" :value="b.value">{{ b.label }}</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="ramp">{{ t('rasterStyle.ramp') }}</label>
        <select id="ramp" v-model="s.ramp" class="field-input short">
          <option v-for="r in rampNames" :key="r" :value="r">{{ r }}</option>
        </select>
        <span class="field-hint">{{ t('rasterStyle.rampHint') }}</span>
      </div>
    </template>

    <!-- Stretch (not applicable to an index) -->
    <div v-if="!isIndex" class="field">
      <label class="field-label" for="stretch">{{ t('rasterStyle.stretch') }}</label>
      <select id="stretch" v-model="s.stretch" class="field-input">
        <option v-for="m in STRETCH_MODES" :key="m" :value="m">
          {{ t(`rasterStyle.stretchMode.${m}`) }}
        </option>
      </select>
      <span v-if="s.stretch === 'minmax'" class="field-hint">{{ t('rasterStyle.minmaxHint') }}</span>
    </div>

    <div v-if="!isIndex && s.stretch === 'percentile'" class="row">
      <label class="field-label" for="lo">{{ t('rasterStyle.lowPct') }}</label>
      <input
        id="lo"
        v-model.number="s.loPct"
        :aria-invalid="numbers.bad.loPct"
        type="number"
        min="0"
        max="100"
        step="0.5"
        class="field-input tiny"
      />
      <label class="field-label" for="hi">{{ t('rasterStyle.highPct') }}</label>
      <input
        id="hi"
        v-model.number="s.hiPct"
        :aria-invalid="numbers.bad.hiPct"
        type="number"
        min="0"
        max="100"
        step="0.5"
        class="field-input tiny"
      />
    </div>

    <div v-if="!isIndex && s.stretch === 'manual' && s.manual" class="field">
      <label class="field-label">{{ t('rasterStyle.manualLimits') }}</label>
      <div v-for="(m, i) in s.manual" :key="i" class="row">
        <span class="chan">{{ channel(i) }}</span>
        <input
          v-model.number="m[0]"
          :aria-invalid="numbers.bad[`m${i}lo`]"
          type="number"
          step="any"
          class="field-input tiny"
        />
        <span class="dash">…</span>
        <input
          v-model.number="m[1]"
          :aria-invalid="numbers.bad[`m${i}hi`]"
          type="number"
          step="any"
          class="field-input tiny"
        />
      </div>
    </div>

    <div class="field">
      <label class="field-label" for="gamma">{{ t('rasterStyle.gamma') }}</label>
      <input
        id="gamma"
        v-model.number="s.gamma"
        :aria-invalid="numbers.bad.gamma"
        type="number"
        min="0.1"
        max="5"
        step="0.1"
        class="field-input tiny"
      />
      <span class="field-hint">{{ t('rasterStyle.gammaHint') }}</span>
    </div>

    <div class="summary"><I18nText k="rasterStyle.willApply" :params="{ style: summary }" /></div>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!numbers.valid" :title="applyReason" @click="apply">
        {{ t('rasterStyle.apply') }}
      </button>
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
  max-height: 170px;
  align-self: center;
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  image-rendering: pixelated;
  background: var(--bg);
}
.preview-cap {
  font-size: 11px;
  color: var(--text-dim);
  text-align: center;
  margin-top: -6px;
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
  width: 160px;
}
.field-input.tiny {
  width: 84px;
}
.field-input:focus {
  outline: none;
  border-color: var(--accent);
}
/* A field Apply is blocked on (utils/numberFields.js); as ui/dialog.css. */
.field-input[aria-invalid='true'] {
  border-color: var(--tone-bad);
}
.band-grid {
  display: grid;
  grid-template-columns: 60px 1fr;
  gap: 6px 10px;
  align-items: center;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.chan {
  font-size: 12px;
  color: var(--text-dim);
  width: 14px;
}
.dash {
  color: var(--text-dim);
}
.seg {
  display: flex;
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
}
.seg-btn:not(:first-child) {
  border-left: none;
}
.seg-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.seg-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.summary {
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  padding: 7px 10px;
  font-size: 11px;
  color: var(--text-dim);
}
</style>
