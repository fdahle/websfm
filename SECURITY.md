# Security policy

WebSfM runs entirely in your browser. There is no WebSfM server and no account, and
your photos and project files never leave your machine. Security issues are still
possible, most likely in how the app reads files you open: project archives
(`.websfm`), images, TIFFs and videos, point clouds (PLY, LAS/LAZ), COLMAP models
and databases, Metashape projects and XML, CSV and text imports, GeoTIFFs, vector
files (GeoJSON, KML, GeoPackage, zipped Shapefiles) and datum grids (NTv2, GeoTIFF).

The optional assistant (off until you turn it on) is the other place to look: it keeps
your API keys in this browser's storage, sends your questions to the provider you
chose, with the log lines and project details it reads to answer them (never photos
or other files), and draws the provider's answers in the app. A way to read the keys
from another site, or an answer that runs script or acts without your click, is a
vulnerability.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through GitHub instead:
go to the repository's **Security** tab and choose **Report a vulnerability**.

Useful details:
- what an attacker could achieve (for example script execution, reading other
  projects, or a crash or hang from a crafted file);
- the steps or a minimal file that reproduces it;
- browser, version and operating system.

You should get a first reply within a week. Please give a reasonable amount of time
for a fix before disclosing the issue publicly.

## Supported versions

Fixes go into the newest version, which websfm.app always serves. The older versions kept at
`websfm.app/v/<version>/` are frozen and get none.
