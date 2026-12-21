---
id: export-point-cloud
title: Export Point Cloud
summary: Write a dense or sparse cloud to PLY, LAS (1.2 or 1.4), LAZ, COPC, E57 or XYZ, in the project CRS when the model is georeferenced, with only the classes and the part you want.
category: Products and export
order: 105
---
**Export ▸ Point Cloud** writes the cloud you pick to a file for CloudCompare, QGIS,
PDAL, Metashape or a laser-scan tool. **Format** names what each one keeps: LAS and
LAZ always carry colour and [classes](help:point-classes), COPC streams in QGIS and
Potree, E57 holds coordinates and colour only. **LAS 1.4** writes the newer point formats
6 and 7 (classes up to 255, up to 15 returns) with the CRS as WKT, for software that asks
for them; plain LAS opens in more programs.

With **Georeference** ticked (when the model has one), the points are written in the
project CRS; untick it to keep model coordinates. The file also names the heights'
[vertical datum](help:vertical-datum) when the georeference declares one: EGM96 or
EGM2008 heights, or ellipsoidal ones, as LAS, LAZ, LAS 1.4 and COPC can say it.

## Classes to write
<!-- param: exportClasses  default: every class -->
Shown when the cloud has more than one [class](help:point-classes). Untick a class to
leave its points out of the file, for example noise, or everything but ground for a
terrain model. The cloud in the project keeps every point.

## Only inside the Region
<!-- param: insideRegion  default: Off -->
Writes only the points inside the [Region](guide:model-tools) box, to cut away the
surroundings without making a cropped copy first. The step says how many points that
leaves, and Run waits when none are inside. An imported cloud keeps its own
coordinates, so the Region does not cut it.
