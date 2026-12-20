---
id: export-undistorted
title: Export Undistorted Images
summary: Write the photos with the lens taken out, beside pinhole cameras and the sparse model, for COLMAP dense, OpenMVS and Gaussian splatting.
category: Products and export
order: 110
---
**Export ▸ Undistorted Images** writes every photo of the main sparse model resampled
without its [lens distortion](help:lens-distortion), and for a film scan into its
[fiducial](help:fiducial-marks) frame, in a .zip laid out as COLMAP's undistorter
leaves it: `images/`, and `sparse/` with `cameras.bin`, `images.bin` and `points3D.bin`
(PINHOLE cameras and the tie points), plus a `transforms.json` for NeRF tools. The
images and the cameras agree, so a tool that reads them needs no lens model and no
arguments.

Use it to hand the model to **Gaussian splatting** or **NeRF** training (Brush, gsplat,
nerfstudio, which start from the cameras and the tie points), to COLMAP's own dense
stereo, or to OpenMVS. **Export ▸ SfM Project** instead writes the photos as taken, with
the cameras of the sparse model: that is for continuing in COLMAP or another SfM tool,
not for dense or splatting tools, which expect pinhole images.

## Border
<!-- param: undistortMode  default: Crop to the valid region -->
Taking out barrel distortion pulls the edges in, so a pinhole frame of the same size
samples outside the photo near its corners. **Crop to the valid region** keeps the
largest rectangle that lies inside the photo, as COLMAP does; the cameras are moved to
match. **Keep the full frame** keeps the photo's size with blank corners: a training tool
then learns the blank as part of the scene, so use it only for a tool that masks them.

## JPEG quality
<!-- param: undistortQuality  default: 0.92 -->
The JPEG quality of the written photos. The default keeps the texture that dense
matching and splatting depend on; lower it only for a smaller .zip. PNG is lossless and
several times larger.

## Maximum dimension
<!-- param: undistortMaxDim  default: 0 -->
The longest side of the written photos in pixels, the cameras scaled to match; 0 keeps
the photo's own resolution. Splatting trainers often train at 1,600 px or less: a
smaller size gives a smaller .zip and faster training, a larger one finer detail.
