---
id: web-page
title: Share a web page
summary: Put the orthophoto, the DEM and a 3D model on a web page of your own, with a viewer that needs no account and no WebSfM.
category: Products and export
order: 113
---
**Export ▸ Web Page** writes one .zip with a small web page: a map with the orthophoto and
the DEM (plus an optional before/after comparison layer and vector overlays), and a 3D view
with a mesh or a point cloud. Whoever opens it can turn layers on and off, drag a comparison
divider, read positions and heights, and measure distances and areas. It works in any current
browser, on a phone too, and shows its text in the visitor's language (English or German).

WebSfM uploads nothing: you put the page online yourself.

1. Unpack the .zip.
2. Put the folder on a web host. Any host for static files will do: your organisation's web
   server, or a free service such as Cloudflare Pages or GitHub Pages.
3. Send the link.

The page has to come from a web address. Opened straight from your disk it only says so,
because browsers do not let such a page read its own files. To look at it first, serve the
folder on your computer, for example with `python3 -m http.server` in the folder, and open
`http://localhost:8000`.

**Anyone who has the link can see the page**, and download what it shows. It asks search
engines not to list it, but that is no protection: for confidential results use a host with a
login. The photos themselves are never on the page.

An orthophoto or a [DEM](help:digital-elevation-model) needs a CRS to be on the map. A mesh or point cloud without
one is shown in 3D in its own units. The height under the cursor comes from a reduced copy of
the DEM, so it is marked "about"; offer the DEM for download where exact heights matter.

## Compare with
<!-- param: compareId  default: None -->
Adds a second raster to the map — an imported reference orthophoto or reference DEM (for
example from an earlier flight), or a second DEM of the project such as a bare-earth DTM
beside the surface DSM — with a draggable vertical swipe bar so visitors can compare before
and after side by side, or switch to an opacity slider.

## DEM of difference
<!-- param: dod  default: Off -->
When both a primary DEM and a comparison DEM are chosen, writes a colour-coded height-change
layer (primary minus comparison, blue for loss and red for gain around white at zero) and
shows the height difference under the cursor.

## Map detail
<!-- param: zoomsLess  default: Full resolution -->
How fine the map's tiles are. **Full resolution** shows every pixel of the orthophoto and the
DEM. **Half** and **Quarter** leave out the finest zoom levels: each step makes the page about
four times smaller. Choose one when the page is too large for your host, or when you do not
want to hand out the full detail.

## Texture size
<!-- param: textureSide  default: 2,048 px -->
The longest side of a textured mesh's image pages. Large textures look sharper up close but
fill a phone's memory, which then shows a blurred model. Keep 2,048 px for a page meant for
everyone, and choose **As built** when it is only opened on computers.

## Vector layers
<!-- param: vectors  default: Off -->
Includes the project's visible contour, line and polygon layers on the shared map, each with
its own checkbox in the viewer's layer panel.

## Downloads
<!-- param: downloads  default: Off -->
Adds the orthophoto and the DEM to the page as GeoTIFF files at full resolution, with links in
its footer. They can be far larger than the rest of the page, and some free hosts limit the
size of a file.

## Camera positions
<!-- param: cameras  default: Off -->
Marks on the map where each photo was taken. It is off because these points show where the
pilot or photographer stood. Needs a [georeferenced](guide:georeferencing) sparse model.

## Background map
<!-- param: background  default: Off -->
Shows a street map from OpenStreetMap around your results, with its credit in the footer. It is
off because the map then comes from OpenStreetMap's servers, which see who opens the page.
Without it the page loads nothing from other sites.
