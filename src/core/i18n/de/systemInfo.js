// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Weiteres ▸ Systeminfo, und die Browserfunktionen aus core/browserSupport.js (auch der
// Hinweis beim Start).
export default {
  title: 'Systeminfo',
  detecting: 'Wird ermittelt…',
  unknown: 'Unbekannt',
  memoryGb: '{gb, number} GB',
  browserOn: '{browser} unter {os}',
  section: { system: 'System', storage: 'Speicher', support: 'Browserunterstützung' },
  key: {
    browser: 'Browser',
    gpu: 'GPU',
    cores: 'CPU-Kerne',
    memory: 'Gerätespeicher',
    webgl2: 'WebGL 2',
    webgpu: 'WebGPU',
    simd: 'WASM SIMD',
    opfs: 'OPFS',
    durable: 'Dauerhaft',
    used: 'Belegt',
    quota: 'Kontingent',
  },
  supported: 'Unterstützt',
  notSupported: 'Nicht unterstützt',
  available: 'Verfügbar',
  notAvailable: 'Nicht verfügbar',
  granted: 'Gewährt',
  notGranted: 'Nicht gewährt',
  yes: 'Ja',
  no: 'Nein',
  copy: 'Für Fehlerbericht kopieren',
  copyTitle:
    'Browser, Betriebssystem, GPU, Speicher und Ablage als Text kopieren, zum Einfügen in einen Fehlerbericht. Nichts über Ihr Projekt ist enthalten.',
  wait: 'Warten Sie, bis die Prüfungen fertig sind',
  feature: {
    storage: {
      label: 'Projektspeicher (OPFS)',
      without:
        'Projekte können nicht gespeichert werden, Schließen des Tabs verliert also die Arbeit. Ein privates Fenster blockiert den Speicher oft.',
    },
    webgl2: { label: 'WebGL 2', without: 'Die 3D-Ansicht und die Karte können nicht zeichnen.' },
    webgpu: {
      label: 'WebGPU',
      without: 'Tiefenkarten, Matching und die gelernten Matcher laufen auf der CPU, was langsamer ist.',
    },
    threads: {
      label: 'Threads (Cross-Origin-Isolation, gemeinsamer Speicher, WASM SIMD)',
      without:
        'Bündelausgleichung und die gelernten Detektoren laufen auf einem Thread, und eine Punktwolke endet bei etwa 89 Millionen Punkten.',
    },
    deviceMemory: {
      label: 'Gerätespeicher lesbar',
      without:
        'Die Speicher-Sicherheitsgrenze beginnt bei 2 GB, weil der Browser nicht sagt, wie viel Speicher das Gerät hat. Erhöhen Sie sie auf der Seite Rechnen von Weiteres ▸ Einstellungen, wenn das Gerät mehr hat.',
    },
    folderAccess: {
      label: 'Ordner auf der Festplatte',
      without:
        'Projekte liegen nur im Browserspeicher, nicht in einem Ordner auf Ihrer Festplatte; Projektdatei exportieren… behält eine Kopie.',
    },
    memory64: {
      label: 'WASM Memory64',
      without: 'Eine sehr große dichte Punktwolke oder ein sehr großes Mesh endet bei 4 GB Arbeitsspeicher.',
    },
    savePicker: {
      label: 'In eine gewählte Datei speichern',
      without: 'Exporte über etwa 256 MB werden heruntergeladen, statt dort geschrieben zu werden, wo Sie wählen.',
    },
  },
}
