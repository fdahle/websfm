---
id: a-posteriori-precision
title: A Posteriori Precision
aliases: a posteriori precision, variance factor, variance component, variance components, sigma naught, data snooping, control check
summary: How precise the cameras and tie points of a controlled solve are by its own residuals, and the test that finds a wrong camera position or GCP.
refs: baarda1968, forstner1979, takahashi1973, lin2011
---
After a [bundle adjustment](help:bundle-adjustment) held by camera positions, GCPs or a
[reference DEM](help:reference-dem-hold), WebSfM works out how precise its result is:
the σ of each camera's position and orientation and of each tie point, horizontally
and vertically. They come from the inverse of the solve's normal equations at the
solution, scaled by the **variance factor σ0²**: how large the residuals are against
the accuracies the observations were given. σ0 near 1 means they were given right.

σ0 is also worked out for each kind of observation (tie points, GCP marks, GCP
coordinates, camera positions): a **variance component**. Camera positions with σ0 3
are three times less accurate than declared; give them their real accuracy and the
solve weighs them right.

The **control check** tests each camera position and GCP against where the rest of the
solve puts it, without it ([data snooping](help:normalized-residual)). One the others
place well outside its accuracy is most likely a wrong value: a typing error, a GNSS
jump, a mark on the wrong target. When many fail together the declared accuracies are
too small for them all, which is taken out first, so only those that stand out fail.
Failing camera positions are left out and the solve is run again. Failing GCPs are
named and kept; check their coordinates and marks. A position or GCP that only one
photo sees is checked only across its ray, and one nothing else checks is not tested.
On a model too large to invert, the σ are not given and each item is tested against the
rest of the block held as it is: a test that can miss a borderline error but does not
fail a right value.

The precision says how well the photos and the control fit together, not how accurate
the result is: a shared error (a datum, an antenna offset, the focal length over a flat
block) moves everything alike and leaves σ0 small. The real error can be several times
larger than these σ, because a bend of the whole block does not show in them.
Checkpoints measure accuracy.
