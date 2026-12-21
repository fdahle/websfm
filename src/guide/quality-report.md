---
id: quality-report
title: Quality Report
summary: Explains what succeeded, where the model is weak, and what to fix before dense processing.
category: Check and troubleshoot
order: 110
---
The Quality Report derives diagnostics from the current project. Use it after matching,
after sparse reconstruction, and again after alignment or dense work. A green overview
is a useful screen, not a guarantee of survey accuracy. Click a figure in a tile to copy
it, without its unit.

## Overview
Start here for stage health and prerequisites. Grey sections simply mean the required
result has not been built yet. Follow warnings into the detailed section rather than
changing settings blindly.

A row with a next step has a button for it: the command that builds a missing result
(**Depth Maps**, **GCP File**), **Georeference** when the photos have positions or there
are GCPs but the model is still in its own frame, or **GCP view** on the one GCP whose
residual is several times the others' (check its marks and coordinates first). On an
aerial block the list also shows how much ground only one or two photos see, where the
heights have no check.

## Matching
Look for disconnected components, fragile bridge pairs, and images with unusually few
verified matches. A high raw match count is not enough; spatially spread geometric
inliers and a connected capture network matter.

## Sparse and coverage
Registration rate, track length, and reprojection error describe different failure
modes. Long tracks seen in several views are stronger than many two-view points.

**Not registered** lists the photos left out of the model, each with the first reason
that explains it: disabled, no or too few [keypoints](help:keypoint), no accepted pairs
(no other photo shared enough matches), in a separate sparse model, matched only to a
group the main block never reached, or matched but not placed (too few matches fit the
solved cameras). Under the list, *What to try* says what to change for each reason.
Sparse Model logs the same counts when it finishes.

The coverage map of an aerial project shows how many photos see each patch of ground, as
Metashape's image overlap does. Ground that only two photos see gets a dense cloud with
one other photo to confirm each depth; ground that one photo sees gets none. A film block
flown at 60 % forward overlap is about half two-photo ground. **Tie points** switches to
where the matches landed, which shows areas where matching found little. On an object
project the map opens **Around the object**: every direction from the point the cameras
aim at, unrolled like a world map (across is the way round, up from below to above),
coloured by the tie points' longest tracks, with the cameras as dots. An empty band is a
side no photo shows well enough to match: photograph it before building the mesh.
**Top-down** shows the tie points from above. When images were
added to the model ([Sparse Reconstruction](guide:sparse-reconstruction) ▸ Add to the
model), each run is listed with the images it added and those it could not place.
**Try again…** under the last one opens Sparse Reconstruction to add the photos still
out once more, with looser registration gates filled in (fewer correspondences, a
wider reprojection threshold); check what they place before relying on them.

Colours that mean good, warning and bad (the tiles, the health dots, residual arrows in
a photo) switch to blue, orange and vermillion with **Settings ▸ General ▸
Colour-blind-safe colours**, which a red-green colour-blind eye tells apart; the exported
report follows it. **High contrast** in the same place strengthens text and borders.

## Calibration
Inspect focal-length change, principal point, and radial distortion. Large drift or
implausible curves can mean weak camera geometry, mixed sensors, bad matches, or too
many free calibration parameters. The ± after the refined focal is how well the photos
fixed it: heights move by that share of the camera-to-ground distance. It is the
precision the solve gives with its lens model and the accuracies you entered, not a
bound on the error: check points tell you that. A nadir block without camera positions
or GCPs cannot fix the focal at all; add either, or oblique photos. When two lens terms
are strongly correlated (such as the focal and k1), the card names them: the photos tell
them apart only weakly, and an error in one is taken up by the other.

Each camera group also shows its residuals over the image: every tie point observation
of its photos, averaged in cells, each cell's mean drawn as an arrow, enlarged. Short
arrows pointing every which way are a lens that fits. A pattern is not: arrows pointing
out of or into the centre are radial distortion left over, a swirl is tangential, and
arrows all one way are a principal point or a scan frame off. Try a fuller lens model
(Sparse Model ▸ [Self-calibration](guide:sparse-reconstruction)), or check that the
group's photos come from one camera.

## Accuracy
Residuals for GCPs, camera positions, scale evidence, and reference DEM checks are only
meaningful in their stated units and frame. Look for directional or spatial patterns,
not only the average. Independent checkpoints are stronger evidence than control used
in the fit. Horizontal residuals are ground distances: the map grid's scale factor
(about 0.04 % at the edge of a UTM zone, a few percent far from a polar projection's
centre) is taken out. **Control & Markers ▸ Residuals CSV** saves every control point and
checkpoint with its residuals.

With checkpoints, the GCP tab and the exported report give the
[accuracy class](help:accuracy-class) figures a survey delivery is stated in: RMSE_H and
RMSE_V with the checkpoints' declared accuracy counted in, the mean error per axis, and
the standard's sentence once there are 30 checkpoints with declared accuracies. With
fewer, the figures are still given, marked as not compliant.

