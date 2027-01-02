# Changelog

Notable changes to WebSfM. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- **Results as a web page.** Export ▸ Web Page writes the orthophoto, the DEM, a mesh and a point cloud as a small website that you put on any web host and share as a link. Visitors see a map and a 3D view in any current browser, on a phone too, read positions and heights, and measure distances and areas, without an account or WebSfM. A second raster — an imported reference orthophoto or DEM, or a second DEM of the project — can be added with a draggable before-and-after divider and an optional DEM of difference, and visible contour, line and polygon layers can be shown on the map. WebSfM uploads nothing: the export is one .zip to unpack on the host. The photos are never in it, and where they were taken, a street map from another site and the files for download are only added when you ask for them. The dialog shows how large the page gets and says when it is too large for common free hosts.
- **Lines and polygons in 3D, drawn in the photos.** Tools ▸ Measure ▸ Digitize 3D shows two photos side by side: click a point of a roof ridge, a kerb or an outline in the left one and the same point in the right one, and WebSfM computes where it lies in 3D. The second photo is picked for the point, turned the same way up and zoomed to the place, and a dashed line shows where the point must be. A point turns green once it is in 3D; one whose photos disagree, or look from too narrow an angle, is marked as uncertain and says why. The lines show in the 3D view and on the map, follow the model when it is aligned or georeferenced again, and are saved with the project. Export ▸ 3D Lines writes them with their heights as DXF, Shapefile, GeoPackage, GeoJSON or KML.
- **A warning for heights above take-off.** Some drones write the height above their take-off point where a photo's height above sea level belongs, and a model placed by such photos alone lies too low by the ground height there. The log now says so when the photos are added. With ground control points the heights are right either way.
- **WebSfM from the command line.** One command turns a folder of photos into a point cloud, DEM, orthophoto, mesh or `.websfm` project file without opening the app, for processing many flights the same way. It comes with the source code, takes the steps as the console's `run` does, can load ground control points and a camera calibration file before running, and with `--save` writes a `.websfm` project file ready to open in the app afterwards. It runs the app itself in a browser without a window, so the results and the log are the app's.
- **A finer, newer reference DEM to fetch.** Beside the Copernicus DEM, Georeference ▸ Hold to a reference DEM and Co-register DEM can now fetch GEM-15, Google's free 15 m elevation model from recent satellite images, as a surface with roofs and trees or as bare ground. It is experimental and does not cover every country, so the Copernicus DEM stays the first choice in the list; where GEM-15 has no heights, the message says so. Where drone GPS alone places a model, Quality Report ▸ Accuracy now says that its height can be metres off, and offers to hold it to such a DEM.
- **The processing as a library for your own programs.** `npm install websfm-core` brings WebSfM's processing, from detecting features to the orthophoto and the textured mesh, into any JavaScript program, in the browser or in Node. It is the code the app runs, without the interface, and installs nothing else. It is a preview: its interface may still change.
- **Scripts can start and finish a project.** A script in the browser can now create a project, add photos, ground control points and camera calibration to it, export results and save the `.websfm` project file, beside running the steps. Command console ▸ Scripting lists the calls.
- **OpenDroneMap GCP lists.** Import ▸ GCP File reads a `gcp_list.txt` with its coordinate system, its photo marks and its checkpoints, the points whose name starts with `CHK-`. The dialog asks how the points were measured, because the list holds no accuracies, and names the lines it cannot read.

### Changed
- **Measurements are under Export ▸ Geometry.** Export ▸ Measurements moved from Products to Geometry, beside the point cloud and the mesh, because measurements can be taken on any layer, not only on a DEM or an orthophoto. What it writes is the same.

- **A GCP mark that fits several photos waits for you.** When the photo name of an imported mark fits more than one photo, as when two flights number their photos alike, WebSfM asks which photo it is on instead of taking the first. Until you choose, the mark is not used and is listed under the GCPs in the sidebar.
- **A project open in another tab asks you to close it there.** Opening it a second time showed an error; now you can close it in the other tab and choose Try again. If the last project is open elsewhere at the start, the project list comes up.
- **WebSfM's logo in About.** Other ▸ About shows the logo of the browser tab and the installed app, instead of a plain cube.

### Performance
- **Faster SIFT matching on the GPU.** Match Features compares SIFT descriptors on the GPU in the compact form they are stored in, which takes clearly less time per pair of photos, with exactly the same matches. It also needs a quarter of the graphics memory for them. Learned descriptors, and SIFT from projects made before the compact form, are matched as before, as is everything in a browser without the instructions for it.
- **Large dense clouds start sooner when memory is tight.** When a cloud at full density would not fit the memory budget, Dense Cloud now finds the point spacing that fits with one more pass over the depth maps, instead of two for every spacing it tries. The cloud is the same. The gain is largest where the depth maps are read from a hard disk and are too large to stay in memory, as with big film scans.
- **Dense clouds from very large depth maps are fused faster.** Dense Cloud now works through the scene from one end to the other, so neighbouring parts use the same depth maps while the computer still has them in memory, instead of reading them from the disk again. The cloud is the same. It helps where the depth maps together are larger than the free memory, most of all on a hard disk.

### Fixed
- **Holding to a reference DEM no longer changes the size of the model.** Where camera positions alone place the model and their heights disagree with the DEM, as drone GPS heights often do by metres, Georeference ▸ Hold to a reference DEM could make the model slightly too large, which moved its edges sideways. The DEM now sets its shape, and its height by moving it up or down as a whole. It is the better choice for the usual drone GPS; only where the GPS heights happen to be right does it give something up, as the DEM then no longer corrects a slightly wrong focal length. Models placed by ground control points, and photos without a known focal length, are held as before.
- **Point clouds in 3D Tiles keep their colours.** Clouds from Export ▸ 3D Tiles looked washed out in viewers that follow the glTF standard. Their colours are now written as the standard asks, as those of meshes already were, which makes the files a little larger.
- **Projects over the 180° meridian work throughout.** For a block in Fiji, the Aleutians or Chukotka, the search areas, reference rasters, footprints and exports that took the area for a band around the whole globe now take it as it is. The Copernicus DEM and Sentinel-2 images are fetched from both sides of the meridian, a search area can be drawn or typed over it, a reference raster in degrees or Web Mercator is read and drawn on both sides, one of the whole globe too, the map of a project in such a coordinate system shows it in one piece, footprints and volumes on the background terrain use the terrain at its full detail, web map tiles hold only the tiles of the orthophoto, and a STAC Item's footprint and exported polygons, lines and measurements are cut at the meridian, or closed around a pole, as GeoJSON asks.
- **Sentinel-2 scenes that cannot be downloaded are no longer offered.** The catalogue lists some scenes only as files a browser cannot read, at times as the best match, and fetching one failed. They are now left out, and where no other scene is left, a newer edition of the catalogue is searched, which also covers places that had none.
- **An orthophoto on a flat plane no longer tilts.** With Plane as its surface, a plane far above or below height zero could come out tilted when buildings or stray points were left out of it, and most of the orthophoto stayed empty. The plane now follows the ground at any height.
- **Very large reference DEMs are drawn in the right place.** The map could show another part of the file where a DEM too large to read whole was read only around the project. It now shows the part that was read. Heights taken from the DEM were not affected.
- **Undistorted photos and their tie points match again for moving cameras.** Export ▸ Undistorted Images corrects photos solved with a rolling shutter for the camera's motion, but left the tie points where the uncorrected photos show them, off by up to a few pixels. They are now moved with the photo, for tools that start from the tie points or check the cameras with them. Cameras, photos and the points themselves were right.
- **OpenMVG opens the exported project.** OpenMVG refused the file that Export ▸ SfM Project writes for it, because it lacked numbers OpenMVG keeps for every photo and camera. They are now in it.
- **Every camera of an OpenMVG project keeps its lens on import.** OpenMVG names a lens model only at the first camera that has it, and WebSfM read the later ones as having no lens distortion. Import such a project again to get the lenses.
- **A warning when an export format loses part of the calibration.** OpenMVG and NVM keep one focal length per camera; when a camera has a different one along the other axis, the export now says how many pixels that costs, and which format keeps both.
- **No false warning about the principal point of film scans.** Sparse Model compared the principal point of the calibration certificate with the middle of the whole scan, border included, and advised to change a calibration that was right. For scans with fiducial marks that comparison is left out.
- **No more gaps along the frames of film scans.** Where one of three photos showed only its frame or a masked area, the dense cloud still asked for two photos to confirm the ground, which left bands without points in the cloud, the DEM and the orthophoto. A masked photo is no longer counted there. Compute the depth maps again to fill the gaps; photos without masks give the same result as before.
- **Project actions work on the start screen.** The items of a project's ⋯ menu (Rename, Duplicate, Delete) did not react to a click while the start screen was open, only in the project list of an open project. They now work in both.
- **The Quality Report's overview lines up.** A row with a button, such as GCP File, had its arrow further left than the other rows; the button now sits before the arrow.
- **Cameras stay put after editing the sparse model.** Gradual selection and Optimize cameras forgot, after a first edit, how strongly Sparse Model had weighted the tie points and that the bands of a multispectral camera belong together, so a second edit could shift the model. Both are now kept, also in saved projects. Thanks to the DroneDB developers, who found and fixed this and most of the bugs below in their fork, and wrote the import of GCP lists.
- **A georeference survives reopening after a change of coordinate system.** In a project whose coordinate system was changed after its photos came in, opening it again could drop the georeference and mark the DEM and orthophoto as outdated.
- **GCP accuracies count in projects in degrees.** Accurate GCPs in a longitude and latitude project were treated as having no accuracy, so they did not hold the model.
- **Classify Points works on very large clouds.** Vegetation and buildings stopped with an error on clouds with many millions of occupied cells. There is no such limit any more, and a cloud too large for one worker is classified on several, with the same result.
- **Classes of large clouds are right after reopening.** Classes and other attributes of a very large point cloud could be mixed up when the project was opened again. The saved files were right, so opening the project now shows them correctly.
- **A large mesh finishes, or offers a lower quality.** A surface too large for the first solver could fail although the larger one had room for it. It now goes on there, and where the browser has none, WebSfM offers to build the mesh again at a lower quality.
- **Meshes of objects need less memory.** Build Mesh takes up to half the memory for the same surface, and an object seen from all round no longer runs out of it at a depth that a terrain of the same number of points passes. WebSfM also tells beforehand how much a mesh needs from its shape, so a large one goes to the larger solver, or is built in tiles, at once.
- **A DEM right after a large dense cloud.** The DEM could fail while the cloud was still being prepared for display. It now waits for that, and cancelling the DEM leaves the preparation running.
- **The sensor size is read right when a photo gives it in centimetres.** Some cameras write the resolution of their sensor per centimetre or micrometre, which was taken as per inch, so Sparse Model started from a wrong focal length. Photos already in a project need no new import.
- **A photo between two others in a line is no longer placed by chance.** Where only the directions to two aligned photos could place a photo, and it lay on the line between them, its position along that line was a guess that could be accepted. It is now left out, as it already was when both were on the same side.
- **A photo that lost all its tie points no longer stops the adjustment.** Sparse Model and Optimize cameras could fail when a filter had taken every tie point of a photo. The photo now keeps its position and the others are adjusted.
- **Very large georeferenced point clouds are exported to COPC where they are.** Past roughly 90 million points, the COPC file held positions near zero instead of map coordinates. The same is fixed for a point cloud that is still that large after thinning it on import; export or import such a cloud again.
- **All matches are there after reopening a project.** When the last pairs of a matching run ended without a result, the project could open with no matches at all. They are now saved completely, and a project saved that way before opens with its matches again; run Match Features with **Match only new pairs** to try the few pairs that were left out.
- **Continued depth maps of large photos no longer seem stuck.** A Depth Maps run of the Full method that was stopped in its geometric pass and continued could compute one map on the processor for many minutes, to compare it with the graphics card. That pass now stays on the graphics card.
- **Photos are detected again after a closed tab.** When the tab closed or crashed during Detect Features, the photos in progress stayed marked as running, and every later run skipped them. They are now detected by the next run, also in projects saved that way before.
- **A full disk no longer empties a photo's features.** When saving the features of a photo failed, an empty file stayed behind, and Match Features took the photo for one without features although they were still in memory. Nothing is left behind now, and the features in memory are used.
- **Retry saves the project as it is now.** After a failed save, Retry under Unsaved changes could write an older state over a newer one, count a point cloud or mesh as saved that was not, or bring back a deleted DEM or orthophoto. It now saves what the project holds when you press it.
- **Matches and features stay together after a crash.** When the tab closed or the disk filled up while photos were detected again or features were imported, a project could keep matches or descriptors of the earlier detection beside the new keypoints, and Sparse Model used wrong matches without a warning. Such a photo now counts as not detected until all of its new features are saved.
- **Continue detects every photo that was not saved.** After a crash during Detect Features, Continue could take a photo as done whose new features had not reached the disk, and keep its earlier ones. It now goes by what is saved, also after a full disk.
- **A move between the browser and a folder is whole or undone.** When a move could not be finished, as on a full browser storage, the project could end up half in each place. It now stays where it was, and the same folder can be picked again. The move to a folder also works when the browser storage takes nothing more.
- **The map's credits can be opened again.** In the 2D view the bug-report button covered the small button that names the sources of the background map; the two now sit side by side.
- **The assistant's Send button is free.** The bug-report button covered part of it; while the assistant is open, the bug-report button now sits to the left of its panel.

## [1.2.1] — 2026-12-27

### Changed
- **Clearer licensing of two numerical routines.** Two small routines that followed a textbook whose license does not allow its code to be passed on are replaced by freely licensed ones; results stay the same in practice. They serve the relative pose of two photos and the scoring of matches. Other ▸ About ▸ Licenses now also credits JAMA, CSF and MAGSAC++. Thanks to the DroneDB developers, whose license review of their fork pointed this out.

