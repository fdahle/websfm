<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Export DEM / Export Orthophoto ▸ the Options step's fields: no-data, compression, the
// alpha band, web map tiles and JPEG quality, as the format and grid allow them
// (exportRaster.js). ExportModal.vue holds the settings and the step around them.
import SettingsField from '../ui/SettingsField.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { EXPORT_DEFAULTS } from '../../../core/defaults.user.js'
import { t } from '../../../composables/useI18n.js'
import { rasterAssetFile } from '../../../core/products/stacItem.js'

defineProps({
  kind: { type: String, required: true },
  // useExportRaster's object (exportRaster.js).
  raster: { type: Object, required: true },
})
const settings = defineModel('settings', { type: Object, required: true })
</script>

<template>
  <template v-if="kind === 'dem'">
    <!-- The hillshade PNG is a rendered preview, the support layer a percentage: no elevation cells to flag. -->
    <SettingsField
      v-if="settings.format !== 'png' && settings.format !== 'support' && !raster.regriddedTiff"
      :label="t('export.raster.nodata')"
      label-for="nodata"
      :hint="t('export.raster.nodataHint')"
    >
      <input id="nodata" v-model.number="settings.nodata" type="number" step="any" class="field-input" />
    </SettingsField>
    <SettingsField
      v-if="(raster.isTiff || settings.format === 'support') && !raster.regriddedTiff"
      :label="t('export.raster.compression')"
      label-for="comp"
    >
      <select id="comp" v-model="settings.compression" class="field-input field-select">
        <option value="none">{{ t('export.raster.none') }}</option>
        <option value="deflate">{{ t('export.raster.deflate') }}</option>
      </select>
    </SettingsField>
  </template>

  <template v-else-if="kind === 'ortho'">
    <!-- The COG export is the stored file itself, always DEFLATE. -->
    <SettingsField
      v-if="raster.isTiff"
      label-for="ocomp"
      :hint="raster.orthoJpegTiff ? t('export.raster.jpegTiffHint') : ''"
    >
      <template #label
        ><FieldHelp op="orthophoto" param="tiffCompression">{{ t('export.raster.compression') }}</FieldHelp></template
      >
      <select id="ocomp" v-model="settings.compression" class="field-input field-select">
        <option v-if="!raster.isCog && !raster.regriddedTiff" value="none">{{ t('export.raster.none') }}</option>
        <option value="deflate">{{ t('export.raster.deflate') }}</option>
        <option value="jpeg">{{ t('export.raster.jpegLossy') }}</option>
      </select>
    </SettingsField>
    <!-- Empty pixels: an alpha band, or (unticked, and in a JPEG) a NODATA value. -->
    <label v-if="raster.orthoAlphaApplies" class="checkbox-row">
      <input type="checkbox" v-model="settings.orthoAlpha" class="checkbox" />
      <FieldHelp op="orthophoto" param="orthoAlpha">{{ t('export.raster.alpha') }}</FieldHelp>
    </label>
    <SettingsField v-if="raster.orthoNodataApplies" label-for="onodata">
      <template #label
        ><FieldHelp
          op="orthophoto"
          param="orthoNodata"
          :value="settings.orthoNodata"
          :default-value="EXPORT_DEFAULTS.orthoNodata"
          >{{ t('export.raster.nodata') }}</FieldHelp
        ></template
      >
      <input
        id="onodata"
        v-model.number="settings.orthoNodata"
        type="number"
        min="0"
        max="255"
        step="1"
        class="field-input"
      />
    </SettingsField>
    <SettingsField v-if="raster.isWebTiles" label-for="tfmt">
      <template #label
        ><FieldHelp op="orthophoto" param="tileFormat">{{ t('export.raster.tileFormat') }}</FieldHelp></template
      >
      <select id="tfmt" v-model="settings.tileFormat" class="field-input field-select">
        <option value="png">{{ t('export.raster.tilePng') }}</option>
        <option value="jpeg">{{ t('export.raster.tileJpeg') }}</option>
        <option value="webp">{{ t('export.raster.tileWebp') }}</option>
      </select>
    </SettingsField>
    <SettingsField
      v-if="settings.format === 'jpeg' || raster.orthoJpegTiff || (raster.isWebTiles && settings.tileFormat !== 'png')"
      :label="
        t(raster.isWebTiles ? 'export.raster.tileQuality' : 'export.raster.jpegQuality', { q: settings.jpegQuality })
      "
      label-for="jq"
    >
      <input
        id="jq"
        v-model.number="settings.jpegQuality"
        type="range"
        min="0.1"
        max="1"
        step="0.05"
        class="field-input range"
      />
    </SettingsField>
  </template>
  <!-- A catalogue record beside a one-file export (core/products/stacItem.js). -->
  <label v-if="rasterAssetFile(kind, settings.format)" class="checkbox-row">
    <input v-model="settings.stac" type="checkbox" class="checkbox" />
    <FieldHelp op="orthophoto" param="stac">{{ t('export.raster.stac') }}</FieldHelp>
  </label>
</template>

<style scoped>
.field-input.range {
  width: 100%;
  padding: 0;
}
</style>
