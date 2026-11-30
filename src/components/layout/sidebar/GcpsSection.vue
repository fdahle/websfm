<script setup>
import { storeToRefs } from 'pinia'
import { useGcpsStore } from '../../../stores/useGcpsStore.js'
import { useContextMenu } from '../../../composables/useContextMenu.js'
import { useExpandedSet } from '../../../composables/useExpandedSet.js'
import ContextMenu from './ContextMenu.vue'
import { useSidebar } from './sidebarContext.js'
import { pluralize } from '../../../core/textFormat.js'
import { gcpReadiness, controlReadiness, gcpsAwaitGeoreference } from '../../../core/gcpReadiness.js'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { t } from '../../../composables/useI18n.js'
import { computed } from 'vue'

defineProps({
  open: { type: Boolean, default: true },
})
const emit = defineEmits(['toggle'])
// sidebar.gcpReport — per-GCP accuracy report (useReconstructionStore.gcpAccuracyReport()):
// [{ gcpId, dTotal, sfm: { x, y, z }, observations: [{ imageId, reprojPx }] }] —
// empty until refreshed. sidebar.selectedGcpId — the highlighted row.
const sidebar = useSidebar()
const { gcps } = storeToRefs(useGcpsStore())

// Role → badge. A **marker** is a scale-bar endpoint: image marks, no surveyed
// position. It is listed alongside control/check because it is marked with the
// same machinery — but it is never a ground constraint (core/io/gcp.js
// `isGroundControl`), and the badge is what says so at a glance.
const ROLE_BADGES = {
  control: { cls: 'control', text: 'CTL', title: 'Control point — constrains georeferencing' },
  check: { cls: 'check', text: 'CHK', title: 'Checkpoint — excluded from adjustment' },
  marker: {
    cls: 'marker',
    text: 'MRK',
    title: 'Marker — a scale-bar endpoint with no surveyed position; never constrains the solve',
  },
}
const roleBadge = (gcp) => ROLE_BADGES[gcp.role] ?? ROLE_BADGES.control

// What a point still needs before it is used (core/gcpReadiness.js): a ⚠ on its row
// says what, and one on the header counts the control points the georeference can use.
const readiness = computed(() => new Map(gcps.value.map((g) => [g.id, gcpReadiness(g)])))
const needText = (r) =>
  r.needs.map((k) => (k === 'marks' ? t('gcps.need.marks', { n: r.marks }) : t(`gcps.need.${k}`))).join(' · ')
function notReadyTitle(gcp) {
  const r = readiness.value.get(gcp.id)
  if (r?.enabled && r.oneMark) return t('gcps.status.oneMarkTip')
  return r && r.enabled && !r.ready ? t('gcps.sidebar.notReady', { needs: needText(r) }) : ''
}
const { canGeoreferenceGcps, validGeoref } = storeToRefs(useReconstructionStore())
const awaiting = computed(() =>
  gcpsAwaitGeoreference({ usable: canGeoreferenceGcps.value, georefMethod: validGeoref.value?.method ?? null }),
)
const headerWarn = computed(() => {
  if (awaiting.value) return t('gcps.table.awaitGeoreference')
  const s = controlReadiness(gcps.value)
  return s.control && s.ready < 3
    ? t('gcps.table.summary', { ready: s.ready, control: s.control }) + ' ' + t('gcps.table.needThree')
    : ''
})
const isMarker = (gcp) => gcp.role === 'marker'

// Where the model puts a point in the SfM frame, from the accuracy report. For a
// MARKER this — with the per-view reprojection errors below — is the only quality
// signal there is: there is no surveyed coordinate to diff against.
function sfmPosFor(gcpId) {
  return sidebar.gcpReport.find((r) => r.gcpId === gcpId)?.sfm ?? null
}
function fmtSfm(v) {
  return v == null || Number.isNaN(v) ? '—' : v.toPrecision(6)
}

