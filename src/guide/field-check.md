---
id: field-check
title: Field Check
summary: Check on site, before you leave, that the photos align and cover the area.
category: Start here
order: 4
---
**Reconstruct ▸ Field Check** aligns the photos quickly and shows where they cover the
area, so a gap in the flight or photos that will not align show while you can still take
more. It runs [offline](guide:offline) once WebSfM has been opened with a connection.
**Run** goes through Image Quality, then detection, matching and the sparse model at
their Low presets, and opens the Quality Report's coverage map when the model is built.
Keypoints, matches or a model that are still valid are kept, so a second check after
more photos only adds them.

The results are quick ones: at the office, run Detect Features, Match Features and Sparse
Model again at your usual settings. **Open in Workflow Builder** puts the same steps in
the [Workflow Builder](guide:workflow-builder), to change a step or add one.

## Image quality
<!-- param: imageQuality  default: On -->
Scores the photos not scored yet for sharpness, flags blurry ones and near-duplicates (a
hovering drone, a burst), and puts the flagged ones in an image group. No photo is
removed: look at the group before you decide to fly again. Turn it off to save the
time on a large block whose photos you trust.
