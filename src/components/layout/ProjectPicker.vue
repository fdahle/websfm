<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script>
// Measured project sizes, by `${id}:${lastModified}`, for the session.
const sizeCache = new Map()
</script>

<script setup>
import { t, tx, tOr, uiLocale, txError, fmtBytes } from '../../composables/useI18n.js'
import { previewVersion } from '../../composables/useProjectPreview.js'
import { placeAt } from '../../composables/usePlaceName.js'
import I18nText from '../I18nText.vue'
import { useModalStackEntry } from '../../composables/useModalStack.js'
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { FOLDER_BROWSERS, isFolderProject } from '../../core/io/folderProject.js'
import { EXAMPLES } from '../../core/examples.js'
import BetaBadge from './BetaBadge.vue'
import { version as appVersion } from '../../../package.json'
import Icon from '../Icon.vue'
import { useInlineRename } from '../../composables/useInlineRename.js'
import { confirmDialog, confirmOpen } from '../../composables/useConfirmations.js'
import { matches } from '../../core/help/shortcuts.js'
import * as opfs from '../../utils/opfs.js'
import { loadProjectHandle } from '../../utils/handleStore.js'

const props = defineProps({
  projects: { type: Array, required: true },
  currentProjectId: { type: String, default: null },
  // When false (e.g. on startup with no project open), the picker cannot be
  // dismissed — the user must select or create a project.
  dismissible: { type: Boolean, default: true },
  // Chromium-only (showDirectoryPicker). Elsewhere the Open existing row is shown
  // disabled with the browsers it needs, and the ⋯ menu's folder items are hidden.
  folderSupported: { type: Boolean, default: false },
  // Ids of the projects another tab has open (stores/useProjectsStore.js openElsewhere).
  openElsewhere: { type: Array, default: () => [] },
})

// What each project takes, and the browser storage as a whole: the numbers that say
// when a project is better off in a folder. A size is measured once per project
// version (id + lastModified), in the background — walking a large project's tree
// takes a moment, and the cache outlives the picker, which mounts each time it opens
// (the plain <script> block below). A folder project is measured only when the browser
// still lets WebSfM read its folder; asking for permission here would be a prompt per
// row, so without it the size is left out.
const sizes = ref(new Map())
async function projectDir(p) {
  if (!isFolderProject(p)) return opfs.getOpfsProjectDir(p.id)
  const handle = await loadProjectHandle(p.id)
  if (!handle || (await handle.queryPermission?.({ mode: 'read' })) !== 'granted') return null
  return handle
}
async function measureSizes() {
  for (const p of props.projects) {
    const key = `${p.id}:${p.lastModified}`
    if (!sizeCache.has(key)) {
      try {
        const dir = await projectDir(p)
        if (!dir) continue
        sizeCache.set(key, (await opfs.measureTree(dir)).bytes)
      } catch {
        continue
      }
    }
    sizes.value = new Map(sizes.value).set(p.id, sizeCache.get(key))
  }
}
// Each project's picture (useProjectPreview.js) and the town it is near (core/places.js),
// read in the background like the sizes. A project without either shows neither.
const previews = ref(new Map()) // id → object URL
const places = ref(new Map()) // id → message
async function readPreviews() {
  for (const p of props.projects) {
    try {
      const dir = await projectDir(p)
      const file = dir && (await opfs.loadProjectPreview(dir))
      if (!file) continue
      const old = previews.value.get(p.id)
      previews.value = new Map(previews.value).set(p.id, URL.createObjectURL(file))
      if (old) URL.revokeObjectURL(old)
    } catch {
      continue
    }
  }
}
async function readPlaces() {
  for (const p of props.projects) {
    if (!p.location) continue
    const m = await placeAt(p.location)
    if (m) places.value = new Map(places.value).set(p.id, m)
  }
}
watch(previewVersion, readPreviews)

// { usage, durable } of this browser's storage for the whole site, or null.
const browserStorage = ref(null)
const durableNote = ref('')
async function readBrowserStorage() {
  try {
    const estimate = await opfs.getQuota()
    const durable = navigator.storage?.persisted ? await navigator.storage.persisted() : null
    browserStorage.value = { usage: estimate.usage ?? 0, durable }
  } catch {
    browserStorage.value = null
  }
}
// Chromium decides this silently from how the site is used; only Firefox asks.
async function keepStorage() {
  try {
    const granted = await opfs.requestDurable()
    browserStorage.value = { ...browserStorage.value, durable: granted }
    durableNote.value = granted ? '' : t('projectPicker.declined')
  } catch (err) {
    durableNote.value = t('projectPicker.askFailed', { error: txError(err) })
  }
}

