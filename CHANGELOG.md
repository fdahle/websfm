# Changelog

Notable changes to WebSfM. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- **Keep only the object you click.** Smart Select in the mask editor now has Keep only this (K) beside Mask this (Enter): click an object and everything around it is masked, in one step instead of masking the object and inverting. The masks guide now says when to mask an object's background before alignment and when only before Depth Maps.
- **Photos left out of the sparse model say why.** The Quality Report's Not registered list now names a reason for every photo (too few keypoints, no accepted pairs, in a separate sparse model, matched but not placed) and says what to try for each, taking into account whether the photo is masked. Sparse Model logs how many photos it left out and why when it finishes.
- **A GCP marked in only one photo still holds that photo.** Sparse Model and Adjust with GCPs now use a control point marked in a single photo: its surveyed position pins that photo's ray through the mark, as at the ends of a strip where no second photo sees the point. Georeference still fits only points marked in two or more photos, and the GCP table shows such a point as holding its photo.
- **Atmospheric refraction is corrected for photos taken high above the ground.** Once GCPs or camera positions place the model, Sparse Model removes the bend that thinning air gives each ray, photo by photo, and Depth Maps, Orthophoto, Mesh texture and the undistorted-image export apply the same correction. The bend is worked out per ray against the vertical at the camera, through layers of air that curve with the Earth, so oblique photos are corrected over their whole frame up to the horizon, which a lens model cannot do. It matters for aircraft and film blocks, above all oblique ones; drone photos are left exactly as they were. The log names the photos corrected and how far the correction moved them. Sparse Model ▸ Atmospheric refraction turns it off: on a block whose lens is held to its calibration, removing the refraction can uncover a larger error of the opposite sign, and the block then fits its control worse. The Sparse Model dialog's labels and choices are also in German now.
- **See how many photos cover each patch of ground.** Evaluate ▸ Coverage on an aerial project now maps how many photos see each spot of the ground, as Metashape's image overlap does, and says what share of it one, two, or three and more photos see; **Tie points** switches to the map of where the matches landed. Each cell of the ground, at the height of the tie points around it, is projected into every photo. The map before counted the longest track among a cell's tie points over 64 cells, so a two-photo patch with one point from the next strip showed green, and a patch where matching found nothing showed nothing; two-photo ground is where a dense cloud has one other photo to confirm each depth (see the dense-cloud fix below). The section is also in German now.
- **A height datum for imported camera positions.** Import ▸ Camera Poses now asks what the positions' heights are measured from, as the GCP import does. With GCPs in another datum that converts, Sparse Model then converts the camera heights exactly instead of estimating the offset. The dialog is also in German now.
- **Depth maps of very large photos run in tiles.** A photo too large for one pass of Depth Maps, past the GPU's texture limit or its share of the memory budget, is now computed tile by tile, so satellite and film frames get depth maps at a far larger size than before, up to nearly the full scan when the memory budget allows. The coarse levels still run on the whole photo and each tile is seeded from them, the planar prior still spans plain areas across tile edges, and each source photo is cut to the part that can match the tile; a photo that fits runs exactly as before. The log says when a run uses tiles and why.
- **Check the open issues before you report a problem.** The bug button and Other ▸ Report a problem now open a dialog instead of a new GitHub issue: describe what happened, and it lists the open issues with those that share your words first, so you can add your report to one that is already there or open a new one. You choose what goes in (system info, the log, the project summary) and see the whole report before it is copied or saved as a file; nothing leaves WebSfM until you paste it. Only the list of open issues is loaded from GitHub. A log too long for GitHub keeps its newest lines, and the saved file keeps them all.

### Changed
- **A few large frames refine more of the lens.** Sparse Model's automatic self-calibration now also refines the second and third radial terms on a block of a few large frames, such as a strip of satellite or film frames, when each photo carries many observations. Before, those terms waited for a set number of photos, however much each photo showed, and a short strip kept only the first term. The principal point still waits for enough photos.
- **Close-range projects detect at full resolution.** In an object project, Detect and Match Features now detects SIFT on the whole photo, up to 8,000 px, and raises the keypoint limit with the photo's size up to 40,000, as Metashape's High does; aerial and film projects keep 2,400 px and 10,000 keypoints (Resolution rule ▸ By project type). Close-range cameras come out more accurate, at a few times the detection time. The same raise for every project was measured too and is not the default: on film blocks it took several times as long and the checkpoints got worse.
- **Depth maps take a third less space.** Depth Maps now keeps each pixel's surface normal in a compact form, so a map needs about a third less memory and storage, with the normals the same to well under a hundredth of a degree. Maps saved before still open and fuse as they are.

### Performance
- **Fiducial detection works on several scans at once.** Detect Fiducials now decodes as many full-resolution scans at a time as the memory budget in Settings ▸ Compute allows, one per worker, instead of one large scan at a time on any machine. The marks found are the same; on a machine with memory to spare, a block of large film scans no longer waits for one scan at a time.
- **Large dense clouds fuse faster.** When Build Dense Cloud works in slabs to stay within the memory budget, each slab now looks only at the part of each depth map that can land in it, instead of every pixel of every map; the cloud is exactly the same. On very large frames fused in many slabs this saves much of the fusion time.

