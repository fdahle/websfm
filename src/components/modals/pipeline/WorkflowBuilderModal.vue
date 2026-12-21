<script setup>
import { closeUnlessDirty, confirmDialog } from '../../../composables/useConfirmations.js'
import { computed, ref, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import {
  BLOCK_PRESET_OP,
  WORKFLOW_BLOCK_BY_ID,
  WORKFLOW_BLOCKS,
  WORKFLOW_CATEGORIES,
  BLOCK_NAME_RE,
  applyDialogPreset,
  blockOutputValid,
  blockTargets,
  createWorkflowBlock,
  renameWorkflowBlock,
  suggestBlockName,
  updateWorkflowSetting,
  workflowPreflight,
} from '../../../core/workflow.js'
import { END_TARGET, GATE_METRIC_BY_ID, gateDefaults, gateNumber, gateUnit } from '../../../core/workflowGate.js'
import { parseWorkflowRecipe, workflowRecipeText } from '../../../core/workflowRecipe.js'
import { dialogPresets, loadDialogPresets } from '../../../composables/dialogPresets.js'
import { t, tOr, tx } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'

const props = defineProps({
  workflows: { type: Array, default: () => [] },
  activeId: { type: String, default: null },
  templates: { type: Array, default: () => [] },
  runs: { type: Array, default: () => [] },
  state: { type: Object, default: () => ({}) },
  running: { type: Boolean, default: false },
  pause: { type: Object, default: null },
  statuses: { type: Object, default: () => ({}) },
  currentBlockId: { type: String, default: null },
})
const emit = defineEmits([
  'close',
  'set-active',
  'add-workflow',
  'update-workflow',
  'duplicate-workflow',
  'remove-workflow',
  'save-template',
  'apply-template',
  'remove-template',
  'run',
  'respond',
  'stop',
])

const activeBlockId = ref(null)
const paletteSearch = ref('')
const view = ref('visual')
const draggedId = ref(null)

const workflow = computed(() => props.workflows.find((w) => w.id === props.activeId) ?? props.workflows[0] ?? null)
const activeBlock = computed(() => workflow.value?.blocks.find((b) => b.id === activeBlockId.value) ?? null)
const activeSpec = computed(() => (activeBlock.value ? WORKFLOW_BLOCK_BY_ID.get(activeBlock.value.type) : null))
// Control blocks show every field: a gate without its threshold or failure action
// is not a gate. `when` hides a field that does not apply (the fail target unless
// the gate branches).
const inspectorFields = computed(() => {
  const fields = (activeSpec.value?.fields ?? []).filter((f) => !f.when || f.when(activeBlock.value.settings))
  return workflow.value?.displayLevel === 'guided' && !activeSpec.value?.control ? fields.slice(0, 2) : fields
})
const checks = computed(() => (workflow.value ? workflowPreflight(workflow.value, props.state) : []))
const errors = computed(() => checks.value.filter((x) => x.level === 'error'))
// The first dependency problem, and how many more, for the Run buttons' tooltip.
const errorsTitle = computed(() => {
  const first = tx(errors.value[0]?.message)
  const more = errors.value.length - 1
  return more > 0 ? t('workflowBuilder.footer.more', { message: first, n: more }) : first
})
// Names in the user's language, by id; the core table's English where the catalogue has none.
const blockLabel = (type) => tOr(`workflowBuilder.block.${type}`, WORKFLOW_BLOCK_BY_ID.get(type)?.label ?? type)
const categoryLabel = (c) => tOr(`workflowBuilder.category.${c.toLowerCase().replace(/[^a-z]/g, '')}`, c)
const fieldLabel = (type, field) =>
  tOr(`workflowBuilder.fieldIn.${type}.${field.key}`, tOr(`workflowBuilder.field.${field.key}`, field.label))
const unitLabel = (unit) => (unit === 'CRS units' ? t('workflowBuilder.crsUnits') : unit)
const metricLabel = (id) => tOr(`workflowBuilder.metric.${id}`, GATE_METRIC_BY_ID.get(id)?.label ?? id)
function optionText(field, option) {
  const value = optionValue(option)
  if (field.key === 'metric') {
    const unit = GATE_METRIC_BY_ID.get(value)?.unit
    return unit ? `${metricLabel(value)} (${unitLabel(unit)})` : metricLabel(value)
  }
  if (field.key === 'onFail') return tOr(`workflowBuilder.failAction.${value}`, optionLabel(option))
  if (typeof value !== 'string') return optionLabel(option)
  return tOr(`workflowBuilder.optIn.${field.key}.${value}`, tOr(`workflowBuilder.opt.${value}`, optionLabel(option)))
}
const visiblePalette = computed(() =>
  WORKFLOW_BLOCKS.filter((b) => {
    const q = paletteSearch.value.trim().toLowerCase()
    if (!q) return true
    return [b.label, b.category, blockLabel(b.id), categoryLabel(b.category)].some((s) => s.toLowerCase().includes(q))
  }),
)
const recipeText = computed(() => (workflow.value ? workflowRecipeText(workflow.value) : ''))
// The editable recipe: a draft that follows the blocks until it is edited, then
// waits for Apply (or Revert). Apply parses it back into the same block graph and
// refuses, with line numbers, anything it cannot read exactly.
const recipeDraft = ref('')
const recipeDirty = ref(false)
const recipeErrors = ref([])
watch(
  recipeText,
  (text) => {
    if (!recipeDirty.value) recipeDraft.value = text
  },
  { immediate: true },
)
watch(
  () => workflow.value?.id,
  () => revertRecipe(),
)
function editRecipe(text) {
  recipeDraft.value = text
  recipeDirty.value = true
}
function revertRecipe() {
  recipeDirty.value = false
  recipeErrors.value = []
  recipeDraft.value = recipeText.value
}
function applyRecipe() {
  const { workflow: parsed, errors: problems } = parseWorkflowRecipe(recipeDraft.value, workflow.value)
  recipeErrors.value = problems
  if (!parsed) return
  patchWorkflow({
    name: parsed.name,
    displayLevel: parsed.displayLevel,
    defaults: parsed.defaults,
    blocks: parsed.blocks,
  })
  recipeDirty.value = false
  recipeDraft.value = workflowRecipeText(parsed)
}
// The × , Escape or a click beside the dialog: an edited recipe not applied yet asks first.
// Removing a saved template cannot be undone: ask, as Settings asks for a preset.
async function removeTemplate(item) {
  const ok = await confirmDialog({
    title: t('workflowBuilder.confirm.removeTemplate'),
    message: t('workflowBuilder.confirm.removeTemplateMessage', { name: item.name }),
    confirmLabel: t('workflowBuilder.confirm.remove'),
  })
  if (ok) emit('remove-template', item.id)
}
function close() {
  closeUnlessDirty(recipeDirty.value, () => emit('close'))
}
// Another workflow (switched to, new or a duplicate) drops an edited recipe not applied
// yet: ask first, as closing does. The list shows this workflow until the switch happens.
function leaveWorkflow(go) {
  closeUnlessDirty(recipeDirty.value, go)
}
function switchWorkflow(select) {
  const id = select.value
  select.value = workflow.value.id
  leaveWorkflow(() => emit('set-active', id))
}
const hasEnabledBlocks = computed(() => workflow.value?.blocks.some((block) => block.enabled) ?? false)

watch(
  workflow,
  (next) => {
    if (!next?.blocks.some((b) => b.id === activeBlockId.value)) activeBlockId.value = next?.blocks[0]?.id ?? null
  },
  { immediate: true },
)

function patchWorkflow(patch) {
  if (!workflow.value || props.running) return
  emit('update-workflow', { id: workflow.value.id, patch })
}
function patchBlock(id, patch) {
  const blocks = workflow.value.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b))
  patchWorkflow({ blocks })
}
// The presets saved in the step's own dialog (Save preset… there), to start a block from.
loadDialogPresets()
const blockPresets = computed(() => {
  const op = activeBlock.value ? BLOCK_PRESET_OP[activeBlock.value.type] : null
  const list = op ? dialogPresets.value?.[op] : null
  return Array.isArray(list) ? list.filter((p) => p?.name) : []
})
const presetNote = ref('')
watch(activeBlockId, () => (presetNote.value = ''))
function startFromPreset(event) {
  const name = event.target.value
  event.target.value = ''
  const preset = blockPresets.value.find((p) => p.name === name)
  if (!activeBlock.value || !preset || props.running) return
  const { settings, applied, dropped } = applyDialogPreset(activeBlock.value.type, activeBlock.value.settings, preset)
  patchBlock(activeBlock.value.id, { settings })
  presetNote.value = applied.length
    ? t('workflowBuilder.fromPreset.applied', { n: applied.length, name, left: dropped.length })
    : t('workflowBuilder.fromPreset.defaults', { name })
}
function patchSetting(key, raw, type) {
  if (!activeBlock.value) return
  let value = raw
  if (type === 'number') value = raw === '' ? null : Number(raw)
  if (type === 'boolean') value = !!raw
  const settings = updateWorkflowSetting(activeBlock.value.settings, key, value, activeBlock.value.type)
  patchBlock(activeBlock.value.id, { settings })
}
// A multi-choice setting keeps its options' order, which is the run order.
function toggleMulti(field, option, on) {
  const current = activeBlock.value.settings[field.key] ?? []
  const values = optionValues(field).filter((o) => (o === option ? on : current.includes(o)))
  patchSetting(field.key, values, 'multi')
}
const optionValue = (o) => (o && typeof o === 'object' ? o.value : o)
const optionLabel = (o) => (o && typeof o === 'object' ? o.label : String(o))
const optionValues = (field) => (field.options ?? []).map(optionValue)

