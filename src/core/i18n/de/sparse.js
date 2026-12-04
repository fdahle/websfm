// Rekonstruieren ▸ Sparse-Modell (components/modals/pipeline/ReconstructModal.vue).
export default {
  filmGuess: {
    text:
      '{n, plural, one {# Foto sieht} other {# Fotos sehen}} wie gescannter Film aus ({why}), aber ' +
      '{groups, plural, one {sein Sensor ist} other {ihre # Sensoren sind}} nicht auf Film gesetzt: die Brennweite ' +
      'beginnt bei der Schätzung für eine Digitalkamera, viel zu lang für eine Luftbild-Filmkamera. Als Film beginnt ' +
      'sie bei einem 6-Zoll-Objektiv auf 9-Zoll-Film, und die Selbstkalibrierung verfeinert sie.',
    film: 'Als Film behandeln',
    digital: 'Sie sind digital',
  },
  title: 'Sparse-Rekonstruktion',
  titleGcp: 'Mit Passpunkten ausgleichen',
  adjustIntro:
    'Das Sparse-Modell wird neu berechnet, die geeigneten GCPs in der Bündelblockausgleichung. Gelingt das, wird ' +
    'das Modell automatisch in das Projekt-CRS eingepasst.',
  model: 'Modell',
  mode: 'Modus',
  modes: { add: 'Zum Modell hinzufügen', rebuild: 'Neu berechnen' },
  existingCameras: 'Vorhandene Kameras',
  existing: { auto: 'Auto (empfohlen)', fixed: 'Fest', refined: 'Verfeinert' },
  step: {
    register: 'Bilder registrieren',
    ba: 'Bündelblockausgleichung',
    calibration: 'Selbstkalibrierung',
    rollingShutter: 'Rolling Shutter',
    rig: 'Kamera-Rig',
    refraction: 'Atmosphärische Refraktion',
  },
  minMatches: 'Min. Korrespondenzen',
  minMatchesHint: 'Mindestzahl an 3D–2D-Paaren, um eine neue Kamera per PnP zu registrieren.',
  pts: 'Pkt.',
  reprj: 'Rückprojektionsschwelle',
  reprjHint:
    'Inlier-Schwelle für das RANSAC der Kamerapose. Kleiner = strenger. Gemessen in der Detektionsauflösung, ' +
    'daher passt sie sich verkleinerten Bildern an.',
  detectionPx: 'Detektions-px',
  baIterations: 'Iterationen der Bündelblockausgleichung',
  baIterationsHint:
    'Iterationen der Bündelblockausgleichung je Durchgang. 0 überspringt die Ausgleichung – und mit ihr die ' +
    'Selbstkalibrierung.',
  selfCal: 'Selbstkalibrierung',
  selfCalOption: {
    auto: 'Auto (empfohlen)',
    none: 'Aus – Sensortabelle verwenden',
    f: 'Brennweite',
    fcxcy: 'Brennweite + Hauptpunkt',
    fk1: 'Brennweite + radial k1',
    fcxcyk123: 'Brennweite + Hauptpunkt + k1,k2,k3',
    fcxcyk1234: 'Brennweite + Hauptpunkt + k1–k4 (Fisheye)',
  },
  selfCalHint: {
    auto:
      'Je Kameragruppe: eine mit kalibriertem Objektiv behält es; die anderen bestimmen Brennweite + k1, dann k2 / ' +
      'Hauptpunkt / k3 (k4 bei einem vierteiligen Fisheye), soweit ihre eigenen Fotos es erlauben. Feste Häkchen in ' +
      'der Sensortabelle gelten immer. Am besten für Kameras nur mit EXIF und für Filmscans.',
    none: 'Der Sensortabelle unverändert vertrauen; die Bündelblockausgleichung ändert die innere Orientierung nicht.',
    f: 'Eine gemeinsame Brennweite je Sensor bestimmen.',
    fcxcy: 'Brennweite und Hauptpunkt je Sensor bestimmen.',
    fk1: 'Brennweite und den ersten radialen Verzeichnungskoeffizienten bestimmen.',
    fcxcyk123:
      'Brennweite, Hauptpunkt und alle drei radialen Koeffizienten bestimmen (braucht viele gut verteilte Ansichten).',
    fcxcyk1234:
      'Brennweite, Hauptpunkt und alle vier Fisheye-Terme eines Fisheye-Objektivs (k1–k4) bestimmen; bei jedem anderen ' +
      'Objektiv wie k1,k2,k3.',
  },
  rollingShutter: 'Rolling Shutter',
  rollingShutterOption: { off: 'Aus', on: 'Auslesezeit schätzen' },
  rig: 'Multispektral-Rig',
  rigOption: { on: 'Eine Pose je Aufnahme', off: 'Eine Pose je Foto' },
  refraction: 'Atmosphärische Refraktion',
  refractionOption: { on: 'Korrigieren', off: 'Aus' },
  fixedWhileAdding: 'Fest, solange Bilder zum Modell hinzugefügt werden: zum Ändern neu berechnen',
  needsBa: 'Braucht die Bündelblockausgleichung: ihre Iterationen über 0 setzen',
  noRig: 'Kein Multispektral-Rig unter den Bildern',
  cancel: 'Abbrechen',
  run: { gcp: 'Ausgleichen & georeferenzieren', add: 'Bilder hinzufügen', rebuild: 'Rekonstruktion starten' },
}
