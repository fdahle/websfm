// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Project Settings (components/modals/project/ProjectSettingsModal.vue).
export default {
  title: 'Project Settings',
  project: 'Project',
  name: 'Name',
  capture: {
    label: 'Capture type',
    aerial: 'Aerial survey',
    object: 'Object capture',
    desc: 'Sets the defaults that depend on it: the detection resolution, Min consistent views of the depth maps and the dense cloud’s Point position. An aerial survey also has a coordinate system, the map and the GCP tools. What is made already is kept.',
    busy: 'Wait for the run to finish',
  },
  createdWith: 'Created with',
  version: 'WebSfM v{version}',
  unknown: 'Unknown',
  currentApp: 'Current app',
  saved: {
    title: 'Where it is saved',
    location: 'Location',
    thisBrowser: 'This browser',
    locationFolder: 'Folder “{name}”',
    locationFolderUnnamed: 'A folder on your disk',
    lastExported: 'Last exported',
    never: 'Never',
    folder:
      'WebSfM saves into this folder on your disk as you work. The folder is the project: back it up as a whole, while the project is closed.',
    browser:
      'WebSfM saves into this browser’s private storage as you work. It belongs to this browser profile: clearing the site’s data deletes it.',
    canMove: 'Move it to a folder to keep it on your disk.',
    otherBrowsers: '{browsers} can keep it in a folder on your disk instead.',
    moveToFolder: 'Move to folder…',
    moveToBrowser: 'Move to browser storage',
    exportFile: 'Export project file…',
  },
  crs: {
    title: 'Coordinate system',
    desc: 'Working CRS for maps, GCPs, footprints and camera positions. Changing it reprojects the spatial data the project has.',
  },
  history:
    'Deleted or changed something by mistake? WebSfM backs up GCPs, scale bars, sensors, camera positions, measurements, vector layers and workflows before you change them.',
  storage: {
    title: 'Project storage',
    desc: 'Files of this project only.',
    calculating: 'Calculating…',
    none: 'No stored project files found.',
    section: {
      images: 'Source images',
      imagesDerived: 'Image previews & transcodes',
      keypoints: 'Keypoints',
      matches: 'Matches',
      depthmaps: 'Depth maps',
      products: 'DEM & orthophoto products',
      project: 'Project metadata',
      reconstruction: 'Models, clouds & meshes',
      descriptors: 'Descriptors',
      keypointColours: 'Keypoint colours',
      masks: 'Masks',
      data: 'GCPs, camera positions & other edits',
      internal: 'Log, automatic backups & dialog settings',
    },
    recomputable: 'Recomputable data',
    recomputableDesc: 'Image transcodes, depth maps, DEMs and orthophotos.',
    clear: 'Clear {size}',
    clearing: 'Clearing…',
    measuring: 'Still measuring the storage',
    nothing: 'Nothing to clear',
    confirmTitle: 'Clear derived data?',
    confirmMessage:
      'Clear {size} of derived data? Depth maps and raster products will need to be computed again; the source data and reconstructions are kept.',
    confirmLabel: 'Clear',
    measureFailed: 'Reading the project storage failed: {error}',
    clearFailed: 'Clearing the derived data failed: {error}',
  },
}