// ── Names and jumps ──────────────────────────────────────────────────────────
const nameError = ref('')
function renameBlock(raw) {
  const name = raw.trim()
  const taken = workflow.value.blocks.some((b) => b.id !== activeBlock.value.id && b.name === name)
  if (name && (!BLOCK_NAME_RE.test(name) || name === END_TARGET || taken)) {
    nameError.value = taken
      ? t('workflowBuilder.inspector.nameTaken', { name })
      : t('workflowBuilder.inspector.nameInvalid')
    return
  }
  nameError.value = ''
  patchWorkflow({ blocks: renameWorkflowBlock(workflow.value, activeBlock.value.id, name) })
}
watch(activeBlockId, () => {
  nameError.value = ''
})
// The blocks a jump from the selected block may go to: those below it.
const jumpChoices = computed(() => {
  const index = workflow.value?.blocks.findIndex((b) => b.id === activeBlockId.value) ?? -1
  return (workflow.value?.blocks ?? [])
    .map((block, i) => ({ block, i }))
    .filter((x) => x.i > index)
    .map(({ block, i }) => ({ id: block.id, label: `${i + 1}. ${blockTitle(block)}` }))
})
function targetSelectValue(target) {
  if (!target || target === END_TARGET) return target || ''
  return workflow.value.blocks.find((b) => b.name === target)?.id ?? `missing:${target}`
}
// Pointing a jump at an unnamed block names it: the name is what the jump stores,
// and what the recipe text writes.
function setTarget(key, value) {
  let blocks = workflow.value.blocks
  let target = value
  if (value && value !== END_TARGET) {
    const block = blocks.find((b) => b.id === value)
    if (!block) return
    target = block.name || suggestBlockName(workflow.value, block.type)
    if (!block.name) blocks = blocks.map((b) => (b.id === value ? { ...b, name: target } : b))
  }
  const id = activeBlock.value.id
  blocks = blocks.map((b) =>
    b.id === id ? { ...b, settings: updateWorkflowSetting(b.settings, key, target, b.type) } : b,
  )
  patchWorkflow({ blocks })
}
function blockTitle(block) {
  const label = blockLabel(block.type)
  return block.name ? `${label} · ${block.name}` : label
}
// The jumps drawn on the lane: on the jumping block, and as an incoming mark on the
// target, so a branch reads in both directions.
function jumpsOf(block) {
  return blockTargets(block)
    .filter((jump) => jump.target)
    .map((jump) => ({
      ...jump,
      text: t('workflowBuilder.jump.to', { role: jump.role, target: jump.target }),
    }))
}
const incoming = computed(() => {
  const map = new Map()
  for (const b of workflow.value?.blocks ?? []) {
    for (const jump of jumpsOf(b)) {
      if (jump.target === END_TARGET) continue
      const from = t('workflowBuilder.jump.from', { role: jump.role, name: b.name || blockLabel(b.type) })
      map.set(jump.target, [...(map.get(jump.target) ?? []), from])
    }
  }
  return map
})
const blockIntro = computed(() => {
  const spec = activeSpec.value
  if (activeBlock.value?.type === 'gate') return t('workflowBuilder.inspector.introGate')
  if (activeBlock.value?.type === 'goto') return t('workflowBuilder.inspector.introGoto')
  if (spec?.tool) return t('workflowBuilder.inspector.introTool', { kind: spec.tool.kind })
  return t(`workflowBuilder.inspector.${spec?.automated ? 'introAuto' : 'introPause'}`)
})
// A short choice of a few short words (Low · Medium · High) shows as buttons, as the
// dialogs show them; a longer one stays a list.
function segmented(field) {
  const labels = (field.options ?? []).map((o) => optionText(field, o))
  return labels.length >= 2 && labels.length <= 4 && labels.join('').length <= 28
}
function fieldDefault(field) {
  if (field.key === 'threshold' && activeBlock.value?.type === 'gate')
    return gateDefaults(activeBlock.value.settings.metric).threshold
  const v = activeSpec.value?.settings?.[field.key]
  return typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? v : null
}
function addBlock(type) {
  const block = createWorkflowBlock(type)
  patchWorkflow({ blocks: [...workflow.value.blocks, block] })
  activeBlockId.value = block.id
}
// Removing a block or a workflow throws away its settings: ask first.
async function removeBlock(id) {
  const block = workflow.value.blocks.find((b) => b.id === id)
  if (!block) return
  const ok = await confirmDialog({
    title: t('workflowBuilder.confirm.removeBlock'),
    message: t('workflowBuilder.confirm.removeBlockMessage', { name: blockTitle(block) }),
    confirmLabel: t('workflowBuilder.confirm.remove'),
  })
  if (ok) patchWorkflow({ blocks: workflow.value.blocks.filter((b) => b.id !== id) })
}
async function removeWorkflow() {
  const wf = workflow.value
  const ok = await confirmDialog({
    title: t('workflowBuilder.confirm.deleteWorkflow'),
    message: t('workflowBuilder.confirm.deleteWorkflowMessage', { name: wf.name, n: wf.blocks.length }),
    confirmLabel: t('workflowBuilder.confirm.delete'),
  })
  if (ok) emit('remove-workflow', wf.id)
}
function duplicateBlock(id) {
  const index = workflow.value.blocks.findIndex((b) => b.id === id)
  if (index < 0) return
  const source = workflow.value.blocks[index]
  // The copy is unnamed: names are unique, and jumps keep pointing at the original.
  const copy = createWorkflowBlock(source.type)
  copy.enabled = source.enabled
  copy.settings = JSON.parse(JSON.stringify(source.settings))
  copy.reusePolicy = source.reusePolicy
  copy.warningPolicy = source.warningPolicy
  const blocks = [...workflow.value.blocks]
  blocks.splice(index + 1, 0, copy)
  patchWorkflow({ blocks })
  activeBlockId.value = copy.id
}
function moveBlock(fromId, toId) {
  if (!fromId || fromId === toId) return
  const blocks = [...workflow.value.blocks]
  const from = blocks.findIndex((b) => b.id === fromId),
    to = blocks.findIndex((b) => b.id === toId)
  if (from < 0 || to < 0) return
  const [item] = blocks.splice(from, 1)
  blocks.splice(to, 0, item)
  patchWorkflow({ blocks })
}
function moveBy(id, offset) {
  const index = workflow.value.blocks.findIndex((block) => block.id === id)
  const target = workflow.value.blocks[index + offset]
  if (target) moveBlock(id, target.id)
}
function onDrop(id) {
  moveBlock(draggedId.value, id)
  draggedId.value = null
}
function summary(block) {
  const spec = WORKFLOW_BLOCK_BY_ID.get(block.type)
  if (block.type === 'gate') {
    const s = block.settings
    const m = GATE_METRIC_BY_ID.get(s.metric)
    const fail =
      s.onFail === 'branch'
        ? t('workflowBuilder.summary.failGo', { target: s.failTarget || '?' })
        : t('workflowBuilder.summary.fail', { action: s.onFail })
    const value = `${tx(gateNumber(s.threshold))}${tx(gateUnit(m?.unit))}`
    return t('workflowBuilder.summary.gate', { metric: metricLabel(s.metric), op: s.op, value, fail })
  }
  if (block.type === 'goto') return t('workflowBuilder.summary.continueAt', { target: block.settings.target || '?' })
  const fields = spec?.fields?.slice(0, workflow.value.displayLevel === 'guided' ? 2 : 4) ?? []
  const values = fields.map((f) => `${fieldLabel(block.type, f)}: ${fieldValue(f, block.settings[f.key])}`)
  return values.join(' · ') || t(`workflowBuilder.summary.${spec?.automated ? 'defaults' : 'pauses'}`)
}
function plannedStatus(block) {
  const spec = WORKFLOW_BLOCK_BY_ID.get(block.type)
  const status = (id) => t(`workflowBuilder.planned.${id}`)
  if (!block.enabled) return status('disabled')
  if (block.type === 'gate') return status('check')
  if (block.type === 'goto') return status('jump')
  if (!spec?.automated) return status('pause')
  if (!blockOutputValid(block.type, props.state)) return status('run')
  const reuse = block.reusePolicy === 'inherit' ? workflow.value.defaults.reusePolicy : block.reusePolicy
  return status(reuse === 'valid' ? 'reuse' : reuse === 'ask' ? 'ask' : 'rerun')
}
// A setting's value as its field's options word it: "SIFT", "Brute force", not the ids.
function fieldValue(field, value) {
  if (!field.options || value == null || value === '') return formatValue(value)
  if (Array.isArray(value)) return value.map((v) => optionText(field, v)).join(', ') || formatValue(value)
  return optionText(field, field.options.find((o) => optionValue(o) === value) ?? value)
}
function formatValue(value) {
  if (value === true) return t('workflowBuilder.value.on')
  if (value === false) return t('workflowBuilder.value.off')
  if (Array.isArray(value)) return value.join(', ') || t('workflowBuilder.value.none')
  if (value == null || value === '') return t('workflowBuilder.value.auto')
  if (typeof value === 'number') return t('workflowBuilder.num', { n: value })
  return typeof value === 'string' ? tOr(`workflowBuilder.opt.${value}`, value) : String(value)
}
async function copyRecipe() {
  await navigator.clipboard?.writeText(recipeDraft.value)
}
// A finished run's gates, for the Recent runs list.
function gateSummary(run) {
  return (run.gates ?? [])
    .map((g) => {
      const m = GATE_METRIC_BY_ID.get(g.metric)
      const value = `${tx(gateNumber(g.value))}${tx(gateUnit(m?.unit))}`
      return `${metricLabel(g.metric)} ${value}: ${t('workflowBuilder.gateOutcome', { outcome: g.outcome })}`
    })
    .join(' · ')
}
</script>

