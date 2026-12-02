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
| `matchSkylineConfigure` | Set `searchRadius`, `lockPosition`, `lockFOV`, `lockRoll`, `fovSearch`, `headingSearch`, `maxRange`, `useMask`, `showOverlay`, `showGrid`. |
| `matchSkylineDetect` | Step 1. Detect the skyline in the current frame and draw it on the video, with no search. Returns `coverage`. A new detection removes the changes of `matchSkylineEdit`. |
| `matchSkylineEdit` | Correct the skyline that was detected: make parts of it inactive, or redraw parts of it. See [Correcting the skyline](#correcting-the-skyline). |
| `matchSkylineRun` | Step 2. Search with the skyline as it is on the video, and apply the best candidate to the look camera. Accepts the same settings as `matchSkylineConfigure`, and `wait`. |
| `matchSkylineSelect` | Apply one candidate of the last match, by `index`. |
| `matchSkylineStop` | Stop a match that is running. The camera does not change. |
| `matchSkylineClear` | Remove the results of the last match: the search grid, the cyan horizon line and the candidates. The camera, the skyline and its edits do not change. |

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `enabled` | false | The tool on or off: the checkbox in the folder title. Off hides its lines and its search grid, and stops a match. `matchSkylineDetect`, `matchSkylineEdit`, `matchSkylineRun` and `matchSkylineSelect` turn it on. |
| `searchRadius` | 10000 | Metres, up to 100000. How far from its current position the camera can be. The API always uses metres. The menu shows the same value in the selected large units, and its slider starts at 1 km. The time increases with the square of the radius: see [How long a match takes](#how-long-a-match-takes). |
| `lockPosition` | false | Keep the position. Find only heading, tilt and FOV. |
| `lockFOV` | false | Keep the current vertical FOV. |
| `lockRoll` | false | Keep the current roll. With `false`, the match finds the roll, to a maximum of 5° from the current roll. A camera in the hand is not level, and on a skyline with little rise and fall, 1° of roll with `lockRoll: true` gives an incorrect match. Use `true` only for a picture that is known to be level. |
| `fovSearch` | 3 | With `lockFOV` false, search the vertical FOV from current ÷ this to current × this. 1.1 to 6. |
| `headingSearch` | 180 | Degrees each side of the current heading. 180 searches all headings. |
| `maxRange` | 100 | Kilometres of terrain around the camera to use. |
| `useMask` | true | Ignore the parts of the frame that the video mask covers. |
| `showOverlay` | true | Draw the picture's skyline (yellow) and the matched terrain horizon (cyan) on the video. |
| `showGrid` | true | Draw the search on the terrain in the main view: the first grid colored by the result of each place, the smaller grids of each refinement, and a green ring at the answer. Take a screenshot of the main view to see where the search looked. |

The search starts from the look camera as it is. Two values of the camera are used and not
changed by the search:

- **Height above the ground.** At each place that the search tries, the camera has the
  height above the ground that it has now. Set it first: `gotoLLA {lat, lon, alt}` puts the
  camera `alt` metres above the ground and turns on Above Ground Level.
- **Roll**, while `lockRoll` is true.

## Correcting the skyline

The match can only be as good as the line that it starts from. `matchSkylineEdit` makes the
same changes as the [Skyline Editor](CameraAndTarget.md#the-skyline-editor) of the menu.
`x` and `y` are pixels of the video frame, and `y` is down from the top.

| Parameter | Meaning |
|---|---|
| `deactivate` | `[[x0, x1], ...]`. The columns in each range become inactive: the match does not use them. Their points move to the middle of the frame and show in red. Use it where the line follows a roof, a tree or a cloud and not terrain. |
| `activate` | `[[x0, x1], ...]`. The columns in each range become active again, where they are (at the middle of the frame, if `deactivate` put them there). Then give their rows with `points`. |
| `points` | `[[x, y], ...]`, two or more points. Each column from the first `x` to the last gets the row of this polyline, and becomes active. Use it where you can see the terrain and the line is not on it. |
| `flatten` | `true` makes the whole line level, at half the height of the frame, and all of it active. Use it when no skyline can be detected, and give the real line with `points` in the same call or a later call. |
| `clear` | `true` removes all the changes before the other parameters are applied. |

The result has `movedColumns` (the active columns whose row was set by hand) and
`inactiveColumns`. The skyline has 512 columns across
the frame (one for each pixel, if the frame is less than 512 pixels wide). To see the line,
take a screenshot of the video view: the inactive parts are red.

The changes stay until `clear` or a new `matchSkylineDetect`. They are saved with the sitch.
`matchSkylineStatus` gives them as `skylineEdit` (`null` before a skyline is found in the
session), and the run data gives them in `last.skyline`.

`matchSkylineRun` uses the skyline as it is on the video. It detects the skyline itself only
if there is none, or if the frame changed and the skyline has no changes from
`matchSkylineEdit`. A line that is drawn with `points` must be accurate: an error of more
than about a fifth of the rise and fall of the skyline can give an incorrect match.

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
skyline that the match used, `movedColumns` and `inactiveColumns` from
[`matchSkylineEdit`](#correcting-the-skyline) or the Skyline Editor, and its `relief` in
pixels).

## The agent workflow

1. Put the camera near the place: `gotoLLA {lat, lon, alt: 2}`. Set an approximate FOV with
   `setMenuValue {menu: 'camera', path: 'FOV (Zoom)/VFOV (deg)', value: 40}`.
2. Go to a frame that shows the skyline: `setFrame {frame}`.
3. `matchSkylineDetect`, then take a screenshot of the video view (`view: 'video'`). The
   yellow line must follow the hills for a large part of the frame. If it follows a
   building or a caption, cover that with the video mask (see [Masking](Masking.md)), or
   make those columns inactive: `matchSkylineEdit {deactivate: [[x0, x1]]}`.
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
