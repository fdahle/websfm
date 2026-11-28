// What Split Panoramic Strips does (PanoramicModal.vue): each long panoramic scan is cut
// into frame segments, each an exact pinhole of the certificate focal
// (core/sfm/panoramic.js), so the rest of the pipeline treats them as frame photos.
import { plural, fmtCount } from './format.js'

// project: { strips (scans of the chosen camera group), preview (panoramicSegments'
// layout of one scan: { n, w, h, scanDeg, segDeg, aspect }) or null }
export function panoramicEffects(s, { strips = 0, preview = null } = {}) {
  const split = !preview
    ? 'The layout appears once the camera group has a scan with a known size.'
    : `${plural(strips, 'strip')} of ${preview.scanDeg.toFixed(0)}° scan each → ${plural(preview.n, 'segment')} of ` +
      `${fmtCount(preview.w)} × ${fmtCount(preview.h)} px (${preview.segDeg.toFixed(1)}° each), overlapping ` +
      `${s.overlapPct} %.` +
      (preview.aspect < 3 ? ' These scans are not much longer than high: are they panoramic?' : '')
  const remove = s.removeStrips
    ? 'On: the strips are removed once split; their segments keep the GCP marks.'
    : 'Off: the strips stay beside their segments (leave them out of the reconstruction).'
  return { split, remove }
}
