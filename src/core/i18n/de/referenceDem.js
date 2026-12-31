// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  label: 'Oder eines laden',
  source: {
    copernicus: 'Copernicus-DEM (30 m, alle Landflächen)',
    gem15Dsm: 'GEM-15 Oberfläche (15 m, experimentell)',
    gem15Dtm: 'GEM-15 Gelände (15 m, experimentell)',
  },
  hint: {
    copernicus: 'Das freie globale Oberflächenmodell aus TanDEM-X-Radardaten, 2011–2015.',
    gem15Dsm:
      'Googles neueres Oberflächenmodell mit Dächern und Bäumen, meist 2022–2024. Nicht überall: Russland, China, ' +
      'die Mongolei, Grönland und die Antarktis fehlen.',
    gem15Dtm:
      'Googles nackter Boden ohne Dächer und Bäume, für offenes Gelände, meist 2022–2024. Nicht überall: Russland, ' +
      'China, die Mongolei, Grönland und die Antarktis fehlen.',
  },
  fetch: 'Laden',
  fetching: 'Wird geladen…',
  wait: 'Warten Sie, bis das Referenz-DEM da ist',
}
