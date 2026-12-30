// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// New Project (components/modals/project/NewProjectModal.vue).
export default {
  title: 'New Project',
  name: 'Project name',
  defaultName: 'My Project',
  sceneType: 'Scene type',
  aerial: {
    name: 'Aerial survey',
    desc: 'Drone or aerial imagery with GPS coordinates, geo-referenced output',
  },
  object: {
    name: 'Object capture',
    desc: 'Objects or scenes without GPS — scale set manually',
  },
  storage: 'Where to keep the files',
  browser: {
    name: 'In this browser',
    desc: 'Private browser storage. Nothing to manage — save a <code>.websfm</code> file when you want a copy.',
  },
  folder: {
    name: 'In a folder…',
    chosen: 'Chosen: <code>{name}</code>',
    desc: 'A folder on this computer, so the project lives with your other files.',
    needs: 'Needs {browsers}',
    needsSentence: 'Needs {browsers}.',
    chooseFirst: 'Choose a folder first.',
  },
  crs: {
    label: 'Coordinate system',
    objectReason: 'An object capture has no coordinate system: its scale comes from scale bars',
    objectHint: 'Object-capture projects have no coordinate system — scale is set manually.',
    hint: 'Working CRS for the map, GCPs and cameras. You can change it later in Project Settings.',
  },
  example: {
    open: 'New here? Open the example project',
    tip: '{count, number} drone photos by {credit} ({license}) and a step-by-step walkthrough, {size} download',
  },
  create: 'Create project',
  nameFirst: 'Enter a project name first',
}