**Since the fit before**, at the top of the GCP tab, shows whether a change helped: every
Georeference (also after Adjust with GCPs, Optimize Cameras or a role change) keeps the
accuracy it reached, and the last fit is set against the one before, with what changed
between them. Only independent checks are compared: checkpoints, control points left
out in turn (four or more), and the camera positions when the fit was made to the GCPs.
A control point's own residual always shrinks when it is used, so it never counts, and
an error measured on other points than before is shown as not comparable. **Every fit**
lists the history; each fit also writes its numbers, and the ones before, to the log.

**Precision**, after a run held by camera positions, GCPs or a reference DEM, gives that
solve's own [a posteriori precision](help:a-posteriori-precision). The tiles show σ0, the
median σ of the camera positions, orientations and tie points, and the control check's
count. The first table gives σ0 for each kind of observation: well above 1, that kind is
less accurate than declared. The camera table gives each camera's σ: east, north and up
in metres, and its orientation about the camera's own axes, the least fixed first;
**Export ▸ Camera Poses** writes the same numbers as the poses' accuracies. The control
table tests each camera position and GCP against
where the rest of the solve puts it. Past 1 in *Test / limit*, it disagrees beyond its
accuracy. Failing camera positions were left out; failing GCPs are kept, so check their
coordinates and marks. Precision is not accuracy: checkpoints measure that. A model too
large to invert in the memory budget gives σ0 and the tests only, each item read against
the rest of the block as it is: that test can miss a borderline error, but does not fail
a right value.

## Dense
Review depth-map completion, valid-pixel fractions, and consistency before fusion.
One weak image is often cheaper to exclude or mask than to make every threshold loose.

## DEM vs reference DEM
**Products** compares the current DEM with an imported reference DEM: ΔZ = DEM −
reference at every DEM cell the reference covers (on a sub-grid for a large DEM).
Median and NMAD describe the bulk, RMSE includes the blunders. When the DEM records
which cells were interpolated (see [DEM ▸ Gap interpolation](guide:dem)), a tile
gives the RMSE of the cells with points and of the interpolated cells apart; the
interpolated ones usually carry most of the large errors.

**Horizontal offset** says how far the DEM sits east and north of the reference, and
**NMAD after shift** what the spread would be without it. A large offset with a much
smaller NMAD after it means a good surface in the wrong place: on slopes a sideways
shift reads as height error. It happens when the control's positions and heights come
from different references, as with Find GCPs.

**Co-register DEM…** removes such an offset: it opens
[Co-register DEM](guide:coregister-dem) with this reference and stable ground, which
moves a copy of the DEM, or the georeference, onto the reference.

## Stable ground
<!-- param: stableArea  default: All cells -->
A polygon layer (GeoJSON, GeoPackage or Shapefile) of ground unchanged between the two DEMs, such as rock,
roads or buildings; only cells inside it are compared. Without it, comparing a
historical DEM with a modern one mixes reconstruction error with real change.

## Area
<!-- param: area  default: Whole DEM -->
A polygon layer limiting the comparison to an area of interest; a cell must also lie
in **Stable ground**. A block's margins are usually its weakest part, so the figures
inside the area can differ a lot from the whole DEM's.

## Export report
Export produces a self-contained HTML report with no external assets or scripts. Open
it in a browser and print to PDF if needed. It captures the current state, so export it
after the final reconstruction and alignment.

**Save summary image** saves a PNG of the 3D view, as it is in front, beside the
project's name, where the photos were taken and its main figures: photos aligned, tie
points, the mean reprojection error and, with GCPs, the checkpoint error. It is made
in the browser and only saved, for you to show or share as you choose.

**Report language**, beside Export, sets the language the report is written in, with
that language's numbers and dates. It starts as English, whatever the interface
language, since a report is often handed to people who read another; the choice is
kept for the next export. Names, settings and symbols stay as they are.

Under **Runs** it lists each stage the project ran, with the settings it last ran with
and its wall time where the run recorded one (for Detect Features, the last run's, with
how many photos it covered when that is fewer than all). The sparse section has a chart of the tie
points by how many photos see each: a block with many two-photo points and few long
tracks is held together loosely. **Products** shows small pictures of the main DEM and
orthophoto.

It ends with **Methods and references**: each step the project ran, how, and the papers
it follows, for the methods section of a paper or report. About ▸ References lists every
method WebSfM implements, and About ▸ **Methods** opens the full description of each; the
end of each step's guide article says in short which method it uses.

## For experts
<!-- methods: 11-quality-diagnostics -->
Diagnostics read from the finished model: match-graph bridges by Tarjan's low-link
algorithm, coverage as per-cell tie-point and maximum view counts, Nuth & Kääb
co-registration against a reference DEM, and checkpoint accuracy after the ASPRS
Positional Accuracy Standards (Edition 2), with the checkpoints' own survey error
included. Lens σ and correlations come from the inverse of the reduced camera system.