const emit = defineEmits([
  'switch',
  'rename',
  'delete',
  'new',
  'open-file',
  'open-folder',
  'close',
  'settings',
  'save-copy',
  'move-to-folder',
  'move-to-browser',
  'duplicate',
  'example',
])

// Per-project actions live in one row menu rather than a row of icon buttons:
// this is the single home for project-scoped commands (the ribbon keeps only
// "Export Project"). Saving and migrating storage read/write the whole project
// tree, which needs the project's root registered — so they are offered on the
// *open* project only, with the reason spelled out rather than hidden.
const menu = ref(null) // { id, name, x, y } | null

function openMenu(e, project) {
  e.preventDefault()
  e.stopPropagation()
  const rect = e.currentTarget.getBoundingClientRect()
  menu.value = {
    id: project.id,
    project,
    x: Math.min(rect.left, window.innerWidth - 210),
    y: Math.min(rect.bottom + 2, window.innerHeight - 230),
  }
}
function closeMenu() {
  menu.value = null
}
// Run the action BEFORE clearing the menu: every callback reads `menu` lazily
// (menu.id / menu.project), so closing first would null it out and the action
// would throw on `null.project` — leaving every item dead.
function runMenu(fn) {
  fn()
  closeMenu()
}

const {
  editingId: renamingId,
  editingName: renameValue,
  setInput: setRenameInput,
  start: startRename,
  commit: commitRename,
  cancel: cancelRename,
} = useInlineRename((id, name) => emit('rename', id, name))

// A folder project's files are on the user's own disk, so removing it here only
// forgets it — the wording has to say so, or "Delete" reads as a disk delete.
async function confirmDelete(project) {
  const folder = isFolderProject(project)
  const ok = await confirmDialog({
    title: t('projectPicker.confirm.title', { folder: folder ? 'yes' : 'no' }),
    message: t('projectPicker.confirm.message', { folder: folder ? 'yes' : 'no', name: project.name }),
    confirmLabel: t('projectPicker.confirm.ok', { folder: folder ? 'yes' : 'no' }),
  })
  if (ok) emit('delete', project.id)
}

// A short, glanceable summary line for each project, the same columns on every row:
// where it is stored (a folder or browser icon, the folder's name in its tooltip),
// the CRS ("Local" without one: object captures, or aerial before it is set), the
// size, then when it was last touched. The CRS and size sit in fixed-width slots so
// the rows line up; EPSG codes are four or five digits, so no one width fits all. The
// scene type is the icon before the name.
const crsLabel = (project) => (project.sceneType !== 'object' && project.crs) || t('projectPicker.local')
const crsTitle = (project) =>
  project.sceneType !== 'object' && project.crs
    ? t('projectPicker.crsTip', { crs: project.crs })
    : t('projectPicker.noCrsTip')
const storageTitle = (project) =>
  isFolderProject(project)
    ? t('projectPicker.storedFolder', { name: project.folderName ?? '' })
    : t('projectPicker.storedBrowser')

// The year only when it is not this one.
function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

// The version that made a project is worth a glance only when it is not this one.
const otherVersion = (project) => !!project.createdWithVersion && project.createdWithVersion !== appVersion
function rowTitle(project) {
  return t('projectPicker.rowTitle', {
    kind: project.sceneType === 'object' ? 'object' : 'aerial',
    version: project.createdWithVersion || 'none',
  })
}
// An example's summary in the user's language, where the catalogue has it.
const exampleSummary = (id, ex) => tOr(`projectPicker.example.${id}`, ex.summary)

// The start screen is a blocking modal: on the stack with a close that does nothing, so
// Escape never reaches a tool mode or dialog behind it.
useModalStackEntry(() => {}, { open: () => !props.dismissible })

