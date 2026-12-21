---
id: sparse-reconstruction
title: Sparse Reconstruction
summary: Solves camera poses, calibration, and a sparse 3D tie-point model from verified matches.
category: Reconstruction pipeline
order: 40
---
Sparse reconstruction turns verified matches into camera poses and 3D
[tie point](help:tie-point)s. It grows the model one camera at a time with
[PnP](help:pnp), triangulates points and refines everything with
[bundle adjustment](help:bundle-adjustment).

## Before you run
Check the match graph for disconnected groups: no reconstruction can join parts without
verified matches. [Disabled](guide:getting-started) images are left out. Balanced is the
right first run; higher quality polishes a model but can't repair missing overlap.

## While it runs
The 3D view draws the model as it grows, and you can orbit and zoom it; the log stays
readable too, and the ribbon's commands that only show or read (camera presets, display
toggles, the Quality Report, help) still work. Everything that changes the project waits
until the run ends, with the progress card in the view's corner (**–** shrinks it to a bar).
The finished model then replaces the live one.

## Mode
<!-- param: addToModel  default: Add to the model when the model can take the new images, otherwise Rebuild -->
**Add to the model** places the images the model doesn't hold yet (photos added since,
a block from [Import Project](guide:import-project), images an earlier run couldn't
place) and leaves the rest as it is; match them first with
[Match only new pairs](guide:match-features). Images that can't be placed are named in
the console; Quality Report ▸ Sparse ▸ **Try again…** retries them. **Rebuild** builds a
new model from all images. Imported models, images detected again since, and fisheye
cameras need a rebuild. Adding is experimental: check the added cameras.

## Existing cameras
<!-- param: existingCameras  default: Auto -->
**Fixed** keeps the model's cameras where they are, so the depth maps, clouds and
products built on it stay current (build depth maps for the new images). **Refined**
then lets all cameras move (Optimize cameras), which outdates what was built. **Auto**
picks Fixed when something was built from the model, else Refined.

## Min correspondences
<!-- param: minMatchesForRegistration default: 20 -->
How many 2D–3D matches a camera needs before it is placed. Lowering it admits weaker
cameras with less stable poses; check failing images' matches and sharpness first.

## Reprojection threshold
<!-- param: reprjThreshold default: 4.0 -->
The largest [reprojection error](help:reprojection-error), in detection pixels, an
observation may have and still count. Lower is stricter; raise it cautiously for
imprecise features.

## Guided matching
<!-- param: guidedMatching default: Off -->
**Search the pairs again** looks, once the photos are placed, for the matches that
look-alike features hid from matching (they fail the [ratio test](help:lowe-ratio-test)):
each free keypoint is compared only with the keypoints near the stretch of its epipolar
line where its partner must lie.
It adds tie points on repetitive façades and large blocks, and often makes the cameras
a little more accurate, for about half again the time of this step.

## Bundle adjustment iterations
<!-- param: baIterations default: 30 -->
Solver iterations per bundle adjustment. A large error that more iterations don't
reduce comes from bad matches, poor intrinsics, weak geometry or wrong control, not
from too few iterations.

## Self-calibration
<!-- param: refineIntrinsics default: Auto -->
**Auto** works per camera group: one with lens distortion entered keeps it, the
others solve focal length and distortion as their photos allow. **None**
solves nothing; terms ticked **Fixed** in Sensors are always held. **Full frame** also
solves decentring and the frame's b1, b2 ([lens distortion](help:lens-distortion)); it
needs a strong calibration block, and a film scan's fiducials already take them out. A weak network, or a block with no control, can bend
into a dome under Auto: add control, or choose None, if checkpoint errors grow towards the
edges. RTK positions over nadir photos
at one height leave the focal loose
([focal–height correlation](help:focal-height-correlation)): add GCPs or a known
calibration.

## Rolling shutter
<!-- param: rollingShutter default: Estimate the readout time -->
For drones without a mechanical shutter (most DJI Mini, Air and Mavic models): their
sensor reads the rows one after another while the drone moves, which bends the block
and shows as check-point errors. **Estimate the
readout time** (the default) solves it per camera group, the motion taken from the
photos' capture times; photos without a capture time are solved as global shutter. The
readout is kept unless it worsens the fit or solves to an implausible time (the log says
which). With a mechanical or global shutter it stays small; compare **Off** on your
checkpoints.

## Multispectral rig
<!-- param: cameraRig default: One pose per capture -->
For a [multispectral camera](help:multispectral-rig) such as a MicaSense RedEdge or
Altum. **One pose per capture** solves the photos of one trigger together: each band
is seen from its lens's fixed offset to the reference band, starting from the offsets
the camera records and refined from the matches. A band that matches nothing, such as
thermal, still gets its pose from its capture. **One pose per photo** solves each band
image on its own; use it only for cameras that are not rigidly mounted together.
Experimental: not yet checked on a real flight.

## Atmospheric refraction
<!-- param: atmosphericRefraction default: Correct -->
Photos taken high above the ground see every point a little farther from the vertical
than it is ([atmospheric refraction](help:atmospheric-refraction)). **Correct** removes
this ray by ray once GCPs or camera positions place the model, oblique photos up to the
horizon; depth maps, orthophoto and texture follow. Drone photos are left as they are.
Choose **Off** if a block with its lens held fixed fits its check points worse with it:
another error may then be hiding behind the refraction.

## Check the result
Cameras should follow the capture path, most images should register, and the points
should have a coherent shape. The log reports the run's own checks: a focal length
estimated for images without one, cameras moved or dropped because they disagreed with
their strongest pairs, and observations added by track completion and guided matching.
In the [Quality Report](guide:quality-report), check reprojection error, track lengths,
calibration, coverage and disconnected parts before building depth maps.

Every pair is also checked against the finished model. A warning names a pair that may
be a false match: one that holds a photo in place while most of that photo's other
pairs disagree with the model, as repeated façades or a symmetric building can
cause. In **View ▸ Inspect ▸ Matches** the Model column marks it *may be false*: exclude
it there and run Sparse Model again.

## Sparse gradual selection
**Tools ▸ Model ▾ ▸ Gradual selection** deletes the tie points with a high reprojection
error, a short track or a small triangulation angle and adjusts the model again, held to
the same control ([Gradual Selection](guide:gradual-selection)).

## Optimize cameras
**Tools ▸ Model ▾ ▸ Optimize cameras** runs bundle adjustment again with the focal
length, the principal point or the whole lens free per camera group, held to the same
control, after adding control or gradual selection when the residuals suggest a slightly
wrong calibration ([Optimize Cameras](guide:optimize-cameras)). Like gradual selection,
it retires the depth maps and georeference.

## For experts
<!-- methods: 4-sparse-sfm--incremental-reconstruction -->
Incremental SfM in the COLMAP tradition: a two-view seed from F→E and a RANSAC five-point
essential matrix, DLT triangulation, then Lambda Twist P3P resection scored by MSAC and
polished by Gauss–Newton. Bundle adjustment is sparse Levenberg–Marquardt with the Schur
complement, analytic Jacobians and an adaptive Huber loss, interleaved as the model grows,
with staged self-calibration of each camera group's shared intrinsics.
