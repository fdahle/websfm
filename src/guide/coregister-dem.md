---
id: coregister-dem
title: Co-register DEM
summary: Move a DEM, or the georeference, onto a reference DEM by the shift, scale and tilt that make their stable ground agree.
category: Products and export
order: 85
---
**Tools ▸ Products ▸ Co-register DEM…** compares a DEM with an imported reference DEM
on ground that has not changed, finds how far the DEM is off, and removes it
([DEM co-registration](help:dem-coregistration)). It runs the steps
[xDEM](https://xdem.readthedocs.io) chains, each one optional: a horizontal shift
(Nuth & Kääb), a scale, a vertical shift, and a tilt.

Use it when the DEM's control and the reference disagree, as when Find GCPs takes
positions from a satellite image and heights from a DEM, or when the control is old.
Quality Report ▸ DEM vs reference DEM shows the offset first, and its **Co-register
DEM…** opens this dialog with the same reference and stable ground.

## Reference DEM
<!-- param: reference  default: The first imported -->
The DEM to move onto (**Import ▸ Reference DEM / Ortho**): a lidar survey or a global
DEM. Its [vertical datum](help:vertical-datum) is converted when both DEMs declare one;
declare it, or the vertical shift absorbs the datum difference. Without one of your own,
**Fetch** gets a free one over the DEM: the [Copernicus DEM](help:copernicus-dem) for all
land, or [GEM-15](help:gem-15), finer and newer but not everywhere. Take its surface for a
DEM with roofs and trees, its terrain for one of bare ground.

## Stable ground
<!-- param: stableArea  default: All cells -->
A polygon layer (GeoJSON, GeoPackage or Shapefile) of ground unchanged between the DEM and the reference: rock,
roads, bedrock. Only cells inside it are compared. Without one, real change pulls the
fit: a glacier that thinned would be lifted back up.

## Horizontal shift
<!-- param: horizontal  default: On -->
**Shift east and north** finds the horizontal offset (Nuth & Kääb) from slopes facing
every direction, to a few per cent of a cell. Turn it off on flat ground, which shows no
shift.

## Scale
<!-- param: scale  default: Off -->
**Fit the scale** also fits the DEM's size against the reference, about the middle of
the compared cells. Turn it on for a block whose scale is weakly held, such as a few
film frames over flat ground: it comes out a fraction of a per cent too large or small,
and its edges are off most. It corrects the edges, but can leave the middle slightly
noisier; leave it off when control spans the block.

## Vertical shift
<!-- param: vertical  default: On -->
**Remove the height offset** subtracts the median height difference left after the
shift, so a few blunders don't move it.

## Tilt
<!-- param: tilt  default: Off -->
**Plane** removes a remaining tilt, as left by control bunched on one side;
**Quadratic surface** also removes a bend (DEM only). Off by default, since a tilt fitted
on stable ground in one corner is extrapolated over the rest: turn it on when the stable
ground is spread over the DEM.

## Apply to
<!-- param: applyTo  default: The DEM -->
- **The DEM** adds a co-registered copy, *(co-registered)*, as xDEM does. The model
  and orthophoto stay, so they no longer line up with the copy. A DEM over 4,096 cells
  a side can only be moved through the georeference.
- **The georeference** moves the model onto the reference, so every DEM, orthophoto and
  export built afterwards lands on it; rebuild the earlier products. Later refits keep
  the move until **Remove** in this dialog takes it out. The control stays as it was,
  so its residuals now show how far it is from the reference.

Terrain-dependent biases (along track, with elevation or curvature) are not corrected
yet.

## For experts
<!-- methods: 610-dem-co-registration-to-a-reference-dem -->
Nuth & Kääb co-registration: the horizontal shift is fitted iteratively from the height
differences against the reference's slope and aspect. Optional steps follow in xDEM's
order: a uniform scale by Gauss–Newton, a vertical shift (median difference) and a first-
or second-order polynomial deramp, each fitted on cells within 3 NMAD. The georeference is
refitted as a Horn similarity.