// Escape is consumed here: App's window handler would otherwise also close
// whatever modal sits under the picker (or exit the active tool mode).
function onKey(e) {
  // A confirm asked from here sits on top and answers its own Escape.
  if (!matches(e, 'app.escape') || confirmOpen.value) return
  if (menu.value) closeMenu()
  else if (renamingId.value) cancelRename()
  else if (props.dismissible) emit('close')
  else return
  e.stopPropagation()
}

function onOutsideClick(e) {
  if (confirmOpen.value) return
  const inMenu = !!e.target.closest('.row-menu')
  if (menu.value && !inMenu) closeMenu()
  if (!props.dismissible) return
  // The row menu is teleported to <body>, so it is outside .project-picker —
  // clicking it must not dismiss the picker underneath it.
  if (!inMenu && !e.target.closest('.project-picker')) emit('close')
}

onMounted(() => {
  document.addEventListener('mousedown', onOutsideClick)
  document.addEventListener('keydown', onKey)
  measureSizes()
  readBrowserStorage()
  readPreviews()
  readPlaces()
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onOutsideClick)
  document.removeEventListener('keydown', onKey)
  for (const url of previews.value.values()) URL.revokeObjectURL(url)
})
</script>

<template>
  <!-- The start screen is a modal: the app behind it is inert (utils/modalFocus.js) and
       its shortcuts wait (keyRouting.isModalOpen). The dropdown is a plain popup. -->
  <div
    class="project-picker"
    :class="{ centered: !dismissible }"
    :role="dismissible ? null : 'dialog'"
    :aria-modal="dismissible ? null : 'true'"
    :aria-label="dismissible ? null : t('projectPicker.aria')"
  >
    <!-- On the start screen (centered), two columns: one's own projects, and the
         ways to open or try one. As the dropdown, one column. -->
    <div class="picker-body">
      <section class="picker-projects">
        <div v-if="!dismissible" class="section-label">{{ t('projectPicker.projects') }}</div>
        <ul class="project-list">
          <li
            v-for="project in projects"
            :key="project.id"
            class="project-item"
            :class="{ current: project.id === currentProjectId }"
            @contextmenu="openMenu($event, project)"
          >
            <template v-if="renamingId === project.id">
              <input
                :ref="setRenameInput"
                v-model="renameValue"
                class="rename-input"
                maxlength="80"
                @keydown.enter="commitRename"
                @keydown.esc.stop="cancelRename"
                @blur="commitRename"
              />
            </template>
            <template v-else>
              <span class="check">{{ project.id === currentProjectId ? '✓' : '' }}</span>
              <img
                v-if="previews.get(project.id)"
                class="project-thumb"
                :src="previews.get(project.id)"
                alt=""
                @click="emit('switch', project.id)"
              />
              <span v-else class="project-thumb project-thumb-empty" aria-hidden="true"
                ><Icon :name="project.sceneType === 'object' ? 'cube' : 'map-pin'"
              /></span>
              <button type="button" class="project-main" :title="rowTitle(project)" @click="emit('switch', project.id)">
                <div class="project-name-row">
                  <span class="scene-badge">
                    <Icon :name="project.sceneType === 'object' ? 'cube' : 'map-pin'" />
                  </span>
                  <span class="project-name">{{ project.name }}</span>
                  <span v-if="otherVersion(project)" class="project-version">v{{ project.createdWithVersion }}</span>
                  <span
                    v-if="openElsewhere.includes(project.id)"
                    class="project-elsewhere"
                    :title="t('projectPicker.openElsewhereTip')"
                    >{{ t('projectPicker.openElsewhere') }}</span
                  >
                </div>
                <span v-if="places.get(project.id)" class="project-place">{{ tx(places.get(project.id)) }}</span>
                <span class="project-meta">
                  <span class="storage-icon" :title="storageTitle(project)"
                    ><Icon :name="isFolderProject(project) ? 'folder' : 'browser'"
                  /></span>
                  <span class="meta-crs" :title="crsTitle(project)">{{ crsLabel(project) }}</span>
                  <span class="meta-size">{{ sizes.has(project.id) ? fmtBytes(sizes.get(project.id)) : '' }}</span>
                  <span v-if="formatDate(project.lastModified)">{{
                    t('projectPicker.edited', { date: formatDate(project.lastModified) })
                  }}</span>
                </span>
              </button>
              <button class="icon-btn" :title="t('projectPicker.actions')" @click.stop="openMenu($event, project)">
                ⋯
              </button>
            </template>
          </li>
          <li v-if="!projects.length" class="project-empty">{{ t('projectPicker.empty') }}</li>
        </ul>
        <button class="primary-btn" @click="emit('new')">{{ t('projectPicker.new') }}</button>
      </section>

      <section class="picker-open">
        <!-- File vs folder is the one thing users cannot infer from the labels, so
             each row states it: a .websfm file is *unpacked* (into this browser, or a
             folder where folders are possible: the open asks), a folder is edited in
             place. -->
        <div class="section-label">{{ t('projectPicker.openExisting') }}</div>
        <button class="open-btn" @click="emit('open-file')">
          <span class="open-icon"><Icon name="file" /></span>
          <span class="open-text">
            <span class="open-title">{{ t('projectPicker.file') }}</span>
            <span class="open-sub"
              ><I18nText k="projectPicker.fileSub" :params="{ folder: folderSupported ? 'yes' : 'no' }"
            /></span>
          </span>
        </button>
        <button
          class="open-btn"
          :disabled="!folderSupported"
          :title="folderSupported ? undefined : t('projectPicker.folderNeeds', { browsers: FOLDER_BROWSERS })"
          @click="emit('open-folder')"
        >
          <span class="open-icon"><Icon name="folder-open" /></span>
          <span class="open-text">
            <span class="open-title">{{ t('projectPicker.folder') }}</span>
            <span class="open-sub">{{
              folderSupported
                ? t('projectPicker.folderSub')
                : t('projectPicker.folderNeedsSub', { browsers: FOLDER_BROWSERS })
            }}</span>
          </span>
        </button>

        <!-- A ready-made set with a walkthrough (core/examples.js), for a first look
             at the whole pipeline without photos of one's own. -->
        <div class="section-label">{{ t('projectPicker.tryExample') }}</div>
        <button v-for="(ex, id) in EXAMPLES" :key="id" class="open-btn" @click="emit('example', id)">
          <span class="open-icon"><Icon :name="ex.sceneType === 'aerial' ? 'map-pin' : 'cube'" /></span>
          <span class="open-text">
            <span class="open-title">{{ ex.title }}</span>
            <span class="open-sub">{{ exampleSummary(id, ex) }}</span>
            <span class="open-sub">{{
              t('projectPicker.exampleCredit', {
                credit: ex.credit,
                license: ex.license,
                size: fmtBytes(ex.approxBytes),
              })
            }}</span>
          </span>
        </button>
      </section>
    </div>

    <!-- The app's version, and the browser's own storage: how much WebSfM holds
         there, and whether the browser may clear it under disk pressure
         (best-effort storage). Quiet, at the foot. -->
    <div class="picker-status">
      <div class="status-row">
        <span class="app-version">WebSfM v{{ appVersion }} <BetaBadge /></span>
        <span v-if="browserStorage">{{ t('projectPicker.usage', { size: fmtBytes(browserStorage.usage) }) }}</span>
      </div>
      <div v-if="browserStorage?.durable === false" class="storage-warn">
        {{ t('projectPicker.mayClear', { folder: folderSupported ? 'yes' : 'no' }) }}
        <button type="button" class="link-btn" @click="keepStorage">{{ t('projectPicker.keep') }}</button>
      </div>
      <div v-if="durableNote" class="storage-note">{{ durableNote }}</div>
    </div>

    <!-- Teleported: the picker clips (overflow:hidden) and, when centered, sits
         in a transformed ancestor — which would re-root `position: fixed`.
         data-modal-exempt: outside the start screen's dialog, the menu would be inert
         with the app behind it (utils/modalFocus.js). -->
    <Teleport to="body">
      <div v-if="menu" class="row-menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" data-modal-exempt>
        <button
          class="menu-item"
          :disabled="menu.id !== currentProjectId"
          :title="menu.id !== currentProjectId ? t('projectPicker.openFirst') : t('projectPicker.menu.settingsTip')"
          @click="runMenu(() => emit('settings', menu.id))"
        >
          {{ t('projectPicker.menu.settings') }}
        </button>
        <button class="menu-item" @click="runMenu(() => startRename(menu.project.id, menu.project.name))">
          {{ t('projectPicker.menu.rename') }}
        </button>
        <!-- A browser project is copied in place; a folder project's copy goes into a
             folder you pick, so it needs the folder connected (open) and asks for one. -->
        <button
          class="menu-item"
          :disabled="isFolderProject(menu.project) && menu.id !== currentProjectId"
          :title="
            isFolderProject(menu.project) && menu.id !== currentProjectId
              ? t('projectPicker.openFirst')
              : t('projectPicker.menu.duplicateTip', { folder: isFolderProject(menu.project) ? 'yes' : 'no' })
          "
          @click="runMenu(() => emit('duplicate', menu.id))"
        >
          {{ t('projectPicker.menu.duplicate', { folder: isFolderProject(menu.project) ? 'yes' : 'no' }) }}
        </button>
        <button
          class="menu-item"
          :disabled="menu.id !== currentProjectId"
          :title="menu.id !== currentProjectId ? t('projectPicker.openFirst') : t('projectPicker.menu.exportTip')"
          @click="runMenu(() => emit('save-copy', menu.id))"
        >
          {{ t('projectPicker.menu.exportFile') }}
        </button>
        <template v-if="folderSupported">
          <div class="menu-sep"></div>
          <button
            v-if="!isFolderProject(menu.project)"
            class="menu-item"
            :disabled="menu.id !== currentProjectId"
            :title="menu.id !== currentProjectId ? t('projectPicker.openFirst') : t('projectPicker.menu.toFolderTip')"
            @click="runMenu(() => emit('move-to-folder', menu.id))"
          >
            {{ t('projectPicker.menu.toFolder') }}
          </button>
          <button
            v-else
            class="menu-item"
            :disabled="menu.id !== currentProjectId"
            :title="menu.id !== currentProjectId ? t('projectPicker.openFirst') : t('projectPicker.menu.toBrowserTip')"
            @click="runMenu(() => emit('move-to-browser', menu.id))"
          >
            {{ t('projectPicker.menu.toBrowser') }}
          </button>
        </template>
        <div class="menu-sep"></div>
        <button class="menu-item danger" @click="runMenu(() => confirmDelete(menu.project))">
          {{ t('projectPicker.menu.remove', { folder: isFolderProject(menu.project) ? 'yes' : 'no' }) }}
        </button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.project-picker {
  position: fixed;
  top: 34px;
  left: 10px;
  z-index: 300;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 7px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  min-width: 280px;
  max-width: 360px;
  overflow: hidden;
}

