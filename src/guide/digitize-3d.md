---
id: digitize-3d
title: Digitize 3D
summary: Draw lines and polygons with a height at every vertex by marking them in two photos or more.
category: Products and export
order: 66
---
**Tools ▸ Measure ▸ Digitize 3D** draws ridges, kerbs, crests, breaklines and outlines from
the photos. You click a vertex in one photo and again in another, and WebSfM
[triangulates](help:triangulation) where it lies. A photo shows a sharp edge better than a
point cloud, which is thin or rounded there, so use it where the edge itself matters. It
needs a [sparse model](guide:sparse-reconstruction), but no dense cloud.

## Drawing a line
1. Open a photo of the sparse model and choose **Digitize 3D**, here or on the photo's own tab.
2. Choose **New line** or **New polygon** and click its vertices in order.
3. Choose **Next photo**. It opens one that should show the vertex from a good angle, with the
   vertex chosen to be marked there.
4. Click the same vertices again. After each click the next one still to be marked here is
   chosen. A dashed line shows where the chosen vertex must lie: the
   [epipolar line](help:epipolar-geometry) of its first mark.

Click a vertex in the list to choose it, and click it in the photo to move its mark. With no
vertex chosen, a click adds a vertex at the end of the line. A third photo makes a vertex more
accurate, and shows a wrong mark.

## What the list says
Each vertex shows in how many photos it is marked and how far its marks are from its 3D
position, in pixels. An orange one is uncertain; hover it for the reason:

- **The photos look from nearly the same direction.** The height is then weak: mark the vertex in
  a photo taken further away.
- **The marks disagree.** One of them is probably on another feature.

A vertex marked in one photo only has no position yet, and is left out of the 3D view, the map
and the exports.

## Where the lines go
The lines show in the photos while you draw, in the 3D view and, once the model is
[georeferenced](guide:georeferencing), on the map and in a [web page](guide:web-page). WebSfM
saves your marks, not the positions, so the lines follow the model when you align or
georeference it again.

**Export ▸ 3D Lines** writes them as DXF, Shapefile, GeoPackage, GeoJSON or KML, with a height at
every vertex. GeoPackage, Shapefile and GeoJSON also say for each line how many vertices it has,
their largest error in pixels and the smallest angle between their photos. Without a
georeference the coordinates are the model's own.
