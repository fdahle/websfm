<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Project settings ▸ Project storage ▸ Check files: the open project's files against what
// its documents say (core/projectCheck.js), each thing found with the one button that puts
// it right (composables/useProjectCheck.js).
import { computed, ref } from 'vue'
import { t, tx, txError, fmtBytes } from '../../../composables/useI18n.js'
import { confirmDialog } from '../../../composables/useConfirmations.js'
import { runProjectCheck, repairProject } from '../../../composables/useProjectCheck.js'
import { checkRows } from '../../../core/projectCheck.js'

const props = defineProps({
  projectId: { type: String, required: true },
  busy: { type: Boolean, default: false },
  // Reads the depth index again after maps were taken out of it.
  reloadDepthIndex: { type: Function, default: null },
})
// `changed`: files were removed, so the sizes above are to be measured again.
const emit = defineEmits(['changed'])

const result = ref(null)
const working = ref('') // '', 'check' or a row's id
const error = ref('')
const done = ref('') // what the last button did
const rows = computed(() => (result.value ? checkRows(result.value) : []))
const blocked = computed(() =>
  working.value
    ? t(`projectCheck.${working.value === 'check' ? 'checking' : 'working'}`)
    : props.busy
      ? t('projectCheck.busy')
      : '',
)

async function look() {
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
function check() {
  done.value = ''
  return look()
}

async function act(row) {
  const n = row.findings.reduce((sum, f) => sum + f.paths.length, 0)
  const size = fmtBytes(row.bytes)
  if (
    row.action === 'remove' &&
    !(await confirmDialog({
      title: t('projectCheck.confirm.title'),
      message: t('projectCheck.confirm.message', { n, size }),
      confirmLabel: t('projectCheck.confirm.remove'),
    }))
  )
    return
  working.value = row.id
  error.value = ''
  try {
    await repairProject(props.projectId, row.findings, { onDepthIndex: props.reloadDepthIndex })
    done.value = row.action === 'remove' ? t('projectCheck.removed', { n, size }) : t('projectCheck.takenOut')
  } catch (err) {
    error.value = txError(err) || String(err)
    working.value = ''
    return
  }
  emit('changed')
  await look()
}
</script>

<template>
  <div class="files-check">
    <div class="fc-head">
      <div>
        <span>{{ t('projectCheck.label') }}</span>
        <small>{{ t('projectCheck.desc') }}</small>
      </div>
      <button class="btn" :disabled="!!blocked" :title="blocked || null" @click="check">
        {{ working === 'check' ? t('projectCheck.checking') : t('projectCheck.check') }}
      </button>
    </div>
    <div aria-live="polite">
      <p v-if="error" class="fc-error">{{ error }}</p>
      <p v-if="done" class="fc-note">{{ done }}</p>
      <p v-if="result && !rows.length && !error" class="fc-note">
        {{ t('projectCheck.allGood', { files: result.files }) }}
      </p>
      <ul v-if="rows.length" class="fc-list">
        <li v-for="row in rows" :key="row.id" class="fc-row" :class="row.level" :data-kind="row.id">
          <span class="fc-text">{{ tx(row.message) }}</span>
          <button v-if="row.action" class="btn" :disabled="!!blocked" :title="blocked || null" @click="act(row)">
            {{
              row.action === 'remove'
                ? t('projectCheck.remove', { size: fmtBytes(row.bytes) })
                : t('projectCheck.takeOut')
            }}
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.files-check {
  margin-top: 12px;
}
.fc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.fc-head span {
  display: block;
  font-size: 12px;
}
small {
  display: block;
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-dim);
}
.btn {
  white-space: nowrap;
}
.fc-note,
.fc-error {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 1.45;
}
.fc-error {
  color: var(--tone-bad);
}
.fc-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
}
.fc-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 7px 8px;
  border-left: 3px solid transparent;
}
.fc-row + .fc-row {
  border-top: 1px solid var(--panel-border);
}
.fc-row.error {
  border-left-color: var(--tone-bad);
}
.fc-row.warn {
  border-left-color: var(--tone-warn);
}
.fc-text {
  font-size: 11px;
  line-height: 1.45;
}
</style>
