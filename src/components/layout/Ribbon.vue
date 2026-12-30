<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch } from 'vue'
import Icon from '../Icon.vue'
import FlagsMarker from './FlagsMarker.vue'
import RibbonMenu from './RibbonMenu.vue'
import RibbonSearch from './RibbonSearch.vue'
import BetaBadge from './BetaBadge.vue'
import { newCount } from '../../composables/useWhatsNew.js'
import { flagCount } from '../../stores/tuningOverrides.js'
import { commandReasonKey } from '../../core/help/commands.js'
import { cmdKey, slug } from '../../core/help/ribbonText.js'
import { useI18n } from '../../composables/useI18n.js'
import { keyLabel } from '../../utils/shortcutLabels.js'
import { assistantOpen } from '../../composables/useAssistant.js'
import { ribbonPlaces, searchRibbon } from '../../core/help/ribbonSearch.js'
import {
  TABS,
  CAMERA_GROUP,
  PRESENT_GROUP,
  SCENE_GROUP,
  MAP_GROUP,
  PICTURE_TAB,
  rasterTab as buildRasterTab,
  menuReason,
  stepValue,
  RUN_SAFE_IDS,
} from '../../core/help/ribbonTabs.js'

// Renders the command tables in core/help/ribbonTabs.js. The ribbon only CHOOSES
// (opens, toggles, sets a display value); a running tool's own controls live in
// its floating toolbox in the view. Prerequisites go through the one shared
// guard table (core/help/commands.js NEED_CHECKS), so the ribbon and the console
// command line can never disagree about why something is unavailable.
// Words: the tables stay English; this draws them in the user's language through the
// catalogue keys core/help/ribbonText.js gives them (ribbon.cmd.<id>.label …).
const { t, tx, locale } = useI18n()
const words = {
  label: (cmd) => t(cmdKey(cmd, 'label')),
  // A command with a shortcut names its key after the tip ("… (→)"), as the table says.
  tip: (cmd) => {
    const tip = cmd.tip ? t(cmdKey(cmd, 'tip')) : null
    if (!cmd.shortcut) return tip
    const text = tip ?? t(cmdKey(cmd, 'label')).replace(/-\n/g, '').replace(/\n/g, ' ')
    return `${text} (${keyLabel(cmd.shortcut)})`
  },
  blurb: (cmd) => (cmd.blurb ? t(cmdKey(cmd, 'blurb')) : cmd.blurb),
  section: (text) => t(`ribbon.section.${slug(text)}`),
  group: (text) => t(`ribbon.group.${slug(text)}`),
  tab: (text) => t(`ribbon.tab.${slug(text)}`),
}
// A stepper's aria-label names it mid-sentence: lower case in English ("Smaller point
// size"); German keeps its nouns capitalised.
const midSentence = (label) => (locale.value === 'en' ? label.toLowerCase() : label)
const props = defineProps({
  activeView: { type: String, default: 'viewer' },
  // App.vue `commandState`: the counts/flags NEED_CHECKS reads.
  state: { type: Object, default: () => ({}) },
  // Display toggles and values the View tab shows as active / as stepper values:
  // { showCameras, showGrid, showLegend, showMapGrid, showMapCameras, showMapGcps, mapLayersPanel,
  //   showFootprints, turntable, pointSize, cameraScale, selectRect, selectLasso, mapGcpEdit, rasterGcpEdit, mapBasemap,
  //   mapBasemapReasons: { [value]: why that base layer is unavailable } }.
  viewState: { type: Object, default: () => ({}) },
  activeImageId: { type: String, default: null },
  activeImageName: { type: String, default: null },
  imageViewState: { type: Object, default: null },
  // The raster tab currently in front, if any: { kind: 'dem'|'ortho',
  // imported: boolean, visible: boolean, mapBlocked?: string — why a computed product
  // cannot go on the map }. Drives the contextual Raster tab, the
  // exact mirror of PICTURE_TAB for an image tab.
  activeRaster: { type: Object, default: null },
  // The 2D map's measuring context (App): { targets: [{ id, name, kind }],
  // targetId, kind (the target's), measure (RasterMeasurements state) } — null
  // when no raster is on the map. Adds the target rows to Tools ▸ Measure ▾.
  mapMeasure: { type: Object, default: null },
  consoleOpen: { type: Boolean, default: false },
  persistenceEnabled: { type: Boolean, default: false },
  currentProjectName: { type: String, default: null },
  sceneType: { type: String, default: null },
  // A run is going (ProgressModal): only the commands that read or show
  // (RUN_SAFE_IDS) stay usable; the rest say to wait.
  runLocked: { type: Boolean, default: false },
})

