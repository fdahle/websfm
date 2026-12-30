<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import Icon from '../Icon.vue'
import FloatingToolbox from './FloatingToolbox.vue'
import { keyLabel } from '../../utils/shortcutLabels.js'
import { t } from '../../composables/useI18n.js'

// Floating mask-editing toolbar shown over the image viewport while the tab is
// in mask-edit mode. Pure presentation: tool/brush/opacity state lives in the
// owning ViewerImage, which also implements every action. The chrome (title,
// drag, ×) is the shared FloatingToolbox; its position sticks across images and tabs
// for the session (not persisted).
const props = defineProps({
  tool: { type: String, default: null }, // 'brush' | 'erase' | 'rect' | 'smart' | null (pan)
  brushRadius: { type: Number, default: 20 },
  opacity: { type: Number, default: 0.45 },
  hasMask: { type: Boolean, default: false },
  canUndo: { type: Boolean, default: false },
  canRedo: { type: Boolean, default: false },
  // Smart Select (SAM2): its state (useSmartSelect.js smartStatus, worded here as
  // mask.smart.status.<state>) + whether an outline is previewed (enables its buttons),
  // and the name of the photo just left with an outline not added (or null).
  smartStatus: { type: String, default: '' },
  smartHasPreview: { type: Boolean, default: false },
  smartNotAdded: { type: String, default: null },
  // False on a very large scan (only its reduced copy is shown): the painting tools
  // are off; invert / clear / undo still work.
  paintable: { type: Boolean, default: true },
})

const emit = defineEmits([
  'set-tool',
  'update:brushRadius',
  'update:opacity',
  'invert',
  'undo',
  'redo',
  'open-masks',
  'clear',
  'close',
  'smart-commit',
  'smart-keep',
  'smart-discard',
])

const TOOLS = [
  { id: 'brush', icon: 'brush', title: () => t('mask.tool.brush', { key: keyLabel('mask.brush') }) },
  { id: 'erase', icon: 'eraser', title: () => t('mask.tool.erase', { key: keyLabel('mask.erase') }) },
  {
    id: 'rect',
    icon: 'rect',
    title: () => t('mask.tool.rect', { key: keyLabel('mask.rect'), erase: keyLabel('mask.rectErase') }),
  },
  { id: 'smart', icon: 'sparkles', title: () => t('mask.tool.smart', { key: keyLabel('mask.smart') }) },
]

// The brush size matters to Brush and Eraser only; the slider shows with them.
const hasSize = computed(() => props.paintable && (props.tool === 'brush' || props.tool === 'erase'))

// Clicking the active tool deselects it → pan/zoom without leaving edit mode.
function pickTool(id) {
  if (!props.paintable) return
  emit('set-tool', props.tool === id ? null : id)
}
</script>

