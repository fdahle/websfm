---
id: match-graph
title: Match Graph
aliases: match graphs, image graph, view graph, connectivity graph
refs: brandes2007
summary: The graph whose nodes are images and whose edges are verified matched pairs — the connectivity that determines what can be reconstructed at all.
---
The **match graph** has one node per image and one edge per verified image pair,
weighted by how many inlier matches that pair survived with. It is the structural
summary of the whole matching stage, and reading it explains most reconstruction
failures faster than any error statistic.

The rule it enforces is blunt: **only a connected component can be
reconstructed**. Images in a separate component share no observations with the
main model, so no chain of [tracks](help:track) reaches them and no amount of
[bundle adjustment](help:bundle-adjustment) will bring them in. If a survey
splits into two components, the outcome is two reconstructions in unrelated
coordinate frames, not one incomplete one.

![An image graph with edge thickness by inlier count: a densely connected cluster, a second group joined to it by one dashed weak pair (a fragile bridge), and a detached component with no edge to the rest.](assets/match-graph.svg)

Three properties matter when reading it:

- **Components.** How many disconnected groups exist, and which images ended up
  isolated. An unregistered image is nearly always a graph problem, not a solver
  problem.
- **Bridge edges** (articulation edges, "fragile links"). A single edge whose
  removal disconnects the graph is a structural weakness: one long strip joined
  to another by one pair means the entire relative geometry of the two halves
  rests on that pair being correct.
- **Density.** Many redundant edges give bundle adjustment cycles to average
  errors around; a chain-like graph has none, and drifts.

**Verified does not mean true.** Repetitive structure — a snowfield, a regular
façade, ocean texture — can produce a pair that passes every count and inlier
test while relating two images that do not overlap at all. Such a pair rarely
registers a camera on its own: registration needs 2D–3D correspondences that agree
with points the rest of the graph already built, and the track filter and robust
bundle adjustment reject observations that disagree with the model. When one does
win, Sparse Model's check of every pair against the finished model names it.
[Cycle consistency](help:cycle-consistency) is the classic graph-level check, but it
is only as reliable as the pairwise rotations it composes.

Pairs can also be **disabled by hand** from the match list or the graph view — a
reversible exclusion for a pair that is visibly wrong. Disabled pairs stop
contributing everywhere the reconstruction reads the graph. The match list's
**Model** column shows the check: *may be false* for a pair that holds a photo where
most of that photo's pairs disagree (the one to exclude), *overruled* for a likely
false pair the model already ignored, *disagrees* for a pair whose photo sits wrong.

**The graph view** (View ▸ Inspect ▸ Matches ▸ Graph) places the photos in one of three
layouts. **Model** puts each photo where the sparse model put its camera, seen from
above, turned to the camera positions when the photos have any; **Geographic** where it was taken (EXIF GPS or imported camera positions);
**Force** by the matches alone. In the first two, a photo without a position sits
among the photos it matches, and a group with no link to the rest sits apart: both
are worth a look. Force spaces the photos so that distances on screen follow
distances through the graph, read from each photo's strongest pairs (Pivot MDS),
which brings out the shape of a flight grid, a strip or a ring of photos; weak pairs
are drawn but do not pull. A layout comes out the same each time, so **Reset layout**
only undoes the photos you dragged.
