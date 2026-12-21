---
id: optimize-cameras
title: Optimize Cameras
summary: Re-adjust the cameras and points of the sparse model with more of the camera calibration free, as Metashape's Optimize Cameras.
category: Tools
order: 135
---
**Tools ▸ Model ▾ ▸ Optimize cameras…** runs [bundle adjustment](help:bundle-adjustment)
on the sparse model again, with the calibration terms you choose free, as Metashape's
*Optimize Cameras* does. Use it after removing poor points with
[gradual selection](guide:gradual-selection), or after adding control, when the
residuals suggest a slightly wrong calibration. It refuses a change over 20 % and a
solve that makes the residuals worse. Like gradual selection, it retires the depth maps
and the georeference. In a [workflow](guide:workflow-builder) it is the **Optimize
Cameras** block, typed as `run optimize refine=f,cxcy`.

## Free parameters
<!-- param: refine  default: Focal length -->
**Focal length** refines each camera group's focal length with the poses and points;
distortion stays as calibrated. **Focal length + principal point** also frees the
principal point, which needs a well-spread, strongly overlapping block with varied
viewing angles; on a single strip it drifts. **Full lens** frees the focal length,
principal point and distortion (k1–k3, p1, p2; a fisheye's k1–k4; a film frame's b1, b2
stay as calibrated), as Metashape's default set, and the solved lens replaces the
calibrated one for every later step. It needs the same strong block, and a lower
residual alone does not prove it is better: check it against checkpoints. **Best lens
model** solves the lens four ways (k1; k1–k2; k1–k3; k1–k3 with p1, p2) and keeps the
one with the lowest [BIC](help:bic), so a term stays only when it explains clearly more
than it adds; the console lists each fit.

## For experts
<!-- methods: 411-sparse-cleanup-and-optimize-cameras -->
A bundle adjustment re-solve without deleting points, like Metashape's Optimize Cameras,
freeing per sensor the focal, the focal and principal point, or the whole lens (Brown
k1–k3, p1, p2; Kannala–Brandt k1–k4). It fits the recorded pixels and keeps the GCP
anchors and camera priors; an unconstrained solve may not raise the reprojection cost, and
a focal change over 20 % is refused.
