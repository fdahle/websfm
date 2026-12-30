<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { t, tx } from '../../composables/useI18n.js'
import { computed, defineAsyncComponent, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useProjectsStore } from '../../stores/useProjectsStore.js'
import { useWorkflowsStore } from '../../stores/useWorkflowsStore.js'
import { useReconstructionStore } from '../../stores/useReconstructionStore.js'
import { useModalsStore } from '../../stores/useModalsStore.js'
import { useImagesStore } from '../../stores/useImagesStore.js'
import { openFieldCheckWorkflow } from '../../composables/useFieldCheck.js'
import { openRebuildWorkflow } from '../../composables/useRebuildOutdated.js'
import { useTheme } from '../../composables/useTheme.js'
import { useAppContext } from '../../appContext.js'
import { altPendingConfirm } from '../../composables/useConfirmations.js'
import { operationCaller } from '../../composables/useOperations.js'
import { msg } from '../../core/i18n/msg.js'
import AboutModal from './app/AboutModal.vue'
import ConfirmModal from './app/ConfirmModal.vue'
import FolderReconnectModal from './project/FolderReconnectModal.vue'
import NewProjectModal from './project/NewProjectModal.vue'
import ProgressModal from './app/ProgressModal.vue'
import ProjectPicker from '../layout/ProjectPicker.vue'
import ShortcutsModal from './app/ShortcutsModal.vue'
import ProjectSettingsModal from './project/ProjectSettingsModal.vue'
import SaveProjectModal from './project/SaveProjectModal.vue'
import SettingsModal from './app/SettingsModal.vue'
const DebugSummaryModal = defineAsyncComponent(() => import('./app/DebugSummaryModal.vue'))
const FlagsModal = defineAsyncComponent(() => import('./app/FlagsModal.vue'))
const SystemInfoModal = defineAsyncComponent(() => import('./app/SystemInfoModal.vue'))
const ProjectHistoryModal = defineAsyncComponent(() => import('./project/ProjectHistoryModal.vue'))
const ReportProblemModal = defineAsyncComponent(() => import('./app/ReportProblemModal.vue'))
const WhatsNewModal = defineAsyncComponent(() => import('./app/WhatsNewModal.vue'))
const WorkflowBuilderModal = defineAsyncComponent(() => import('./pipeline/WorkflowBuilderModal.vue'))
const FieldCheckModal = defineAsyncComponent(() => import('./pipeline/FieldCheckModal.vue'))
const RebuildModal = defineAsyncComponent(() => import('./pipeline/RebuildModal.vue'))

// The project-level dialogs, lifted out of App.vue: the project picker and its
// load overlay, the workflow builder, settings, the shared confirm dialogs and the
// pipeline progress bar. The workflow builder comes first in DOM order: an
// interactive workflow block opens its own dialog above it, then returns here.
const { currentProject, currentProjectId, currentProjectName, projects, openElsewhere } =
  storeToRefs(useProjectsStore())
