---
id: film-fiducials
title: Film Scans & Fiducials
summary: Detect the fiducial marks on scanned aerial film and calibrate them so each scan gets a correct camera frame.
category: Reconstruction pipeline
order: 15
---
A scanned negative has no fixed link between scan pixels and the camera: scan
resolution, film position and shrinkage are unknown. [Fiducial marks](help:fiducial-marks)
recover it in two steps: **detect** finds the marks in each scan, **calibrate** says
which mark each is and where it sits in millimetres. Give the images a sensor of kind
**Film** first; both commands are under **Tools ▸ Images**.

## Film width and scan pitch
The sensor table converts the focal length to pixels with **format (mm)**, the frame
width from the calibration certificate (230 mm for a 9-inch mapping camera), or with a
**px size** (scan pitch) when no format is set. A pitch that implies a non-standard
film width is outlined in amber, with a **Set to 230 mm?** suggestion; accept it only
when the scan is cropped to the frame. Once fiducials are calibrated, each scan's pitch
is measured from its marks instead.

## Detect fiducials
**Detect Fiducials** searches every scan of the sensor. Choose the mark type and the
positions the camera uses (corners, sides or both); **Generate background masks** masks
the scanner background outside the film frame ([masks](guide:masks)). Each scan is read
at full resolution, as many at once as the memory budget (Settings ▸ Compute) allows.

With **Generic** marks the detection is automatic. Each scan is searched for marks that
look the same turned a quarter turn (dots, crosses, rings) on plain film, and opposite
marks must share a centre. Then the flight decides: every scan is fitted to the common
layout, each mark is learned from the scans themselves and searched again, so a faint
or dusty mark is still found. A mark not found where the layout puts it goes to review.
Marks you placed or accepted by hand join the flight, so marking one scan helps a flight
the search can't place on its own. Use whole flights, one camera per sensor.

The other types use a **Tolerance** (lower is stricter) and, under Advanced, a
**Polarity** (dark or light marks); their hits must be symmetric about the frame centre
and, with four or more scans, agree with the rest of the flight.

**Import ▸ Image Fiducials** reads marks measured elsewhere, one row per mark or one
row per image with a column pair per position, and previews where each goes before
importing. Positions are read as the viewer and Metashape give them: the scan's top-left
corner is (0, 0), so the first pixel's centre is (0.5, 0.5). From a tool that puts the
first pixel's centre at (0, 0), such as OpenCV, add 0.5 to both.

## Detection type
<!-- param: family  default: Generic -->
The shape of the marks. **Generic** finds dots, crosses, rings and rings with a cross
automatically: start here. **Right angle** finds corner notches, **45° cut** a diagonal
corner notch with a dot. **Frame** measures the film frame's corners, for scans with
missing or unreadable marks. If many marks need review, try another type.

## Review uncertain marks
Weak, ambiguous or rejected marks are listed under **Needs review** and become marks only
once accepted; open the image to check. They wait there after you close the dialog, until
you accept or reject them or detect that image again. **Accept all** takes every waiting
mark at or above the confidence you set. *Nothing found here* can't be accepted: place
that mark by hand.

## Place or correct a mark by hand
In the image view, right-click the mark's centre ▸ **Mark fiducial…** and choose the
slot. A hand-placed mark replaces the detected one. Fewer than three marks leave a
scan's interior orientation incomplete.

## Calibrate fiducials
**Calibrate Fiducials** types in the certificate's mark coordinates (mm) and maps each
slot to a mark, or estimates a layout from the scans at a given pitch. Enter the focal
length and principal point and choose the transform (affine suits most scans). Each
scan is then fitted to the certificate and works in one camera frame per sensor.

A scan fed through the scanner turned or flipped names its marks by where they landed.
When the certificate's marks are not laid out symmetrically, Sparse Model sees which way
each scan lay and pairs its marks with the certificate as they lie; the log names the
scans it turned. With a symmetric layout (four corners of a square) a turn cannot be
seen, and such a scan is taken as lying like the others: scan a flight one way round.

## Import the certificate
**Import ▸ Calibration** reads a certificate table, one row per camera: focal length,
pitch, principal point and an x/y column in mm per mark, named by position. The sensor
becomes **Film** and is calibrated at once. **Import ▸ Camera Fiducials** takes one row
per mark. The dialog shows which sensor each row updates (by label, the only sensor,
the images named, or a new sensor) and lets you change it; only the values in the file
are set.

## For experts
<!-- methods: 51-interior-orientation-for-film-scans -->
Each scan gets a least-squares 2-D transform from scan pixels to camera millimetres fitted
to its fiducials (conformal, affine by default, or projective), giving its pixel pitch and
RMS residual; every scan of a sensor is then mapped into one canonical pixel frame with
one K. Detection checks marks by opposite-pair midpoints and batch consensus, and retries
missing ones by ZNCC template matching.