// `command` carries (id) or, for a stepper, (id, newValue).
const emit = defineEmits(['command'])

const rasterTab = computed(() => buildRasterTab(props.activeRaster))
// Whose Measure tools the ribbon is showing: the raster tab in front, else the 2D
// map's target. Same commands, same state shape, one set of checks below.
const measureCtx = computed(() => props.activeRaster ?? (props.activeView === 'map' ? props.mapMeasure : null))

const activeTab = ref('view')
// App brings a tab to the front for the user (an example project opens on Reconstruct,
// where its walkthrough starts).
defineExpose({
  showTab(id) {
    if (allTabs.value.some((t) => t.id === id)) activeTab.value = id
  },
})

watch(
  () => !!props.activeImageId,
  (hasImage) => {
    if (hasImage) {
      activeTab.value = 'picture'
    } else if (activeTab.value === 'picture') {
      activeTab.value = 'view'
    }
  },
)

watch(
  () => !!props.activeRaster,
  (hasRaster) => {
    if (hasRaster) {
      activeTab.value = 'raster'
    } else if (activeTab.value === 'raster') {
      activeTab.value = 'view'
    }
  },
)

const allTabs = computed(() => {
  const extra = []
  if (props.activeImageId) extra.push(PICTURE_TAB)
  if (props.activeRaster) extra.push(rasterTab.value)
  return extra.length ? [...TABS, ...extra] : TABS
})
// A tab with the groups it shows now.
function withContext(tab) {
  if (tab.id === 'view') {
    // The contextual groups track the *active viewer*, not merely "not map": while
    // an image detail tab is open activeView is neither, so no 3D/2D group applies.
    // Display only — the tools these views run are in the Tools tab.
    if (props.activeView === 'map') return { ...tab, groups: [...tab.groups, MAP_GROUP] }
    if (props.activeView === 'viewer')
      return { ...tab, groups: [...tab.groups, CAMERA_GROUP, PRESENT_GROUP, SCENE_GROUP] }
  }
  return tab
}
const currentTab = computed(() => withContext(allTabs.value.find((t) => t.id === activeTab.value) || TABS[0]))

// Search commands: every command the ribbon shows now, the contextual tabs included, in
// the user's words. A pick brings its tab to the front, so the user sees where it lives,
// and runs it as its button would; a greyed one only shows its tab.
const searchPlaces = computed(() => ribbonPlaces(allTabs.value.map(withContext), words, isHidden))
function findCommands(query) {
  return searchRibbon(searchPlaces.value, query).map((p) => ({
    id: p.cmd.id,
    tabId: p.tabId,
    label: p.label,
    path: p.path,
    icon: p.cmd.icon,
    reason: disabledReason(p.cmd),
  }))
}
function onSearchPick(row) {
  activeTab.value = row.tabId
  if (!row.reason) emit('command', row.id)
}

function isHidden(cmd) {
  // `aerialOnly` deliberately does NOT hide: an object-capture project greys the
  // command out with a reason instead, the same discoverability rule the Evaluate
  // hub follows. Hiding made a whole ribbon group silently vanish, which reads as
  // a broken build rather than as "not applicable here".
  // Film-only overlays (fiducial marks) show only for a scanned-film image tab.
  // (A DEM-only measure row is greyed with its reason, not hidden: a menu never
  // hides a row by state.)
  if (cmd.filmOnly && !props.imageViewState?.isFilm) return true
  return false
}

// Keys answered by the View tab's display state rather than the image view.
const VIEW_KEYS = new Set([
  'measure3d',
  'showCameras',
  'showGrid',
  'showLegend',
  'showMapGrid',
  'showMapCameras',
  'showMapGcps',
  'mapLayersPanel',
  'showFootprints',
  'showMapPhotos',
  'selectRect',
  'selectLasso',
  'mapModelFrame',
  'turntable',
  'replay',
  'ortho',
  'savedViews',
])