.project-picker.centered {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(720px, calc(100vw - 32px));
  max-width: none;
}

.picker-projects {
  display: flex;
  flex-direction: column;
}

.picker-projects > .section-label {
  padding-left: 12px;
}

.picker-projects .primary-btn {
  margin: 8px 10px 10px;
  width: auto;
}

.picker-open {
  border-top: 1px solid var(--panel-border);
  padding: 0 10px 8px;
}

/* The start screen: projects on the left, the ways to open one on the right. */
.centered .picker-body {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.centered .picker-open {
  border-top: 0;
  border-left: 1px solid var(--panel-border);
}
.centered .project-list {
  flex: 1;
  max-height: 420px;
}
@media (max-width: 640px) {
  .centered .picker-body {
    grid-template-columns: 1fr;
  }
  .centered .picker-open {
    border-left: 0;
    border-top: 1px solid var(--panel-border);
  }
}

.project-list {
  list-style: none;
  margin: 0;
  padding: 4px 0;
  max-height: 260px;
  overflow-y: auto;
}

.project-empty {
  padding: 12px 14px;
  font-size: 12px;
  color: var(--text-dim);
}

.project-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 8px;
}

.project-item + .project-item {
  border-top: 1px solid var(--panel-border);
}

.project-item.current {
  background: rgba(14, 99, 156, 0.12);
}