<template>
  <ModalShell
    :title="t('workflowBuilder.title')"
    :aria-label="t('workflowBuilder.title')"
    width="1380px"
    height="860px"
    flush
    :scroll="false"
    :dismissible="!running"
    @close="close"
  >
    <div v-if="workflow" class="builder">
      <header class="builder-toolbar">
        <label class="workflow-identity">
          <span class="field-label">{{ t('workflowBuilder.name') }}</span>
          <input
            class="field-input workflow-name"
            :value="workflow.name"
            :disabled="running"
            :title="running ? t('workflowBuilder.waitForRun') : null"
            @change="patchWorkflow({ name: $event.target.value })"
          />
        </label>
        <label v-if="workflows.length > 1" class="workflow-switcher">
          <span class="field-label">{{ t('workflowBuilder.switch') }}</span>
          <select
            class="field-input field-select"
            :value="workflow.id"
            :disabled="running"
            :title="running ? t('workflowBuilder.waitForRun') : null"
            @change="switchWorkflow($event.target)"
          >
            <option v-for="item in workflows" :key="item.id" :value="item.id">{{ item.name }}</option>
          </select>
        </label>
        <div class="toolbar-actions">
          <button
            type="button"
            class="btn btn-compact"
            :disabled="running"
            :title="running ? t('workflowBuilder.waitForRun') : null"
            @click="leaveWorkflow(() => emit('add-workflow'))"
          >
            {{ t('workflowBuilder.new') }}
          </button>
          <button
            type="button"
            class="btn btn-compact"
            :disabled="running"
            :title="running ? t('workflowBuilder.waitForRun') : null"
            @click="leaveWorkflow(() => emit('duplicate-workflow', workflow.id))"
          >
            {{ t('workflowBuilder.duplicate') }}
          </button>
          <button
            type="button"
            class="btn btn-compact"
            :disabled="running"
            :title="running ? t('workflowBuilder.waitForRun') : null"
            @click="emit('save-template', workflow.id)"
          >
            {{ t('workflowBuilder.saveTemplate') }}
          </button>
        </div>
        <button
          type="button"
          class="btn btn-compact danger-quiet"
          :disabled="workflows.length < 2 || running"
          :title="
            running ? t('workflowBuilder.waitForRun') : workflows.length < 2 ? t('workflowBuilder.keepOne') : null
          "
          @click="removeWorkflow"
        >
          {{ t('workflowBuilder.delete') }}
        </button>
        <span class="toolbar-spacer"></span>
        <label class="detail-select">
          <span class="field-label">{{ t('workflowBuilder.settings') }}</span>
          <select
            class="field-input"
            :value="workflow.displayLevel"
            :disabled="running"
            :title="running ? t('workflowBuilder.waitForRun') : null"
            :aria-label="t('workflowBuilder.settingsAria')"
            @change="patchWorkflow({ displayLevel: $event.target.value })"
          >
            <option value="guided">{{ t('workflowBuilder.level.guided') }}</option>
            <option value="standard">{{ t('workflowBuilder.level.standard') }}</option>
            <option value="expert">{{ t('workflowBuilder.level.expert') }}</option>
          </select>
        </label>
        <div class="seg-row view-switcher" :aria-label="t('workflowBuilder.viewAria')">
          <button type="button" class="seg-btn" :class="{ active: view === 'visual' }" @click="view = 'visual'">
            {{ t('workflowBuilder.view.visual') }}
          </button>
          <button type="button" class="seg-btn" :class="{ active: view === 'recipe' }" @click="view = 'recipe'">
            {{ t('workflowBuilder.view.recipe') }}
          </button>
        </div>
      </header>

      <div v-if="view === 'recipe'" class="recipe-pane">
        <span class="field-hint"><I18nText k="workflowBuilder.recipe.hint" /></span>
        <textarea
          class="field-input"
          :aria-label="t('workflowBuilder.recipe.aria')"
          :value="recipeDraft"
          :readonly="running"
          spellcheck="false"
          @input="editRecipe($event.target.value)"
        ></textarea>
        <ul v-if="recipeErrors.length" class="recipe-errors" role="alert">
          <li v-for="(item, index) in recipeErrors" :key="index">
            {{ t('workflowBuilder.recipe.line', { line: item.line, message: tx(item.message) }) }}
          </li>
        </ul>
        <div class="recipe-actions">
          <span v-if="recipeDirty" class="field-hint">{{ t('workflowBuilder.recipe.edited') }}</span>
          <button type="button" class="btn" @click="copyRecipe">{{ t('workflowBuilder.recipe.copy') }}</button>
          <button
            type="button"
            class="btn"
            :disabled="!recipeDirty"
            :title="recipeDirty ? null : t('workflowBuilder.recipe.revertNone')"
            @click="revertRecipe"
          >
            {{ t('workflowBuilder.recipe.revert') }}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!recipeDirty || running"
            :title="
              running ? t('workflowBuilder.waitForRun') : recipeDirty ? null : t('workflowBuilder.recipe.applyFirst')
            "
            @click="applyRecipe"
          >
            {{ t('workflowBuilder.recipe.apply') }}
          </button>
        </div>
      </div>

      <div v-else class="builder-grid">
        <aside class="palette">
          <h3>{{ t('workflowBuilder.palette.title') }}</h3>
          <input
            v-model="paletteSearch"
            class="field-input palette-search"
            type="search"
            :aria-label="t('workflowBuilder.palette.findAria')"
            :placeholder="t('workflowBuilder.palette.find')"
          />
          <p v-if="!visiblePalette.length" class="field-hint">
            {{ t('workflowBuilder.palette.noMatch', { query: paletteSearch }) }}
          </p>
          <template v-for="category in WORKFLOW_CATEGORIES" :key="category">
            <section v-if="visiblePalette.some((b) => b.category === category)">
              <h4>{{ categoryLabel(category) }}</h4>
              <button
                v-for="block in visiblePalette.filter((b) => b.category === category)"
                :key="block.id"
                type="button"
                class="block-option"
                :disabled="running"
                :title="running ? t('workflowBuilder.waitForRun') : null"
                @click="addBlock(block.id)"
              >
                <span>{{ blockLabel(block.id) }}</span><small v-if="block.control || !block.automated" class="kind">{{
                  t(`workflowBuilder.palette.${block.control ? 'control' : 'interactive'}`)
                }}</small>
              </button>
            </section>
          </template>

          <section v-if="templates.length" class="templates">
            <h4>{{ t('workflowBuilder.palette.templates') }}</h4>
            <div v-for="item in templates" :key="item.id" class="template-row">
              <button
                type="button"
                class="btn template-name"
                :disabled="running"
                :title="running ? t('workflowBuilder.waitForRun') : null"
                @click="emit('apply-template', item.id)"
              >
                {{ item.name }}
              </button>
              <button
                type="button"
                class="btn icon-button"
                :disabled="running"
                :title="t('workflowBuilder.palette.removeTemplate')"
                @click="removeTemplate(item)"
              >
                ×
              </button>
            </div>
          </section>
          <section v-if="runs.length" class="runs">
            <h4>{{ t('workflowBuilder.palette.runs') }}</h4>
            <div v-for="run in runs.slice(0, 5)" :key="run.id" class="run-row" :title="gateSummary(run) || undefined">
              <span>{{ run.workflow?.name || t('workflowBuilder.palette.workflow') }}</span>
              <small :class="run.outcome">{{ t('workflowBuilder.outcome', { outcome: run.outcome }) }}</small>
              <small v-if="run.gates?.length" class="run-gates">{{ gateSummary(run) }}</small>
            </div>
          </section>
        </aside>

        <main class="workflow-lane">
          <div class="policy-row">
            <label
              ><span class="field-label">{{ t('workflowBuilder.policy.warnings') }}</span>
              <select
                class="field-input field-select"
                :value="workflow.defaults.warningPolicy"
                :disabled="running"
                :title="running ? t('workflowBuilder.waitForRun') : null"
                @change="patchWorkflow({ defaults: { ...workflow.defaults, warningPolicy: $event.target.value } })"
              >
                <option value="pause">{{ t('workflowBuilder.policy.pause') }}</option>
                <option value="continue">{{ t('workflowBuilder.policy.continue') }}</option>
                <option value="stop">{{ t('workflowBuilder.policy.stop') }}</option>
              </select>
            </label>
            <label
              ><span class="field-label">{{ t('workflowBuilder.policy.existing') }}</span>
              <select
                class="field-input field-select"
                :value="workflow.defaults.reusePolicy"
                :disabled="running"
                :title="running ? t('workflowBuilder.waitForRun') : null"
                @change="patchWorkflow({ defaults: { ...workflow.defaults, reusePolicy: $event.target.value } })"
              >
                <option value="valid">{{ t('workflowBuilder.policy.reuse') }}</option>
                <option value="ask">{{ t('workflowBuilder.policy.ask') }}</option>
                <option value="rerun">{{ t('workflowBuilder.policy.rerun') }}</option>
              </select>
            </label>
          </div>

          <div v-if="!workflow.blocks.length" class="empty-lane">
            <h3>{{ t('workflowBuilder.emptyLane.title') }}</h3>
            <p>{{ t('workflowBuilder.emptyLane.add') }}</p>
            <p>{{ t('workflowBuilder.emptyLane.start') }}</p>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="running"
              :title="running ? t('workflowBuilder.waitForRun') : null"
              @click="addBlock('detect-features')"
            >
              {{ t('workflowBuilder.emptyLane.addDetect') }}
            </button>
            <p class="field-hint">{{ t('workflowBuilder.emptyLane.importFirst') }}</p>
          </div>
          <article
            v-for="(block, index) in workflow.blocks"
            :key="block.id"
            class="workflow-block"
            :class="[{ selected: block.id === activeBlockId, disabled: !block.enabled }, statuses[block.id]?.status]"
            :draggable="!running"
            @dragstart="draggedId = block.id"
            @dragend="draggedId = null"
            @dragover.prevent
            @drop="onDrop(block.id)"
            tabindex="0"
            :aria-label="t('workflowBuilder.blockRow.aria', { n: index + 1, label: blockLabel(block.type) })"
            @keydown.enter.self="activeBlockId = block.id"
            @keydown.space.self.prevent="activeBlockId = block.id"
            @click="activeBlockId = block.id"
          >
            <span class="drag" :title="t('workflowBuilder.blockRow.drag')">⠿</span>
            <span class="step">{{ index + 1 }}</span>
            <div class="block-copy">
              <strong
                >{{ blockLabel(block.type) }}<span v-if="block.name" class="block-name">{{ block.name }}</span></strong
              >
              <small>{{ statuses[block.id]?.gate ? tx(statuses[block.id].detail) : summary(block) }}</small>
              <span v-if="jumpsOf(block).length || incoming.get(block.name)" class="jumps">
                <span v-for="jump in jumpsOf(block)" :key="jump.key" class="jump" :class="jump.role">{{
                  jump.text
                }}</span>
                <span v-for="from in incoming.get(block.name) ?? []" :key="from" class="jump incoming"
                  >← {{ from }}</span
                >
              </span>
            </div>
            <span v-if="!WORKFLOW_BLOCK_BY_ID.get(block.type)?.automated" class="badge">{{
              t('workflowBuilder.blockRow.interactive')
            }}</span>
            <span class="status">{{
              statuses[block.id]?.status
                ? t(`workflowBuilder.status.${statuses[block.id].status}`)
                : plannedStatus(block)
            }}</span>
            <div class="row-actions">
              <div class="reorder-actions">
                <button
                  type="button"
                  class="btn icon-button"
                  :disabled="running || index === 0"
                  :title="t('workflowBuilder.blockRow.moveUp')"
                  @click.stop="moveBy(block.id, -1)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="btn icon-button"
                  :disabled="running || index === workflow.blocks.length - 1"
                  :title="t('workflowBuilder.blockRow.moveDown')"
                  @click.stop="moveBy(block.id, 1)"
                >
                  ↓
                </button>
              </div>
              <button
                type="button"
                class="btn block-action"
                :disabled="running"
                :title="block.enabled ? t('workflowBuilder.blockRow.disable') : t('workflowBuilder.blockRow.enable')"
                @click.stop="patchBlock(block.id, { enabled: !block.enabled })"
              >
                {{ block.enabled ? t('workflowBuilder.blockRow.on') : t('workflowBuilder.blockRow.off') }}
              </button>
              <button
                type="button"
                class="btn icon-button"
                :disabled="running"
                :title="t('workflowBuilder.blockRow.duplicate')"
                @click.stop="duplicateBlock(block.id)"
              >
                ⧉
              </button>
              <button
                type="button"
                class="btn icon-button"
                :disabled="running"
                :title="t('workflowBuilder.blockRow.remove')"
                @click.stop="removeBlock(block.id)"
              >
                ×
              </button>
            </div>
          </article>

          <section v-if="workflow.blocks.length" class="preflight">
            <h3>{{ t('workflowBuilder.preflight.title') }}</h3>
            <p v-if="!checks.length" class="ok">{{ t('workflowBuilder.preflight.ok') }}</p>
            <p v-for="(item, index) in checks" :key="index" :class="item.level">{{ tx(item.message) }}</p>
          </section>
        </main>

        <aside class="inspector">
          <template v-if="activeBlock && activeSpec">
            <h3>{{ blockLabel(activeBlock.type) }}</h3>
            <p>{{ blockIntro }}</p>
            <label class="field">
              <span class="field-label"
                ><FieldHelp op="workflow-builder" param="name">{{
                  t('workflowBuilder.inspector.name')
                }}</FieldHelp></span
              >
              <input
                class="field-input"
                :value="activeBlock.name"
                :disabled="running"
                :title="running ? t('workflowBuilder.waitForRun') : null"
                :placeholder="t('workflowBuilder.inspector.namePlaceholder')"
                :aria-label="t('workflowBuilder.inspector.nameAria')"
                @change="renameBlock($event.target.value)"
              />
              <small v-if="nameError" class="field-error">{{ nameError }}</small>
            </label>
            <label v-if="blockPresets.length" class="field">
              <span class="field-label">
                <FieldHelp op="workflow-builder" param="fromPreset">{{
                  t('workflowBuilder.fromPreset.label')
                }}</FieldHelp>
              </span>
              <select
                class="field-select"
                value=""
                :disabled="running"
                :title="running ? t('workflowBuilder.waitForRun') : t('workflowBuilder.fromPreset.hint')"
                :aria-label="t('workflowBuilder.fromPreset.label')"
                @change="startFromPreset"
              >
                <option value="" hidden>{{ t('workflowBuilder.fromPreset.choose') }}</option>
                <option v-for="p in blockPresets" :key="p.name" :value="p.name">{{ p.name }}</option>
              </select>
              <small v-if="presetNote" class="field-hint">{{ presetNote }}</small>
            </label>
            <template v-if="activeSpec.fields.length">
              <template v-for="field in inspectorFields" :key="field.key">
                <fieldset
                  v-if="field.type === 'multi'"
                  class="field multi"
                  :disabled="running"
                  :title="running ? t('workflowBuilder.waitForRun') : null"
                >
                  <legend class="field-label">{{ fieldLabel(activeBlock.type, field) }}</legend>
                  <label v-for="option in optionValues(field)" :key="option" class="multi-option">
                    <input
                      type="checkbox"
                      :checked="(activeBlock.settings[field.key] ?? []).includes(option)"
                      @change="toggleMulti(field, option, $event.target.checked)"
                    />
                    <span>{{ optionText(field, option) }}</span>
                  </label>
                </fieldset>
                <component
                  :is="field.type === 'select' && segmented(field) ? 'div' : 'label'"
                  v-else
                  class="field"
                  :title="running ? t('workflowBuilder.waitForRun') : null"
                >
                  <span class="field-label">
                    <FieldHelp
                      v-if="field.help && field.type === 'number'"
                      op="workflow-builder"
                      :param="field.key"
                      :value="activeBlock.settings[field.key]"
                      :default-value="fieldDefault(field)"
                      >{{ fieldLabel(activeBlock.type, field) }}</FieldHelp
                    >
                    <FieldHelp v-else-if="field.help" op="workflow-builder" :param="field.key">{{
                      fieldLabel(activeBlock.type, field)
                    }}</FieldHelp>
                    <template v-else>{{ fieldLabel(activeBlock.type, field) }}</template>
                  </span>
                  <SegmentedControl
                    v-if="field.type === 'select' && segmented(field)"
                    :model-value="activeBlock.settings[field.key]"
                    :options="
                      field.options.map((o) => ({
                        id: optionValue(o),
                        label: optionText(field, o),
                        disabled: running,
                        reason: running ? t('workflowBuilder.waitForRun') : null,
                      }))
                    "
                    @update:model-value="(v) => patchSetting(field.key, v, field.type)"
                  />
                  <select
                    v-else-if="field.type === 'select'"
                    class="field-input field-select"
                    :disabled="running"
                    :title="running ? t('workflowBuilder.waitForRun') : null"
                    :value="activeBlock.settings[field.key]"
                    @change="patchSetting(field.key, $event.target.value, field.type)"
                  >
                    <option v-for="option in field.options" :key="optionValue(option)" :value="optionValue(option)">
                      {{ optionText(field, option) }}
                    </option>
                  </select>
                  <select
                    v-else-if="field.type === 'target'"
                    class="field-input field-select"
                    :disabled="running"
                    :title="running ? t('workflowBuilder.waitForRun') : null"
                    :value="targetSelectValue(activeBlock.settings[field.key])"
                    @change="setTarget(field.key, $event.target.value)"
                  >
                    <option value="">
                      {{ t(`workflowBuilder.inspector.${field.key === 'passTarget' ? 'next' : 'choose'}`) }}
                    </option>
                    <option v-for="choice in jumpChoices" :key="choice.id" :value="choice.id">
                      {{ choice.label }}
                    </option>
                    <option value="end">{{ t('workflowBuilder.inspector.end') }}</option>
                    <option
                      v-if="targetSelectValue(activeBlock.settings[field.key]).startsWith('missing:')"
                      :value="targetSelectValue(activeBlock.settings[field.key])"
                      disabled
                      :title="t('workflowBuilder.inspector.missingTip')"
                    >
                      {{ t('workflowBuilder.inspector.missing', { name: activeBlock.settings[field.key] }) }}
                    </option>
                  </select>
                  <input
                    v-else-if="field.type === 'number'"
                    class="field-input"
                    type="number"
                    :disabled="running"
                    :title="running ? t('workflowBuilder.waitForRun') : null"
                    :min="field.min"
                    :max="field.max"
                    :value="activeBlock.settings[field.key]"
                    @change="patchSetting(field.key, $event.target.value, field.type)"
                  />
                  <input
                    v-else-if="field.type === 'text'"
                    class="field-input"
                    type="text"
                    :disabled="running"
                    :title="running ? t('workflowBuilder.waitForRun') : null"
                    :value="activeBlock.settings[field.key]"
                    @change="patchSetting(field.key, $event.target.value, field.type)"
                  />
                  <input
                    v-else
                    class="checkbox"
                    type="checkbox"
                    :disabled="running"
                    :title="running ? t('workflowBuilder.waitForRun') : null"
                    :checked="activeBlock.settings[field.key]"
                    @change="patchSetting(field.key, $event.target.checked, field.type)"
                  />
                </component>
              </template>
            </template>
            <template v-if="!activeSpec.control">
              <label class="field"
                ><span class="field-label">{{ t('workflowBuilder.policy.existing') }}</span>
                <select
                  class="field-input field-select"
                  :value="activeBlock.reusePolicy"
                  :disabled="running"
                  :title="running ? t('workflowBuilder.waitForRun') : null"
                  @change="patchBlock(activeBlock.id, { reusePolicy: $event.target.value })"
                >
                  <option value="inherit">{{ t('workflowBuilder.policy.inherit') }}</option>
                  <option value="valid">{{ t('workflowBuilder.policy.reuse') }}</option>
                  <option value="ask">{{ t('workflowBuilder.policy.ask') }}</option>
                  <option value="rerun">{{ t('workflowBuilder.policy.rerun') }}</option>
                </select>
              </label>
              <label class="field"
                ><span class="field-label">{{ t('workflowBuilder.policy.warnings') }}</span>
                <select
                  class="field-input field-select"
                  :value="activeBlock.warningPolicy"
                  :disabled="running"
                  :title="running ? t('workflowBuilder.waitForRun') : null"
                  @change="patchBlock(activeBlock.id, { warningPolicy: $event.target.value })"
                >
                  <option value="inherit">{{ t('workflowBuilder.policy.inherit') }}</option>
                  <option value="pause">{{ t('workflowBuilder.policy.pause') }}</option>
                  <option value="continue">{{ t('workflowBuilder.policy.continue') }}</option>
                  <option value="stop">{{ t('workflowBuilder.policy.stop') }}</option>
                </select>
              </label>
            </template>
            <details v-if="workflow.displayLevel === 'expert'">
              <summary>{{ t('workflowBuilder.inspector.allSettings') }}</summary>
              <pre>{{ JSON.stringify(activeBlock.settings, null, 2) }}</pre>
            </details>
          </template>
          <p v-else>{{ t('workflowBuilder.inspector.select') }}</p>
        </aside>
      </div>

      <div v-if="pause" class="pause-banner" :class="pause.kind">
        <strong>{{
          t(`workflowBuilder.pause.${['interactive', 'reuse', 'gate'].includes(pause.kind) ? pause.kind : 'other'}`)
        }}</strong>
        <span>{{ tx(pause.message) }}</span>
        <template v-if="pause.kind === 'reuse'">
          <button type="button" class="btn" @click="emit('respond', 'reuse')">
            {{ t('workflowBuilder.pause.reuseBtn') }}
          </button>
          <button type="button" class="btn btn-primary" @click="emit('respond', 'rerun')">
            {{ t('workflowBuilder.pause.rerun') }}
          </button>
          <button type="button" class="btn" @click="emit('respond', 'stop')">
            {{ t('workflowBuilder.pause.stop') }}
          </button>
        </template>
        <template v-else-if="pause.kind === 'interactive'">
          <button type="button" class="btn btn-primary" @click="emit('respond', 'continue')">
            {{ t('workflowBuilder.pause.complete') }}
          </button>
          <button type="button" class="btn" @click="emit('respond', 'stop')">
            {{ t('workflowBuilder.pause.stop') }}
          </button>
        </template>
        <template v-else-if="pause.kind === 'warning' || pause.kind === 'gate'">
          <button type="button" class="btn btn-primary" @click="emit('respond', 'continue')">
            {{ t('workflowBuilder.pause.continue') }}
          </button>
          <button type="button" class="btn" @click="emit('respond', 'stop')">
            {{ t('workflowBuilder.pause.stop') }}
          </button>
        </template>
        <template v-else-if="pause.kind === 'blocked'">
          <button type="button" class="btn" @click="emit('respond', 'dismiss')">
            {{ t('workflowBuilder.pause.dismiss') }}
          </button>
        </template>
      </div>
    </div>
    <div v-else class="empty-lane">
      <h3>{{ t('workflowBuilder.first.title') }}</h3>
      <p>{{ t('workflowBuilder.first.text') }}</p>
      <button
        type="button"
        class="btn btn-primary"
        :disabled="running"
        :title="running ? t('workflowBuilder.waitForRun') : null"
        @click="emit('add-workflow')"
      >
        {{ t('workflowBuilder.first.create') }}
      </button>
    </div>

    <template #footer>
      <span v-if="errors.length" class="footer-error">{{
        t('workflowBuilder.footer.problems', { n: errors.length })
      }}</span>
      <span class="footer-spacer"></span>
      <button v-if="running" type="button" class="btn danger" @click="emit('stop')">
        {{ t('workflowBuilder.footer.stop') }}
      </button>
      <button v-else type="button" class="btn" @click="close">{{ t('workflowBuilder.footer.close') }}</button>
      <button
        v-if="!running && activeBlock"
        type="button"
        class="btn"
        :disabled="!!errors.length"
        :title="errors.length ? errorsTitle : null"
        @click="emit('run', { workflow, fromIndex: workflow.blocks.findIndex((b) => b.id === activeBlock.id) })"
      >
        {{ t('workflowBuilder.footer.runFrom') }}
      </button>
      <button
        v-if="!running && activeBlock"
        type="button"
        class="btn"
        @click="emit('run', { workflow, fromIndex: 0, onlyIds: [activeBlock.id] })"
      >
        {{ t('workflowBuilder.footer.runSelected') }}
      </button>
      <button
        v-if="!running"
        type="button"
        class="btn btn-primary"
        :disabled="!workflow || !hasEnabledBlocks || !!errors.length"
        :title="
          !workflow
            ? t('workflowBuilder.footer.createFirst')
            : !hasEnabledBlocks
              ? t('workflowBuilder.footer.addBlock')
              : errors.length
                ? errorsTitle
                : null
        "
        @click="emit('run', { workflow, fromIndex: 0 })"
      >
        {{ t('workflowBuilder.footer.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
:deep(.modal-footer) {
  flex-wrap: wrap;
}
.builder {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  font-size: 13px;
}
.builder-toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--panel-border);
}
.workflow-identity,
.workflow-switcher,
.detail-select {
  display: flex;
  align-items: center;
  gap: 6px;
}
.workflow-name {
  width: 210px;
  font-weight: 600;
}
.workflow-switcher .field-select {
  max-width: 190px;
}
.detail-select .field-input {
  width: 105px;
}
.toolbar-actions,
.view-switcher {
  display: flex;
  gap: 4px;
}
.toolbar-spacer,
.footer-spacer {
  flex: 1;
}
.btn-compact {
  padding: 4px 9px;
}
.view-switcher {
  flex-wrap: nowrap;
}
.view-switcher .seg-btn {
  white-space: nowrap;
}
.builder-grid {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr) 300px;
}
.palette,
.inspector {
  overflow: auto;
  padding: 12px;
  background: var(--panel);
}
.palette {
  border-right: 1px solid var(--panel-border);
}
.inspector {
  border-left: 1px solid var(--panel-border);
}
h3 {
  margin: 0 0 10px;
  font-size: 13px;
}
h4 {
  margin: 14px 0 4px;
  padding: 0 6px;
  color: var(--text-dim);
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.palette-search {
  width: 100%;
  box-sizing: border-box;
}
.block-option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
  margin: 0;
  padding: 4px 6px;
  background: none;
  border: 0;
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.block-option:hover:not(:disabled) {
  background: var(--hover-bg);
}
.block-option:disabled {
  opacity: 0.4;
  cursor: default;
}
.palette small {
  color: var(--text-dim);
  font-size: 10.5px;
}
.template-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px;
  margin-bottom: 4px;
}
.template-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}
.icon-button {
  width: 29px;
  padding: 4px;
}
.run-row {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 2px;
}
.run-row small.completed {
  color: #36a269;
}
.run-row small.failed {
  color: #d35353;
}
.run-row {
  flex-wrap: wrap;
}
.run-row .run-gates {
  flex-basis: 100%;
  color: var(--text-dim);
}
.workflow-lane {
  overflow: auto;
  padding: 12px 18px 40px;
  background: var(--bg);
}
.policy-row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 0 2px 10px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--panel-border);
  font-size: 12px;
}
.policy-row .field-select {
  min-width: 0;
}
.policy-row label {
  display: flex;
  align-items: center;
  gap: 8px;
}
.workflow-block {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  padding: 8px 10px 8px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  cursor: pointer;
}
.workflow-block:hover {
  background: var(--hover-bg);
}
.workflow-block.selected {
  border-color: var(--accent);
  background: var(--detail-bg);
}
.workflow-block.disabled {
  opacity: 0.55;
}
.workflow-block.running {
  border-color: var(--accent);
}
.workflow-block.completed,
.workflow-block.reused {
  border-left: 4px solid #36a269;
}
.workflow-block.failed {
  border-left: 4px solid #d35353;
}
.workflow-block.passed {
  border-left: 4px solid #36a269;
}
.workflow-block.skipped {
  opacity: 0.55;
  border-left: 4px dashed var(--panel-border);
}
.block-name {
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--hover-bg);
  font:
    400 11px ui-monospace,
    monospace;
}
.jumps {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 3px;
}
.jump {
  font-size: 11px;
  padding: 0 6px;
  border-radius: 8px;
  border: 1px solid var(--panel-border);
  color: var(--text-dim);
}
.jump.fail {
  border-color: #d35353;
  color: #d35353;
}
.jump.pass {
  border-color: #36a269;
  color: #36a269;
}
.jump.incoming {
  border-style: dashed;
}
.drag {
  cursor: grab;
  color: var(--text-dim);
}
.step {
  flex: none;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  position: relative;
  z-index: 1;
}
.block-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.block-copy small {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-dim);
  font-size: 12px;
}
.badge,
.status {
  flex: none;
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: 9px;
  border: 1px solid var(--panel-border);
  color: var(--text-dim);
}
.block-action {
  padding: 2px 7px;
}
/* A row's buttons show while it is hovered, selected or holds the focus, so the lane
   reads as a list of steps; a step turned off says so all the time. */
