---
id: image-mask
title: Image Mask
aliases: image masks, mask, masks, masked, masking
summary: A per-image overlay marking pixels to ignore, such as sky, the operator or a film border, so feature detection and dense matching skip them.
---
Some pixels in a photo should never take part in a reconstruction: the sky, moving
water, people and cars that moved between shots, the operator's shadow, a drone's
landing gear, the turntable under an object, or the film border, fiducial frame and
scanner background of a scanned aerial photo. They give no stable surface, or worse,
a false one. An **image mask** marks them.

In WebSfM a mask marks the pixels to **exclude**, drawn in red over the image;
everything unmasked is used. A mask acts on:

- **Feature detection.** [Keypoints](help:keypoint) in masked areas are dropped
  before the per-image keypoint limit applies, so a masked film border does not use
  up the keypoint budget.
- **Depth maps and the dense cloud.** Masked pixels get no depth, so nothing from
  them reaches the [dense cloud](help:point-cloud). Masked areas of the neighbouring
  images are also kept out of the matching, so a high-contrast border cannot produce
  false matches.
- **Image quality.** [Sharpness](help:image-sharpness) and exposure are scored on the
  unmasked pixels only. A transparent background (a photo cut out by a background
  remover) is left out the same way, so it does not count as underexposed.

A mask takes effect the next time a stage runs. Changing a mask does not alter
results that already exist, so rerun detection, or the dense stages, afterwards.

![A drone photo with the sky and a landing leg painted red, gold keypoint circles only on the unmasked ground; beside it the photo's depth map, near ground yellow to far ground blue, with the sky and the leg left empty.](assets/image-mask.svg)

**Making masks.** In the image viewer, paint with a brush, erase, draw rectangles, or
use **Smart Select**: click an object and a segmentation model (SAM2) outlines it,
then mask the outline or keep only it and mask the rest.
**Masks…** makes masks for many images at once, by rule (a fixed border or the film
frame found on each scan, the text printed on the photos, a colour such as a black or
white background, the flat areas without texture such as sky, open water or plain snow)
or from image files: one file for every image, for an obstruction fixed in the camera's
view, or one per image paired by name. With transparency, a file's opaque or bright
pixels become excluded; without (a JPEG, a black-and-white PNG), its black pixels do, as
in Metashape and COLMAP. What is painted by hand is kept apart from what rules and files
made, and stays on top when they run again.
Fiducial detection can also mask the scanner background outside the detected film frame. A mask is two-dimensional and belongs to
one image; to limit the dense stages to a part of the scene in 3D, use a
[Region](guide:model-tools) instead.
