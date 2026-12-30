// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// How long a step took last time, in the footer of its dialog (core/runTimes.js).
export default {
  seconds: '{n, number} s',
  minutes: '{n, number} min',
  hours: '{h, number} h {m, number} min',
  same: 'About {time}, as the last run',
  scaled: 'About {time}, from the last run on {n, plural, one {# photo} other {# photos}}',
  lastOn: 'The last run took {time} on {n, plural, one {# photo} other {# photos}}',
  lastOther: 'The last run, with other settings, took {time} on {n, plural, one {# photo} other {# photos}}',
  title: 'Timed on this computer, from this project’s last run of this step',
}
