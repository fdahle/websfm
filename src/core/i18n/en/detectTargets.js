// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Images ▾ ▸ Detect Targets (components/modals/images/DetectTargetsModal.vue) and its
// step effects (core/stepEffects/detectTargets.js).
export default {
  title: 'Detect Targets',
  intro:
    "Finds the centre of each GCP's target in the photos and places the GCP's mark there, marked as detected. Check them in <strong>Edit GCPs</strong>, then georeference again.",
  step: { targets: 'Targets', search: 'Where to look', marks: 'Marks' },
  field: {
    kind: { label: 'Target type', option: { checker: 'Checker mat', apriltag: 'AprilTag 36h11', aruco: 'ArUco' } },
    arucoDict: { label: 'Dictionary' },
    sizeM: { label: 'Target size' },
    searchPx: { label: 'Search radius' },
    minScore: { label: 'Minimum score' },
    addMarkers: { label: 'Add markers for other tags' },
    replaceDetected: { label: 'Replace earlier detections' },
  },
  run: 'Detect targets',
  disabled: {
    invalid: 'Enter a target size above 0, a search radius of at least 5 px and a minimum score between 0 and 1',
    noPhotos: 'No photos to search',
    nothing: 'Nothing to look for: a GCP needs coordinates and a georeference, or marks in two photos',
  },
  effect: {
    checker: 'Checker mats of {size, number} m, about {px, number} px across in these photos.',
    checkerUnscaled:
      'Checker mats: the model has no scale, so a middle size is assumed; a georeference or scale bars size them.',
    nothing: 'Nothing to look for: a GCP needs coordinates and a georeference, or marks in two photos.',
    // {unplaced}: unplaced (below) or nothing.
    search:
      '{places, plural, one {# place} other {# places}} in {photos, plural, one {# photo} other {# photos}} for {gcps, plural, one {# GCP} other {# GCPs}}, each searched within {radius, number} px of where the model puts it{unplaced}.',
    unplaced: '; {n, plural, one {# GCP} other {# GCPs}} without coordinates or two marks left out',
    // {replace}: replace or keep (below).
    marks: 'A detection needs a score of {score, number} or more; marks you placed stay{replace}.',
    replace: ', earlier detections are replaced',
    keep: ', and so do earlier detections',
    // The tag kinds: {dict} is an ArUco dictionary's name.
    april: 'AprilTag 36h11 tags',
    aruco: 'ArUco {dict} markers',
    // {what}: april or aruco.
    tagsNoGcps: '{what}; no GCPs yet, so each tag found becomes a marker.',
    tagsNoGcpsOff: '{what}; no GCPs yet, and new markers are off: nothing will be placed.',
    tagsGcps:
      '{what}: a GCP stands for the tag with the number in its name ({tagged, number} of {gcps, plural, one {# GCP has} other {# GCPs have}} one).',
    tagsSearch:
      'Every tag in each of {photos, plural, one {# photo} other {# photos}}, the whole frame at full resolution; no model needed.',
    noPhotos: 'No photos to search.',
    // {replace}: replace or keep (above). "Tag N" is the name the new marker gets.
    tagMarksAdd: 'Marks you placed stay{replace}; a tag no GCP is named after becomes a marker "Tag N".',
    tagMarksSkip: 'Marks you placed stay{replace}; a tag no GCP is named after is left out.',
  },
}
