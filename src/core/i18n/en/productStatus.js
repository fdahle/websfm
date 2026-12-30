// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Why a cloud or a product is outdated (core/products/productSet.js outdatedReasons) and
// why a DEM's or orthophoto's frame is no longer the project's (stores/reconstruction/
// frames.js productFrameStatus). Lower case: they follow "Outdated: " and the frame banner.
export default {
  outdated: {
    sparseRemoved: 'the sparse model it was built on was removed',
    notMainSparse: 'it was built on "{name}", not the main sparse model',
    sparseChanged: 'the sparse model has changed since it was built',
    rebuilt: '"{name}" was rebuilt since',
    inputOutdated: 'it was built on "{name}", which is outdated',
  },
  frame: {
    sparse: 'the sparse model changed',
    georefGone: 'the georeference is no longer available',
    scaleSource: 'the scale source changed',
    georefRefit: 'the georeference was refitted',
    scaleRefit: 'the scale was refitted',
    crs: 'the CRS changed',
  },
  // The banner over a DEM or orthophoto whose frame is outdated (components/viewers/ProductViewer.vue).
  banner:
    'Outdated frame — {reason} since this {kind, select, ortho {orthophoto} other {DEM}} was built. It still shows ' +
    'the coordinates it was built in; rebuild it to use the current frame.',
}
