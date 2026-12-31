# Terms

What WebSfM calls things, and what other programs call them. It helps when you come from
Metashape, COLMAP or OpenDroneMap (ODM), read a tutorial written for one of them, or use the
app in German.

This page is only about names. The methods behind them are explained in the app, under
**Other ▸ Glossary**, and in [METHODS.md](METHODS.md).

## Photos and cameras

| Term | What it means | Also called | German |
| --- | --- | --- | --- |
| **Sensor** | A camera that many photos share: its sensor size, focal length and lens distortion. One calibration is solved for all its photos. | camera (COLMAP), camera model, calibration group | Sensor |
| **Calibration** | A sensor's lens values: focal length, principal point and distortion, as you entered them or as the solver refined them. | interior orientation, intrinsics | Kalibrierung |
| **Camera pose** | Where the camera stood and which way it looked, for one photo. *Camera position* is the place alone. | exterior orientation, extrinsics | Kamerapose |
| **Film scan** | A scanned frame of aerial film. | scanned image, analogue photo | Filmscan |
| **Fiducials** | The marks in the frame of a film photo, which place the scan on the film. | fiducial marks | Fiducials |
| **Reseau crosses** | The grid of crosses some film cameras exposed onto the film. | réseau grid | Réseaukreuze |

## Features and matching

| Term | What it means | Also called | German |
| --- | --- | --- | --- |
| **Keypoint** | A distinctive point found in a photo. | key point (Metashape), feature point, interest point | Keypoint |
| **Features** | Keypoints with their descriptors, the numbers they are compared by. | | Features |
| **Image pair** | Two photos that are compared with each other. | photo pair | Bildpaar |
| **Matches** | Keypoints of two photos that look alike. | correspondences | Matches |
| **Verified matches** | The matches that also fit the geometry of two camera views. | inlier matches (COLMAP) | geprüfte Matches |

## The sparse model

| Term | What it means | Also called | German |
| --- | --- | --- | --- |
| **Sparse model** | The camera poses, the calibration and the tie points, made by Sparse Model. | alignment (Metashape), sparse reconstruction (COLMAP) | Sparse-Modell |
| **Tie point** | A 3D point of the sparse model, seen in several photos. | 3D point (COLMAP), sparse point | Verknüpfungspunkt |
| **Sparse cloud** | All the tie points together. | tie points (Metashape 2), sparse point cloud | Sparse-Punktwolke |
| **Track** | The keypoints in several photos that show the same tie point. | feature track | Track |
| **Reprojection error** | The distance in pixels between a keypoint and where its tie point falls in the photo. | reprojection residual | Reprojektionsfehler |
| **Residual** | How far a GCP or a camera position ends up from its reference coordinates. | error (Metashape) | Residuum |
| **Bundle adjustment** | Refining the poses, the calibration and the tie points together until they fit the photos best. | camera optimization (Metashape) | Bündelausgleichung |
| **Region** | The box that limits the depth maps, the dense cloud, the mesh and the DEM. | bounding box, region of interest | Region |

## Dense cloud and products

| Term | What it means | Also called | German |
| --- | --- | --- | --- |
| **Depth map** | The distance to the surface for each pixel of one photo. | | Tiefenkarte |
| **Dense cloud** | The point cloud made from the depth maps. | point cloud (Metashape 2, ODM), dense point cloud, fused point cloud (COLMAP) | dichte Punktwolke |
| **Mesh** | A surface of triangles. It is *textured* once the photos are painted onto it. | model (Metashape), 3D model | Mesh |
| **DEM** | A raster of heights, of either kind below. | elevation model, height map | DEM |
| **DSM** | A DEM with the buildings and trees on it. | surface model | DSM |
| **DTM** | A DEM of the bare ground. | terrain model, bare-earth model | DTM |
| **Orthophoto** | The photos laid onto a DEM or mesh as one image that is true to the map. | orthomosaic (Metashape), orthoimage | Orthofoto |
| **3D line** | A line or polygon with a height at every point, drawn by clicking each of its points in two photos or more (Digitize 3D). | shape or breakline (Metashape), stereo-digitized vector | 3D-Linie |

## Georeferencing

| Term | What it means | Also called | German |
| --- | --- | --- | --- |
| **GCP** | A ground control point: a surveyed point that you mark in the photos. As *control* it places the model; as a *checkpoint* it only measures. | marker with coordinates (Metashape), control point | GCP, Passpunkt |
| **Checkpoint** | A GCP left out of the solution, so its error shows how accurate the result is. | check point (Metashape), validation point | Checkpoint |
| **Scale bar** | A known distance between two points marked in the photos. | scale constraint | Maßstab |
| **Georeferencing** | Placing the model in a coordinate system. | model alignment (COLMAP), registration | Georeferenzierung |
| **CRS** | Coordinate reference system, or coordinate system for short: what the coordinates refer to, such as a UTM zone. | SRS, spatial reference, projection | Koordinatensystem |

## The app

| Term | What it means | Also called | German |
| --- | --- | --- | --- |
| **Project** | One reconstruction with its photos, settings and results, kept in the browser or in a folder. A *.websfm file* is a project saved as one file. | document or chunk (Metashape), workspace (COLMAP) | Projekt |
| **Run** | One go of a processing step, from its Run button, a workflow or the console. | job, task | Lauf |
| **Automatic backup** | A copy WebSfM makes of what you entered by hand, before it changes. It holds no photos or results. | | automatische Sicherung |

## Other names you will meet in the app

A few labels still use another word for the same thing:

- **Dense Model**, the button under Reconstruct, makes the *dense cloud*.
- **Camera Groups**, an article of the guide, is about *sensors*.
- **Intrinsics** and **Extrinsics**, two tabs of the Image Table, show the *calibration* and
  the *camera pose*.
- **Ortho**, on the ribbon, is the *orthophoto*.
- **Image** and **photo** mean the same.
- **Marker** is a point marked in the photos that has no surveyed coordinates, such as the end
  of a scale bar. In Metashape every marked point is a marker, GCPs included.

Working on WebSfM's texts? [conventions.md](conventions.md#names) says which of these words to
write.
