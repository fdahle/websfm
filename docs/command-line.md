# WebSfM from the command line

A folder of photos in; the point cloud, DEM, orthophoto, mesh or `.websfm` project file out,
without opening the app. For processing many flights the same way, on a schedule, or on a
computer nobody sits at.

> **First version.** Options may still change.

```bash
git clone https://github.com/fdahle/websfm.git && cd websfm
npm install
npx playwright install chromium

npm run cli -- ~/flights/2026-05-01 --save
```

The results are in `~/flights/2026-05-01-websfm`. With `--save`, the finished `.websfm` project
is written beside them so you can open it directly in WebSfM to inspect the Quality Report, mark
or adjust control points, or build more products. The first run builds the app, which takes about
a minute; later runs start at once.

It runs the app itself, in a browser without a window, so its results are the app's: the
same steps, defaults and warnings. The photos stay on your computer.

## What to run

`--run` takes the steps as the app's console does after `run`, each followed by its settings:

```bash
npm run cli -- photos --run "detect preset=low match sparse depth quality=low dense dem"
npm run cli -- photos --gcps gcps.csv --calibration cam.csv --save
npm run cli -- photos --run help          # the steps
npm run cli -- photos --run "help depth"  # one step's settings, with their defaults
```

Without it, aerial photos go from Detect Features to the orthophoto, and `--type object`
from Detect Features to a textured mesh.

| Option | Does |
| --- | --- |
| `--out <folder>` | where the files go; default: the photos' folder with `-websfm` added |
| `--export <list>` | what to write, as `kind` or `kind:format`: `cloud:laz,dem,ortho:cog`, or `none` when only `--save` is wanted. Default: all that was made; `--export help` lists kinds and formats |
| `--save [file.websfm]` | also write the whole project as a `.websfm` file (in `--out` when no file name is given), ready to open in the app |
| `--gcps <file>` | import ground control points (and image marks, if the file has them) from a CSV, GeoJSON, GeoPackage or Shapefile before running. A point constrains the model only with accuracy columns and marks in at least two photos; the log says how many do not |
| `--gcp-crs <EPSG:code>` | coordinate system of `--gcps` when the file does not declare one; default: `--crs`, or the project's CRS |
| `--calibration <file>` | import a camera calibration table (CSV, as Export ▸ Calibration writes) or Metashape calibration XML before running |
| `--type aerial` or `object` | what the photos show; default `aerial` |
| `--crs EPSG:32632` | coordinates of the results; default: the UTM zone of the photos' GPS |
| `--name <name>` | the project's name, which the files get; default: the folder's name |
| `--show` | shows the app while it works |
| `--no-gpu` | computes on the processor |
| `--workers <number>` | photos and maps worked on at a time |
| `--app <address>` | uses a WebSfM that is already running, such as `http://localhost:5173`, instead of building this copy |

## What comes out

Beside the exported files (and the `.websfm` file when `--save` is given):

- `log.txt`: every line of the app's log, with each value it chose by itself;
- `summary.txt`: the project's state and quality, as the app's Project Summary has it;
- `run.json`: the steps with their times, the files, and the reason if a step failed.

The command ends with exit code 0 when everything worked, 1 when a step failed and 2 when
an option is wrong. A failed run writes the three files too.

## The graphics card

Matching and depth maps are much faster on the graphics card. On Linux, Chromium reaches it
only with a window, so use `--show` there; without it, the run computes on the processor.

## Not yet

- mask files from disk (rule-based masks already run with `--run "masks ..."`): open the saved
  `.websfm` file in the app for painted masks or mask folders;
- photos in folders inside the folder.

For a program of your own, `npm install websfm-core` gives you the same processing as a
JavaScript library ([its documentation](../packages/websfm-core/README.md)), and a script in an open WebSfM tab can call
`window.websfm` (the app's help ▸ Command console ▸ Scripting).
