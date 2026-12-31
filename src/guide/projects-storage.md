---
id: projects-storage
title: Projects & Storage
summary: Understand autosave, browser storage, folder-backed projects, storage running full, duplicating a project, and portable .websfm project files.
category: Start here
order: 2
---
WebSfM saves projects on your computer as you work; there is no upload or account, so
projects work offline (see [Working Offline](guide:offline)). Imported images are
copied into the project, so moving the originals later changes nothing. There is nothing to save by
hand: [Ctrl+S](key:app.save) only waits for the last change to be written and says so.

The project list shows under each name where the project is kept (a folder or browser
icon), its CRS, its size and when it was edited. Beside it is a small picture of the 3D
view, taken when a run finishes with the 3D view in front and when the list opens, and
under the name the town the photos were taken near, from their GPS positions and a
table of towns that ships with WebSfM, so nothing is looked up online. **Project
settings ▸ Where it is saved** has the buttons to move or export it.

When WebSfM starts, it opens the project you had open last, with its open tabs: photos,
GCPs, DEMs, orthophotos and reference rasters. Each project keeps its own tabs, so
switching back to one brings them back too. A project that did not finish opening the
last time (the tab crashed while it loaded) is not opened again; the list shows instead.
Turn this off in **Settings ▸ General ▸ On start** to see the list every time.

## In this browser
The default is the browser's private storage: fast and needs no file handling, but tied
to this browser profile and site. Clearing site data or switching browsers loses it, so
export a project file of work you can't afford to lose. When the browser hasn't agreed
to keep the storage, the list's foot says so; **Ask the browser to keep it** asks again.

## In a folder
On Chrome, Edge and other Chromium browsers, a project can live in a normal folder on
your disk. Don't rename, move or edit its files while it is open. The photos are in its
`images` folder under internal ids; `images/index.csv` lists which is which. Control
points, poses, scale bars and the other small documents are in `data`, the model in
`reconstruction`, and what WebSfM keeps for itself (the log, last dialog settings) in
`internal`. The browser
may ask you to reconnect the folder after a restart. **Move to folder…** and **Move to
browser storage** move a project between the two. When photos you add bring a project in
browser storage to 3 GB of photos or more, WebSfM asks once whether to move it to a
folder first, since its depth maps and products will take several times that.

## Duplicate a project
**Duplicate** in the project list's **⋯** menu copies a project, to try other settings
while keeping the original. A folder project is copied into another folder you choose.
The copy is independent and needs as much room as the original.

## When browser storage is full
When a save is refused for lack of space, WebSfM offers to move the project to a folder
on your disk, where the unsaved work and any running step continue. **Not now** leaves a
card at the lower left with the number of unsaved changes and **Move to folder…**; where
folders aren't possible, free space (delete a project, or clear derived data in
**Project settings**) and **Retry saving**. **Dismiss** drops the unsaved changes.

Before Detect Features, Depth Maps, Dense Model, DEM or Orthophoto starts, WebSfM
estimates what the step will write. When that is more than the browser reports free, it
asks first: **Choose a folder…** moves the project and runs the step there, **Run
anyway** starts it in the browser, **Cancel** leaves it. The estimate leans high, and
Chrome reports only part of the disk as free, so the question comes only when space is
really short.

## Check the project's files
**Other ▸ Project Settings ▸ Project storage ▸ Check files** looks for two things, and
changes nothing by itself:

- **Files that are missing or cut short**, after a disk or sync problem. Each says what to
  do: import the photo again, or run the step that makes the result again. Incomplete depth
  maps have a **Take out** button, so that Depth Maps makes them again.
- **Files nothing uses any more**, left from removed photos, replaced results or a run that
  did not finish. **Remove** deletes them to win back space; the project stays as it is.

Files changed in the last few minutes are left alone. Run it when a project fails to open a
result, or when it takes more room than it should.

## Restore something you deleted or changed
Deleted a GCP by mistake, or cleared the measurements? WebSfM makes a backup by itself of
what you enter by hand before you change it: GCPs, scale bars, sensors, camera positions,
measurements, vector layers and workflows. **Other ▸ Project Settings ▸ Restore a backup…**
lists them by kind, and each says what restoring it does, such as *brings back 3*.

**Restore** replaces that one list and loads the project again; everything else stays as it
is. What you had is backed up first, so you can switch back. A backup is made when you start
editing again after a few minutes and before a list is cleared, and the last 20 of each are
kept.

Photos, models and products are not in these backups, and the backups stay in this browser
or folder. To back up the whole project, use **Other ▸ Export Project**.

## Other tabs
A project can be open in one tab at a time. The project list of another tab marks it
**open in another tab**. To open it there, close it in the first tab, then choose **Try
again**. A project renamed, moved or deleted in one tab shows so in the others' lists, with
a notice.

## Export project file
**Other ▸ Export Project** writes the whole project (images, features, matches, model,
clouds, meshes, control, measurements, settings) into one `.websfm` file, a copy to keep
or open elsewhere. **Include depth maps, DEMs, orthophotos and image previews** makes it
much larger; left out, those have to be built again. Files over 4 GB use ZIP64. In
Firefox and Safari the file is built in memory first, so save large projects without
derived data there. You can save while a step runs; if a file changes mid-save, the save
stops and says so.

## Open and switch projects
Opening a `.websfm` file (**Open existing ▸ Project file…**, or drop it on the window)
unpacks it into a new project, in this browser or in a folder. Features and matches are
read from storage when needed, so the first overlay after opening may take a moment.
A project from an older version is upgraded when opened (the console says how) and then
no longer opens in older versions; one from a newer version needs a page reload.

## Notes
Right-click a photo, a GCP or a product and choose **Note…** to write down what the next
person should know: a GCP that was moved, the light, a camera setting, why a photo was
left out. A ✎ beside the name shows the note on hover. Notes are saved with the project
and in the project file; clear the text to remove one. In the console it is `image note`,
`gcp note` or `product note`, with the name and the text in quotes.

## Your settings on another computer
Settings are kept in the browser, not in a project. **Settings ▸ Storage ▸ Export** saves
your preferences, dialog presets and workflow templates to `websfm-settings.json`;
**Import…** on the other browser or computer reads it back and reloads. The memory limit,
the number of workers and the GPU switch stay behind, as they belong to the computer.
**Reset all settings** puts every setting back to its default; projects, presets and
templates are kept.

## When the tab closes during a run
Detect Features, Match Features and Build Depth Maps save as they go. If the tab closes
mid-run, reopening the project offers **Continue**, which does only the missing work
with the original settings, or **Discard**. A cancelled run is offered the same way.

## File name
Exports go to the browser's downloads folder; large point cloud and mesh exports in
Chrome and Edge ask where to save first. Each export dialog has an optional **File
name**; left empty, the file is named after the project and its contents. Sidecar files
(.wld, .prj, .aux.xml) take the same name.

## Safe backup routine
At milestones, export a project file and copy it outside the browser; back up a folder
project as a whole, closed. Keep the quality report beside the final products.