.row-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  visibility: hidden;
}
.workflow-block:hover .row-actions,
.workflow-block.selected .row-actions,
.workflow-block:focus-within .row-actions {
  visibility: visible;
}
.row-actions .icon-button {
  width: 26px;
  padding: 2px;
}
/* The steps hang on one line, as a dialog's numbered steps do. */
.workflow-block + .workflow-block::before {
  content: '';
  position: absolute;
  left: 36px;
  top: -9px;
  height: 18px;
  border-left: 1px solid var(--panel-border);
}
.workflow-block .block-copy strong {
  font-weight: 600;
  font-size: 13px;
}
.inspector h3 {
  font-size: 14px;
  margin-bottom: 4px;
}
.inspector > p {
  margin: 0 0 10px;
  color: var(--text-dim);
  font-size: 12px;
  line-height: 1.4;
}
.inspector .field-label {
  font-size: 12px;
}
.palette h3 {
  padding: 0 6px;
}
.palette-search {
  margin-bottom: 4px;
}
.reorder-actions {
  display: flex;
  gap: 2px;
}
.reorder-actions .btn {
  padding: 2px 6px;
}
.inspector .field {
  margin: 12px 0;
}
.inspector .field-input {
  width: 100%;
  box-sizing: border-box;
}
.inspector input[type='checkbox'] {
  justify-self: start;
  width: 14px;
}
.inspector pre {
  max-height: 260px;
  overflow: auto;
  padding: 8px;
  border-radius: 5px;
  background: var(--bg);
  font-size: 11px;
}
.preflight {
  margin-top: 14px;
  padding: 8px 12px;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  background: var(--panel);
}
.preflight p {
  margin: 5px 0;
  font-size: 12px;
}
.preflight .ok {
  color: #36a269;
}
.preflight .error,
.footer-error {
  color: #d35353;
}
.preflight .warning {
  color: #d49a25;
}
.preflight .info {
  color: var(--text-dim);
}
.pause-banner {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 10px 14px;
  border-top: 1px solid var(--panel-border);
  background: var(--hover-bg);
}
.pause-banner span {
  flex: 1;
}
.recipe-pane {
  flex: 1;
  min-height: 0;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--bg);
}
.recipe-pane textarea {
  width: 100%;
  box-sizing: border-box;
  flex: 1;
  resize: none;
  font-family: ui-monospace, monospace;
}
.recipe-actions {
  display: flex;
  gap: 6px;
  align-items: center;
  justify-content: flex-end;
}
.recipe-errors {
  margin: 0;
  padding: 8px 8px 8px 24px;
  max-height: 120px;
  overflow: auto;
  border: 1px solid #d35353;
  border-radius: 5px;
  color: #d35353;
  font-size: 12px;
}
.inspector .field-error {
  color: #d35353;
}
.inspector fieldset.multi {
  border: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.inspector .multi-option {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 12px;
}
.empty-lane {
  padding: 48px 24px;
  text-align: center;
  color: var(--text-dim);
  background: var(--panel);
  border: 1px dashed var(--panel-border);
  border-radius: 7px;
}
.empty-lane h3 {
  color: var(--text);
  font-size: 15px;
}
.empty-lane p {
  line-height: 1.5;
}
.danger-quiet,
.danger {
  color: #d35353;
}
.footer-error {
  align-self: center;
}
@media (max-width: 1120px) {
  .builder-toolbar {
    flex-wrap: wrap;
  }
  .toolbar-spacer {
    display: none;
  }
  .builder-grid {
    grid-template-columns: 190px minmax(0, 1fr);
    grid-template-rows: minmax(180px, 1fr) auto;
  }
  .palette {
    grid-row: 1 / 3;
  }
  .inspector {
    grid-column: 2;
    max-height: 220px;
    border-left: 0;
    border-top: 1px solid var(--panel-border);
  }
}
@media (max-width: 680px) {
  .builder-grid {
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  .palette,
  .workflow-lane,
  .inspector {
    overflow: visible;
    max-height: none;
  }
  .palette {
    border-right: 0;
    border-bottom: 1px solid var(--panel-border);
  }
  .workflow-block {
    flex-wrap: wrap;
  }
  .block-copy {
    min-width: 120px;
  }
  .workflow-name {
    width: 170px;
  }
}
</style>
