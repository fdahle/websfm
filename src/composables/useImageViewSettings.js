// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefRemove } from '../utils/localPrefs.js'
import { ref } from 'vue'

// Image-view toggles: the overlay switches (keypoints/mask/depth/GCPs/fiducials) and
// the edit modes (mask paint / GCP marking). These are GLOBAL, not per-tab — every
// image tab renders from this one shared ref, so switching images (or reopening an
// already-open tab) never changes them. Persisted to sessionStorage, so a reload
// looks identical too — but see the note below on why that is NOT localStorage.
//
// The one per-image nuance stays out of here: the keypoint overlay can only draw on a
// detected image, so App.vue gates the (global) showKeypoints on each image's kpStatus.
//
// **sessionStorage, deliberately** (unlike useUiSettings/useViewerSettings, which are
// localStorage): these are working modes, not preferences. Persisting them forever
// meant coming back days later to an app still in, say, GCP-edit with the depth overlay
// on, with no memory of having enabled it. Session scope keeps them sticky across a
// reload and across tab switches — the actual point — and resets them on a fresh start.
//
// Invariants mirrored from App.vue's toggle handlers, enforced here so a corrupted or
// hand-edited storage entry can't restore an impossible combination:
//   - mask and depth overlays are mutually exclusive
//   - mask-edit, gcp-edit and digitize3d are mutually exclusive
const STORAGE_KEY = 'imageViewToggles'

const DEFAULTS = {
  showKeypoints: true,
  showMask: false,
  showDepth: false,
  showGcps: false,
  showFiducials: true,
  showResiduals: false, // per-observation reprojection residual vectors (WS3)
  maskEdit: false,
  gcpEdit: false,
  digitize3d: false, // Tools ▸ Measure ▸ Digitize 3D: a click marks a line's vertex (useDigitize3d)
}

function normalize(p) {
  const out = {}
  for (const k of Object.keys(DEFAULTS)) out[k] = typeof p?.[k] === 'boolean' ? p[k] : DEFAULTS[k]
  if (out.showMask) out.showDepth = false
  if (out.maskEdit) {
    out.gcpEdit = false
    out.showDepth = false
  }
  if (out.gcpEdit) out.showGcps = true
  if (out.maskEdit || out.gcpEdit) out.digitize3d = false
  return out
}

function load() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    // Drop the pre-session-scope localStorage entry so it can't be resurrected.
    prefRemove(STORAGE_KEY)
    return normalize(raw ? JSON.parse(raw) : null)
  } catch {
    return { ...DEFAULTS }
  }
}

const imageViewPrefs = ref(load())

export function useImageViewSettings() {
  function setImageViewPrefs(p) {
    imageViewPrefs.value = normalize(p)
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(imageViewPrefs.value))
    } catch {
      // storage full / disabled — prefs still stick for this session
    }
  }
  function patchImageView(patch) {
    setImageViewPrefs({ ...imageViewPrefs.value, ...patch })
  }
  // Keypoints can only draw once the image has been detected, so the global toggle
  // is gated per image rather than forced off on the preference itself.
  function showKeypointsFor(img) {
    return imageViewPrefs.value.showKeypoints && img?.kpStatus === 'done'
  }
  return { imageViewPrefs, setImageViewPrefs, patchImageView, showKeypointsFor }
}