<template>
  <FloatingToolbox
    id="mask"
    :title="t('mask.title')"
    :width="168"
    :close-title="t('mask.close')"
    close-key="app.escape"
    @close="emit('close')"
  >
    <!-- Undo and redo in the title bar (a press there must not start a drag). -->
    <template #header>
      <button
        class="mt-btn mt-head"
        :class="{ disabled: !canUndo }"
        :title="canUndo ? t('mask.undo', { key: keyLabel('mask.undo') }) : t('mask.nothingToUndo')"
        :aria-label="t('mask.undo', { key: keyLabel('mask.undo') })"
        :aria-disabled="!canUndo"
        @mousedown.stop
        @click="canUndo && emit('undo')"
      >
        <Icon name="undo" class="mt-icon" />
      </button>
      <button
        class="mt-btn mt-head"
        :class="{ disabled: !canRedo }"
        :title="canRedo ? t('mask.redo', { key: keyLabel('mask.redo') }) : t('mask.nothingToRedo')"
        :aria-label="t('mask.redo', { key: keyLabel('mask.redo') })"
        :aria-disabled="!canRedo"
        @mousedown.stop
        @click="canRedo && emit('redo')"
      >
        <Icon name="redo" class="mt-icon" />
      </button>
    </template>

    <!-- The painting tools, then what acts on the whole mask, each row under its name, in
         four columns so the rows line up. Smart Select's panel opens under the sliders, so
         no button moves when it does. -->
    <div class="mt-group">{{ t('mask.group.paint') }}</div>
    <div class="mt-row">
      <button
        v-for="tl in TOOLS"
        :key="tl.id"
        class="mt-btn"
        :class="{ active: tool === tl.id && paintable, disabled: !paintable }"
        :title="paintable ? tl.title() : t('mask.tool.largeScan')"
        :aria-label="tl.title()"
        :aria-pressed="tool === tl.id && paintable"
        :aria-disabled="!paintable"
        @click="pickTool(tl.id)"
      >
        <Icon :name="tl.icon" class="mt-icon" />
      </button>
    </div>

    <div class="mt-group">{{ t('mask.group.whole') }}</div>
    <div class="mt-row">
      <button class="mt-btn" :title="t('mask.invert', { key: keyLabel('mask.invert') })" @click="emit('invert')">
        <Icon name="invert" class="mt-icon" />
      </button>
      <button
        class="mt-btn"
        :title="t('mask.openMasks')"
        :aria-label="t('mask.rulesAndFiles')"
        @click="emit('open-masks')"
      >
        <Icon name="mask-rules" class="mt-icon" />
      </button>
      <button
        class="mt-btn danger"
        :class="{ disabled: !hasMask }"
        :title="hasMask ? t('mask.clear') : t('mask.noMask')"
        @click="hasMask && emit('clear')"
      >
        <Icon name="x" class="mt-icon" />
      </button>
    </div>

    <label class="mt-slider" :title="t('mask.opacityTip')">
      <span class="mt-label">{{ t('mask.opacity') }}</span>
      <input
        type="range"
        min="0.1"
        max="1"
        step="0.05"
        :value="opacity"
        @input="emit('update:opacity', Number($event.target.value))"
      />
      <span class="mt-val">{{ t('mask.percent', { n: opacity }) }}</span>
    </label>

    <!-- Only Brush and Eraser have a size; it sits under Opacity, beside the other part that
         comes and goes with the tool (Smart Select's panel). -->
    <label
      v-if="hasSize"
      class="mt-slider"
      :title="t('mask.sizeTip', { smaller: keyLabel('mask.smaller'), larger: keyLabel('mask.larger') })"
    >
      <span class="mt-label">{{ t('mask.size') }}</span>
      <input
        type="range"
        min="4"
        max="80"
        step="1"
        :value="brushRadius"
        @input="emit('update:brushRadius', Number($event.target.value))"
      />
      <span class="mt-val">{{ brushRadius }}</span>
    </label>

    <!-- Smart Select panel: status + what to do with the previewed outline. -->
    <div v-if="tool === 'smart' && paintable" class="mt-smart">
      <div v-if="smartNotAdded != null" class="mt-smart-lost">
        {{ t('mask.smart.notAdded', { name: smartNotAdded }) }}
      </div>
      <div class="mt-smart-status">{{ t(`mask.smart.status.${smartStatus || 'idle'}`) }}</div>
      <div class="mt-hint">{{ t('mask.smart.hint', { carve: keyLabel('mask.smartCarve') }) }}</div>
      <div class="mt-row mt-smart-actions">
        <button
          class="mt-textbtn add"
          :class="{ disabled: !smartHasPreview }"
          :title="
            smartHasPreview ? t('mask.smart.addTip', { key: keyLabel('mask.smartAdd') }) : t('mask.smart.noOutline')
          "
          :aria-disabled="!smartHasPreview"
          @click="smartHasPreview && emit('smart-commit')"
        >
          {{ t('mask.smart.add') }}
        </button>
        <button
          class="mt-textbtn add"
          :class="{ disabled: !smartHasPreview }"
          :title="
            smartHasPreview ? t('mask.smart.keepTip', { key: keyLabel('mask.smartKeep') }) : t('mask.smart.noOutline')
          "
          :aria-disabled="!smartHasPreview"
          @click="smartHasPreview && emit('smart-keep')"
        >
          {{ t('mask.smart.keep') }}
        </button>
        <button
          class="mt-textbtn"
          :class="{ disabled: !smartHasPreview }"
          :title="
            smartHasPreview
              ? t('mask.smart.discardTip', { key: keyLabel('mask.smartDiscard') })
              : t('mask.smart.noOutline')
          "
          :aria-disabled="!smartHasPreview"
          @click="smartHasPreview && emit('smart-discard')"
        >
          {{ t('mask.smart.discard') }}
        </button>
      </div>
    </div>
  </FloatingToolbox>
</template>

<style scoped>
.mt-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  justify-items: center;
  align-items: center;
  gap: 4px;
  margin-bottom: 6px;
}
.mt-group {
  margin: 0 0 3px 2px;
  font-size: 9.5px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-dim);
}
.mt-btn.mt-head {
  width: 22px;
  height: 22px;
}
.mt-head .mt-icon {
  width: 14px;
  height: 14px;
}

.mt-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  background: none;
  border: 1px solid transparent;
  border-radius: 5px;
  color: var(--text);
  cursor: pointer;
  padding: 0;
}
.mt-btn:hover {
  background: var(--hover-bg);
}
.mt-btn.active {
  background: var(--active-bg, var(--hover-bg));
  border-color: var(--accent);
  color: var(--accent);
}
.mt-btn.danger:hover {
  color: #ff8a8a;
}
.mt-btn.disabled {
  opacity: 0.35;
  cursor: default;
}
.mt-btn.disabled:hover {
  background: none;
  color: var(--text);
}

.mt-icon {
  width: 16px;
  height: 16px;
}

/* Smart Select panel */
.mt-smart {
  margin: 8px -4px 0;
  padding: 6px;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  background: var(--hover-bg);
}
.mt-smart-status {
  font-size: 11px;
  color: var(--text);
  margin-bottom: 3px;
  min-height: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mt-hint {
  font-size: 9px;
  color: var(--text-dim);
  margin-bottom: 6px;
  line-height: 1.3;
}
.mt-smart-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 0;
}
.mt-smart-lost {
  font-size: 10px;
  color: var(--warn, #d9a441);
  margin-bottom: 4px;
  line-height: 1.3;
}
.mt-textbtn {
  flex: 1 1 auto;
  padding: 4px 6px;
  font-size: 11px;
  background: none;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text);
  cursor: pointer;
}
.mt-textbtn:hover {
  background: var(--panel);
}
.mt-textbtn.add {
  border-color: var(--accent);
  color: var(--accent);
}
.mt-textbtn.disabled {
  opacity: 0.4;
  cursor: default;
  border-color: var(--panel-border);
  color: var(--text-dim);
}
.mt-textbtn.disabled:hover {
  background: none;
}

.mt-slider {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 10px;
  color: var(--text-dim);
}

.mt-slider input[type='range'] {
  flex: 1;
  min-width: 0;
  accent-color: var(--accent);
}

.mt-label {
  width: 38px;
  flex-shrink: 0;
}
.mt-val {
  width: 30px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
