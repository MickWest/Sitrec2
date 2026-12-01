# Match Skyline API — driving "Match Skyline" programmatically

The tool finds the look camera from the shape of the horizon in the current video frame. It
finds the line where the sky ends in the picture, and searches the terrain around the camera
for the position, heading, tilt and field of view ([FOV](Glossary.md)) that give the same
line. It works only in a custom sitch with a video or an image loaded, and it needs an
elevation source (**Terrain → Elevation Type**, not **Flat**).

This page is for AI agents and scripts that use the [MCP Bridge](MCPBridge.md)
(`sitrec_api_call` / `sitrec_api_list`) or `sitrecAPI.call(fn, args)`. For the menu, see
[Match Skyline](CameraAndTarget.md#camera--match-skyline). Both calls return
`{success, fn, result}` (`call` as a promise), and the fields named on this page are inside
`result`.

## Functions

| Function | What it does |
|---|---|
| `matchSkylineStatus` | Tool state: settings, `running`, `progress` (percent), `status`, and the candidates of the last match. Read-only. |
| `matchSkylineConfigure` | Set `searchRadius`, `lockPosition`, `lockFOV`, `lockRoll`, `fovSearch`, `headingSearch`, `maxRange`, `useMask`, `showOverlay`. |
| `matchSkylinePreview` | Find the skyline in the current frame and draw it on the video, with no search. Returns `coverage`. |
| `matchSkylineRun` | Run a match and apply the best candidate to the look camera. Accepts the same settings as `matchSkylineConfigure`, and `wait`. |
| `matchSkylineSelect` | Apply one candidate of the last match, by `index`. |
| `matchSkylineStop` | Stop a match that is running. The camera does not change. |

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `searchRadius` | 1000 | Metres, up to 100000. How far from its current position the camera can be. The time increases with the square of the radius: see [How long a match takes](#how-long-a-match-takes). |
| `lockPosition` | false | Keep the position. Find only heading, tilt and FOV. |
| `lockFOV` | false | Keep the current vertical FOV. |
| `lockRoll` | true | Keep the current roll. |
| `fovSearch` | 3 | With `lockFOV` false, search the vertical FOV from current ÷ this to current × this. 1.1 to 6. |
| `headingSearch` | 180 | Degrees each side of the current heading. 180 searches all headings. |
| `maxRange` | 100 | Kilometres of terrain around the camera to use. |
| `useMask` | true | Ignore the parts of the frame that the video mask covers. |
| `showOverlay` | true | Draw the picture's skyline (yellow) and the matched terrain horizon (cyan) on the video. |

The search starts from the look camera as it is. Two values of the camera are used and not
changed by the search:

- **Height above the ground.** At each place that the search tries, the camera has the
  height above the ground that it has now. Set it first: `gotoLLA {lat, lon, alt}` puts the
  camera `alt` metres above the ground and turns on Above Ground Level.
- **Roll**, while `lockRoll` is true.

## Candidates

`matchSkylineStatus` and `matchSkylineRun` return `matches`, best first. Each is a camera:

| Field | Meaning |
|---|---|
| `index` | Position in the list, from 0. Pass it to `matchSkylineSelect`. |
| `lat`, `lon` | Degrees. |
| `altHAE`, `altMSL` | Camera altitude in metres: above the WGS84 ellipsoid, and above mean sea level. See [Three kinds of height](GIS.md#three-kinds-of-height). |
| `groundAltHAE`, `heightAboveGround` | The ground under the camera, and the camera's height above it, in metres. |
| `azDeg`, `elDeg`, `rollDeg` | Heading (0 to 360, clockwise from north), tilt (up is positive) and roll, in degrees. |
| `vfovDeg` | Vertical FOV in degrees. |
| `inliers` | 0 to 1. The part of the picture's skyline that this camera explains. A skyline that is partly roofs or trees gives a value less than 1 for a correct match. |
| `rmsPx` | How near the terrain horizon is to the picture's skyline along the part that is explained, in video pixels. |
| `cost` | The value that the search made as small as possible. 0 is a perfect match and 1 explains nothing. Use it to compare candidates. |
| `movedMetres` | Distance from the camera position before the match. |
| `positionSpreadMetres` | How far away another position gives almost the same `cost`. A large value means that the skyline does not fix the position well. |
| `skylineRangeMetres` | `{min, max}`: the distance from the camera to the terrain that makes the skyline. |

`matchIndex` is the candidate that the camera has now. Candidates differ in heading or in
FOV. The same heading and FOV at two positions is one candidate, and the distance between
the positions is in its `positionSpreadMetres`.

`last` holds data about the last run: `seconds`, `placesTried`, `gridSpacing` (metres
between the places of the first grid), `workers` (how many worker threads judged the first
grid; 0 for a small search), `timing` (milliseconds for each stage), `tiles` (elevation
tiles in use, by zoom level), `tilesLoaded`, and `skyline` (`columns` and `coverage` of the
skyline that was found, and its `relief` in pixels).

## The agent workflow

1. Put the camera near the place: `gotoLLA {lat, lon, alt: 2}`. Set an approximate FOV with
   `setMenuValue {menu: 'camera', path: 'FOV (Zoom)/VFOV (deg)', value: 40}`.
2. Go to a frame that shows the skyline: `setFrame {frame}`.
3. `matchSkylinePreview`, then take a screenshot of the video view (`view: 'video'`). The
   yellow line must follow the hills for a large part of the frame. If it follows a
   building or a caption, cover that with the video mask (see [Masking](Masking.md)).
4. `matchSkylineRun {searchRadius: 2000}`. A run of a few kilometres takes a few seconds.
   For a larger radius, or if the call times out, use `matchSkylineRun {wait: false}` and
   read `matchSkylineStatus` until `running` is false. `progress` and `status` show how far
   it is.
5. Read `matches[0]`. Take a screenshot and compare the look view with the video. On the
   video, the cyan line must be on the yellow line along the hills.
6. If there is more than one candidate, compare `cost` and `inliers`. Apply each with
   `matchSkylineSelect {index}` and compare each with the video.

## How long a match takes

The first grid of places has a spacing of 350 m at most, so the number of places increases
with the square of `searchRadius`. Measured on a computer with 14 processor cores, for a
skyline with clear shape:

| `searchRadius` | Time | `last.workers` |
|---|---|---|
| 2000 | 4 s | 0 |
| 10000 | 5 to 7 s | 12 |
| 50000 | 16 s | 12 |
| 100000 | 1 minute | 12 |

With a radius of more than 5000, the first grid is judged in two passes: one place in four,
then the places near the best of those. The second pass is short only if the first pass
found a place that explains half of the skyline or more. If it did not, all the places are
judged, and the match takes approximately twice as long. `lockFOV: true` and a small
`headingSearch` each make a match faster.

With a large `searchRadius`, a skyline with little shape can match as well in more than one
place. Compare `cost` and `inliers` of `matches[0]` with a run on a smaller radius before
you accept a position that is far from the start.

## What decides the accuracy

- **Heading and FOV** come from the shape of the skyline, and are usually accurate to a
  small part of a degree.
- **Position** comes from how the skyline changes as the camera moves. A skyline that is
  10 km away changes very little, so `positionSpreadMetres` can be hundreds of metres. Hills
  1 km or 2 km away fix the position to tens of metres. If the position is known, use
  `lockPosition: true`.
- **A skyline with little shape** (a level ridge, or the sea) can match in many places, or
  not at all. `matchSkylineRun` then returns `success: false` with an `error` that says so.
- **Buildings and trees** are not in the elevation data. A match uses only the part of the
  skyline that is terrain.

## Failures

`matchSkylineRun` returns `success: false` and an `error` when it cannot match. The
frequent causes:

| `error` contains | Cause |
|---|---|
| `needs an elevation source` | **Terrain → Elevation Type** is **Flat**. |
| `No skyline` | The frame has no boundary between sky and ground, or the video mask covers it. Try `useMask: false`. |
| `too little shape` | The skyline is almost a straight line. |
| `Free Look is on` | Free Look stops the camera sources that a match writes to. Turn it off with `setMenuValue {menu: 'camera', path: 'Camera Tweaks/Free Look Camera', value: false}`. |
| `not decoded yet` | The video frame is not ready. Call again. |
