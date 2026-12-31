---
id: georeferencing
title: Georeferencing & Scale
summary: Places the model in real-world coordinates using control, camera positions, or a known distance.
category: Alignment and accuracy
order: 70
---
A reconstruction starts with arbitrary position, orientation and scale
([gauge freedom](help:gauge-freedom)). Georeferencing fits it to the project
[coordinate reference system](help:coordinate-reference-system); a scale bar gives
metric scale without a CRS.

## Choose the project CRS
Cameras, GCPs, reference rasters and products all use the project CRS. Sparse
reconstruction works in any CRS: positions are converted to a local metric frame for
the adjustment and back. DEMs and orthophotos in the project CRS need a projected CRS.
New projects start in WGS 84; when the cameras have positions, WebSfM suggests their
UTM zone (or polar stereographic near the poles), offered as one click in **Project
Settings** and the DEM and orthophoto dialogs. Any projected CRS, such as a national
grid, works as well.

## Camera positions
GPS or imported camera positions georeference the model once three registered cameras
have them. Consumer GNSS is metres off, so check the residuals. Accurate positions
(RTK/PPK) also correct the dome a nadir block can bend into; give them their real
accuracy, as the defaults carry little weight: 10 m across and 20 m in height for photo
GPS, 5 m for a position file without accuracies. A position file's accuracy columns are
recognised by names such as `sigma_x`, `accuracy_z` or `Std Dev e (m)`; check that the
import mapped them.

An RTK antenna sits some centimetres from the lens. Enter that offset per sensor with
the **GNSS** button in the **Sensor table**, in metres in camera axes (x right, y down,
z forward). Metashape's (x, y, z) is (x, −y, −z) here. Without it, expect a camera
residual about the offset's length.

Camera positions alone fix the cameras, not the focal length. In a block of nadir
photos at one flying height, a slightly wrong [self-calibrated](help:self-calibration)
focal length moves the ground up or down by the same share of the flying height, and
the residuals cannot show it ([focal–height correlation](help:focal-height-correlation)).
Sparse Model warns when survey-grade positions alone hold such a block (their heights
spread by under 5 % of the flying height), and Quality Report ▸ Calibration says how far
0.01 % of focal moves the heights. For heights to a few centimetres, add a few GCPs as
control, some oblique photos, or a second flight at another height, or hold a calibration
from a block flown with control (**Import ▸ Calibration**, or **Estimated** ▸ **Use for
next run** in the Sensor table); keep some GCPs as checkpoints to measure it.

After the solve held to them, Sparse Model tests each camera position against where the
photos put it (the [control check](help:a-posteriori-precision)). One far off, such as a
GNSS jump or a wrong row, is left out and the model solved again, and the log names it.
When many disagree together, none is left out and a warning points at a shared cause: a
datum, the antenna offset or a time offset. GCPs that fail the same test are named and
kept. Quality Report ▸ Accuracy ▸ Precision lists every one.

Positions along one straight line (a single strip, a corridor) do not fix how the model
is rolled about that line. In an aerial project the photos looking down fix it, as do
orientation angles (omega, phi, kappa) imported with the positions; otherwise
Georeference refuses and asks for GCPs or a second strip.

## Ground control points
A GCP is used once it has X, Y and Z, an **Accuracy**, and marks in at least two
registered images; use at least three, spread over the area and its height range. The
GCP table's **Status** column, and a ⚠ in the sidebar, say what a point still lacks.
**Accuracy** is how well the coordinates are known: pick how you measured them (RTK
fixed, RTK float, total station, picked off a map), or type σ X/Y/Z. **Height datum**
records what Z is measured from: *Ellipsoidal* for RTK or GNSS heights, unless the
receiver was set to a geoid; *Other geoid / national* for heights above sea level from
a survey sheet. It does not stop a point being used; it lets heights from different
sources be converted. Once three or more can be used but the model is not
georeferenced with them, the table and the sidebar say so: **Georeference** with
**Adjust with GCPs** lets the cameras and the lens follow them. With four or more as control,
**Adjust with GCPs** also refines the focal length and lens, which a nadir block cannot
fix by itself; with three it keeps them, and heights can be off by the focal's error.
Keep some as checkpoints for an honest accuracy test.

