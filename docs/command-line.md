# WebSfM from the command line

A folder of photos in; the point cloud, DEM, orthophoto or mesh out, without opening the
app. For processing many flights the same way, on a schedule, or on a computer nobody sits at.

> **First version.** Options may still change.

```bash
git clone https://github.com/fdahle/websfm.git && cd websfm
npm install
npx playwright install chromium

npm run cli -- ~/flights/2026-05-01
```

The results are in `~/flights/2026-05-01-websfm`. The first run builds the app, which takes
about a minute; later runs start at once.

It runs the app itself, in a browser without a window, so its results are the app's: the
same steps, defaults and warnings. The photos stay on your computer.

## What to run

`--run` takes the steps as the app's console does after `run`, each followed by its settings:

```bash
npm run cli -- photos --run "detect preset=low match sparse depth quality=low dense dem"
npm run cli -- photos --run help          # the steps
npm run cli -- photos --run "help depth"  # one step's settings, with their defaults
```

Without it, aerial photos go from Detect Features to the orthophoto, and `--type object`
from Detect Features to a textured mesh.

| Option | Does |
| --- | --- |
| `--out <folder>` | where the files go; default: the photos' folder with `-websfm` added |
| `--export <list>` | what to write, as `kind` or `kind:format`: `cloud:laz,dem,ortho:cog`. Default: all that was made; `--export help` lists kinds and formats |
| `--type aerial` or `object` | what the photos show; default `aerial` |
| `--crs EPSG:32632` | coordinates of the results; default: the UTM zone of the photos' GPS |
| `--name <name>` | the project's name, which the files get; default: the folder's name |
| `--show` | shows the app while it works |
| `--no-gpu` | computes on the processor |
| `--workers <number>` | photos and maps worked on at a time |
| `--app <address>` | uses a WebSfM that is already running, such as `http://localhost:5173`, instead of building this copy |

## What comes out

Beside the exported files:

- `log.txt`: every line of the app's log, with each value it chose by itself;
- `summary.txt`: the project's state and quality, as the app's Project Summary has it;
- `run.json`: the steps with their times, the files, and the reason if a step failed.

The command ends with exit code 0 when everything worked, 1 when a step failed and 2 when
an option is wrong. A failed run writes the three files too.

## The graphics card

Matching and depth maps are much faster on the graphics card. On Linux, Chromium reaches it
only with a window, so use `--show` there; without it, the run computes on the processor.

## Not yet

- control points, masks and camera calibrations from files: open the project in the app for them;
- keeping the project: each run starts from the photos, and only the exported files stay;
- photos in folders inside the folder.

For a program of your own, `npm install websfm-core` gives you the same processing as a
JavaScript library ([its documentation](../packages/websfm-core/README.md)), and a script in an open WebSfM tab can call
`window.websfm` (the app's help ▸ Command console ▸ Scripting).
