// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Die schwebenden Werkzeugfenster über der 3D-Ansicht und den Fotos.
export default {
  scaleBar: {
    title: 'Maßstab',
    stop: 'Markieren beenden',
    marking: '<strong>{name}</strong> markieren: den Punkt in {n, plural, one {# Foto} other {# Fotos}} anklicken.',
    progress: 'Markiert in {done, number} von {n, number}',
    openPhoto: 'Ein Foto aus Bilder in der Seitenleiste öffnen und den Punkt dort anklicken.',
    back: 'Zurück zu den Maßstäben',
    backTitle: 'Maßstab festlegen wieder öffnen; die bisherigen Markierungen bleiben',
    stopShort: 'Beenden',
    stopTitle: 'Markieren verlassen; der Punkt und seine Markierungen bleiben',
  },
  orient: {
    title: 'Modell ausrichten',
    close: 'Das Ausrichten schließen',
    georeferenced:
      'Das Projekt ist georeferenziert: seine Produkte nutzen das CRS, diese Ausrichtung gilt nur für Ausgaben im lokalen System.',
    stale:
      'Die gespeicherte Ausrichtung stammt von einem älteren Modell und gilt erst wieder, wenn sie neu angewandt wird.',
    up: 'Oben',
    pickPlane: '3 Bodenpunkte wählen',
    pickingPlane: 'Bodenpunkt {n, number} von 3 anklicken…',
    fromCameras: 'Aus den Kameras',
    fromCamerasTitle: 'Oben aus den Blickrichtungen der Kameras schätzen (Standard)',
    origin: 'Ursprung',
    pickOrigin: 'Ursprung wählen',
    pickingOrigin: 'Den Ursprung anklicken…',
    centre: 'Modellmitte',
    heading: 'Richtung von X',
    headingLabel: 'Richtung in Grad',
    headingHint: 'Dreht X (und Y) um die Hochachse, gegen den Uhrzeigersinn.',
    apply: 'Anwenden',
    remove: 'Ausrichtung entfernen',
    noneSet: 'Keine Ausrichtung gesetzt',
  },
  region: {
    title: 'Region',
    close: 'Das Region-Werkzeug schließen',
    hint: 'Tiefenkarten, Fusion, Mesh und DEM nutzen nur, was in der Box liegt. Ein farbiges Quadrat in der 3D-Ansicht ziehen, um eine Seite zu verschieben, oder das orange in der Mitte, um die Box zu verschieben.',
    stale: 'Die gespeicherte Box stammt von einem älteren Modell und gilt erst wieder, wenn sie neu angewandt wird.',
    min: 'min',
    max: 'max',
    axisMin: '{axis} min',
    axisMax: '{axis} max',
    fitSparse: 'An Sparse anpassen',
    fitSparseTitle: 'Um die Verknüpfungspunkte (ohne die entferntesten 2 %)',
    fitDense: 'An Dense anpassen',
    fitDenseTitle: 'Um die dichte Punktwolke',
    noDense: 'Zuerst eine dichte Punktwolke erstellen',
    apply: 'Anwenden',
    noSize: 'Die Region braucht auf jeder Achse eine Größe über 0',
    remove: 'Region entfernen',
    noneSet: 'Keine Region gesetzt',
  },
}
