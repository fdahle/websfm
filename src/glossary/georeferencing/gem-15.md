---
id: gem-15
title: GEM-15
aliases: GEM-15, GEM15
summary: Google's free 15 m elevation model from recent satellite images, as a surface with roofs and trees or as bare ground; not available everywhere.
---
**GEM-15** is an elevation model by Google at 15 m, computed from sub-metre stereo
satellite images, most of them from 2022–2024. Its heights are above the EGM2008 geoid
([vertical datum](help:vertical-datum)). It is free and needs no login, and it is
experimental: a later version may differ.

It comes in two kinds:

- **Surface** (DSM): what a satellite sees, roofs and treetops included. Use it against
  a DEM made from photos, which shows the same.
- **Terrain** (DTM): the ground with buildings and trees taken off. Use it over open
  ground, or against a DEM filtered to bare ground.

Georeference ▸ Hold to a reference DEM and Co-register DEM can fetch either in place of the
[Copernicus DEM](help:copernicus-dem). It is finer and about ten years newer, which helps
over pits, new buildings and other changed ground. It does not cover every country:
Russia, China, Mongolia, Greenland and Antarctica are missing, and water and snow are
empty. The Copernicus DEM covers all land, so use that one there.

WebSfM takes its heights at σ 2 m. Expect about that over open ground, and larger errors
at single places, such as steep slopes, forest edges and tall buildings. Products made with
it must name it: "This dataset is produced by Google" (CC BY 4.0).