### Fixed
- **Switching projects leaves nothing of the last one behind.** An open Region, Orientation or Align by point pairs tool, a selected GCP, GCP editing on the map or a raster and scale-bar marking now end when another project opens, so applying a leftover box or frame can no longer change the new project. Creating a project holds the saves until the old project is cleared, as opening one does, and a project made in a folder is undone cleanly if it cannot be saved.
- **Leaving a project with failed saves asks first.** When some changes of the open project could not be saved, opening, creating, duplicating or moving a project now says so and asks whether to go on, instead of stopping without a word. A project that cannot be deleted stays in the list and says why.
- **One run, one project open at a time.** A second click on a project while it opens, or a run started while another runs, is now refused instead of mixing the two; closing the tab or updating the app waits for a workflow between its stages too.
- **Failures say so.** A model download that fails now shows why, a second feature that needs a model no longer waits forever behind the first one's download, and scoring image quality, building a reflectance map, the video import and the exports close their progress bar unfilled when they fail. An error that no code caught is written to the console, so a bug report holds it.
- **Safer with untrusted files.** A project file whose manifest claims an outsized or overly compressed size is no longer read when it is dropped, a Metashape XML file with odd character references no longer stops the import, and help text shows a setting's value as text.
- **Long sessions hold less memory.** Closing the 3D view frees its measurement, marker and region drawings; a textured mesh removed while its texture decodes, a restyled streamed cloud, a depth preview, a failed map tile export and a failed turntable recording no longer keep their memory; and the map frees its renderer when it is rebuilt.
- **Corrected wording across the app.** Numbers and dates on screen now follow the app's language rather than the computer's; the German text uses one name each for the coordinate system (CRS), the model frame and the sparse model; and several labels and hints that named a removed button, an old step name or the wrong dialog now name the right one. Buttons that open another dialog end in "…" (New project, Continue to adjustment), Detect Features names its detectors as the rest of the app does, and the video import no longer reads "1 cut or lost views" or "Extract  frames".
- **More of WebSfM works from the keyboard.** A dotted glossary term opens its help box when it gets the keyboard focus, as a setting's **?** does; Delete closes the focused tab of the workspace or of the help window; Enter or Space selects a row in the map's Layers panel and sorts the camera pose table by a column; the model download's Choose the file… opens from the keyboard; renaming a saved view puts the cursor in the name; Enter renames a saved raster measurement; and the console's save options close on Escape or a click elsewhere. Screen readers hear the mask tools' names and states and the progress card's title.
- **Shortcuts stay with the dialog in front.** The console's shortcuts no longer toggle the console behind an open dialog. Removing the last point of a measurement on a DEM or orthophoto now takes Delete as well as Backspace, as in the 3D view, and Backspace rejects a detected GCP mark as X and Delete do.
- **Blank or impossible numbers no longer reach a run.** Detect Reseau and Texture Mesh now grey their Run button, with the field named, while a number is blank or out of range; Filter Cloud refuses a height or brightness range whose lower end is above its upper end; Image quality flags nothing until its threshold is valid; a cleared fiducial mark coordinate in the sensor table keeps its value instead of being saved empty; and a number Settings refuses goes back to the stored one instead of staying in the field.
- **Every greyed button says why.** Run in Contours, Orthophoto, Build Mesh and Calibrate Fiducials, and the unavailable Preselect methods in Match Features, now name what is missing; Crop Mesh no longer asks for a dense cloud, and the model download no longer says it is reading a file you have not chosen. Co-register DEM steps a Quadratic tilt down to Plane when the georeference is chosen, which cannot take it.
- **Deleting asks first everywhere.** Deleting a preset from a dialog's Presets menu, removing a workflow template or a scale bar, clearing masks in the Masks dialog and deleting a saved raster measurement now ask, as deleting the same preset in Settings already did. Clear group is greyed when no photo in the group has a mask.
- **Escape closes what is on top, and only that.** A right-click menu now closes on Escape (and on a click anywhere outside it) before anything under it; Escape while a run's progress card is up no longer closes the dialog under it; Escape on the map or a raster tab no longer leaves a 3D tool you cannot see, and it ends marking a scale bar's point from any view. Escape in a dialog with its Presets button focused now closes the dialog.
- **Dialogs ask before throwing away your edits.** Closing the Workflow Builder with an edited recipe not yet applied, Calibrate Fiducials with values typed in, or Settings with a changed satellite source now asks first, so a click beside the dialog no longer loses them.
- **Dialogs that cannot close while they work hide their ×.** Detect Reseau, the model download and the Workflow Builder during a run no longer show a close button that does nothing; Detect Reseau stops its run if it is closed anyway.
- **Help boxes keep the focus over a dialog.** A link in a pinned help box, or the update prompt, can be clicked and tabbed through while a dialog is open, instead of the focus jumping back into the dialog. The start screen now holds the focus and the keyboard shortcuts until a project is open.
- **Processing dialogs remember and warn as they should.** Orthophoto opens on the surface you chose last time while it is still there; a DEM preset keeps its own Fill holes setting; Detect and Match Features shows the warning that images will fail at this size without Show advanced settings; switching LightGlue to Full no longer disables Run through a hidden field; and a warning under the advanced settings no longer counts as a hidden setting. Set Real-World Scale is wide enough for its table again.
- **Measure in 3D and 3D Tiles work on a project with only a mesh.** Both were greyed until a point cloud existed, although they measure and export meshes too.
- **Tools that need a whole dense cloud say so on a streamed one.** Distance to reference, Section, Align by point pairs and Estimate normals are now greyed when the only dense clouds are streamed, with the reason (crop the streamed cloud first), instead of opening with nothing to choose.
- **One 3D tool at a time.** Starting Select, Measure in 3D, Region, Orientation or Align by point pairs now leaves whichever of them was on, so one click no longer selects and picks at once. The Measure in 3D button shows when measuring is on; from another tab it brings the 3D view forward still measuring, and in the 3D view it turns measuring off whatever the tool.
- **Commands for a photo or raster tab say why from the console.** Typed while no photo, DEM, orthophoto or reference raster is in front, they now answer with what to open instead of doing nothing; In Layers on a reference raster that cannot be placed is greyed with the reason, from the ribbon and the console alike.
- **Console output shows while Activity is open.** A command typed while the console shows Activity switches it to All, so its answer is seen.
- **Map and raster tab details.** On the map, a GCP no longer moves under a measuring click, the hover box goes when the pointer leaves the map, the status bar has its own right-click, Copy coordinates keeps six decimals in degrees, and the status bar reads the layer on top in the Layers order. In a DEM or orthophoto tab, a double-click while placing GCPs no longer refits the view, and the pointer is a crosshair. A stale saved measurement gives way to a new one on the next click, and the Saved measurements panel no longer passes clicks and scrolls to the view under it.
- **3D view details.** Finish in Measure in 3D is greyed until there are enough points, the Select toolbox's hint follows the clouds shown, a toolbox's × or controls no longer start a drag, a toolbox stays in reach when the view gets smaller, a double-click on the legend no longer refocuses the view, and a selection stroke cut short by the browser selects nothing.
- **Small list and preview fixes.** A pair's match preview shows the tie points it shares through other photos even with no direct matches, and the Images list no longer overlaps an expanded row's details once footprints exist.
- **Large DEMs draw at full resolution in their tab.** A DEM built in blocks now shows its full-resolution tiles, coloured and hillshaded, when you zoom in; before, they never drew and the tab kept showing the coarser preview. The tiles line up with the preview at every zoom, and Copy coordinate copies the coordinate of the cell under the cursor. The DEM tab's ribbon group is also labelled DEM again.
- **Double-clicking finishes a 3D measurement cleanly.** In Measure in 3D, the double-click that ends a polyline or area no longer adds its last point twice, and a double-click after a distance no longer wipes it.
- **3D selections survive leaving the selection tool.** Turning the selection tool off with points selected on a large dense cloud no longer stops the view from updating; the selection stays for Delete or Keep.
- **The match graph keeps working after a right-click.** A right-click on the graph no longer leaves it dragging a photo or panning with every mouse move, and the geographic layout no longer collapses into one point when it is laid out while the Matches tab is hidden. It also follows camera positions imported after it opened.
- **Colour by Texture no longer locks the Apply button.** Choosing Texture in a mesh's symbology after typing a manual range that was not valid left Apply and OK disabled with nothing on screen to fix.
- **Align by point pairs starts over when you change the clouds.** Changing Move or Onto now clears the points picked on the clouds before, and choosing the Onto cloud as the one to move swaps the two, so a cloud is never aligned onto itself.
- **Console scale bars in US survey feet.** `scalebar add … ftUS` (as the Activity log writes it) now works, in any case.
- **Products ▸ Reflectance map makes a map.** Building a reflectance map from a multispectral camera's photos stopped at its first step, reading the calibration panel, and no map was made. It now reads the panel, maps every band and adds the GeoTIFF to the project.
- **ASCII PLY exports keep map coordinates exact in every program.** A point cloud or mesh in a projected coordinate system exported as ASCII PLY now declares its positions as double precision, as the binary PLY already did. Before, programs that keep the declared precision rounded such coordinates coarsely.
- **PNG and JPEG exports open in place in QGIS.** An orthophoto or hillshade exported as PNG or JPEG now comes with an `.aux.xml` file holding its coordinate system, beside the world file, in place of a `.prj` file. QGIS and other GDAL-based programs read the coordinate system from it; they never read a `.prj` beside an image, so the image came in without one.
- **Imported camera positions survive opening a large project.** Opening a project whose photos carry GPS no longer risks replacing the camera positions imported from a file with the photos' own GPS. On a large project, the positions from the photos could be saved before the imported ones had been read back, and the imported ones were then lost.
- **Masks and depth maps are kept when a project is saved while it opens.** A project saved during its own opening, as happens when a photo's camera group has to be assigned again, now keeps the masks and depth map previews of the photos that had not finished loading. Before, those photos lost them on the next open, although their files were still in project storage.
- **Exports in British National Grid and other grid-shifted systems open in GIS software.** A `.prj` file or a COPC point cloud in a coordinate system whose datum shift uses a grid file, such as OSGB36 / British National Grid or the NAD27 zones, no longer names that grid file. GDAL, and QGIS through it, could not read such a file's coordinate system without the grid installed; now they recognise it by its EPSG code.
- **Extra point fields show in QGIS and PDAL.** A point cloud exported as LAS or LAZ with a field beyond the standard ones, such as a computed distance or classes above 31, is now written as LAS 1.4, so PDAL, and QGIS through it, show the field. Before, the field was in the file, but these programs skipped it.
- **A greyscale orthophoto is imported as an orthophoto.** A one-band 8-bit GeoTIFF that marks its empty area with a nodata value is now recognised as imagery on import, instead of being taken for a DEM. Any 8-bit raster with one or two bands is read as imagery; the kind can still be changed after the import.
- **A COLMAP workspace export holds the photos when asked to.** With Include original source images on, the zip now has every photo in a project opened again, read from project storage. Before, the photos went in only in the session they were added in, and the zip had none afterwards. A photo that cannot be read is now named in the log.
- **Masks made while stepping through photos are all kept.** Moving to the next photo with the arrow keys or Picture ▸ Next while editing masks now saves the photo you leave. Before, only the photo shown when editing ended was saved, an edit still being saved could be lost, and undo or redo on the next photo could bring back the previous photo's mask.
- **Smart Select answers a click made while it is still reading the photo.** A click on a photo just opened now waits until the photo is ready and outlines the object, instead of doing nothing. The toolbar also says when an outline is shown but not yet added, and when one was left behind on the photo you moved away from.
- **A photo with its background removed is no longer called underexposed.** Image quality now leaves a transparent background out of the sharpness and exposure scores, as it does a masked area, instead of counting it as black.
- **Dense clouds no longer run out of memory after Find GCPs.** Build Dense Cloud, Build Mesh and the Orthophoto now count the reference rasters the project has loaded when they plan their memory, so a large reference orthophoto or DEM no longer leaves too little of the browser tab for them. When one part of a dense cloud fails, the other workers stop at once and give their memory back, instead of fusing on while the next step starts.
- **Depth maps keep as much resolution as memory allows.** When the chosen Quality does not fit the memory budget, Depth Maps now works at the largest size that does, and says so in the log, instead of dropping to the next lower Quality. On very large frames that is often far more than half the size.
- **A dense cloud too large for memory still uses every depth-map pixel.** When the cloud at one point per ground sample would not fit the memory budget, Build Dense Cloud now spaces its points wider, up to two ground samples, and still fuses every pixel into them; only past that does it read fewer pixels. Before, it went straight to a quarter or a sixteenth of the pixels, which left gaps across the cloud and threw away most of the depth maps' detail.
- **Coordinate systems with west and south axes are refused instead of mirrored.** The South African Lo zones and S-JTSK in its original Krovak form count their coordinates west and south; WebSfM computed them as east and north, so every coordinate it wrote or read in them was mirrored. The CRS picker now refuses them and names the east-north version where there is one (EPSG:5514 for S-JTSK), and a reference raster in such a CRS stays off the map until it is converted.
- **A depth-map run survives a crashed worker.** When a compute worker crashes during Depth Maps, the run continues by itself on a fresh worker and keeps every map already saved; a second crash ends the run as before. A worker that crashes before its first answer no longer makes the page reload as if a new version had been installed.
- **Find GCPs reaches the edges of the block.** Where the nearest candidate lies well inside the block, the strip of the block beyond it is searched again like a part without control, and named in the summary and the log if it still has none. Before, control a third of the way in counted for the whole side, and the block bent past it, more the farther from the last GCP.
- **Find GCPs with a stable-ground layer no longer leaves a side of the block without control.** Where the layer covers too little of a part of the block for any candidate inside it, that part keeps the candidates outside it, and the log names them for review. Before, a layer that missed a corner of the block left it without control, and the block tilted there.
- **Find GCPs no longer leaves a side of the block without control.** A part of the block where the first search found no candidate is now searched again, with larger tiles and a wider reach around the sparse points, and a part that still has none is named in the summary and the log. Before, which parts of a large block ended with candidates was partly chance, and a side without any let the GCP-held adjustment tilt the block about the rest.
- **Satellite frames keep their film format.** The sensor check now knows the 9 × 18-inch frame of a declassified satellite mapping camera and no longer warns that its scans span an unusual film width.
- **Very large images are detected in tiles instead of failing.** A run started from the console or a workflow now detects an image too large for one SIFT pass in tiles, as the Detect Features dialog would ask, and the log says so.
- **Depth maps of very large photos stay within the GPU's limit.** On the GPU, Depth Maps now holds the working size at the largest image the GPU can take and says so in the log. Before, a High quality on a satellite or film frame could ask for more, fail on the GPU and then run out of memory on the CPU.
- **Very large scans can be detected at more than half their size.** Detect Features at a size between half and the full size of a scan of more than about 200 megapixels now works: the scan is averaged down a strip at a time. Before, every such image failed with an ImageData error, because the full-size scan was drawn whole first.
- **Very large scans are read at the size a step asks for.** Detect Features and Depth Maps now read a scan past the browser's canvas size (a satellite or film frame of tens of thousands of pixels) at the working size they set. Before, they got the next stored level of the scan's pyramid, up to twice that size: a large detection size could stop with a WebAssembly error, and a depth map could pass the memory check and then exceed the GPU's texture limit.
- **A coarser Point density no longer thins the dense cloud twice.** At a Point density step above 1 px, Dense Cloud now looks for a point's neighbours as far apart as the samples are spaced before it removes the point as isolated. Before, it looked only one merge cell away, where a coarser step leaves the neighbours of most real surface points, and it dropped many of them as lone flyers, most at the coarsest step that fusion falls back to when memory is short. At 1 px nothing changes. The Point density help now also says that other dense clouds open in the project count against fusion's memory budget.
- **GCPs and camera positions are placed exactly on large blocks.** Sparse Model and the georeference now move GCPs and camera positions into a frame that is exact on the ellipsoid over the whole block, however large. The frame before was exact only near its centre: it stretched outward with the cube of the distance and placed cameras far from the centre too high. Most of that error was a uniform scale, which the block took up; what was left bent film and satellite blocks tens of kilometres across a little, beyond what GCPs could remove. A drone block does not move measurably.
- **DEMs use the whole dense cloud.** Reconstruct ▸ DEM now reads every point of a large dense cloud when the memory budget holds them, instead of an evenly thinned part of it, so a fine cell size no longer leaves many cells interpolated or empty. The read was held to what fits in one browser buffer and to half the memory budget, and the octree's finest level, which holds most of a cloud, rarely fit; it now comes in parts and may use three quarters of the budget. Where the budget still holds too few points for the chosen cell size, the log warns and says what to change.
- **Survey GCPs keep their full weight beside many loose camera positions or DEM points.** In a bundle adjustment held to several kinds of control, the bound on a far-off residual (Huber) is now set for GCPs, reference-DEM points and camera positions each from its own residuals. Before, one threshold came from the median over all of them: on a domed block with a few precise GCPs next to hundreds of loose GNSS positions or thousands of DEM points, the GCPs, far off at the start, were weighed down as outliers for the whole solve and logged as such. A DEM point's redundancy and reported offset now count the one direction it holds (its height) instead of three.
- **Film scans never get a rolling-shutter readout.** Sparse Model now treats every film scan as a global shutter. Before, a film camera without a fiducial calibration whose scans carried the scanner's file times a few seconds apart could be given a "readout" fitted to them.
- **A rolling-shutter pose no longer moves with the principal point.** A rolling-shutter photo's pose is now the camera's at the middle of the readout, in the bundle adjustment and everywhere the model is used, instead of at the principal row: self-calibration moved that row, and with it the moment the pose stood for, between the solver and the rest of the pipeline (millimetres at drone speeds). Guided matching and the reprojection statistics now also read a portrait photo's readout along its columns, as the bundle adjustment does.
- **Robust GCP triangulation reaches its optimum.** With several marks per GCP, the outlier-resistant fit now judges each step by the Huber loss it descends; it stopped early before, often on its starting point.
- **True orthophotos no longer pull roof colour onto the ground beside it.** Where a depth map has a hole on the edge of a nearer surface (the cross-view filter often empties a roof's or a cliff's silhouette), Orthophoto no longer takes the photo there as seeing the ground: its pixel may show the roof. Another photo fills the cell.
- **Orthophoto overviews have no dark fringe.** The zoomed-out levels of an RGBA orthophoto now average the colour weighted by its transparency, so an edge pixel half over the empty area keeps its colour at half opacity instead of turning grey towards black, level after level.
- **Depth maps of film scans ignore the frame border, and slanted surfaces pass the geometric check.** PatchMatch (CPU and GPU) now rejects a patch whenever any of the four pixels a sample blends is masked (the film frame, fiducials), not only the first; and its geometric pass reads the other photo's depth at the exact point it lands on, as the depth filter already did, instead of at the nearest pixel, which on a steep surface failed the round trip by up to half a pixel times the slope.
- **16-bit TIFFs in Safari.** A 16-bit TIFF is now stretched as in other browsers; Safari decoded it natively, cut to its high byte, so a 12-bit scan came out near black.
- **A damaged project file is refused.** Opening a .websfm file now checks each compressed entry against its stated size and checksum, and a file cut short says so, instead of importing corrupted data or inflating an entry past its stated size. A COLMAP .zip cut short is refused too.
- **Small fixes.** The bundle adjustment's acceptance test reads each observation in its own σ when the solve does (with keypoint-scale weights on); a GeoTIFF past 4 GiB is refused instead of written with wrapped offsets; a GPU depth map holds 16 bytes a pixel less at its readback; a raster import no longer takes a fixed worker; help text links only to web and mail addresses.
- **The subset gate no longer skips side-lap pairs in aerial projects.** In an aerial project, Match Features now tests each pair on twice as large a sample (8 % of each photo's keypoints, at least 400) before it skips the pair, so neighbouring strips that share a few hundred matches are matched in full; object projects keep the sample as it was. Without those pairs the ends of strips could be too weak to register; now such photos register, at little extra matching time and with the checkpoints unchanged. In object projects the larger sample was measured and left out: it let many more pairs through, most of them then rejected, for more matching time and no better cameras. The rescue pass for photos with few pairs keeps its sample (16 %) in both.
- **Photos at the end of a strip register.** Sparse Model now places a photo that has many verified matches to registered photos but too few 3D points to resect against from its relative orientation: from two registered photos whose directions to it cross, or from one when at least three model points it already sees agree on its distance. A placement that triangulates too few new points is undone. On film blocks this places strip-end scans that were left out before, with the checkpoints unchanged. Placing such photos from their GCPs instead was tried and dropped: more photos registered, but the checkpoints grew and the new photos' own GCPs were far off.
- **Fiducial marks are found automatically on raw film scans.** Detect Fiducials with Generic marks now finds the marks itself on scans with a wide film border and a data strip, where it used to take the strip's digits or terrain for a mark: it looks for marks that look the same turned a quarter turn on plain film, then fits every scan of the flight to their common layout and searches each slot again with its mark as the flight shows it. Marks placed or accepted by hand join the flight. Against reference marks on raw scans of several film cameras, two of them not looked at during development, every mark was found within 5 px, most within 1 px, and none was accepted wrong; before, nearly every mark was hundreds of pixels off and most were accepted. Tolerance and Polarity now apply to the other types only.
- **Drone blocks no longer bend while the photos are registered.** Sparse Model now keeps a focal length from the photos' metadata or the sensor table fixed while it registers the photos and refines it with the rest of the lens once the model is complete, and a solve that moves the focal back towards its starting value is no longer refused as a runaway. Before, on a block of nadir photos over flat ground, the focal could drift far from its metadata value while the model was a few dozen photos, the self-calibration guard then refused every solve that moved it back, and the bent model was kept: photos were left out, the cameras came out metres from their RTK positions, and with the RTK positions in the solve the checkpoints were metres off. With the fix every photo of such a block registers and its checkpoints come out at the centimetre level. A guessed focal (no focal in the metadata) is still solved during registration. Debug ▸ Flags ▸ `selfCalHoldMeasuredFocal` turns the hold off.
- **Dense clouds and DEMs cover the ground that only two photos see.** Where only two photos see a spot, Depth Maps and Dense Cloud now keep a depth that the other photo confirms, even when Consistent views asks for two: there is no third photo to ask. Before, an aerial project needed three photos on every point, which on a film block flown at 60 % forward and 20–30 % side overlap left a comb of gaps along every strip, about half the area. Where three or more photos see the ground, nothing changes. Debug ▸ Flags ▸ `filterTwoPhotoStereo` turns it off.
- **Import ▸ Camera Poses, Calibration and GCP File open their dialog again.** In 0.9.0 the note that says what the file is being imported as ("Not right? Import as …") failed as it was drawn, so these three commands did nothing after the file was chosen; a file dropped on the window still worked.
- **RTK heights and GCP heights in different vertical datums no longer bend the model.** When camera positions and GCPs both hold Sparse Model, WebSfM now converts the camera heights into the GCPs' datum when both are declared, and otherwise checks that the two agree: camera heights that sit further from the GCPs' than their noise or a focal error explains are moved onto the GCPs' by the offset between the two, so the GCPs set the heights while the cameras' height differences still hold the block, and the log says so. Before, a drone's ellipsoidal RTK heights against GCPs in a national height system (apart by the geoid undulation, tens of metres) were settled through the focal length with every residual small, which over flat terrain gives a wrong focal and scattered heights. With the check, GCP heights in a national datum give the same checkpoints as both in one datum. The check moves the heights when their median offset exceeds 5 σ Z and 2 % of the height above the GCPs; after the solve, a mean offset above 5 σ Z gets its own warning (datum or antenna offset).
- **Implausible lens decentring is rejected.** The self-calibration guard now measures how far the decentring terms p1, p2 move a photo's corner, with the radial ones, and rejects |p| above 0.01 (real lenses are a few ten-thousandths). Before, it measured the radial terms alone, so decentring that moved a corner by hundreds of pixels passed.
- **EGM2008 heights converted to a few millimetres.** WebSfM now ships EGM2008 at 5′ and reads it bicubically, which follows NGA's full-resolution grid to a few millimetres RMS; the coarser grid shipped before was off by several centimetres RMS and by metres in steep terrain. The download is 5.8 MB instead of 1.6, still cached for offline use. EGM96 is unchanged and still matches PROJ to 5 mm.
- **No more false warning about a flat GCP layout.** Georeference no longer warns that GCPs spanning little height weakly constrain scale and tilt: a similarity needs GCPs off one line, not spread in height, so it fired on most survey sites. It now warns when the GCPs lie close to one line instead, which leaves the roll about that line weak.
- **References cite the published papers.** The glossary, the Quality Report's methods and docs/METHODS.md now cite SuperPoint, LightGlue, ALIKED and Xu & Tao (2019) by the DOI of their published version instead of the arXiv preprint (checked against Crossref).
- **The mesh texture's log line names its settings again.** Build Mesh with a texture, run from an automated workflow, logged "up to undefined pages of undefined px"; it now gives the page count, page size and finest texel scale the texture is made with. The texture itself was not affected.
- **Sensors ▸ Fixed holds the ticked terms.** A focal, principal point or lens coefficient ticked under Fixed in the Sensors table now keeps its value in Sparse Model and Optimize cameras while the other terms and camera groups are solved. Before, the ticks were saved but no solve read them. The bundle adjustment holds a term per camera group; with nothing ticked it solves exactly as before.
- **Self-calibration ▸ Auto decides per camera group.** A camera group with a calibrated lens keeps it while the others self-calibrate, and each group frees k2, the principal point and k3 on its own photos and observations. Before, one calibrated sensor turned self-calibration off for every camera, and a small second camera got k3 because the main one had earned it. A photo whose sensor was removed now shares a calibration with the photos of the same size and focal instead of solving a lens of its own, and a camera with fewer than three photos in the model keeps its lens (its focal is still solved). With one camera group, nothing changes.
- **A quality card in Sparse Model changes only what it is about.** Low, Medium and High now set the bundle-adjustment iterations and the reprojection gate, and leave self-calibration, rolling shutter and the camera rig as you chose them.
- **The rolling-shutter readout is kept only where it helps.** Sparse Model now estimates the readout once with and once without it on the first solve after the track filter, and keeps it only when it lowers the reprojection error by 1 % and stays under 100 ms, a time a sensor can take; the log gives both errors. Before, every photo with a capture time and a neighbour within 8 s got a readout, without a bound: hand-held series, mechanical shutters and global-shutter drones included. Debug ▸ Flags ▸ `rollingShutterMinGain` and `rollingShutterMaxTauS`.
- **One wrong camera position or GCP no longer bends the block.** In every bundle adjustment held to GCPs or camera positions, a residual far beyond the others (more than 3 σ and 3 times the median) now pulls with a bounded force (Huber), and the log names the cameras and counts the GCPs weighed less. An offset every position shares, as a datum or antenna offset, weighs as before. Debug ▸ Flags ▸ `baSolver.controlHuber` (0 turns it off).
- **When the control does not hold the block, Sparse Model says so.** A solve held to camera positions, GCPs or a reference DEM that the safety bound refuses is now named in the closing line and in the Quality Report, with the reprojection error it would have cost and where to look (a wrong GCP or position). Before, only a warning line in the log said it, and the model looked held.
- **Models merged from pieces are held to the control.** When Sparse Model builds a separate piece and merges it, one more solve now holds the whole model, the merged cameras too, to the GCPs and camera positions. Before, a merged piece was only placed by a similarity onto the main model and never met the control in a solve. A refused solve leaves the model as the run made it, with a warning.
- **Depth maps confirm each other across photos of different resolution.** The cross-view depth filter now starts its round trip from the exact point a depth lands on in the other photo, as the geometric pass already did. Before, it started from the centre of the nearest pixel, so a photo with a coarser ground pixel than the reference confirmed only part of a surface even where every depth was right. Oblique and nadir photos, and photos of different cameras, are where this matters.
- **Slanted surfaces in depth maps.** PatchMatch now draws its plane hypotheses over every orientation that faces the camera, weighted towards the photo's viewing direction, in both the CPU and the GPU kernel. Before, it drew them within 35° of the optical axis only, so a façade from a nadir block or a steep roof had no hypothesis near its own plane. Steeply receding surfaces now get far more depths right; surfaces facing the camera are unchanged.
- **Depth range and seeds from the photo's own tie points.** Depth Maps now seeds each photo's depth range and starting depths from the tie points that photo sees, nearest first where two land on one pixel, instead of every tie point in front of it. Before, a point hidden behind a wall widened the range and loosened the planar prior.
- **The same dense cloud whether the depth maps fit in memory or not, and in slabs.** With Point position Mean (the aerial default), the in-memory and the streamed fusion now compare the views in one order, so they fuse the same points; and a point moved across a slab boundary by the mean is no longer lost when the cloud is built in slabs. Before, the two paths could differ by a few points, and a cloud built in slabs lost some at the boundaries.
- **Undistorted photos mark what lies off the photo.** A photo undistorted for depth maps now marks the corners that sample outside it, for every lens, as a fisheye already did, so matching never reads the edge fill as texture.
- **One GPU error no longer puts a whole depth-map run on the CPU.** A map that fails on the GPU is computed again on the CPU and the next map tries the GPU again; only two failures in a row keep the rest on the CPU, where Full is many times slower.
- **A CRS that needs a grid-shift file works, or is refused, instead of turning into NaN.** Choosing a CRS now checks that it transforms, and one whose datum shift needs a grid file WebSfM does not have goes through the EPSG Helmert transformation for its datum instead (British National Grid, DHDN Gauss-Krüger, NAD27, NZGD49, AGD84: good to a few metres, and the picker says so), or is refused with what to choose instead where EPSG gives none (Corrêgo Alegre). Before, every coordinate in it became NaN: photo positions vanished without a word, imported GCPs and poses were stored as NaN and logged as imported. GCP and pose imports now leave out a row that does not transform, and say how many.
- **No georeference in a CRS that is not conformal.** Georeference now refuses Web Mercator, Albers, Lambert azimuthal equal-area and other non-conformal CRSs with a message to choose a conformal one such as UTM, and Sparse Model leaves the GCPs and camera positions out in them with a warning. Before, it averaged the east and north scale, which differ by 0.2–0.7 % in Web Mercator and about 2 % in an Albers.
- **Heights in feet stay in feet.** In a project whose CRS is in feet or US survey feet, imported GCP and pose heights, Convert heights and heights read off a reference DEM are now in the CRS's unit, as X and Y are, and the GCP and camera-pose imports ask for the file's height unit when it is not the CRS's. Before, they stayed in metres beside feet coordinates.
- **Pose files with yaw, pitch and roll.** Import ▸ Camera Poses now reads yaw/pitch/roll columns as a drone gimbal's (pitch −90 = straight down) and turns them into omega, phi and kappa, as the photos' own gimbal angles are. Before, they became omega, phi and kappa as they were, so a nadir photo imported looking at the horizon. A file whose pitch sits near 0 (an aircraft's attitude, Metashape's yaw-pitch-roll) is not read as angles, and the dialog says why. **Angles from** says whether the file's kappa (or yaw) is against grid north or true north; true north is turned into the grid by the meridian convergence at each camera, as the photos' own EXIF angles are.
- **Workflows run what their blocks show.** A preset chosen in a Workflow block now writes its values into the block, and a value set by hand wins over it; Match Features ▸ Replace existing matches is honoured; Build DEM and Orthophoto blocks build in the project CRS on a georeferenced project (Frame Auto) and keep the dialog's Size by; and a blank or out-of-range number stops the run before it starts. Before, High showed 30 iterations and ran 60, every match was replaced, a workflow DEM landed in the local frame, and a blank Bundle adjustment iterations skipped bundle adjustment.
- **Optimize cameras and Gradual selection keep the DEM hold and the camera rig.** A model Sparse Model held to a reference DEM is held to it again in these re-solves (the model now keeps what it was held to), and a multispectral camera's photos keep sharing one pose per capture; Add to the model with Existing cameras ▸ Refined does the same. Before, these re-solves held the model to the GCPs and camera positions only, which lifted a DEM-held block back onto the GPS heights and let the band photos drift apart. Sparse Model ▸ Rebuild also says now that depth maps and the georeference are retired.
- **Film frame positions one pixel truer.** A fiducial placed from the film frame (no mark to match) now sits on the frame's right and bottom edges rather than one coarse pixel inside them.
- **CRS files for every EPSG code.** `.prj` sidecars and COPC files now carry the EPSG catalog's WKT for any CRS, not only WGS 84 and its UTM zones; a polar stereographic DEM's `.prj` said `EPSG:3031` instead.
- **A DEM's GeoTIFF names its height datum.** Exported and stored DEMs now tag their vertical datum (ellipsoidal, EGM96, EGM2008) and height unit, so they import again with the datum instead of as unknown.
- **GCP and camera residuals are ground distances.** The GCP table, the pose residuals and the accuracy class figures now take the map grid's scale factor out of the horizontal residuals and of the declared accuracy, and a σ entered in metres is put in grid units with it. The difference is 0.04 % at a UTM zone's edge and 2–3 % far from a polar stereographic projection's centre.
- **Lens models from transforms.json and OpenMVG.** Import ▸ SfM project now reads nerfstudio's OPENCV and OPENCV_FISHEYE lenses and OpenMVG's radial, Brown and fisheye intrinsics; an NVM file's radial term, which has no exact WebSfM lens, gets a warning. Before, all three were imported as pinhole cameras without a word.
- **Imports name their datum shift.** A GCP or pose import from another CRS now logs whether it went through a Helmert shift, the same datum, or no shift at all (two realisations of one datum, as GDA94 and GDA2020, are not shifted), the last as a warning.
- **GCP residuals as CSV.** Control & Markers ▸ Residuals CSV saves every control point and checkpoint with its position, declared σ, ΔX, ΔY, ΔZ (on the ground), image RMS, normalized and leave-one-out residuals, and the CRS, height datum and grid scale factor in its header.
- **The Quality Report's GCP table in full.** It now gives ΔX, ΔY and ΔZ, each point's image RMS over its photos, the CRS, the height datum and the grid scale factor, and its overview names its figures in plain words (Reprojection error, median (photo px); Separate groups of matched photos; Lens correction fit; Focal length change from the camera table).
- **Orientation priors in the solve's own axes.** Imported and EXIF omega, phi and kappa are now turned into the survey frame's axes at its origin before they hold the solve, as the export turns them back; across a large block that is tenths of a degree.
- **RTK photos without a fixed solution weigh as what they are.** A DJI photo whose RTK epoch was float or single (`RtkFlag` 34 or 16) now has a position accuracy of at least 0.3 m or 2 m horizontally (0.5 m or 4 m vertically), with a log line counting them. Before, its centimetre `RtkStd*` weighted it, and counted it survey grade, as a fixed one.
- **3D Tiles on the globe where they belong.** A georeferenced 3D Tiles export now converts its heights to ellipsoidal (from EGM96 or EGM2008, as the georeference declares them) and lowers each point by the earth's curvature that the tileset's one transform leaves out. Before, a tileset with geoid heights sat tens of metres off in a globe viewer, and its edges 2 m too high at 5 km from its centre.
- **Portrait photos with an EXIF rotation.** WebSfM decodes a photo turned by its EXIF orientation, and now turns with it the drone gimbal's angles, the sensor width the focal is worked out from, and the direction a rolling shutter reads (the sensor's rows are a portrait photo's columns). The COLMAP and Metashape exports warn about such photos, which a tool reading the original files unrotated will not match, and a COLMAP import that solved them unrotated says so.
- **Preferences in a private window.** Every preference WebSfM keeps in the browser is now read and written so that blocked or full browser storage cannot stop the app from starting or a setting from changing (it then lasts the session).
- **A run of photos no longer registers onto the wrong facade.** Sparse Model now lets a photo with few links to the model wait while better-linked photos join, and tries it once it is the best one left, so a weak first pose no longer pulls the photos after it out of place. On a close-range scene with many keypoints per photo, a run of photos had been placed on the wrong facade; with the wait every photo registers in place.
- **Very large dense clouds export.** Export ▸ Point cloud as LAS or LAZ now writes a dense cloud too large to copy at once (over about 1 GB of points) from its octree, node by node, in the project's CRS, where it used to fail with "Export failed: … ArrayBuffer size exceeds the supported range". An export right after Dense Cloud waits for the octree the app builds in the background, rather than failing before it is there.
- **A save that fails says so.** When project storage refuses a write that WebSfM used to drop silently (a depth map, the project's CRS definition, camera positions or footprints moved to a new CRS, a raster's pixels, the matching checkpoint, the log), the console now shows a warning naming what was not saved and why. The checkpoint and the log warn once, not on every attempt.
- **Small import and export fixes.** A LAS or LAZ file keeps saying whether its GPS times are standard or week time when exported again; a GCP or pose import with latitudes beyond ±90° says when the longitude and latitude columns look swapped and leaves impossible rows out; scale bars take inches, feet and US survey feet (the console offered feet and inches already, and read them as metres).
- **Continue a stopped run with today's memory budget.** A depth-map, matching or detection run continued after a closed tab now uses the memory budget and GPU choice set now, so a run stopped for want of memory can continue under a lower one. Match Features also keeps its pairing strategy and matcher with the last run's settings, and Sparse Model its Existing cameras.
- **Tool dialogs refuse blank numbers.** Filter Cloud, Clean Mesh, Transform, Reduce Overlap, Footprints from poses, Auto Mask, Export and Split Panoramic Strips keep Run disabled, and say which field, while a number is blank or out of range; a blank no longer reaches the run as NaN.
- **Contours, Terrain and Clip raster show their progress and can be cancelled**, and keep other runs from starting while they work; Co-register DEM shows it is busy, and a project switch while it loads no longer puts its result into the project opened since.
- **Smaller fixes in the interface.** A run that failed no longer ends on a full progress bar; the Workflow Builder asks before deleting a workflow or a block; "Don't show this again" on the browser warning hides the gaps it listed, and a new one shows again; the ribbon's tabs are announced as tabs to a screen reader; Split Panoramic Strips lays out its settings as numbered steps like the other processing dialogs.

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
