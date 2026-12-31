---
id: digitize-3d
title: Digitize 3D
summary: Draw lines and polygons with a height at every point, by clicking each point in two photos side by side.
category: Products and export
order: 66
---
**Tools ▸ Measure ▸ Digitize 3D** draws ridges, kerbs, crests, breaklines and outlines straight
from the photos. You click a point in one photo and the same point in a second one, and WebSfM
[triangulates](help:triangulation) where it lies. A photo shows a sharp edge better than a
point cloud, which is thin or rounded there, so use it where the edge itself matters. It
needs a [sparse model](guide:sparse-reconstruction), but no dense cloud.

## Drawing a line
1. Choose **Digitize 3D**. It opens two photos side by side, on the left the photo you had open
   or selected.
2. Choose **Line** or **Polygon**, and click the first point in the left photo.
3. A second photo opens on the right, turned the same way up and zoomed to the place. Click the
   same point there. A dashed yellow line shows where it must lie: the
   [epipolar line](help:epipolar-geometry) of your first click.
4. The point turns green: it is in 3D. Go on with the next one, and choose **Finish line** after
   the last.

You can also click the whole line on the left first; the right photo then asks for its points
in order. The line is dashed until both ends of an edge are in 3D.

## Clicking exactly
Turn the mouse wheel to zoom and drag to move a photo. A magnifier shows the pixels under the
pointer. While the left photo is shown small, a close-up of the point appears in its corner;
click in it to correct the point to the pixel.

Drag a point to correct it, in either photo. Click one to see how well it is measured, or to
remove it.

**Other photo** shows the point in the next photo that sees it, when the edge is hidden or
blurred in the one offered. For a point that is in 3D already, a third photo makes it more
accurate and shows a wrong click. The angle beside the photo's name says how far apart the two
photos look at the point: 10° to 40° fixes its depth well.

## Uncertain points
An orange point is uncertain, and a note under the photos says why:

- **Its marks disagree.** One of them is probably on another feature. **Show it** zooms to the
  point; drag its marks onto the same spot.
- **Its photos look from nearly the same direction.** Its depth is then weak: click it in
  another photo too.

A point clicked in one photo only has no position yet, and is left out of the 3D view, the map
and the exports.

## Where the lines go
The lines show in the 3D view and, once the model is [georeferenced](guide:georeferencing), on
the map and in a [web page](guide:web-page). They are listed under the photos: click one to go
on with it. WebSfM saves your clicks, not the positions, so the lines follow the model when you
align or georeference it again.

**Export ▸ 3D Lines** writes them as DXF, Shapefile, GeoPackage, GeoJSON or KML, with a height at
every point. GeoPackage, Shapefile and GeoJSON also say for each line how many points it has,
their largest error in pixels and the smallest angle between their photos. Without a
georeference the coordinates are the model's own.