.check {
  width: 14px;
  font-size: 11px;
  color: var(--accent);
  flex-shrink: 0;
  text-align: center;
  align-self: flex-start;
  margin-top: 2px;
}

.project-main {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: pointer;
}

.project-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.project-name {
  font-size: 13px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.project-main:hover .project-name {
  color: var(--accent);
}

.project-thumb {
  width: 64px;
  height: 40px;
  flex-shrink: 0;
  object-fit: cover;
  border-radius: 4px;
  border: 1px solid var(--panel-border);
  background: var(--detail-bg);
  cursor: pointer;
}
.project-thumb-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-dim);
  opacity: 0.5;
  cursor: default;
}
.project-thumb-empty :deep(svg) {
  width: 16px;
  height: 16px;
}
.project-place {
  font-size: 11px;
  color: var(--text-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scene-badge {
  width: 13px;
  height: 13px;
  color: var(--text-dim);
  flex-shrink: 0;
}

/* Where the project lives, first on the meta line: a folder or browser icon. */
.storage-icon {
  display: inline-block;
  flex-shrink: 0;
  width: 11px;
  height: 11px;
}

/* Fixed columns, so CRS, size and date line up from row to row. */
.project-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-dim);
  white-space: nowrap;
  overflow: hidden;
}
.meta-crs {
  flex-shrink: 0;
  width: 10ch;
  overflow: hidden;
  text-overflow: ellipsis;
}
.meta-size {
  flex-shrink: 0;
  width: 7ch;
  text-align: right;
}

