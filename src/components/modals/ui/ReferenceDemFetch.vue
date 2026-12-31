<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Fetch a free reference DEM where the project has none of its own (Georeference ▸ Hold to a
// reference DEM, Co-register DEM): which one, and the button. `over()` gives the area
// (composables/useReferenceDemFetch.js); 'fetched' carries the imported raster's record.
import { computed, ref } from 'vue'
import SettingsField from './SettingsField.vue'
import { fetchReferenceDem, REFERENCE_DEM_SOURCES } from '../../../composables/useReferenceDemFetch.js'
import { useLog } from '../../../composables/useLog.js'
import { t, tx, txError } from '../../../composables/useI18n.js'

const props = defineProps({
  over: { type: Function, required: true },
  // Why nothing can be fetched here (a message or text), or null.
  blocked: { type: [String, Object], default: null },
})
const emit = defineEmits(['fetched'])
const busy = defineModel('busy', { type: Boolean, default: false })

const { log } = useLog()
const source = ref('copernicus')
const error = ref('')
const reason = computed(() => (busy.value ? t('referenceDem.wait') : props.blocked ? tx(props.blocked) : null))

async function run() {
  busy.value = true
  error.value = ''
  try {
    emit('fetched', await fetchReferenceDem(source.value, await props.over(), { onLog: log }))
  } catch (err) {
    error.value = txError(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <SettingsField :label="t('referenceDem.label')" label-for="reference-dem-source">
    <div class="fetch-row">
      <select id="reference-dem-source" v-model="source" class="field-select" :disabled="!!reason" :title="reason">
        <option v-for="s in REFERENCE_DEM_SOURCES" :key="s" :value="s">{{ t(`referenceDem.source.${s}`) }}</option>
      </select>
      <button class="btn" type="button" :disabled="!!reason" :title="reason" @click="run">
        {{ busy ? t('referenceDem.fetching') : t('referenceDem.fetch') }}
      </button>
    </div>
    <template #hint>{{ blocked ? tx(blocked) : t(`referenceDem.hint.${source}`) }}</template>
  </SettingsField>
  <p v-if="error" class="fetch-error" role="alert">{{ error }}</p>
</template>

<style scoped>
.fetch-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.fetch-error {
  margin: 0;
  font-size: 12px;
  color: var(--danger);
}
</style>
