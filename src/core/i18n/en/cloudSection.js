// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Section (components/modals/cloud/SectionModal.vue).
export default {
  title: 'Cloud Section',
  group: { line: 'Section line', download: 'Profile download' },
  // The two coordinate names of a line point: a georeferenced project's grid, or the
  // model's local frame (Z up).
  axes: { grid: 'E, N', local: 'X, Y' },
  frame: {
    georef: 'In the project coordinate system ({crs}): easting and northing; heights are its heights.',
    local: "In the model's local frame: X and Y level, Z up.",
    own: "In the cloud's own coordinates; heights are its Z.",
    imported: "In the file's own coordinates; heights are its Z.",
  },
  unit: { model: 'model units', file: 'file units' },
  field: {
    a: 'Start A ({axes})',
    b: 'End B ({axes})',
    lengthHint: 'Line length {v, number, ::@###} {unit}.',
    middle: 'Across the middle',
    thickness: 'Slice thickness',
    thicknessHint: '0 = auto ({v, number, ::@##} {unit}, about three point spacings).',
    extend: 'Extend past the ends',
    extendHint: 'Also keep points beyond A and B along the same line.',
    format: 'Format',
    formatHint: 'Station (distance from A) and height, plus {axes} in CSV.',
  },
  aria: { ax: 'A first coordinate', ay: 'A second coordinate', bx: 'B first coordinate', by: 'B second coordinate' },
  format: { csv: 'CSV', dxf: 'DXF (points)', none: 'No download — just add the slice' },
  run: 'Cut section',
  // The new cloud's name.
  resultName: '{name} (section)',
  disabled: {
    frame: "Wait a moment: the project's coordinate frame is being worked out",
    sameEnds: 'Set two different end points for the section line',
  },
}
