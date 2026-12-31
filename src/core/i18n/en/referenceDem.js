// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Fetching a free reference DEM (components/modals/ui/ReferenceDemFetch.vue).
export default {
  label: 'Or fetch one',
  source: {
    copernicus: 'Copernicus DEM (30 m, all land)',
    gem15Dsm: 'GEM-15 surface (15 m, experimental)',
    gem15Dtm: 'GEM-15 terrain (15 m, experimental)',
  },
  hint: {
    copernicus: 'The free global surface model made from TanDEM-X radar, 2011–2015.',
    gem15Dsm:
      'Google’s newer surface model, with roofs and trees, mostly 2022–2024. Not everywhere: Russia, China, ' +
      'Mongolia, Greenland and Antarctica are missing.',
    gem15Dtm:
      'Google’s bare ground without roofs and trees, for open terrain, mostly 2022–2024. Not everywhere: Russia, ' +
      'China, Mongolia, Greenland and Antarctica are missing.',
  },
  fetch: 'Fetch',
  fetching: 'Fetching…',
  wait: 'Wait for the reference DEM to arrive',
}