const { isExpanded, toggle: toggleGcpExpand } = useExpandedSet()

// Right-click a GCP row → context menu (Show information, Remove).
const { menu: gcpCtx, open: openGcpCtx, close: closeMenu } = useContextMenu()
function onGcpRightClick(e, gcp) {
  sidebar.selectGcp(gcp.id)
  openGcpCtx(e, { gcp })
}
// Run a menu item against the point it was opened on, then close.
function fromMenu(fn) {
  const gcp = gcpCtx.value.gcp
  closeMenu()
  fn(gcp)
}

// Compact coordinate formatting (projected metres vs. lat/lon degrees).
function fmtCoord(v) {
  if (v == null || Number.isNaN(v)) return '—'
  return Math.abs(v) >= 1000 ? v.toFixed(2) : v.toFixed(6)
}

// Live reprojection error (px) for one observation, from the accuracy report.
function reprojFor(gcpId, imageId) {
  const entry = sidebar.gcpReport.find((r) => r.gcpId === gcpId)
  const obs = entry?.observations?.find((o) => o.imageId === imageId)
  return obs?.reprojPx ?? null
}
</script>

<template>
  <div class="section">
    <button class="section-hd" @click="emit('toggle')">
      <span class="chevron">{{ open ? '▾' : '▸' }}</span>
      <span class="section-name">Control &amp; Markers</span>
      <span v-if="headerWarn" class="ready-warn" :class="{ await: awaiting }" :title="headerWarn">⚠</span>
      <span v-if="gcps.length" class="badge">{{ gcps.length }}</span>
    </button>
    <ul v-if="open" class="item-list">
      <template v-for="gcp in gcps" :key="gcp.id">
        <li
          class="list-item"
          :class="{ selected: sidebar.isFocused('gcp', gcp.id) }"
          :title="gcp.name"
          @click="
            () => {
              sidebar.selectGcp(gcp.id)
              toggleGcpExpand(gcp.id)
            }
          "
          @dblclick="sidebar.openGcp(gcp.id)"
          @contextmenu="onGcpRightClick($event, gcp)"
        >
          <button
            class="expand-btn"
            :class="{ open: isExpanded(gcp.id) }"
            @click.stop="toggleGcpExpand(gcp.id)"
            :title="isExpanded(gcp.id) ? 'Collapse' : 'Expand'"
          ></button>
          <span class="item-name">{{ gcp.name }}</span>
          <span v-if="notReadyTitle(gcp)" class="ready-warn" :title="notReadyTitle(gcp)">⚠</span>
          <span class="role-badge" :class="roleBadge(gcp).cls" :title="roleBadge(gcp).title">
            {{ roleBadge(gcp).text }}
          </span>
          <span
            class="obs-badge"
            :class="{ low: (gcp.observations?.length || 0) < 2 }"
            :title="
              (gcp.observations?.length || 0) < 2
                ? 'Needs ≥2 marked images to be usable'
                : `${pluralize(gcp.observations.length, 'observation')}`
            "
          >
            {{ gcp.observations?.length || 0 }}<template v-if="(gcp.observations?.length || 0) < 2"> ⚠</template>
          </span>
        </li>
        <li v-if="isExpanded(gcp.id)" class="img-details">
          <!-- A marker has no surveyed coordinates by definition; show where the
               model puts it instead, in SfM units. -->
          <template v-if="isMarker(gcp)">
            <div class="detail-row">
              <span class="detail-label">Model X</span>
              <span class="detail-value">{{ fmtSfm(sfmPosFor(gcp.id)?.x) }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Model Y</span>
              <span class="detail-value">{{ fmtSfm(sfmPosFor(gcp.id)?.y) }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Model Z</span>
              <span class="detail-value">{{ fmtSfm(sfmPosFor(gcp.id)?.z) }}</span>
            </div>
            <div v-if="!sfmPosFor(gcp.id)" class="detail-row">
              <span class="detail-value detail-dim">Not triangulated — needs ≥2 marks in registered images</span>
            </div>
          </template>
          <template v-else>
            <div class="detail-row">
              <span class="detail-label">X</span>
              <span class="detail-value">{{ fmtCoord(gcp.x) }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Y</span>
              <span class="detail-value">{{ fmtCoord(gcp.y) }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Z</span>
              <span class="detail-value">
                <template v-if="gcp.z != null">{{ fmtCoord(gcp.z) }}</template>
                <span v-else class="detail-dim">—</span>
              </span>
            </div>
          </template>

          <div class="obs-header">Marked images ({{ gcp.observations?.length || 0 }})</div>
          <ul v-if="gcp.observations?.length" class="obs-list">
            <li v-for="obs in gcp.observations" :key="obs.imageId ?? obs.imageName" class="obs-item">
              <button
                v-if="obs.imageId != null"
                class="obs-jump"
                :title="`Open ${obs.imageName}`"
                @click.stop="sidebar.jumpToImage({ imageId: obs.imageId })"
              >
                {{ obs.imageName }}
              </button>
              <span
                v-else
                class="obs-missing"
                :title="`${obs.imageName} — not loaded yet; add this image to enable its link`"
                >{{ obs.imageName }}</span
              >
              <span
                v-if="obs.source === 'detected'"
                class="obs-detected"
                title="Placed by Detect targets (score); check it, and move it if it is off — then it counts as yours"
                >detected {{ obs.score?.toFixed(2) }}</span
              >
              <span v-if="reprojFor(gcp.id, obs.imageId) != null" class="obs-reproj" title="Reprojection error (px)">
                {{ reprojFor(gcp.id, obs.imageId).toFixed(1) }}px
              </span>
            </li>
          </ul>
          <div v-else class="obs-empty">Right-click a position in an image tab to mark this point.</div>
        </li>
      </template>
      <li v-if="!gcps.length" class="empty">
        No points — right-click in an image tab to add one, or import a control-point file
      </li>
    </ul>

    <!-- GCP context menu -->
    <ContextMenu :menu="gcpCtx">
      <button class="ctx-item" @click="fromMenu((g) => sidebar.showProductInfo({ gcpId: g.id }))">
        Show information
      </button>
      <div class="ctx-sep"></div>
      <button class="ctx-item danger" @click="fromMenu((g) => sidebar.removeGcp(g.id))">Remove point</button>
    </ContextMenu>
  </div>
</template>

<style scoped src="./sidebar-sections.css">
.ready-warn.await {
  color: var(--accent);
}
.ready-warn {
  flex: none;
  margin-right: 4px;
  color: #e0a030;
  font-size: 11px;
  cursor: help;
}
</style>
<style scoped>
.list-item.selected {
  background: rgba(80, 200, 255, 0.1);
}

.obs-badge.low {
  color: #e0a030;
}

.role-badge {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #3fae6a;
}
.role-badge.check {
  color: #38a9c7;
}
.role-badge.marker {
  color: #b98ae0;
}

.obs-header {
  margin: 6px 0 2px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-dim);
}
.obs-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.obs-item {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 1px 0;
}
.obs-jump {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
  background: none;
  border: none;
  color: var(--accent, #5cf);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  padding: 0;
}
.obs-jump:hover {
  text-decoration: underline;
}
.obs-missing {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-dim);
  font-style: italic;
  cursor: default;
}
.obs-reproj {
  font-size: 10px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}
.obs-detected {
  font-size: 10px;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.obs-empty {
  font-size: 11px;
  color: var(--text-dim);
  font-style: italic;
  margin: 2px 0;
}
.ready-warn.await {
  color: var(--accent);
}
.ready-warn {
  flex: none;
  margin-right: 4px;
  color: #e0a030;
  font-size: 11px;
  cursor: help;
}
</style>