// A count on the button (What's New: entries shipped since it was last opened), and
// a dot on the tab that holds it, so it is seen without opening that tab.
const badgeCount = (cmd) => (cmd.badge === 'whatsNew' ? newCount.value : cmd.badge === 'flags' ? flagCount.value : 0)
const tabHasBadge = (tab) => tab.groups?.some((g) => g.commands?.some((c) => badgeCount(c) > 0))

function isActive(cmd) {
  // A disabled toggle never renders as "on": its state refers to data that isn't
  // there yet (an empty project's Footprints toggle defaults to showFootprints
  // true, so it drew as an active-but-greyed button that shows nothing), and the
  // user can't click it to find out otherwise.
  if (isDisabled(cmd)) return false
  if (cmd.activeKey === 'consoleOpen') return props.consoleOpen
  if (cmd.activeKey === 'assistantOpen') return assistantOpen.value
  if (VIEW_KEYS.has(cmd.activeKey)) return !!props.viewState[cmd.activeKey]
  if (cmd.activeKey === 'rasterVisible') return !!props.activeRaster?.visible
  if (cmd.basemap) return props.viewState.mapBasemap === cmd.basemap
  if (cmd.cameraColour) return props.viewState.cameraColour === cmd.cameraColour
  // Edit GCPs is one mode per view: the map's own flag, else the image view's.
  if (cmd.activeKey === 'gcpEdit' && props.activeView === 'map') return !!props.viewState.mapGcpEdit
  if (cmd.activeKey === 'gcpEdit' && props.activeRaster?.imported) return !!props.viewState.rasterGcpEdit
  if (cmd.measureTool) return measureCtx.value?.measure?.tool === cmd.measureTool
  if (cmd.activeKey === 'measureSaved') return !!measureCtx.value?.measure?.showSaved
  const s = props.imageViewState
  if (!s || !cmd.activeKey) return false
  return !!s[cmd.activeKey]
}

// One list: a command is disabled exactly when it has a reason to be. Two parallel
// copies of these checks drifted once (a greyed Footprints toggle with an empty
// tooltip), so the boolean is derived rather than restated.
function isDisabled(cmd) {
  return disabledReason(cmd) !== ''
}

function disabledReason(cmd) {
  if (props.runLocked && !RUN_SAFE_IDS.has(cmd.id)) return t('ribbon.reason.running')
  // Coming-soon, aerial-only and prerequisites: the console's checks too.
  const base = commandReasonKey(cmd, { ...props.state, sceneType: props.sceneType })
  if (base) return t(base)
  const m = measureCtx.value?.measure
  // On the map, profile and volume move to its DEM (ViewerMap setMeasureTool).
  const onDem = measureCtx.value?.kind === 'dem'
  if (cmd.demOnly && !onDem && (props.activeRaster || !props.mapMeasure?.targets?.some((t) => t.kind === 'dem')))
    return props.activeRaster ? t('ribbon.ui.needsDemNotOrtho') : t('ribbon.ui.needsDemOnMap')
  if (cmd.measureTool && !m?.available) return t('ribbon.ui.measureNeedsFrame')
  if (cmd.measureTool && cmd.demOnly && onDem && !m?.heights) return t('ribbon.ui.needsDemHeights')
  if (cmd.needsSavedMeasurements && !m?.savedCount) return t('ribbon.ui.noSavedMeasurements')
  // A computed product in the local frame has no map position (productLayers.js).
  if (cmd.activeKey === 'rasterVisible' && props.activeRaster?.mapBlocked) return tx(props.activeRaster.mapBlocked)
  if (cmd.id === 'raster-style' && props.activeRaster?.imported && !props.activeRaster.styleable)
    return t('ribbon.ui.nothingToStyle')
  if (cmd.basemap && props.viewState.mapBasemapReasons?.[cmd.basemap])
    return tx(props.viewState.mapBasemapReasons[cmd.basemap])
  const s = props.imageViewState
  if (cmd.disableKey === 'kpNotDone' && s?.kpStatus !== 'done') return t('ribbon.ui.detectKeypointsFirst')
  if (cmd.disableKey === 'noMask' && !s?.hasMask) return t('ribbon.ui.noMask')
  if (cmd.disableKey === 'noDepth' && !s?.hasDepth) return t('ribbon.ui.noDepth')
  if (cmd.disableKey === 'noGcps' && !s?.gcpCount) return t('ribbon.ui.noGcps')
  if (cmd.disableKey === 'firstImage' && s?.first) return t('ribbon.ui.firstImage')
  if (cmd.disableKey === 'lastImage' && s?.last) return t('ribbon.ui.lastImage')
  return ''
}

