<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Import ▸ Interoperability ▸ Metashape: the calibration, camera poses and markers of
// one chunk of a Metashape XML export or project (core/io/metashapeXml.js), placed in
// the project's coordinate system (composables/metashapeImport.js). Each part goes
// through the importer it would take as a file of its own: Import ▸ Calibration,
// Camera Poses and GCPs. A project (.psz, .psx) adds its tie points as keypoints,
// matches and a sparse model, and its mesh (core/io/metashapeProject.js).
import { computed, reactive, ref, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { planMetashapeImport } from '../../../composables/metashapeImport.js'
import { scaleSensorTo } from '../../../core/io/metashapeXml.js'
import { planSensorImport } from '../../../core/io/sensor.js'
import { makeNameResolver } from '../../../core/io/nameMatch.js'
import { isVerticalDatum } from '../../../core/verticalDatum.js'
import { msg } from '../../../core/i18n/msg.js'
import { t, tx, txError } from '../../../composables/useI18n.js'

const props = defineProps({
  data: { type: Object, required: true }, // { fileName, doc, project? } (composables/metashapeProjectFiles.js)
  projectCrs: { type: String, required: true },
  sensors: { type: Array, default: () => [] },
  images: { type: Array, default: () => [] },
  existingGcps: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'import'])

const chunks = computed(() => props.data.doc.chunks)
const chunkIndex = ref(
  Math.max(
    0,
    chunks.value.findIndex((c) => c.enabled),
  ),
)
const chunk = computed(() => chunks.value[chunkIndex.value])
const plan = ref(null)
const failed = ref(null)
const options = reactive({
  calibration: true,
  poses: true,
  gcps: true,
  scaleBars: true,
  features: true,
  verify: false,
  model: true,
  mesh: true,
})
// A project's tie points and mesh, for the chosen chunk.
const assets = computed(() => props.data.project?.chunks?.[chunkIndex.value] ?? null)
const isProject = computed(() => !!props.data.project)

watch(
  [chunk, () => props.projectCrs],
  async ([c, crs]) => {
    plan.value = null
    failed.value = null
    try {
      const p = await planMetashapeImport(c, crs)
      if (c === chunk.value) plan.value = p
    } catch (err) {
      failed.value = txError(err)
    }
  },
  { immediate: true },
)

// Each calibration at the size of its photos here: Metashape may have run on other
// copies of them (a pixel focal is taken as it stands, so it has to fit).
const sized = computed(() => {
  const resolve = makeNameResolver(props.images)
  const byId = new Map(props.images.map((im) => [im.id, im]))
  const sensors = [],
    notes = []
  for (const s of plan.value?.sensors ?? []) {
    const photo = s.images.map((n) => byId.get(resolve(n))).find((im) => im?.meta?.width > 0)
    const w = photo?.meta.width,
      h = photo?.meta.height
    const scaled = photo ? scaleSensorTo(s, w, h) : s
    const size = { label: s.label, w0: s.width, h0: s.height, w, h }
    if (!scaled) notes.push(t('metashape.sizeNote.cropped', size))
    else {
      if (scaled !== s) notes.push(t('metashape.sizeNote.scaled', size))
      sensors.push(scaled)
    }
  }
  return { sensors, notes }
})
const sensorPlan = computed(() => planSensorImport(sized.value.sensors, props.sensors, props.images))
// Metashape names a camera by its photo, usually without the extension: each pose and
// mark takes the name of the project photo it resolves to, so it joins that photo's
// pose instead of standing beside it. Poses of photos not in the project stay behind.
const projectName = computed(() => {
  const resolve = makeNameResolver(props.images)
  const nameOf = new Map(props.images.map((im) => [im.id, im.name]))
  return (name) => nameOf.get(resolve(name)) ?? null
})
const poses = computed(() =>
  (plan.value?.poses ?? []).flatMap((p) => {
    const name = projectName.value(p.imageName)
    return name ? [{ ...p, imageName: name }] : []
  }),
)
const gcps = computed(() =>
  (plan.value?.gcps ?? []).map((g) => ({
    ...g,
    observations: g.observations.map((o) => ({ ...o, imageName: projectName.value(o.imageName) ?? o.imageName })),
  })),
)
// Scale bars whose endpoints are markers (imported with the GCPs, or already here) or
// photos of this project.
const scaleBars = computed(() =>
  (plan.value?.scaleBars ?? []).flatMap((sb) => {
    const end = (e) => (e.kind === 'camera' ? { ...e, name: projectName.value(e.name) } : e)
    const a = end(sb.a),
      b = end(sb.b)
    return a.name && b.name ? [{ ...sb, a, b }] : []
  }),
)
const joining = computed(() => {
  const names = new Set(props.existingGcps.map((g) => g.name))
  return (plan.value?.gcps ?? []).filter((g) => names.has(g.name)).length
})
const sensorSummary = computed(() => {
  const updated = sensorPlan.value.filter((o) => o.target).length
  const created = sensorPlan.value.length - updated
  return [updated && t('metashape.updates', { n: updated }), created && t('metashape.created', { n: created })]
    .filter(Boolean)
    .join(', ')
})
// The tie points of photos in this project.
const tie = computed(() => {
  const t = assets.value?.tiePoints
  if (!t) return null
  const inProject = new Set(t.keypoints.map((k) => k.label).filter((l) => projectName.value(l)))
  const pairs = t.pairs.filter((p) => inProject.has(p.a) && inProject.has(p.b))
  const cameras = t.model.images.filter((im) => projectName.value(im.name)).length
  return { t, photos: inProject.size, pairs, cameras }
})
// What the project holds that WebSfM does not read, and how to bring it in instead.
const unread = computed(() => {
  const h = assets.value?.has ?? {}
  return [
    h.denseCloud && msg('metashape.unread.dense'),
    h.elevation && msg('metashape.unread.dem'),
    h.orthomosaic && msg('metashape.unread.ortho'),
    h.depthMaps && msg('metashape.unread.depth'),
  ].filter(Boolean)
})
const crsLabel = computed(() =>
  chunk.value.crs.local ? t('metashape.crs.local') : (chunk.value.crs.epsg ?? t('metashape.crs.unnamed')),
)
// A vertical datum's name, in the user's language.
const datumText = (id) => t(`gcps.datum.${(isVerticalDatum(id) ? id : 'unknown').replace(':', '')}`)
// Why an option is greyed (its tooltip), or null.
const why = (part) => (has.value[part] ? null : t(`metashape.reason.${part}`))
const has = computed(() => ({
  calibration: sized.value.sensors.length > 0,
  poses: poses.value.length > 0,
  gcps: !!plan.value?.gcps.length,
  scaleBars: scaleBars.value.length > 0,
  features: (tie.value?.photos ?? 0) > 0,
  model: (tie.value?.cameras ?? 0) >= 2 && (tie.value?.t.counts.points ?? 0) > 0,
  mesh: !!assets.value?.mesh,
}))
const canImport = computed(
  () =>
    !!plan.value &&
    ((options.calibration && has.value.calibration) ||
      (options.poses && has.value.poses) ||
      (options.gcps && has.value.gcps) ||
      (options.scaleBars && has.value.scaleBars) ||
      (options.features && has.value.features) ||
      (options.model && has.value.model) ||
      (options.mesh && has.value.mesh)),
)
const importReason = computed(() =>
  canImport.value ? null : !plan.value ? t('metashape.reason.reading') : t('metashape.reason.choose'),
)

function doImport() {
  if (!canImport.value) return
  emit('import', {
    sensorItems:
      options.calibration && has.value.calibration
        ? sensorPlan.value.map((o, i) => ({ sensor: sized.value.sensors[i], targetId: o.target, imageIds: o.imageIds }))
        : [],
    poses: options.poses ? poses.value : [],
    gcps: options.gcps ? gcps.value : [],
    scaleBars: options.scaleBars ? scaleBars.value : [],
    crs: props.projectCrs,
    verticalDatum: chunk.value.crs.verticalDatum,
    project: isProject.value
      ? {
          features:
            options.features && has.value.features
              ? { keypoints: tie.value.t.keypoints, pairs: tie.value.pairs, verify: options.verify }
              : null,
          model: options.model && has.value.model ? tie.value.t.model : null,
          mesh: options.mesh && has.value.mesh ? assets.value.mesh : null,
        }
      : null,
  })
}
</script>

<template>
  <ModalShell :title="t('metashape.title')" @close="emit('close')">
    <div class="source-head">
      <div>
        <strong>{{ isProject ? t('metashape.kind.project') : t('metashape.kind.xml') }}</strong><span>{{
          data.fileName
        }}</span>
      </div>
      <span>{{ crsLabel }}</span>
    </div>

    <div v-if="chunks.length > 1" class="field">
      <label for="ms-chunk">{{ t('metashape.chunk') }}</label>
      <select id="ms-chunk" v-model="chunkIndex" class="field-select">
        <option v-for="(c, i) in chunks" :key="i" :value="i">
          {{ t('metashape.chunkOption', { label: c.label, n: c.cameras.length }) }}
        </option>
      </select>
    </div>

    <div v-if="failed" class="notice error">{{ failed }}</div>
    <div v-else-if="!plan" class="notice">{{ t('metashape.reading', { name: chunk.label }) }}</div>
    <template v-else>
      <div class="stats">
        <div>
          <strong>{{ plan.counts.aligned }}</strong><span>{{
            t('metashape.stat.aligned', { n: plan.counts.cameras })
          }}</span>
        </div>
        <div>
          <strong>{{ plan.counts.sensors }}</strong><span>{{
            t('metashape.stat.sensors', { n: plan.counts.sensors })
          }}</span>
        </div>
        <div>
          <strong>{{ plan.counts.markers }}</strong><span>{{
            t('metashape.stat.markers', { n: plan.counts.markers, marks: plan.counts.marks })
          }}</span>
        </div>
      </div>

      <fieldset>
        <legend>{{ t('metashape.importLegend') }}</legend>
        <label :title="why('calibration')" :class="{ disabled: !has.calibration }"
          ><input
            v-model="options.calibration"
            type="checkbox"
            :disabled="!has.calibration"
            :title="why('calibration')"
          />
          {{ t('metashape.calibration') }}
          <span v-if="has.calibration" class="muted">— {{ sensorSummary }}</span></label
        >
        <label :title="why('poses')" :class="{ disabled: !has.poses }"
          ><input v-model="options.poses" type="checkbox" :disabled="!has.poses" :title="why('poses')" />
          {{ t('metashape.poses') }}
          <span v-if="has.poses" class="muted">{{
            t('metashape.posesDetail', { n: poses.length, crs: projectCrs })
          }}</span><span v-else-if="plan.poses.length" class="muted">{{ t('metashape.posesNone') }}</span></label
        >
        <label :title="why('gcps')" :class="{ disabled: !has.gcps }"
          ><input v-model="options.gcps" type="checkbox" :disabled="!has.gcps" :title="why('gcps')" />
          {{ t('metashape.gcps') }}
          <span v-if="has.gcps" class="muted">{{
            t('metashape.gcpsDetail', {
              n: plan.gcps.length,
              joining,
              hasDatum: chunk.crs.local ? 'no' : 'yes',
              datum: datumText(chunk.crs.verticalDatum),
            })
          }}</span></label
        >
        <label :title="why('scaleBars')" v-if="plan.scaleBars.length" :class="{ disabled: !has.scaleBars }"
          ><input v-model="options.scaleBars" type="checkbox" :disabled="!has.scaleBars" :title="why('scaleBars')" />
          {{ t('metashape.scaleBars') }}
          <span v-if="has.scaleBars" class="muted">{{
            t('metashape.scaleBarsDetail', { n: scaleBars.length, checks: scaleBars.filter((b) => !b.enabled).length })
          }}</span><span v-else class="muted">{{ t('metashape.scaleBarsNone') }}</span></label
        >
      </fieldset>
      <fieldset v-if="isProject">
        <legend>{{ t('metashape.fromProject') }}</legend>
        <label :title="why('features')" :class="{ disabled: !has.features }"
          ><input v-model="options.features" type="checkbox" :disabled="!has.features" :title="why('features')" />
          {{ t('metashape.features') }}
          <span v-if="has.features" class="muted">{{
            t('metashape.featuresDetail', { photos: tie.photos, pairs: tie.pairs.length })
          }}</span></label
        >
        <label v-if="options.features && has.features" class="indent"
          ><input v-model="options.verify" type="checkbox" /> {{ t('metashape.verify') }}</label
        >
        <label :title="why('model')" :class="{ disabled: !has.model }"
          ><input v-model="options.model" type="checkbox" :disabled="!has.model" :title="why('model')" />
          {{ t('metashape.model') }}
          <span v-if="tie" class="muted">{{
            t('metashape.modelDetail', { cameras: tie.cameras, points: tie.t.counts.points })
          }}</span></label
        >
        <label :title="why('mesh')" :class="{ disabled: !has.mesh }"
          ><input v-model="options.mesh" type="checkbox" :disabled="!has.mesh" :title="why('mesh')" />
          {{ t('metashape.mesh') }}
          <span v-if="has.mesh" class="muted">{{ t('metashape.meshDetail', { n: assets.mesh.count }) }}</span></label
        >
      </fieldset>
      <p v-if="isProject && unread.length" class="hint">{{ t('metashape.notRead', { items: unread }) }}</p>
      <p v-if="!isProject" class="hint">
        {{ t('metashape.xmlHint') }}
      </p>
      <ul v-if="plan.warnings.length || sized.notes.length || data.project?.notes?.length" class="warnings">
        <li v-for="(w, i) in [...sized.notes, ...plan.warnings, ...(data.project?.notes ?? [])]" :key="i">
          {{ tx(w) }}
        </li>
      </ul>
    </template>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!canImport" :title="importReason" @click="doImport">
        {{ t('metashape.import') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.source-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 14px;
}
.source-head div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.source-head span,
.hint,
.muted {
  color: var(--text-dim);
  font-size: 12px;
}
.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-bottom: 14px;
}
.stats div {
  display: flex;
  flex-direction: column;
  padding: 8px 10px;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
}
.stats span {
  color: var(--text-dim);
  font-size: 12px;
}
fieldset {
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
label.disabled {
  opacity: 0.55;
}
.indent {
  margin-left: 23px;
}
.warnings {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--warn, #d9a441);
}
.field {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}
</style>