**Import ▸ GCP File** reads a table of point names and coordinates, optionally with
image marks (image name, pixel x/y). Check the columns it guessed before importing. It also
reads GeoJSON, GeoPackage and Shapefile: points become GCPs, with their heights,
polygons a polygon layer and lines a line layer in Reference Data (roads, breaklines or
contours from elsewhere, to compare with the model on the map). Pick a shapefile with its
.dbf and .prj beside it, or as a .zip. The file's coordinate system is taken when it names
one; otherwise pick it in the import dialog.

A GCP list in the OpenDroneMap format (`gcp_list.txt`) is read as such. Its first line
names the coordinate system (`EPSG:32617`, a PROJ string or `WGS84 UTM 17N`); each further
line is one mark, `x y z pixelX pixelY photoName [pointName]`, separated by spaces or tabs,
with pixel 0, 0 at the top left corner of the photo. A point name starting with `CHK-` makes
a checkpoint, and lines without a name that share their coordinates are one point. The list
holds no accuracies, so the dialog asks how the points were measured. Lines it cannot read
are listed with their numbers. A mark whose photo name fits more than one photo is put on
none: a dialog asks which photo it is on, and until then the mark is not used.

To
mark points, open an image and choose **Reconstruct ▸ Georeferencing ▸ Edit GCPs** (or **Edit
GCPs** on the photo's own tab); with the 2D map or a reference raster in front, the same button
places the surveyed points there. Right-click adds a
point directly. A point added in a photo has no coordinates until you type them in the GCP
table or place it on the map; until then it is not used as control. Once it is marked in two
photos of a georeferenced model, its empty cells show greyed where the model puts it, to help
you find it. A point placed on the map takes Z from a reference DEM that declares its vertical
accuracy.

## The GCP view
Double-click a GCP in the sidebar to see its marks side by side, each zoomed around its
crosshair; drag in a square to move a mark. Below them, dashed squares show the photos it
is likely in but not marked yet: where the model puts it, from two or more marks, or from
its X, Y and Z once the model is georeferenced. Click where the point is (or drag the
crosshair onto it) to mark it there; **✓** marks it at the crosshair, **×** hides the
square. From the keyboard, one square is highlighted: the detected marks first, then the
likely places, and once none is left the marks you placed: the arrow keys move its crosshair by a
pixel of the photo (**Shift** by ten), **A** puts the mark there (or accepts a detected
mark, or marks a likely place where its crosshair is), **X** removes or hides it and
**S** moves on, so a point can be marked without the mouse.

## Method
<!-- param: method  default: Adjust with GCPs when three are marked -->
**Adjust with GCPs** re-runs bundle adjustment with the control: the stronger choice,
but it outdates the depth maps and products. A GCP or camera position far off the others
pulls with a bounded force, and the log names it. **Hold to a reference DEM** re-runs it
with the tie points held to a reference DEM as well (below). **Transform only** moves,
rotates and scales the model, keeping its shape: quick, and nothing needs rebuilding.

## Hold to a reference DEM
A block held only by drone GPS, or by a few GCPs, can bend: it domes or dishes by
metres at its edges while every residual looks fine. **Hold to a reference DEM**
rebuilds the sparse model with each tie point over stable ground pulled toward a
reference DEM's height ([reference DEM hold](help:reference-dem-hold)), so the block
keeps the ground's shape. GCPs still place it. Placed by camera positions alone, its
height is set between them and the DEM by their accuracies, so loose drone GPS
heights give way to the DEM. Use it for blocks without good control and for historical
photos. The ground then comes out at the DEM's height; if the focal is slightly off, the
cameras sit a little below their GPS heights, as they should over ground placed right.
Where the photos disagree with the DEM by metres (cliffs, an active pit, a coarse DEM on
steep rock), the hold stays soft and changes little. A few GCPs kept as check points show
what it did.

## Reference DEM to hold
<!-- param: holdReference  default: The first imported -->
The DEM the tie points are held to: a lidar survey or a global DEM. **Fetch** gets a free
one around the camera positions and GCPs: the [Copernicus DEM](help:copernicus-dem) for all
land, or [GEM-15](help:gem-15), finer and newer but not everywhere (its terrain for open
ground, else its surface). Declare the [vertical datum](help:vertical-datum) of a DEM of your
own and of your control, so the heights are converted; otherwise the DEM only holds the
shape, and your GCPs or camera positions alone set the height.

## Height uncertainty
<!-- param: holdSigma  default: The DEM's vertical accuracy, else 2 -->
How far, in metres (1σ), a tie point may sit from the reference's height. It starts at
the DEM's declared vertical accuracy. Thousands of tie points average the DEM's noise,
so even a loose value takes out a bend; lower it for a lidar DEM. Where the DEM
disagrees with the photos by more (cliffs, trees, changed ground), the hold uses that
disagreement instead, and the log says so.

## Stable ground to hold
<!-- param: holdStable  default: Everywhere -->
A polygon layer of ground unchanged between the photos and the reference: rock, roads.
Only tie points inside it are held. Without one, points far from the DEM's height are
left out on their own, but a large change (a glacier, a new pit, forest in a surface
model) is better excluded with a layer.

## Scale bars
For an object or a local model, mark two points and enter their measured distance.
Several scale bars reveal marking errors. Scale bars give metric units, not a CRS.
While you mark a point, a Scale bar toolbox shows how many photos it is marked in;
**Back to scale bars** returns to the dialog, and it reopens by itself after the second
photo.

## Verify accuracy
Check GCP and camera residuals in the Quality Report. A low residual proves little when
all control lies in one corner or one plane; look for patterns and use checkpoints.

## Reference raster alignment
Imported GeoTIFFs are placed as GDAL reads them. A reference DEM larger than the
browser can hold (about 23,000 cells a side) is read only around the project's images
and GCPs, coarser if needed, and the log says so. Without positions it is refused:
import a coarser or cropped copy (`gdal_translate -tr` or `-projwin`).

## Pick GCPs off a reference raster
Without survey data, a georeferenced orthophoto and DEM can stand in, often the only
option for historical images. Open the raster from **Reference Data**, right-click a
feature you can also find in your photos and choose **Add GCP here** (or **Move
<name> here**), or turn on **Edit GCPs** on the raster's tab and click: the GCPs show as
rings, and a click places the selected one or a new one. X/Y is the clicked point, with σ
of one reference pixel. Z is read from a reference DEM when it declares a vertical
accuracy. Then mark the point in at least two photos. A point marked in only one photo still
holds that photo in Sparse Model (often the case at the ends of a strip), but Georeference
fits only points marked in two or more.

## Height datums
Every GCP and reference DEM declares its [vertical datum](help:vertical-datum): in the
GCP table's Uncertainty column or on import, and with **Accuracy & datum…** for a DEM.
Declaring a datum doesn't change the numbers; **Convert heights to…** in the GCP
toolbar does (ellipsoidal, EGM96, EGM2008). Heights read from a DEM are converted to
the GCP's datum. Control in mixed datums biases the fit, and the log warns.

Some drones write the height above their take-off point as the photos' GPS height. The log
says so when the photos are added. With GCPs that does no harm: they set the heights. Without
them, the whole model lies too low by the ground height at take-off.

## Reference raster accuracy
<!-- param: horizontalAccuracy default: unknown -->
Right-click a raster in **Reference Data** ▸ **Accuracy & datum…** to declare its
**horizontal accuracy**, the 1σ error of its positions in metres (CE90 ÷ 2.15). For a
DEM, also its vertical datum, vertical accuracy and any vertical offset. GCPs taken
from the raster inherit these accuracies.

## Find candidate GCPs from a reference orthophoto
Build an orthophoto, import a georeferenced reference raster, and open **Reconstruct
▸ Find GCPs**. It aligns your orthophoto to the reference [coarse to
fine](help:coarse-to-fine): first the whole image within the **Search area**, then
tile by tile, and proposes tie points that match a reference feature as control.
A part of the block that ends without a candidate is searched again, with larger tiles
and a wider reach, and so is a stretch of its edge whose nearest control lies far inside;
that search takes only a few candidates from each tile, so one tile's local error cannot
pull the block.
If a part still has none, the summary and the log name it: control on one side only
lets the block tilt about it, and the block bends past its last control, so mark a GCP
there by hand.

The result table lists each candidate with a **Confidence** (to order your review, not
to accept blindly; **Select confidence ≥ 50 %** ticks those rows), its **Residual**
and its **σ XY** from the reference's pixel size and accuracy. Click a row for
side-by-side close-ups and keep only candidates on the same stable feature. Fill
heights from a reference DEM in step 4, mark some as **Checkpoint**, and **Add
candidates** imports the ticked rows.

It can fail on heavily changed scenes, references with very different radiometry, or
a small block in a large reference without positions; crop the reference then, or
mark control by hand.

## Sentinel-2 reference
Without a reference raster of your own, **Sentinel-2…** fetches a free
[Sentinel-2](help:sentinel-2) image (10 m, true colour) of the search area. **Search
scenes** lists the scenes, best first: full coverage, then least cloud, then newest.
Click one to see its whole tile with a box on the part that will be read; **Fetch**
imports that part as a reference orthophoto with σ XY 8 m. Prefer a scene from the
same season as the photos.

The **Area** line says what the search area comes from, its size and where its centre
is: check it when nothing is found. A search that lists no scene says why: either the
area has scenes, only none under **Max cloud** or between the dates, or Sentinel-2 has
none of it at all, which means the area is in the wrong place (Sentinel-2 images land
and coastal waters, not the open sea). A GPS tag of 0, 0, which a camera writes without
a fix, does not count as a position.

## Mark the search area on a map
When the project doesn't know where the photos are, or knows it wrongly, **Mark on a
map…** (under Search area, and in the Sentinel-2 dialog) lets you show it. Type a place
and press **Find**, or type coordinates ("52.0116, 4.3571", latitude first, as map
sites copy them), then click two opposite corners of the area on the satellite or street
map. The box becomes a polygon layer in Reference Data, chosen as the search area. Only
a place name leaves WebSfM: it is looked up on OpenStreetMap's Nominatim when you press
Find.

## Max cloud
<!-- param: sentinel2Cloud  default: 20 -->
The most cloud a scene may have to be listed, in percent of its whole 110 km tile.
Cloud elsewhere on the tile doesn't matter, so raise it when nothing is listed and use
the preview to check the area. **From** and **To** limit the dates.

## Search area
<!-- param: searchArea  default: Auto -->
Where in the reference to look. **Auto** takes the best the project knows: the
orthophoto's georeferenced footprint, the photos' footprints, their GPS positions,
else the whole reference; the line under the field says which. Footprints work best;
**Compute footprints…** makes them from poses ([Footprints from
poses](guide:footprints-from-poses)). A polygon layer limits the search to its
polygons; **Mark on a map…** draws one.

## Coarse matcher
<!-- param: coarseMatcher  default: Auto -->
What aligns the whole orthophoto first. **DISK** or **SuperPoint + LightGlue**
(learned; Auto takes SuperPoint when its weights are installed) match across decades
and sensors, such as film against a satellite image. **SIFT** is quickest, for similar
images such as a recent drone survey against a recent orthophoto. **Terrain** fits the
sparse cloud to a reference DEM by [ICP](help:icp) where no image matches (snow,
cloud), from a start within a few hundred metres; it is less precise than an image
matcher.

## Reference band
<!-- param: referenceBand  default: Mean of bands 1–3 (RGB) -->
Which band of the reference is matched. The mean of bands 1–3 suits panchromatic film
against a colour image; a single band can match better for infrared film.

## Candidates
<!-- param: candidates  default: 90 -->
How many candidates to propose, spread evenly over the block. More, well-spread
candidates hold the model's tilt better; fewer suit a block with little stable ground.

## Stable ground
<!-- param: stableArea  default: Anywhere -->
A polygon layer of ground unchanged between the photos and the reference (rock,
buildings). Only candidates inside it are kept. Use it whenever the photos are older
than the reference: points on glaciers, river banks or pits have moved since. A part
of the block with no candidate inside the layer keeps the ones outside it, since a side
without control lets the block tilt; the log names them, so check them for change.

## Role
<!-- param: role  default: Control point -->
A **Control point** takes part in the fit. A **Checkpoint** is left out, and the
Quality Report measures the model's error at it, the honest accuracy test. Keep about
one in five as checkpoints when you have enough.

## For experts
<!-- methods: 6-ground-control-points--georeferencing -->
Transform only fits a 7-parameter similarity by Horn's closed-form absolute orientation,
in a local metric frame that divides out the projection's scale factor. Adjust with GCPs
re-runs bundle adjustment with camera-position priors and GCP anchors weighted by their
full precision matrices, Huber-robust in σ units; Hold to a reference DEM adds rank-one
height anchors on tie points.
