// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Other ▸ System info (components/modals/app/SystemInfoModal.vue), and the browser's
// features as core/browserSupport.js lists them (also the start warning,
// components/layout/BrowserWarning.vue). The bug-report text stays in English
// (core/systemSummary.js).
export default {
  title: 'System info',
  detecting: 'Detecting…',
  unknown: 'Unknown',
  memoryGb: '{gb, number} GB',
  // {browser} on {os}.
  browserOn: '{browser} on {os}',
  section: { system: 'System', storage: 'Storage', support: 'Browser support' },
  key: {
    browser: 'Browser',
    gpu: 'GPU',
    cores: 'CPU Cores',
    memory: 'Device Memory',
    webgl2: 'WebGL 2',
    webgpu: 'WebGPU',
    simd: 'WASM SIMD',
    opfs: 'OPFS',
    durable: 'Durable',
    used: 'Used',
    quota: 'Quota',
  },
  supported: 'Supported',
  notSupported: 'Not supported',
  available: 'Available',
  notAvailable: 'Not available',
  granted: 'Granted',
  notGranted: 'Not granted',
  yes: 'Yes',
  no: 'No',
  copy: 'Copy for bug report',
  copyTitle:
    'Copy browser, OS, GPU, memory and storage as text, to paste into a bug report. Nothing about your project is included.',
  wait: 'Wait for the checks to finish',
  // The same words as core/browserSupport.js (a unit test holds them equal).
  feature: {
    storage: {
      label: 'Project storage (OPFS)',
      without: 'Projects cannot be saved, so closing the tab loses the work. A private window often blocks storage.',
    },
    webgl2: {
      label: 'WebGL 2',
      without: 'The 3D view and the map cannot draw.',
    },
    webgpu: {
      label: 'WebGPU',
      without: 'Depth maps, matching and the learned matchers run on the CPU, which is slower.',
    },
    threads: {
      label: 'Threads (cross-origin isolation, shared memory, WASM SIMD)',
      without:
        'Bundle adjustment and the learned detectors run on one thread, and a point cloud stops at about 89 million points.',
    },
    deviceMemory: {
      label: 'Device memory reading',
      without:
        'The memory safety limit starts at 2 GB, because the browser does not say how much memory the device has. Raise it on the Compute tab of Other ▸ Settings if the device has more.',
    },
    folderAccess: {
      label: 'Folders on disk',
      without:
        'Projects are kept in browser storage only, not in a folder on your disk; Export project file… keeps a copy.',
    },
    memory64: {
      label: 'WASM Memory64',
      without: 'A very large dense cloud or mesh stops at 4 GB of working memory.',
    },
    savePicker: {
      label: 'Save to a chosen file',
      without: 'Exports larger than about 256 MB are downloaded instead of written where you choose.',
    },
  },
}
