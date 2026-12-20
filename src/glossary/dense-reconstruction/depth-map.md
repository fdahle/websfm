---
id: depth-map
title: Depth Map
aliases: depth maps, depthmap, depthmaps
summary: A per-pixel array of scene depths for one image, produced by dense stereo before fusion into a point cloud.
refs: cigolle2014, cuthill1969, george1979
---
A **depth map** is one image's worth of geometry: an array the same size as the
photo, where each cell holds the distance from that camera to the surface seen
through that pixel. It is the natural output of dense stereo, because depth is
estimated *in the frame of one image at a time* — a per-pixel range image rather
than a cloud.

WebSfM computes one per image with [PatchMatch](help:patchmatch), and stores
alongside the depth two companion planes that later stages depend on: a **cost**
plane (how well the winning depth's patch matched the source views, the
[photometric consistency](help:photometric-consistency) score) and a **normal**
plane (the orientation of the small surface patch that won at that pixel). The
normals are reused later as the input to meshing, so they are not a debug
by-product. They are kept in a compact form, two 16-bit numbers per pixel (an
octahedral encoding), which holds each normal to well under a hundredth of a
degree in a third of the space.

![A photo of a box on textured ground beside its depth map, near yellow to far blue on a log scale, one pixel circled on the box in both. Below, a side view of that pixel's ray from the camera to the box face: its length, 6.5 m, is the stored depth, and an arrow at the hit point shows the surface normal.](assets/depth-map.svg)

**Depth maps are cleaned before they are used.** Three passes run in order: a
median/speckle filter that removes isolated wrong depths within one map; a
**cross-view consistency** pass that reprojects each pixel through a neighbouring
view's own depth and back, keeping only pixels several views independently agree
on (a view only votes if it sees the point from a few degrees apart: one standing next
to the reference would agree with any depth); and finally fusion. That middle pass is the only stage that can remove sky
and vegetation, because both correlate well photometrically — a textured bush
matches itself, and smooth sky matches at *any* depth — and give themselves away
only by disagreeing between views.

The maps are computed in an order that follows which photos see each other, not
the order of the file names, so a photo is held in memory only while the maps of
its neighbours are made, and a large block needs far less memory for the same
maps.

Fusion then merges the surviving pixels from every map into one dense
[point cloud](help:point-cloud), collapsing the near-coincident copies of each
surface that k overlapping views produce.

Depth maps are the one product WebSfM **persists rather than recomputes**, since
a map costs minutes per image to build. They are stored per image and loaded
lazily on first use, and they are stamped with the sparse cloud they were
computed against: re-running the reconstruction moves the cameras, so the stored
depths no longer describe the same frame and the whole set is discarded.
Orthophoto generation reuses them a second time, as a z-buffer for deciding which
surface is visible in each direction.
