---
id: atmospheric-refraction
title: Atmospheric Refraction
aliases: atmospheric refraction, refraction correction, photogrammetric refraction
summary: Rays from the ground bend on their way up through thinning air, so a camera high above the ground sees every point slightly farther from the vertical than it is.
refs: edlen1966
---
Air is densest at the ground and thins with height, and light bends where the density
changes. A ray from a ground point to a camera high above it curves slightly, so the
camera records the point a little farther from the vertical than the straight line to
it. Near the vertical the bend grows with the tangent of the ray's angle from the
vertical; toward the horizon it grows faster still, because the layers of air curve
with the Earth.

From an aircraft a few kilometres up the bend is a few micrometres on the film of a
vertical photo, and many times more at the far edge of an oblique one. Uncorrected, a
known lens cannot take it up, and the block bends away from its control. From a drone a
few hundred metres up it is far too small to matter.

WebSfM corrects it per photo, once [ground control points](help:ground-control-point) or
camera positions place the model: each photo's height above the ground it sees and its
vertical give the bend of every ray, traced through a standard atmosphere. The
correction is removed from the tie points with the [lens distortion](help:lens-distortion)
and applied again wherever the photo is read, so depth maps, orthophotos and textures
match the cameras.
