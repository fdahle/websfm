<script setup>
// Project ▸ Check and Repair: the open project's files against what its documents say
// (core/projectCheck.js), and the repairs it offers (composables/useProjectCheck.js).
import { computed, onMounted, ref } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { t, tx, txError, fmtBytes } from '../../../composables/useI18n.js'
import { runProjectCheck, repairProject } from '../../../composables/useProjectCheck.js'

const props = defineProps({
  projectId: { type: String, default: null },
  busy: { type: Boolean, default: false },
  // Reads the depth index again after a repair changed it.
  reloadDepthIndex: { type: Function, default: null },
})
const emit = defineEmits(['close'])

const result = ref(null)
const working = ref('') // '', 'check' or 'repair'
const error = ref('')
const done = ref(null) // { repaired, bytes } after a repair

const fixable = computed(() => (result.value?.findings ?? []).filter((f) => f.fix))
const freed = computed(() => fixable.value.reduce((n, f) => n + f.bytes, 0))
const blocked = computed(() =>
  !props.projectId ? t('projectCheck.noProject') : props.busy ? t('projectCheck.busy') : '',
)

async function check() {
  if (!props.projectId) return
  working.value = 'check'
  error.value = ''
  try {
    result.value = await runProjectCheck(props.projectId)
  } catch (err) {
    error.value = txError(err) || String(err)
  } finally {
    working.value = ''
  }
}

async function repair() {
  working.value = 'repair'
  error.value = ''
  try {
    done.value = await repairProject(props.projectId, fixable.value, { onDepthIndex: props.reloadDepthIndex })
  } catch (err) {
    error.value = txError(err) || String(err)
  } finally {
    working.value = ''
  }
  await check()
}

onMounted(() => {
  if (!blocked.value) check()
})
</script>

<template>
  <ModalShell
    :title="t('projectCheck.title')"
    :subtitle="result ? t('projectCheck.checked', { files: result.files, size: fmtBytes(result.bytes) }) : undefined"
    width="560px"
    @close="emit('close')"
  >
    <p class="pc-intro">{{ t('projectCheck.intro') }}</p>
    <p v-if="working === 'check'" class="pc-dim">{{ t('projectCheck.checking') }}</p>
    <p v-else-if="error" class="pc-error" aria-live="polite">{{ error }}</p>
    <template v-else-if="result">
      <p v-if="done" class="pc-done">
        {{ t('projectCheck.repaired', { n: done.repaired, size: done.bytes ? fmtBytes(done.bytes) : 'none' }) }}
      </p>
      <p v-if="!result.findings.length" class="pc-ok">{{ t('projectCheck.allGood') }}</p>
      <ul v-else class="pc-list">
        <li v-for="(f, i) in result.findings" :key="i" class="pc-item" :class="f.level" :data-kind="f.kind">
          <span class="pc-level">{{ t(`projectCheck.level.${f.level}`) }}</span>
          <span class="pc-text">
            {{ tx(f.message) }}
            <span v-if="f.fix === 'remove' && f.bytes" class="pc-dim">
              {{ t('projectCheck.frees', { size: fmtBytes(f.bytes) }) }}</span
            >
          </span>
        </li>
      </ul>
    </template>

    <template #footer>
      <button class="btn" :disabled="!!working || !!blocked" :title="blocked || null" @click="check">
        {{ t('projectCheck.again') }}
      </button>
      <button
        class="btn btn-primary"
        :disabled="!!working || !!blocked || !fixable.length"
        :title="
          blocked ||
          (working ? t('projectCheck.repairing') : !fixable.length ? t('projectCheck.nothingToRepair') : null)
        "
        @click="repair"
      >
        {{ working === 'repair' ? t('projectCheck.repairing') : t('projectCheck.repair', { n: fixable.length }) }}
        <span v-if="freed && working !== 'repair'" class="pc-btn-size">{{ fmtBytes(freed) }}</span>
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.pc-intro {
  margin: 0 0 10px;
  color: var(--text-dim);
  font-size: 12px;
}
.pc-dim {
  color: var(--text-dim);
}
.pc-error {
  color: var(--tone-bad);
}
.pc-ok,
.pc-done {
  margin: 6px 0;
}
.pc-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.pc-item {
  display: flex;
  gap: 10px;
  align-items: baseline;
  padding: 6px 8px;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  font-size: 12px;
}
.pc-level {
  flex: 0 0 auto;
  min-width: 78px;
  font-weight: 600;
}
.pc-item.error .pc-level {
  color: var(--tone-bad);
}
.pc-item.warn .pc-level {
  color: var(--tone-warn);
}
.pc-item.info .pc-level {
  color: var(--text-dim);
}
.pc-btn-size {
  margin-left: 6px;
  opacity: 0.8;
}
</style>
