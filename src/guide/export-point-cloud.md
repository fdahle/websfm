---
id: export-point-cloud
title: Export Point Cloud
summary: Write a dense or sparse cloud to PLY, LAS, LAZ, COPC, E57 or XYZ, in the project CRS when the model is georeferenced, with only the classes and the part you want.
category: Products and export
order: 105
---
**Export ▸ Point Cloud** writes the cloud you pick to a file for CloudCompare, QGIS,
PDAL, Metashape or a laser-scan tool. **Format** names what each one keeps: LAS and
LAZ always carry colour and [classes](help:point-classes), COPC streams in QGIS and
Potree, E57 holds coordinates and colour only.

With **Georeference** ticked (when the model has one), the points are written in the
project CRS; untick it to keep model coordinates.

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