const { folderSupported, renameProject, setSceneType, refreshOpenElsewhere } = useProjectsStore()
const {
  activeId: activeWorkflowId,
  runs: workflowRuns,
  templates: workflowTemplates,
  workflows,
} = storeToRefs(useWorkflowsStore())
const {
  applyTemplate: applyWorkflowTemplate,
  duplicateWorkflow,
  removeWorkflow,
  removeTemplate: removeWorkflowTemplate,
  saveTemplate: saveWorkflowTemplate,
  setActive: setActiveWorkflow,
} = useWorkflowsStore()
const reconstructionStore = useReconstructionStore()
const { crsSuggestion } = storeToRefs(reconstructionStore)
const {
  aboutOpen,
  debugSummaryOpen,
  flagsOpen,
  newProjectCanCancel,
  newProjectOpen,
  projectPickerOpen,
  projectSettingsOpen,
  saveProjectOpen,
  settingsOpen,
  shortcutsOpen,
  systemInfoOpen,
  projectHistoryOpen,
  reportProblemOpen,
  whatsNewOpen,
  workflowBuilderOpen,
  fieldCheckOpen,
  rebuildOpen,
} = storeToRefs(useModalsStore())
const { images } = storeToRefs(useImagesStore())
// The project list marks the projects other tabs have open; a tab closed since says nothing.
watch(projectPickerOpen, (open) => open && refreshOpenElsewhere(), { immediate: true })
const { setTheme, theme, themePreference } = useTheme()
const {
  addNewWorkflow,
  applyCrsSuggestion,
  cancelFolderPrompt,
  cancelPendingConfirm,
  cancelRun,
  clearCurrentProjectDerived,
  closeWorkflowBuilder,
  confirmRemoveImages,
  deleteMessage,
  duplicateProjectById,
  folderPrompt,
  folderPromptProject,
  handleCancelNewProject,
  handleCreateProject,
  handleDeleteProject,
  handleSetCrs,
  handleSwitchProject,
  moveCurrentProjectToBrowser,
  moveCurrentProjectToFolder,
  onFolderConnect,
  onFolderRepick,
  onSaveProject,
  onWorkflowRun,
  onWorkflowUpdate,
  runFieldCheck,
  runRebuild,
  handleCommand,
  openExample,
  openProjectFolder,
  pendingConfirm,
  pendingImageDelete,
  pickProjectFile,
  progressCancelling,
  progressComplete,
  progressCurrent,
  progressFraction,
  progressIndeterminate,
  progressLabel,
  progressOpen,
  progressPhase,
  progressSteps,
  progressSeen,
  progressTitle,
  progressTotal,
  progressUnit,
  projectLoading,
  projectLoadingLabel,
  projectLoadingProgress,
  runPendingConfirm,
  workflowCurrentBlockId,
  workflowPause,
  workflowRunner,
  workflowRunning,
  workflowState,
  workflowStatuses,
  workInFlight,
  consoleOpen,
  reopenCurrentProject,
} = useAppContext()

// A run a script or the assistant started says so: "Script: Detect Features".
const shownProgressTitle = computed(() =>
  operationCaller.value
    ? msg('progress.by', { caller: msg(`progress.caller.${operationCaller.value}`), title: progressTitle.value })
    : progressTitle.value,
)
// During a run the card sits at the workspace's bottom right (WorkspaceView
// data-run-dock) and the window stays usable for looking and reading: the 3D view (its
// tools close for the run), the tabs, the Quality Report and help, the log. What would
// change the project waits and says so where it is: the ribbon (RUN_SAFE_IDS), the
// sidebar's actions, the viewers and the Quality Report (useRunLock.js), the console's command
// line (DevConsole runLocked).
</script>

