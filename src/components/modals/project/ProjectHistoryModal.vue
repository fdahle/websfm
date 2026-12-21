<script setup>
// Other ▸ Earlier Versions: the versions of the project's small documents (GCPs, scale
// bars, sensors …) kept as they were saved, and putting one back
// (composables/useDocumentHistory.js, core/documentHistory.js).
import { computed, onMounted, ref } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { t, tx, txError, uiLocale } from '../../../composables/useI18n.js'
import { confirmDialog } from '../../../composables/useConfirmations.js'
import { listVersions, restoreVersion } from '../../../composables/useDocumentHistory.js'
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
const working = ref(false)
const error = ref('')

const blocked = computed(() =>
  !props.projectId
    ? t('history.noProject')
    : props.busy
      ? t('history.busy')
      : working.value
        ? t('history.working')
        : '',
)
const docKey = (doc) => doc.replace(/\.json$/, '')
const when = (time) => new Date(time).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' })

async function load() {
  if (!props.projectId) return
  error.value = ''
  try {
    groups.value = await listVersions(props.projectId)
  } catch (err) {
    error.value = txError(err) || String(err)
  }
}

async function restore(group, version) {
  const ok = await confirmDialog({
    title: t('history.confirm.title'),
    message: t('history.confirm.message', { doc: t(`history.doc.${docKey(group.doc)}`), when: when(version.time) }),
    confirmLabel: t('history.confirm.restore'),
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
  <ModalShell :title="t('history.title')" width="560px" @close="emit('close')">
    <p class="ph-intro">{{ t('history.intro') }}</p>
    <p v-if="error" class="ph-error" aria-live="polite">{{ error }}</p>
    <p v-if="!groups" class="ph-dim">{{ t('history.loading') }}</p>
    <p v-else-if="!groups.length" class="ph-dim">{{ t('history.none') }}</p>
    <section v-for="g in groups ?? []" :key="g.doc" class="ph-group" :data-doc="g.doc">
      <h4 class="ph-doc">{{ t(`history.doc.${docKey(g.doc)}`) }}</h4>
      <ul class="ph-list">
        <li v-for="v in g.versions" :key="v.name" class="ph-item">
          <span class="ph-when">{{ when(v.time) }}</span>
          <span class="ph-dim">{{ v.summary ? tx(v.summary) : '' }}</span>
          <button class="btn ph-restore" :disabled="!!blocked" :title="blocked || null" @click="restore(g, v)">
            {{ t('history.restore') }}
          </button>
        </li>
      </ul>
    </section>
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
}
.ph-dim {
  color: var(--text-dim);
}
.ph-error {
  color: var(--tone-bad);
}
.ph-group {
  margin-bottom: 10px;
}
.ph-doc {
  margin: 0 0 4px;
  font-size: 12px;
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
  gap: 10px;
  align-items: center;
  padding: 4px 8px;
  font-size: 12px;
}
.ph-item + .ph-item {
  border-top: 1px solid var(--panel-border);
}
.ph-when {
  min-width: 150px;
}
.ph-restore {
  margin-left: auto;
}
</style>
