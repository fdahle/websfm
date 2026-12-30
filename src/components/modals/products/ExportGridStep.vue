<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Export DEM / Export Orthophoto ▸ Grid: the file on another grid (another CRS, another
// cell size, whole cells, another height datum), resampled block by block in the export
// worker. The rules are exportRaster.js's; ExportModal.vue holds the settings.
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import CrsPicker from '../../controls/CrsPicker.vue'
import { EXPORT_DEFAULTS } from '../../../core/defaults.user.js'
import { t } from '../../../composables/useI18n.js'
import { HEIGHT_DATUMS, datumName } from './exportRaster.js'

defineProps({
  step: { type: Number, required: true },
  kind: { type: String, required: true },
  // useExportRaster's object (exportRaster.js).
  raster: { type: Object, required: true },
  rasterCrs: { type: String, default: '' },
  rasterGrid: { type: Object, default: null },
  verticalDatum: { type: String, default: '' },
  // The Cell size field holds no number in range.
  cellBad: { type: Boolean, default: false },
})
const settings = defineModel('settings', { type: Object, required: true })
// The CRS a reprojected copy is written in (raster.outputCrs, which the parent binds).
const outputCrs = defineModel('outputCrs', { type: String, required: true })
</script>

<template>
  <SettingsStep :step="step" :title="t('export.step.grid')" :effect="raster.gridEffect">
    <SettingsField label-for="rcrs" :hint="t(rasterCrs ? 'export.raster.crsHint' : 'export.raster.localHint')">
      <template #label
        ><FieldHelp :op="raster.rasterOp" param="rasterCrs">{{ t('export.raster.crs') }}</FieldHelp></template
      >
      <select id="rcrs" v-model="settings.rasterCrs" class="field-input field-select">
        <option value="product">
          {{ t('export.raster.asBuilt', { crs: rasterCrs || t('export.raster.localFrame') }) }}
        </option>
        <option value="other" :disabled="!rasterCrs" :title="rasterCrs ? null : t('export.raster.localHint')">
          {{ t('export.raster.anotherCrs') }}
        </option>
      </select>
    </SettingsField>
    <div v-if="rasterCrs && settings.rasterCrs === 'other'" class="field">
      <CrsPicker v-model="outputCrs" />
    </div>
    <SettingsField v-if="kind === 'dem'" label-for="rdatum" :hint="raster.datumBlocked || t('export.raster.datumHint')">
      <template #label
        ><FieldHelp op="dem" param="heightDatum">{{ t('export.raster.heightDatum') }}</FieldHelp></template
      >
      <select
        id="rdatum"
        v-model="settings.heightDatum"
        :disabled="!!raster.datumBlocked"
        :title="raster.datumBlocked || null"
        class="field-input field-select"
      >
        <option value="product">{{ t('export.raster.asBuilt', { crs: datumName(verticalDatum) }) }}</option>
        <template v-if="!raster.datumBlocked">
          <option v-for="d in HEIGHT_DATUMS.filter((x) => x !== verticalDatum)" :key="d" :value="d">
            {{ datumName(d) }}
          </option>
        </template>
      </select>
    </SettingsField>
    <SettingsField
      label-for="rcell"
      :hint="
        raster.gridProblem ||
        (raster.reprojecting
          ? t('export.raster.cellHintReprojected', { crs: raster.outputCrs })
          : rasterGrid
            ? t('export.raster.cellHint', { cell: rasterGrid.gsd, unit: rasterGrid.unit })
            : '')
      "
    >
      <template #label
        ><FieldHelp
          :op="raster.rasterOp"
          param="cellSize"
          :value="settings.cellSize"
          :default-value="EXPORT_DEFAULTS.cellSize"
          >{{ t('export.raster.cellSize') }}</FieldHelp
        ></template
      >
      <input
        id="rcell"
        v-model.number="settings.cellSize"
        type="number"
        min="0"
        step="any"
        :aria-invalid="cellBad || !!raster.gridProblem || null"
        class="field-input"
      />
    </SettingsField>
    <label class="checkbox-row">
      <input type="checkbox" v-model="settings.snapGrid" class="checkbox" />
      <FieldHelp :op="raster.rasterOp" param="snapGrid">{{ t('export.raster.snapGrid') }}</FieldHelp>
    </label>
    <SettingsField
      v-if="raster.regridding"
      label-for="rresamp"
      :hint="t(kind === 'dem' ? 'export.raster.resamplingDem' : 'export.raster.resamplingOrtho')"
    >
      <template #label
        ><FieldHelp :op="raster.rasterOp" param="resampling">{{ t('export.raster.resampling') }}</FieldHelp></template
      >
      <select id="rresamp" v-model="settings.resampling" class="field-input field-select">
        <option value="bilinear">{{ t('export.raster.bilinear') }}</option>
        <option value="nearest">{{ t('export.raster.nearest') }}</option>
      </select>
    </SettingsField>
    <p v-if="raster.regriddedTiff && !raster.orthoJpegTiff" class="field-hint">
      {{ t(kind === 'dem' ? 'export.raster.regriddedDem' : 'export.raster.regriddedOrtho') }}
    </p>
  </SettingsStep>
</template>