// A row that is a mode (it has an on state) or an option (a base layer).
const isToggleRow = (row) => !!(row.activeKey || row.measureTool || row.basemap || row.cameraColour)

// A menu's rows, resolved: each real row carries its own disabled reason (printed
// inline in the menu) and, for a mode, whether it is on; sections pass through;
// hidden rows are dropped.
function menuRows(cmd) {
  return cmd.menu
    .filter((row) => row.section || !isHidden(row))
    .map((row) =>
      row.section
        ? { section: words.section(row.section) }
        : {
            ...row,
            label: words.label(row),
            blurb: words.blurb(row),
            // A row with a shortcut shows its key (core/help/shortcuts.js).
            key: row.shortcut ? keyLabel(row.shortcut) : null,
            reason: disabledReason(row),
            active: isToggleRow(row) ? isActive(row) : undefined,
          },
    )
}
// A menu whose tool is running shows as on, so a mode entered from a menu is
// visible without opening it (a chosen target is an option, not a running tool).
function menuActive(cmd) {
  return cmd.menu.some((row) => !row.section && (row.activeKey || row.measureTool) && isActive(row))
}
function menuDisabledReason(cmd) {
  return menuReason(
    cmd.menu.filter((row) => row.section || !isHidden(row)),
    disabledReason,
  )
}

function cmdLabel(cmd) {
  const n = cmd.countKey && props.imageViewState?.[cmd.countKey]
  return n ? t(cmdKey(cmd, 'countLabel'), { n }) : words.label(cmd)
}
// A small button's label on one line: a big button's break ("Ortho-\ngraphic") joined.
const oneLine = (label) => label.replace(/-\n/g, '').replace(/\n/g, ' ')

function run(cmd) {
  if (isDisabled(cmd)) return
  emit('command', cmd.id)
}

function stepperValue(cmd) {
  return props.viewState[cmd.valueKey]
}
function stepperText(cmd) {
  const v = stepperValue(cmd)
  if (!Number.isFinite(v)) return '—'
  return cmd.format ? cmd.format(v) : String(v)
}
function step(cmd, dir) {
  const next = stepValue(cmd, stepperValue(cmd), dir)
  if (next !== stepperValue(cmd)) emit('command', cmd.id, next)
}
</script>

