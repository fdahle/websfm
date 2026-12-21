---
id: coordinate-reference-system
title: Coordinate Reference System
aliases: CRS, coordinate reference systems, map projection, EPSG, projected CRS
summary: The definition that gives coordinates meaning — which model of the Earth they refer to and how it was flattened onto a plane.
---
A **Coordinate Reference System (CRS)** states what a triple of numbers actually
means. Without it, `(-2416731, 1338452, 87.4)` is not a location. A CRS names the
model of the Earth (the datum), the units, and — for a *projected* CRS — the
mathematical recipe that flattens the curved surface onto a plane.

The distinction that matters in practice:

- **Geographic** (e.g. EPSG:4326, WGS84 lat/lon) — angles on an ellipsoid.
  Degrees are not a length: one degree of longitude is ~111 km at the equator and
  a few hundred metres near the poles. Reconstruction math needs metres, so this
  is a poor working CRS.
- **Projected** (e.g. a UTM zone, or EPSG:3031 Antarctic Polar Stereographic) —
  metres on a plane, with a bounded, known distortion inside its area of use.

Every WebSfM project has one **working CRS**, and everything positional —
[GCPs](help:ground-control-point), imported [camera poses](help:camera-pose),
footprints, and the [georeferenced](help:georeferencing) products — lives in it.
Changing it reprojects all of them together rather than reinterpreting the
numbers in place. A DEM or orthophoto can also be exported as a reprojected copy in
another CRS, while the project stays in its working CRS.

![Antarctica in UTM zone 21S and in EPSG:3031 polar stereographic, both shaded by scale error. In UTM the error is small only along the zone's meridian and grows toward the far coasts, and a dashed circle marks where UTM ends at 80° S; in polar stereographic the error stays within a few percent over the whole continent.](assets/crs-polar.svg)

**Polar work is the reason this is first-class here.** UTM zones converge and
become unusable near the poles, and a default assumption of "WGS84 or UTM"
silently breaks Antarctic projects. WebSfM takes an arbitrary proj4 or EPSG
definition instead of a fixed list.

**Datum grids.** Some datums (OSGB36, DHDN, NZGD49, NAD27 and others) are tied to
modern ones by a grid of shifts rather than a formula. Where WebSfM has no grid file,
it uses the EPSG Helmert transformation for that datum instead, good to a few metres,
and the CRS picker says so. **Load grid file…** under the picker takes the grid the
definition names, as an NTv2 (`.gsb`) or PROJ GeoTIFF (`.tif`) file from the survey
agency or cdn.proj.org; conversions to and from that CRS are then as good as the grid,
usually centimetres. The grid stays in the browser for every project (Settings ▸
Storage lists and removes them). Coordinates already in a project are not converted
again: load the grid before importing positions in another datum.

**Two kinds are refused.** A CRS whose datum shift needs a grid file WebSfM has
neither loaded nor a Helmert stand-in for would turn every coordinate into nothing;
the picker then offers to load the grid. A CRS whose axes point west and
south (the South African Lo zones, S-JTSK in its original Krovak form) would come
out mirrored, since WebSfM works in east and north: use the same system in east and
north instead (S-JTSK / Krovak East North, EPSG:5514), or the area's UTM zone.

**Vertical is a separate question from horizontal.** A height is only meaningful
relative to a stated [vertical datum](help:vertical-datum) — an ellipsoid, or a geoid
model — and the two can differ by tens of metres. Imported reference elevation data therefore
carries its vertical datum and its declared vertical accuracy, and WebSfM refuses
to fill a GCP's `z` from a raster that declares no vertical accuracy: an
undocumented height would enter the bundle adjustment anchor claiming
survey-grade authority it does not have.

Imported reference rasters keep **their own** native CRS rather than being warped
at import; sampling reprojects the query into the raster's frame instead. Warping
a multi-hundred-megabyte elevation tile would cost minutes, resample the data
once, and have to be redone on every CRS change.
