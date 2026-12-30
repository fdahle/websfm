<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, ref, watch } from 'vue'
import ExperimentalBadge from '../../layout/ExperimentalBadge.vue'
import { useAssistant, maskKey, providerLabel } from '../../../composables/useAssistant.js'
import { PROVIDERS, providerConfigured } from '../../../core/assistant/providers/index.js'
import { t, tx } from '../../../composables/useI18n.js'

// Settings ▸ Assistant (composables/useAssistant.js): on/off first, then a row per
// provider, which wait for the switch (greyed out while it is off). A provider row opens
// to its key, its server (Other) and, where its models come from its API, the models the
// chat's picker offers; the model itself is chosen in the chat.
const assistant = useAssistant()
const aiOn = computed(() => assistant.enabled.value)
const aiOffReason = computed(() => t('assistant.settings.offReason'))
const configured = (p) => providerConfigured(p, { keys: assistant.keys.value, endpoint: assistant.endpoint.value })
// Open at first: a provider set up but with no model for the chat, or Anthropic when none is set up.
const openProviders = ref(
  new Set(
    PROVIDERS.some(configured)
      ? PROVIDERS.filter((p) => configured(p) && !p.models && !assistant.offered.value[p.id]?.length).map((p) => p.id)
      : [PROVIDERS[0].id],
  ),
)
function toggleProvider(p) {
  const next = new Set(openProviders.value)
  if (!next.delete(p.id)) next.add(p.id)
  openProviders.value = next
}
const keyDrafts = ref({})
const modelDrafts = ref({})
function saveAssistantKey(p) {
  if (!aiOn.value) return
  assistant.saveKey(p.id, keyDrafts.value[p.id])
  keyDrafts.value = { ...keyDrafts.value, [p.id]: '' }
}
function addAssistantModel(p) {
  if (!aiOn.value) return
  assistant.addModel(p.id, modelDrafts.value[p.id])
  modelDrafts.value = { ...modelDrafts.value, [p.id]: '' }
}
// A provider's state in its closed row.
function providerStatus(p) {
  const key = assistant.keys.value[p.id]
  if (p.custom && !assistant.endpoint.value) return t('assistant.settings.status.noServer')
  if (p.needsKey && !key) return t('assistant.settings.status.noKey')
  if (!p.models && !assistant.offered.value[p.id]?.length) return t('assistant.settings.status.noModel')
  if (p.custom) return t('assistant.settings.status.server', { url: assistant.endpoint.value })
  return t('assistant.settings.status.ready', { masked: maskKey(key) })
}
// The models of each open provider whose list comes from its API: asked while this tab is open.
watch(
  () => [aiOn.value, [...openProviders.value], assistant.keys.value, assistant.endpoint.value],
  ([on, ids]) => {
    if (!on) return
    for (const id of ids) if (!PROVIDERS.find((p) => p.id === id)?.models) assistant.loadModels(id)
  },
  { immediate: true },
)
const needsFor = (p) =>
  t(`assistant.settings.model.needs.${p.custom && !assistant.endpoint.value ? 'endpoint' : 'key'}`)
function modelListStatus(p) {
  const l = assistant.modelLists.value[p.id]
  if (l?.status === 'loading') return t('assistant.settings.model.loading')
  if (l?.status === 'error') return t('assistant.settings.model.listFailed', { error: tx(l.error) })
  if (l?.status === 'done') return t('assistant.settings.model.listed', { n: l.list.length })
  return needsFor(p)
}
function modelListReason(p) {
  if (!aiOn.value) return aiOffReason.value
  if (assistant.modelLists.value[p.id]?.status === 'loading') return t('assistant.settings.model.loading')
  if (!configured(p)) return needsFor(p)
  return ''
}
</script>

