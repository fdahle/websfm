// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The model download prompt (components/modals/app/ModelDownloadModal.vue): opened the first
// time a learned method needs model weights this browser has not cached.
export default {
  title: 'Download model files',
  // Sizes: whole megabytes from 100 MB, one decimal below.
  mbWhole: '{v, number, ::.} MB',
  mbOne: '{v, number, ::.0} MB',
  intro:
    'This feature runs a learned neural-network model in your browser. The model weights are ' +
    '{download, select, yes {downloaded ({size}) and } other {}}cached locally, once — no images ever leave your machine.',
  license: 'License:',
  received: '✓ File received',
  byo: 'These weights carry a non-commercial license, so WebSfM does not ship them. If your use qualifies, get the file yourself — once per browser:',
  byoTerms:
    'The license of these weights binds whoever passes them on to its terms, so WebSfM does not ship them. Read the license, then get the file yourself — once per browser:',
  stepDownload: '<link>Download {file}</link> from its publisher.',
  choose: 'Choose the file…',
  orDrop: 'or drop it here.',
  progress: 'Downloading… {v, number, ::percent}',
  download: 'Download ({size})',
  needsFile: 'Provide the file above first',
  waiting: 'Waiting for the file…',
  waitingTitle: 'Choose the file above (or drop it on its row): the dialog goes on by itself once it is read',
  downloading: 'Downloading…',
  downloadingTitle: 'The model is downloading',
  // A model's name where the UI lists it (core/models/registry.js modelLabel), by its id.
  model: {
    superpoint: 'SuperPoint feature detector',
    lightglue: 'LightGlue matcher (for SuperPoint)',
    disk: 'DISK feature detector',
    lightglue_disk: 'LightGlue matcher (for DISK)',
    aliked: 'ALIKED feature detector',
    lightglue_aliked: 'LightGlue matcher (for ALIKED)',
    lightglue_sift: 'LightGlue matcher (for SIFT)',
    flexglue_descriptor: 'FlexGlue image features (DINOv3)',
    flexglue_matcher: 'FlexGlue matcher (Full)',
    flexglue_matcher_fast: 'FlexGlue matcher (Fast)',
    sam2_encoder: 'SAM2 image encoder',
    sam2_decoder: 'SAM2 mask decoder',
    ppocr_det: 'PP-OCR text detector',
    ppocr_rec_en: 'PP-OCR text recogniser (English)',
  },
}