### Fixed
- **The project list is no longer lost when its file cannot be read for a moment.** A save that met the list held by another program, or damaged, took it for empty and wrote a list without your projects; it now waits, tries again and otherwise says the change is unsaved. A list already lost is rebuilt at the next start from the projects in browser storage, and a project kept in a folder comes back with Open existing ▸ Project folder.
- **Large orthophotos and DEMs export at their own size again.** Export could refuse a raster at the largest size WebSfM builds, although its cell size was left as built, because rounding counted one column or row too many. The same rounding could add an empty column or row to an export at another cell size, on whole cells or in another coordinate system, and build a raster one cell past the size limit; a raster built that way now exports as built too. Thanks to @lukashelmke for the report and the fix ([#38](https://github.com/fdahle/websfm/issues/38)).
- **Reference rasters are kept when their list cannot be read.** A project whose list of reference DEMs and orthophotos was held by another program, or damaged, when it opened went on without them, and the next import wrote over the list and later deleted their files. The list is now left as it was, or set aside if it is damaged, and the files stay.
- **Saved matches are kept when they cannot be read.** A project whose saved matches were held by another program when it opened looked as if it had never been matched, and the next save wrote over them. They now stay on disk, a notice says so, and reopening the project reads them again; only new matches replace them.
- **Matching again no longer loses the earlier matches.** Matching every pair again (Match only new pairs off) dropped each pair's earlier matches before the new ones existed, so a run that failed or was cancelled could leave a matched project without them. Each pair now keeps its earlier matches until its new result is there, and the closing line says how many kept them.
- **Point clouds with missing points in a PLY file import cleanly.** Depth cameras and some tools mark a missing point with NaN coordinates, and such a PLY file gave a cloud on which DEM and Filter failed and whose LAS export held points that do not exist. Those points are now left out, with the mesh triangles that use them, and the log says how many.
- **Exports at a much coarser cell size line up with the original.** Exporting a DEM or orthophoto at twice its cell size or coarser could stretch the raster slightly, by up to a few of its original pixels toward the far edges, more at coarser sizes. The reduced copy such an export reads is now placed exactly.
- **Photo names with spaces in VisualSFM and Bundler files.** An exported NVM file whose photo names held spaces could not be read by other software, and importing one gave wrong cameras. Names are now written the way VisualSFM writes them, and read back from NVM files and from Bundler's list.txt.
- **Tables with quoted cells import.** GCP, camera position, calibration and fiducial tables whose cells are in quotes, as spreadsheets and WebSfM's own exports write a name with a comma, gave no points or split the name in two. A quoted cell is now read as one, in comma, semicolon, tab and space separated files.
- **Very large keypoint and match files import.** Importing a file with more than about a hundred thousand matched points or keypoints for one photo could stop with an error. There is no such limit any more.
- **Shapefile column names keep their umlauts.** Attribute names with letters such as ö or é came in garbled from a shapefile whose table is in UTF-8 or another encoding; they are now decoded as the table's text is.
- **A failed import says so on screen.** A point cloud that could not be read, a vector file without features and a fiducial file without marks only left a line in the console; a notice now names the file and the reason.
- **Cancelling is no longer reported as an error.** Cancelling a reflectance map or the import of a large point cloud was logged as a failure, and cancelling another step while a DEM was being recoloured lost the new colours with an error. The log now says cancelled, and the DEM gets its colours.
- **Detect Features counts the photos that failed.** The closing line named every photo as done, also those whose detection had failed. It now counts the photos that have features and those that failed, and a run in which none got features closes as an error.
- **Find GCPs words its number of candidates correctly while you type.** A negative or half-typed number of candidates made the step's description read NaN. It now counts as none until the number is valid.
- **A scale bar without a usable length is never kept with one.** The console's scalebar add took a length of zero or less, and the same point twice, and kept a scale bar that could not work. It now says what is wrong, and a length that is not a positive number counts as not entered, as it does in the Scale Bars dialog.
- **A date at the end of a project's name stays in the file names.** A name such as "Flight 12.05.2026" lost its year in every exported file's name, because the year was taken for a file extension. Only a real extension is dropped now.
- **The date of the last export is kept.** When another tab changed the project list while a project was being written to a project file, Project settings went on showing the earlier export date, or none. The date is now always saved.
- **Stopping a run also closes its question about model files.** Typing stop, or a script's cancel, while a run asked to download its model files left the question open and the run waiting. The question now closes and the run ends as cancelled, and a download already going stops.
- **Photos on both sides of the 180° meridian are placed where they are.** For a block that crosses it, in Fiji or the Aleutians, the project's place could name a town on the other side of the globe and the small map after an import squeezed the track to its two edges. Both now read the longitudes around the block.

## [1.2.0] — 2026-12-22

### Added
- **Guided matching for Sparse Model.** A new advanced setting, Guided matching, searches each matched pair again once its photos are placed, along the line where a feature's partner must lie, and finds matches that look-alike features had hidden from matching. It adds tie points on repetitive façades and large blocks and often makes the cameras a little more accurate, at about half again the time of the step; it is off by default.
- **A warning before a run that will not fit in browser storage.** Detect Features, Depth Maps, Dense Model, DEM and Orthophoto estimate what they will write before they start, and when browser storage is short they offer to move the project to a folder on disk first, to run anyway or to cancel, instead of stopping halfway with storage full.
- **Automatic backups of what you enter by hand.** Deleted or changed GCPs, scale bars, sensors, camera positions, measurements, vector layers or workflows by mistake? Project Settings ▸ **Restore a backup…** brings them back. WebSfM makes the backups by itself before you change something and keeps the last 20 of each kind; each says what restoring it would bring back, remove or undo, and what you have now is backed up first.
- **Tabs keep each other's project list true.** The project list marks a project open in another tab, and a project renamed, moved or deleted in one tab shows so in the others at once, with a notice.
- **A check of a project's files.** Project Settings ▸ Project storage ▸ **Check files** finds files that are missing, with what to do about each, and files nothing uses any more, such as those of removed photos or a run that did not finish, which **Remove** deletes to win back space. Incomplete depth maps can be taken out, so that Depth Maps makes them again.
- **Datum grids for centimetre-level datum shifts.** A coordinate system whose datum shift needs a grid file, such as the British National Grid or Gauss-Krüger on DHDN, now offers **Load grid file…** under its picker: an NTv2 (`.gsb`) or PROJ GeoTIFF (`.tif`) grid replaces the metre-level Helmert approximation wherever the grid reaches (beyond it the Helmert shift still places a point), stays in the browser for every project, and is listed and removed in Settings ▸ Storage. A coordinate system that could not be used without its grid becomes usable once the grid is loaded.
- **Seamlines of an orthophoto as a GeoPackage.** Export Orthophoto ▸ **Seamlines (GeoPackage)** writes one polygon per area of the mosaic with the name of the photo that coloured it, so the seams can be checked in a GIS and the photo behind any spot found. Orthophotos built with Mosaic or Best match now keep which photo coloured each part; one built by an earlier version needs building again.
- **Best lens model in Optimize cameras.** Optimize cameras ▸ Free parameters ▸ **Best lens model (by BIC)** solves the lens as k1, k1–k2, k1–k3 and k1–k3 with p1, p2 and keeps the one the Bayesian information criterion prefers, so a simple lens is not overfitted and a complex one still gets its terms; the log lists each model's fit and the choice.
- **STAC Items for DEMs and orthophotos.** Export DEM and Export Orthophoto can write a `.stac.json` beside a one-file export, a STAC Item with the footprint, coordinate system, grid, capture dates, resolution and the product's note, for catalogues, data portals and QGIS's STAC browser.
- **Notes on photos, GCPs and products.** Right-click one and choose Note… to write down what the next person should know, such as a GCP that was moved or the light on the day; a mark beside the name shows the note on hover, and notes are saved with the project and in the project file.
- **How each step works, for experts.** The guide article of each processing step ends with a For experts box that names the method it uses, such as the kind of bundle adjustment, stereo matching or mosaic seam finding, with a link to the full description of the method on GitHub; Other ▸ About links to the description of every method.
- **Field Check.** Reconstruct ▸ Field Check checks on site, offline, that the photos align and cover the area: Image Quality, a quick alignment at the Low presets, then the Coverage map, so a gap shows while more photos can still be taken. It runs from its own dialog; **Open in Workflow Builder** puts the same steps in the builder to change them.
- **Near-duplicate photos found before matching.** Tools ▸ Images ▾ ▸ Image quality also flags photos taken one after another with nearly the same view, as a hovering drone or a burst takes them, and keeps the sharpest of each run unflagged, so Remove flagged leaves one of each. Images scored by an earlier version are checked for near-duplicates after they are scored again.
- **Next steps in the Quality Report's overview.** Each row of Quality Report ▸ Overview that has a next step has a button for it: the command that builds a missing result, Georeference for a model left in its own frame, or the GCP view on a GCP that stands out from the rest. The overview also flags that one GCP, the share of ground only one or two photos see on aerial blocks, and whether the model is georeferenced.
- **High contrast, colour-blind-safe colours and keyboard GCP marking.** Settings ▸ General has **High contrast** and **Colour-blind-safe colours** (blue, orange and vermillion for good, warning and bad, in the app and the exported report), and in the GCP view the arrow keys move the highlighted crosshair before **A** places the mark, so points can be marked without a mouse.
- **Tie points coloured by quality, and each camera's precision.** Symbology can colour a sparse model's tie points by reprojection error, number of views or intersection angle, the measures Gradual Selection uses. Quality Report ▸ Accuracy ▸ Precision lists each camera's σ, and Export ▸ Camera Poses writes it as the estimated poses' accuracies.
- **Residual vector fields per camera group.** Quality Report ▸ Calibration and the exported report draw each camera group's tie point residuals over the image as arrows, averaged in cells, so leftover lens distortion, a principal point that is off or mixed cameras show as a pattern.
- **Cameras coloured by how well they fit.** View ▸ Scene ▸ **Camera Colour** colours each camera in the 3D view by its photo's reprojection error or by how many tie points it sees, on a colour-blind-safe scale shown in the legend, so a photo that does not fit stands out where it sits in the block.
- **Planar pairs in the match list.** View ▸ Inspect ▸ Matches has an **H/F** column with each pair's homography-to-fundamental inlier ratio, and marks the pairs that are planar or a pure rotation, which link photos but cannot start a model. The ratio is now saved with the matches; matches saved by an earlier version show it after Match Features runs again.
- **LAS 1.4 and the heights' datum in point clouds.** Export ▸ Point Cloud ▸ **LAS 1.4** writes the newer point formats 6 and 7, with classes up to 255 and the CRS as WKT, for software that asks for them. LAS, LAZ, LAS 1.4 and COPC files of a georeferenced cloud now also name the heights' vertical datum when the georeference declares one, so PDAL and QGIS know whether the heights are ellipsoidal, EGM96 or EGM2008.
- **A check for mixed vertical datums.** Evaluate ▸ Accuracy and the exported Quality Report warn when the camera positions, the checkpoints or the DEM sit apart from the GCPs by about the geoid undulation at the site on every point, the mark of ellipsoidal and orthometric heights mixed, and say which side's heights look which.
- **CE90 and LE90 in the Quality Report.** Beside the ASPRS figures, the report gives the horizontal radius and the height error that hold 90 % and 95 % of the errors, from the RMSE and as observed at the points, and Evaluate ▸ Accuracy shows CE90 / LE90 as a tile. Without checkpoints, they come from the GCPs, each left out of the georeference in turn and predicted by the rest, and the report says so.
- **DEMs open styled in GIS software.** A DEM's GeoTIFF now carries its heights' unit and statistics (minimum, maximum, mean, spread and the share of cells with a height) as GDAL writes them, so QGIS stretches it to the height range at once and gdalinfo names the unit, without scanning the whole file first.
- **A pinned version says when there is a newer one.** A version opened at its own address (a link in a paper, a bookmark) shows a short notice naming the newest version, with a button to open it and a box to stop the notice for that version. The pinned version itself is unchanged, and every pinned version shows the notice, older ones too.
- **A wrong camera position is found and left out.** After a solve held to camera positions, GCPs or a reference DEM, Sparse Model tests each camera position and GCP against where the rest of the solve puts it; a position that disagrees beyond its accuracy is left out and the model solved again, and a GCP that does is named in the log. The test allows for accuracies declared too small for a whole group, so it finds the values that stand out from the others, not an optimistic accuracy. When many positions fail together, none is left out and a warning points at a shared cause such as a datum or an antenna offset. Quality Report ▸ Accuracy ▸ **Precision** lists every camera position and GCP with its offset and test, and gives the solve's precision: the σ of camera positions, orientations and tie points, and how accurate each kind of observation was against what it was given. On a model too large to invert, the test still runs, in a form that can miss a borderline error but does not reject a right value.
- **Which lens terms the photos cannot tell apart.** Quality Report ▸ Calibration names the pairs of solved lens terms that are strongly correlated, such as the focal length and the first radial term, where an error in one is taken up by the other. More varied photos (oblique views, another flying height) or control separate them.
- **Gaussian splatting from the undistorted images.** Export ▸ Undistorted Images writes the photos with the lens taken out beside pinhole cameras and the tie points, which splatting and NeRF trainers such as Brush, gsplat and nerfstudio read as they come; its new guide article says what the .zip holds, which tools take it and how to set its border and size.
- **Affinity and non-orthogonality in the camera calibration.** Sparse Model ▸ Self-calibration ▸ **Full frame** also solves the frame terms b1 and b2, as Metashape's full calibration does, and the Sensors table, Import and Export ▸ Calibration and the Metashape XML import and export carry them. b1 scales the image's x axis against its y axis and b2 tilts the axes off a right angle, both in pixels. A digital camera has them close to zero and a film scan's fiducials already take them out, so they matter most for keeping a calibration made in Metashape; solving them needs a strong calibration block. Auto never solves them, so a project without them is solved as before.
- **The calibration's precision in its export.** Export ▸ Calibration, with the calibration estimated by the reconstruction, now writes beside each camera group's focal length, principal point and lens terms how firmly the photos fixed them, as a standard deviation per solved term. A term held fixed has none, and the file still reads back through Import ▸ Calibration as before.
- **Masks, Image quality, Gradual selection and Optimize cameras in a workflow.** The four are blocks in the Workflow Builder and stages of the console's `run` (`run masks edges=frame`, `run imagequality`, `run gradual threshold=2`, `run optimize`), with the settings of their dialogs. Masks (rules) runs the dialog's rules on every photo, with one strip width for all four sides. Image quality scores the photos not yet scored and groups the flagged ones without removing any; the two model steps edit the main sparse model in place, as their dialogs do, and a Gradual selection that selects nothing leaves the model as it is.
- **Look through a photo's camera.** Double-click a camera in the 3D view and the view moves into it, with the photo laid over the model where that camera saw it, to check by eye that the photo and the model agree. The **Photo** slider blends the two, **Back** returns to where the view was, and any drag leaves; `view through <photo>` in the console does the same. Lens distortion is not taken out, so near the photo's edges the two may part a little.
- **A summary of every import.** When photos have been imported, a card says how many, from which camera, when they were taken and in how many sessions, how much data they hold, and draws where they were taken in the order they were taken. It goes by itself after a few seconds.
- **A quick look at a photo.** Select a photo in the image list and press Space to see it large over the window, with its camera and size; ← and → step through the list, and Space or Esc closes it.
- **Replay the reconstruction.** View ▸ Present ▸ **Replay** builds the sparse model again in a few seconds, photo by photo in the order the reconstruction added them, each tie point appearing once two of its photos are in. It shows how the model grew, and where a part joined late or came in on its own.
- **Where the photos were taken.** The import card and the project list name the nearest town to the photos' GPS positions ("Near Delft, Netherlands"), looked up in a list of towns that comes with the app, so no position leaves the browser. Far from any town, it gives the distance to the nearest.
- **A picture of each project in the project list.** The project list shows a small picture of each project's 3D view, taken after a run finishes, so projects are easier to tell apart.
- **See which cameras see a tie point.** Alt+click a point of a sparse model in the 3D view to draw its rays to the cameras that see it, with those photos named and the widest angle between the rays, which says how firmly the point's depth is fixed. Esc hides them.
- **How long a step will take.** Sparse Model, Depth Maps, Dense Cloud, DEM, Orthophoto and Mesh say beside Run how long the step took last time in the project, scaled to the photos there are now when the settings are the same. The time is measured on this computer and kept in this browser.
- **Click a number to copy it.** A click on a figure in the Quality Report, on a length or area from Measure in 3D or Measure on a raster, or on a value in Show information copies it, and a notice shows what was copied. A Quality Report figure is copied without its unit, ready to paste into a spreadsheet; selecting the text by hand still works.
- **A summary image of the project.** View ▸ Present ▸ **Summary Image** saves a picture of the 3D view with the project's name, where it was taken and its main figures, ready to show. It is only saved, never sent anywhere.
- **A chime when a run ends.** Settings ▸ Compute ▸ **Chime when a run ends** plays two soft notes when a long run ends while the tab is in the background: rising when it finished, falling when it failed or was stopped. Off by default.
- **FlexGlue, a learned matcher for hard pairs.** Detect and Match Features ▸ Matcher now offers **FlexGlue**, which compares the whole of both photos as well as their keypoints, and so finds more matches where other matchers struggle: repeated structures such as façades or crop rows, large changes of view, and pairs that barely overlap. It works on the keypoints of any detector, runs on WebGPU (Chrome or Edge with a graphics card) and takes about a second a pair, so it suits blocks of hundreds of photos rather than many thousands; the dialog estimates the time before the run. On a block the other matchers already align it does not make the cameras more accurate: it is for the blocks where they leave photos out. **FlexGlue depth** chooses Full or Fast, a third faster for a few percent fewer correct matches. The matchers download on first use; its image features model, which carries Meta's DINOv3 license, is saved once from its publisher through the same dialog. `run match matcher=flexglue fgDepth=fast` types it.
- **Drive WebSfM from a script.** In the browser's developer tools or a test tool such as Playwright, `window.websfm` lists every processing step, edit and read the console offers, checks whether one can run now and runs it, answering when it has finished with whether it worked, its time and the lines it logged. Each step takes the settings its console command takes, with their types, ranges and defaults listed, and runs exactly as that command does: the log shows the command, and the progress window says a script started the run. A warning does not stop a script's run to wait for a click; it comes back with the result. The command console's guide article describes it under Scripting.
- **One place to make masks, and painting that is never lost.** Tools ▸ Images ▾ ▸ Masks… makes the masks of the photos you choose (those selected in the sidebar, the photo in front, a camera or all) either by rules or from mask files, and what you paint by hand in Picture ▸ Edit Mask stays on top when the rules or files run again. The rules (the edges, the text, a colour, the flat areas) can be previewed on one photo before a run on the whole block, every rule starts off, and the dialog keeps the last run's settings in the project, with presets. **Files** takes one mask file for every photo chosen, scaled to each, or a folder of files paired with the photos by name. A photo's mask now keeps apart what rules and files made and what was painted by hand, so running a rule again with other settings replaces only its own part. View ▸ Masks only shows the masks: each photo with its mask over it and where the mask comes from, filtered to the masked photos, those edited by hand or those without a mask. Right-click photos in the sidebar for **Masks…** or **Clear masks**; `mask clear` does the same in the console. The Edit Mask toolbox's **Rules and files…** opens the dialog on the photo being painted, in place of its own import, and Smart Select's panel now opens below the sliders.
- **Mask a background colour or the sky by rule.** Tools ▸ Images ▾ ▸ Masks… has two more rules: **Colour** masks near-black, near-white or a colour you pick (a scanner bed, a light box, a backdrop), and **Flat areas** masks where the photo has no texture, such as the sky in oblique photos, open water or plain snow. Both keep by default only the areas that reach the photo's edge, so a shadow or a smooth wall inside the scene stays unmasked, and both can be combined with the edges and the text in one run. Texture is judged on a copy of the photo fine enough that asphalt or gravel is not taken for flat. A photo the rules would mask almost entirely is left as it was and named in the log. Experimental.
- **Keep only the object on every photo.** Tools ▸ Images ▾ ▸ Masks… has an **Object** rule that masks everything but the object the photos are about, found on each photo by Smart Select's model: either the object at the centre of each photo, for a turntable, or the object the cameras of the sparse model look at, for a camera moved around a still object. A margin around the object stays unmasked, and a photo where no object is found, or only the whole photo, is left as it was and named in the log. Like the other rules it can be previewed on one photo and combined with them in one run. Experimental.
- **Larger depth maps from very large photos.** With a higher memory safety limit in Settings ▸ Compute, Build Depth Maps now works on very large photos, such as whole film scans at High or Ultra, at a larger size than before, instead of stepping down to what the browser's buffer memory holds. Each map's working planes are then kept outside that memory, and the log says so; photos of the usual size run as before. Dense Cloud fuses such maps too: it reads their planes outside the buffer memory as well and checks each map a band of rows at a time, so a large map needs no extra pieces and is read fewer times.
- **LightGlue for SIFT features.** Detect and Match Features ▸ Matcher ▸ **LightGlue** now also matches photos detected with SIFT, the default detector, with a LightGlue trained for SIFT that downloads on first use, so trying it no longer means detecting the features again with a learned detector. It reads each keypoint's size as well as its position. On a block that brute force already aligns it gives fewer tie points and no better cameras, so brute force stays the default; LightGlue is for pairs brute force cannot link.

- **See a mesh's triangles and which way surfaces face.** A mesh's Symbology… has **Show triangles**, which draws the edges of its triangles over it, and both meshes and clouds with normals can be coloured by **Normal direction**. The triangles show a mesh's resolution and where it is coarse; the normal colours make a flipped or rough patch stand out.
- **Coverage around an object.** On an object project, Quality Report ▸ Coverage opens on a map of every side of the object, seen from the point the cameras aim at and unrolled like a world map, coloured by how many photos share the tie points there, with the cameras as dots. A side no photo shows well enough is an empty band, to photograph before building the mesh; **Top-down** shows the tie points from above as before.
### Changed
- **Rebuild Outdated has its own dialog.** Reconstruct ▸ Rebuild Outdated, and the message after a step that changed the model, list the steps that build the outdated products again, with why each is outdated and the settings it runs with; untick a product to leave it, choose whether the new ones replace the old, and press **Rebuild**. **Open in Workflow Builder** still puts the same steps in the builder to change them. When the model has to be georeferenced first, the dialog says so and opens Georeference.
- **A tidier View tab.** The six view directions are three stacked pairs of small buttons, and Turntable, Replay and Save Image have a group of their own, Present. The tab fits a narrower window in every language, so the workspace no longer jumps when you switch to it.
- **Fewer floaters in depth maps and dense clouds.** The cross-view check of Depth Maps also drops a depth that more of the other photos see past than confirm, a point floating in space they saw empty, so dense clouds come out a little more accurate. The check takes somewhat longer.
- **Depth maps plan their memory from the photos they hold.** Build Depth Maps now counts the photos it keeps in memory at once as it goes through the block, not every photo of the run, and counts them at the size they really take, masks included. A large block keeps the quality it was asked for within the same memory budget where it used to work at a smaller size, and a block that would have needed more memory than planned is now planned for what it uses.
- **Contours, terrain and clipping on any DEM.** Contours, Slope, aspect, hillshade and Clip to polygon choose their DEM or orthophoto under **Source**, starting on the main one, so a bare-earth DTM can be contoured beside the surface model without making it main first.
- **The 3D view glides to a new view.** The view presets, Reset View, a saved view and a double-click move the camera in a short glide instead of a jump, and the first model shown in an empty view sweeps in from afar. Settings ▸ General ▸ Motion makes them jump again.
- **Progress on the tab's icon.** While a run goes, a ring round the tab's icon fills with its progress. The installed app also marks its icon when a run ended while you were away, and a long run on a laptop's battery says so once, so you can plug in.
- **Measurements in the unit that reads best.** Measure in 3D and Mesh area & volume show a length as 4.2 cm or 3.1 km rather than 0.042 m or 3,100 m, and a large area in hectares or square kilometres. Exported files keep metres.
- **Type every setting of the Reconstruct dialogs.** `run detect`, `run match`, `run sparse`, `run depth`, `run dense`, `run dem`, `run ortho`, `run mesh` and `run texture` in the console, scripts and the assistant's proposed commands now take every setting of their dialogs, including those under Show advanced settings, such as Tiling, the RANSAC threshold, Rolling shutter, Consistent views, Point density, the DEM's classes, the mesh's Screening weight or the texture's Seam penalty and masks; **help run match** lists them with their values and defaults, and a field the dialog leaves blank for the run to decide is typed as `auto`. A workflow's recipe text checks these settings too, so a value the dialog does not offer is refused instead of reaching the run. A number setting of any step, the Tools steps included, now takes the same range in the console, a script, the assistant and a workflow as in its dialog, whole numbers included.
- **Hold to a reference DEM is checked on real blocks.** Georeference ▸ Hold to a reference DEM has been measured on drone blocks without ground control held to a global DEM and on historical film blocks held to a polar DEM, and its help no longer calls it experimental. On a drone block placed by its GPS alone it brings the ground to the DEM's height and removes most of the bend; where the photos disagree with the DEM by metres, as on steep rock or in an active pit, it narrows the scatter a little and never widens it. Its help now says why the camera heights may then sit a little below the GPS heights: with a focal slightly off, that is the ground being right.
- **Consistent views can be turned off.** Depth Maps ▸ Consistent views now takes 0, which leaves only the Minimum NCC to hold a pixel back, for a fuller but noisier result.
- **The assistant sees what its proposed steps did.** When you click Run on a command the assistant proposed, its answer waits for the step or edit to finish, reads how it went (whether it worked, its time and what it logged) and carries on, for example with what to do next. The card shows the step's time, and Stop ends both the answer and the step. A menu command still opens its dialog for you to review.
- **Firefox says when its memory limit slows detection.** Firefox does not tell a page how much memory the computer has, so WebSfM starts there with a 2 GB memory safety limit, which on large photos lets Detect Features work on only a few photos at a time. The log now says so when it happens, and that raising the limit in Settings ▸ Compute lets more photos run at once on a computer with memory to spare.
- **The title bar follows the theme.** In the light theme, the browser's title bar on phones and the window of the installed app are now light too, following the theme chosen in Settings rather than always staying dark.
- **A clearer Workflow Builder.** The steps of a workflow read as a numbered list in the app's style, with each setting worded as its dialog words it (SIFT, Brute force, Medium) instead of its internal name, and a short choice such as a preset shown as buttons. A step's buttons show when it is hovered or selected, and the list of steps to add is a compact list that marks only the steps that pause for you.
- **The log, the 3D view and the Quality Report stay usable during a run.** While a step runs, its progress card sits in the corner of the view, where its **–** button shrinks it to a small bar that a click brings back, and the rest of the window stays as it is: the log can be read, filtered and saved, the 3D view looked around and the Quality Report opened and closed, for every step, not only Sparse Model. The ribbon's commands that only show or read still work: the view's camera presets and display toggles, the Evaluate tab's Quality Report, help and shortcuts. Every command that changes the project waits for the run and says so on hover, and so do the edits in the sidebar, the views and the Quality Report, the console's command line and Clear. With the console closed, **Show log** on the progress card opens it.
- **Build Mesh, DEM and Orthophoto show their steps.** Their progress dialogs list the steps of the run (building the surface or its tiles and texturing for a mesh; reading the points from a cloud's octree and gridding them for a DEM; the surface or the plan, orthorectifying and writing the GeoTIFF for an orthophoto), and the bar gives each step its share, so it no longer stands full while a later step is still running.
- **Progress bars that keep moving in the Tools.** Tools ▸ Images ▾ ▸ Masks… with more than one rule, the edits of a streamed point cloud, and an alignment or distance with a streamed cloud now give each part of the run its share of the bar, so it no longer stands full while a later part still runs. Contours, Slope, aspect and hillshade, Clip to polygon and Co-register DEM show a moving bar while they work instead of one left at 0 %. Footprints from poses on the terrain shows its download there, with a Cancel that stops it, and Optimize cameras and Gradual selection say that the bundle adjustment is running and on how many cameras.
- **A tool's result shows in place of its source.** Filter, Subsample, Remove outliers, Crop, Merge, Crop mesh and Sample to points now hide their source as the other Point Cloud and Mesh tools do, so their result is no longer drawn underneath it; the source stays in the sidebar, one click from showing again. A result also keeps its source's colouring, so a cloud coloured by class stays so after a filter, a crop, a move or an alignment.
- **More tool dialogs remember their settings.** Estimate normals, Decimate, Sample to points, Merge and Gradual selection now open on the settings of their last run in the project and offer presets, like the other tool dialogs. Gradual selection has its own help article, with help on its fields.
- **Sampled meshes are named as point clouds.** Tools ▸ Mesh ▾ ▸ Sample to points… names its result *Point cloud (from …)*, after the mesh it came from.
### Performance
- **A smooth 3D view with many cameras.** The 3D view now draws all camera glyphs and their photos together instead of one by one, so orbiting, zooming and every other redraw stay smooth in projects with hundreds or thousands of photos, most of all on a Mac. The photos on the glyphs also take far less graphics memory.
- **Depth maps hold far fewer photos in memory.** Build Depth Maps now computes the maps in an order that follows which photos see each other, rather than file order, so a photo is decoded, used by its neighbours and let go before the run moves on, instead of being kept until the next flight strip comes round. The depth maps are exactly the same; on a large block the run fits a larger size within the same memory, or the same size within less.
- **Faster matching on the graphics card in Firefox.** Detect and Match Features now matches image pairs on the graphics card in Firefox nearly as fast as in Chrome, with the same matches as before. The matching kernel keeps its working values where Firefox's graphics compiler can hold them in fast registers, and a run keeps more image pairs waiting for the graphics card, so a browser that answers it only at intervals no longer leaves it idle.
- **Depth maps and matching wait less for the graphics card.** Build Depth Maps now waits for the graphics card once per batch of work instead of once per pass, which matters most in Firefox, where each such wait takes a tenth of a second, and Detect and Match Features no longer holds the other image pairs back while it checks the graphics card's first matches against the CPU's. Depth maps and matches are the same as before. The check now runs on another worker while the graphics card goes on matching, and its matches are used once the check has passed; should it fail, those pairs are matched again on the CPU.
- **Large DEMs build faster.** Build DEM now builds the blocks of a large DEM on several workers at once, and each block reads only the points around it; the DEM comes out exactly as before. The workers read the points from memory they share instead of each holding a copy, each takes the next block as soon as it finishes one, and as many take part as the memory budget allows; the log says how many. Where the browser cannot share memory between workers, the blocks are built one after another, each still reading only its own points. The automatic cell size is also found sooner on large clouds, and the points of each block are carried into the DEM's coordinate system in one pass instead of one at a time.
- **Dense Cloud from a few very large photos uses more than one worker.** Dense Cloud now splits its pieces over several workers when the depth maps are large in total, not only when there are many of them, so a few full-size film scans fuse several times faster; the cloud is the same as before. When the memory budget cannot hold a whole map for each worker, the pieces are planned to read only the part of each map they cover, so several workers still fit, and a plan is never cut into more pieces than it gains from, since each piece reads its maps again. The log says how many workers took part.
- **Depth maps of large film scans and of photos with a lens start sooner.** Build Depth Maps now moves each photo into the pinhole frame several times faster before matching it, so a few very large scans, whose photos are all needed before the first map, spend much less time before the graphics card starts; the depth maps are the same as before. The lens and film frame are worked out on a fine grid and interpolated between its points, with every part of the photo where that would move a sample by more than a few thousandths of a pixel worked out pixel by pixel, and a greyscale scan is moved as its one grey channel instead of four colours.
- **Larger depth maps of film scans in the same memory.** Build Depth Maps now plans greyscale scans with the memory they really take, about half of a colour photo's, so a project of large scans gets a larger size before it has to step down. A greyscale scan is read and kept as its one channel, never widened to colour, and matched on its grey value itself.

### Fixed
- **Confirmation dialogs say Cancel in your language.** In German their Cancel button was still in English.
- **The progress card shows a run's steps and time left sooner.** Match Features lists all its steps while it is still finding similar images, and on a long run of slow items, such as the depth maps of a large block, the time left appears after the first handful instead of after a fiftieth of them.
- **Shortcuts name a Mac's keys in every browser.** On a Mac, tooltips, hints, the Shortcuts list and the guide articles now show ⌥ and ⌘ instead of Alt and Ctrl, in Chrome and Edge as well as in Safari and Firefox.
- **A workflow can texture the mesh it just built.** A Texture Mesh block after Build Mesh now textures that mesh again, as the Texture Mesh dialog does, instead of stopping with no mesh to texture because Build Mesh had already textured it.
- **Cancel stops a run at once while it reads files or waits for photos.** Sparse Model reading keypoints, Depth Maps between its stages, and Orthophoto, Depth Maps and Texture waiting for photos still being prepared now stop at the next photo when you press Cancel, instead of reading everything first.
- **Optimize cameras keeps the views in step with the new focal length, and a film frame's affinity.** After Optimize cameras refines the focal length (or the focal length and principal point) of a camera with lens distortion, the model's views now match the photos as dense and the GCP marks undistort them with the new values, and the lens is held in the solve rather than ignored. Full lens keeps a scanned frame's b1, b2 as calibrated, instead of fitting them away into the other terms and dropping them.
- **Rolling-shutter photos keep their points at the frame edges.** Points added between rolling-shutter photos during Sparse Model are now placed using where the camera was when it read each row, as bundle adjustment models it, so points near the top and bottom of the frame are no longer thrown out as poorly fitting.
- **Kept depth maps follow their neighbours too.** With Keep valid depth maps on, a saved map is now computed again when a photo it was matched against has moved, changed its lens or mask, or left the run, not only when its own photo has. Maps saved by earlier versions are kept only when no photo changed at all.
- **Cancel stops a run between its steps too.** Pressing Cancel while a run is reading its inputs or preparing its next step, for example Sparse Model reading the keypoints and matches, now stops it there, instead of letting it finish, replace the model and report success. Once Sparse Model is saving a finished model, Cancel says it is too late, rather than leaving the model half saved.
- **Settings by keyboard: one Tab per field, and focus stays where it goes.** In a dialog, Tab now goes from one setting to the next instead of stopping on each label too, and a setting's help opens when the keyboard reaches its field and closes when it moves on. Tab no longer jumps back to the dialog's first field when a help box closes, and a label that is a Tab stop of its own shows a focus ring.
- **Large point clouds export to LAS with their GPS times in place.** A point cloud too large to export in one piece is now written to LAS and LAZ with its GPS time, point source and scan fields in the standard fields, as point format 3 like smaller clouds, instead of in extra fields other software may ignore; the file also says when its GPS times are standard GPS time. A LAS file that carries both a WKT and GeoKeys now takes its coordinate system from the WKT everywhere, as LAS 1.4 asks.
- **Every DEM GeoTIFF names its height datum.** A DEM exported as GeoTIFF or Cloud-Optimized GeoTIFF from a single plane now records its heights' datum and unit in the file, as larger DEMs and reprojected exports already did, so GIS software and a later import know whether the heights are ellipsoidal or above a geoid.
- **Depth maps no longer score a photo that sees the surface from behind.** Build Depth Maps now leaves out a neighbour photo for a guessed surface that lies behind that photo's camera, instead of matching the patch where it lands mirrored, which could look like a good match. A patch that lands beside a masked area, even partly, is also left out on the CPU as on the graphics card.
- **Dense Cloud keeps what two photos alone see, beside a near-twin photo.** Where only one photo with enough parallax sees a point, Dense Cloud now asks for that one photo's agreement, as the depth-map filter does, even when another photo taken from nearly the same place sees it too; that photo cannot confirm the depth, so it used to make the point need a confirmation it could never get.
- **Ellipsoidal heights name the right datum in a GeoTIFF.** A DEM with ellipsoidal heights now names the ellipsoid of its own coordinate system's datum (WGS 84, ETRS89 or GDA2020) in the file, instead of always WGS 84's; on any other datum it leaves the height datum unnamed rather than name the wrong one. Its overviews also keep the last row and column of an odd-sized DEM, as GDAL makes them.
- **New cameras start with the principal point exactly at the image centre.** A camera made from the photos' tags, or from a principal point given in millimetres, now starts half a pixel nearer the true centre, in the pixel convention the imports from Metashape and COLMAP already use, which matters where the principal point is held fixed. Cameras in saved projects keep their values.
- **Projects across the 180° meridian.** For photos on both sides of the 180° meridian, the suggested coordinate system is now the UTM zone of the block instead of one on the far side of the globe, and an orthophoto or DEM exported in longitude and latitude covers its area instead of a band around the Earth. Fetching the Copernicus DEM over such an area now says it cannot, instead of failing on a search around the globe.
- **PLY meshes with texture coordinates per face import whole.** A PLY mesh whose faces carry texture coordinates or another value before their vertex list, as some exporters write them, now imports with its triangles instead of none or scrambled ones.
- **A long log no longer slows saving, and it moves with its project.** The console log of a project is now kept in parts, so saving new lines during a run no longer rewrites the whole record each time, and only the most recent part of a very long record is kept. Moving a project between browser storage and a folder now takes its log along; before, it was left behind.
- **A command mistyped during a run no longer marks the run as failed.** An error in the console or the 3D view while a step runs no longer leaves the step's bar unfilled, with an "errors were logged" notice, when the step itself went well.
- **Workers and the GPU recover in a long session.** A worker that failed to start no longer takes the calls the other workers could run, and a GPU that was unavailable for a moment, for example while its driver restarted, is tried again after a short while instead of being given up for the rest of the session.
- **Image quality and masks wait for a running step; a dialog's own run keeps the tab open.** Image Quality and Masks in a workflow no longer start over another run's progress card, and Read text or Split panoramic strips now hold back closing the tab and an app update, as other runs do.
- **Unsaved changes stay with their project.** After you choose to go on to another project without the changes that could not be saved, the next project no longer shows them on its Unsaved changes card, where Retry reported them saved though nothing was written and a full browser storage offered to move the wrong project; the log notes that they were let go.
- **The 3D view keeps the keyboard during a Sparse Model run.** While Sparse Model draws into the 3D view beside its progress card, the view, and a pinned help box over any dialog, now keep the focus you give them; before, each new log line or progress step moved it to the card's Cancel button, where a press of Space or Enter stopped the run.
- **Console edits say when they did nothing.** A `sensor set`, `sensor film`, `sensor assign` or `sensor new` the camera group could not take, such as a kind other than film or digital, a focal length that is not a number or photos already on that camera group, now replies with what was wrong instead of passing as done; `sensor set` answers with the values it set. An edit to the project typed in the console, run by a script or proposed by the assistant now waits for a running step, as the app does, except showing, hiding and styling.
- **The assistant asks before it writes over your values.** A command the assistant proposes that would replace a GCP's coordinates, a camera group's calibration or film format, the region or a tuning value now asks once more before it runs, as a command that removes something already did, since a name or log line the assistant read could have steered it there.
- **Camera heights from Metashape keep their height datum.** Camera positions imported from a Metashape chunk whose coordinate system has a geoid are now marked as ellipsoidal heights, which they are, instead of an unknown datum, so they can be compared and converted alongside the markers' geoid heights. On an ellipsoid other than WGS 84 or GRS80 their datum stays unknown.
- **COLMAP models with fisheye and other camera models import.** A COLMAP sparse model whose cameras use SIMPLE_RADIAL_FISHEYE or RADIAL_FISHEYE now imports with its fisheye lens, and one with FOV, THIN_PRISM_FISHEYE or RAD_TAN_THIN_PRISM_FISHEYE imports with its focal length and principal point and a warning that its lens is left out; before, any of these stopped the import.
- **The accuracy report finds a blunder among a few checkpoints.** The ASPRS section of the exported Quality Report now compares each checkpoint's residual with the RMSE of the other checkpoints, so a checkpoint far off is named as a blunder even when there are only a handful; before, the RMSE it was compared with included the blunder itself, which no single point among nine or fewer can exceed three times.
- **GeoTIFFs georeferenced by a transformation matrix import in place.** A GeoTIFF whose position is stored as a transformation matrix rather than an origin and a pixel size, as some scanners and GIS tools write it, now imports where it belongs; before, it was read mirrored and a raster's height too far north, or refused as not north-up. The Copernicus DEM used by Co-register DEM is now also placed to the half cell, as other GIS software places it.
- **Opening a project in a second tab no longer breaks a large cloud import or edit in the first.** The temporary files a large point cloud's import, filter or classification keeps while it runs are now left alone by another tab that opens a project, which used to delete them and make the run fail partway through.
- **A project file that cannot be read is never written over.** When a project's cameras, GCPs, camera positions, scale bars, measurements, vector sets or workflows are there but cannot be read as the project opens, for example because a sync client such as OneDrive holds the file a moment or a save was cut short, WebSfM tries again, then keeps the file beside it as `….unreadable.json` before the project opens without it, and says so in the log. Before, such a file was taken for missing, and the cameras made afresh from the photos were saved over it, losing a calibration.
- **Selecting text in a dialog no longer closes it.** Dragging to select the text of a field and letting go outside the dialog closed the dialog and lost the settings not yet run; a dialog now closes only on a click that starts and ends beside it.
- **The log is saved during a long step, not only after it.** A step that logs steadily, such as matching, now has its log lines saved to the project every few seconds and when the tab goes to the background, so a tab that crashes or is closed mid-run keeps the record of the run for a bug report.
- **Cancelling a small Dense Cloud is a cancel, not a failure.** Cancelling Dense Cloud over a few depth maps, or over maps held only in memory, no longer logs an error and marks the step failed; it is logged as cancelled, and when the maps were held only in memory the log says that Depth Maps must run again.
- **16-bit colours and normals in imported point clouds.** A PLY or XYZ cloud with 16-bit colours, as PDAL and other LAS converters write them, now imports in its colours instead of almost white, and an XYZ file whose last three columns are normals (x y z nx ny nz) is read without colour instead of taking the normals for colours.
- **A custom projection in a .prj or LAS file is no longer read as a wrong CRS.** A shapefile, GeoPackage or point cloud whose projection has no EPSG code of its own, such as a custom Transverse Mercator saved by QGIS, could be read as the code of its unit or its geographic base, placing it in the wrong place. Such a file is now reported as in an unrecognised CRS, and its CRS is chosen in the import as for a file that names none.
- **Photo names with accents in binary COLMAP models.** Import of a COLMAP model in its binary form now reads photo names such as "Straße_01.jpg" as COLMAP writes them, so those photos are matched to the project's instead of being left out; this includes a model WebSfM exported itself.
- **glTF meshes stand upright.** Export ▸ Mesh as glTF (.glb) now writes the mesh with its y axis up, as glTF defines it, so Blender, web viewers and Windows' 3D Viewer show it upright instead of lying on its side. The georeferenced position is kept and comes back when Blender imports the file.
- **Text files from Agisoft, Metashape and European spreadsheets import as written.** GCP, camera position, calibration and XYZ imports now read a header that starts with `#`, as Agisoft camera files and Metashape reference files write it, and numbers with a decimal comma, as spreadsheets set to a European language save them. The column separator is judged from the first lines of the file rather than its first line alone, so a header whose names hold spaces ("Point ID, Easting, …") no longer reads as separated by spaces. Before, such a file lost its first data row to the header, mapped no columns by itself, or skipped every row.
- **Volume against the background terrain after a DEM is rebuilt.** Measure ▸ Volume with the background terrain as its base now reads the terrain again when the DEM it measures is rebuilt over another area, instead of leaving the new part unmeasured.
- **The log names only the control a solve weighed less.** When ground control and camera GPS positions held one solve, the log could name GCPs as weighed less that the solve had weighed in full. The line now judges each kind of control against its own kind, as the solve does, and gives each kind's threshold.
- **Mesh area & volume opens at once on a large mesh.** The mesh is measured in the background, so the window no longer freezes while a mesh of millions of triangles is read; the dialog says it is measuring until the figures are in.
- **Files dropped anywhere are imported.** Photos and data files can now be dropped anywhere in the window, not only on the sidebar, and the drop area says what the drag holds ("Drop 212 photos"). A file dropped outside the sidebar used to be opened by the browser in place of the app.
- **LightGlue no longer links photos of look-alike façades.** On repeated structure, such as a row of identical windows, LightGlue could match one stretch of a façade to another consistently enough to pass the geometric check, and the sparse model then broke apart. A LightGlue pair whose matches are mostly unsure is now rejected. Photos that are truly alike at different places, matched with confidence, can still be linked wrongly; brute force is the safer matcher for such scenes.
- **Matching photos from cameras with different lenses.** Detect and Match Features now checks each pair of photos through each photo's own lens model. In some pairs of photos from two cameras, one of them with a lens model such as a fisheye, a photo's matches were checked through the other camera's lens, which could reject good pairs or keep wrong matches.
- **Dense Cloud and Build Depth Maps cope with very large depth maps.** Dense Cloud no longer fails on a depth map with more pixels than the browser can hold in one array: it checks such a map a band of rows at a time and reads its files in smaller parts, and its first look at the maps reads only as many at once as the memory budget holds. Build Depth Maps no longer hangs after finishing a very large map: the map is saved like any other, and a map that cannot be saved ends the run with the reason. Its cross-view filter checks a map against its other views one at a time where holding them all at once would not fit the memory limit, with the same result.
- **The depth-map size warning gives its reason.** When Build Depth Maps lowers the working size, the log now says whether the full size would pass the largest single buffer the browser makes or the memory budget, instead of showing no number, and suggests raising the memory budget only where that would allow a larger size.
- **Dense Cloud is fast again on blocks with oblique photos.** With Point position set to mean (the default on aerial projects), fusion could split the cloud into thousands of slabs and take hours where it should take minutes, when some photos see far towards the horizon. A point may move only as far as its own distance from the camera allows, so each pixel is now checked by the slabs it can reach by its own distance rather than the farthest any photo sees; the cloud is the same as before.
- **Orthophotos from very large photos can use more than one worker, and say truly how long is left.** Build Orthophoto now weighs splitting the work over several workers by the memory the photos are expected to take, not by a bound several times larger, so large film scans are no longer kept on one worker when there is room for more. The log's time left comes from the maps read so far: the line after the first finished block no longer puts hours on a run of minutes, nor does the colour survey count the blocks that come after it.
- **Hold to a reference DEM names what it weighed less.** When the bundle adjustment gives less weight to tie points held to the DEM, the log now calls them tie points held to the DEM, not GCPs, and says the ground there may differ from the DEM, instead of asking you to check GCP values.
- **The sensor table follows the model, and an unknown film focal shows blank.** When the sparse model is removed, the sensor table goes back from Estimated or Difference to Initial instead of staying on a view with nothing in it. A film camera's focal that has not been entered, or was cleared, now shows an empty field rather than 0.
- **More of the app follows the chosen language.** In German, the map's base layers in Settings, the note when a base layer does not fit the coordinate system and the reason a greyed one gives, the map's legend, the column roles of Import ▸ Camera Parameters, the lens model in the Sensors list and the names of downloadable models are now in German too, instead of staying in English. File and storage sizes take the language's decimal sign (1,5 GB), the example's download shows its progress in German, and a few messages that named Sparse Model, sparse points or the bundle adjustment differently from the rest of the app now use the same words.
- **A point cloud export no longer comes out empty after switching clouds.** In Export ▸ Point cloud, classes left out of one cloud were still left out after choosing another cloud under Source, so a cloud of only those classes was written without points; classes are now left out only while their list is shown. A volume or profile on a DEM built in blocks is now measured, and saved, only once the DEM around the whole shape has been read, and Save says so while it waits. A group's **Select** in the Images sidebar now shows the photos it selects, so a later right-click no longer acts on a selection nobody could see. The match graph's hover follows renamed photos and new inlier counts, and its "not aligned" note and the background terrain's notes and errors follow the chosen language.
- **Dense Cloud keeps every point when it is built in pieces.** With Point position set to mean, a point could move further than the pieces of a large cloud allowed for when another photo was taken far behind or beyond it along the same line of sight, and was then left out where two pieces meet; each photo's pull on the point is now held within that allowance, so a cloud built in pieces matches one built whole. A dense cloud whose depth maps were rebuilt empty since they were last counted no longer stops with an error.
- **A workflow that goes on past a warning logs it.** With Warnings set to continue, the warning is now written to the log as the run goes on, instead of being passed over unseen.
- **A newer version is noticed even when the browser's own check fails.** The app also asks the site which version it serves, at start and every hour, and when that is newer than the one running, the update prompt says which is where and its **Reload** loads the new one from the site. The browser keeps the app for offline use and looks for updates by itself, but that check can fail without a word, for example when a site behind a sign-in has logged the user out, and a page could then stay on an old version through every reload; when the site asks for a sign-in again, the prompt says so.
- **Clean Mesh keeps a mesh's photo texture.** A textured mesh cleaned with its holes filled kept no texture at all, and fell back to its coarser vertex colours; now only the patches that close the holes, which no photo shows, take a flat colour from the texture around them, and the rest keeps its photo texture.
- **Smooth Mesh says what it changed.** Its log line now gives how far the surface moved, compared with the mesh's edge length, instead of a triangle count that smoothing never changes.
- **Cancel stops a tool, and is not called a failure.** Tools ▸ Images ▾ ▸ Image quality now stops when you cancel it, and the photos scored so far keep their scores; it used to stop only the photos being scored at that moment and go on through all the others. Cancelling a Point Cloud or Mesh tool, Texture, Optimize cameras or Gradual selection is now logged as cancelled, not as a failure with an error mark in the sidebar.
- **Split panoramic strips and Read text stay open while they run.** Their dialogs now close only once the run is done or cancelled, so a split no longer goes on adding and removing photos, nor a reading of the text goes on, behind a dialog that was closed. While they run, another run, and opening or switching a project, waits for them, as during any run in the progress window.
- **Subsample works on imported clouds.** Tools ▸ Point Cloud ▾ ▸ Subsample…, and Filter's voxel step with a cell of 0, now thin a cloud that did not come from the Dense Cloud run at about one point spacing, as their help says. Such a cloud used to be copied unchanged, or thinned with the dense cloud's cell, which is in the model's units rather than the cloud's.
- **A streamed cloud's edits stay as they were made.** Classifying a streamed cloud keeps its colours by class, and the Quality Report its classification, after the project is opened again, and the source of a streamed edit or alignment stays hidden behind its result.
- **Clip to polygon and Contours say when they make nothing.** A polygon that misses the raster, or an interval at which no contour crosses the DEM, now ends the run with the reason instead of a full progress bar and no file.
- **Crop keeps the outermost points of an untouched box.** The box Crop starts with is rounded outwards, so cropping without changing it no longer drops the points at the very edge of the cloud, and a box with a minimum above its maximum is refused with the reason, also on clouds too large to count live.
- **Tools in a workflow name their results as their dialogs do.** A cloud or mesh made by a workflow's tool block is named like the dialog's result, such as *Mesh (decimated)*, in the language of the app.

## [1.1.1] — 2026-12-20

### Fixed
- **Depth maps build in Safari again.** Build Depth Maps no longer stops in Safari with "Depth maps failed: Not enough arguments" when it saves the second pass; other files the app renames are handled the same way there.

## [1.1.0] — 2026-12-14

### Added
- **The whole interface in German.** A browser set to German opens WebSfM in German; otherwise choose Deutsch in Settings ▸ General ▸ Language, or type `lang de` in the console. Every dialog, menu, message and question shows in German, as do the errors that say what to do, with numbers and dates written as German writes them. The guide and the glossary stay in English for now. Logs, console commands and bug reports stay in English, so a log reads the same in every language and can be attached to a report as it is. Terms that people in the field say in English, such as GCP, DEM, Mesh, Features and Matches, keep their English names.

- **Ask an assistant about your project.** Other ▸ Assistant opens a chat that explains how a run went, what a warning means or which settings suit the project, with your own API keys from Anthropic, OpenAI, Google Gemini, Mistral or OpenRouter, or a server you run yourself (any OpenAI-compatible API, such as Ollama); it is off until you turn it on in Settings ▸ Assistant. To answer, it reads the log, the project summary and its figures for each photo, sensor and GCP, a dialog's settings with the values its last run used, the in-app help, the console's commands, the description of the methods, the internal tuning values and System info, and shows each thing it read. It never changes the project by itself: when something should be done, it can propose a console command as a card in its answer, which runs only when you click Run. In the Reconstruct dialogs and the Tools that keep their settings, **Suggest…** beside Presets asks it which settings suit the project: each change comes with its reason, and Apply fills the ticked ones into the dialog without running it. Questions go from the browser straight to the provider, with no server in between, and photos, clouds and other files are never sent. Keys for several providers can be saved at once, and the model is picked beside Send in the chat, so you can change it, even to another provider's, in the middle of a conversation. The keys stay in the browser, out of projects, settings exports and bug reports. The panel sits at the right of the window and is resized by dragging its edge. Experimental.

- **Show Find GCPs where the photos are.** Find GCPs and its Sentinel-2 dialog have **Mark on a map…**: find a place by name or type its coordinates, then click two corners of the area on a satellite or street map, and the box becomes the search area. It is kept as a polygon layer in Reference Data, so it is saved with the project and shows on the 2D map; `layer box` in the console makes the same layer. This lets Find GCPs and Sentinel-2 work on photos without GPS, such as scanned film, and on photos whose GPS is wrong. A place name is sent to OpenStreetMap's Nominatim only when you press Find; coordinates stay in WebSfM.

- **Find any command by typing.** **Search commands**, at the right of the ribbon's tabs, lists the commands whose name, place or tip matches what you type, with the tab and group each one lives in; a click or Enter runs it and brings its tab to the front. Commands inside the ribbon's menus are found too, and one that cannot run yet is shown greyed with what it still needs.

- **Mesh, depth-map and dense cloud values in Debug ▸ Flags.** Debug ▸ Flags and the console's `set mesh.…`, `set depth.…` and `set fuse.…` now reach the internal values of the Mesh, Depth Maps and Dense Cloud runs that no dialog shows. For the Mesh run: the tile size of a tiled solve and the overlap between tiles, how far the cloud is thinned before the solve, the largest hole the trim puts back, the stray-point filter and the spacing estimate's sample. As with the other groups, the run's log names the values changed. Values the Mesh dialog previews (the octree depth limits) or that the browser decides (the memory one solve may use) stay fixed, and `set` says so. For Depth Maps: the coarsest pyramid level, the matching window's grey-level weights and sample step, the smallest angle to a source photo, and the planar prior's anchors and sweeps; a run with one of them changed computes its depth maps again rather than keeping saved ones. For Dense Cloud: how far the views of a point may disagree, how many views a point is checked in, the lone-point test, and how far an automatic cell size and sample step may grow.

- **Co-register DEM can fit the scale.** Co-register DEM has a **Scale** step that also fits the DEM's size against the reference's, for a block whose scale is weakly held, such as a few film frames over flat ground with control in one corner. It runs after the horizontal shift and before the vertical one, about the middle of the compared cells. It mainly corrects the edges of such a block and can leave its middle slightly noisier, so it is off by default. Applied to a copy of the DEM, the copy's cells are resized with it; applied to the georeference, the scale carries into every refit and product built afterwards. The log gives the scale it found.

- **Film scans fed in turned or flipped.** Sparse Model now sees when a film scan lay turned or mirrored on the scanner and pairs its fiducial marks with the camera certificate as they lie, so such a scan no longer fits the wrong marks; the log names the scans it turned. This works when the certificate's marks are not laid out symmetrically; with four marks on the corners of a square a turn cannot be seen, and the scan is taken as lying like the others.

- **Film scans in the Metashape XML export.** Export ▸ SfM Project ▸ Metashape XML now writes film scans as a Metashape film camera, with the calibration from the camera certificate and the certificate's fiducial marks placed in each scan, so Metashape takes WebSfM's interior orientation as it is. In Metashape, tick Film camera with fiducial marks for those photos before Import Cameras. A camera group without a certificate of three or more marks is still left out. Importing a Metashape film camera into WebSfM now leaves its calibration out, as it is in millimetres rather than pixels, instead of reading it wrongly.

- **Workflow blocks from your dialog presets.** In the Workflow Builder, a step's block has **Start from preset**, which fills it with a preset saved in that step's dialog, so settings worked out by hand run unattended. It lists the presets saved in this browser; values a block does not have are left out, and the block's own choices, such as Replace existing matches, stay as they were.

- **Classify Points and Section in workflows.** The Workflow Builder has Classify Points and Cloud Section blocks, and the console runs them as `run classify` and `run section` with their settings as `key=value`. Each works as its dialog does: Classify Points in the frame a DEM is built in, so a computed cloud needs a georeference or scale bars; Section in the project's coordinates. A Section block whose line is left at zero cuts across the middle of the cloud, can download the profile as CSV or DXF, and leaves the next block working on the cloud it was cut from.

- **The Quality Report in the language its readers need.** **Report language**, beside Export in the Quality Report, writes the exported report in English or German, with that language's numbers and dates. It starts as English whatever the interface language, and the choice is kept for the next export. Photo, point and layer names and the recorded settings stay as they are.

- **More in the exported Quality Report.** The HTML report now lists each stage's settings and wall time under Runs, charts the tie points by how many photos see them, and shows small pictures of the main DEM and orthophoto. It stays one file with no scripts and nothing loaded from elsewhere.

- **Export a DEM or orthophoto at another cell size.** Export DEM and Export Orthophoto have a **Cell size** in their Grid step, beside the coordinate system, and show the size the file will have. A coarser cell averages the heights or colours each new cell covers, so it is not a sample of single points; Nearest keeps every value as measured. It applies to GeoTIFF, Cloud-Optimized GeoTIFF and ASCII grid for a DEM, and to GeoTIFF, Cloud-Optimized GeoTIFF, PNG and JPEG for an orthophoto, so an orthophoto too large for a PNG or JPEG at full resolution can now be exported as one at a coarser cell size. Another coordinate system can now be chosen for an ASCII grid, PNG or JPEG too. The DEM or orthophoto itself stays as built.

- **Much smaller orthophoto GeoTIFFs.** Export Orthophoto's GeoTIFF and Cloud-Optimized GeoTIFF can now be compressed as JPEG, several times smaller than DEFLATE at a small loss, with a quality slider. The file is tiled with overviews, and empty pixels go in an internal mask that GDAL, QGIS and ArcGIS read as transparent, so the edges stay clean.

- **Export a DEM in another height datum.** Export DEM has **Heights** in its Grid step: a DEM with ellipsoidal heights can be written in EGM2008 or EGM96 geoid heights, or the other way round, the geoid separation added at each cell. The file is tagged with its new datum, and the DEM itself stays as built. National height systems and local datums cannot be converted, and the field says so.

- **Exported rasters that line up cell for cell.** **Snap to whole cells**, in the Grid step of Export DEM and Export Orthophoto, puts the cell edges on whole multiples of the cell size, so DEMs and orthophotos from different runs or software share one grid, as a DEM of difference or a mosaic needs. A raster whose corner is not on whole cells already is resampled by up to half a cell; one that is stays as it is.

- **Export only the points you need.** Export Point Cloud has a **Points** step: untick the classes to leave out, such as noise or vegetation, or write only the points inside the Region. The cloud itself stays as it is, and the log says how many points each filter left out. The Region applies to clouds made in the project, not to imported ones, which keep their own coordinates. Streamed clouds are filtered as they are written, node by node.

- **Point clouds as E57.** Export Point Cloud writes E57, the exchange format of laser scanning, with the coordinates and colours, for CloudCompare, Metashape, PDAL and scanner software. The project's coordinate system is named in the file when the cloud is georeferenced. Attributes such as classes are not written, as E57 has no standard place for them. Streamed and very large clouds are written from their octree, so they need no more memory than the other formats.

- **Lighter mesh files without a new mesh.** Export Mesh has **Reduce to triangles**: give a number and the file is written with about that many triangles, decimated as Tools ▸ Mesh ▾ ▸ Decimate… does, while the mesh in the project stays as it is. A reduced mesh is written without its texture, which cannot follow merged triangles.

- **Vector layers as GeoPackage, Shapefile and DXF.** Footprints, contours and other vector layers can now be downloaded as a GeoPackage, a zipped Shapefile or a DXF, besides GeoJSON and KML. GeoPackage and Shapefile carry the project's coordinate system, or WGS 84 longitude and latitude when you choose it under Coordinates, and each feature's name or elevation; DXF puts polygons and contours on CAD layers, index contours on their own. A layer holding both polygons and lines gets a table or Shapefile for each.

- **Import GeoPackage and Shapefile, and lines.** Import ▸ GCP File and a drop on the sidebar now read GeoPackage and Shapefile files as they read GeoJSON: points become GCPs, with their heights, polygons a polygon layer and lines a line layer in Reference Data. A shapefile can come as a .zip or with its .dbf, .prj and .cpg picked or dropped together. The coordinate system is taken from the file, including the ESRI names a .prj often uses for UTM zones; a GeoPackage's layers in one coordinate system are imported together. A line keeps its name and its height, from a height field or from a Z shared by all its vertices, shows it when the pointer rests on it, and is written back with both by the vector exports. A null or empty accuracy in a GeoJSON GCP file now stays empty instead of being read as 0.

- **Fiducial marks to review are kept.** Marks that Detect Fiducials leaves under Needs review now wait there after you close the dialog, until you accept or reject them, and **Accept all** accepts every waiting mark at or above a confidence you choose. Detecting an image again replaces its waiting marks; a mark you place by hand on the same position takes the place of the waiting one. The console accepts and rejects them too (`fiducial accept`, `fiducial reject`, `fiducial accept-above`).

### Changed
- **Sparse Model warns when nothing holds the block's shape.** When self-calibration solves lens distortion and the project has no GCPs and no camera positions, the Self-calibration step says so and its header reads "no control". Over flat ground, the solved distortion can then bend the whole block into a dome or a bowl that no checkpoint is there to show. Add control, or choose None, when the block must stay flat.
- **Presets in more Tools dialogs.** Filter Cloud, Classify Points, Clean Mesh, Smooth Mesh and Detect Fiducials open on the settings of their last run in the project and have **Presets ▾** in the title bar, like the Reconstruct dialogs; with the assistant on, **Suggest…** works in them too. Remove outliers… and Subsample… still open on one method with its defaults, and their runs do not change what Filter Cloud opens on.
- **The match graph can show the model.** The match list's graph view has a third layout, **Model**, that places each photo where the sparse model put its camera, seen from above and turned to match Geographic when the photos have camera positions, and opens in it once a model exists; a photo the model left out sits among the photos it matches. **Force** now keeps the shape of a flight grid, a strip or a ring of photos however many there are, weak pairs from exhaustive matching no longer pull it into a tangle, and separate groups of photos sit side by side. Every layout comes out the same each time, so Reset layout only undoes the photos you dragged, and a layout that cannot be used says why on hover.
- **Flatter drone blocks without camera positions.** Sparse Model now solves the second and third radial distortion terms while it is still adding photos, once the model is large enough, instead of only after all photos are in. A strongly distorted lens solved with its first term alone came out with less distortion than it has, and the photos added with that lens bent a nadir block into a dome that stayed after the lens was corrected; the heights of a block solved from the photos alone are now closer to the truth. Before its final track filter, Sparse Model also joins again the tie points of one feature that were triangulated in pieces while photos were added, so long tracks tie their photos together in the final solve; this flattens such blocks further. Close-range projects and blocks held by camera positions change little. The principal point and decentring are still solved once all photos are in.
- **Sections in the project's coordinates.** Tools ▸ Measure ▸ Section… now takes its line and slice thickness as easting and northing in the project's coordinate system once the model is georeferenced, and in the model's level frame, Z up, otherwise (in metres once scale bars are applied); the profile's heights and the CSV's coordinates follow. Before, a computed cloud was cut in the model's internal axes, which need not be level, so a section could slant through the ground and its numbers matched nothing else in the project. An imported cloud is still cut in its own coordinates.
- **A tidier Settings ▸ General.** Its rows sit in three groups, Appearance, Behaviour and Notices, Motion moves under Advanced, and Show advanced settings is greyed out on a tab that has no advanced settings, so it no longer seems to do nothing.
- **Co-register DEM, Terrain and Find GCPs lay out their steps like the other dialogs.** Each step opens and closes by its header, which says in a few words what it will do, and the settings most projects leave alone wait under **Show advanced settings** in the footer.
- **Help for Export Point Cloud and Export Mesh.** Their settings have a **?** that says what each does and when to change it, and their help in the ribbon opens an article of their own.
- **Scripts from elsewhere cannot run in WebSfM.** The app now tells the browser to run scripts only from its own address, so a script slipped into the page cannot run, nor read the API keys the assistant keeps in this browser. A self-hosted copy that adds scripts of its own, such as analytics, must allow their address in its security policy.

### Performance
- **WebSfM opens faster.** The app's stylesheet is much smaller, so the first visit downloads less and the window draws sooner. The dialogs' shared styling is now loaded once instead of once per dialog; they look as before.

### Fixed
- **Photos without a focal length keep a focal that self-calibration can correct.** Sparse Model no longer takes a focal from pair geometry when the pairs only reach the edge of the searched range, as photos taken along nearly parallel directions do, such as frames from a video. It keeps the default field of view instead, which bundle adjustment can then refine to the right focal. Thanks to @watabegg for the report and the fix ([#33](https://github.com/fdahle/websfm/pull/33)).
- **Camera positions you switched off stay off after reopening.** Opening a project now and then dropped the camera positions taken from the photos' GPS and made them again from the photos, which switched each one back on; they now open as they were saved.
- **A right-click in the image list acts only on the photos it shows.** Photos hidden by a filter or a closed group leave the selection, so Remove and the other menu commands no longer reach photos you cannot see.
- **Workflow Builder asks before another workflow drops your recipe edit.** Switch workflow, New and Duplicate now ask first when the Recipe text has an edit you have not applied, as closing the dialog already did.
- **Export keeps your GeoTIFF compression when you try COG and switch back.** Only an uncompressed choice turns into DEFLATE for a COG, and it comes back when you return to GeoTIFF.
- **A dense cloud fused in slabs stays within its memory budget.** Each slab is now sized with the overlap it shares with its neighbours, so its working memory no longer grows past what the plan allowed on large projects.
- **The map no longer throws an error in Safari when a layer is rebuilt under the pointer.** A layer replaced by a restyle or a new product stays until the map has drawn without it, so moving the mouse over the map at that moment no longer stops the hover readout.
- **The image list follows Next and Previous after a click on the selected photo.** Clicking the photo that was already selected, or Ctrl-clicking it off, no longer leaves the list's highlight behind on the next Picture ▸ Next, Previous or switch of image tab.
- **Find GCPs no longer bunches control in one place.** Its second search, which looks again where the block still has no control, now takes at most a few GCPs from each part of the reference it matched there. One part's local error, such as a tile matched a little off, can no longer pull the block towards it through a dozen GCPs that all share it; the parts around keep their control.
- **Half-frame réseau scans that are turned a little now stitch.** Stitching the two halves of a réseau frame no longer stops at the first cross when a half was scanned turned by more than about a degree; the crosses are now followed across the whole half as its scan lies.
- **A quieter COLMAP database export.** Exporting a COLMAP database no longer writes a line to the browser's developer console for every row it stores, which slowed the export of a large project.
- **Ctrl+` opens the console on every keyboard.** The shortcut now answers to the key left of 1 whatever that key types, so it works on German, French and other layouts where ` is a dead key or sits elsewhere.
- **A number typed in Settings is kept.** The 3D point budget, 3D near clipping distance and Memory budget fields no longer lose what you are typing when the dialog refreshes its storage and model figures, which it does shortly after it opens; on a busy machine the typed value could go back to the old one before you left the field.

- **The same photos give the same sparse model.** A sensor made for a film roll, or for photos whose metadata names no camera, now takes the median width and height of its frames, so its principal point no longer depends on which photo's metadata was read first. Frames cropped a few pixels apart used to give the sensor a slightly different size, and with it a different focal length estimate and sparse model, each time the same photos were added to a new project. A sensor whose size or principal point you entered keeps it.
- **Show advanced settings is greyed out where there are none.** In a dialog whose steps have no advanced settings for the current choices, the footer's switch is now greyed out and says so on hover, instead of switching on to show nothing.
- **A photo placed wrong early in Sparse Model is placed again.** When most of a photo's strongest image pairs disagree with the finished model, Sparse Model now takes the photo out and registers it again against the whole model, and the log names it. Before, a photo registered early from a few tie points could stay a little off when its error against its pairs stayed under the check's limit. The calibration is solved again after such photos have moved. A photo is only left out when it still disagrees with its pairs once placed again, as before.
- **SIFT keypoints are described where they were found.** Detect and Match Features now centres each keypoint's orientation and descriptor on its sub-pixel position, and tests it for an edge where it was refined to; before, both used the whole pixel the search started from, up to a pixel off in the keypoint's octave (several pixels in the coarse octaves). Two candidates that refine to the same extremum now give one keypoint, not an identical pair that fails the ratio test against itself. The descriptors match better, so more image pairs are accepted; blocks solved from the photos alone, without camera positions, gain most. With precise camera positions in the solve, results change little, and a flat nadir block's height can shift slightly with its calibration. Run Detect and Match Features again to use it on an existing project.
- **Firefox keeps the GPU through Match Features and Depth Maps.** Large uploads to the graphics card are now sent in small pieces once earlier GPU work has finished, so Firefox on Linux with a graphics card whose host-visible memory window is small no longer drops the WebGPU device with an out-of-memory error during matching, depth maps or mesh texturing and falls back to the CPU. When a run does lose the graphics card, the log now includes the reason the browser gave.
- **Depth Maps carries on after the GPU is lost.** When the browser loses the graphics card during Depth Maps, the remaining depth maps are now computed on the CPU. Before, they were skipped with a warning about missing sparse support, and the dense cloud came out empty.
- **The 3D view draws a cloud that arrives while it opens.** A cloud or mesh loaded while the 3D view was still starting up could stay missing from it until something else changed in the scene; it now shows at once.
- **Long names no longer break the layout.** A long name of a photo, GCP, scale bar, sensor, cloud or product is now cut short where space is tight, and shown whole on hover. Elsewhere it wraps. Before, a long name could push the match list's filter over the preview, wrap the match counts under the preview onto several lines, push the other columns of a table out of view, or run past the edge of a dialog when it had no spaces.
- **Sentinel-2 says why it finds nothing.** Find GCPs ▸ Sentinel-2… now shows where the search area lies and how large it is, and a search that finds no scene says whether the area has scenes that Max cloud or the dates leave out, or none at all, which means the area is in the wrong place. A GPS position of 0, 0, which a camera writes when it has no fix, no longer counts as a position: before, such photos put the search area in the open sea, and the search came back empty with only the advice to allow more cloud. An area too wide for one fetch is named before the search, and the search's area, filters and result go into the log.
- **One bad position no longer drops all camera positions.** In a project in longitude and latitude, a camera position that does not convert, such as a latitude beyond ±90°, is now left out on its own, with a warning that counts it, and the other positions still hold the block in Sparse Model. Before, that one row made Sparse Model run without any camera positions.
- **Cleaner Metashape XML for missing values.** The Metashape XML export now leaves out a value that is missing, such as a camera without a pose or a marker without a height, instead of writing it as 0. A camera without a pose stays unaligned in Metashape; a marker without a height is written as a check point, so it no longer pulls the block down to 0 m.
- **The license opens as text.** About ▸ MIT License and the third-party notices link in About ▸ Licenses now open the text in a new tab. Once WebSfM was installed for offline use, the new tab got a second copy of the app instead, which then reported that the project was already open. The license also opens offline.

## [1.0.0] — 2026-12-05

The first stable release. Most of the work since the last one went into results that hold: GCPs and camera positions that hold the block, film and satellite scans from fiducials to orthophoto, and dense clouds that keep their detail within the memory budget.

### Added
- **Keep only the object you click.** Smart Select in the mask editor now has Keep only this (K) beside Mask this (Enter): click an object and everything around it is masked, in one step instead of masking the object and inverting. The masks guide now says when to mask an object's background before alignment and when only before Depth Maps.
- **Photos left out of the sparse model say why.** The Quality Report's Not registered list now names a reason for every photo (too few keypoints, no accepted pairs, in a separate sparse model, matched but not placed) and says what to try for each, taking into account whether the photo is masked. Sparse Model logs how many photos it left out and why when it finishes.
- **A GCP marked in only one photo still holds that photo.** Sparse Model and Adjust with GCPs now use a control point marked in a single photo: its surveyed position pins that photo's ray through the mark, as at the ends of a strip where no second photo sees the point. Georeference still fits only points marked in two or more photos, and the GCP table shows such a point as holding its photo.
- **Atmospheric refraction is corrected for photos taken high above the ground.** Once GCPs or camera positions place the model, Sparse Model removes the bend that thinning air gives each ray, photo by photo, and Depth Maps, Orthophoto, Mesh texture and the undistorted-image export apply the same correction. The bend is worked out per ray against the vertical at the camera, through layers of air that curve with the Earth, so oblique photos are corrected over their whole frame up to the horizon, which a lens model cannot do. It matters for aircraft and film blocks, above all oblique ones; drone photos are left exactly as they were. The log names the photos corrected and how far the correction moved them. Sparse Model ▸ Atmospheric refraction turns it off: on a block whose lens is held to its calibration, removing the refraction can uncover a larger error of the opposite sign, and the block then fits its control worse. The Sparse Model dialog's labels and choices are also in German now.
- **See how many photos cover each patch of ground.** Evaluate ▸ Coverage on an aerial project now maps how many photos see each spot of the ground, as Metashape's image overlap does, and says what share of it one, two, or three and more photos see; **Tie points** switches to the map of where the matches landed. Each cell of the ground, at the height of the tie points around it, is projected into every photo. The map before counted the longest track among a cell's tie points over 64 cells, so a two-photo patch with one point from the next strip showed green, and a patch where matching found nothing showed nothing; two-photo ground is where a dense cloud has one other photo to confirm each depth (see the dense-cloud fix below). The section is also in German now.
- **A height datum for imported camera positions.** Import ▸ Camera Poses now asks what the positions' heights are measured from, as the GCP import does. With GCPs in another datum that converts, Sparse Model then converts the camera heights exactly instead of estimating the offset. The dialog is also in German now.
- **Depth maps of very large photos run in tiles.** A photo too large for one pass of Depth Maps, past the GPU's texture limit or its share of the memory budget, is now computed tile by tile, so satellite and film frames get depth maps at a far larger size than before, up to nearly the full scan when the memory budget allows. The coarse levels still run on the whole photo and each tile is seeded from them, the planar prior still spans plain areas across tile edges, and each source photo is cut to the part that can match the tile; a photo that fits runs exactly as before. The log says when a run uses tiles and why.
- **Check the open issues before you report a problem.** The bug button and Other ▸ Report a problem now open a dialog instead of a new GitHub issue: describe what happened, and it lists the open issues with those that share your words first, so you can add your report to one that is already there or open a new one. You choose what goes in (system info, the log, the project summary) and see the whole report before it is copied or saved as a file; nothing leaves WebSfM until you paste it. Only the list of open issues is loaded from GitHub. A log too long for GitHub keeps its newest lines, and the saved file keeps them all.
- **GCP residuals in full.** Control & Markers ▸ Residuals CSV saves every control point and checkpoint with its position, declared σ, its ΔX, ΔY and ΔZ on the ground, image RMS and leave-one-out residual, and the CRS, height datum and grid scale factor in its header. The Quality Report's GCP table gives the same figures, and its overview names them in plain words.

### Changed
- **A few large frames refine more of the lens.** Sparse Model's automatic self-calibration now also refines the second and third radial terms on a block of a few large frames, such as a strip of satellite or film frames, when each photo carries many observations. Before, those terms waited for a set number of photos, however much each photo showed, and a short strip kept only the first term. The principal point still waits for enough photos.
- **Close-range projects detect at full resolution.** In an object project, Detect and Match Features now detects SIFT on the whole photo, up to 8,000 px, and raises the keypoint limit with the photo's size up to 40,000, as Metashape's High does; aerial and film projects keep 2,400 px and 10,000 keypoints (Resolution rule ▸ By project type). Close-range cameras come out more accurate, at a few times the detection time. The same raise for every project was measured too and is not the default: on film blocks it took several times as long and the checkpoints got worse.
- **Depth maps take a third less space.** Depth Maps now keeps each pixel's surface normal in a compact form, so a map needs about a third less memory and storage, with the normals the same to well under a hundredth of a degree. Maps saved before still open and fuse as they are.

### Performance
- **Fiducial detection works on several scans at once.** Detect Fiducials now decodes as many full-resolution scans at a time as the memory budget in Settings ▸ Compute allows, one per worker, instead of one large scan at a time on any machine. The marks found are the same; on a machine with memory to spare, a block of large film scans no longer waits for one scan at a time.
- **Large dense clouds fuse faster.** When Build Dense Cloud works in slabs to stay within the memory budget, each slab now looks only at the part of each depth map that can land in it, instead of every pixel of every map; the cloud is exactly the same. On very large frames fused in many slabs this saves much of the fusion time.

### Fixed
- **GCPs and camera positions hold the block as they should.** One wrong GCP or camera position no longer bends the block, and a few precise GCPs keep their full weight beside many loose camera positions or reference-DEM points. Sparse Model and every re-solve now bound a far-off control residual (Huber), set for GCPs, camera positions and DEM points each from their own residuals, and name what they weighed less. Camera heights and GCP heights in different vertical datums are converted, or checked and reconciled, instead of being settled through the focal length. GCPs and camera positions are placed in a frame that is exact on the ellipsoid over the whole block, however large; orientation priors are turned into the solve's own axes; a model merged from pieces gets one more solve held to the control; Optimize cameras and Gradual selection keep a reference-DEM hold and a camera rig; a DJI photo whose RTK solution was float or single is weighted as such. When the control cannot hold the block, the closing line and the Quality Report say so. Robust GCP triangulation reaches its optimum, residuals and declared accuracies are ground distances, and Georeference warns when the GCPs lie close to one line rather than when they span little height.
- **More photos register, and in the right place.** Sparse Model now places photos at the ends of strips and keeps a nadir block over flat ground from bending while it registers. A photo with many matches to the model but too few 3D points to resect is placed from its relative orientation. A focal length known from the metadata or the sensor table is held while the photos register and refined with the rest of the lens once the model is complete. A weakly linked photo waits until better-linked photos have joined, so a run of photos no longer lands on the wrong facade. In an aerial project, Match Features tests each pair on a larger sample before it skips it, so neighbouring strips that share a few hundred matches are matched in full.
- **Lens and shutter are solved only where the photos support it.** Self-calibration ▸ Auto now decides per camera group, and Sensors ▸ Fixed holds the ticked terms. A calibrated camera group keeps its lens while the others self-calibrate, and each group frees its higher terms on its own photos. A quality card in Sparse Model changes only the iterations and the reprojection gate. The rolling-shutter readout is kept unless it worsens the fit or passes a time a sensor can take, never on film scans, and a rolling-shutter pose stands for the middle of the readout. Implausible lens decentring is rejected. A portrait photo with an EXIF rotation turns its gimbal angles, sensor width and readout direction with it, and the COLMAP and Metashape exports warn about such photos.
- **Film and satellite scans work end to end.** Detect Fiducials with Generic marks now finds the marks itself on raw scans with a wide border and a data strip, checked against the layout of the whole flight. Images too large for one pass are detected in tiles, from a workflow too, at any detection size, and every step reads a large scan at the size it asks for. Depth maps stay within the GPU's texture limit and ignore the film frame and fiducials. The 9 × 18-inch frame of satellite mapping cameras is a known format, and a fiducial placed from the frame edge sits on it.
- **Find GCPs covers the whole block.** Parts of the block the first search left without control, its edges and parts a stable-ground layer barely covers included, are searched again with larger tiles and a wider reach. A part that still has no candidate is named in the summary and the log, so a block no longer tilts about a side without control unnoticed.
- **Depth maps and dense clouds are more complete.** Ground that only two photos see is now kept, and slanted surfaces such as façades and steep roofs get far more depths right. Where only two photos see a spot, a depth the other photo confirms is kept, which fills the gaps along the strips of a block flown with little side overlap. PatchMatch draws its plane hypotheses over every orientation that faces the camera, photos of different resolution confirm each other's depths, each photo's depth range comes from the tie points it sees, the geometric check reads the other photo's depth at the exact point, and undistorted photos mark what lies off the photo.
- **Large projects stay within memory without losing detail.** When the chosen quality does not fit the memory budget, Depth Maps now works at the largest size that does, instead of the next lower quality. Dense Cloud spaces its points wider before it reads fewer pixels, and a coarser Point density no longer thins the cloud twice. DEMs read the whole dense cloud when the budget holds it. Dense steps count the reference rasters a project has loaded, the same dense cloud comes out in memory, streamed or in slabs, and very large dense clouds export as LAS or LAZ. A crashed worker no longer ends a depth-map run, and one GPU error no longer moves the rest of the run to the CPU.
- **Orthophotos and DEMs.** True orthophotos no longer pull roof colour onto the ground beside it, and orthophoto overviews have no dark fringe. A DEM built in blocks draws its full-resolution tiles in its tab, a DEM's GeoTIFF names its height datum and unit, and Products ▸ Reflectance map makes a map again.
- **Coordinate systems and heights are converted correctly, or refused.** A coordinate system WebSfM cannot handle correctly is now refused with what to choose instead, rather than giving wrong or empty coordinates. One whose datum shift needs a grid file goes through the EPSG Helmert transformation for its datum where there is one (good to a few metres, and the picker says so), instead of turning every coordinate into NaN; systems counted west and south are refused instead of mirrored; Georeference refuses a CRS that is not conformal. Heights in a feet CRS stay in feet, EGM2008 heights are converted to a few millimetres, imports log which datum shift they used, `.prj` and COPC files carry the EPSG definition of any CRS in a form GDAL reads, and georeferenced 3D Tiles sit at the right height on the globe.
- **Imports read what the file means.** Import ▸ Camera Poses now reads yaw, pitch and roll as a drone gimbal's and asks whether the file's heading is against grid or true north. Import ▸ SfM project reads the lens models of nerfstudio and OpenMVG; a one-band 8-bit GeoTIFF imports as an orthophoto; a GCP or pose file with swapped latitude and longitude says so; and Camera Poses, Calibration and GCP File open their dialog again after a file is chosen. A damaged `.websfm` or COLMAP zip is refused, and a project file that claims an outsized size is not read.
- **Exports open correctly in other programs.** PNG and JPEG exports now carry their CRS in a form QGIS reads, and ASCII PLY keeps map coordinates in double precision. LAS and LAZ with extra fields are written as LAS 1.4 and keep their GPS time type, a COLMAP workspace export holds the photos in a reopened project, and a GeoTIFF too large for the format is refused instead of written broken.
- **Projects keep everything you did.** Imported camera positions, masks and depth-map previews now survive a project's opening, and masks made while stepping through photos are all saved. A write that project storage refuses now warns, naming what was not saved. Switching projects ends any tool still open from the last one, leaving a project with failed saves asks first, and a second open or run while one is in progress is refused. A stopped run continues with the memory budget set now, and preferences work in a private window. A project whose matches were saved in a layout this version no longer reads says so on opening and asks you to run Match Features again, instead of opening as if it had never been matched.
- **Failures say so, and long sessions hold less memory.** A failed model download, quality scoring, reflectance map, video import or export now says why and closes its progress bar unfilled. A matching run in which no pair could be matched now ends with an error that says what to do, instead of a success with nothing in it, and a run with some failed pairs counts them. An error no code caught is written to the console, so a bug report holds it. Closing the 3D view, removing a mesh while its texture decodes, restyling a streamed cloud and rebuilding the map free their memory.
- **Dialogs behave the same everywhere.** Every greyed Run button now names the field that is blank or out of range, and a blank number never reaches a run. Deleting asks first everywhere, and so does closing a dialog with edits not yet applied. Escape closes only what is on top, dialogs that cannot close while they work hide their ×, processing dialogs remember their last choices and show their warnings, and Workflow blocks run the values they show, a chosen preset included.
- **More works from the keyboard and with a screen reader.** Glossary terms open their help on focus, Delete closes the focused tab, and the map's Layers rows and the camera pose table respond to Enter and Space. Shortcuts stay with the dialog in front, and screen readers hear the mask tools, the progress card and the ribbon's tabs.
- **3D view, map and raster tabs.** One 3D tool is on at a time, and Measure in 3D and 3D Tiles work on a project with only a mesh. Tools that need a whole dense cloud say so on a streamed one, a double-click finishes a 3D measurement cleanly, a selection survives leaving the selection tool, the match graph keeps working after a right-click, and Align by point pairs starts over when the clouds change. On the map and in raster tabs, placing GCPs, measuring, copying coordinates and the status bar's readout behave as they should.
- **Masks and image quality.** Smart Select answers a click made while it is still reading the photo, a photo with its background removed is no longer scored as underexposed, and 16-bit TIFFs show correctly in Safari.
- **Console and wording.** Commands for a photo or raster tab now say what to open when none is in front, and a command typed while Activity shows switches the console to All. Scale bars take inches, feet and US survey feet. Numbers and dates follow the app's language, labels name the right buttons and dialogs, and the references cite the published papers.

## [0.9.0] — 2026-11-22

### Added
- **Debug ▸ Flags, for testing the internal tuning values.** Other ▸ Debug ▸ Flags… lists the values WebSfM is tuned with, by group, with their defaults and a short help on each (what it does, which way to move it, what that costs), and changes them for this session, as the console's `set` does. A changed value is bold with a Reset beside it, a search finds a value by name or help, and **Keep after reload** keeps them in this browser (never in the project; one a later version no longer has is dropped with a warning). Each change shows in Activity with the `set` command that makes it, and the console gains `set default` to put back every value. While any value is changed, the ribbon shows how many, and the Quality Report (and its HTML export), the Project Summary, System info ▸ Copy for bug report, the console's Save TXT and the log of every project opened and every run name them, so a result is never judged without them. These are not settings: what a project should choose stays in the dialogs. With no flag changed nothing runs differently.
- **A warning when RTK positions cannot fix the focal length.** After Sparse Model, when survey-grade camera positions alone hold a block of nadir photos flown at about one height and the focal length was self-calibrated, the log warns and Quality Report ▸ Calibration says how far 0.01 % of focal error moves the heights, with what to do: GCPs as control, or a calibration from a block flown with control. Over a flat nadir block a longer focal and a higher camera take the same photo, so the positions fix the cameras and the focal error lands on the ground's height; only the cameras' height differences let the positions see it. The check compares the robust spread (NMAD) of the positions' heights with the flying height above the sparse cloud and warns under 5 % (photos tilted more than 20° count as obliques; with more than 5 % of them it stays quiet, as it does with GCP or DEM control or with consumer GPS). It changes no result. On a flat RTK block without GCPs it warns where the solved focal was a few hundred ppm short, which put a few centimetres of vertical bias on the checkpoints while the focal's statistical σ looked far smaller; a block with enough relief stays quiet, its positions pinning the focal.
- **Saved views of the 3D view.** View ▸ Camera ▸ Views keeps where the camera stands under a name, perspective or orthographic, and brings it back with a click; the views are saved with the project, and one saved on an earlier sparse model is marked. In the console: `view save`, `view go`, `view rename`, `view remove`.
- **An orthographic 3D view.** View ▸ Camera ▸ Orthographic (key 5) shows the scene without perspective, so heights and distances read the same across the view: for checking a façade, a profile or a plan. Picking, selecting, measuring and the presets work in it as in the perspective view.
- **Rename and delete dialog presets in one place.** Settings ▸ Storage ▸ Dialog presets lists the presets of every dialog, by dialog, to rename or delete them; an open dialog's Presets ▾ follows at once.
- **Undo point edits.** Ctrl+Z in the 3D view (or Undo in the selection toolbox) takes back Delete, Keep only and Assign class, Ctrl+Shift+Z redoes them, for as long as the project is open: an edit of the "(edited)" copy puts its points back, the first edit removes the copy and shows the original again. Up to 10 steps, holding at most 1 GB of replaced points; for a cloud streamed from storage, the last 3, whose earlier versions stay on disk until then (undo puts them back without rebuilding). In the console: `cloud undo`, `cloud redo`.
- **Ctrl+S confirms the project is saved.** WebSfM saves as you work; Ctrl+S now waits for the last change to be written and says so, instead of the browser offering to save the web page.
- **Faster around the 3D view.** Double-click a point of a cloud or mesh to orbit around it, use the number keys for the camera presets (7 top, 1 front, 3 right, 9 the opposite side, 0 the overview), and save the view as a PNG with View ▸ Camera ▸ Save Image. The ribbon's tooltips name the keys.
- **Find photos in a long image list.** A filter over the image list shows only the photos whose name holds what you type, or those not aligned, disabled, without keypoints or not loaded. The arrow keys in a photo's tab then step through only those, and Ctrl+A selects them all for one right-click (Disable, Detect features…, Remove…). The image list's words are now in the translation catalogues too.
- **Step through the photos with the arrow keys.** In a photo's tab, → / PgDn and ← / PgUp (or Picture ▸ Previous and Next) show the next or previous photo in the image list's order, in the same tab, and the list selects it; mask editing and GCP marking stay on, so a set of photos can be checked or marked one after another.
- **Change the capture type of a project.** Project Settings ▸ Capture type switches a project between Aerial survey and Object capture after it was made, and the defaults that depend on it follow (the detection resolution, Min consistent views, Point position, and the map, CRS and GCP tools of an aerial survey); results made before are kept. In the console: `project type aerial|object`.
- **Take your settings to another computer.** Settings ▸ Storage ▸ Export saves your preferences, dialog presets and workflow templates to a file, and Import… reads it back in another browser or on another computer; the memory limit, the workers and the GPU switch stay with the computer they suit. **Reset all settings** puts every setting back to its default and keeps projects, presets and templates. Which stored value is a preference, a computer's own, the layout or the app's memory is one table.
- **Back where you left off.** WebSfM opens the project you had open last when it starts, with the tabs it had open (photos, GCPs, DEMs, orthophotos, reference rasters), instead of the project list; switching back to a project brings its tabs back too. Settings ▸ General ▸ On start turns it off. A project that did not finish opening the last time (the tab crashed while it loaded) is not opened again: the list shows, with a note why.
- **Choose the language in Settings.** Settings ▸ General ▸ Language lists the languages by how far they are translated: English in full, German in part (what is not translated yet shows in English), and Spanish, French, Italian, Portuguese, Chinese and Japanese as not translated yet, greyed out. Before, German could only be chosen with `lang de` in the console; it is still never picked from the browser's language while it is partly translated.
- **Figures in the Glossary.** 46 Glossary entries that waited for a diagram now have one, from SIFT's scale space and the fundamental matrix to PatchMatch, seamlines, graph cuts and ground classification, in the light and the dark theme. Each is drawn from computed geometry: the cost curves are real ZNCC against candidate depths, the graph cut is found by max flow, view selection and ICP really run, and the polar map is shaded by each projection's computed scale error over Natural Earth's Antarctic coastline.
- **See whether a change made the model more accurate.** Evaluate ▸ Accuracy now starts
  with **Since the fit before**: every Georeference keeps the accuracy it reached, and the
  last fit is set against the one before (▲ better, ▼ worse), with what changed between
  them (Optimize Cameras, a new Sparse Model, control points added or dropped). **Every
  fit** lists the last 20, saved with the project, and each fit writes its numbers and
  the ones before to the log. Only independent checks are compared: checkpoints, control
  points left out in turn (four or more), and the camera positions when the fit was made
  to the GCPs; a control point's own residual, which always shrinks when it is used, never
  counts, and an error measured on other points than before is shown as not comparable.
- **Optimize Cameras can refine the whole lens.** Its Free parameters have a third choice,
  **Full lens** (f, cx, cy, k1–k3, p1, p2; a fisheye's k1–k4), as Metashape's Optimize
  Cameras: the lens is solved with the cameras and points from the pixels the photos
  recorded, and the solved lens becomes the model's, so dense, the GCP marks and every
  view of the photos use it. A model whose lens carries an earlier run's correction on top
  of its sensor's is solved through both. Where the model's lens is wrong, Full lens
  recovers it and leaves far smaller residuals than Focal length; it is not yet measured
  against checkpoints, so Focal length stays the default.
- **Rebuild what a changed model outdated.** After Optimize Cameras, gradual selection,
  Adjust with GCPs or a refit outdates the products, a message offers **Rebuild…**, and
  **Reconstruct ▸ Rebuild Outdated** does the same at any time: a workflow of exactly the
  steps that rebuild the main products, in order (Georeference first when the fit is gone,
  then depth maps, dense cloud, mesh, DEM, orthophoto), each from its dialog's last
  settings, opens in the Workflow Builder to check and run. Nothing starts by itself.
- **It says when the GCPs wait for Georeference.** Once three or more GCPs can be used but
  the model is not georeferenced with them (never, only by camera positions, or the fit was
  dropped because a GCP it used changed), the Control & Markers table says so with a
  **Georeference…** button, and the sidebar's Control & Markers header shows it.
- **Edit GCPs on the photo or reference raster in front.** The Picture tab and an imported
  reference raster's tab have their own **Edit GCPs** button, the same as Reconstruct ▸
  Georeferencing ▸ Edit GCPs. On a reference raster it shows the Points toolbox and the GCPs
  as rings, and a click places the selected GCP there or adds a new one, with X/Y, σ and Z
  read as **Add GCP here** reads them; a drag still pans. Not on a DEM or orthophoto built
  from the same photos, which would make the control circular.
- **The GCP view shows the photos a point is likely in.** Below its marks, dashed squares
  show each photo that has no mark of the GCP yet, centred where the model puts it (from
  two or more marks, or from its X, Y, Z through the georeference); click where the point
  is to mark it there, or ✓ to mark it at the crosshair, × to hide it, and A / X / S from
  the keyboard. A mark is moved by dragging in its square. Only what you place is stored.
  The point is triangulated once from its marks (robust, a disagreeing mark left out) and
  projected into every registered photo, so a mark taken away comes back within a few
  pixels of where it was.
- **A GCP without coordinates shows where the model puts it.** Marked in two photos of a
  georeferenced model, its empty X, Y and Z cells in the Control & Markers table show the
  model's position greyed, to help you find the point on a map or in the field; it is
  never stored as the surveyed position. A GCP placed on the map (right-click ▸ Add GCP
  here, or Edit GCPs) takes Z from a reference DEM that declares its vertical accuracy,
  as one picked off a reference raster does. Clearing X or Y in the table now leaves it
  empty instead of 0.
- **Aligned photos open in Allmaps.** Export ▸ Allmaps writes one Georeference Annotation
  per aligned photo, the IIIF format Allmaps reads, so the scans on your IIIF image server
  open in Allmaps Viewer warped onto the map. You give the photos' IIIF address with
  `{name}` or `{stem}` for each file name, and the project keeps it for the next export;
  the control points are the ground grid Photos on the map draws each photo with (13 × 13
  rays cast onto the tie points, in WGS 84, thin plate spline), and the mask is the
  photo's frame, a film scan's fiducial frame, without what lies past the horizon. Needs a
  georeferenced sparse model. Allmaps' own libraries read the file, and their thin plate
  spline lands close to WebSfM's own ray cast between the grid's nodes. The export reads
  each photo's `info.json` from the server: a copy served at another size (a smaller
  derivative) gets its control points scaled to it, one served in another shape (cropped
  or turned) is left out, and the Image API version is taken from it; the log says what it
  found. Neighbouring photos warped by Allmaps' renderer from the exported file meet
  without a step at their seams.
- **Keep using one version.** Every release from now on also stays at its own address,
  which never updates (`websfm.app/v/0.9.0/`): About ▸ Version ▸ Keep using … opens it,
  and About lists the other versions. websfm.app itself stays the newest version. A
  **Pinned** badge beside the name marks an old version. All versions share your projects;
  a project remembers the newest version that opened it, and an older version refuses to
  open it rather than drop what the newer one added on its next save. The same version runs
  the same algorithms and defaults; a different GPU, browser or thread count can still
  change a result slightly.
- **Sparse Model names pairs that may be false matches.** After the run, every pair is
  checked against the finished model, and a warning names a pair that holds a photo in
  place while most of that photo's other pairs disagree; View ▸ Inspect ▸ Matches shows
  the check in a Model column (may be false, disagrees, overruled, agrees), sorts and
  filters by it, and colours those pairs in the graph; `stats matches` in the console
  lists them. Each pair's score is saved with the model. A healthy model gets no warning;
  overruled pairs are mostly false but include some true wide-baseline pairs, so overruled
  is shown calmly. A photo is judged by its pairs, not its matches, and one with more than
  two agreeing pairs is never held. The check takes seconds even on large projects.
- **Everything you click can be typed in the console.** `run` takes every step a workflow
  can run unattended, with its settings (`run dense minViews=3 mesh preset=high`), and
  the edits you make by hand are commands too (`gcp disable "GCP 12"`, `product main
  "DEM 2"`, `image rename`, `sensor set`, `region clear` …); hovering an Activity line
  shows its command. Before, `run` knew nine stages at their defaults and only pairs could
  be edited by name; it now knows fifteen (the Tools edits Filter, Normals, ICP, Clean,
  Smooth and Decimate besides), each setting checked against what the Workflow Builder
  allows, and 37 edits of images, groups, sensors, products, layers, GCPs, scale bars,
  the region and the orientation. **help edit** and **help run dense** list them.
- **Matching shows its steps.** The progress dialog of Match Features lists the passes the
  run can take (finding similar images, matching the pairs, re-testing gated pairs,
  repairing a split graph, detecting the gaps again, finding turned photos) with a bar and
  count for the running one; a pass that runs only when the graph needs it is marked ◌,
  "runs only if needed". Before, everything after the pair pass shared the last tenth of
  one bar, which could stand near 100 % for many minutes while photos were detected and
  matched again. The detecting part now counts in images.
- **Flights in opposite directions match with SuperPoint, DISK and ALIKED.** When matching
  leaves pieces apart, or held to the block only by weak pairs, a small SIFT look at their
  photos measures how each is turned against the main block, and photos turned a quarter
  turn or more are detected again turned and matched again (Match Features ▸ Repair a
  split graph ▸ Find turned photos, on by default). Learned features hold only about ±15°
  of rotation, so film flights flown in opposite directions stayed apart; now the turned
  photos join the block and many more of them are placed.
- **WebSfM asks whether scans are film.** When photos carry no camera tags and look like
  scans (roll numbers in the names, large square frames, greyscale, or a scanner's tags),
  Sensors and Sparse Model ask whether to **Treat as film**; a film sensor without a focal
  then starts from a 6-inch lens on 9-inch film instead of a digital camera's guess. Bare
  scans used to start from the scan width, far from the true focal, and few registered; as
  film the starting guess is within a few per cent. The focal from pair geometry stays off
  for film: vertical pairs, looking along near-parallel axes, scatter it widely. A film
  sensor without fiducial marks now keeps the scan's pixels in depth maps, Find GCPs and
  exports, as its sparse run does; before, every photo of it was skipped.
- **See and change which photos use which sensor.** Images ▸ Group by ▸ Sensors lists the
  photos under their sensors: drag photos onto another sensor, or right-click ▸ Set sensor
  or New sensor from selection. Clicking a sensor's photo count in Sensors selects its
  photos. Before, a photo's sensor showed only in its details, and moving one meant the
  Split camera group dialog.
- **Mask the film frame of each scan.** Tools ▸ Images ▾ ▸ Auto mask ▸ Edges ▸ **Film
  frame** finds where the photograph begins on every scan, past any bright scanner bed and
  the dark film border with its fiducials, dials and data strip, and masks the frame, with
  an inset for the notches and rounded corners; no fiducials needed. A side that lands far
  from the other scans of the same size (dark ground or sky at the edge) takes theirs.
  Each side is the median brightness across the middle 60 % of the scan (a white data card
  does not lift it), and the photograph starts where it stays bright for 3 % of the side.
  It does as well as a frame mask drawn from the fiducials: more cameras and points than
  without masks, and a much smaller registration error. Frame and Text together gave the
  same pairs as Frame alone: the print sits on the frame.
- **Mask the text on film scans.** Tools ▸ Images ▾ ▸ Auto mask ▸ **Mask text** finds and
  reads the frame numbers, data strips, data cards and annotations on the photos and masks
  them, so the same print on every frame no longer matches between frames; text a camera
  prints at the same place is masked on all of its photos, even where glare hid it. It
  runs PaddleOCR's PP-OCRv5 mobile detector and English recogniser in the browser (13 MB,
  downloaded once with your permission), one photo per worker, and keeps what it read on
  each photo, so a second run with other settings only redraws the masks. A line is masked
  when it reads with at least 0.9 confidence and three letters or digits, or, with
  Recurring text, when a reading of at least 0.5 sits at the same place on at least three
  frames (and 20 %) of a camera, placed through the fiducials where every frame has them.
  Buildings and other texture the detector boxes read below the bar, while printed data
  lines, scales and dates read near 1.0. A 10k-px scan is read at 1/4 in 960-px tiles, in
  seconds and a few hundred MB. On film blocks text masks register more cameras, with more
  points and a smaller registration error than no mask; a frame mask from the fiducials
  does better still, and printed text usually lies outside it, so on film mask the frame
  first: Text adds what is printed inside the photograph.
- **Read the focal length and date printed on film photos.** Tools ▸ Images ▾ ▸ **Read
  text…** lists the text read on each photo and the calibrated focal length and flight
  date a camera's photos agree on (each photo votes once), and sets that focal length on
  a film camera with one click. Readings are fixed for the usual OCR confusions (O for 0,
  l for 1) and a bare number counts only near a common lens (88, 152, 210, 305 mm):
  "152.86" and "UAGI 6056 151,78" give 152.86 and 151.78 mm, "9-6-78" 6 Sep 1978,
  "22-8.80" 22 Aug 1980. A focal length whose leading digits are not on the scan (a data
  card cut off at the photograph's edge reads "3.46 mm") is completed into the 6 in band
  when exactly one completion fits, and the dialog says so. On the film blocks tried, the
  focal length read matched the camera's calibration certificate.
- **Match large sets without positions in a fraction of the time.** Match Features ▸
  Pairing ▸ **Similar images** pairs each photo with the 20 photos that look most like it,
  and up to 20 more spread over the scene, found from the features already detected,
  instead of matching every pair; it is where the dialog starts for more than 200 photos
  without camera positions. The spread-out picks tie each strip to its neighbouring
  strips, where the most similar photos all come from a photo's own strip and a strip
  could hang off one end. On a block of about 2,000 oblique photos it matched a small
  fraction of the pairs in a fraction of the exhaustive time and placed nearly every
  camera; on smaller blocks it gives the same cameras and accuracy as exhaustive matching
  from far fewer pairs. The same project gives the same pairs on every run. Each photo's
  descriptors are summarised in one VLAD vector over a 64-word codebook learned from the
  project itself (Jégou et al. 2010, with the intra-normalisation of Arandjelović &
  Zisserman 2013), so it works with every detector and downloads nothing. Film scans start
  on it too, where they started on Sequential: on film blocks it registered more scans
  than footprint preselection, exhaustive or Sequential matching (file names sort camera
  by camera, so capture order misses the links between them).
- **Sequential matching joins a second pass over the same place.** Match Features ▸
  Sequential ▸ **Find revisits** (on by default) also matches each photo with the 5 photos
  that look most like it, wherever they are in the sequence, so two laps or a strip flown
  back become one model, where Sequential alone left a lap apart.
- **The DEM's vertical accuracy in survey terms.** When a project has a DEM, the Quality
  Report export adds *DEM accuracy at the checkpoints (ASPRS 2023, NVA)*: the DEM's height
  at each checkpoint against its surveyed height, as RMSE_V with the checkpoints' declared
  accuracy counted in, the mean error and the blunders, and the standard's "tested to
  meet" sentence with at least 30 checkpoints. Checkpoints outside the DEM or on a gap are
  counted and left out.
- **Diagrams in the help.** Twenty-one glossary entries now show a figure: ground sample
  distance, lens distortion, baseline and parallax, RANSAC, focal length and field of
  view, triangulation, the pinhole model, the principal point, statistical outlier
  removal, DEM of difference, mesh smoothing, surface normals, contour lines, DEM
  binning, cut and fill volume, gauge freedom, the Lowe ratio test, tracks, the COG
  pyramid, the match graph and camera pose. Each is drawn from computed geometry
  (the distortion from the radial model, the uncertainty ellipses from the rays, the
  smoothing and the contours by running the algorithms), not sketched.
- **Accuracy at the checkpoints in survey terms.** The Quality Report export has a section
  *Accuracy at the checkpoints (ASPRS 2023)* with RMSE_H, RMSE_V and RMSE_3D, the
  checkpoints' declared survey accuracy counted in as the ASPRS Positional Accuracy
  Standards (Edition 2) ask, and the GCP tab shows RMSE_H / RMSE_V. The section lists per
  axis the mean error, standard deviation and RMSE, flags a mean error over 25 % of the
  RMSE and residuals over three times it, and writes the standard's "tested to meet … for a
  X cm RMSE_H horizontal positional accuracy class" sentence only with at least 30
  checkpoints that declare their accuracy; with fewer it gives the figures marked as not
  compliant. Checked against the standard's worked example (a 1 cm fit to checkpoints
  surveyed at 2 cm gives 2.24 cm). The figures describe the adjusted block; a DEM or
  orthophoto adds its own error.

- **Every ribbon button says what it does.** Hovering a button in Import, Reconstruct,
  Evaluate, Export and Other, or View ▸ Inspect, now shows one line on what it does (the
  formats an export writes, the stage a Reconstruct button runs) instead of its label
  again; the console's `help` shows the same lines. The full list, with each command's
  place in the ribbon and its guide article, is in
  [docs/features.md](docs/features.md), generated from the ribbon so it stays complete.
- **Measure on the map without a DEM or orthophoto.** On the 2D map, Tools ▸ Measure ▾ ▸
  Ruler and Area now work over the basemap, the photos or the footprints alone: the
  measuring window's Layer is **Map**. Lengths and areas are taken on the WGS 84
  ellipsoid (Vincenty's distances, an equal-area projection for areas), so they are
  ground values in any project CRS, a map in degrees included, and saved ones follow a
  change of CRS instead of going stale. Checked against Vincenty's Flinders Peak to
  Buninyong line (54,972.271 m), the WGS 84 quarter meridian and the closed-form area of
  latitude/longitude cells (within 1e-6 at 1 km, 1.3e-5 at 110 km). Profile and Volume
  still need a DEM, and the model frame still needs a raster to measure on.
- **Turn a photo in the match preview.** In Matches, right-click either photo of the
  pair and pick Rotate clockwise or Rotate counterclockwise to see it the way up that
  matches the other one; its matches turn with it. The view alone turns: the photo, its
  keypoints and matches stay as they are, and the turn lasts for the session in every
  pair the photo is in. Without a sparse model the status bar now counts the pair's
  matches, which it showed doubled before.
- **Keypoints and matches exported as JSON import too.** Import ▸ Keypoints and Import ▸
  Matches read the JSON files the keypoint and match exports write, as they already read
  the CSV, so a project's features move to another whichever format they were saved in.
  The export's pair list alone holds no matches, and the import says so.

### Changed
- **Bundle adjustment keeps full precision between solves.** The cameras, points and lens
  now go into the solver and come back in double precision, so each solve of Sparse Model
  starts exactly where the last one ended instead of from a rounded copy. On real blocks
  the rounding was tiny and the result is the same within noise, at the same speed. Where
  a solve starts far from its minimum it matters: on large standard bundle adjustment
  problems the final cost now matches Ceres' instead of ending a few per cent higher, in a
  third to half the time.
- **The 3D view's toolboxes in German.** Measure in 3D, the turntable and Select points (with the LAS class names) now show in the interface language, as the image list and both settings dialogs already do.
- **Settings, regrouped.** The two run switches (Keep the screen on, Notify when a run ends) moved to Settings ▸ Compute ▸ During a run, and the settings almost nobody changes (a satellite source of your own, the 3D near clipping distance, the number of compute workers) show with **Show advanced settings**, now in the Settings footer as in the processing dialogs. The Memory safety limit says in plain words what it does and when to change it, and Downloaded AI models lists the models actually downloaded.
- **Glossary figures follow the light theme.** In light mode the diagrams in the Glossary
  and the Guide are drawn on a light background with darker lines and labels, instead of
  always in the dark palette. The SVG files stay as drawn; the app maps each palette
  colour to a theme colour as it shows them.
- **Import mirrors Export.** The Import tab has a Features group like Export's (Image
  Fiducials, Keypoints, Matches), and one SfM Project button whose dialog starts with
  the format: COLMAP, Metashape or Other SfM. Keypoints and Matches open the same dialog
  as the old Keypoints & Matches button, which still takes both kinds of file at once.
  The dialog opens on the format last used, and the console's `import colmap`,
  `import metashape` and `import bundler` still open it on theirs. The guide follows: its
  Metashape article is now a section of Import an SfM project.
- **Build Mesh textures the mesh from the photos.** A new Texture step, on by default,
  bakes the photo texture onto the mesh the run makes, so one run gives a textured mesh
  instead of a vertex-coloured one and a second copy from Tools ▸ Mesh ▸ Texture. It runs
  Texture Mesh's own bake at the chosen Texture resolution (Full, Medium or Draft, as that
  dialog's cards); the vertex colours stay for viewers that ignore the texture. Turn it
  off for a quick look at the shape, or to decimate and texture with the tool. Without
  registered photos the mesh keeps its vertex colours, and a workflow whose Texture Mesh
  block follows Build Mesh leaves the texturing to that block. It is a setting because it
  costs time: on a large aerial block the texture can take longer than the mesh itself.
- **Every export says what it writes, and lets you pick it.** Export ▸ Point Cloud, Mesh,
  3D Tiles, DEM and Orthophoto have a Source list of every cloud, mesh or product of that
  kind, with its size and which is the main one. It starts on the one you have selected,
  else a textured mesh, the main mesh or the main dense cloud, so a project with a dense
  cloud no longer exports its sparse model by default, and a textured mesh made with Tools
  ▸ Mesh ▸ Texture is no longer passed over for the mesh it came from. Model JSON, SfM
  Project, Undistorted Images and Allmaps name the main sparse model when there are several.
- **Every dialog has the same title bar.** The Inspect tables (Image Table, Camera Poses,
  Control & Markers, Matches) and the image and product information now show their title
  like every other dialog, with counts in a line under it and their controls beside the
  close button; the Image Table's tabs sit in a row of their own.
- **The log says why a georeference was dropped.** A georeference is kept only while what
  it was fitted on stays the same; when it is dropped, the console now says what changed
  (the camera positions, the GCPs, the photos, the cameras, the sparse model or the CRS,
  with how many records) and to run Reconstruct ▸ Georeference again. A rebuilt sparse
  model logs it as information, anything else as a warning; Detail lists the records.
- **Photos on the map follow the ground.** View ▸ Map ▸ Photos now places each photo of
  the sparse model by its aligned camera: a 13 × 13 grid of rays per photo is cast onto a
  surface of the tie points, so a photo follows the relief and its lens distortion is
  corrected, and a film scan shows only what is inside its fiducial frame. It works
  without footprints, on the CRS map once the model is georeferenced and in Model Frame; a
  photo outside the sparse model is still stretched into its footprint. Before, every
  photo was a flat stretch between the four corners of its footprint, which needed
  imported poses and ignored the lens and everything between the corners. The layer now
  starts with every photo (Layers can show the selected one alone), and when the model is
  not georeferenced the map says the photos are placed by their footprints and how to
  change that. The grid is cast only for the photos drawn, on the main thread, in well
  under a millisecond a photo.
- **The console log reads the same everywhere.** Each line's source names the part of
  WebSfM it comes from, as the ribbon does (Sparse, Georeferencing, Fiducials, System …),
  each step ends in one green line with its result and time, and the per-photo and
  per-pair lines moved to Detail. Before, one step was logged under up to three sources
  (Reconstruction, SfM, Compute), 31 success lines came from the middle of a run (one per
  registered photo), the dense cloud, DEM, orthophoto, mesh and reflectance map had no
  closing line, a worker's warnings arrived as plain lines, and numbers took the
  browser's language ("1.234" in German). Logs saved before show under the new names.
  The wording too: a failure reads "what failed: why" (it came in four forms, and some
  errors named no step at all), and the lines shown by default say bundle adjustment,
  calibration and tie point instead of BA, intrinsics and sparse point; solver internals
  moved to Detail. 529 warning, error and flagged lines were read by hand.
- **Rolling shutter is on by default.** Sparse Model ▸ Rolling shutter now estimates the
  readout time unless you turn it off; it acts only on photos with a capture time, so a
  camera with a mechanical or global shutter solves to a readout near 0, and a project
  that already ran Sparse Model keeps its last settings. On a drone block with a rolling
  shutter and GCPs as checkpoints, the horizontal checkpoint error fell to a fraction.
- **Four GCPs refine the focal length.** Adjust with GCPs now refines the focal length and
  lens with four control GCPs (it needed five), so a nadir block with four GCPs no longer
  keeps a wrong self-calibrated focal and the height error it brings; with four GCPs the
  checkpoint heights came close to those with every GCP as control. Three GCPs do not pin
  the focal, so three still keep it fixed. Weighting the GCP marks harder helped only in
  some cases and hurt in others, so the mark accuracy stays 1 px; taking the GCP marks out
  of the robust loss changed nothing that mattered, so it was left out.
- **Quality Report ▸ Sparse in plain words.** Its tiles and table say tie points,
  reprojection and "before / after bundle adjustment" in full (it said Pre-BA, Post-BA,
  Keypts and Obs), and it follows the app's language, with numbers and dates as that
  language writes them. Compare runs and the report export use the same words.
- **Edit Mask is on the Picture tab, Edit GCPs in Reconstruct ▸ Georeferencing.** Open a
  photo and Edit Mask sits beside its Mask toggle; Edit GCPs and Find GCPs share one
  button's space before Georeference. Tools ▸ Images ▾ now holds only the tools that work
  on many photos at once.
- **Auto mask runs like the other tools, and masks the edges and the text in one run.**
  Its settings are two numbered steps, Edges (Off, Fixed strip or Film frame) and Text,
  and Run writes the masks in the progress window, where the dialog used to stay open
  with Apply buttons per image size while settings could still change under a run.
  **Photos** limits a run to one sensor, such as one film roll. With Edges and Text both
  on, the text is added to the edge mask, so If a mask exists ▸ Replace keeps both.
- **Film scans get one sensor per roll.** Scans that name no camera are grouped by the
  roll in their file name (`CA214732V0046.tif` → CA214732V), and by scan format within it,
  instead of by exact image size. Exact sizes split frames of one roll cropped a pixel
  apart over several sensors, and put cameras of different flights that scan to the same
  size on one; by roll it is one sensor per camera of the reference calibration. Scans
  without a frame number in the name are still grouped by size.

### Performance
- **SIFT descriptors take a quarter of the space.** Detect Features now stores each SIFT
  descriptor value in one byte, as COLMAP does (RootSIFT × 512), so a photo's descriptors
  take 128 bytes a keypoint instead of 512, and matching keeps four times as many photos
  in memory. Projects detected before keep their descriptors as they are and match exactly
  as before; detecting again stores the bytes. A COLMAP database exports and imports its
  descriptors unchanged. A large project shrinks by about a third, matching reads far less
  from project storage and uses less memory, at the same speed (the GPU is the bound).
  RootSIFT values stay under 0.29, so no byte is clamped; the rounding changes a tiny
  share of matches, and the checkpoints stay within the spread any reseeding of the
  verification gives. The WebGPU and CPU matchers agree bit for bit on bytes. The learned
  detectors' descriptors stay 32-bit floats: LightGlue's own time is the bound there and
  the cache already holds about 2,000 photos of them.
- **Matching many keypoints is up to three times faster.** Detect and Match Features now
  reads a photo's full keypoints and descriptors only for the pairs that pass the quick
  overlap check, and keeps in memory the photos it needs again soonest, so a large block
  detected at a high resolution no longer spends most of its matching time reading the
  same descriptors from project storage again and again. Every match stays the same bit
  for bit. Projects whose descriptors fit the 2 GiB cache match as before. What is left is
  GPU time.
- **Bundle adjustment is faster, most on small projects.** Every bundle adjustment (Sparse
  Model, Optimize Cameras, the solves with GCPs) repeats less work from one step to the
  next and shares more of it between processor cores, and one of fewer than about 100
  photos now stops once its steps no longer change the model, as a larger project's
  already did. The work it no longer repeats leaves the result the same to the last bit:
  it projects each observation once per iteration and keeps what a step worked out for the
  next attempt; on several cores, a large block's camera system is factored in independent
  parts side by side, the setup of each solve runs on every core, and a solve on the same
  camera graph as the one before reuses its ordering; a small project stays on one core,
  where handing work to the others cost more than it saved. Solves run about a third
  faster, and small projects' bundle adjustment takes a fraction of its former time. The
  solve holds 32 B more per observation, and where the memory budget has room (at most a
  quarter of it) about 150 B more. The earlier stop on small projects, and a solve that
  improved the model no longer thrown away because its plain reprojection RMS ticked up,
  change the result within noise. The tail it ran was mismatched tie points seen by two
  photos sliding a little further along their rays each iteration, with the cameras still
  and the plain RMS creeping up from those points alone.
- **Texturing a mesh is about four times faster.** Tools ▸ Mesh ▸ Texture now spreads its
  photo work over every processor core: finding which photos see each face, and copying
  the photos' pixels into the atlas, run side by side, one share of the photos per core;
  the log says how many cores took part. The textured mesh is the same, byte for byte, as
  before.
- **Bundle adjustment of very large projects fits in the browser.** When the exact solve
  would need more memory than the browser gives a bundle adjustment, WebSfM now solves the
  camera system iteratively without storing it, the way Ceres does for large problems. A
  project of thousands of photos that mostly see each other (one building or site) would
  before have run out of memory or taken hours; now it solves in minutes, in about half
  the memory, at Ceres' final cost. Aerial blocks keep the exact solve to about 10,000
  photos. The log says when a solve ran this way. The exact solve now runs wherever its
  predicted memory fits, instead of stopping at a 1 GiB factor. Observations are also kept
  in the 32-bit form they arrive in, and the solve's large buffers are allocated once
  instead of every step, which cuts a bundle adjustment's peak memory on mid-size problems
  with identical results.
- **Less memory for large Sparse Model runs.** Placing photos now keeps each waiting
  photo's matches to the model in a compact form, which was most of the memory the sparse
  reconstruction itself used while photos were being placed. Large runs use markedly less
  memory, with the same cameras and points.

### Fixed
- **Close-range scenes no longer lose half their photos.** When the sparse model stops
  growing while photos still match it, Sparse Model now also builds the 3D points those
  photos need from points seen at small angles between nearby photos, so a photo with
  hundreds of matches to the model registers instead of being left out. Since 0.8.0 a
  close-range scene could stop at half its photos, when the one photo that half the scene
  hung on fell below the points it needs to be placed. Now such scenes register nearly
  every photo (with the next entry, every one), each camera within about a centimetre of
  the reference. Where the model does not stall, nothing changes.
- **Match Features checks each pair's geometry by sampling all its matches again.** 0.8
  drew RANSAC's samples from the best matches first (PROSAC); on close-range scenes that
  settled on worse models and cost cameras, so it is off. With the fix above every camera
  of the close-range scenes registers. PROSAC's gain had been shown on synthetic pairs
  only; on real aerial and film blocks it matched the same at slightly more time. It stays
  in the code behind a tuning switch.
- **It says why a GCP is not used.** A GCP only constrains the georeference with X, Y, Z,
  an accuracy and marks in two photos, but a point placed by hand had no accuracy and
  nothing said so: the table showed a small "⚠ unknown" beside the datum, and Georeference
  asked for three GCPs "with coordinates". The Control & Markers table now has a Status
  column (what each point lacks, or ✓ used) and a line counting the usable control
  points; the sidebar marks such a point with ⚠; Georeference names what the first one
  lacks. Accuracy is a preset choice (RTK fixed, RTK float, total station, picked off a
  map) beside σ X/Y/Z, a GCP placed on the map starts with the map-picked one (2 m, 5 m),
  and the height datum has its own column and full names ("Not set" for "datum?"). The
  table's Convert heights to… did nothing; it converts again. `gcp set` takes `accuracy=`
  and `datum=`.
- **The GCP view centres very large photos right.** A photo past the canvas limit is shown
  from a reduced copy, which the view drew at the copy's own size, so its crosshair sat
  off the mark; every photo is now drawn at its full pixel size, the size marks are in.
- **Adding a GCP no longer outdates the DEM and orthophoto.** The georeference is kept
  until a GCP it can use changes: an enabled control point with X, Y, Z, accuracies and
  marks in two photos. Adding a point, typing its coordinates, marking it in one photo,
  renaming it or editing a checkpoint dropped the georeference before, which marked every
  DEM and orthophoto built in it as outdated until Georeference ran again. Projects saved
  before keep their georeference on reopen.
- **The Points toolbox tells control, checkpoints and markers apart.** Its list is grouped
  by role, a disabled point is struck through, and the line at the top names the point
  your next click marks or places. On the map, **＋ New control** did nothing (a click
  then moved the selected point instead of adding one) and **＋ New marker** was offered
  though a marker has no ground position: the first now starts a new point, the second is
  gone, markers are left out of the map's list (it says how many), and a marker selected
  elsewhere is never given a map position. The list scrolls under its group headings.
- **A new GCP no longer sits at (0, 0).** A GCP added in a photo, from the GCP table or
  in the console now has no coordinates until you type them or place it on the map, so
  the map no longer zooms out to the CRS origin to show it; a marker made a control point
  stays without coordinates too. Fill Z from reference DEM and the DEM check skip a
  point without X/Y instead of sampling at the origin.
- **Photo names with spaces or commas in keypoint and match CSV files.** Import ▸
  Keypoints and Import ▸ Matches split a name such as `IMG 1.jpg` or a quoted `"B,2.jpg"`
  into two cells, so the CSV the export writes did not read back for such photos. A
  file's delimiter is now the comma, semicolon or tab its first line holds (else spaces),
  and a quoted cell is one cell.
- **Exported meshes show their colours in other programs.** A GLB without a texture had no
  material, so viewers drew it with glTF's default, which is fully metallic and turned the
  vertex colours near black. It now has an unlit material for vertex colours (a plain grey,
  lit one without them), and the colours are written as glTF expects them, as linear
  light in 16 bits: sRGB 128 is stored as 0.216, as IEC 61966-2-1 gives.
- **Thumbnails, video frames and masks no longer come out black on some GPUs.** With
  Chrome drawing canvases on the GPU through Vulkan (seen on Linux with NVIDIA), every
  image WebSfM made from a canvas read back black: list thumbnails, the frames of an
  imported video, saved masks, Evaluate's product images and the image viewer's pixel
  probe. These canvases are now kept in memory instead.
- **The new-version prompt says what it is doing.** After you press Reload it says it is
  switching, instead of claiming the new version is already active in another tab, and
  when the tab has to finish something first it names it (saving the project, an import,
  a run), so it is clear the reload follows by itself.
- **The orthophoto no longer redraws when another layer changes.** Moving a layer's
  Opacity slider or turning Photos on or off left the orthophoto and DEM on the map
  instead of taking them off and drawing them again from scratch. The Layers panel no
  longer repeats the basemap choice the ribbon's Basemap menu makes.
- **The Image Table keeps its column names on top.** Scrolling the Metadata tab no longer
  draws the thumbnails over the header row, and the Metadata, Intrinsics and Extrinsics
  tabs now look like the ribbon's tabs.
- **An excluded pair stays excluded.** A pair you exclude from reconstruction in the
  match list (or with `pair disable`) is no longer switched back on when Detect and Match
  Features matches it again or matches are imported over it.
- **A model made mostly of oblique photos comes out level.** Where a film flight's sparse
  model holds more obliques than verticals, the aerial orientation, the products' frame
  and the 3D view take up from the vertical photos, found by comparing each look with the
  sparse cloud's ground plane, or from the ground plane itself when every photo is
  oblique. Before, up followed the larger group, so such a model could come out far off
  level; a nadir block (within 25° of its ground) is unchanged.
- **An orthophoto fades smoothly on the map.** Moving its Opacity slider in View ▸ Map ▸
  Layers now only changes its transparency, as it does for a DEM, instead of redrawing
  the orthophoto on every step.
- **Ribbon menus stay open while photos are added.** A menu such as Tools ▸ Measure ▾ no
  longer closes each time the console writes a new line, as it did while a large import
  decoded its photos.
- **Mask editing keeps your tool when you open another photo.** The Eraser, Rectangle or
  Smart Select you picked, the brush size and the overlay opacity now carry over from
  photo to photo instead of going back to the Brush at 20 px on each one.
- **A film scanner's tags no longer pass for the camera.** The make and model a scanner
  writes no longer name a sensor, and its exposure, ISO and scan date no longer show as
  the photo's; Show information lists them as *Scanned with*. Exposure times written as a
  fraction in XMP now show as 1/120 s instead of 1/NaN s.
- **Film scans with placeholder GeoTIFF tags are added as photos.** A scan whose tags only
  relabel its own pixel grid (1-unit pixels, a corner at 0,0, no CRS) now goes to Images
  instead of Reference Data, whichever way the grid is flipped. In a dropped batch that
  holds both, the photos are added right away instead of waiting for each reference raster
  to load. Before, scans whose pixel grid was flipped were imported as orthophotos, and
  the others waited behind them.
- **Changing the basemap keeps your place on the map.** Switching View ▸ Map ▸ Basemap (or
  the satellite source) now leaves the map where you had panned and zoomed it, instead of
  jumping back to the whole project.
- **Bridge repair aims at the main block.** When matching leaves part of a block joined
  only by a few weak pairs, Match Features now repairs it against the main block itself.
  Before, a separate group of photos larger than any well-tied part of the main block
  could become the target instead: every part of the main block was then reported as
  "hanging by a thread" and only pairs towards the separate group were tried. A weak pair
  retried by bridge repair now also keeps its first result when the retry comes out
  worse, fails or is cancelled, so a block cannot lose the link it had. And with MAGSAC++
  (bridge repair's, or Match Features ▸ Estimator), a pair of a flat scene or a
  pure rotation is labelled as such again: its homography is tested at the same tolerance
  RANSAC's has used since 0.8 (a planar pair at 1 px noise read H/F 0.66 instead of
  ≥ 0.9, below the 0.8 flag), so it no longer seeds the reconstruction.
- **COLMAP exports agree with their own cameras.** Export ▸ COLMAP (and NVM, OpenMVG)
  now writes every keypoint of a photo in the frame of its PINHOLE camera. Before, only
  the keypoints a 3D point observes were moved out of the lens (or the film scan's
  pixels): the others, and the database's, sat up to the whole distortion off their
  camera, which COLMAP's `point_triangulator` and `mapper` then used as they were. Pair
  geometries fitted to the keypoints as detected are left out for those photos (COLMAP
  estimates them again), a workspace with the original photos says they still carry the
  lens (Export ▸ Undistorted images writes photos that match), and every model export
  says when cameras were solved with a rolling shutter, which these formats cannot hold.
- **NVM and OpenMVG files round-trip to the same pixel.** An imported NVM model put every
  measurement half an image off (they are about the image centre, and were read as
  pixels); NVM and OpenMVG exports wrote their measurements half a pixel off the camera
  beside them. A model without a principal point (NVM, Bundler) now takes the image
  centre exactly.
- **OpenSfM import keeps the lens.** Import ▸ Other SfM now reads an OpenSfM camera's
  distortion (perspective, Brown, fisheye) instead of importing it as a pinhole, and says
  which projections it cannot keep (spherical, dual).
- **Metashape export: only control is control.** A GCP turned off, or one without a
  height, is no longer exported as an enabled marker reference (one without a height went
  in at 0 m and pulled the block down in Metashape); GCP accuracies in a feet CRS are
  converted to the metres Metashape reads.
- **Sparse Model no longer refuses large blocks that fit in memory.** Its memory check now
  counts the keypoints in each match and the tracks they join into before the run, instead
  of guessing them from the number of keypoints, so it sizes the bundle adjustment from
  what the matches hold. A block of about 2,000 photos that the old guess put over the
  WebAssembly ceiling now runs and registers nearly every camera.
- **Film: clicked fiducials and reseau crosses no longer shift the frame by half a scan
  pixel.** Detect fiducials, the template retry, a click in the viewer, Detect reseau and
  imported marks now all store a fiducial at the same point of its pixel, so a scan
  calibrated from clicks or reseau crosses gets the same film frame as one from detected
  marks. Before, the detectors stored pixel centres and the others pixel edges, and the
  fit read both as centres: a principal-point error of about 0.7 px (about 10 µm at 15 µm
  per pixel) on scans calibrated by hand or by the reseau, which positions-only blocks
  carry into the ground (about 0.2 m at 3 km with a 152 mm lens). Saved projects are
  updated on open (project format 5): detected marks move by half a pixel so their fit is
  unchanged; models already built keep their frame until the next Sparse run. The viewer
  also draws detected marks on the mark itself instead of half a pixel up and left.
- **Escape closes the dialog opened last.** Escape now closes whichever dialog sits on
  top, every dialog included, where before it went down a fixed list that a new dialog
  could be missing from; a dialog that cannot be dismissed (New Project before the first
  project) now keeps Escape instead of closing the one under it.
- **A photo that failed to register gets a fresh try.** Each later registration pass now
  tries a photo's pose with other random samples, so a photo whose first draw missed its
  true matches is no longer refused the same way on every pass. The number of samples
  also follows the lowest inlier share the pose check accepts (unchanged at its default).
- **A crashed operation says which one it was.** When an operation's WebAssembly code
  crashes, its error now names the operation, and the browser console keeps where in the
  code it happened. Before, a crash in a background job showed only "memory access out of
  bounds".
- **Opening the Workflow Builder as a project opens keeps its workflows.** Opened in the
  moment before a project's workflows had loaded, the Workflow Builder started an empty
  Untitled workflow and could save it over the project's own; it now waits for them and
  shows the workflow the project was saved with.

## [0.8.0] — 2026-11-12

### Added
- **Merge blocks that do not overlap.** Import ▸ WebSfM Project now brings the other
  project's solved model too and places it in this one by photos both solved, GCPs and
  markers marked in both, or both georeferences (*Its model* and *Place it by*), as
  Metashape's Align Chunks and Merge Chunks do. The merged model becomes the main one, and
  the one it was merged into stays in the list; each block keeps its own shape and lens,
  and Optimize Cameras adjusts them together. Importing into a project without a model now
  brings the other model in as it is; *Leave behind* keeps the old behaviour (photos only,
  then Match only new pairs and Add to the model, which needs overlap). Shared photos
  along one flight line are placed by their camera directions as well as their centres,
  which their nearly collinear centres alone leave open. Two blocks with a gap between
  them, merged by their georeferences, reach checkpoint accuracy close to the whole block
  solved at once.
- **How well the focal is fixed.** The Quality Report's Calibration card shows the refined
  focal with its ± (how well the photos fixed it), and says when a nadir block without
  camera positions or GCPs cannot fix it at all, so its heights scale with it. The bundle
  adjustments that settle the lens report each camera group's standard deviations,
  marginal over every pose and point (one extra factorisation at the solution); the log
  gives fx ± σ and the share of the camera-to-ground distance it moves heights by, in
  place of a note that fired on every set. The ± is the precision under the lens model and
  the entered accuracies, not the error, which the check points measure. The extra
  factorisation adds no measurable time.

### Changed
- **The example opens where its walkthrough starts.** Opening the example project now
  brings the ribbon's Reconstruct tab to the front, and the console is open the first time
  you start WebSfM (Other ▸ Console closes it, and it stays as you leave it).
- **Weak photo pairs are verified, not dropped at random.** Match Features now tries the
  best-scoring matches first when it checks a pair's geometry (PROSAC), and tries up to
  10,000 samples instead of 1,000 (RANSAC iterations). A pair whose good matches are a
  minority, such as a side-lap bridge or a wide baseline, used to be found only by chance;
  now it is found reliably. A pair with nothing in common still gives up after 1,000
  samples. On blocks whose pairs overlap well nothing changes but a little time. The
  Strict matching preset no longer lowers the sample count.
- **Cancel stops only the run.** Cancelling a Reconstruct or Tools run now stops just the
  workers that run was using: importing photos, building their previews, map and DEM
  previews and the segmentation tool carry on, and a worker that was idle keeps what it
  had loaded (the GPU matcher's cache, the learned models). A cancel is logged as a
  cancel, no longer as an error. Before, Cancel restarted every worker.
- **Truer heights from RTK-only drone blocks.** With RTK or PPK camera positions in the
  solve, Auto self-calibration now always solves the lens's decentring (p1, p2) instead of
  testing whether it lowers the reprojection error. With the camera heights held, even a
  decentring too small to show there moved the ground under them. On RTK-only blocks the
  decentring now comes out as Metashape's and the checkpoint heights are closer to the
  truth. Where the positions are consumer GPS, or GCPs hold the block, the test stays:
  keeping p1, p2 there made the checkpoints worse.
- **GCPs and RTK positions hold the model more firmly.** In the bundle adjustment a tie
  point now counts as precisely as it was measured, at the size Detect Features ran at, so
  GCPs and accurate camera positions carry their stated weight against it. Before, a tie
  point found on a photo detected at a quarter of its size counted 16 times what it
  measured. Checkpoints and cameras against RTK come out more accurate on film and drone
  blocks alike, and the DEMs follow. Tie-point residuals, registered cameras and run times
  are unchanged. With consumer GPS the block's shape stays the same, and a run without
  positions or GCPs solves exactly as before.
- **Close-range photos are detected at more of their resolution.** Detect Features ▸
  Resolution rule now defaults to *By project type*: in an object project each photo is
  detected at two thirds of its long side, 2,400 to 4,000 px; aerial projects keep one
  size for every photo, as before. At 2,400 px close-range scenes of high-resolution
  photos lost cameras; at up to 4,000 px they register every camera at similar pose error.
  The keypoint limit stays as set in that band: scaling it with the area changed the error
  within noise and took several times the matching time. Aerial blocks were mixed, so they
  keep the fixed size: Scale with image size gained on film scans and lost height on a
  high-resolution drone block, at several times the time. Projects that chose a rule keep
  it.
- **Hold to a reference DEM sets the heights of a block placed by drone GPS.** With camera
  positions and no GCPs, the model is now placed in the frame the hold solved it in, its
  height set between the camera positions and the DEM by their accuracies; before, a fit
  to the camera positions afterwards put it back on the GPS heights and the DEM only
  corrected the shape. Evaluate ▸ Accuracy shows the source as *reference DEM*. With three
  or more GCPs nothing changes. With drone-GPS positions and a global DEM, the checkpoint
  heights go from metre-level bias to a few decimetres. A rigid shift of the block changes
  no image residual, so its height is set in closed form (least squares between the
  positions and the held tie points) rather than left to the iterative solve. The DEM sets
  the height only when its vertical datum and the control's are declared; otherwise it
  holds the shape alone (undeclared EXIF heights tens of metres from the DEM's geoid could
  pull a block and shrink it). The hold is no firmer than the DEM agrees with the photos:
  σ is at least their local disagreement about a smooth surface, so a DEM that disagrees
  with the photos no longer bends the block, and steep terrain where scans and DEM
  disagree keeps the hold soft. With these checks it is no longer marked Experimental.
- **Add to the model is no longer Experimental.** Sparse Reconstruction ▸ Add to the model
  places new photos in a finished model as well as a full rebuild does, in about half the
  time: the same photos register, the camera centres agree to a few centimetres, and both
  fit the reference alike.
- **Less noise on flat ground in aerial dense clouds.** Build Dense Cloud ▸ Point position
  puts each point at the mean depth of its own depth map and the maps that agree with it,
  so their noise averages out; Auto does this for aerial and mapping projects and keeps
  each map's own depth for object captures. On an aerial block checked against airborne
  LiDAR, the dense cloud's scatter about flat ground fell and more points lie close to the
  LiDAR, with somewhat fewer points. On close-range scenes it made the cloud more accurate
  but less complete, so object captures keep the old behaviour; choose **Mean of the
  agreeing views** or **Own depth map** to override Auto.
- **Mesh size follows the block.** Build Mesh ▸ Octree depth is Auto by default: it picks
  the depth for leaves of about 8 point spacings of the dense cloud, lowered until the
  mesh stays within the card's triangle limit (Coarse 250 k, Balanced 1 M, Fine 4 M), and
  the step names the depth and size before you run. A small block keeps depth 8 as before;
  a large aerial block now gets a finer mesh, at more time and memory. The limit is there
  because a deeper solve on a large block can outgrow the memory the tab has. The cards
  used to set depth 6 / 8 / 10 on every project; a depth typed in by hand is still used as
  is, with a warning when it predicts more than 4 M triangles.
- **DEM and orthophoto size follow the block.** At Auto a DEM keeps about one point per
  cell up to 8,192 px a side (built in blocks past 4,096), and an orthophoto takes two
  photo pixels a cell up to 16,384 px, instead of both stopping at 4,096 px; each Grid
  step says what Auto chose, and for the orthophoto the photos' own GSD. A small block's
  DEM stays as it was; its orthophoto gets finer, since it no longer follows the DEM's
  cells. A large block's DEM and orthophoto get finer, at more time, memory and file size.
  Set the photos' GSD for a full-resolution orthophoto.
- **Colour balance follows the camera's exposure.** The orthophoto's Colour balance and
  the texture's colour levelling start each photo's gain from the exposure in its EXIF
  (time, ISO, aperture), so a flight whose auto-exposure changed comes out even. Before,
  every gain was pulled towards 1 and held within two stops of it, which gave back part of
  a real exposure trend, and on a block whose exposure varied widely many channel gains
  were clamped. Now none are, the orthophoto's overall level and the texture's seams are
  as before, and a block shot at one exposure is unchanged.

### Performance
- **Depth maps keep the GPU busier.** Each finished map's filtering and preview now run
  while the next map is matched on the GPU, instead of the GPU waiting for them, and the
  depth filter's 3×3 median is computed by a fixed comparison network. The maps are
  exactly the same, about 10 % sooner.
- **Reading a large streamed cloud takes half the memory.** A tool that reads points from a
  large cloud now keeps only the points it needs as each octree node arrives, so its peak
  is those points plus one node, not about twice the cloud's data. A failed or cancelled
  read or export frees its LAZ decoder's memory, and the viewer keeps at most four
  decoders open.

### Fixed
- **The time left is not inflated by a run's start-up.** The progress window now measures
  how fast a run goes from its first finished photo, pair or map, and a time left that has
  halved replaces the one shown at once. Each worker's first photo takes several times
  longer than the rest (loading and compiling), so an estimate measured from the start
  could say minutes for a run of seconds, and hold it on screen.
- **Depth maps without a GPU say when they are starting.** On the CPU, Build Depth Maps now
  shows "Starting the CPU threads…" before its first map, the console says how many threads
  started and how long it took, and warns when the threaded build cannot start (each map
  then runs on one thread, many times slower). Before, the run sat at 0 % for several
  seconds without a word, and the time left counted that wait as map time. Measured on the
  example without a GPU (42 maps at 600 px):
  Chrome 278 s, Firefox 244 s, both on 19 threads, about 7 s of it starting the threads.
- **Depth maps on the GPU in Firefox take seconds, not minutes.** Firefox reports finished
  GPU work on a 100 ms timer, and Build Depth Maps took each of those waits for a slow
  GPU: it cut every map into ever smaller commands, each followed by another wait. It now
  measures the browser's wait before the first map ("Preparing the GPU…") and queues
  several short commands per wait; a laptop GPU still gets commands of at most 30 ms. A
  map that took minutes in Firefox, enough to move the run to the CPU, now takes about a
  second. Chrome runs as before.
- **Switching projects no longer writes into the wrong one.** Opening another project while
  one was open could save a piece of the old project's state (a camera pose, a layer's
  visibility) into the new project's folder, if a save fired during the switch. Saves now
  wait until the switch is done. "Project opened" shows only when the project did open.
- **A crashed worker no longer spoils the rest of the session.** When a worker's
  WebAssembly crashes, WebSfM replaces that worker and fails only the jobs it held; before,
  later calls ran on the broken instance. A worker that cannot load fails with its cause
  after three tries instead of retrying without end, and a message a worker cannot read
  fails its job instead of leaving it waiting.
- **Matching moves to the CPU when the GPU is lost.** After three GPU errors in a row, Match
  Features matches the remaining pairs on the CPU and says so in its summary. Before, every
  later pair first paid a failed GPU call.
- **Detect Targets can be cancelled.** Cancel stops the run (markers already placed stay),
  and a failure is reported instead of the progress bar simply closing.
- **Photos register at any model scale.** Registering a photo (P3P) solved poorly when the
  model's points lay very close together in its units: points a hundredth of a unit apart
  found no pose. The solver now centres and scales them, and works the same from 10⁻⁴ to
  10⁴.
- **A raised Min matches no longer lets false pairs in as weak.** A pair whose matches pile
  onto a few spots in one photo is rejected, also when Min matches is above the weak-pair
  floor; before, it could be kept as a weak pair. The match log now also labels a flat
  scene's pairs as planar, as it was meant to.
- **A part of a streamed cloud that fails to load is tried again.** The viewer retries it
  after 1 s and 2 s and logs the failure, instead of leaving a hole until the page was
  reloaded.
- **Very large buffers count against the memory budget.** A buffer of 2–4 GiB was recorded
  as 0 bytes, so a run could plan beyond its memory budget.
- **Dialogs close on Escape.** Shortcuts, What's New, Reseau and Panoramic now close on
  Escape also when the focus is outside them.
- **Guided track extension follows the rolling shutter.** With Rolling shutter on, guided
  track extension now looks for a point where the rolling-shutter model puts it. Before,
  it searched at the global-shutter projection, so near the top and bottom of a photo
  taken at speed (about 5 px at 10 m/s, a 30 ms readout and 2.7 cm GSD) the keypoint was
  outside the search window and the observation was lost.
- **Long corridors keep their sub-pixel fit.** The bundle adjustment now works about the
  cameras' centre, so a block far from where the model started (a long corridor, a seed
  with a short baseline) no longer gains a reprojection floor from number rounding. A
  perfect strip 3,000 seed baselines from the start reprojected at 0.09 px from rounding
  alone; it now stays at 0.0002 px.
- **A tab left on an old version says it must reload.** When a tab that kept working
  through an update later opens a dialog, the 3D view or a worker of the version it
  started on, and that file is gone, the update prompt now says this tab is out of date
  and it reloads once its work ends. Before, the run failed with "Failed to fetch
  dynamically imported module" or a worker error and no hint that a reload fixes it.
  websfm.app now answers a missing file with 404 instead of the start page.
- **A broken COPC file is refused instead of hanging.** Importing a COPC file whose
  hierarchy pages point at each other, or whose entries point outside the file, now stops
  with an error. Before, the first kind kept a worker busy with the progress stuck until
  Cancel, and the second reached the reader with impossible sizes.
- **Matches near the frame edge survive verification when the lens is known.** Photos
  whose camera group has a lens calibration (imported, or entered in the Sensors table)
  now have their matches verified with the lens taken out, as fisheye photos already were.
  A wide lens bends the epipolar lines past the 2 px gate in the outer ring of the frame,
  so verification threw those matches away; they are the ones that fix k2 and k3 and tie
  strips together. Now nearly all true matches in the outer ring are kept. Photos without
  a known lens are verified as before.
- **Camera-position accuracies stay on their axes.** The bundle adjustment now applies a
  camera position's horizontal and vertical accuracy in the directions they belong to,
  whatever pair of photos started the model. Before, they were applied along the model's
  own axes, which match the survey's only when the model was started from a nadir pair: in
  an oblique or terrestrial block an RTK position's loose height could act sideways and
  its tight horizontal along the vertical. Nadir blocks change only within noise.
- **Detect Targets places fewer false ArUco markers.** A 4×4 ArUco marker must now read
  exactly, and once a model exists, a marker found far from where its GCP should appear is
  left out and counted in the log. Before, one wrong cell was corrected, so about one
  random pattern in 20 inside a dark square (a window, a solar cell) read as a marker of
  the default 4X4_50 dictionary and became a mark of a real GCP.
- **Oblique forward flights over flat ground start from the right camera pose.**
  Reconstruct now uses the photos' recorded attitude, or a third photo's camera position,
  to choose between the two poses a pair of photos of flat ground allows, and in aerial
  projects falls back to the photos looking down. Before, it always took the pose that put
  the ground at the more uniform depth, which is the wrong one for a camera flying towards
  where it looks at less than about 45° below the horizon (low oblique drone flights,
  video along the view, vehicle cameras over fields, water or roads), and every seed pair
  made the same mistake. When no evidence decides, the log says so and a seed retry tries
  the other pose.
- **A single flight strip is no longer georeferenced at a random tilt.** Placed by camera
  positions alone, a single strip or corridor now takes its roll about the flight line
  from the photos looking down (aerial projects) or from imported omega, phi, kappa;
  otherwise Georeference says so and asks for GCPs or a second strip. Before, the
  positions' noise let the fit pass while the model could be turned about the line by any
  angle (a median of 90° over a simulated 30-photo strip, at 1.5 m and at 3 cm GPS
  accuracy).
- **COLMAP, OpenSfM and transforms.json line up with their images.** Models, cameras,
  keypoints and matches exchanged with COLMAP, OpenSfM and nerfstudio's transforms.json
  now take the half-pixel difference in where these tools put a pixel's centre into
  account. Before, an exported model was half a pixel off its photos in every image, about
  a pixel between strips flown in opposite directions in COLMAP dense or a Gaussian
  splatting trainer, and an imported one had the mirror error.
- **Camera positions in a foot-based CRS are weighed in metres.** In a project whose CRS
  is in feet (a US state plane), RTK camera positions are now recognised as survey-grade,
  positions without an accuracy get the 5 m default, and the GNSS antenna offset is
  applied at its true length. Before, all three were read in feet: a 0.1 m threshold
  became 0.1 ft, the default 5 ft, and the lever arm about a third of its length.
- **Conformal fiducial transform works with y-up certificates.** Film calibration with the
  *Conformal* transform now fits a calibration certificate whose y axis points up (the
  usual case) as well as *Affine* does. Before, it could not represent the flip between
  the certificate and the scan rows, and every keypoint went through a near-singular map.
  *Affine*, the default, and *Projective* were not affected.
- **Continuing a stopped matching run matches every pair.** Continue now matches again the
  pairs that failed or were cut off by Cancel before the stop. Before, such a pair could be
  counted as done although it had no saved result, and was then never matched.
- **Huge clouds with stray points import again.** Importing or editing a very large cloud
  whose extent is far larger than its data (a few stray points at 0, 0, 0 in a UTM cloud,
  or millions of points in one spot) no longer fails with "Cannot read properties of
  undefined (reading 'idx')". The octree build numbered its deepest cells past what its
  index could hold.
- **A run that fails at its start no longer locks the project.** If a Reconstruct or Tools
  run failed before it got going, its progress window now closes and the error is
  logged. Before, the window could stay open, and opening, switching or deleting
  projects was refused until the page was reloaded.
- **Workflow Builder's Dense Model block replaces the main dense cloud when asked.** With
  *Replace the main dense cloud* on, a workflow now replaces it as the Build Dense Cloud
  dialog does, instead of adding "Dense cloud 2, 3, …" on every run. The Depth Maps,
  Dense, DEM, Orthophoto, Mesh and Texture blocks now turn their settings into a run by
  the same code as their dialogs, so a block runs exactly as its dialog would.
- **Optimize cameras and Gradual selection keep GCPs and positions at full weight.** Both
  tools now weigh a tie point as the reconstruction does, one pixel of the size Detect
  Features ran at. Before, they re-solved with every tie at one full-size pixel, so on a
  film or downsampled project Optimize cameras after adding GCPs pulled the model back
  towards its tie-only shape (by 23× at a detection scale of 1/4.8), partly undoing what
  the GCPs and RTK positions had corrected. The reprojection error still fell, so the
  acceptance check could not see it.
- **Georeference from camera positions applies the GNSS antenna offset.** With a lever arm
  set in the Sensors table (its GNSS antenna offset), Georeference now fits the model to
  the antenna's position in each photo, as the bundle adjustment already did. Before, the
  final fit paired the camera centre with the antenna, so every product of a block placed
  by RTK or PPK positions without GCPs was shifted by the arm, the full vertical offset on
  a nadir block (often 5–30 cm on drones), and Evaluate ▸ Pose Residuals showed a ±
  pattern between strips flown in opposite directions.
- **Georeferenced PLY, STL and GLB exports keep their millimetres.** A cloud or mesh
  exported in map coordinates now reads back where it was: binary PLY writes the positions
  in double precision, GLB keeps a rounded offset as its node translation, and STL is
  written relative to an offset named in its header and the log. Before, all three stored
  map coordinates in single precision, which rounds a UTM northing to 0.5 m. LAS, LAZ,
  COPC, ASCII PLY, XYZ and OBJ were already exact. A local-frame export is unchanged.
- **A failed rerun no longer loses the saved model.** When Reconstruct unloads the old
  model to make room and the run then fails or is cancelled, WebSfM now reads the saved
  model back. Before, the next ordinary action (hiding a layer, renaming a cloud) saved
  the empty placeholder over it, and the solved cameras, the georeference and the
  secondary models were gone from the project. Nothing is saved while the old model is
  unloaded; a store test unloads a model, toggles a layer, fails the run and checks that
  nothing was written and the cameras and points came back.
- **A georeference survives reopening the project.** A project placed by its photos' GPS
  could lose its georeference when it was opened again, until Georeference ran once more:
  the check that retires a fit whose poses or GCPs changed saw the project half-restored,
  or a photo's position half-rewritten, and took it for a change. It now waits for the
  project to finish opening, and positions are never written through an empty value. A
  camera-position or marker file that names the photos in another case or without the
  extension also retired it on every reopen, when its rows took the photos' names; the
  names no longer count, and projects saved that way keep their georeference again. A
  project saved with a photo's positions read twice (for example after adding photos)
  needs Georeference once more.
- **Build Mesh keeps to its memory budget.** A mesh solved in tiles now plans its workers
  with what the open project already holds, sends each worker only its tile's points,
  starts each tile on a fresh worker, and frees the workers before the tiles are joined. A
  large tiled mesh now peaks at about half the memory, with the same mesh, taking somewhat
  longer as fewer workers fit the budget (a worker's heap grew past its estimate tile
  after tile).
- **Importing camera positions again updates them.** Importing a camera file a second
  time now replaces each photo's position, even when the file names the photos without
  the extension or in another case. Before, such a re-import (or one after reopening the
  project) added a second copy of every position, and bundle adjustment counted each
  camera's prior once per import, as if the positions were more accurate than stated.
- **Complete third-party notices.** About ▸ Licenses now lists everything WebSfM includes
  from others, each with its license text, and every copy of the app carries the same list
  as THIRD_PARTY_NOTICES.txt. The list was kept by hand and had fallen behind: it named
  only some of the npm packages the build bundles and the Rust crates in the WebAssembly
  modules, and lacked the Rust standard library, the service worker's Workbox, the EPSG
  dataset's terms (IOGP's ownership must be acknowledged), the geoid grids' source and the
  full license texts of the models a deploy serves. The build now finds the packages (from
  the app, its workers and the service worker) and the crates, and THIRD_PARTY.md in the
  repository says what else is someone else's: the vendored Poisson crate (which now
  carries its license files), the AprilTag, ArUco and MicaSense code, the models and the
  data.
- **Fusion keeps to its memory budget.** Build Dense Cloud no longer goes past the memory
  budget (Settings ▸ Compute) once the slabs are fused, and the tab gives the memory back
  as soon as the cloud is built. The fusion workers' merge buffers stayed allocated
  through the join and the level-of-detail octree; they are now released when the last
  slab is done. A large dense cloud is also kept in memory the workers share (in a
  cross-origin isolated tab, as websfm.app is), so the octree build and Build Mesh read it
  instead of copying it, and a saved cloud loads the same way. The tab now stays within
  its plan and holds far less once the cloud is built. The fusion plan also no longer
  counts on room the open project's clouds already take.
- **A very fine mesh finishes.** Build Mesh at a high octree depth no longer stops after
  the solve with no message; it colours the mesh and saves it. Chrome leaves a
  `Float64Array` of 2^28 elements (2 GiB) or more unfilled when one `fill()` covers it;
  the vertex-colour index of a mesh with millions of vertices grew to that size, held no
  empty slot, and its search never ended. Every such array is now filled in pieces. The
  index's hash also mixes the whole key now: cells a power of two apart in the packed grid
  had landed in a few slots (a quadratic slow-down), and colouring is about 20 % faster.

## [0.7.0] — 2026-11-09

### Added
- **Experimental features are marked.** An amber **Experimental** badge sits beside
  rolling shutter, the multispectral rig, the reflectance map, Hold to a reference DEM,
  AprilTag and ArUco detection, and Add to the model; its hover text says what has not
  yet been checked on real data. They work, but compare their results with a reference
  (check points, a calibration panel) before relying on them. A badge goes when its
  checks pass: rolling shutter needs a DJI block with independent check points, the
  multispectral rig and reflectance map a real flight with a held-out panel, the DEM
  hold its benches against withheld check points, the tags real photos of printed
  tags, and Add to the model a comparison with a full rebuild.
- **COPC export.** Export ▸ Point Cloud has a **COPC** format (`.copc.laz`): LAZ 1.4
  stored as a level-of-detail octree, which QGIS, Potree and PDAL read a part at a time.
  A streamed cloud is written from its own octree, node for node, without being loaded;
  another is written with the georeference and downsample chosen. Colour, classes and
  other attributes, and the CRS as WKT, go in. A 300,000-point export reads in PDAL 2.10
  (readers.copc and readers.las) and laspy 2.7's CopcReader with every point; laspy's
  bounded queries return exactly the points a brute-force count finds in each box.
- **Whole Metashape projects.** Import ▸ **Metashape** now also opens a project (a `.psz`,
  or the folder of a `.psx`): besides the calibration, camera poses, markers and scale
  bars, its tie points come in as keypoints and matches (the unaligned photos' too),
  its aligned cameras and tie points as a sparse model in metres, and its mesh in the
  same frame. The dense cloud, DEM and orthomosaic are in formats of Metashape's own, so
  the dialog names those to export as LAS/LAZ or GeoTIFF. On a six-photo Metashape 2.2.2
  project the imported cameras reproject the tie points exactly as Metashape's own
  camera.project does (median 0.856 px, p90 2.195, max 11.175 over the same 349
  projections).
- **Runs show their steps.** The progress dialog of Sparse Model, Depth Maps, Dense
  Cloud and a mesh in tiles lists the run's steps under the bar (for Depth Maps:
  PatchMatch, the geometric pass of the Full method, the cross-view filter), ticks the
  ones done and gives the running one its own count and bar; a step the run leaves out
  is struck through. The bar on top still shows the whole run.
- **Keypoints and matches from text or CSV.** Import ▸ **Keypoints & Matches** reads what
  another detector or matcher writes: keypoints as an `image,x,y` table, one file per
  image or Lowe's `.key`, and matches as COLMAP's match list, an `imageA,imageB,indexA,
  indexB` table, or matched points by position (`imageA,xA,yA,imageB,xB,yB`), whose points
  become the keypoints. A dialog shows what the files hold and what to import, and the
  matches are verified as Match Features verifies its own (RANSAC at its default
  thresholds, on every worker), unless you say they already are.
- **Bundler files.** Import ▸ **Other SfM** reads a Bundler `bundle.out` with its
  `list.txt` as a sparse model, besides VisualSFM NVM, OpenMVG, OpenSfM and
  transforms.json; the imported cameras see each point within 0.01 px of where the file
  says.
- **A folder offered before a big batch of photos.** When the photos you add would bring
  a project in browser storage to 3 GB of photos or more, WebSfM asks once whether to
  move it to a folder on disk first (Chrome, Edge), and adds the photos there; Keep in
  browser adds them as before. Firefox and Safari, which cannot use folders, say it in
  the log. Keypoints, matches, depth maps and products take several times the photos,
  and a browser may limit or clear its storage.
- **Copy for bug report.** Other ▸ System info has a button that copies your browser and
  OS, GPU, CPU cores, memory, WebGPU and storage as a few lines of text, to paste into a
  bug report; nothing about the project is included, and nothing is sent anywhere. The
  console's Save TXT starts with the same lines, and System info now names the browser.
- **A toolbox while you mark a scale-bar point.** After *Mark point in photos* in Set
  Real-World Scale, a small Scale bar toolbox stays over the workspace: which point is
  being marked, in how many photos so far, and *Back to scale bars* or *Stop*.
- **Multispectral cameras.** Photos from a MicaSense RedEdge or Altum are read band by
  band: each band becomes its own sensor, the photos of one trigger form a capture, and
  captures of the calibration panel are disabled when imported, so alignment leaves them
  out. Matching pairs only the reference band (green) between captures and every other
  band with its own capture's reference image, and Sparse Model ▸ 5 · Camera rig solves
  one pose per capture, each band at its lens offset refined from the photos; a band that
  matches nothing, such as thermal, takes its capture's pose. The band offsets the camera
  records line each band up with green to about a pixel, and wrongly recorded offsets are
  solved back to the truth. Not yet run on a real multispectral flight.
- **Reflectance maps for NDVI.** Reconstruct ▸ Products ▸ **Reflectance** puts every band
  of a MicaSense camera onto the DEM in reflectance, calibrated with the panel photos, the
  sun sensor or both, and adds it to Reference Data, shown as NDVI; Style bands… picks any
  band, a composite or NDVI, NDRE and GNDVI by the bands' names. Each cell takes the
  capture that sees it most from above, every band read from that capture's raw values
  through the camera's own radiometric model (black level, gain, exposure, vignetting),
  ported from MicaSense's MIT-licensed processing code; a thermal band is in °C. The
  GeoTIFF has one 32-bit band per lens, named as QGIS and GDAL read them. The panel
  radiance and sun-sensor irradiance match MicaSense's own test values. Not yet checked on
  a full flight.
- **GCP targets marked for you.** Tools ▸ Images ▸ **Detect targets…** finds the centre of
  each GCP's checker mat where the model expects it, or of every AprilTag 36h11 tag or
  ArUco marker in every photo, and places the mark, flagged as detected with a score, for
  you to check in Edit GCPs. A checker mat is looked for from its coordinates through the
  georeference, or from its marks in two other photos. An AprilTag needs no model, even
  before Align: tag 7 marks the GCP with 7 as the only number in its name, or a new marker
  "Tag 7". Marks you placed yourself always stay. In a GCP's marks view (double-click it
  in the sidebar) ✓ accepts a detected mark and **Accept** takes them all; from the
  keyboard, A accepts the highlighted one, X removes it and S moves on. Centres of mats
  and tags are found to a fraction of a pixel, even turned, in perspective, blurred or
  noisy; a 20 MP photo takes a few seconds per worker, photos run on all workers. ArUco
  reads OpenCV's 4X4, 5X5 and 6X6 dictionaries (choose yours under Dictionary), correcting
  as many wrong cells as OpenCV does for each (none for 4X4_1000, 5 for 6X6_250).
  Metashape coded targets are not read.
- **Dialogs remember their settings.** The Reconstruct dialogs (Detect Features, Match
  Features, Sparse Model, Depth Maps, Dense Cloud, DEM, Orthophoto, Mesh, Reflectance) and Texture Mesh, Contour Lines,
  Co-register DEM, Align to Reference and Detect Targets open on the settings of their
  last run in the project, and **Presets ▾** in the title bar saves a set under a name
  for the next project of the same kind, brings it back, or resets to the defaults. Only
  what differs from the defaults is kept, so a setting renamed in a later version falls
  back to its default. Match Features' "only new pairs", Co-register DEM's "apply to" and
  the contours' output follow the project each time. Detect Features keeps each detector's
  settings, so a preset brings back the detector with its own values.
- **The orthophoto as a web map.** Export ▸ Orthophoto ▸ **MBTiles** or **XYZ tiles**
  cuts it into Web Mercator map tiles, from the zoom that shows the whole area to the
  first one as fine as its pixels, in PNG, JPEG or WebP: one file for QGIS, QField or
  MapLibre, or a `{z}/{x}/{y}` zip for a web server. The finest tiles are resampled from
  the stored orthophoto and every coarser one is built from its four children, so the
  orthophoto is read once. MBTiles uses the SQLite library WebSfM already loads for COLMAP
  databases, only when it is needed; GDAL 3 reads the result in place.
- **Hold a model to a reference DEM.** Georeference ▸ **Hold to a reference DEM** rebuilds
  the sparse model with its tie points over stable ground held to a reference DEM's
  heights, so a block with only drone GPS or a few GCPs cannot dome or dish; the GCPs or
  camera positions still place it. Choose the reference (or fetch the Copernicus DEM
  around the cameras), its height uncertainty (its declared vertical accuracy, else 2 m)
  and optionally a layer of stable ground. Each tie point seen in three or more photos is
  held along the vertical only, those far from the DEM's height are left out, and the
  focal length and distortion are re-estimated over two rounds, as with GCPs. Quality
  Report ▸ Accuracy ▸ Reference DEM Hold shows how many points were held and their height
  against the DEM before and after. A block that domes under GPS alone keeps its shape
  when held.
- **Rolling shutter for drones without a mechanical shutter.** Sparse Model ▸ 4 · Rolling
  shutter ▸ **Estimate the readout time** solves each camera group's readout time in
  bundle adjustment, with each camera's motion taken from the photos taken just before and
  after it (their capture times). Off by default until a real drone block with check
  points measures the gain. A global-shutter solve hides the effect in a bent block with
  small residuals; with the readout time solved, the shape comes out right. On a drone
  block with a rolling shutter it found a plausible readout, the camera positions fitted
  the drone's GPS more closely and self-calibration moved the principal point less, at
  about the same reprojection error. The model keeps each camera's readout, so GCP and
  check-point marks are triangulated from the pose at their own row, and the GCP guides
  and Detect targets look where that row sees them. Depth maps, orthophotos, textures and
  Export ▸ Undistorted Images read each such photo resampled onto its middle-row pose,
  every pixel moved by where the camera was when its row was read (the photo's sparse
  points give the depth that takes), so the dense cloud and the mosaic follow the
  corrected block; where the shift is under a pixel, the products come out the same within
  noise.
- **Metashape interchange, both ways.** Import ▸ **Metashape Cameras** reads the XML of
  Metashape's Export Cameras or Export Markers and takes, as you choose, the calibration
  of each camera, the positions and orientations of the aligned cameras as priors in the
  project's coordinate system, the markers with the marks placed in Metashape (a disabled
  marker as a check point), and the scale bars between markers or cameras (a disabled one
  as a check). A calibration made at another photo size is scaled to the project's photos;
  terms WebSfM has no place for (k4, b1, b2) are named with how far they move a corner.
  Export ▸ SfM Project ▸ **Metashape XML** writes the registered cameras, their
  calibration, the GCPs with their marks and the scale bars back, for Metashape's Import
  Cameras and Import Markers. Imported cameras land exactly where Metashape's own Omega
  Phi Kappa export puts them, and Metashape projects points through the exported cameras
  to the same pixels as WebSfM.
