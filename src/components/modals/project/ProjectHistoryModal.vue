<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Project settings ▸ Automatic backups: the versions of the project's small documents (GCPs,
// scale bars, sensors …) kept as they were saved, a tab for each kind that has some, with
// what restoring each would do, and restoring one (composables/useDocumentHistory.js,
// core/documentHistory.js).
import { computed, onMounted, ref } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { t, tx, txError, uiLocale } from '../../../composables/useI18n.js'
import { confirmDialog } from '../../../composables/useConfirmations.js'
import { listVersions, restoreVersion } from '../../../composables/useDocumentHistory.js'
import { changesText } from '../../../core/documentHistory.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'

const props = defineProps({
  projectId: { type: String, default: null },
  busy: { type: Boolean, default: false },
  // Reads the project again after a version was put back (→ false when it could not).
  reopen: { type: Function, required: true },
})
const emit = defineEmits(['close'])
const projects = useProjectsStore()

const groups = ref(null)
const picked = ref(null)
const working = ref(false)
const error = ref('')
const group = computed(() => groups.value?.find((g) => g.doc === picked.value) ?? groups.value?.[0] ?? null)

const blocked = computed(() =>
  !props.projectId
    ? t('history.noProject')
    : props.busy
      ? t('history.busy')
      : working.value
        ? t('history.working')
        : '',
)
const same = (v) => !!v.changes && !v.changes.added && !v.changes.removed && !v.changes.changed
const reasonOf = (v) =>
  blocked.value || (same(v) ? t('history.sameReason') : v.changes ? null : t('history.unreadable'))
const docName = (doc) => t(`history.doc.${doc.replace(/\.json$/, '')}`)
const full = (time) => new Date(time).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' })
// "today, 14:32", "yesterday, 09:10", else the date: the last ones are what is looked for.
function when(time) {
  const day = (x) => new Date(new Date(x).toDateString()).getTime()
  const ago = Math.round((day(Date.now()) - day(time)) / 86_400_000)
  if (ago > 1 || ago < 0) return full(time)
  const name = new Intl.RelativeTimeFormat(uiLocale(), { numeric: 'auto' }).format(-ago, 'day')
  return `${name}, ${new Date(time).toLocaleTimeString(uiLocale(), { timeStyle: 'short' })}`
}

async function load() {
  if (!props.projectId) return
  error.value = ''
  try {
    groups.value = await listVersions(props.projectId)
  } catch (err) {
    error.value = txError(err) || String(err)
  }
}

async function restore(g, version) {
  const ok = await confirmDialog({
    title: t('history.confirm.title'),
    message: t('history.confirm.message', {
      now: g.now ? tx(g.now) : 'none',
      then: tx(version.summary),
      when: full(version.time),
    }),
    confirmLabel: t('history.confirm.restore'),
    // What it replaces is backed up first.
    danger: false,
  })
  if (!ok) return
  working.value = true
  error.value = ''
  try {
    const reopened = await restoreVersion(props.projectId, version, {
      reopen: props.reopen,
      holdSaves: projects.holdSaves,
      endSwitch: projects.endSwitch,
    })
    if (reopened) emit('close')
    else await load()
  } catch (err) {
    error.value = txError(err) || String(err)
  } finally {
    working.value = false
  }
}

onMounted(load)
</script>

<template>
  <ModalShell :title="t('history.title')" width="580px" @close="emit('close')">
    <template v-if="groups?.length" #tabs>
      <button
        v-for="g in groups"
        :key="g.doc"
        class="modal-tab"
        :class="{ active: g === group }"
        :data-doc="g.doc"
        @click="picked = g.doc"
      >
        {{ docName(g.doc) }}
      </button>
    </template>
    <p v-if="error" class="ph-error" aria-live="polite">{{ error }}</p>
    <p v-if="!groups" class="ph-dim">{{ t('history.loading') }}</p>
    <p v-else-if="!groups.length" class="ph-dim">{{ t('history.none') }}</p>
    <template v-else>
      <p class="ph-intro">{{ t('history.intro') }}</p>
      <ul class="ph-list">
        <li class="ph-item ph-now">
          <span class="ph-when">{{ t('history.now') }}</span>
          <span>{{ group.now ? tx(group.now) : t('history.nothingNow') }}</span>
        </li>
        <li v-for="v in group.versions" :key="v.name" class="ph-item ph-version">
          <span class="ph-when" :title="full(v.time)">{{ when(v.time) }}</span>
          <span class="ph-what">
            {{ v.summary ? tx(v.summary) : t('history.unreadable') }}
            <small v-if="v.changes">{{ tx(changesText(v.changes)) }}</small>
          </span>
          <button class="btn ph-restore" :disabled="!!reasonOf(v)" :title="reasonOf(v)" @click="restore(group, v)">
            {{ t('history.restore') }}
          </button>
        </li>
      </ul>
      <p class="ph-note">{{ t('history.notAll') }}</p>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('history.close') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.ph-intro {
  margin: 0 0 10px;
  color: var(--text-dim);
  font-size: 12px;
  line-height: 1.45;
}
.ph-note {
  margin: 10px 0 0;
  color: var(--text-dim);
  font-size: 11px;
  line-height: 1.45;
}
.ph-dim {
  color: var(--text-dim);
}
.ph-error {
  color: var(--tone-bad);
}
.ph-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
}
.ph-item {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 6px 10px;
  font-size: 12px;
}
.ph-item + .ph-item {
  border-top: 1px solid var(--panel-border);
}
.ph-now {
  font-weight: 600;
  background: var(--hover-bg);
}
.ph-when {
  flex: 0 0 150px;
  display: inline-block;
}
.ph-when::first-letter {
  text-transform: uppercase;
}
.ph-what small {
  display: block;
  font-size: 11px;
  color: var(--text-dim);
}
.ph-restore {
  margin-left: auto;
  white-space: nowrap;
}
</style>
