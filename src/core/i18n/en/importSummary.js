// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The card that sums up a batch of imported photos (layout/ImportSummaryCard.vue).
export default {
  title: '{n, plural, one {# photo imported} other {# photos imported}}',
  cameras: '{name}{more, plural, =0 {} one { and # more camera} other { and # more cameras}}',
  noCamera: 'No camera named in the photos',
  sameDay: '{from, date, medium}, {from, time, short}–{to, time, short}',
  days: '{from, date, medium} – {to, date, medium}',
  sessions: '{n, plural, one {# session} other {# sessions}}',
  gb: '{n, number, ::.0} GB',
  mb: '{n, number, ::.0} MB',
  noGps: 'No GPS positions in the photos',
  gps: '{n, plural, one {# GPS position} other {# GPS positions}}',
  mapLabel: 'Where the photos were taken, in the order they were taken',
  close: 'Close',
}
