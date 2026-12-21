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

## Match Terrain

### Camera menu

Use **Match Terrain…** when you know the approximate area of a photograph and can see
features such as overlapping ridges, a far shore or a patch of level ground. The tool
compares the picture with simulated views from nearby camera positions. It needs a local
Sitrec page and a running SitrecBridge with the optional terrain worker.

Before the first search, run `node mcp-server.js --terrain-pair` in your SitrecBridge
folder. In a downloaded bundle use `node mcp-server.mjs --terrain-pair`. In **Camera →
Match Terrain… → Pair SitrecBridge**, paste the public code from your own Terminal and
choose **Save code**. The browser remembers it for this origin. **Forget** removes it.
Detect and Search, including API calls, require proof from that bridge before sending
the image or search data. Update and restart an older bridge if verification fails.

1. Drop a photo into a custom sitch, or pause the video on a clear frame. Select its camera.
   Turn off fisheye and panoramic projection.
2. Choose **Camera → Match Terrain…**. Check the latitude and longitude. These start at
   the look camera. Set the search radius and spacing in metres. **Range** controls how far
   each candidate camera can see. Start with a small area.
3. Use **Search terrain** for an automatic first pass, or use **Detect skyline** and
   correct its trace. Trace separate **Ridges** with **New ridge** between crests. Mark
   samples of **Flat** or **Steep** land and the **Far shore** where you can see them.
   Leave one recognizable feature out so you can check it independently. **Export** saves
   your marks for reuse on the same picture.
4. In **Best comparison**, compare the simulated view with your photo. Check the warnings,
   the other positions with similar scores, and the feature you left out. A small loss is a
   close fit to the inputs. It does not give a distance error or prove the location.
5. **Apply #** uses the chosen camera and its fitted height above mean sea level, even
   if the scene uses a different ground model. Turn off relative pointing and zero any
   camera angle offsets first. **Undo** restores the prior camera and altitude mode.
   You can close the panel without changing the camera.

The worker receives a JPEG of the displayed frame on this computer. Map services receive
requests for the search area unless you tick **Offline cache only**. The worker uses its
own elevation and lake data. Missing water or tree cover can make even the right camera
look wrong.

### Agent and script calls

Use the selected camera and a paired local SitrecBridge with the optional worker.
Only start after you have evidence for an approximate position.

```js
const {result: job} = await sitrecAPI.call("matchTerrainRun", {
    options: {lat: 45.1, lon: 6.2, radiusM: 300, spacingM: 100, rangeKm: 35, offline: true}
});
// Poll on the same camera until state is complete, failed or cancelled.
const {result: status} = await sitrecAPI.call("matchTerrainStatus", {});
if (status.jobId === job.jobId && status.state === "complete" && !status.stale) {
    console.table(status.ranked);
    await sitrecAPI.call("matchTerrainOpen", {});  // review without moving the camera
}
```

- `matchTerrainRun` takes a search object. Omit `observations` for automatic detection.
  `options` defaults to the camera position, 250 m radius, 75 m spacing, 35 km range,
  `nearM: 0`, `aglM: 1.7`, `refine: 1`, `water: "auto"` and `offline: false`. Offline
  searches require cached map data. `heading`, `pitch`, `roll` and `hfov` each take
  [minimum, maximum] in degrees. Use equal limits to fix an angle or [330, 390] to
  cross north. Heading is clockwise from north, pitch is positive up, and positive
  roll lowers the right axis of the camera. The worker uses horizontal field of view.
- Optional top-level `sites` is a list of up to 256 [latitude, longitude, optional
  altitude in metres] arrays, replacing the grid. `altM` sets an absolute camera
  altitude. Use `waterGeoJSON` for local water polygons and `waterLevelM` for a
  common water level. Absolute altitudes are metres above mean sea level.
- `observations` needs `size: [width, height]` in pixels of the search image. Use the
  dimensions shown in the panel. Larger frames are reduced to at most 4096 pixels on
  a side and 12.6 megapixels. Use [x, y] from the upper left for `skyline`, `shore`,
  `flat` and `steep`. Each entry in `ridges` is a separate ordered list of points.
  Optional top-level `landmarks` holds [x, y, latitude, longitude] ground controls.
- Poll `matchTerrainStatus` (MCP tool `sitrec_match_terrain_status`) for `progress`,
  `warnings`, up to 15 `ranked` candidates, the `skylineOnly` alternative and any
  `error`. Lower loss fits the inputs better. Check another feature and the spread
  of close candidates. Status omits the photo, marks and interactive HTML.