<template>
  <div class="ribbon" data-run-ribbon>
    <div class="ribbon-tabs">
      <button
        v-if="persistenceEnabled"
        class="project-btn"
        :title="currentProjectName || t('ribbon.ui.project')"
        @mousedown.stop
        @click="emit('command', 'open-project-picker')"
      >
        {{ currentProjectName || '—' }}
        <span class="project-caret">▾</span>
      </button>
      <span v-else class="brand">WebSfM</span>
      <BetaBadge class="ribbon-beta" />

      <!-- The tabs as a tab list for assistive technology; display: contents keeps the
           strip's layout. -->
      <div class="tab-list" role="tablist" :aria-label="t('ribbon.ui.tabs')">
        <button
          v-for="tab in TABS"
          :key="tab.id"
          class="tab"
          role="tab"
          :aria-selected="tab.id === activeTab"
          :class="{ active: tab.id === activeTab }"
          @click="activeTab = tab.id"
        >
          {{ words.tab(tab.label)
          }}<span v-if="tabHasBadge(tab)" class="tab-dot" :aria-label="t('ribbon.ui.new')"></span>
        </button>

        <template v-if="activeImageId">
          <div class="ctx-separator" role="presentation"></div>
          <button
            class="tab ctx-tab"
            role="tab"
            :aria-selected="activeTab === 'picture'"
            :class="{ active: activeTab === 'picture' }"
            @click="activeTab = 'picture'"
          >
            {{ activeImageName || t('ribbon.ui.image') }}
          </button>
        </template>

        <template v-if="activeRaster">
          <div class="ctx-separator" role="presentation"></div>
          <button
            class="tab ctx-tab"
            role="tab"
            :aria-selected="activeTab === 'raster'"
            :class="{ active: activeTab === 'raster' }"
            @click="activeTab = 'raster'"
          >
            {{ activeRaster.name || words.tab(rasterTab.label) }}
          </button>
        </template>
      </div>

      <div class="ribbon-end">
        <!-- The status of Debug ▸ Flags: in sight while any internal value is changed. -->
        <FlagsMarker />
        <RibbonSearch :find="findCommands" @pick="onSearchPick" />
      </div>
    </div>

    <div class="ribbon-body" role="tabpanel">
      <template v-for="group in currentTab.groups" :key="group.label">
        <div v-if="!group.hidden" class="group">
          <div class="group-commands">
            <template v-for="(item, i) in group.commands" :key="item.id || `pair-${i}`">
              <!-- A stacked pair of two half-height rows in one button's footprint -->
              <div v-if="item.pair" class="cmd-pair">
                <template v-for="cmd in item.pair" :key="cmd.id">
                  <div v-if="cmd.stepper" class="stepper" :title="words.label(cmd)">
                    <Icon :name="cmd.icon" class="cmd-icon-sm" />
                    <span class="cmd-label-sm stepper-label">{{ words.label(cmd) }}</span>
                    <button
                      class="step-btn"
                      :aria-label="t('ribbon.ui.smaller', { what: midSentence(words.label(cmd)) })"
                      :disabled="stepperValue(cmd) <= cmd.min"
                      :title="stepperValue(cmd) <= cmd.min ? t('ribbon.ui.smallest') : null"
                      @click="step(cmd, -1)"
                    >
                      −
                    </button>
                    <span class="step-val">{{ stepperText(cmd) }}</span>
                    <button
                      class="step-btn"
                      :aria-label="t('ribbon.ui.larger', { what: midSentence(words.label(cmd)) })"
                      :disabled="stepperValue(cmd) >= cmd.max"
                      :title="stepperValue(cmd) >= cmd.max ? t('ribbon.ui.largest') : null"
                      @click="step(cmd, 1)"
                    >
                      +
                    </button>
                  </div>
                  <button
                    v-else
                    v-show="!isHidden(cmd)"
                    class="cmd cmd-small"
                    :class="{ active: isActive(cmd), disabled: isDisabled(cmd) }"
                    :aria-disabled="isDisabled(cmd)"
                    :title="isDisabled(cmd) ? disabledReason(cmd) : (words.tip(cmd) ?? cmdLabel(cmd))"
                    @click="run(cmd)"
                  >
                    <Icon :name="cmd.icon" class="cmd-icon-sm" />
                    <span class="cmd-label-sm">{{ oneLine(cmdLabel(cmd)) }}</span>
                  </button>
                </template>
              </div>
              <RibbonMenu
                v-else-if="item.menu"
                :label="words.label(item)"
                :icon="item.icon"
                :rows="menuRows(item)"
                :reason="menuDisabledReason(item)"
                :active="menuActive(item)"
                @run="(id) => emit('command', id)"
              />
              <button
                v-else
                v-show="!isHidden(item)"
                class="cmd"
                :class="{ active: isActive(item), danger: item.danger, disabled: isDisabled(item) }"
                :aria-disabled="isDisabled(item)"
                :title="isDisabled(item) ? disabledReason(item) : (words.tip(item) ?? '')"
                @click="run(item)"
              >
                <Icon :name="item.icon" class="cmd-icon" />
                <span class="cmd-label">{{ cmdLabel(item) }}</span>
                <span v-if="badgeCount(item)" class="cmd-badge">{{ badgeCount(item) }}</span>
              </button>
            </template>
          </div>
          <div class="group-label">
            {{ words.group(group.label) }}<span v-if="group.dynamic" class="group-badge">{{ group.dynamic }}</span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.tab-list {
  display: contents;
}
.ribbon {
  flex-shrink: 0;
  background: var(--panel);
  border-bottom: 1px solid var(--panel-border);
  user-select: none;
}

.ribbon-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 10px;
  border-bottom: 1px solid var(--panel-border);
}

.ribbon-beta {
  margin-right: 10px;
}

.ribbon-end {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  padding-left: 10px;
}

.brand {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--text-dim);
  margin-right: 10px;
  padding: 6px 0;
}

.project-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  background: none;
  border: none;
  color: var(--text);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.03em;
  padding: 5px 8px 5px 0;
  margin-right: 6px;
  cursor: pointer;
  border-radius: 4px;
  max-width: 180px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.project-btn:hover {
  color: var(--accent);
}

.project-caret {
  font-size: 9px;
  color: var(--text-dim);
  flex-shrink: 0;
}

