---
id: circular-error
title: Circular and Linear Error (CE90, LE90)
aliases: CE90, LE90, CE95, LE95, circular error, linear error
summary: The horizontal radius and the height error that hold 90 % (or 95 %) of a product's errors.
---
**CE90** is the radius of the circle that holds 90 % of the horizontal errors, **LE90** the
height error that holds 90 % of the vertical ones; CE95 and LE95 hold 95 %, the figures
the NSSDA reports. They say the same as an RMSE in a form many contracts and mapping
agencies use: "90 % of points within 12 cm".

The Quality Report gives them two ways. **From the RMSE**, assuming unbiased, normally
distributed errors: LE90 is 1.645 × RMSE_V, and CE90 the radius that holds 90 % for the
east and north RMSE as they are (2.146 × the RMSE of one axis when both are equal). And
**observed**: the 90th percentile of the residuals themselves, which assumes nothing but
needs many points to settle. When the two disagree a lot, the errors are not normal: a
shift left in the block or a few blunders.

They come from the checkpoints, with their survey accuracy counted in as for the
[accuracy class](help:accuracy-class). Without checkpoints, from at least four GCPs, each
predicted by the georeference fitted without it: a test at points the fit did not use,
though less independent than a checkpoint, since they still shaped the model.
