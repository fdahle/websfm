---
id: command-console
title: Command Console
summary: Read the log, and type commands instead of clicking: every ribbon command, every processing step with its settings, the edits you make by hand, statistics and session tuning (Debug ▸ Flags). Scripts can do the same.
category: Start here
order: 6
---
The console at the bottom of the window shows the log and has a command line. It is open
when you first start WebSfM, and stays as you leave it. Open or close it with
**Other ▸ Console** or [Ctrl+`](key:app.console) (with the key left of 1, whatever it
types on your keyboard); [Ctrl+K](key:app.consolePrompt) opens it and puts the
cursor in the prompt. **↑** and **↓** recall earlier commands, and **Tab** completes
a command, a setting name, a stage or a name (an image, a GCP, a product …); when
several fit, it completes as far as they agree and lists them.

## Reading the log
**Pipeline** is the record of what ran: the inputs and settings of each step, every
value chosen automatically with what it was chosen from, the result of each stage, and
one closing line when a step finishes (green), with its counts and time. Warnings
(amber) say what went on without you: a fallback, a photo left out, a value clamped.
Errors (red) say what failed and what to do. **Detail** adds the lines for a bug
report: one per image, pair or iteration, and timings inside a stage. **Activity**
lists the edits you made by hand (a GCP disabled, a product renamed); hover the **▸**
of a line to see the console command that does the same. The badge before a line is
its source, the part of WebSfM it comes from (Detection, Matching, Sparse, Dense,
Products …); **Filter** shows only some. **Save TXT** writes the Pipeline lines, with
Activity and Detail when you tick them.

While a step runs, the log stays readable (scroll, filter, Detail, Save TXT) beside the 3D
view, where you can look around the model. The ribbon's commands that only show or read
(the view's camera and display, the Evaluate tab's Quality Report, help) work too; the
rest wait for the run and say so, and so do the edits in the sidebar, the views and the
Quality Report, the command line and **Clear**.
The progress card sits in the view's corner; **–** shrinks it to a bar and a click on the
bar brings it back. With the console closed, **Show log** on the progress card opens it.

## Ribbon commands
Every ribbon command is a console command, with the same prerequisites: a command
that is greyed in the ribbon is refused here with the same reason. Type its short
name (`detect`, `dense`, `decimate`, `contours`), its id (`crop-mesh`), or its id
as words (`crop mesh`, `export measurements`). The list is taken from the ribbon
itself, so a new button is a command as soon as it exists. **help** lists the
common ones by ribbon tab, **help tools** (or any tab) lists a tab, **help all**
lists everything, and **help** followed by a command shows its usage, where it is in
the ribbon and what it needs. The display steppers take a value:
`point size 4`, `camera size 1.4`.

## Run stages and workflows
`run detect match sparse` runs those stages in order through the
[workflow runner](guide:workflow-builder). An explicit run always runs: stages whose
output exists are run again. Every step a workflow can run unattended is a stage:
`detect`, `match`, `sparse`, `depth`, `dense`, `dem`, `ortho`, `mesh`, `texture`, and the
Tools steps `masks`, `imagequality`, `gradual`, `optimize`, `filter`, `normals`, `icp`, `classify`,
`section`, `clean`, `smooth` and `decimate`. A stage takes
its settings after it as `key=value`, the same settings the Workflow Builder shows:
`run dense minViews=3 mesh preset=high trim=strong`. `detect`, `match`, `sparse`,
`depth`, `dense`, `dem`, `ortho`, `mesh` and `texture` also take the rest of their dialog's settings, those under Show advanced settings
(`run match strategy=preselect preselectMethod=footprint minOverlap=20`; a list of choices
is written with commas, `run dem points=classes classes=2,6`); a field the dialog
leaves blank for the run to decide is `auto` (`run depth minConsistent=auto`). A setting left
out keeps its default. **help run dense** lists a stage's settings, their values and defaults.
The Tools edits and `texture` work on what the stage before them on the same line made,
else on the main dense cloud or mesh: `run decimate targetMode=count targetTriangles=200000 texture`
textures the decimated copy, while `texture` typed on a line of its own textures the main
mesh (`run texture decimateTo=200000` decimates it first).

`run workflow Full pipeline` runs one of the project's saved workflows by name
(the start of the name is enough) with its own settings and policies. When it waits
(an interactive block, or "reuse existing output?"), the console says so: type
`continue`, `reuse` or `stop`. `stop` also cancels a running stage. A workflow whose
inputs are missing is refused with the reason, as Preflight shows it.

## Statistics
`stats` prints the project's counts: images and keypoints, matched and verified
pairs, the registered cameras and points of the sparse model, dense clouds, meshes,
the DEM and orthophoto, control points, saved measurements, and the frame the
numbers are in. `stats matches` describes the match graph: the inliers per pair,
the images with no verified pair, the weakest pairs, the pairs you excluded and, after
Sparse Model, its check of every pair, naming the pairs that may be false matches.

## Edits by hand
What you change by hand in the sidebar, the tables or a right-click menu can be typed
too, as `<what> <action> <names>`:

- `image enable|disable|rename`, `group create|rename|remove|add|ungroup`
- `sensor set <sensor> kind=film focalMm=153.2`, `sensor film`, `sensor assign`, `sensor new`
- `product main|rename|remove|show|hide`, and `product style "DEM 1" hillshade=true` for a
  DEM or orthophoto
- `layer rename|remove|show|hide` for vector layers, and `layer box west south east north`
  to add a search area of a box in degrees (a west above the east reaches over the 180°
  meridian: `layer box 179.9 -17 -179.9 -16.9`)
- `gcp add|set|role|place|discard|enable|disable|remove`, `scalebar add|enable|disable|remove`
- `line3d add|mark|unmark|remove-point|kind|rename|remove` for the lines of
  [Digitize 3D](guide:digitize-3d): `line3d mark "Ridge" 1 IMG_0012 2040 1310` marks its first
  point at that pixel
- `region set|clear`, `orientation clear`, `matches remove`, `template save`
- `fiducial accept|reject <image> <slot>` for a mark waiting for review, and
  `fiducial accept-above 80` to accept every waiting mark at 80 % confidence or more

`pair disable IMG_0012 IMG_0013` excludes a verified pair from reconstruction, as the
Matches list does, and `pair enable …` restores it; the change applies to the next
sparse reconstruction. `select IMG_0012` selects an image in the sidebar. A name need
only be long enough to be unique; put a name with spaces in quotes
(`gcp disable "GCP 12"`). **help edit** lists the edits with their arguments, and
**help gcp** (or any of them) one kind. Each edit appears in Activity as it does when
you click. While a step runs, an edit to the project waits for it, as the app does;
showing, hiding or styling a product or layer and the saved views work at any time, and
a workflow paused for you takes the edits it waits for.

## Session tuning
`set` changes an internal tuning value that no dialog shows, for this session only:
`set sfm.minPnpInlierRatio 0.5` prints the old and new value and applies to the next
Sparse Model run. `sfm` holds the reconstruction values (Debug ▸ Flags lists them all,
including the [bundle adjustment](help:bundle-adjustment) solver under
`sfm.baSolver.…`), `detect` the feature detection values, `match` the matching ones and
`mesh` the Mesh values the run takes from its settings (the tile size, the input thinning,
hole refill and stray points), applied to the next Mesh run, and `depth` the [depth map](help:depth-map)
values the run takes from its settings (the coarsest pyramid level, the window weights and
step, the smallest source angle, the planar prior's anchors and sweeps); a run with a
changed one computes its maps again instead of keeping saved ones. `fuse` holds the
dense cloud values of fusion (how far views may disagree, how many
views a point is checked in, the lone-point test, how far an automatic cell and sample
step may grow), applied to the next Dense Cloud run. `set sfm` lists the keys and their
values, `set` alone lists what you changed, `set sfm.minPnpInlierRatio default`
puts one back and `set default` puts back all of them. The value must have the
default's type (a number, true or false, or text), and a value with a fixed set of
choices (`sfm.baPreFilterLoss`: huber, cauchy or geman-mcclure) one of them. A setting that a dialog shows is refused, with the dialog's name: set it there.
The run's log lists the overrides it used. They are not saved with the project and
are gone after a reload, unless you keep them (below).

**Other ▸ Debug ▸ Flags…** does the same with the mouse. The groups are on the left, the
values of one on the right with their defaults: a changed value is bold, with **Reset**
beside it, and under the table is the note on the selected value from WebSfM's source.
The search box finds a value by its name or its note. Each change appears in Activity with
the `set` command that makes it. While any value is changed, the ribbon shows how many
(click it to open Flags), and the Quality Report, the Project Summary and **System info ▸
Copy for bug report** list them. **Keep after reload** keeps them in this browser, never
in the project; a kept value a later version no longer has is dropped with a warning.
These are the values WebSfM is tuned with, for testing: changing one changes results.
The settings to choose for a project are in the dialogs.

## Scripting
A script running in the page (the browser's developer tools, or a test tool such as
Playwright) reaches the same steps, edits and reads as data through `window.websfm`.
`websfm.list()` gives each one's id (`run_dense` is `run dense`, `edit_gcp_disable` is
`gcp disable`), its settings with their types, ranges and defaults, and whether it removes
something. `websfm.check(id, settings)` says why it cannot run now, or nothing.
`await websfm.run('run_dense', { minViews: 3 })` runs it and answers when it has finished:
whether it worked, why not, its time, the console line that does the same and the lines it
logged. A warning does not pause a script's run; it is in those lines. The log shows
`Script › run dense minViews=3`, and the progress window says a script started it.
`websfm.read('read_log', {})` reads, `websfm.cancel()` stops. One run at a time.

A script can also start and finish a project. `await websfm.newProject({ name, type, crs })`
creates and opens one: `type` is `aerial` or `object`, and without a `crs` an aerial project
takes the UTM zone of its first photos. `await websfm.addPhotos(files)` adds photos (`File`
objects, from a file field for instance) and leaves out those the project has already.
`await websfm.importGcps(file, { crs })` imports ground control points and image marks from a
CSV, GeoJSON, GeoPackage or Shapefile, and `await websfm.importCalibration(file)` imports a
camera calibration table or Metashape calibration XML. `await websfm.saveProject()` downloads
the `.websfm` project file.
`await websfm.exportResult('cloud', { format: 'laz' })` downloads a result as Export writes it
at its defaults: `cloud`, `mesh`, `dem`, `ortho`, `poses`, `sensors`, `colmap`, `undistorted` or
`model`.

To process a folder of photos without opening the app, WebSfM's source code has a command
line: `docs/command-line.md`. To use the processing in a program of your own, in the browser or
in Node, install the npm package `websfm-core`.