/* Made by another version of WebSfM: after the name. */
.project-version {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--accent);
}
.project-elsewhere {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--tone-warn);
}

.icon-btn {
  background: none;
  border: 1px solid transparent;
  color: var(--text-dim);
  font-size: 14px;
  padding: 6px 8px;
  cursor: pointer;
  border-radius: 5px;
  flex-shrink: 0;
  line-height: 1;
  opacity: 0.65;
}

.project-item:hover .icon-btn {
  opacity: 1;
}

.icon-btn:hover {
  background: var(--hover-bg);
  color: var(--text);
}

.rename-input {
  flex: 1;
  background: var(--bg);
  border: 1px solid var(--accent);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  padding: 3px 6px;
  outline: none;
}

.primary-btn {
  width: 100%;
  background: var(--accent);
  border: 1px solid var(--accent);
  border-radius: 5px;
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  padding: 8px 10px;
  cursor: pointer;
}

.primary-btn:hover {
  filter: brightness(1.12);
}

.picker-status {
  border-top: 1px solid var(--panel-border);
  padding: 6px 10px 7px;
  font-size: 11px;
  color: var(--text-dim);
  line-height: 1.4;
}
.status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  column-gap: 12px;
}
.app-version {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.storage-warn {
  margin-top: 2px;
  color: var(--warn, #d9a441);
}
.storage-note {
  margin-top: 2px;
  font-size: 10px;
}
.link-btn {
  background: none;
  border: none;
  padding: 0;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
}
.link-btn:hover {
  text-decoration: underline;
}

.section-label {
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-dim);
  padding: 12px 2px 4px;
}

.open-btn {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: 100%;
  background: none;
  border: 1px solid transparent;
  border-radius: 5px;
  color: var(--text);
  font: inherit;
  padding: 7px 8px;
  text-align: left;
  cursor: pointer;
}

.open-btn:hover:not(:disabled) {
  background: var(--hover-bg);
  border-color: var(--panel-border);
}

.open-btn:disabled {
  cursor: default;
  color: var(--text-dim);
}

.open-btn:disabled .open-icon,
.open-btn:disabled .open-title {
  color: var(--text-dim);
}

.open-icon {
  width: 18px;
  height: 18px;
  color: var(--accent);
  flex-shrink: 0;
}

.open-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.open-title {
  font-size: 13px;
  color: var(--accent);
}

.open-sub {
  font-size: 11px;
  color: var(--text-dim);
  line-height: 1.35;
}

.open-sub code {
  font-size: 10.5px;
}

.row-menu {
  position: fixed;
  z-index: 400;
  min-width: 200px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.4);
  padding: 4px 0;
}

.menu-item {
  display: block;
  width: 100%;
  background: none;
  border: none;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  padding: 6px 12px;
  text-align: left;
  cursor: pointer;
}

.menu-item:hover:not(:disabled) {
  background: var(--hover-bg);
}

.menu-item:disabled {
  color: var(--text-dim);
  opacity: 0.5;
  cursor: default;
}

.menu-item.danger:hover {
  background: rgba(220, 50, 50, 0.15);
  color: #e55;
}

.menu-sep {
  height: 1px;
  margin: 4px 0;
  background: var(--panel-border);
}
</style>