<template>
  <div v-if="projectPickerOpen && !currentProjectId" class="project-backdrop" />

  <div v-if="projectLoading" class="loading-overlay">
    <div class="loading-card">
      <div class="loading-spinner busy-motion" />
      <div class="loading-text">
        <span>{{ tx(projectLoadingLabel) }}</span>
        <template v-if="projectLoadingProgress">
          <span class="loading-detail">
            {{ tx(projectLoadingProgress.label)
            }}<template v-if="projectLoadingProgress.total">
              {{
                t('common.progress', { done: projectLoadingProgress.done, total: projectLoadingProgress.total })
              }}</template
            >
          </span>
          <progress
            v-if="projectLoadingProgress.total"
            class="loading-bar"
            :max="projectLoadingProgress.total"
            :value="projectLoadingProgress.done"
          />
          <span v-if="projectLoadingProgress.detail" class="loading-detail">{{
            tx(projectLoadingProgress.detail)
          }}</span>
        </template>
      </div>
    </div>
  </div>

  <!-- The list closes for an action only once there is a project behind it: on the
       start screen (no project open) it stays, so a cancelled folder dialog, or a
       move of a project that is not open, never leaves an empty workspace. -->
  <ProjectPicker
    v-if="projectPickerOpen"
    :projects="projects"
    :current-project-id="currentProjectId"
    :dismissible="!!currentProjectId"
    :folder-supported="folderSupported"
    :open-elsewhere="openElsewhere"
    @switch="handleSwitchProject"
    @rename="(id, name) => renameProject(id, name)"
    @delete="handleDeleteProject"
    @new="
      () => {
        projectPickerOpen = false
        newProjectCanCancel = true
        newProjectOpen = true
      }
    "
    @open-file="pickProjectFile"
    @open-folder="openProjectFolder"
    @save-copy="
      () => {
        projectPickerOpen = false
        saveProjectOpen = true
      }
    "
    @move-to-folder="
      (id) => {
        if (currentProjectId) projectPickerOpen = false
        moveCurrentProjectToFolder(id)
      }
    "
    @move-to-browser="
      (id) => {
        if (currentProjectId) projectPickerOpen = false
        moveCurrentProjectToBrowser(id)
      }
    "
    @duplicate="duplicateProjectById"
    @settings="
      () => {
        projectPickerOpen = false
        projectSettingsOpen = true
      }
    "
    @close="projectPickerOpen = false"
    @example="openExample"
  />

  <Teleport to="body">
    <FieldCheckModal
      v-if="fieldCheckOpen"
      :images="images"
      :state="workflowState"
      :busy="progressOpen || workflowRunning"
      @close="fieldCheckOpen = false"
      @run="runFieldCheck"
      @open-builder="
        () => {
          fieldCheckOpen = false
          openFieldCheckWorkflow()
        }
      "
    />
  </Teleport>

  <!-- Before the command modals too: Georeference opens above it, then returns here. -->
  <Teleport to="body">
    <RebuildModal
      v-if="rebuildOpen"
      :state="workflowState"
      :busy="progressOpen || workflowRunning"
      @close="rebuildOpen = false"
      @run="runRebuild"
      @georeference="handleCommand('georeference')"
      @open-builder="
        (request) => {
          rebuildOpen = false
          openRebuildWorkflow(request)
        }
      "
    />
  </Teleport>

  <!-- Kept before the command modals in DOM order: an interactive workflow block
       opens its existing modal above the builder, then returns here to continue. -->
  <Teleport to="body">
    <WorkflowBuilderModal
      v-if="workflowBuilderOpen"
      :workflows="workflows"
      :active-id="activeWorkflowId"
      :templates="workflowTemplates"
      :runs="workflowRuns"
      :state="workflowState"
      :running="workflowRunning"
      :pause="workflowPause"
      :statuses="workflowStatuses"
      :current-block-id="workflowCurrentBlockId"
      @close="closeWorkflowBuilder"
      @set-active="setActiveWorkflow"
      @add-workflow="addNewWorkflow"
      @update-workflow="onWorkflowUpdate"
      @duplicate-workflow="duplicateWorkflow"
      @remove-workflow="removeWorkflow"
      @save-template="saveWorkflowTemplate"
      @apply-template="applyWorkflowTemplate"
      @remove-template="removeWorkflowTemplate"
      @run="onWorkflowRun"
      @respond="workflowRunner.respond"
      @stop="workflowRunner.stop"
    />
  </Teleport>

  <Teleport to="body">
    <ConfirmModal
      v-if="pendingImageDelete"
      :title="t('dialog.removeImages.title', { n: pendingImageDelete.ids.length })"
      :message="deleteMessage"
      :confirm-label="t('dialog.removeImages.ok')"
      danger
      @confirm="confirmRemoveImages"
      @cancel="pendingImageDelete = null"
    />
  </Teleport>

  <Teleport to="body">
    <ConfirmModal
      v-if="pendingConfirm"
      :title="pendingConfirm.title"
      :message="pendingConfirm.message"
      :confirm-label="pendingConfirm.confirmLabel || 'Remove'"
      :cancel-label="pendingConfirm.cancelLabel || ''"
      :dont-ask="!!pendingConfirm.onDontAsk"
      :danger="pendingConfirm.danger ?? true"
      :alt-label="pendingConfirm.altLabel || ''"
      @confirm="runPendingConfirm"
      @alt="altPendingConfirm"
      @cancel="cancelPendingConfirm"
    />
  </Teleport>

  <Teleport to="body">
    <ProgressModal
      v-if="progressOpen"
      :title="shownProgressTitle"
      :current="progressCurrent"
      :total="progressTotal"
      :label="progressLabel"
      :unit="progressUnit"
      :fraction="progressFraction"
      :phase="progressPhase"
      :steps="progressSteps"
      :seen="progressSeen"
      :indeterminate="progressIndeterminate"
      :complete="progressComplete"
      :cancelling="progressCancelling"
      :cancelable="true"
      dock="[data-run-dock]"
      :log-closed="!consoleOpen"
      @cancel="cancelRun"
      @show-log="consoleOpen = true"
    />
  </Teleport>

  <Teleport to="body">
    <SettingsModal
      v-if="settingsOpen"
      :theme="themePreference"
      :resolved-theme="theme"
      :busy="workInFlight"
      @close="settingsOpen = false"
      @set-theme="setTheme"
    />
    <ProjectSettingsModal
      v-if="projectSettingsOpen && currentProject"
      :project="currentProject"
      :clear-derived="clearCurrentProjectDerived"
      :reload-depth-index="() => reconstructionStore.loadDepthIndexIntoMeta()"
      @open-history="
        () => {
          projectSettingsOpen = false
          projectHistoryOpen = true
        }
      "
      @close="projectSettingsOpen = false"
      @rename="(name) => renameProject(currentProjectId, name)"
      :busy="workInFlight"
      @set-scene-type="(type) => setSceneType(currentProjectId, type)"
      :crs-suggestion="crsSuggestion"
      @set-crs="handleSetCrs"
      @apply-crs-suggestion="applyCrsSuggestion"
      :folder-supported="folderSupported"
      @move-to-folder="
        () => {
          projectSettingsOpen = false
          moveCurrentProjectToFolder()
        }
      "
      @move-to-browser="
        () => {
          projectSettingsOpen = false
          moveCurrentProjectToBrowser()
        }
      "
      @export-file="
        () => {
          projectSettingsOpen = false
          saveProjectOpen = true
        }
      "
    />
  </Teleport>

  <Teleport to="body">
    <AboutModal v-if="aboutOpen" @close="aboutOpen = false" />
    <SystemInfoModal v-if="systemInfoOpen" @close="systemInfoOpen = false" />
    <ProjectHistoryModal
      v-if="projectHistoryOpen"
      :project-id="currentProjectId"
      :busy="workInFlight"
      :reopen="reopenCurrentProject"
      @close="projectHistoryOpen = false"
    />
    <ReportProblemModal v-if="reportProblemOpen" @close="reportProblemOpen = false" />
    <ShortcutsModal v-if="shortcutsOpen" @close="shortcutsOpen = false" />
    <WhatsNewModal v-if="whatsNewOpen" @close="whatsNewOpen = false" />
  </Teleport>

  <Teleport to="body">
    <NewProjectModal
      v-if="newProjectOpen"
      :can-cancel="newProjectCanCancel"
      @create="handleCreateProject"
      @cancel="handleCancelNewProject"
      @example="openExample"
    />
  </Teleport>

  <Teleport to="body">
    <FolderReconnectModal
      v-if="folderPrompt"
      :project-name="folderPromptProject?.name || ''"
      :folder-name="folderPromptProject?.folderName || ''"
      :mode="folderPrompt.action === 'repick' ? 'repick' : 'prompt'"
      :error="folderPrompt.error"
      @connect="onFolderConnect"
      @repick="onFolderRepick"
      @cancel="cancelFolderPrompt"
    />
  </Teleport>

  <Teleport to="body">
    <SaveProjectModal
      v-if="saveProjectOpen && currentProjectId"
      :project-id="currentProjectId"
      :project-name="currentProjectName"
      @close="saveProjectOpen = false"
      @run="onSaveProject"
    />
  </Teleport>

  <Teleport to="body">
    <DebugSummaryModal v-if="debugSummaryOpen" @close="debugSummaryOpen = false" />
  </Teleport>

  <Teleport to="body">
    <FlagsModal v-if="flagsOpen" @close="flagsOpen = false" />
  </Teleport>
</template>

<style scoped>
.project-backdrop {
  position: fixed;
  inset: 0;
  z-index: 299;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

/* Interaction-blocking overlay shown while a project restores. */
.loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 400;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
}

.loading-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 22px;
  border-radius: 10px;
  background: var(--panel, #1e1e24);
  color: var(--text, #e8e8ec);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.4);
  font-size: 14px;
}

.loading-spinner {
  width: 20px;
  height: 20px;
  flex: none;
  border: 3px solid rgba(255, 255, 255, 0.2);
  border-top-color: var(--accent, #44aaff);
  border-radius: 50%;
  animation: loading-spin 0.8s linear infinite;
}

.loading-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.loading-detail {
  font-size: 12px;
  color: var(--text-dim, #9a9aa4);
}

.loading-bar {
  width: 280px;
  height: 6px;
  appearance: none;
  border: none;
  border-radius: 3px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.12);
}

.loading-bar::-webkit-progress-bar {
  background: rgba(255, 255, 255, 0.12);
}

.loading-bar::-webkit-progress-value {
  background: var(--accent, #44aaff);
}

.loading-bar::-moz-progress-bar {
  background: var(--accent, #44aaff);
}
@keyframes loading-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