- **Photos left out of a large survey get a pose.** When matching leaves photos apart from
  the main block, or hanging on it by a few weak pairs, Match Features now detects them
  again at full size together with the photos of the main block they share most pairs
  with, and matches their pairs again (Match ▸ Repair a split graph ▸ **Detect gaps again
  at full size**, on by default). It acts only on SIFT photos detected at under 0.8× of
  their size, and not when the gap is more than half the block. Bridge repair now also
  finds pieces that hang on the main block by pairs of fewer than 30 inliers (100 in all),
  which it used to count as joined. On a large film survey detected at a reduced size,
  flight lines that hung on the block by a few weak pairs now get poses, nearly as many as
  detecting every photo at full size, in a fraction of that time.
- **Camera groups that mix cameras are pointed out.** A sensor whose photos come in
  several scan formats, or whose film rolls fit its fiducial layout badly, gets a ⑂ in the
  Sensors list and a warning in Sparse Reconstruction, and right-click ▸ **Split camera
  group…** splits it, by the suggestion, by scan format or by roll. A scan batch has one
  exact size, so sizes a few pixels apart count as other cameras, unless every frame was
  cropped to its own size; a roll misfits when its fiducial residual is three times the
  rest's and over half a scan pixel. A fiducial layout estimated from the photos is
  estimated again per group. On a film block whose cameras were mixed in one group,
  splitting by the suggestion brought the sparse cameras about twice as close to their
  reference positions, as close as Metashape's grouping, and the DEM's warped outer flight
  lines mostly went away; grouping by focal length alone, as a calibration import does,
  made it worse.
