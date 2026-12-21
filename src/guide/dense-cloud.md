---
id: dense-cloud
title: Build Dense Cloud
summary: Fuses consistent depth-map samples into a coloured point cloud with normals.
category: Dense reconstruction
order: 60
---
Fusion is the second stage of dense reconstruction. It merges the depth-map pixels that
several maps agree on into a coloured [point cloud](help:point-cloud) with normals.

## Point density
<!-- param: step default: 1 px -->
One point every N depth-map pixels. `1` keeps full density; a larger step gives a
smaller cloud for previews or export. The **Light**, **Medium** and **Full** cards set
it to 4, 2 and 1. If the cloud wouldn't fit the memory budget,
fusion spaces the points wider (up to two ground samples), then raises the step (up to
4 px), and says so. Other dense clouds open in the project count against that budget:
remove the ones you no longer need.

## Auto thresholds
<!-- param: auto default: On -->
Picks the view count from the number of depth maps and keeps a loose cost gate, since
the depth maps are already checked. Leave it on unless you are diagnosing noise against
completeness. A "weak cost distribution" warning points at calibration or depth-map
resolution, not at fusion.

## Min consistent views
<!-- param: minViews  default: 2 -->
With Auto off: how many other depth maps must see the same depth for a pixel to become
a point. Raise it for a cleaner, sparser cloud. On a close-range object, 1 gives a
somewhat more complete cloud at slightly lower accuracy. Ground that only two photos see,
such as block edges and much of a film block, needs only the other one.

## Depth agreement tolerance
<!-- param: depthTolPct default: 1.0% -->
How closely the depths must agree. Lower gives a cleaner, sparser cloud; higher keeps
more surface but can thicken edges and double layers.

## Max matching cost
<!-- param: maxCost  default: 0.8 -->
With Auto off: pixels that matched worse than this
([matching cost](help:photometric-consistency), 0 perfect – 2 none) are skipped.
Lowering it mostly removes real weak-texture surface; tighten it only to test where
noise comes from.

## Point position
<!-- param: position default: Auto -->
Where a kept point sits. **Mean of the agreeing views** puts it at the average depth of
its own map and the maps that confirm it, which evens out their noise: flat ground and
roofs come out thinner and cleaner, at the cost of some fine detail and a few edge
points. **Own depth map** keeps each pixel's own depth, sharper on small structure.
**Auto** takes the mean for aerial and mapping projects and the own depth for object
captures.

## Geometric outlier filters
Three filters during fusion remove points that agree for the wrong reasons. Keep the
defaults unless they remove a thin structure you need.

## Min triangulation angle
<!-- param: minTriAngleDeg  default: 2° -->
A point needs a confirming view at least this angle away. Views from nearly the same
spot confirm any depth, which lets sky and haze through. Set 0 only for very short
[baseline](help:baseline)s such as a slow video sweep.

## Max surface incidence angle
<!-- param: maxIncidenceDeg  default: 80° -->
Drops points on surfaces seen almost edge-on (their
[surface normal](help:surface-normal) more than this from the view), where depth is
least reliable: the fuzzy shells around vegetation and silhouettes. Lower values also
remove walls in nadir blocks; 0 or 90 disables it.

## Remove isolated points
<!-- param: removeIsolated  default: on -->
Drops weakly supported points with almost no neighbours, typically lone flyers from
sky or vegetation. Neighbours are looked for as far apart as the points are spaced, so a
coarser Point density doesn't thin the cloud further. Turn it off only if a thin
structure such as a wire loses points.

## Replace the main dense cloud
<!-- param: replaceMain default: Off -->
Off, the new cloud is added beside the others ("Dense cloud 2") and becomes the
[main dense cloud](help:main-product). On, it takes the main one's place and name; an
imported or edited main cloud is never replaced. Products built on the old cloud are
kept and marked outdated.

## Cleaning the cloud
Inspect the cloud in the 3D view for floating clusters, edge shells and holes. Clouds of
4 million points or more are drawn level of detail, the nearest part finest. Systematic
defects are better fixed in the depth maps, masks or images than by filtering.

To clean by hand, pick **Select (rectangle)** or **Select (lasso)** in **Tools ▸ Point
Cloud ▾** and drag around points in the 3D view. [Shift+drag](key:select3d.add) adds, [Alt+drag](key:select3d.subtract) removes, a click
clears; selected points turn pink. **Delete** or **Keep only** acts on them, and
**Assign class** gives them a LAS class instead. Selection goes through the cloud, so
rotate first if you only want the front layer; hidden points are never selected. The
first edit makes an "(edited)" copy and hides the original; later edits refine that
copy. [Ctrl+Z](key:view3d.undo) in the 3D view (or **Undo** in the selection toolbox) takes the last
edits back, [Ctrl+Shift+Z](key:view3d.redo) redoes them, for as long as the project is open. A cloud
streamed from storage keeps its last three edits: its earlier version stays on disk until
then.

## Saved depth maps and memory
Fusion reads the saved depth maps a few at a time rather than holding them all. It
first plans and logs the largest cloud it can produce and the memory that needs. If
that exceeds the budget (Settings ▸ Compute), it builds the cloud in slabs, spread over
several workers, with the same result; if even the finished cloud won't fit, it spaces
the points wider, then doubles the point step, and warns. To fit yourself: raise **Point density**, set a Region
(Tools ▸ Model), or build the depth maps at a lower Quality. The log's "Fusion timing"
line shows where the time went.

## For experts
<!-- methods: 74-fusion -->
Fusion keeps a depth only if it reprojects consistently into enough neighbouring maps,
within a relative depth tolerance, and passes a matching-cost gate; it is placed at its
own depth or at the mean of the agreeing views'. Points are merged per voxel, normals come
from the PatchMatch planes rotated to world, and filters drop low-parallax,
grazing-incidence and isolated points.
