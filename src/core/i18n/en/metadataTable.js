// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Inspect ▸ Images ▸ Metadata table (components/controls/MetadataTable.vue).
export default {
  col: {
    name: 'Name',
    dimensions: 'Dimensions',
    camera: 'Camera',
    focal: 'Focal',
    aperture: 'Aperture',
    iso: 'ISO',
    gps: 'GPS',
    keypoints: 'Keypoints',
    size: 'Size',
  },
  reading: 'reading…',
  dimensionsValue: '{w, number} × {h, number}',
  focalValue: '{v, number, ::.#} mm',
  missing: 'missing',
  aperture: 'f/{v, number, ::.#}',
  number: '{n, number}',
  gpsValue: '{lat, number, ::.#####}, {lon, number, ::.#####}',
  error: 'error',
  // File sizes in binary units.
  bytes: '{v, number} B',
  kb: '{v, number, ::.#} KB',
  mb: '{v, number, ::.#} MB',
  empty: 'Drop images in the sidebar to inspect their metadata.',
}