- `matchTerrainStop({jobId})` cancels an active search. `matchTerrainOpen()` opens
  the manual editor or reviews the last result for the current image. Close it before
  another API run or apply. Only use `matchTerrainApply({jobId, rank: 1})` when the
  user wants a camera change. Ranks start at one. Apply converts roll and field of
  view, requires the original frame and creates one undo step. Jobs stay in memory
  for the selected camera and are never saved in the scene.

## Functions

| Function | What it does |
|---|---|
| `matchSkylineStatus` | Tool state: settings, `running`, `progress` (percent), `status`, and the candidates of the last match. Read-only. |
| `matchSkylineConfigure` | Set `searchRadius`, `gridSpacing`, `terrainResolution`, `lockPosition`, `lockFOV`, `lockRoll`, `fovSearch`, `headingSearch`, `maxRange`, `useMask`, `lidarCheck`, `useGpu`, `showOverlay`, `showGrid`. |
| `matchSkylineDetect` | Step 1. Detect the skyline in the current frame and draw it on the video, with no search. Returns `coverage`. A new detection removes the changes of `matchSkylineEdit`. |
| `matchSkylineEdit` | Correct the skyline that was detected: make parts of it inactive, or redraw parts of it. See [Correcting the skyline](#correcting-the-skyline). |
| `matchSkylineRun` | Step 2. Search with the skyline as it is on the video, and apply the best candidate to the look camera. Accepts the same settings as `matchSkylineConfigure`, and `wait`. |
| `matchSkylineSelect` | Apply one candidate of the last match, by `index`. |
| `matchSkylineStop` | Stop a match that is running. The camera does not change. |
| `matchSkylineClear` | Remove the results of the last match: the search grid (the preview of the next search shows again), the cyan horizon line and the candidates. The camera, the skyline and its edits do not change. |

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `enabled` | false | The tool on or off: the checkbox in the folder title. Off hides its lines and its search grid, and stops a match. `matchSkylineDetect`, `matchSkylineEdit`, `matchSkylineRun` and `matchSkylineSelect` turn it on. |
| `searchRadius` | 10000 | Metres, up to 100000. How far from its current position the camera can be. The API always uses metres. The menu shows the same value in the selected large units, and its slider starts at 1 km. The time increases with the square of the radius: see [How long a match takes](#how-long-a-match-takes). |
| `gridSpacing` | 350 | Metres, 10 to 1000. The largest distance between the places of the first grid. For a camera in a narrow valley, with ridges about 1 km away, use 100 or less if the default does not find it. Half the spacing is about four times the time. A grid of more than a million places is made wider, and `last.gridSpacing` gives the spacing that was used. More than 350 makes a coarse grid: see [Places as cells](#places-as-cells). |
| `terrainResolution` | 0 | Metres, 0 to 100. The largest distance between elevation points over the search area and 3 km beyond it. 0 lets the search choose (20 m to 80 m for a radius of more than 5 km). Each halving fetches about four times the tiles. Past 2,000 tiles, a coarser level is used. `last.searchTerrain` gives `{zoom, metres, tiles, limited}`. |
| `lockPosition` | false | Keep the position. Find only heading, tilt and FOV. |
| `lockFOV` | false | Keep the current FOV of the look view's lens. See [The lens](#the-lens). |
| `lockRoll` | false | Keep the current roll. With `false`, the match finds the roll, to a maximum of 5° from the current roll. A camera in the hand is not level, and on a skyline with little rise and fall, 1° of roll with `lockRoll: true` gives an incorrect match. Use `true` only for a picture that is known to be level. |
| `fovSearch` | 3 | With `lockFOV` false, search the FOV of the look view's lens from current ÷ this to current × this. 1.1 to 6. Through the fisheye or the panorama, the range applies to the focal length: see [The lens](#the-lens). |
| `headingSearch` | 180 | Degrees each side of the current heading. 180 searches all headings. |
| `maxRange` | 100 | Kilometres of terrain around the camera to use. |
| `useMask` | true | Ignore the parts of the frame that the video mask covers. |
| `lidarCheck` | false | After the search, fit the candidates with a `cost` up to 1.5 times the lowest again on a 1 m lidar survey, where it covers at least 95% of the ground that each needs. The candidates fitted on lidar are then put in order among themselves, in the places that they had; the others keep their places. England only: the Environment Agency's LIDAR Composite DTM 2022, fetched from its server for the ground near each camera and the ridges of its skyline to 8 km. It tells apart two valleys of a similar shape that score almost the same on elevation tiles. The server limits how fast it answers, so it can add up to a minute. See `lidar` below. |
| `useGpu` | true | Make the terrain horizons of the first grid on the graphics card, where the browser has WebGPU. The result is the same as on the processor. With `lockFOV: true` the first grid takes about half the time; with a free field of view the gain is small, because the scan of headings and lenses then takes most of the time. Not saved with the sitch. See `last.gpu` below. |
| `showOverlay` | true | Draw the picture's skyline (yellow) and the matched terrain horizon (cyan) on the video. |
| `showGrid` | true | Draw the search on the terrain in the main view: the first grid colored by the result of each place, the smaller grids of each refinement, and a green ring at the answer. Take a screenshot of the main view to see where the search looked. |

The search starts from the look camera as it is. Two values of the camera are used and not
changed by the search:

- **Height above the ground.** At each place that the search tries, the camera has the
  height above the ground that it has now. Set it first: `gotoLLA {lat, lon, alt}` puts the
  camera `alt` metres above the ground and turns on Above Ground Level.
- **Roll**, while `lockRoll` is true.

**The time of day.** If no time was set in the sitch (by the time controls, `setDateTime`, a
photo or video with a creation time, a track, a saved sitch or the address), the search first
sets the Now Time to 12:00 in the time zone at the look camera, on the date that the sitch
shows there, so that the look view shows the terrain in daylight. Live Mode counts as a time
that was set. The result then has `last.timeSetToNoon` (`{time, zone}`), and the status says
"time set to 12:00" and the zone. A time that was set is not changed.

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

`matchSkylineStatus` and `matchSkylineRun` return `matches`, best first (in order of `rankCost`). Each is a camera:

| Field | Meaning |
|---|---|
| `index` | Position in the list, from 0. Pass it to `matchSkylineSelect`. |
| `lat`, `lon` | Degrees. |
| `altHAE`, `altMSL` | Camera altitude in metres: above the WGS84 ellipsoid, and above mean sea level. See [Three kinds of height](GIS.md#three-kinds-of-height). |
| `groundAltHAE`, `heightAboveGround` | The ground under the camera, and the camera's height above it, in metres. |
| `azDeg`, `elDeg`, `rollDeg` | Heading (0 to 360, clockwise from north), tilt (up is positive) and roll, in degrees. |
| `vfovDeg` | Vertical FOV in degrees of a camera with no lens distortion and the same focal length. Through the fisheye or the panorama it is not a setting of the lens: use `fovDeg`. |
| `lens` | The look view's lens for the search: `pinhole` (the camera), `fisheye` or `panorama`. |
| `fovDeg` | The value of that lens's own FOV setting, in degrees: **VFOV (deg)**, **Fisheye FOV °** or **Panorama HFOV °**. A match writes this value when `lockFOV` is false. |
| `inliers` | 0 to 1. The part of the picture's skyline that this camera explains, to within twice the tolerance of the final fit. The tolerance is 1.5 px or more, and larger for terrain near the camera (see `last.tolerancePx`). A skyline that is partly roofs or trees gives a value less than 1 for a correct match. |
| `rmsPx` | How near the terrain horizon is to the picture's skyline along the part that is explained, in video pixels. |
| `cost` | The value that the search made as small as possible. 0 is a perfect match and 1 explains nothing. It uses this candidate's own tolerances, so use `rankCost` to compare candidates. |
| `rankCost` | The value that puts `matches` in order, lowest first. It is `cost` with the credit of each point divided by how much larger its tolerance is than the plain tolerance of the final fit: a point with four times the tolerance counts for a quarter. A candidate whose skyline is near the camera, or seen through a long lens, gets larger tolerances. Its `cost` and `inliers` then look better than its fit is, and its `rankCost` does not. `rankCost` also adds 0.1 times the part of `obscured` above 0.05, all of `nearAbove`, and the cost of the same camera at eight times the plain tolerance (12 px for the usual 1.5 px). At that tolerance a near miss costs little, but a horizon that misses a peak by 20 px still costs nearly in full: without this term, a horizon that was almost level could rank with the true one. It is never less than `cost`. |
| `movedMetres` | Distance from the camera position before the match. |
| `positionSpreadMetres` | How far away another position gives almost the same `cost`. A large value means that the skyline does not fix the position well. |
| `skylineRangeMetres` | `{min, max}`: the distance from the camera to the terrain that makes the skyline. |
| `obscured` | 0 to 1. The part of the view just below the skyline that the ground 10 m to 300 m from the camera would hide: of a band under each point of the skyline, 15% of the picture's height deep (or to the bottom of the picture). 1 means that the near ground rises to the skyline or above it. The skyline ignores the ground nearer than 100 m, so a camera just behind the top of its own hill sees the same distant skyline as a camera on the top, with the same `cost`. But the top hides the slopes below the skyline that the picture shows. The final fit adds 0.1 times the part above 0.05 to the cost of each place that it tries, so among places that the skyline cannot tell apart it takes the one with the open view. Ground lower in the picture costs nothing: a picture can show the ground in front of the camera. The **Result** line gives the value when it is 5% or more. |
| `nearAbove` | 0 to 1. The part of the skyline that the ground 10 m to 300 m from the camera rises above, by more than the fine tolerance. There the picture would show that near ground as its skyline, so the pose cannot be right. The final fit adds all of this value to the cost of each place that it tries: each such point costs as much as a point that the terrain does not explain. A ridge near the camera that is the skyline of the picture is at the skyline, not above it, so it costs nothing. Without this, a camera just behind the top of a hill can match better than one with the open view: the top, just past 100 m, is then part of its skyline, where the tolerance for near ground is wider. |
| `lidar` | With `lidarCheck`: `{costBefore, inliersBefore, tiles}` when this candidate was fitted again on lidar (`cost` and `inliers` are then the values on lidar), and `null` when it was not. A `cost` on lidar is lower than a `cost` on elevation tiles for the same match: the order of `matches` compares a lidar `rankCost` only with another lidar `rankCost`, and you should do the same. |

`matchIndex` is the candidate that the camera has now. Candidates differ in heading or in
FOV. The same heading and FOV at two positions is one candidate, and the distance between
the positions is in its `positionSpreadMetres`.

`last` holds data about the last run: `seconds`, `placesTried`, `gridSpacing` (metres
between the places of the first grid), `workers` (how many worker threads judged the first
grid; 0 for a small search), `timing` (milliseconds for each stage), `tiles` (elevation
tiles in use, by zoom level), `tilesLoaded`, and `skyline` (`columns` and `coverage` of the
skyline that the match used, `movedColumns` and `inactiveColumns` from
[`matchSkylineEdit`](#correcting-the-skyline) or the Skyline Editor, and its `relief` in
pixels). With `lidarCheck`, `last.lidar` is `{source, answers, checked,
refitted, partial, far, tiles, reason, requests, pieces, megabytes, waitedSeconds, seconds}`:
how many candidates there were, how many were in England and near enough to the best, how
many were fitted again, how many got less than 95% of the lidar they needed (`partial`, none
included), and how many have no skyline within 8 km (`far`). A candidate that was not fitted
again keeps its `cost`, its position and its drawn horizon from the elevation tiles. `reason`
is `null`, or says why the check did less than that (no candidate where the survey is, the
server could not be reached, the server limited the requests, or only part of the lidar
arrived). It is `null` when `lidarCheck` is false.

`last.recheck` is `{coarse, cellsChecked, cellsOnDetail, cellNear, bestAfterCheck}` when the
places were judged as cells: a `searchRadius` of more than 5000, or a `gridSpacing` of more
than 350 (see [Places as cells](#places-as-cells)). `coarse` is true when the `gridSpacing` was
more than 350. The other fields give how many cells of the first grid were judged again, for
how many of them finer terrain was loaded, the distance in metres within which the open view
of a cell leaves out the ground, and the best cost after the cells were judged again. It is
`null` for a search of 5000 or less with a `gridSpacing` of 350 or less.

`last.gpu` is `{used, calls, places, ms, overflow, failed, megabytes}` when `useGpu` is
true: whether the graphics card made horizons, in how many calls, for how many places, the
milliseconds of those calls, how many places the processor made instead (a place whose rays
cross too many elevation tiles), why the card was not used or stopped (`failed`, for example
no WebGPU, or the device was lost; the processor then does the rest), and the megabytes of
elevation data on the card. It is `null` when `useGpu` is false.

## The agent workflow

1. Put the camera near the place: `gotoLLA {lat, lon, alt: 2}`. Set an approximate FOV with
   `setMenuValue {menu: 'camera', path: 'FOV (Zoom)/VFOV (deg)', value: 40}`. If the look
   view uses the fisheye or the panorama, set the FOV of that lens instead (see
   [The lens](#the-lens)).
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
6. If there is more than one candidate, compare `rankCost`, `inliers` and `rmsPx`. Apply each with
   `matchSkylineSelect {index}` and compare each with the video.

## How long a match takes

The first grid of places has a spacing of `gridSpacing` at most (350 m by default), so the
number of places increases with the square of `searchRadius` and with the square of one
divided by `gridSpacing`. Measured on a computer with 14 processor cores, for a skyline with
clear shape, with the default settings:

| `searchRadius` | Time | `last.workers` |
|---|---|---|
| 2000 | 4 s | 0 |
| 10000 | 28 s | 12 |
| 50000 | 1 minute 40 s | 12 |
| 100000 | 4 minutes | 12 |

With a radius of more than 5000, all the places are judged as cells: see
[Places as cells](#places-as-cells). `lockFOV: true` and a small `headingSearch` each make a
match faster.

With a large `searchRadius`, a skyline with little shape can match as well in more than one
place. Compare `rankCost` and `inliers` of `matches[0]` with a run on a smaller radius before
you accept a position that is far from the start.

**A camera in a narrow valley**, with ridges about 1 km away, is hard to find: a place 150 m
from the camera can see a different view. A 30 km search for such a photo, with the
defaults, found the correct valley in 33 s, `last.workers` 12. If the answer does not match,
try `gridSpacing: 100` or less, and for a radius of more than about 10 km also
`terrainResolution: 25` or less. See
[A camera in a narrow valley](CameraAndTarget.md#a-camera-in-a-narrow-valley). A different
valley of a similar shape can match almost as well through a different lens: in that test, a
valley 6 km away scored 0.535 with `vfovDeg` 43.7, against 0.518 for the correct valley with
26.4. If you know the lens, set the FOV and pass `lockFOV: true`. In England, also pass
`lidarCheck: true`: in a 400 m search round each valley, the wrong valley scored 0.449 and the
correct valley 0.476 on elevation tiles, and 0.498 against 0.049 on lidar. Judge the match on
a screenshot.

## Places as cells

A `searchRadius` of more than 5000, or a `gridSpacing` of more than 350 (a coarse grid), makes
each place of the first grid stand for a square of ground (a cell). The terrain of a large
search is coarse: it can make a summit tens of metres too low, and it rounds off a near ridge.
So the match is different:

1. Every place is judged two times: at the centre of its cell, and from the highest ground
   of the cell with the ground nearer than half the spacing left out (`last.recheck.cellNear`).
   A cell with less than 10 m of rise above its centre is judged at the centre only.
2. The best 300 cells are judged again at 11 points each (the centre, the highest ground,
   and 3 x 3 points across the cell), in both ways.
3. Finer terrain is loaded round the best 30 cells, and they are judged again with all their
   ground. The finer grids and the final fit go on from there.

A photo from the summit of Great Gable, with `searchRadius: 96560` and `gridSpacing: 914.4`
from a start 14.7 km away: `matches[0]` 16 m from the camera, heading and field of view
correct, in 49 s with `last.workers` 12. `last.timing`: first grid 26 s, `cells` (step 2)
7 s, `cellDetail` (the tiles of step 3) 7 s, `cellFinal` (step 3) 3 s.

## The lens

The search uses the lens that the look view draws with: the camera's own lens, the
[Fisheye](Fisheye.md), or the [Panoramic Camera](PanoramicCamera.md). The cyan line and the
look view then agree for each lens. With `lockFOV` false, a match changes only the FOV of
that lens (`fovDeg`), in the range of its menu row; the fisheye's projection, curve, circle,
center and roll stay as they are, so set them first. Through the fisheye or the panorama,
`fovSearch` applies to the focal length: the same range of the panorama's HFOV, and near the
same range of the FOV of a fisheye that is not very wide. With **Show Image Circle**, the part
of the skyline outside the circle is not used. The search takes the look view to have the same
framing as the video.

A candidate is correct only through the lens that the search used. If the lens changed after
the search (another lens, or another curve, circle, center or roll; or another FOV with
`lockFOV` true), `matchSkylineSelect` and the end of `matchSkylineRun` give `success: false`
and an `error` that says so, and do not change the camera. An orthographic look camera fails
in the same way, except through the fisheye or the panorama. See [The lens](CameraAndTarget.md#the-lens) for
the menu rows.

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
