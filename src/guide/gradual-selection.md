---
id: gradual-selection
title: Gradual Selection
summary: Delete the weakest tie points of the sparse model and adjust it again, as Metashape's Gradual Selection.
category: Tools
order: 134
---
**Tools ▸ Model ▾ ▸ Gradual selection…** selects the tie points of the sparse model that
pass a threshold, shows how many, and **Delete selected + refine** deletes them and runs
[bundle adjustment](help:bundle-adjustment) again, held to the same GCPs and camera
positions, as Metashape's *Gradual Selection* does. It replaces the model and retires its
depth maps and georeference; other products are kept, marked
[outdated](help:main-product). Follow it with [Optimize cameras](guide:optimize-cameras)
when the calibration may have been pulled by the points removed. In a
[workflow](guide:workflow-builder) it is the **Gradual Selection** block, typed as
`run gradual threshold=2`; when no point passes the threshold, it leaves the model as it is.

## Criterion
<!-- param: metric  default: Reprojection error -->
**Reprojection error** selects points whose error is above the threshold: mismatches and
points on moving things. **Track length** selects points seen in fewer photos than the
threshold, which fix the cameras weakly. **Maximum triangulation angle** selects points
whose rays meet at less than the threshold, whose depth is poorly fixed.

## Threshold
<!-- param: threshold  default: 3 -->
In pixels, photos or degrees, as the criterion says. Lower the error threshold, or raise
the others, to delete more; the effect line counts the points before you run. Deleting
more than a few percent rarely helps: a model with too few points left adjusts worse, and
the dialog refuses to leave fewer than six.

## For experts
<!-- methods: 411-sparse-cleanup-and-optimize-cameras -->
Tie points are removed by reprojection RMS, track length or maximum ray angle, and the
survivors are re-solved by bundle adjustment with the intrinsics fixed, keeping the
original solve's GCP anchors, camera priors and tie weighting. The edit is refused before
it is applied if it would disconnect the graph or leave a camera under-supported.