.tab {
  background: none;
  border: none;
  color: var(--text-dim);
  font-size: 12px;
  padding: 7px 12px;
  cursor: pointer;
  border-bottom: 2px solid transparent;
}

.tab:hover {
  color: var(--text);
}

.tab-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-left: 5px;
  vertical-align: 2px;
  border-radius: 50%;
  background: var(--accent);
}

.cmd-badge {
  position: absolute;
  top: 1px;
  right: 2px;
  min-width: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--accent);
  color: #fff;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 15px;
  text-align: center;
}

.tab.active {
  color: var(--text);
  border-bottom-color: var(--accent);
}

.ribbon-body {
  display: flex;
  gap: 0;
  padding: 5px 6px;
  min-height: 72px;
  overflow-x: auto;
}

.group {
  display: flex;
  flex-direction: column;
  padding: 0 6px;
  border-right: 1px solid var(--panel-border);
}

.group:last-child {
  border-right: none;
}

.group-commands {
  display: flex;
  gap: 3px;
  flex: 1;
  align-items: flex-start;
  /* A group is as wide as its widest child — which is often the *label*, not the
     buttons ("Ground Control" over one narrow GCP button). Without this the buttons
     hug the left edge while the centered label makes them look mis-aligned. */
  justify-content: center;
}

.group-label {
  /* Fixed content height + centering so the bordered dynamic badge (3D/2D)
     can't grow the label's line-box and push the whole ribbon 1px taller. */
  display: flex;
  align-items: center;
  justify-content: center;
  height: 12px;
  box-sizing: content-box;
  font-size: 10px;
  color: var(--text-dim);
  padding-top: 4px;
}

.cmd {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 50px;
  padding: 5px 8px;
  background: none;
  border: 1px solid transparent;
  border-radius: 5px;
  color: var(--text);
  cursor: pointer;
  font: inherit;
}

.cmd:hover:not(.disabled) {
  background: var(--hover-bg);
  border-color: var(--panel-border);
}

.cmd.active {
  background: rgba(14, 99, 156, 0.25);
  border-color: var(--accent);
}

.cmd.disabled {
  opacity: 0.4;
  cursor: default;
}

.cmd.danger {
  color: #c0604a;
}
.cmd.danger:hover:not(.disabled) {
  background: rgba(220, 80, 60, 0.1);
  border-color: rgba(220, 80, 60, 0.3);
}

.cmd-icon {
  width: 18px;
  height: 18px;
}

/* Two small buttons stacked in the footprint of one normal button. */
.cmd-pair {
  display: flex;
  flex-direction: column;
  gap: 3px;
  align-self: stretch;
}

.cmd-small {
  flex: 1;
  flex-direction: row;
  justify-content: flex-start;
  gap: 5px;
  min-width: 56px;
  padding: 4px 6px;
}

.cmd-icon-sm {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}

.cmd-label-sm {
  font-size: 10px;
  line-height: 1.2;
  white-space: nowrap;
}

/* A half-height "− value +" row (display values like point size). */
.stepper {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 2px 3px 2px 5px;
  border: 1px solid transparent;
  border-radius: 5px;
  color: var(--text);
}
.stepper:hover {
  border-color: var(--panel-border);
}
.stepper-label {
  min-width: 44px;
}
.step-btn {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  padding: 0;
  background: none;
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.step-btn:hover:not(:disabled) {
  background: var(--hover-bg);
}
.step-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
.step-val {
  min-width: 26px;
  text-align: center;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.group-badge {
  display: inline-block;
  margin-left: 5px;
  padding: 0 4px;
  border-radius: 6px;
  font-size: 8px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.03em;
  color: #e8a820;
  border: 1px solid rgba(232, 168, 32, 0.5);
  vertical-align: middle;
}

.cmd-label {
  font-size: 10px;
  line-height: 1.2;
  /* Reserve two lines so single-line labels keep the same button height
     across tabs (otherwise the Other tab collapses shorter). */
  min-height: 24px;
  text-align: center;
  white-space: pre-line;
}

.ctx-separator {
  width: 1px;
  background: var(--panel-border);
  margin: 4px 8px;
  align-self: stretch;
}

.ctx-tab {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #d4900a !important;
}

.ctx-tab:hover {
  color: #e8a820 !important;
}

.ctx-tab.active {
  color: #e8a820 !important;
  border-bottom-color: #d4900a !important;
}
</style>
