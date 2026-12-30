<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import FloatingToolbox from './FloatingToolbox.vue'
import { useI18n } from '../../composables/useI18n.js'

// The Orient model tool's toolbox (Tools ▸ Model ▾): which way is up, where the
// origin is, which way X points — for products and exports of a project with no
// georeference (core/products/orientation.js). The coordinates themselves never
// change; this defines the frame they are expressed in. Picking happens in the 3D
// view (Viewer3D pickMode); this toolbox holds the draft.
defineProps({
  // { up:[x,y,z], origin:[x,y,z], headingDeg }
  draft: { type: Object, required: true },
  // null | 'plane' | 'origin' — what the next click in the 3D view sets.
  picking: { type: String, default: null },
  planePicks: { type: Number, default: 0 },
  savedState: { type: String, default: 'none' }, // 'none' | 'active' | 'stale'
  georeferenced: { type: Boolean, default: false },
})
const emit = defineEmits(['pick', 'auto-up', 'centre-origin', 'heading', 'apply', 'clear', 'close'])
const { t } = useI18n()
// Coordinates as the 3D view's readouts show them: three decimals, the dot of the code.
const fmt = (v) => v.map((x) => x.toFixed(3)).join(', ')
</script>

<template>
  <FloatingToolbox
    id="orient"
    :title="t('toolbox.orient.title')"
    :width="290"
    :close-title="t('toolbox.orient.close')"
    close-key="app.escape"
    @close="emit('close')"
  >
    <div v-if="georeferenced" class="tb-hint warn">
      {{ t('toolbox.orient.georeferenced') }}
    </div>
    <div v-if="savedState === 'stale'" class="tb-hint">
      {{ t('toolbox.orient.stale') }}
    </div>

    <div class="tb-line">
      <strong>{{ t('toolbox.orient.up') }}</strong> <span class="vec">{{ fmt(draft.up) }}</span>
    </div>
    <div class="tb-row">
      <button class="tb-textbtn" :class="{ primary: picking === 'plane' }" @click="emit('pick', 'plane')">
        {{
          picking === 'plane' ? t('toolbox.orient.pickingPlane', { n: planePicks + 1 }) : t('toolbox.orient.pickPlane')
        }}
      </button>
      <button class="tb-textbtn" :title="t('toolbox.orient.fromCamerasTitle')" @click="emit('auto-up')">
        {{ t('toolbox.orient.fromCameras') }}
      </button>
    </div>

    <div class="tb-sep" />
    <div class="tb-line">
      <strong>{{ t('toolbox.orient.origin') }}</strong> <span class="vec">{{ fmt(draft.origin) }}</span>
    </div>
    <div class="tb-row">
      <button class="tb-textbtn" :class="{ primary: picking === 'origin' }" @click="emit('pick', 'origin')">
        {{ picking === 'origin' ? t('toolbox.orient.pickingOrigin') : t('toolbox.orient.pickOrigin') }}
      </button>
      <button class="tb-textbtn" @click="emit('centre-origin')">{{ t('toolbox.orient.centre') }}</button>
    </div>

    <div class="tb-sep" />
    <label class="tb-field">
      <span>{{ t('toolbox.orient.heading') }}</span>
      <input
        class="tb-input"
        type="number"
        step="1"
        :value="draft.headingDeg"
        :aria-label="t('toolbox.orient.headingLabel')"
        @change="emit('heading', Number($event.target.value))"
      />
      <span class="tb-val">°</span>
    </label>
    <div class="tb-hint">{{ t('toolbox.orient.headingHint') }}</div>

    <div class="tb-row">
      <button class="tb-textbtn primary" @click="emit('apply')">{{ t('toolbox.orient.apply') }}</button>
      <button
        class="tb-textbtn danger"
        :disabled="savedState === 'none'"
        :title="savedState === 'none' ? t('toolbox.orient.noneSet') : null"
        @click="emit('clear')"
      >
        {{ t('toolbox.orient.remove') }}
      </button>
    </div>
  </FloatingToolbox>
</template>

<style scoped src="./toolbox.css"></style>
<style scoped>
.vec {
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  margin-left: 4px;
}
.warn {
  color: #d4900a;
  margin-bottom: 6px;
}
</style>