- **Co-register a DEM onto a reference DEM.** Tools ▸ Products ▸ **Co-register DEM…**
  compares a DEM with an imported reference DEM on stable ground and removes the offset,
  either from a co-registered copy of the DEM or from the georeference, so every product
  built after it lands on the reference. Its steps follow xDEM, each optional: a
  horizontal shift (Nuth & Kääb), the median vertical shift, and a tilt (a plane, or for
  the DEM a quadratic surface). Moved, the georeference keeps the move through every refit
  until you remove it. Quality Report ▸ DEM vs reference opens it in place of *Move the
  control onto the reference*, which edited the control points. Nuth & Kääb (2011) and
  xDEM are now cited (About ▸ References, the Quality Report's methods). On a historical
  block against a polar reference DEM, it removed the shift and lowered the DEM's NMAD on
  stable rock, closing most of the gap to Metashape's co-registered DEM.

- **Co-register a DEM without a reference of your own.** In Tools ▸ Products ▸
  **Co-register DEM…**, **Copernicus DEM (30 m)** fetches the free global Copernicus DEM
  (made from TanDEM-X) over the DEM and uses it as the reference DEM. Only the part of
  the 1° tiles under the DEM is read, from Microsoft's Planetary Computer, which needs no
  account; the reference is imported with its datum (EGM2008) and its stated accuracy
  (σ 2.8 m horizontal, 2.4 m vertical). TanDEM-X itself needs a DLR login, and the AWS
  copy of the Copernicus DEM cannot be read from a browser (no CORS).
- **A preview of each Sentinel-2 scene.** Find GCPs ▸ **Sentinel-2…** shows the chosen
  scene's whole tile beside the list, with a box on the window that will be read, so cloud
  over the area shows before you fetch it. The preview is the catalogue's own small
  quicklook, a few tens of KB a scene.
### Changed
- **Each sparse model keeps its own lens.** A model now stores the lens and film frame its
  cameras were solved in, and depth maps, orthophotos, textures, GCP tools and exports
  built from it use that lens, not the camera groups' current values or the last run's.
  Editing a camera group no longer changes a finished model; to start the next run from
  what a model solved, use Sensor table ▸ Estimated ▸ **Use for next run**. Imported
  models keep their own lens too: a COLMAP import keeps each camera's distortion
  (SIMPLE_RADIAL, RADIAL, OPENCV, FULL_OPENCV, OPENCV_FISHEYE; it was dropped) and
  undistorts its observations with it, and a Metashape model import does the same with
  the adjusted lens. Secondary models keep their own lens (they took the main model's).
  Projects are migrated to format 4 on opening: each model gets exactly the lens it was
  drawn with, so products and saved depth maps stay as they were; a model other than the
  main one is marked as such in the Quality Report, since its own run's lens was not
  recorded. The sensors CSV (Estimated) now writes the solved lens; it wrote the camera
  group's.
- **A faulty GPU no longer spoils depth maps.** Depth Maps checks the GPU's matching cost
  on the first map against the CPU's; when they disagree, that map, the rest of the run
  and later runs are computed on the CPU, and the log says so. The check now judges the
  median difference: the RMS it judged before could be large on a correct GPU (its texture
  filter rounds a few low-texture pixels far off) and only warned, while a broken shader
  now clearly moves the run to the CPU. The CPU's cost is now the reference itself (the
  check and the tests call the Rust code a CPU run uses), and both kernels are held to the
  same depth accuracy on synthetic scenes.
- **A tidier project folder.** A project's folder now holds only `project.json` at its
  top, with the small documents (GCPs, poses, sensors, scale bars …) in `data/`, the
  model and its binary files in `reconstruction/`, and the log, last dialog settings,
  run journals and migration copies in `internal/`. A project from an earlier version
  is moved over when it is opened (project format 3); its model's files follow as it is
  read, or with its next save. The fixtures of formats 1 and 2 open with everything they
  held and end with nothing but `project.json` at the top.
- **Import ▸ Interoperability names the tools.** The buttons are now WebSfM Project,
  COLMAP, Metashape, Other SfM and Keypoints & Matches, each with a tooltip that says
  what it reads, and each opens a dialog that shows what the files hold and asks what
  of it to import. The COLMAP and Other SfM dialogs now start with what the file holds
  ticked; before, everything started unticked.
- **No upper limit on keypoints or detection resolution.** Max keypoints in Detect
  Features (SIFT, SuperPoint, DISK, ALIKED), the LightGlue keypoint budgets in Match
  Features and the detection resolution take any number; the keypoint fields say how much
  more matching work a value means than the default, and Detect Features warns when a
  photo at the chosen resolution needs Tiling or cannot be made at all.
  One SIFT pass holds about 64 MP: measured at 60 bytes per pixel of WebAssembly memory
  (16 MP 0.9 GB, 64 MP 3.7 GB), and 74 MP no longer fit the 4 GiB a module can address.
  The old 10,000 px limit allowed a 100 MP square scan, which failed the same way.
- **Greyed-out controls say why.** Hover a disabled button, field or option in any
  dialog, panel or toolbox to see what it is missing or what to do first, as the ribbon
  already did.
- **Georeference laid out like the other dialogs.** The coordinate system and the
  control on hand sit under Source, the three methods are cards (Adjust with GCPs, Hold
  to a reference DEM, Transform only) that say on hover why one cannot be chosen, and
  each method's steps say what it will do.
- **About ▸ Licenses easier to read.** Each entry fits on one line with a short note of
  what WebSfM uses it for, and a full license text opens under *License text* instead of
  filling the list.
- **Export dialogs laid out like the Tools dialogs.** The formats are cards, each saying
  what its file holds, followed by numbered steps: ① Format, ② the export's own
  settings, ③ the coordinate system of a DEM or orthophoto GeoTIFF, then the file name.
  What the dialog exports, and the source of camera poses or calibration, sit above the
  steps as Source.
- **Image lists in the Quality Report are links.** The images of each match component
  (Matching), the images not registered and those an extension added (Sparse) are listed
  in columns, and a click on a name opens the image; a click on a row of the Matching
  table does too. A long list shows its first 48 names and a *Show all* button.
- **Each step listed once, in every processing dialog.** Every step is a group headed by
  what it will do in a few words (Depth Maps: ① 1,500 px · 10 views, ② 7×7 · 5 sweeps ·
  Fast, ③ median 10 %, ④ ≥ 2 views agree); a click on the header opens or closes it.
  Open, a step shows what it does and the choices you make per project; **Show advanced
  settings** in the footer (the same switch as in Settings ▸ Display) adds the finer
  settings of every open step, and a closed step stays closed. Each dialog remembers
  which steps you opened or closed. A step that is switched off reads "off" but stays
  as usable as the others. The Advanced section that repeated
  the steps is gone from the Reconstruct dialogs (Detect and Match Features, Sparse
  Model, Depth Maps, Dense Cloud, DEM, Orthophoto, Mesh) and the Tools dialogs with
  finer settings (Texture, Filter Cloud, Classify Points, Clean and Smooth Mesh, Align to
  Reference, Detect Fiducials, Contour Lines).
- **Dialogs laid out alike.** Every processing dialog now shows its steps with what each
  will do, keeps the settings whose defaults suit almost every project under one
  **Advanced settings** section, and leaves only the choices you make per project in view.
  Dense Cloud, Orthophoto and Texture Mesh gain quality cards: **Light / Medium / Full**
  point density (every 4th, 2nd or every pixel), **Fast / Balanced** mosaics (nadir seams
  with feathering against graph cut with multiband blending, at about twice the time) and
  **Draft / Medium / Full** texture resolution. DEM, Orthophoto, Classify Points and
  Contour Lines move their tuning under Advanced; Sparse Model and Depth Maps show their
  steps' effects above it instead of inside it.
- **Measuring in one window.** Ruler, Area, Profile and Volume show their result in the
  measuring window itself, under the point buttons, instead of in a second panel; on the
  2D map the window's **Layer** field picks the raster to measure, and Profile and Volume
  start on the map's DEM. Tools ▸ Measure no longer lists the map's layers: the ribbon
  stays the same whatever is loaded. The window opens at the top left, out of the way of
  the drawing.
- **Every project on the start screen gets the same line.** Under each project's name
  come, in fixed columns, an icon for where it is stored (a folder on disk or this
  browser, the folder's name on hover), its CRS (**Local** without one), its size and
  when it was last edited. A folder project now shows its size too, whenever the browser
  can still read the folder without asking.
- **The live sparse view stays put.** While Sparse Reconstruction runs with the 3D view
  in front, the progress card stays in the view's corner from start to end, and the
  rest of the app is dimmed only lightly. The card used to start in the middle, move to
  the corner with the first cameras and come back for the last steps, and the earlier
  clouds flashed up before the finished model replaced the live one.
- **Guide and Glossary tabs move and close like the main tabs.** Drag a tab in the
  Guide or the Glossary to put it elsewhere in the strip, and right-click it for
  **Close**, **Close others**, **Close to the left**, **Close to the right** and **Close
  all**, as on the tabs of images and products.
- **A shorter guide.** Every guide article now says what a setting does and when to change
  it, in a few sentences; the hover help of a setting is the same short text. Test results
  and the history of each setting are gone from the app. The guide is half as long.
- **Help for every tool setting.** The settings of Filter, Crop, Transform, Merge,
  Align to reference (ICP), Estimate normals, Distance to reference, Clean mesh, Smooth,
  Decimate, Sample to points, Contours, Slope/aspect/hillshade, Clip to polygon and
  Optimize cameras now carry a **?**: hover it for what the setting does and when to
  change it, as in the Reconstruct dialogs. Each tool has its own article under
  **Tools** in the Guide, and the Guide's articles are named as the dialogs they explain
  (*Build Dense Cloud*, *Build DEM*, …).
- **Footprints from Poses in numbered steps.** Tools ▸ Model ▾ ▸ **Footprints from
  poses…** now lays out its settings as *1 · Ground* and *2 · Cameras*, each with a line
  saying what it does to this project: what the corners land on, in which height datum,
  and how many poses get a footprint and why the others are skipped. **Ground** is a
  row of buttons, and the manual intrinsics have their own help.
- **One look for every dialog's buttons and menu paths.** The import dialogs for GCPs,
  camera poses, calibration, fiducials and footprints, and the New Project dialog, use
  the same buttons as every other dialog. Import ▸ **WebSfM Project** and **SfM
  Project** lose the "…" no other large ribbon button has, and the guide and glossary
  write menu paths with ▸, as the app does. Messages that named commands the app does not
  have (*Densify*, *Depth maps → Densify*, *Mesh ▸ Clean mesh*) now name the real ones.

### Performance
- **Faster matching of large photo sets, and fewer overlapping pairs missed.** Match
  Features' quick check, which skips pairs that do not overlap, now samples each photo
  once per run instead of once per pair, and a pair that only just missed it gets a second
  look on a larger sample. On large photo sets matching takes markedly less time on the
  GPU and the CPU; picking and copying the samples per pair and a log line per skipped
  pair had been heavy main-thread work. The second look finds overlapping pairs the check
  had skipped, which can improve the cameras, at a little more matching time. No set
  measured got worse.
- **Depth maps on the GPU about a third faster.** Each PatchMatch sweep now runs only the
  pixels it updates, so the GPU no longer spends half its threads waiting, and each
  candidate plane's warp is set up once instead of at every window pixel. The dense clouds
  score the same; the first change alone gives bit-identical dense clouds, the second
  moves a tiny share of the points.
- **No long wait to compare GPU and CPU depth maps.** When the GPU is slow, Depth Maps
  still computes one map on the CPU to compare, but now gives up on it as soon as the CPU
  is clearly slower, and goes on with the GPU. It decides after each pyramid level: it
  gives up once the CPU has taken as long as the GPU would for the whole map, or is on
  course for twice that. On large scans at High the comparison map could take over an hour
  against a minute or two on the GPU.
- **Faster bundle adjustment from about 100 photos.** Sparse Model's bundle adjustment now
  spreads its heaviest step over all the threads it has, where a block of 100–300 photos
  used one to four. Mid-size blocks solve noticeably faster with the same cameras, points
  and GNSS fit, and on standard bundle adjustment problems the solve now takes about
  Ceres' time, with the same final costs.

### Fixed
- **Camera files with accuracy columns named as GeoScan and Agisoft write them.** Import ▸
  Camera Positions now recognises headers such as `# file`, `WGS84_lat`, `WGS84_H` and
  `Std Dev e (m)`, so an RTK file's own accuracies are mapped instead of the 5 m default.
  With the default, RTK positions barely count and the solve comes out the same as without
  them; with the file's accuracies they hold the block to centimetre checkpoints.
- **Drone blocks without ground control no longer bend into a dome.** Sparse Model's
  self-calibration now solves the whole lens, including decentring (p1, p2) where it
  clearly lowers the reprojection error, and fits it to the keypoints as the photos
  recorded them. On a drone block without GCPs or RTK in the solve, the camera heights now
  come out several times closer to the truth, near Metashape's, and the solved lens
  matches Metashape's. Before, each pass's radial estimate was folded into the keypoints
  and one composed k1–k3 fitted to the sum, which could not express decentring. The
  decentring terms are kept only when the first solve that frees them lowers the RMS by 1
  % against the same solve without them; where they are dropped the cameras stay as
  before. Not a gain everywhere: on an RTK block with its positions in the solve the
  checkpoint heights got worse, so that case is still being worked on.
- **Bundle adjustment no longer stops on a hard start.** When its first steps overshoot,
  Sparse Model's bundle adjustment now keeps damping them until one improves the model,
  instead of stopping after eight tries with the model where it was. Checked against Ceres
  on standard public bundle adjustment problems: those that had stopped early far above
  Ceres' final cost now end close to it, the rest come out bit for bit the same, and over
  all problems the final cost is essentially Ceres', at somewhat more of its time.
- **Distant points no longer slow bundle adjustment.** A tie point very far from the
  cameras (background, horizon) could keep Sparse Model's bundle adjustment from taking
  full steps, so it crept towards the solution and stopped short. It now converges as if
  the point were not there, in a fraction of the iterations, and blocks without such
  points come out the same.
- **One highlighted row in the sidebar.** Clicking an image, GCP, product, reference
  raster or vector layer now moves the highlight there; before, a cloud you had clicked
  (or a run had just added) stayed highlighted next to it. DEM, orthophoto, reference
  raster and vector rows highlight when clicked. The cloud last chosen is still the one
  the tools open on.
- **Cancel in Reconnect project folder no longer leaves an empty app.** With no project
  open, Cancel (or Esc) goes back to the project list, or to New Project when there is
  none.
- **Quality Report ▸ Sparse shows the residuals to two decimals.** The image table's
  RMS, Median and Max columns were rounded to whole pixels (0.71 px read "1").
- **The Quality Report's image tables fit short windows.** On a short screen (a laptop),
  Sparse squeezed its image table into a sliver that scrolled but never showed a whole
  row; each part of a section now keeps its height and the section scrolls. The stat
  tiles also leave a space between a number and its unit.
- **TIFF photos keep their camera details.** A TIFF that stores its tags after the pixels,
  as MicaSense cameras write them, came in without make, model or focal length, so its
  camera group read "Sensor 1 · NaN mm" and the band went unread; its metadata is now read
  from the whole file.
- **Exported camera angles taken where each camera is.** Export ▸ Camera Poses (estimated,
  georeferenced) now gives each camera's omega/phi/kappa against grid north and the
  vertical at that camera, as Metashape and Pix4D do, not at the georeference's origin.
  The two differ by the change of meridian convergence across the block: negligible on a
  small site, a fraction of a degree over several kilometres near the poles.
- **Omega, phi and kappa read the way Metashape and Pix4D write them.** Camera poses
  imported with orientation angles now point the way their file meant, in footprints and
  as priors for Sparse Model; before, WebSfM turned them the opposite way, so a
  footprint's corners could land far off. Export ▸ Camera Poses writes the same
  convention. Angles WebSfM took from a drone's gimbal were right and stay right: opening
  a project saved by an earlier version converts them (project format 2). The rotations
  now match Metashape's own Omega Phi Kappa export exactly.
- **Splitting a camera group keeps the original fiducial layout where it cannot be
  estimated.** Sensors ▸ right-click ▸ **Split camera group…** copied every group after
  the first from the first group, after its layout had been estimated from its own
  photos; a group whose layout could not be estimated then kept the first group's,
  not the camera's.
- **Co-register DEM moves the georeference only from a DEM built in it.** Applied to the
  georeference, it read the DEM's coordinates as the current fit's whenever the DEM was
  out of date for any reason. A DEM built before the georeference was refitted now
  blocks the run (rebuild it first), and one built in the co-registered georeference
  adds to the move even when it is out of date for another reason, such as a rebuilt
  dense cloud. **Co-register** also waits while the Copernicus DEM is still downloading.
- **Match Features no longer promises a full-size detection it skips.** With LightGlue,
  or when matching a selection, *5 · Repair a split graph* said pieces still apart would
  be detected again at full size; the run never does that there, and the line now says so.
- **The match view shows the tie points joined through other photos.** A pair's view
  in **Matches** listed "via PnP" tie points in its legend but never drew them: the tie
  points both photos see in the model, which this pair did not match directly. They are
  now drawn in blue, and the legend calls them **via other photos**. With them, the
  view's counts add up to the list's **Used** column.
- **Cancelling Project folder… keeps the project list.** On the start screen, cancelling
  the folder dialog of **Project folder…** left an empty workspace with a nameless
  project; the list now stays open until a folder has opened. **Move to folder…** and
  **Move to browser storage** from the list's ⋯ menu also keep it open while no project
  is open.
- **Gradual selection no longer reports unsaved changes.** On a project with depth maps,
  Tools ▸ Model ▸ **Gradual selection…** showed *Unsaved changes: Failed to execute
  'removeEntry' … modifications are not allowed*. Retiring the depth maps deleted each
  depth file twice at once, once with the image's preview and once in the sweep of all
  maps, and the browser refuses one of two overlapping deletes of the same file (22 of
  400 in a test). Deletes of one file now wait their turn, as its writes already did.
- **Retry faint images shows its checkbox again.** In Detect Features ▸ Advanced ▸
  *3 · Detect (SIFT)*, the checkbox sat alone in the middle of the dialog, away from
  its label; it is now an **Enabled** checkbox under it, like the others. It is on by
  default.
- **Setting help stays on screen.** A setting's help box that fits neither below nor
  above its label (*Repair a split graph* in Match Features) now moves up until all of
  it, **Read more** included, is in the window, and scrolls when it is taller than the
  window.
- **DISK without a GPU error.** Detect Features and Find GCPs now run DISK on the CPU
  from the start, instead of first trying the GPU, logging an ONNX Runtime error
  ("MaxPool … The Indices output is not supported yet") and then falling back to the CPU.
  DISK's keypoint step reads MaxPool's indices, which ONNX Runtime's WebGPU path cannot
  produce, so the GPU attempt failed every time; the keypoints are unchanged.
- **Detect Features says when Append has nothing to do.** With every image already
  detected, the dialog now says that **Append** would skip them all and keeps **Run**
  disabled until you choose **Overwrite**, instead of closing without detecting anything.
  When only some images lack keypoints, the button says how many it will detect.
- **Time left through the whole matching run.** The Matching Features progress bar now
  keeps moving, with its time estimate, while the gate rescue and bridge repair run after
  the last pair, and names the pass it is on. Before, the bar sat at 99% with no estimate
  through both; the pair pass now fills the bar to 90% when either can follow.

## [0.6.1] — 2026-10-31

### Changed
- **Folder choices shown in Firefox and Safari.** New project ▸ **In a folder…** and the
  project list's **Project folder…** now appear greyed out in browsers that cannot keep
  a project in a folder on disk, and say that it needs Chrome, Edge or another
  Chromium-based browser, instead of being hidden.
- **Photo names in a project folder.** A project's `images` folder now holds an
  `index.csv` that says which stored file is which photo, by its name in WebSfM and the
  file name it was imported with. The photos are stored under an internal id, since two
  can share a name; the list is kept up to date as photos are added, renamed or removed,
  and written when an older project is opened.

## [0.6.0] — 2026-10-31

### Added
- **Reduce overlap.** Tools ▸ Images ▾ ▸ **Reduce overlap…** disables the photos of a
  heavily overlapping block that the depth maps do not need, keeping every part of the
  surface in at least **Photos per point** photos (6), so the dense stages run on fewer.
  It counts which photos see each sparse point from the camera geometry (in frame, and
  within a **Viewing angle** of the side the point's own photos see it from), not from the
  tracks, which name only the photos that matched it; the dialog shows the result as you
  change a setting. At the default it can keep well under half the photos of a heavily
  overlapping block and cut the dense time to match, with nearly the same DEM; at 3 per
  point the DEM loses coverage, which is why the default is 6.
- **Disable photos.** Right-click images ▸ **Disable** leaves them out of every later run
  (Sparse Reconstruction, depth maps, the dense cloud, the orthophoto and mesh texture)
  while their features, matches and pose stay; **Enable** brings them back. The image list
  dims them and tags them *off*, the run dialogs count without them, and each run logs how
  many it left out. Saved with the project; older projects open with every photo enabled.
- **Duplicate a project.** The project list's **⋯** menu ▸ **Duplicate** copies a project,
  to try other settings on the copy while the original stays as it is. A browser project
  is copied into this browser, a folder project into another folder you pick
  (**Duplicate…**). The copy is checked file by file like a move, gets its own id and the
  name *… (copy)*, and leaves out an unfinished run's journal.
- **DEMs of chosen classes, for canopy and building heights.** Build DEM ▸ **Points ▸
  Classes…** builds the top surface of the classes you tick in a classified cloud (high
  vegetation by default); with a DTM and the DEM of difference that is a canopy height
  model.
- **Detect or match only some images.** Right-click images in the image list ▸ **Detect
  features…** or **Match features…** opens the usual dialog for those images alone: they
  are detected again, or only their pairs are matched, and every other image and pair
  keeps its result.
- **Adding photos no longer rebuilds every depth map.** Build Depth Maps ▸ **Keep valid
  depth maps** (on) keeps each saved map whose camera and settings are unchanged and
  computes only the others, so after Sparse Reconstruction ▸ Add to the model with
  Existing cameras ▸ Fixed only the new photos' maps are made; the step's line says how
  many are kept. The check across views still runs over every map. It is a setting because
  a full run would also rebuild the kept maps with the new photos as neighbours; turn it
  off for that.
- **Join two projects.** **Import ▸ WebSfM Project…** brings another project's photos into
  this one with their features, the matches between them, their sensors, GCP marks and
  camera positions, so two flights, two days or a colleague's block need no new detection
  or matching; Match only new pairs then matches across the blocks, and Sparse
  Reconstruction ▸ Add to the model places them in this model. A photo both projects hold
  is kept once, a sensor with the same calibration is shared, and a GCP already here keeps
  its position. The other project's model and products stay behind. Cancel stops between
  batches and keeps the photos already in. A second flight joined this way fits its GPS as
  well as a rebuild of both, in about half the time.
- **Buildings and vegetation in a classified cloud.** Classify ground is now **Classify
  points** (Tools ▸ Point Cloud): after the ground it labels **Building** and **Low**,
  **Medium** and **High vegetation** (LAS 6, 3, 4, 5) among the points above it, as two
  more steps that can each be turned off, so the cloud exports with the classes GIS tools
  expect. Roofs and walls are found as large flat surfaces high enough above the ground (a
  wall alone, such as a retaining wall, is not a building), vegetation as what scatters or
  is green, banded by height at 1 and 3 m; a car stays unclassified. Every point also gets
  its height above the ground (`heightAboveGround`, metres), to colour by in Symbology and
  exported to LAS/LAZ and PLY. Not yet scored against a labelled set. The Quality Report's
  **Methods and references** now names the ground filter and the class rules with their
  papers when a cloud was classified.
- **Add photos to an aligned model.** Sparse Reconstruction has a **Mode**, *Add to the
  model* or *Rebuild*: adding registers only the images the model lacks, starting from its
  cameras and points, and with **Existing cameras ▸ Fixed** every camera already in it
  stays exactly where it was, so depth maps, clouds, meshes, DEMs, orthophotos and the
  georeference built from it stay current. *Refined* then lets every camera move with the
  new ones (Optimize cameras); *Auto* keeps them fixed when something was built from them.
  Match Features gets **Match only new pairs**, on by itself when some images are in no
  pair yet, so only each new photo's pairs are matched. Photos a run could not place get
  **Try again…** in Quality Report ▸ Sparse, which reopens the dialog with looser
  registration gates. The model's frame is rebuilt from the detected keypoints and checked
  against the pixels the model saved, and a project whose features were detected again is
  told to rebuild. Added photos land about as accurately as in a full rebuild, in a
  fraction of the time, and the existing depth maps stay.
- **Projects keep opening in newer versions.** A project saved by this or a later
  version of WebSfM opens in every version after it: when the way projects are saved
  changes, opening an older project brings it up to date where it is saved, and the
  console says what changed. Before, a beta could refuse projects saved by the one
  before it. A small saved project per format version is part of the tests, and each
  must still open with everything it held.
- **Continue a long run after the tab closed.** When a browser tab closes during Detect
  Features, Match Features or Build Depth Maps (out of memory, an update, a crash),
  opening the project again offers to **Continue** the run, doing only the work that is
  missing with the settings it was started with, or to **Discard** it. Each run keeps a
  small journal of what it has saved: every image's features, the matched pairs (saved
  about once a minute while matching), every depth map through both passes of the Full
  method and the filter (whose writes are now staged, so a filter that stops leaves the
  maps intact). A continued run gives the same result byte for byte as one that never
  stopped.
- **See what your browser lacks, and what it costs.** When WebSfM starts in a browser that
  is missing something it uses, the note at the bottom right now lists each gap in plain
  terms ("Depth maps, matching and the learned matchers run on the CPU", "Projects are
  kept in browser storage only"), in Chrome too when it has no WebGPU, instead of a
  general warning on every browser but Chrome. **Other ▸ System info ▸ Browser support**
  shows every feature with what it is for.
- **Open a project file into a folder.** Opening a `.websfm` file now asks whether to
  keep the project in this browser or in a folder on your disk, where it is unpacked
  straight away, so a file larger than the browser allows still opens. Only where
  folders are possible (Chrome, Edge); elsewhere it goes into the browser, as before.
- **See where each project is saved.** The project list shows a project's folder (its
  icon and name) or *In this browser* with its size, and at its foot how much WebSfM
  holds in this browser, with a warning and **Ask the browser to keep it** when the
  browser may clear that storage. **Project settings ▸ Where it is saved** has **Move
  to folder…** (or **Move to browser storage**) and **Export project file…**, and says
  when the project was last exported. A coordinate system looked up on epsg.io is
  saved in the project, so it opens offline in another browser.
- **Work with every DEM and orthophoto, not only the main one.** Any DEM or orthophoto
  in the sidebar now opens in a tab of its own, goes on the map, takes a symbology and
  downloads, where before these were greyed out until it was set as main. Main still
  decides what the next step uses. Several of a kind can be on the map at once, each a
  layer of its own in View ▸ Map ▸ Layers; a new build takes the place of the main one
  before it there. On a product's tab, the ribbon's Export, In Layers, Symbology and
  Remove act on that product (Remove did nothing on a product tab before). Measurements
  are kept per product; those saved before stay on the main one. A project saved before
  shows its main DEM and orthophoto on the map again.
- **Show information on every sidebar row.** Right-click a vector layer (an imported
  shapefile or contour lines), a reference raster, a sensor, a control point or the
  matches and choose **Show information**, as on clouds and products. A vector layer
  lists its polygons or lines, vertices, image links, contour levels and extent; a
  reference raster its CRS, size, GSD, bands, accuracy, elevations and vertical datum,
  and whether it was fetched from Sentinel-2; a sensor its calibration and lens
  coefficients; a point its position, σ, marks and residual; the matches the pairs
  tried, verified, excluded and used, their inliers, and how many images are in a pair.
  Layers imported from now on also show their source CRS and import time.
- **Every export opens a dialog.** Camera Poses, Calibration, Camera Fiducials, Image
  Fiducials, Footprints, Keypoints and Matches now ask for a format and a file name
  before they download, like the other exports, and the sidebar's **Download…** on a
  vector layer or on the matches opens the same dialog. New formats: tab-separated
  text for the camera and fiducial tables, GeoJSON points for camera poses, CSV for
  keypoints and matches (or the matched pair list alone), and KML or WGS 84 GeoJSON
  for footprints and other vector layers. Keypoint and match files are named after
  the project instead of the time of export, and the calibration file is
  `<project>-calibration` instead of `-sensors`. Every export dialog shows what the
  chosen format holds under **Format**. The Export tab's buttons no longer end in
  "…", since all of them open a dialog.
- **Export the poses and calibration the reconstruction estimated.** Export ▸ Camera
  Poses offers **Source ▸ Estimated by the reconstruction**: the poses bundle
  adjustment ended with, in the project CRS when the model is georeferenced (scaled or
  oriented like a point cloud export otherwise). Before, it wrote only imported poses
  and was greyed out without any. Export ▸ Calibration likewise writes the refined
  focal length and principal point, per camera group or per image. Estimated poses use
  the omega/phi/kappa convention of the pose import: a unit test turns an imported pose
  into the solver's camera and back, and gets the same position and angles to 1e-9°.
  The dialog can also leave out the angles or the accuracies.
- **Type a zoom into an image or raster tab.** Click the zoom percentage at the right of
  the tab's status bar and type a value; Enter or clicking elsewhere applies it, Esc keeps
  the old zoom.
- **Hide the bug-report button.** Settings ▸ General ▸ Notices ▸ **Bug report button**
  turns off the round button at the bottom right. Other ▸ About ▸ **Report a bug** opens
  the same GitHub page.
- **References say what each paper is used for.** Other ▸ About ▸ References lists,
  under each paper, the glossary entries that explain the method it describes; a click
  opens the entry. The learned detectors and LightGlue are now cited by the Keypoint
  entry, so every paper names at least one.

### Changed
- **A tidier start screen.** The project picker that opens on start is now two columns,
  your projects and **+ New project** on the left, **Open existing** and **Try an
  example** on the right, with the version and the browser storage in a strip along
  the foot. Each project takes two lines: the scene type is the icon before its name,
  and the version that created it shows only when it is not this one (hover a project
  for both). The dropdown from the project name keeps one column, in the same order.
- **Self-calibrated distortion stays exact when the principal point moves.** When bundle
  adjustment moves a camera's principal point, the tie points are corrected for distortion
  again about the new centre, so the depth maps undistort the images exactly as the sparse
  model did. Before, each correction stayed centred where it was made, and dense could
  differ from sparse by a fraction of a pixel. The reconstruction log now gives, per
  sensor, how far the principal point moved and how many times the tie points were
  corrected again, and warns if the two still differ by more than 0.25 px. With a strongly
  off-centre principal point the cameras come out closer to the truth; on typical blocks
  they are unchanged within noise, and runs take slightly longer.
- **A full browser storage no longer loses work.** Whatever finds browser storage full
  (adding images, a dense cloud, a mesh, a DEM, any save, as well as depth maps) asks to
  move the project to a folder on disk, then saves there and carries on; during a run,
  stopping ends it, as before. The browser copy is removed and the project reopened
  from the folder once nothing runs or waits to be saved. The "Unsaved changes" card
  says when storage is full, with **Move to folder…**, or, without folders (Firefox,
  Safari), how to free space; **Dismiss** forgets changes that cannot be saved, which
  before kept the card up for good. The point-cloud octree a large import builds is
  written by its worker, outside this, and still fails the import when storage is full.
- **Export project file, not "Save a copy".** **Other ▸ Export Project** and the project
  list's **Export project file…** write the `.websfm` file, named for what they do: the
  project stays where it is. Its dialog says what leaving out the derived data costs
  (depth maps, DEMs and orthophotos have to be built again; it said they rebuild on
  demand) and no longer mentions a 4 GB limit, which ZIP64 lifted; in Firefox and
  Safari it warns about a large file. Menu items that only ask "are you sure?" no
  longer end in "…" (**Delete**, **Remove from WebSfM**, **Convert to source image**),
  and the project list draws the capture type with the app's icons.
- **Settings in groups.** The General and Map & 3D tabs of Settings put their settings
  under headings (Appearance, Help and dialogs, During a run, Notices; Map, 3D view)
  instead of one long list of switches.
- **What's New without glossary links.** Its text no longer underlines the glossary
  terms it names, which in a changelog was nearly every line.

### Performance
- **Safari uses every core.** WebSfM now asks for cross-origin isolation with the header
  Safari understands (COEP `require-corp` instead of `credentialless`), so the bundle
  adjustment, depth maps and the learned detectors run on threads there as in Chrome and
  Firefox. Every cross-origin request the app makes (basemap tiles, epsg.io, STAC, models)
  already goes through CORS, so nothing is blocked: live OpenStreetMap tiles load in
  Chromium, Firefox and WebKit under the new header. A self-hosted copy needs the new
  header ([docs/deployment.md](docs/deployment.md)).
- **Sparse Reconstruction spends less time outside the bundle adjustment.** Placing each
  photo now scores its pose hypotheses on every core, guided track extension searches
  every camera on its own core, and the residual statistics that each bundle adjustment
  logs are computed without the slow sorts they used; the model is the same to the last
  bit, and the sparse run is somewhat faster.

### Fixed
- **Depth maps on integrated graphics no longer freeze the screen.** The graphics card
  now gets each pass in short pieces (about 30 ms each), so a laptop's integrated GPU,
  which also draws the screen, stays responsive and is not reset by the system for a
  long command; when a map is slow on the card, the next is computed on the processor to
  compare, and the run (and the session) continues on the faster. On a dedicated NVIDIA card
  the maps are unchanged (identical filter counts over 42 maps; the GPU path varies in
  the last bits between runs anyway) and the run takes about 5 % longer.
- **Long ribbon menus can be scrolled.** Scrolling a ▾ menu taller than the window
  closed it, so its last rows could not be reached on a small screen (or in Firefox,
  whose rows are taller).
- **Error notes can be clicked while the browser note is open.** The note at the bottom
  right that opens the console sat under the browser note in the same corner.
- **System info shows WASM SIMD correctly.** It said *Not supported* in every browser:
  its test module was malformed.
- **Moving a project while it saves.** A move to or from a folder could fail with "copy
  did not verify" when a file was being written meanwhile, such as the console log,
  which the move itself writes to. The copy is now checked without the log, which
  follows on its own, and a file's half-written temporary copy is never counted.
- **Convert to source image works after a reopen.** In a reopened project, Reference
  data ▸ right-click ▸ **Convert to source image** removed the raster and then failed
  with "Unsaved changes: A requested file … could not be found", which **Retry saving**
  could not clear; the file is now read before the raster is removed. The item now asks
  first and says what it does, and a Sentinel-2 window fetched by Find GCPs no longer
  offers it, since it is never a photo.
- **A reopened project counts every match pair it tried.** Pairs that matching rejected
  are now saved too, so **Total pairs** in the sidebar is the same after a reopen, and
  matching does not try those pairs again. The JSON match export still lists only the
  pairs with matches.
- **Product names stay readable in a narrow sidebar.** An outdated DEM or orthophoto
  squeezed its name to nothing; the name now keeps its room, the pixel size is left out
  below 320 px, and **outdated** becomes a **!** (with the same tooltip) below 260 px.
- **The "Unsaved changes" message matches the rest of the app.** It is a card in the
  lower left, styled like an error notification, instead of a dark red bar across
  the window.
- **Photos taken from the ground no longer show upside down.** In an Object capture
  project, the 3D view and Orient model take which way is up from the photos' own up
  direction when the cameras look up at their subject, as at a building from the street,
  where the view's up could be 180° off before. An aerial project still assumes the
  cameras look down; when the photos look up instead, the sparse run warns that the scene
  type is probably wrong, since its automatic orientation then turns the model over.
- **The Image Table's estimated angles match the imported ones.** Its Extrinsics ▸
  Estimated view showed omega, phi and kappa of the solver's camera axes (looking down
  +z with y down), so a camera looking straight down read 180°. It now uses the
  convention of the imported poses, and shows positions in the project CRS when the
  model is georeferenced.
- **An orthophoto too large for PNG or JPEG no longer says "coming soon".** The export
  dialog added "coming soon" to every greyed format, after the reason it was greyed.
- **The Guide's tab strip no longer overflows.** With operations open, the strip could
  show a stray scrollbar over the tabs. Home now stays at the left and only the operation
  tabs scroll, as in the Glossary, and a newly opened tab scrolls into view.

## [0.5.0] — 2026-10-28

### Added
- **A Beta badge, and projects that say why they cannot open.** A **Beta** badge beside
  the name (ribbon, project picker, About) says that features and the project format
  still change between versions. Each project now records the format it was saved in,
  and one this version cannot read, or one saved by a newer version, stops with a
  message that says so, both when opened and when imported from a `.websfm` file.
  Projects saved before count as the first format. The badge goes away at 1.0.
- **Show information on products.** Right-click a sparse cloud, dense cloud, mesh, DEM
  or orthophoto in the sidebar and choose **Show information** for its facts: cameras,
  tie-points, mean track length and reprojection error for a sparse cloud; points,
  normals and storage for a dense cloud; size, GSD, extent, frame and elevation range
  for a DEM, with the cloud it was built from (DEMs built from now on); surface,
  coverage and blend for an orthophoto.
- **Sentinel-2 as a Find GCPs reference.** Find GCPs ▸ **Sentinel-2…** lists the
  Sentinel-2 scenes over the search area and fetches the one you choose as a reference
  orthophoto, with no file to download and no account. Only the window over the area is
  read from the 10 m red, green and blue bands on AWS Open Data, stretched from its own
  reflectances so that snow and ice keep their texture, and imported in the scene's UTM
  zone with σ XY 8 m (Sentinel-2's geolocation is about 11–12.5 m CE95). The scenes cover
  Antarctica too.
- **Find GCPs: a search area, and footprints on offer.** Find GCPs ▸ Search area takes a
  polygon layer to search inside, and under it a line says where Auto will look: the
  georeferenced orthophoto, the photos' footprints, their GPS, or the whole reference.
  With only GPS or camera poses, **Compute footprints…** opens Footprints from poses
  over the dialog; with nothing at all, a warning asks for a search area.
- **Align to and measure against a survey too large to load.** An imported LAS/LAZ that
  is streamed from its octree can now be the reference of Align to reference (ICP) and
  Cloud distance, and Transform moves it as a whole. The reference is read around the
  source, at full detail up to 12 M points; a transformed cloud gets a new octree,
  quantised for its new coordinates. Align to reference also takes a streamed cloud as
  the source: the alignment is found on a sample of up to 2 M of its points, and every
  point then moves into a new streamed cloud.
- **Sources for every method.** Each glossary entry now lists the papers behind the
  method it explains, About ▸ References lists every method WebSfM implements, and the
  exported Quality Report ends with the methods this project used and their references,
  ready for a paper's methods section. WebSfM itself is citable via `CITATION.cff`.
- **What's New.** Other → What's New lists every release, newest first, with a badge
  counting the changes since you last opened it. Changes shows each entry's headline
  and first sentence, Full the whole entry. WebSfM now has numbered releases (0.2.0 to
  0.4.0 so far), cut with `npm run release`.
- **Keyboard shortcuts in one list.** Press **?** (or Other → Shortcuts) to see every
  shortcut and modifier gesture, grouped by where it works and filterable by action or
  key. Tooltips spell keys for the platform (⌘Z on a Mac). Plain mask-editing letters
  no longer fire with Shift held, and Ctrl+Alt+Z no longer undoes a mask.
- **Find GCPs aligns historical film with a satellite image.** The coarse look is now a
  learned matcher (DISK, or SuperPoint when installed, with LightGlue; SIFT stays
  selectable), with both rasters read at the same ground resolution and the orthophoto
  turned to the expected rotation. Scale and rotation come from the orthophoto's
  georeference, the photos' GPS, or the footprints of the near-vertical photos, else a
  sweep. The fine tiles match the same way. A reference with three or more bands is read
  as the mean of bands 1–3 (Reference band). On historical film against Sentinel-2, where
  SIFT found no alignment, most tiles align and the candidates lie within a few metres of
  an independent solution of the block.
- **DEM vs reference: co-registration, and moving the control onto the reference.**
  Quality Report ▸ Products now co-registers a DEM in a CRS to the reference DEM (Nuth &
  Kääb): the horizontal offset, and the NMAD once it is removed. **Move the control onto
  the reference** shifts every control and check point by that offset, refills its height
  from the reference DEM and refits. On a historical block whose Find GCPs control came
  from Sentinel-2 and a polar reference DEM, the move removed a shift of several metres
  and lowered the NMAD on stable rock markedly. More Find GCPs candidates (90, the new
  default, instead of 30) leave a smaller bias after the move.
- **Find GCPs ▸ Candidates** sets how many candidates are proposed (default 90, was a
  fixed 30). Their heights pin the georeference's tilt, so more candidates leave a smaller
  height bias.
- **Find GCPs by terrain.** Coarse matcher ▸ Terrain fits the sparse cloud to a reference
  DEM by ICP, with scale, starting from the same prior (footprints, GPS, a georeferenced
  orthophoto), and proposes tracks on the aligned surface. For when no reference image
  shows what the photos do: snow, cloud, or a DEM as the only reference. It aligns in
  under a minute, with candidates within some metres of an independent solution.
- **Meshes in tiles.** Build Mesh ▸ Advanced ▸ Tiles (Auto by default): a scene whose
  Poisson solve would not fit in memory is solved in tiles on the scene's own octree grid
  and welded along the grid edges the tiles share; every tile trims against the scene's
  support level, and floating pieces are judged on the joined mesh. The tiles solve on as
  many workers as the memory budget holds, so a scene too large for one solve now builds,
  in minutes. Where a trimmed area or hole crosses a seam the tiles can end it slightly
  differently.
- **Matching repairs a split graph.** When matching leaves the block in pieces (the
  vertical and oblique cameras of a mapping flight, a facade and its roof), the most
  promising pairs between each piece and the main block are matched again with looser
  gates: near misses first, then pairs preselection skipped whose footprints overlap.
  On by default (Detect and Match Features ▸ step 5); the log says how many pieces
  joined.
- **DEM support layer.** Every DEM records which cells points landed in and which the
  gap interpolation filled. **Export ▸ DEM ▸ Support layer** writes it as a GeoTIFF
  (percentage measured per cell), and **Quality Report ▸ Products** gives the RMSE of
  measured and interpolated cells apart against a reference DEM.
- **DEM vs reference on stable ground.** **Quality Report ▸ Products** can limit the
  comparison to a polygon layer of stable ground (rock, roads) and to an area of
  interest, so a historical DEM is judged on terrain that has not changed. The
  exported report names both layers.
- **Find GCPs: stable ground and footprints.** A polygon layer (rock outcrops, built-up
  areas) can limit candidates to ground that has not changed since the photos, so
  candidates on a glacier or a pit face no longer reach the control. Without a
  georeferenced orthophoto, the search now starts from the photos' imported or
  computed footprints before their GPS positions, which places scans from an archive
  that come with footprints but no GPS.
- **Import a folder of masks (View ▸ Masks ▸ Import folder…).** One mask file per
  image, paired by name: the image's own name in a mask folder, COLMAP's
  `IMG_0001.jpg.png` or Metashape's `{filename}_mask`. The dialog shows what pairs
  before importing, can replace or merge with existing masks, and decodes the files on
  every worker. TIFF masks now import everywhere (1-bit CCITT Group 4 included), and a
  0/1 file reads 1 as kept.
- **DEM of difference against the background terrain.** The Volume tool's base can be
  the global terrain the Terrain basemap shades (Mapzen Terrain Tiles, about 30 m
  cells, EGM96 converted to the DEM's datum where it can be), so a DEM in a CRS can be
  compared without importing a reference DEM. Tools ▸ Measure ▸ DEM of difference now
  needs only a DEM in a CRS and picks the terrain when there is no reference DEM. The
  result names the coarse base and says what it can show; tiles stop at 85° latitude.
- **File name for exports.** Every export dialog (point cloud, mesh, model, COLMAP,
  3D Tiles, undistorted images, DEM, orthophoto, measurements) and the contour,
  terrain, clip and section tools have an optional **File name**. Empty, the file is
  named as before, and the field shows that name; a typed one names every file the
  export writes, the .wld / .prj beside an image included. Cloud names in file names
  keep letters of any script now (Süd, not S_d).
- **Photos on the map (View ▸ Map ▸ Photos).** The source images are drawn on the 2D
  map, each warped into its footprint from Footprints from poses (a projective map of
  the image onto the footprint's corners, drawn as a mesh of triangles), to check a
  camera's position and angles at a glance and see the area before reconstructing.
  The Photos layer sits in the Layers panel with an opacity and a choice between the
  selected image (the default, from its display image) and every image (from the
  thumbnails); only the photos in view are drawn.
- **Contours go on the map.** Tools ▸ Products ▾ ▸ Contours adds the lines to the 2D
  map as a layer of its own, listed in the sidebar's Products section and in the Layers
  panel (index contours heavier, the height in the hover label, "Contours" in the
  legend), with a map checkbox and a GeoJSON download in its right-click menu. Downloading straight away (GeoJSON or
  DXF) is now an option of the dialog, off by default; a DEM without a CRS is still
  always downloaded. Before, the lines only went to the browser's downloads folder.
- **Orthophoto export without an alpha band.** Export Orthophoto has an **Alpha band**
  checkbox (on by default) for GeoTIFF and PNG; unticked, the file has three bands and
  the empty pixels take a **NODATA value** (0–255), which a GeoTIFF records as GDAL
  NODATA. A real pixel equal to it moves one level, so it never reads as a hole. A JPEG
  uses the value for its empty pixels, which were always black before.

### Changed
- **Setting help and word explanations look different.** A setting label with advice
  in the Guide now has a small **?** after it, and a word with a glossary entry a
  dotted underline, as in the help text; both still open on hover. Before, both had
  the same dashed underline. Image Quality ▸ **Blurry below**, Detect Fiducials ▸
  **Detection type** and Find GCPs ▸ **Role** now have Guide sections of their own.
- **A rebuild adds a product instead of replacing it.** Building a dense cloud, mesh,
  DEM or orthophoto again adds a new one ("DEM 2") beside the old ones and makes it the
  main one, the input the next step uses; the build dialogs' new **Output ▸ Replace the
  main …** (off by default) replaces the main one instead. Right-click a product ▸
  **Set as main** to use another one; the map and the product tab show the main DEM and
  orthophoto. A sparse rebuild or edit (Optimize cameras, Gradual selection) no longer
  removes the products built on the old model, and a new DEM no longer removes the
  orthophoto built on the old one: they are kept and marked **outdated**, with the
  reason in the tooltip and in Show information, and the tools still offer them as
  inputs, named so. It is an option, not a pure win, because every kept product costs
  storage, and memory for a cloud. The depth maps and the georeference are still
  retired with the model they belong to. Each DEM and orthophoto is now saved in a file
  of its own.
- **Clearing the console asks first.** The developer console's **Clear** button asks
  before it deletes the project's log, saved copy included, since a cleared log cannot
  be brought back. The typed `clear` command still only empties the view.
- **Find GCPs reads like the other tool dialogs.** Its settings are numbered steps
  (Match, Pick candidates) with a line on what each does, and the results are steps 3 and
  4: the run's numbers as tiles, the candidates on both images, a sortable table, and the
  candidate under review with its close-ups and fields. Click a row or a number on an
  image to review it, and ‹ › to step through them.
- **Merge thins only where the clouds overlap.** With a Dedupe cell, a cell holding
  points of two or more clouds keeps only the first cloud's (in the order listed), and
  every other cell keeps all its points. It used to resample the whole merged cloud to
  one point per cell, thinning far more than the seam.
- **Region keeps towers and tree lines.** Fit to sparse / Fit to dense still leaves out
  stray points, but past the outermost 2 % on each side the box now follows points that
  continue without a gap, so tall structures above the 98th percentile of heights are no
  longer cut off.
- **The Region and the orientation survive Optimize cameras and Gradual selection.**
  Both edits keep the model's frame, so the box and the up direction drawn on it carry
  over (the log says so) instead of being set aside as drawn on an older model.
- **Classify ground shows the cloth's size.** The dialog's cloth line says how many cloth
  points the cloud needs at the chosen resolution, and for a cloud in memory the coarser
  resolution it will use past 4 million. On a streamed cloud, the log now says how many
  tiles used a coarser cloth than asked.
- **Clean contour lines from a photogrammetric DEM.** Contours smooths the DEM's heights
  before tracing (Smooth the DEM first, 2 cells) and drops lines shorter than 20 cells, so
  surface noise no longer traces as thousands of tiny rings, while the terrain and tree
  crowns are kept. Both are settings; 0 gives the exact trace. Drop lines shorter than is
  now in cells of the DEM.
- **ICP aligns to a reference without normals as well as to one with them.** Align to
  reference (ICP) estimates the reference's normals where it is matched, so an imported
  survey cloud gets point-to-plane matching without running Estimate normals first, which
  converges in far fewer iterations than point-to-point.
- **More accurate, more complete depth maps on a GPU (Method: Full).** Depth Maps ▸
  Advanced ▸ Method: Full runs three passes, ACMH view selection, planar priors that span
  textureless areas, and a pass that makes each map agree with its neighbours; Fast is the
  former single best-K pass. Auto, the default, uses Full on a GPU and Fast without one.
  On close-range benchmark scenes every pass raises the F1 score, and the result is above
  COLMAP's. Depth maps take about 2–4× as long. The geometric pass works from the saved
  first-pass maps, so memory stays flat. On aerial blocks the surface is smoother with
  about 10 % fewer points. Methods after Xu & Tao (ACMH 2019, ACMP 2020).
- **Much fuller dense clouds of objects and interiors.** In an object-capture project the
  depth filter now keeps a pixel that one other view confirms (aerial projects still need
  two), so plain walls, floors and edges seen in only two photos stay in the cloud.
  Close-range and indoor scenes score clearly better, above COLMAP at Medium quality. The
  Consistent views field is blank (auto) by default; a number there still applies to any
  project.
- **Sharper depth at object edges.** Depth maps compare image patches with each pixel
  weighted by how close it is to the patch centre and how similar its grey value is (as
  COLMAP does), so the far side of an edge no longer pulls a depth across it. Close-range
  scenes score slightly better; aerial blocks are unchanged. No extra time on the GPU,
  about 10 % without one.
- **Fuller dense clouds.** Depth maps now compare each image with up to 10 neighbours
  instead of 6 and run 5 refinement sweeps instead of 3, so more of the surface gets a
  depth, and every close-range scene scores better. Depth maps take about 9 % longer on
  the GPU and about twice as long without one; both values stay adjustable in the Depth
  Maps dialog.
- **More features on faint images.** An image that finds fewer than half the keypoint cap
  is detected again at half the contrast threshold, so plain walls, interiors and uniform
  fields get enough matches to register. Close-range scenes register as many cameras or
  more and most come out more accurate; aerial blocks gain sparse points, at some extra
  matching time. Detect Features ▸ Advanced ▸ Retry faint images turns it off.
- **Large cloud and mesh exports ask where to save first.** In Chrome and Edge, an export
  over about 256 MB opens the save dialog when you start it and writes the file there
  when it is done, instead of a download at the end. A 552 MB PLY download could be
  cancelled by the browser the first time; Firefox and Safari still download.
- **Tool dialogs read like the Reconstruct ones.** The Tools dialogs that run on a
  cloud, mesh, DEM or the model (Filter, Crop, Transform, Merge, Estimate normals,
  Classify ground, Align to reference, Distance to reference, Clean, Smooth, Decimate,
  Sample, Contours, Slope/aspect/hillshade, Clip to polygon, Optimize cameras, Gradual
  selection, Detect fiducials) now show their settings as numbered steps in run order,
  each with a live line saying what it will do to your data. A step that is switched
  off is dimmed. Drop-down lists are drawn like the other fields and are only as wide
  as their longest choice, and File name is a wider field without a help link.
- **The app is called WebSfM** in its interface, messages, help and the name it installs
  under, and in the LAS files it writes. Links, the `.websfm` project files and saved
  settings are unchanged.
- **DEMs take each cell's median height by default** (was the maximum). In a cell on a
  slope the maximum is the cell's highest corner, which on steep terrain at coarse cells
  stands metres above the ground; the median follows the surface. On flat ground the two
  agree, so Max remains for small cells over roofs and canopy. A cloud too big for the
  median's buffer takes the mean, and the log says so.
- **Reference DEMs past 2 GB are read over the project.** A DEM too large for one buffer
  (a high-resolution polar DEM tile, for example) is no longer refused when the project's
  images have positions or it has GCPs: only the window over them (half their extent
  around them, at least 1 km) is read, at a coarser cell size if even that does not fit,
  and the map still draws the whole file.
- **Fusion on all workers.** Over saved depth maps, fusion spreads its slabs over up to 8
  workers, as many as the memory budget holds; the finished slabs wait in WebAssembly
  memory, outside the tab's buffers. Fusion is several times faster, with the same cloud.
- **Text clouds past 89 million points.** XYZ and ASCII PLY imports past the browser's
  2 GB buffer cap continue in WebAssembly memory, up to about 715 million points.
- **WebAssembly memories are shared out.** A tab holds only about 125 of them (Chrome
  reserves address space for each), so arrays made together share one, and an
  allocation the browser refuses falls back to an ordinary buffer where it fits.
- **Dense clouds past the browser's buffer limits.** Fusion keeps its merge cells, and
  a finished cloud past 2 GB, in WebAssembly memory, which Chrome's 2 GB per-buffer cap
  and 16 GB of buffers per tab do not apply to. One piece of fusion holds up to about
  1.07 billion merge cells (was 134 million) and a cloud up to about 1.4 billion points
  (was 178 million); such a cloud saves, reopens and gets its octree like any other, and
  is drawn through the octree. The merge cells no longer count against the tab's
  buffers, so fusion may use the whole memory budget.
- **Meshes past 4 GB.** A Poisson solve too large for a 32-bit WebAssembly heap (4 GB)
  runs on a 64-bit build of the solver (16 GB) in browsers with 64-bit WebAssembly memory,
  and a 32-bit solve that runs out is retried there. The 64-bit build gives the same mesh
  and is about a sixth slower, so it runs only when needed; the log says which one ran.
  Dense clouds of hundreds of millions of points can be meshed. A solve past 16 GB stops
  with a message that says so, instead of a bare "unreachable".
- **The memory budget follows the machine.** Settings ▸ Compute ▸ Memory safety limit is
  half the memory the browser reports by default and can be raised to all of it; it
  stopped at 6 GB by default and 12 GB by hand, written when Chrome reported at most
  8 GB (Chrome 156 reports up to 32). Runs keep at most 12 GB of it in buffers, as
  before; fusion may use the rest. A saved manual limit is kept.
- **Layers panel: the layers on the map, as in a GIS.** View ▸ Map ▸ Layers opens a
  small panel over the 2D map listing the layers on it (imported reference rasters
  and polygon files, the DEM, the orthophoto and contour lines) in one stack, top
  first. The sidebar holds everything; a layer goes into the panel with its sidebar
  checkbox or In Layers on its ribbon tab (formerly On Map), and a newly built DEM,
  orthophoto or contour set goes there by itself. In the panel, drag a row or use
  ▲ ▼ to change what draws on top, untick it to hide it without taking it off, or
  take it off with ✕. Each row is one line; the selected one's opacity slider and
  Zoom to sit in a strip below the list, and the basemap is the last row. The order
  and what is hidden are saved with the project; a layer added later goes on top.
  Before, the order was fixed (reference rasters, then the DEM, then the orthophoto).
- **Footprints are an overlay; the Shapefiles section is gone.** The image footprints
  from Footprints from poses are drawn above every layer, and View ▸ Map ▸ Footprints
  shows and hides only them (it hid contour lines and imported polygons too). They
  have no sidebar row: an image's expanded row says whether it has one, and a
  right-click on a footprint or Export ▸ Footprints downloads them as GeoJSON or
  removes them. Contour lines are listed in Products and imported polygon files in
  Reference Data, each a layer with its own checkbox and opacity.
- **GCPs toggle on the map.** View ▸ Map ▸ GCPs shows or hides the GCP and marker
  symbols, as Cameras does for the camera positions. Editing GCPs always shows them.
- **Every processing dialog reads in steps.** Sparse Model, Depth Maps, Dense Cloud,
  DEM, Orthophoto, Mesh and Texture now show their settings as numbered steps in the
  order the run applies them, like Detect and Match Features, each with a line on what
  it does to this project with the current values (for example "42 depth maps at up
  to 1,500 px" or "About 3 points per cell"). A step that cannot matter is dimmed and
  says why. Depth Maps had its groups in reverse order, and DEM and Orthophoto had none.
  The guide articles follow the same order.
- **Map layers have a checkbox in the sidebar.** DEM, orthophoto, reference rasters,
  contour lines and polygon files go on the 2D map (into its Layers panel) with a
  checkbox on their row, like a cloud's 3D checkbox, instead of the ◉ marker and the
  right-click menu alone (which stays, as Add to / Remove from Layers). A layer the
  map cannot place yet (a product to rebuild, a raster without a CRS) has it greyed,
  with the reason as its tooltip.

### Performance
- **Remove outliers up to 4× faster.** The outlier filter finds each point's neighbours
  with the k-d tree the other cloud tools use, instead of a grid whose dense cells held
  hundreds of candidates; it keeps exactly the same points.
- **Filter and Classify ground on a streamed cloud use every core.** The tiles go to all
  workers at once, each with its share of the memory limit, and the outlier filter reads
  every tile once instead of twice. Filtering a large streamed cloud is several times
  faster, with the same points kept.
- **Octrees build on every worker.** A large LAS/LAZ import, a streamed edit and the
  octree of a dense cloud past 4 M points sort the points into chunks once, then build the
  chunks on all workers. Imports and octrees of large clouds are faster (the LAZ decoding
  is most of what is left).
- **Decimate splits a large mesh over the workers.** From half a million triangles the
  mesh is decimated in blocks, one per worker, with their shared vertices held in place,
  then once more across the seams. Large meshes decimate several times faster, with the
  same or slightly smaller error than one pass over the whole mesh.
- **Classify ground's cloth 1.4× faster.** Its springs skip the bounds tests away from the
  edges; the result is identical.
- **Remove outliers and Estimate normals use every core.** From a million points the cloud
  is split into slabs over the worker pool, each with a margin wide enough that the
  outlier filter keeps exactly the points one worker would; both run about twice as fast.
- **Slope, aspect and hillshade about 40 % faster.** The DEM's nodata test runs once per
  cell instead of nine times.
- **Depth maps without a GPU use every core for each map.** Each depth map now runs on all
  cores at once instead of one core per map, so the run no longer depends on how many maps
  fit the memory budget side by side. It is markedly faster, with the same maps whatever
  the number of cores.
- **Bundle adjustment of small blocks on every core.** A block under about 128 cameras now
  builds and reduces its bundle-adjustment system on all cores instead of one, in fixed
  point chunks, so every browser gets the same result, and small blocks solve about twice
  as fast. The sums are added in a different order, so the last digits differ; the
  accuracy against known cameras is the same.
- **Fewer stalls while long runs work.** Bookkeeping the page did itself while the workers
  computed — converting descriptors before SfM, per-pair match checks, each saved depth
  map's statistics — now takes a fraction of the time, so the page blocks far less.
  Results are unchanged.
- **Large projects open faster.** A check that a georeference still fits its evidence
  re-serialised every camera, image and pose each time one of them was restored, even with
  no georeference to check; it now runs only when there is one, and a large project
  reopens several times faster.
- **Fusion plans on every worker.** Over saved depth maps, fusion's planning passes (cost
  statistics, scene bounds, the cloud-size estimate, slab outlines) are now shared out
  over the workers that fuse the slabs, with the same plan and cloud, about a third
  faster. Fusion's per-pixel loops also stopped allocating a point per pixel.
- **Small orthophotos on several workers.** An orthophoto that fits in one or two
  2,048-pixel blocks is now cut into 1,024-pixel blocks, so more workers share it; the
  same pixels. The graph-cut seamlines also price each seam edge once per change instead
  of once per move.
- **Depth maps without a GPU, faster.** Each depth hypothesis now prepares its reference
  window once instead of once per source photo, and a pixel no longer re-scores a plane it
  has already scored; the same depth maps, about a fifth sooner.
- **Feature detection on every worker.** SIFT now detects as many images at once as the
  worker pool and the memory budget allow, instead of at most four; large projects detect
  up to twice as fast, with the same keypoints.
- **Faster meshes.** The surface solve's screening terms skip the products that are always
  zero, the same mesh in less time; the coarsest levels solve several times faster. The
  solver's coefficients are bit for bit the same.
- **Matching without a GPU uses the whole worker pool.** Each image pair now goes to an
  idle worker instead of the next one in turn, which could still be busy with a slower
  pair; matching is about a third faster, with the same matches.
- **Sparse reconstruction outside bundle adjustment.** The model's reprojection
  statistics, the self-calibration fit and guided track extension stopped allocating per
  observation, and guided extension only tries the cameras that can see a point. Each
  self-calibrating solve now moves the keypoints on all cores (in WebAssembly), and the
  composed lens for dense is fitted once, at the end. Guided extension searches camera by
  camera. The sparse run is faster, with the identical model.
- **Depth maps on large scans, and the cross-view filter.** On large film scans at High:
  masks and grey planes are built once per image instead of for every map they serve, the
  speckle filter is several times faster (same output), previews are at most 2,048 px,
  greyscale scans are cached as one channel, and the next map's images are prepared while
  the current one matches. The cross-view filter checks each map against at most 12
  overlapping views with enough parallax, and sizes its workers by memory. Fusion compares
  each map with at most 12 views too, and its planning passes read only depth and cost.
  Depth maps, filter and fusion of large scans take about half the time or less.

### Fixed
- **Matches ▸ Used in model counts matched pairs.** It counted every pair of images
  that share a tie-point, and a track seen in three images joins a pair that was never
  matched, so it could exceed the number of pairs (546 of 232). It now counts the
  verified pairs that share at least one tie-point in the model.
- **The mobile warning fits a phone's screen.** On a phone the page no longer pans
  sideways and the warning no longer runs past the screen's edge. The ribbon is wider
  than a phone, and mobile Chrome widened the whole page to fit it; the app now clips it.
- **Lists in the glossary and help boxes are indented.** Their bullets and numbers sat
  left of the text's margin.
- **Panoramic split of a portrait strip.** A strip scanned upright (taller than wide)
  was cut into segments that were mirror images, so the model came out mirrored and no
  georeference could fit it; the segments are now the strip turned a quarter.
- **Section keeps classes, other scalar fields and normals,** and its automatic slice
  thickness comes from the point spacing on the surface: on terrain it was several times
  too thick (the spacing was taken from the box's volume).
- **Footprints in a feet CRS.** With the global terrain as the ground, terrain heights in
  metres were compared with camera heights in feet; they are now converted, and the
  Ground elevation and Flying height fields are labelled in the project's unit.
- **No false "points outside the extent" warning on a cloud's octree.** A point within
  half a millimetre of the cloud's edge could round past it when stored, and the build
  then warned about a broken file header, even for a computed cloud.
- **Clip to polygon reprojects a GeoJSON file.** A file in longitude/latitude (standard
  GeoJSON, as QGIS writes it) or one that names its CRS is moved into the raster's CRS;
  it used to be taken as it was and reported as not overlapping.
- **One backend line per depth-map run.** Depth maps split over the worker pool printed
  "backend = WASM (CPU)" (and, without a GPU, its warning) once per worker; the console
  now shows it once.
- **Spinners keep turning with reduced motion.** With reduced motion on (Settings, or
  the system: remote desktop sessions often ask for it), the loading spinners and the
  indeterminate progress bar stopped and looked like a hang; they now keep moving,
  while decorative motion still stops.
- **Importing masks of large scans no longer knocks out the GPU.** Each imported mask
  was drawn into a GPU-backed canvas before it was saved; three 10,000-pixel scan masks
  at once ran Chrome's GPU process out of memory, and after three crashes the tab fell
  back to software rendering: matching and depth maps then ran on the CPU emulation,
  many times slower, with no error. Workers now draw such pixels on the CPU.
- **DISK no longer retries WebGPU on every tile.** Its WebGPU path lacks an operator;
  the first failure now keeps every later input on the CPU instead of only larger ones.
- **Local products of a historical block are level.** A block that mixes vertical photos
  with unbalanced left and right obliques (common in historical film) took its vertical
  from the mean viewing direction, which could be tens of degrees off, so the local DEM
  and ortho were projected onto a tilted plane and Find GCPs could not align them with a
  map. The viewing directions are now a trimmed mean that keeps the block's verticals.
- **High-quality depth maps on big blocks no longer run the tab out of memory.** A
  worker now waits while more than two of its finished maps are still being saved (a
  slow disk queued 0.6 GB per map on the page), the cross-view filter starts on a
  fresh pool and splits by memory, not by map count.
- **Film scans in dense, orthophoto and exports.** Depth maps and orthophotos of a
  film block failed at once with "could not be cloned": the fiducial transforms
  reached the workers as Vue proxies.
- **A DEM from a large georeferenced cloud read only the top of its octree** (the cell
  size was compared in metres against model units): 8,270 of 60 M points.
- **16-bit WhiteIsZero TIFFs no longer import as negatives.** The native decoder
  inverted them twice; it now matches the JavaScript fallback bit for bit. 1-bit
  (bilevel) TIFF scans, CCITT Group 4 included, now import through the native decoder.
- **The map legend matches the map.** It listed one purple camera triangle while camera
  positions from EXIF draw as blue triangles, and drew GCPs as diamonds while the map
  drew squares. The legend now lists exactly the symbols on the map, cameras by the
  source of their position (EXIF, imported, model), control and check points apart,
  and leaves out what a ribbon toggle hides; GCPs draw as diamonds on the map too.

## [0.4.0] — 2026-10-21

### Added
- **Turntable (View ▸ Camera ▸ Turntable).** The 3D view turns the model slowly about
  its up direction, for presenting a result or checking a dense cloud; dragging steers
  it, and it carries on when you let go. Its toolbox sets the seconds per turn and
  **Record one turn** saves exactly one turn of the view as a looping video (WebM, or
  MP4 in Safari). A new guide article, **The 3D View**, covers navigation, the view
  presets and the turntable.
- **Example project and tutorial.** New users without photos of their own can open an
  example from the New Project dialog (**New here? Open the example project**) or the
  project picker (**Try an example**): 42 drone photos of Aukerman Park, Ohio, from
  OpenDroneMap (public domain, about 50 MB). The images are imported as a drop would
  import them, and the guide opens a new **Tutorial: Your First Reconstruction** that
  walks through every stage to a DEM and an orthophoto, with what to expect at each.
  Hosts put the examples on their server with `npm run fetch:examples`
  (`VITE_EXAMPLE_BASE_URL` points elsewhere); a missing example says so and leaves no
  empty project behind.
- **Detect reseau (Tools ▸ Images ▾ ▸ Film scans).** For cameras that expose a grid of
  crosses onto every frame, such as the KH-9 mapping camera, the crosses are found in
  every scan and each scan is corrected for how it sat on the scanner and how its film has
  stretched or warped, centimetre by centimetre, which brings the checkpoints of a block
  with deformed film to within a pixel. Self-calibration on Auto keeps the camera's
  certificate values for such a camera.
- **Half-frame film scans.** Archives that scan a frame in two overlapping halves
  (`<frame>_a` and `<frame>_b`, as for the KH-9 mapping camera) can now be stitched
  into one frame in Detect reseau ▸ Half frames. The crosses on each half place it on
  the film and correct its deformation, ground control marks move to the stitched
  frame, and the halves are removed. On real KH-9 scans the stitched frame's crosses
  lie on their grid to 6 µm.
- **Panoramic satellite strips (Tools ▸ Images ▾ ▸ Film scans ▸ Split panoramic strips).**
  KH-9 and KH-4 panoramic frames are long strips of curved film that no frame camera
  describes. Each strip is now cut into segments, each resampled exactly into the image a
  frame camera turned to that part of the scan would take, and reconstructed like any
  frame images, so strips that barely registered before now register in full. The
  satellite's motion during the scan is not modelled yet, so accuracy is coarse: tens to
  hundreds of metres.
- **DEMs finer than 4,096 cells a side.** A DEM whose chosen cell size needs a bigger
  grid (a satellite frame at its native resolution) is no longer coarsened to fit: it is
  built block by block as a full-resolution Cloud-Optimized GeoTIFF, which the GeoTIFF
  export delivers. Its tab and the map draw it at full resolution as you zoom in,
  coloured and hillshaded. Readouts, profiles, volumes, the GCP check, contours,
  terrain derivatives, clips, the ASCII export and an orthophoto built on it all read
  the full-resolution grid (coarser only past their memory limits, which the log names).
- **Watch the sparse model grow.** During Sparse Reconstruction the 3D view draws the
  cameras registered so far and their points, in colour, updated every couple of
  seconds, and zooms out as the model expands. You can orbit and zoom it while it
  grows; the rest of the app is dimmed and locked until the run ends, and the progress
  bar sits in the view's corner.
- **Raster size in pixels, shown before the run.** The DEM and Orthophoto dialogs set
  the size by cell size or by pixels on the long side, and show the size the run will
  build (pixels, cell size, uncompressed size) and any cap before it starts.
- **Orthophotos and DEMs past 4 GB.** The stored GeoTIFF becomes a BigTIFF when it
  needs to, so a fine orthophoto is no longer coarsened to fit 4 GB. Rasters are capped
  at 65,535 pixels a side.
- **DEM and orthophoto GeoTIFFs in another CRS.** The GeoTIFF and COG exports can
  write a reprojected copy in any CRS (bilinear or nearest), block by block. The product
  itself stays as built, and heights keep their vertical datum.
- **Duplicate images are caught.** Adding an image whose name and size match one
  already in the project asks once per batch: skip the duplicates, or add them as
  separate images ("photo (2).jpg").
- **Camera positions on the map can be hidden** (View ▸ Map ▸ Cameras).
- **Long runs look after themselves.** While a stage or workflow runs, the screen is
  kept on so the computer does not sleep mid-run, and the tab's title shows the stage
  and its percentage, or "Waiting for you" when a workflow stops to ask something.
  Turn on **Notify when a run ends** (Settings ▸ General) for a desktop notification
  when a run ends, or a workflow needs you, while you work in another tab.
- **A stage that fails says so.** When a stage logs an error, a red note names it and
  shows the first error; click it to open the console. Before, the progress bar just
  closed and the reason was only in the log.
- **The Workflow Builder checks image files before a run.** When a run contains a
  block that reads pixels, every image's file is checked first. A moved, renamed or
  deleted file is restored from project storage where the project has a copy, and the
  rest are named in a warning before anything starts, instead of failing mid-run.
- **Footprints from poses follow the terrain.** Each image corner now lands where its
  ray meets a DEM: the global terrain behind the Terrain basemap, or an imported
  reference DEM. Before, footprints were cast onto one flat plane, so over relief they
  were too small or too large, and so was the overlap that preselection matches by.
  The terrain is the new default ground. The dialog asks which vertical datum the
  camera heights are in and converts the DEM to it. The flat plane and the
  height-above-ground plane remain.
- **Heights convert between ellipsoid and geoid.** GCPs and reference DEMs declare
  their vertical datum: ellipsoidal (WGS 84), EGM2008, EGM96, another geoid or local.
  Filling or checking a GCP's height from a DEM, and comparing a DEM with a reference,
  convert between the ellipsoid and the two global geoid models. The difference is up
  to about 100 m, and tens of metres over Antarctica. **Convert heights to…** in the GCP
  table changes a set of GCP heights to another datum. The geoid grids are part of the
  app and work offline.
- **GCPs straight off a reference orthophoto or DEM**: right-click an imported
  reference raster and choose Add GCP here, or move the selected GCP there. X/Y comes
  from the click and Z from a reference DEM. The accuracy comes from the raster's
  pixel size and its declared accuracy, so a project can be georeferenced with no
  survey data at all.
- **Accuracy & datum…** on each Reference Data row declares a raster's horizontal
  accuracy and, for a DEM, its vertical datum, accuracy and offset. Before, only a
  low-confidence import asked for these, so Fill Z could refuse with no way to fix it.
- **Quality gates and editable recipes in the Workflow Builder**: a Quality Gate
  block checks a Quality Report metric (registered images, reprojection error, track
  length, dense coverage …) after a stage and, when it fails, pauses, stops or jumps
  ahead to a named block; Go to jumps unconditionally. Jumps only go forward, so every
  run ends. The recipe text can now be edited and applied: a wrong line is refused with
  its line number and nothing changes. Point-cloud filter, normals, ICP and the mesh
  Clean, Smooth and Decimate tools are now blocks, each working on the previous
  block's result.
- **ALIKED** learned detector, with its own LightGlue matcher. Freely licensed
  (BSD-3-Clause / Apache-2.0) like DISK, and about four times faster to detect.
- **MAGSAC++** as an alternative to RANSAC for checking each image pair (Match
  Features ▸ Estimator). RANSAC stays the default: on the test sets both give the same
  accuracy.
- **COPC point clouds read in place**: a `.copc.laz` file is imported as it is and
  read node by node from its own octree, so a 93 million-point survey opens in seconds
  instead of minutes. The 3D view, crop, DEM, exports and 3D Tiles work on it as on any
  other large cloud.

### Changed
- **Sparse Reconstruction uses every core for its bundle adjustment.** Where the page can
  share memory with its workers (it can when served as the app is: Chrome, cross-origin
  isolated), the bundle adjustment runs on up to 16 threads, and gives the same result as
  on one, bit for bit, in about half the time or less.
- **Orthophotos build on several workers, and faster on one.** Over saved depth maps,
  the blocks are shared among the compute workers: as many as the build predicts to be
  fastest, since each extra worker keeps a smaller cache of maps and photos. A worker
  that finishes early takes over blocks from a busier one. Photos are decoded a few at
  a time ahead of when they are needed and kept without their unused alpha channel,
  depth maps are read without their normals, and the per-cell passes do less work. The
  orthophoto is the same, pixel for pixel. Quarry at 12,000 pixels across: 18 minutes
  on one worker before, now 14 on one and under 6 on six.
- **Imported images stop depending on the original files.** Once an image's copy is
  written to the project, websfm reads the copy, so moving, renaming or deleting the
  originals afterwards (or a cloud-sync folder freeing them) no longer breaks images in
  the open session.
- **Workflow Match blocks pick their pairing per project.** A new Match Features block
  starts on **auto** pairing: Preselect when images have camera positions, Sequential
  for video frames, otherwise Exhaustive, the same as the Match Features dialog. A
  workflow used to match a video set exhaustively.
- **A long orthophoto or DEM reports its progress.** The progress bar names the block
  or group being built, and the log says how far the run has got (blocks done, or map
  visits while a group of blocks is still open) and roughly how long is left: after half
  a minute, then after 1, 2 and 4 minutes, then every 5, so a long run does not fill the
  log. A fine orthophoto used to stay silent until the end.
- **Counts read as English.** Log lines, reports and dialogs say "1 image" and
  "3 images" instead of "image(s)", and the verb agrees where it follows.
- **Georeferencing moved to the Reconstruct tab**, between Sparse and Dense, where it
  belongs in the pipeline: Find GCPs, Georeference and Scale Bars. Edit GCPs is a mode,
  so it stays a tool, now in Tools ▸ Images ▾ next to Edit mask. Every Tools group is
  now a menu.
- **Orthophoto seams**: the mosaic now chooses where seams run by graph cut, so they
  avoid roofs and tree crowns, and hides them by multiband blending, which keeps each
  photo's detail instead of averaging two photos across the seam band. Both are
  settings in Build Orthophoto (Seamlines, Seam blending); the old nearest-nadir seams
  and feathering are still offered. Colour balance may now correct a photo by up to
  ±2 stops (was ±1), for flights whose auto-exposure drifted.
- **Fisheye lenses: k4 in Auto self-calibration**: a four-term fisheye now gets its k4
  refined last, after k1–k3. If that fit would fold the lens curve, the pass is solved
  again without k4 rather than discarded.
- **Console `select`** now selects an image by name; the 3D lasso is `lasso`.

### Fixed
- An orthophoto over a DEM or mesh in a projected CRS was up to ten times slower than
  one in the model's local frame: the georeferenced frame is not exactly affine, so
  every cell took the full transform and no part of a photo was skipped as out of view.
  It now uses local fits checked against the exact frame. Quarry at 4,096 pixels across
  took 4 minutes instead of 14.
- Fusing a very large dense cloud (about 100 million points) failed near its end:
  Chrome holds at most 2 GB in one buffer and 16 GB for a tab, whatever the machine
  has. Fusion now finishes each slab straight into the cloud, splits a piece too large
  for one buffer, caps the memory budget at 12 GB and starts on fresh workers. Quarry
  at Medium, step 1, fuses 98 M points in under 10 minutes. Planning shows its
  progress, and the consistency check stops comparing once every pixel is settled.
- An orthophoto run no longer fails when the open project's clouds fill the tab: the photo
  cache leaves room for them and shrinks if the browser refuses memory. Orthophotos also
  decode fewer photos, so the colour balance and seamline survey take well under half the
  time.
- A GeoTIFF nodata value of three characters or fewer ("255", "0") was read back as
  a different value by other programs.
- An orthophoto over very large scans (satellite frames past one canvas) refused to
  run, or fell back to depth-map colour: it reserved memory for each photo at its native
  size, and read photos at twice the resolution it asked for.
- In a floating-point Cloud-Optimized GeoTIFF with NaN as nodata, an empty cell
  turned the overview cells above it empty too, and partial edge tiles were padded with
  0 instead of nodata.
- After moving a project into a folder, its images, masks and products could no longer
  be read until it was reopened by hand. A moved project now reopens from its new
  location by itself, in both directions.

## [0.3.0] — 2026-10-18

### Added
- **Command console**: every ribbon command can be typed (by a short name, its id, or
  its id as words), taken from the ribbon itself, with per-command usage (`help
  <command>`, `help <tab>`). New commands: `run detect match sparse` and `run workflow
  <name>` through the workflow runner (`continue` / `reuse` / `stop` answer it),
  `stats` and `stats matches`, `set sfm.minPnpInlierRatio 0.5` for session-only tuning
  overrides (old → new echoed, key and type checked), `pair disable|enable <A> <B>` and
  `select <image>`. Ctrl+K (⌘K) opens the console with the cursor in the prompt; Tab
  also completes setting keys, stages and image names.
- **Measurement export**: Export ▸ Measurements… writes every saved measurement
  (rulers, areas, elevation profiles, volumes and 3D measurements) as CSV, one row
  each with its units in columns, or as GeoJSON lines and polygons with their values.
  GeoJSON is in the project CRS (heights kept) or in WGS 84 per RFC 7946; a
  measurement without a CRS is labelled with its frame and never placed on the map.
  Each saved-measurements list has its own Export… for just its records.
- **Video import**: Import ▸ Video (or dropping a video on the sidebar) extracts
  frames as images. The automatic mode scans the video and spaces the frames by how
  far the view moves, keeping the sharpest frame in each step and skipping blurry
  ones, up to a frame cap; a fixed interval (every N seconds or frames) is the
  alternative. The dialog shows how many frames it will extract before writing any.
  Frames are named `<video>_<time>.jpg`, share one sensor per video, and Match
  Features starts on Sequential pairing for them.
- **Level-of-detail point clouds**: a dense cloud of 4 million points or more gets an
  octree in the background (saved with the project, built once), and the 3D view then
  draws only a point budget's worth of it, the part in front of the camera in most
  detail, loading the rest as you move. The budget (5 million by default) is in
  Settings ▸ Map & 3D. Selection tools still see every point.
- **Streamed LAS/LAZ import**: a LAS or LAZ file too large to hold in memory is read
  in batches straight into its octree, so a 200-million-point survey imports (in a few
  minutes) and displays; LAZ is decoded a run of chunks at a time. Such a cloud is
  marked *streamed*. Build DEM grids it (also as a DTM of its ground class), reading
  the octree only as finely as the cell size needs; Crop copies a box of it into an
  ordinary cloud; Export writes LAS, LAZ, PLY or XYZ node by node. Selection (delete,
  keep only, assign class), an inverted crop, Filter and Classify ground run on it as
  it is, node by node or tile by tile, into a new streamed cloud.
- **3D Tiles with level of detail**: Export ▸ 3D Tiles can write a hierarchy of tiles
  that CesiumJS and other viewers stream in as the camera comes closer (the default from
  1 million points or 250,000 triangles). A point cloud is tiled by its octree, one tile
  per node with colour, classification and intensity, read node by node, so a streamed
  cloud of any size exports; a streamed LAS is placed in the CRS its file names. A mesh
  is split into a quadtree (terrain) or octree (object) of tiles and decimated per
  level, with tile borders kept so neighbours always meet; a textured mesh keeps its
  texture in the finest tiles.
- **Measure in 3D**: Tools ▸ Measure ▸ Measure in 3D measures distance, polylines and
  areas directly in the 3D view, picked on the surface of a mesh or on cloud points.
  Lengths are split into horizontal and height change, areas into surface area and
  footprint, all in metres once the project has a georeference or scale bars.
  Measurements can be saved with the project.
- **DEM of difference**: the volume tool can measure the computed DEM against an
  imported reference DEM, reporting gain, loss and net change inside a polygon
  (Tools ▸ Measure ▸ DEM of difference).
- **Reclassify by hand**: the 3D selection toolbox has an Assign class action, so
  points the ground filter got wrong (or any selection) can be set to a LAS class.
- **Textured meshes**: Tools ▸ Mesh ▸ Texture paints a mesh with the photos
  themselves, as a new mesh with an atlas of JPEG pages. Each triangle takes the photo
  that sees it largest, neighbouring triangles keep to the same photo so seams stay
  few, and tiny charts are merged into their neighbours. Exposure is levelled per photo
  (ignoring samples one photo sees differently) and then across every seam, so the
  two sides meet. A wall hidden behind a tree is still textured from the photo that
  hides least of it, and faces no photo sees can be kept in a flat colour or removed.
  An optional photo-consistency check leaves out what only some photos saw (people,
  cars), and photos scored blurrier by Image quality are used less.
  Crop, Clean and Smooth keep the texture (Clean's weld respects it), Sample to points
  takes its colours from it, and the workflow builder has a Texture Mesh block that can
  decimate first. Masks are respected, lenses
  and film scans are sampled through their own camera model, and the depth pass runs
  on the GPU when one is available. The 3D view shows the texture (Colour by ▸
  Texture), and it exports as GLB (pages embedded), OBJ (a zip with the material
  file and the pages) and 3D Tiles.
- **Installable app that works offline**: websfm can be installed from the browser
  and starts without a connection. A new version asks before reloading, and never
  interrupts a running task. Basemap areas viewed before stay available offline at
  lower detail, and the map says when it is offline instead of looking broken.
- **New app icon**: two cameras triangulating a point. The browser-tab icon has a
  transparent background and follows the browser's light or dark theme.
- **Ground classification and terrain models (DTM)**: Tools ▸ Point Cloud ▸ Classify
  ground labels every point as ground, above ground or low noise (standard LAS
  classes, kept in LAS/LAZ/PLY exports) with a cloth simulation filter. Build DEM ▸
  Points ▸ Ground only then makes a bare-earth DTM, and the new Fill enclosed gaps
  option interpolates the ground under removed buildings.
- **DEM vs reference DEM** in the Quality Report (Evaluate ▸ DEM vs Reference):
  bias, NMAD, RMSE, LE90 and overlap against an imported reference DEM, with a
  difference map and histogram, also in the exported report.
- **DEM and orthophoto symbology** (Products ▸ right-click ▸ Symbology…): colour
  ramp, height range and hillshade for the DEM; brightness, contrast and gamma for
  the orthophoto. Display only, kept across rebuilds.
- **Download from the sidebar**: right-click a point cloud, mesh, DEM or orthophoto
  for its export dialog (aimed at that item), or download a reference raster or
  source image as imported, a polygon layer as GeoJSON, or the match list.
- The **DEM / Orthophoto ribbon tab** offers the same actions for a computed and an
  imported raster: a computed one gains Symbology… and Remove, an imported one
  Download.
- **Orthophotos at the photos' own ground resolution**: no longer capped at 4,096
  pixels — up to about 28,000 pixels square. They are built in blocks and stored as a
  tiled Cloud-Optimized GeoTIFF, and the orthophoto tab and the 2D map draw them at
  full resolution as you zoom in.
- **Fiducial import and export** for film scans (Import / Export ▸ Image Fiducials
  and Camera Fiducials): each image's marks in pixels, and the camera's calibrated
  marks in mm with their slots, focal length and principal point, as CSV that
  imports back.
- **Fisheye and rational lens models**: sensors can use a Kannala–Brandt fisheye (one,
  two or four terms, as COLMAP's `SIMPLE_RADIAL_FISHEYE`, `RADIAL_FISHEYE` and
  `OPENCV_FISHEYE`) or OpenCV's rational model (k1–k6, p1, p2). Fisheye matches are
  verified in the pinhole frame and rays more than 75° off-axis are left out. Bundle
  adjustment fits fisheye cameras in the pixels the lens recorded, so self-calibration
  can refine the lens itself (up to k3) with the focal length and principal point; an
  uncalibrated fisheye (equidistant, all terms zero) reconstructs from EXIF alone. Depth
  maps use a fisheye's field up to 60° off-axis, and Optimize cameras handles fisheye
  models. COLMAP databases import these cameras instead of skipping them, and sensor CSVs read and write k4–k6 and a lens-model column.

### Changed
- **Region box handles**: while the Region toolbox is open, the box has drag handles
  in the 3D view: one per face moves that face, the centre one moves the whole box.
  The number fields follow, and Apply stores it as before.
- **LAZ export keeps every point attribute**: a distance, a PLY scalar or a class
  above 31 is written as an extra-bytes field in LAZ as it already was in LAS, instead
  of being left out. Streamed clouds exported as LAZ keep them too.
- **ICP to a mesh matches the surface**: Align to reference pairs each point with the
  closest point on the mesh's triangles instead of the nearest vertex, so a coarse mesh
  aligns to the cloud's noise level.
- **Project files past 4 GB**: a `.websfm` file is written as ZIP64 when it needs to
  be, so large projects can be saved and reopened whole. Opening a project file no
  longer reads each stored file into memory.
- **Calibration import updates sensors instead of always adding one**: Import ▸
  Calibration shows where each row goes before importing, and lets you change it. A
  row updates the sensor with its label, or the project's only sensor. With an image
  column, rows become sensors for the images they name. An update only sets the values
  the file has. The import also reads a film camera's certificate in one row (focal
  length, pixel pitch, principal point and fiducial marks in mm), and asks whether the
  focal length is in mm or pixels.
- **Image Fiducials import reads one row per image**: files with an x and a y column
  per mark position (`corner_top_left_x`, `midside_left_y`, …) are recognised on drop
  and each mark goes to the slot its columns name.
- **Fiducial imports preview first**: Image and Camera Fiducials open a dialog showing
  what will be imported (matched images, marks replaced, the target sensor) instead of
  applying the file straight away.
- **Changing the project CRS asks first**: the confirmation lists what will be
  reprojected (GCPs, camera positions, footprints) and whether the georeference has to
  be redone. Project Settings shows the CRS name, not just its code.
- **Help boxes stack**: hovering a link inside a pinned help box opens another box on
  top, and hovering a new word replaces them all. Setting labels in the pipeline
  dialogs (Detect, Match, Sparse, Depth maps, Dense, Mesh, DEM, Orthophoto) explain
  themselves on hover, without separate `?` icons. Each box shows the setting's
  current value next to its default. Every setting in these dialogs and in Auto mask
  now has a Guide section.
- **More help**: new Guide pages for masks and for working offline, a note on very
  large scans, and glossary entries for ICP, normals, contours, slope/aspect/hillshade,
  cloud distance, outlier removal, mesh smoothing and decimation, gap filling, COG,
  seamlines, image sharpness and masks, linked from the tool dialogs.
- EPSG codes from imported files, projects, GCPs and poses now resolve from the
  built-in catalog (over 7,000 coordinate systems), so they work offline. epsg.io is
  only asked for codes newer than the catalog.
- Orthophotos built with an earlier version must be rebuilt (the storage format
  changed). The Cloud-Optimized GeoTIFF export is now the stored file itself (always
  DEFLATE). PNG and JPEG exports are full resolution and offered up to 8,192 × 8,192
  pixels. Orthophoto builds follow the memory budget in Settings ▸ Compute.
- Orthophotos are now mosaicked by default: each area comes from the photo looking
  most straight down on it, exposure is balanced between photos, and seams are
  cross-faded. The previous per-pixel "Best match" and "Average" modes remain
  available.

### Performance
- **SfM on big blocks**: bundle adjustment solves its camera system exactly with a sparse
  Cholesky factorisation instead of a capped iterative solve, wherever the block has more
  than about 100 cameras. Registration scans only the image pairs a new camera touches,
  and re-solves of an already converged model stop sooner. Large blocks reconstruct in
  about half the time or less, with the same cameras and accuracy. Start-up on a large
  block with a calibrated lens no longer re-fits every image pair's epipolar geometry up
  front.
- **Outlier filter (statistical)**: about 16× faster on terrain and other surface-like
  clouds. Its neighbour grid was sized from the bounding box's volume, so on a surface
  each point compared against thousands of candidates; the grid now follows the occupancy,
  and the neighbour search is exact (results essentially unchanged).

### Fixed
- Picking a CRS from the search list by clicking it did nothing in Project Settings
  and the import dialogs; the field went back to the old CRS.
- Calibration and camera-position imports no longer assign unrecognised columns by
  their position when the file has a header (a camera-position file's `x_map` became
  omega).
- **GCP import reads files with several coordinate pairs and image marks**: a point
  label column (`gcp_label`, `point_label`) is the name, a bare `x`/`y` beside an image
  column is the pixel position, `x_map`/`y_map` and `*_acc` columns are recognised, and
  lon/lat is preferred with WGS 84 preselected. A file of image marks without
  coordinates adds them to existing points of the same name, or adds markers.
- Dropped files with an `image_file_name` (or `image_id`) column are recognised: a
  camera-position list opens the camera import with lon/lat read as WGS 84, and a
  file with a `gcp_label` / `point_label` column opens the GCP import, instead of the
  "what is this file?" chooser.
- Depth maps of a two-image project (or an image only one neighbour overlaps) came out
  empty: Consistent views now drops to the number of views that image overlaps, and
  the log says so.
- Importing a mask without transparency (JPEG, plain black-and-white PNG) masked the
  whole image. Such files are now read by brightness: black is masked, white is kept.
- Very large scans: Auto mask, mask import and fiducial frame masks no longer try to
  build a canvas at full scan size, which the browser can't hold. Masks for these
  scans are stored at 8,192 px on the long side. Import, Invert and Clear work in the
  viewer; painting says it isn't available yet instead of "editing resumes…" forever.
- Orthophoto: a Max match cost the depth maps' own Minimum NCC already made
  meaningless now shows a warning instead of silently doing nothing.
- The Auto mask ribbon entry described sky/people masking it doesn't do.
- Help boxes opened from inside a dialog could not be clicked ("Read more" and their
  links did nothing).
- Help text could link a word inside another link (e.g. "SIFT" inside "SIFT
  descriptor"); stale help text was brought up to date with recent changes.
- Imported image fiducial observations were ignored by calibration and
  reconstruction until the project was reopened; they now land as detections.
- An orthophoto built at a chosen pixel size lost its coordinate frame, so Find GCPs
  refused it and the model-frame map could not place it.
- An imported orthophoto's tab showed "no data" under the cursor; it now reads the
  pixel's band values.
- Images without a focal length in their metadata (no EXIF) reconstructed on a guessed
  field of view that could be far off, which broke scenes or left most cameras out. The
  focal length is now estimated from the matched image pairs first, and such scenes now
  register nearly all their cameras.
- A camera could be registered in the wrong place and stay there. After the
  reconstruction, each camera is now checked against the matches with its strongest
  partner images; cameras that disagree are taken out and registered again, or left
  out if they still disagree.
- COLMAP database import dropped the k4–k6 terms of `FULL_OPENCV` cameras without a
  warning.
- The same matches could reconstruct slightly differently in different sessions (the
  solver's input order followed random image ids); it now follows image names.

## [0.2.0] — 2026-10-12

### Added
- **Find GCPs** matches the orthophoto to a georeferenced reference coarse to fine.
  It tolerates rotation and a different resolution, finds a small block inside a
  regional reference, and starts from the photos' GPS when the orthophoto is not yet
  georeferenced. Each candidate shows a confidence, a residual and an accuracy taken
  from the reference's pixel size. Candidates are spread over the block, and none is
  added until you tick it.
- **Workflow Builder**: arrange pipeline steps as blocks, choose per step whether to
  reuse or rerun existing results, and save recipes and run history with the project.
- **Tools menus with floating toolboxes**, plus many new tools:
  - point clouds: normals, transform, point-pair alignment, ICP, cloud-to-cloud and
    cloud-to-mesh distance, sections;
  - meshes: clean, smooth, decimate, crop, sample to points, area and volume;
  - DEMs: contours (GeoJSON/DXF), slope, aspect, hillshade, clip to polygon;
  - model: optimize cameras, region of interest, orient model;
  - images: image quality.
- **Measurements** on DEMs, orthophotos and the 2D map: ruler, area, elevation
  profile (CSV export) and cut/fill volume. Measurements are named and saved.
- **Scale bars**: give an object capture real-world units from known distances. New
  "marker" points carry image marks but no surveyed position.
- **Rectangle and lasso selection** in the 3D viewer, to delete or keep points.
- **Gradual selection**: remove weak tie points from the sparse model and re-adjust.
- **Find GCPs**: match photos against a reference orthophoto to propose
  control-point candidates for review.
- **WebGPU feature matching**, with automatic fallback to the CPU.
- **DISK** learned detector, with its own LightGlue matcher.
- Computed DEMs and orthophotos can be shown on the 2D map. Projects without a CRS
  get a top-down map in the model's own frame.
- Orthophotos can be projected onto a DEM, the mesh or a fitted plane, at their own
  resolution.
- One-click suggestion of a projected CRS (UTM or polar stereographic) for
  geotagged projects.
- Image groups (folders) in the sidebar, a per-sensor GNSS antenna offset, and film
  width (mm) as the scale field for film scans.
- Extra point attributes (such as intensity and GPS time) survive import and are
  written to PLY and LAS exports.
- The theme can follow the operating system.

### Changed
- Feature matching is reproducible: the same images now give the same matches in
  every project, where before a few percent of image pairs varied slightly.
- Sharper orthophotos: colour now comes from the original photos at full resolution
  instead of the lower-resolution depth maps.
- Dense clouds are more complete: fusion's matching-cost gate is now a fixed, looser
  default (0.8) instead of one adapted to each dataset, which was discarding real surface.
  This closes the gap to COLMAP with no loss of accuracy.
- Camera positions from EXIF GPS now constrain bundle adjustment automatically.
- WebGPU is used automatically for dense depth maps when the browser supports it.
- SIFT uses RootSIFT descriptors and keeps coarse-scale keypoints first, which gives
  more multi-view tracks. Older projects are converted when matching runs.
- The default matching ratio changed from 0.75 to 0.8.
- Detection and matching settings are shown in the order they run, each with a live
  preview of its effect. A setting that would have no effect is greyed out with the
  reason.
- DEMs and orthophotos cover the dense core of the cloud by default. Choose
  "All points" to cover everything.
- Much larger projects fit in browser memory. Large projects now run dense reconstruction
  at Medium quality where they were refused before, and fusion splits a cloud that does
  not fit in memory at once.
- SuperPoint weights are no longer served by the app because of their
  non-commercial license. You can supply the file yourself.

### Performance
- Feature detection runs more images in parallel: its memory limit now follows the
  machine budget in Settings ▸ Compute instead of a fixed 1 GB.
- Project opening is much faster on large models: keypoints and matches now load on
  demand, and a progress bar names each loading step.
- Bundle adjustment stops once it has converged, and sparse reconstruction is faster.
- Meshing is 7.4× faster end to end, and the solve itself 15× faster.
- The dense cross-view filter runs in parallel and is about 3× faster. Fusion is about 2×
  faster on large sets.
- Saving after a 3D edit writes only the clouds that changed.

### Fixed
- Building a mesh from a large dense cloud (around 17 million points or more) failed
  with "Map maximum size exceeded" after the surface was solved.
- Georeferencing in polar regions was off by metres. Error-free control at 80°S now
  fits to 0.07 mm, and measurements report ground values.
- Heights in 3D Tiles exports were scaled wrongly near the poles.
- GeoTIFF import now honours the tie point and the PixelIsPoint setting. Re-import
  affected rasters to correct them.
- Meshes showed "blob" artefacts. Meshing now also uses your cleaned cloud rather
  than the first dense cloud.
- Oblique drone captures are levelled, so DEMs and orthophotos are no longer tilted.
- Datasets that start with near-stationary bursts now reconstruct fully.
- 16-bit TIFFs had low contrast and gave few keypoints. Large TIFF batches used
  excessive memory.
- Tiled detection created duplicate keypoints, which cost matches.
- Dense clouds: sky could survive the filters, thin tall features collapsed, and very
  large fusions crashed or were wrongly refused.
- Renaming an image detached its GCP marks, poses and footprints.
- COLMAP database export contained no descriptors for saved projects.
- "Failed to create swap file" errors in folder-backed projects.
- Images whose source file disappears during a session are recovered from the
  project copy.
- Some LAS files with 8-bit colour imported black, and some LAZ files failed to load.
- Cancelling GPU matching did not stop the run.

## [0.1.0-beta.1] — 2026-08-10

First public beta.

- Runs entirely in the browser. Projects are stored locally, can be saved and loaded
  as `.websfm` files, or kept in a folder on disk (Chromium browsers).
- SIFT and learned (SuperPoint + LightGlue) features. Pairs can be chosen by GPS
  proximity or capture sequence.
- Incremental structure-from-motion with bundle adjustment, lens self-calibration and
  Brown distortion. Scanned aerial film is supported through fiducial marks.
- Georeferencing from ground control points (with guided marking) or camera
  positions, in any proj4 CRS, including polar projections.
- Dense point clouds (optional WebGPU), screened-Poisson meshes, DEMs and
  orthophotos.
- Reference GeoTIFF DEMs and orthophotos can be imported and shown on the map.
- A Quality Report with an exportable HTML summary.
- Import and export: COLMAP models, PLY, LAS/LAZ, XYZ, GeoTIFF/COG, 3D Tiles,
  `transforms.json`, undistorted images.
- Smart (SAM2) masking, an in-app guide and a glossary.