<template>
  <h3 class="group-head">{{ t('assistant.settings.group.assistant') }}<ExperimentalBadge id="assistant" /></h3>
  <div class="setting-row">
    <div class="setting-info">
      <span class="setting-label">{{ t('assistant.settings.enable.label') }}</span>
      <span class="setting-desc">{{ t('assistant.settings.enable.desc') }}</span>
    </div>
    <label class="switch">
      <input
        type="checkbox"
        :checked="aiOn"
        :aria-label="t('assistant.settings.enable.label')"
        @change="assistant.setEnabled($event.target.checked)"
      />
      <span class="slider"></span>
    </label>
  </div>

  <!-- Everything below waits for the switch: greyed out while the assistant is off. -->
  <h3 class="group-head">{{ t('assistant.settings.group.providers') }}</h3>
  <div class="setting-row setting-row-stacked" :class="{ dimmed: !aiOn }">
    <div class="setting-info">
      <span class="setting-desc">{{ t('assistant.settings.providers') }}</span>
    </div>
  </div>
  <div
    v-for="p in PROVIDERS"
    :key="p.id"
    class="setting-row setting-row-stacked provider-row"
    :class="{ dimmed: !aiOn }"
  >
    <div class="provider-head">
      <div class="setting-info">
        <span class="setting-label">{{ providerLabel(p) }}</span>
        <span class="setting-desc">{{ providerStatus(p) }}</span>
      </div>
      <button
        class="btn"
        :disabled="!aiOn"
        :aria-expanded="openProviders.has(p.id)"
        :title="aiOn ? null : aiOffReason"
        @click="toggleProvider(p)"
      >
        {{
          openProviders.has(p.id)
            ? t('assistant.settings.close')
            : configured(p)
              ? t('assistant.settings.edit')
              : t('assistant.settings.setUp')
        }}
      </button>
    </div>

    <template v-if="openProviders.has(p.id) && aiOn">
      <div v-if="p.custom" class="provider-field">
        <div class="setting-info">
          <label class="setting-label" :for="`settings-assistant-endpoint-${p.id}`">{{
            t('assistant.settings.endpoint.label')
          }}</label>
          <span class="setting-desc">{{ t('assistant.settings.endpoint.desc') }}</span>
        </div>
        <input
          :id="`settings-assistant-endpoint-${p.id}`"
          class="field-input wide"
          type="url"
          spellcheck="false"
          :value="assistant.endpoint.value"
          :placeholder="t('assistant.settings.endpoint.placeholder')"
          @change="assistant.setEndpoint($event.target.value)"
        />
      </div>

      <div class="provider-field">
        <div class="setting-info">
          <label class="setting-label" :for="`settings-assistant-key-${p.id}`">{{
            t('assistant.settings.key.label')
          }}</label>
          <span class="setting-desc">{{
            p.custom
              ? t('assistant.settings.key.descCustom')
              : t('assistant.settings.key.desc', { provider: p.label, site: p.keysSite })
          }}</span>
        </div>
        <div class="setting-actions wrap">
          <input
            :id="`settings-assistant-key-${p.id}`"
            v-model="keyDrafts[p.id]"
            class="field-input wide"
            type="password"
            autocomplete="off"
            spellcheck="false"
            :placeholder="
              assistant.keys.value[p.id]
                ? t('assistant.settings.key.saved', { masked: maskKey(assistant.keys.value[p.id]) })
                : p.keyPlaceholder
            "
            @keydown.enter="saveAssistantKey(p)"
          />
          <button
            class="btn"
            :disabled="!keyDrafts[p.id]?.trim()"
            :title="keyDrafts[p.id]?.trim() ? null : t('assistant.settings.key.saveNeedsKey')"
            @click="saveAssistantKey(p)"
          >
            {{ t('assistant.settings.key.save') }}
          </button>
          <button
            class="btn"
            :disabled="!assistant.keys.value[p.id]"
            :title="assistant.keys.value[p.id] ? null : t('assistant.settings.key.forgetNone')"
            @click="assistant.forgetKey(p.id)"
          >
            {{ t('assistant.settings.key.forget') }}
          </button>
          <a v-if="p.keysUrl" class="btn" :href="p.keysUrl" target="_blank" rel="noopener noreferrer">{{
            t('assistant.settings.key.create')
          }}</a>
        </div>
      </div>

      <div class="provider-field">
        <div class="setting-info">
          <span class="setting-label">{{ t('assistant.settings.model.label') }}</span>
          <span v-if="p.models" class="setting-desc">{{ t('assistant.settings.model.desc') }}</span>
          <span v-else class="setting-desc">{{
            p.custom
              ? t('assistant.settings.model.descListCustom')
              : t('assistant.settings.model.descList', { provider: p.label })
          }}</span>
        </div>
        <ul v-if="p.models" class="model-list setting-desc">
          <li v-for="m in p.models" :key="m.id">
            <strong>{{ m.label }}</strong>: {{ t(m.desc) }}
          </li>
        </ul>
        <template v-else>
          <ul v-if="assistant.offered.value[p.id]?.length" class="model-chips">
            <li v-for="m in assistant.offered.value[p.id]" :key="m" class="model-chip">
              <span>{{ m }}</span>
              <button
                class="chip-remove"
                :title="t('assistant.settings.model.remove', { model: m })"
                :aria-label="t('assistant.settings.model.remove', { model: m })"
                @click="assistant.removeModel(p.id, m)"
              >
                ×
              </button>
            </li>
          </ul>
          <span v-else class="setting-desc">{{ t('assistant.settings.model.none') }}</span>
          <div class="setting-actions wrap">
            <!-- Any model id: the list only offers what the API named. -->
            <input
              v-model="modelDrafts[p.id]"
              class="field-input wide"
              :list="`settings-assistant-models-${p.id}`"
              spellcheck="false"
              autocomplete="off"
              :aria-label="t('assistant.settings.model.placeholder')"
              :placeholder="t('assistant.settings.model.placeholder')"
              @keydown.enter="addAssistantModel(p)"
            />
            <datalist :id="`settings-assistant-models-${p.id}`">
              <option v-for="m in assistant.modelLists.value[p.id]?.list ?? []" :key="m.id" :value="m.id" />
            </datalist>
            <button
              class="btn"
              :disabled="!modelDrafts[p.id]?.trim()"
              :title="modelDrafts[p.id]?.trim() ? null : t('assistant.settings.model.addNeedsModel')"
              @click="addAssistantModel(p)"
            >
              {{ t('assistant.settings.model.add') }}
            </button>
            <button
              class="btn"
              :disabled="!!modelListReason(p)"
              :title="modelListReason(p) || t('assistant.settings.model.reloadTitle')"
              @click="assistant.loadModels(p.id, { force: true })"
            >
              {{ t('assistant.settings.model.reload') }}
            </button>
          </div>
          <span class="setting-desc">{{ modelListStatus(p) }}</span>
        </template>
      </div>

      <span v-if="p.privacyUrl" class="setting-desc">
        <I18nText k="assistant.settings.sent.privacy" :params="{ provider: p.label }">
          <template #privacy="{ text }">
            <a :href="p.privacyUrl" target="_blank" rel="noopener noreferrer">{{ text }}</a>
          </template>
        </I18nText>
      </span>
      <span v-else class="setting-desc">{{ t('assistant.settings.sent.customTerms') }}</span>
    </template>
  </div>

  <h3 class="group-head">{{ t('assistant.settings.group.sent') }}</h3>
  <div class="setting-row setting-row-stacked">
    <div class="setting-info">
      <span class="setting-desc">{{ t('assistant.settings.sent.intro') }}</span>
      <ul class="sent-list setting-desc">
        <li>{{ t('assistant.settings.sent.question') }}</li>
        <li>{{ t('assistant.settings.sent.log') }}</li>
        <li>{{ t('assistant.settings.sent.summary') }}</li>
        <li>{{ t('assistant.settings.sent.tables') }}</li>
        <li>{{ t('assistant.settings.sent.settings') }}</li>
        <li>{{ t('assistant.settings.sent.system') }}</li>
        <li>{{ t('assistant.settings.sent.help') }}</li>
      </ul>
      <span class="setting-desc">{{ t('assistant.settings.sent.never') }}</span>
    </div>
  </div>
</template>

<style scoped src="./settings.css"></style>
