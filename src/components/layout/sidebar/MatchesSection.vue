<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref } from 'vue'
import { useContextMenu } from '../../../composables/useContextMenu.js'
import ContextMenu from './ContextMenu.vue'
import { useSidebar } from './sidebarContext.js'
import { useI18n } from '../../../composables/useI18n.js'

defineProps({
  open: { type: Boolean, default: true },
})
const emit = defineEmits(['toggle'])
// sidebar.matchStats — pairwise-match summary: { total, verified, running, error, used?, excluded? }
const sidebar = useSidebar()
const { t } = useI18n()

// Matches summary is a single expandable row (no per-pair list — pairs are O(N²)
// and live in the dedicated modal). This just toggles the inline stats card.
const matchesExpanded = ref(false)

// Match summary context menu (right-click). The pair list itself lives in the
// dedicated modal; destructive removal is routed to App's shared confirmation.
const { menu: matchesCtx, open: openMatchesCtx, close: closeMenu } = useContextMenu()
// Close the menu, then run the item.
function fromMenu(fn) {
  closeMenu()
  fn()
}
function ctxRemoveMatches() {
  if (sidebar.matchStats.running) return
  sidebar.removeMatches()
  closeMenu()
}
</script>

<template>
  <div class="section">
    <button class="section-hd" @click="emit('toggle')">
      <span class="chevron">{{ open ? '▾' : '▸' }}</span>
      <span class="section-name">{{ t('sidebar.matches.title') }}</span>
      <span v-if="sidebar.matchStats.running" class="status-dot running"></span>
      <span v-else-if="sidebar.matchStats.verified" class="badge">{{ sidebar.matchStats.verified }}</span>
    </button>
    <ul v-if="open" class="item-list">
      <template v-if="sidebar.matchStats.total">
        <li
          class="list-item"
          :title="t('sidebar.matches.rowTitle')"
          @click="matchesExpanded = !matchesExpanded"
          @dblclick="sidebar.openMatches()"
          @contextmenu="openMatchesCtx"
        >
          <button
            class="expand-btn"
            :class="{ open: matchesExpanded }"
            @click.stop="matchesExpanded = !matchesExpanded"
            :title="matchesExpanded ? t('sidebar.matches.collapse') : t('sidebar.matches.expand')"
          ></button>
          <span class="item-name">{{ t('sidebar.matches.verifiedPairs') }}</span>
          <span
            class="obs-badge"
            :title="
              t('sidebar.matches.verifiedOf', {
                verified: sidebar.matchStats.verified,
                total: sidebar.matchStats.total,
              })
            "
            >{{ sidebar.matchStats.verified }}</span
          >
        </li>
        <li v-if="matchesExpanded" class="img-details">
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.matches.verified') }}</span>
            <span class="detail-value">{{ t('sidebar.matches.number', { n: sidebar.matchStats.verified }) }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.matches.total') }}</span>
            <span class="detail-value">{{ t('sidebar.matches.number', { n: sidebar.matchStats.total }) }}</span>
          </div>
          <div v-if="sidebar.matchStats.used != null" class="detail-row">
            <span class="detail-label">{{ t('sidebar.matches.used') }}</span>
            <span class="detail-value">{{ t('sidebar.matches.number', { n: sidebar.matchStats.used }) }}</span>
          </div>
          <div v-if="sidebar.matchStats.excluded" class="detail-row">
            <span class="detail-label">{{ t('sidebar.matches.excluded') }}</span>
            <span class="detail-value">{{ t('sidebar.matches.number', { n: sidebar.matchStats.excluded }) }}</span>
          </div>
          <div v-if="sidebar.matchStats.error" class="detail-row">
            <span class="detail-label">{{ t('sidebar.matches.failed') }}</span>
            <span class="detail-value detail-error">{{
              t('sidebar.matches.number', { n: sidebar.matchStats.error })
            }}</span>
          </div>
        </li>
      </template>
      <li v-else-if="sidebar.matchStats.running" class="empty">{{ t('sidebar.matches.running') }}</li>
      <li v-else class="empty">{{ t('sidebar.matches.empty') }}</li>
    </ul>

    <!-- Match context menu -->
    <ContextMenu :menu="matchesCtx">
      <button class="ctx-item" @click="fromMenu(() => sidebar.openMatches())">
        {{ t('sidebar.matches.menu.open') }}
      </button>
      <button class="ctx-item" @click="fromMenu(() => sidebar.showProductInfo({ matches: true }))">
        {{ t('sidebar.matches.menu.showInfo') }}
      </button>
      <button class="ctx-item" @click="fromMenu(() => sidebar.downloadMatches())">
        {{ t('sidebar.matches.menu.download') }}
      </button>
      <div class="ctx-sep"></div>
      <button
        class="ctx-item danger"
        :class="{ 'ctx-disabled': sidebar.matchStats.running }"
        :disabled="!!sidebar.matchStats.running"
        :title="sidebar.matchStats.running ? t('sidebar.matches.menu.removeRunning') : ''"
        @click="ctxRemoveMatches"
      >
        {{ t('sidebar.matches.menu.remove') }}
      </button>
    </ContextMenu>
  </div>
</template>

<style scoped src="./sidebar-sections.css"></style>
