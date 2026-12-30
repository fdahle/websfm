// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The Guide window (components/guide/GuideModal.vue). The articles themselves are the
// help's markdown (src/guide/).
export default {
  title: 'Guide',
  search: 'Search operations…',
  hero: {
    kicker: 'FROM PHOTOS TO PRODUCTS',
    title: 'What would you like to make?',
    text: 'Follow the complete reconstruction path, or jump straight to the step you are working on.',
    start: 'Start here',
  },
  noMatch: 'No operations match “{query}”.',
  // Before a setting's default value, under its section.
  default: 'Default:',
  notFound: 'No guide found for “{id}”.',
  // The box at the end of an article: the method behind the operation, and a link to
  // its section of the method description on GitHub.
  experts: 'For experts',
  expertsLink: 'The method in full, on GitHub ↗',
}
