---
id: rebuild-outdated
title: Rebuild Outdated
summary: Build the products again that a changed sparse model or georeference left outdated.
category: Products and export
order: 107
---
After a step changes the sparse model (Optimize Cameras, gradual selection, Adjust with
GCPs) or the georeference, the dense cloud, mesh, DEM and orthophoto built on the old one
are [outdated](help:main-product): they no longer fit the model. A message offers
**Rebuild…**, and **Reconstruct ▸ Rebuild Outdated** opens the same dialog at any time.

It lists the steps in the order they run, each with why its product is outdated and the
settings it last ran with in this project. Untick a product to leave it as it is. Depth
maps are added when the change deleted them. When a product was built in a georeference
the model no longer has, the first step asks you to georeference again; **Rebuild** waits
for that, since only you can choose the control points.

**Rebuild** runs the steps one after another; on a large block that can take hours.
**Open in Workflow Builder** puts them in the [Workflow Builder](guide:workflow-builder)
instead, to change a setting or add a step.

## Replace the outdated products
<!-- param: replace  default: Off -->
Off, each new product is added beside the outdated one and becomes the main one, so you
can compare the two and remove the old one yourself. On, the new product takes the old
one's place, which keeps the project smaller; the old one cannot be brought back.
