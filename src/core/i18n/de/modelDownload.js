// Die Abfrage zum Herunterladen von Modellgewichten.
export default {
  title: 'Modelldateien herunterladen',
  mbWhole: '{v, number, ::.} MB',
  mbOne: '{v, number, ::.0} MB',
  intro:
    'Diese Funktion führt ein gelerntes neuronales Netz in Ihrem Browser aus. Die Modellgewichte werden ' +
    '{download, select, yes {heruntergeladen ({size}) und } other {}}einmalig lokal zwischengespeichert — keine Bilder verlassen Ihren Rechner.',
  license: 'Lizenz:',
  received: '✓ Datei erhalten',
  byo: 'Diese Gewichte stehen unter einer nicht kommerziellen Lizenz, daher liefert WebSfM sie nicht mit. Wenn Ihre Nutzung darunter fällt, laden Sie die Datei selbst — einmal je Browser:',
  stepDownload: '<link>{file} herunterladen</link>, beim Herausgeber.',
  choose: 'Datei wählen…',
  orDrop: 'oder hier ablegen.',
  progress: 'Wird heruntergeladen… {v, number, ::percent}',
  download: 'Herunterladen ({size})',
  needsFile: 'Zuerst oben die Datei angeben',
  waiting: 'Warte auf die Datei…',
  waitingTitle:
    'Oben die Datei wählen (oder auf ihre Zeile ziehen): der Dialog geht von selbst weiter, sobald sie gelesen ist',
  downloading: 'Wird heruntergeladen…',
  downloadingTitle: 'Das Modell wird heruntergeladen',
}
