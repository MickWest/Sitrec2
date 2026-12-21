# The Camera and Target Menus

**Camera** and **Target** (menu bar)

The **Camera** menu controls the camera you select at the top. A Look view shows the
scene from that camera so you can compare it with a recording. The **Target** menu
controls an optional point or track that a camera can aim at.

![A new custom sitch in daylight: the main view shows the frustum from the camera position, the line of sight through the target position, and the green measurements, over the sea, and the look view shows an island](docimages/camera-target-views.jpg)
*A new custom sitch with a daytime date, and **Camera Heading** set to **To Target**. The main view (left) is moved so that the camera position and the target position are both in the frame. The look view (right) is what the camera sees. The cyan lines meet at the camera. They are the edges of the frustum, which is the volume that the look camera sees, and the two lower edges stop at the sea. The red line is the line of sight. It goes from the camera through the target and ends at the sea, and it crosses the island that is near the center of the look view. The green marks are the default items in **Show → Measurements**: `32808 ft msl` is the camera altitude, `31.24 NM` is the distance, and `16404 ft msl` is the altitude at the far end. The last two measure the [traverse](Glossary.md), not the target. In a new sitch, the traverse starts at the target. Nothing marks the target itself in this view. It is at the `16404 ft msl` mark. From the camera to that mark, the green distance line lies on top of the red line.*

This page is a reference for every control in both menus in a custom sitch. For a first
walk-through, read [Getting Started](CustomSitchTool.md) first.

This page has five parts:

- **A. [How the camera is defined](#a-how-the-camera-is-defined)**: position, heading and field of view
- **B. [The Camera menu, folder by folder](#b-the-camera-menu-folder-by-folder)**
- **C. [The Target menu](#c-the-target-menu)**
- **D. [Recipes](#d-recipes)**
- **E. [See also](#e-see-also)**

---

## A. How the camera is defined

### Set up more than one camera

1. Use **Camera → Add Camera**. The new camera starts at the current camera's position,
   direction and zoom, with **Position** set to **Manual**. To follow the same flight,
   select its track again under **Camera → Location → Position**. Set **Reference Video**
   to the recording you want to match.
2. Choose **View → Look Views → Add Look View** to open another pane. Choose the camera
   in the pane's header menu or in **View → Look Views**. Two panes can share a camera.
3. Choose the camera to edit at the top of **Camera**. Each has its own location,
   heading, lens, editors and fit settings. Drag a folder by its title to float or
   dock it. Its controls and camera number follow your selection. Swapping panes
   preserves camera numbers. Dragging or zooming in a Look pane controls the camera
   shown there.
4. For clips recorded at different times, set the [video starts](TimeAndSync.md#how-the-video-lines-up)
   before adding keys. All editors use sitch frame numbers. **Fit Video Range** on an
   editor's header menu shows the interval of its reference clip. Turn it off to edit
   any frame, including a gap. Use the wheel over a graph to zoom in on nearby keys
   or zoom back out. **Reset Frame Zoom** restores the full range for that graph.

**Reference Video** selects the clip for aspect ratio, lens information, fitting,
display zoom and the graph range. Camera 1 starts with Video 1 and Camera 2 with
Video 2. Additional cameras inherit the current camera's choice.

### Choose the sources

Each look camera has three independent parts. Each part has its own folder in the Camera
menu, and each folder starts with a **source** selector: a drop-down that says what drives
that part.

| Part | Folder | Source selector | What it says |
|---|---|---|---|
| Position | **Camera → Location** | **Position** | Where the camera is |
| Heading | **Camera → Heading** | **Camera Heading** | Which way the camera points |
| Field of view | **Camera → FOV (Zoom)** | **Camera FOV** | How much of the scene the camera sees |

The manual controls under each selector (Lat/Lon/Alt, Pan/Tilt, VFOV and so on) only
drive the camera when the source is **Manual**. **Flight Sim** and **Orbit** also use the
Manual position, as their start point or their center.

When another source drives that part, the manual controls are greyed out but stay visible.
**Pan (Az)**, **Tilt (El)** and **Roll** follow the source on every frame. **Cam [C]
Lat/Lon/Alt** do not: they show an imported track's position at the frame where you
selected it, and they keep the Manual position during Flight Sim and Orbit.

Choose **Manual** again and the heading and field of view stay as the other source left
them. The position does too after an imported track. After Flight Sim or Orbit, the camera
goes back to the Manual position.

### Position sources (Camera → Location → Position)

| Choice | What it does |
|---|---|
| **Manual** | The camera stays at the fixed point in **Cam [C] Lat / Lon / Alt**. This is the default in a new sitch. |
| **Flight Sim** | The camera flies a simple simulated aircraft path. The path starts at the Manual position and is controlled from **Physics → Simple Flight Sim**. See [Flight Sim](#flight-sim). |
| **Orbit** | The camera circles a chosen track or point at a set radius, altitude and period. The settings are in **Camera → Camera Tweaks**. See [Orbit](#orbit). |
| *An imported track* | Each track you import is added to this list. In a new sitch, the first track you import is selected as the camera position. If that first import is one file with two or more tracks, and the file does not say which track is the camera, Sitrec asks first. See [Camera and Target from One File](Tracks.md#camera-and-target-from-one-file). After you set up the camera, time or position yourself, imported tracks do not change them, even after **Remove All Tracks**. |
| *A 3D object* | A 3D object whose **Position** is **Manual** is in this list under its name. Select it to put the camera at the **Lat**, **Lon** and **Alt** of that object. See [Location](SceneObjects.md#location-a-manual-position-or-a-track). |

Holding **Alt+C** with the pointer over a 3D view moves the Manual camera position to the
point under the pointer, and keeps its altitude. If the Position was following an imported track, this switches
it back to **Manual**. **Alt+Shift+C** also puts the camera 7 ft above the ground.

### Heading sources (Camera → Heading → Camera Heading)

| Choice | What it does |
|---|---|
| **Manual** | You aim the camera with **Pan (Az)**, **Tilt (El)** and **Roll**. This is the default. Pan 0 is north, unless **Relative Heading** is on. Tilt 0 is level. |
| **To Target** | The camera points at the target, which is set in the [Target menu](#c-the-target-menu). **Roll** still applies. When one file sets up both the camera and the target, Sitrec selects **To Target** for you. |
| **Celestial Lock** | The camera follows a sky object. Type its name (Moon, Sun, a planet, a named star or a loaded satellite) into **Celestial Object**, lower in the Heading folder. For satellites, a name prefix or NORAD number also works, for example `ISS` or `25544`. Load orbital data for the viewing date first. |
| **Horizon Flare Region** | The camera points toward the Sun's azimuth, just above the horizon, where Starlink horizon flares appear. |
| **Custom Az/El** | The camera follows azimuth and elevation columns from a CSV file. This choice appears only after you import a file with `az` or `el` columns. See [Camera Angle Tracks in Tracks](Tracks.md). |
| *A track with angles* | A track that carries its own pointing angles (a MISB file, for example) adds its own choice. |
| **Star Track** | Appears after the Star Tracker syncs the camera to a solved star field. See [Star Tracker](StarTracker.md). |

**Pan (Az)**, **Tilt (El)**, **Lock Forward Vector**, **Relative Heading**, **Satellite Mode**,
**Rotation** and **Use 0-360 for Pan** only work when **Camera Heading** is **Manual**. They are greyed out for every other
source. **Lock Forward Vector** is also greyed out while **Relative Heading** is on.
**Roll** works for **Manual** and **To Target**, and is greyed out for the others.

### Field of view sources (Camera → FOV (Zoom) → Camera FOV)

| Choice | What it does |
|---|---|
| **Manual** | The field of view comes from **VFOV (deg)** (or HFOV, or 35mm Equiv, which edit the same value). This is the default. |
| *A track or file with FOV* | An imported file with an `fov` or `zoom` column, or a track that carries a field of view, adds its own choice. An `fov` or `zoom` column is selected as soon as it loads. |
| **Star Track** | Appears after the Star Tracker syncs the camera. |

Sitrec stores only the **vertical** field of view. The horizontal field of view and the
35mm equivalent are the same angle, read through the aspect ratio of the frame. See
[FOV (Zoom)](#camera--fov-zoom).

### Other camera modes, in short

- [Cockpit and Passenger Views](AircraftViews.md) put the camera in a pilot's seat
  or at a cabin window. Choose the flight under **Location → Position**, then a seat
  under **Advanced → Camera Tweaks → Camera Position Offset**.
- **Satellite Mode** (**Camera → Heading**) gives screen-space camera movement that works
  better when the camera looks almost straight up or down, for example at a satellite
  overhead. It hides Pan, Tilt and Roll, and shows **Rotation** instead. It only works
  when **Camera Heading** is **Manual**. See [Camera View Modes](satcam.md).
- **Fisheye** (**Camera → FOV (Zoom) → Fisheye**) renders the look view through a real
  fisheye lens curve, for all-sky and meteor cameras and fields of view of 180° or more.
  See [Fisheye (Allsky) Projection](Fisheye.md).
- **Panoramic Camera** (**Camera → FOV (Zoom) → Panoramic Camera**) renders an
  equirectangular view up to 360° wide, with angles spaced evenly across the image. See
  [Panoramic Camera](PanoramicCamera.md).

When Fisheye or Panoramic Camera is on, the normal FOV controls are hidden, because the
lens mode replaces them. Fisheye and Panoramic Camera cannot both be on.

---

## B. The Camera menu, folder by folder

The defaults below are for a new custom sitch. Loading a track, video or photo can change
them. Expand **Advanced** below **FOV (Zoom)** to find **Camera Tweaks**, **Smoothing**
and the other advanced folders.

### Camera → Location

| Control | Default | What it does |
|---|---|---|
| **Position** | Manual | The position source. See [Position sources](#position-sources-camera--location--position). |
| **Cam [C] Lat** | 31.980814 | Latitude of the Manual position, in degrees. You can paste a full "lat, lon" pair in any format (decimal, degrees-minutes-seconds, N/S/E/W, MGRS, or ECEF x,y,z in meters). It fills both boxes. |
| **Cam [C] Lon** | -118.428486 | Longitude of the Manual position, in degrees. |
| **Cam [C] Alt** | 10,000 m (32,808 ft) | Altitude of the Manual position, [above mean sea level (MSL)](GIS.md#three-kinds-of-height). The label shows the current unit. |
| **Above Ground Level** | Off | When on, **Cam [C] Alt** is a height above the ground under the camera, not above sea level. Switching it does not move the camera: **Cam [C] Alt** changes to the same position measured the new way. If the ground under the camera has not loaded yet, the number stays as it is. |
| **Allow Small Altitudes** | Off | The **Cam [C] Alt** slider zooms: when you drag past its left end, its range gets smaller. When this is off, the range stops at 100 ft (30 m), and the slider moves in steps of 1 ft. When it is on, the range can go down to 1 ft, in steps as small as 0.002 ft. A value that you type, or that a file or a lookup sets, is never rounded. |
| **Lookup** | (empty) | Type a place name or coordinates and press Enter. The camera, the terrain and the main view move there. If the text gives no altitude (a place name, or a plain lat, lon), the altitude is set to the ground height there. A lat, lon, alt entry or ECEF x,y,z keeps its own altitude. The serverless build does not have this row: paste the coordinates into **Cam [C] Lat**, set **Cam [C] Alt**, then click **Go To the above position**. A pasted lat, lon does not change the altitude. |
| **Geolocate from IP Address** | — | Sets the position to an approximate location that the ipapi.co web service finds from your IP address. It does not use the browser's location permission. It also turns on **Above Ground Level**, sets **Cam [C] Alt** to 3 m, and moves the terrain and the main view there. |
| **Go To the above position** | — | Moves the main view to look down at the entered position from about 100 km up, and terrain loads there. It does not move the look camera. It is always available, whatever the Position source. |
| **Use Relative Altitude (N m)** | Hidden | Appears when you import a photo that records its height above takeoff (usually a drone photo). It puts the camera at the ground height under it plus that recorded height, instead of the absolute altitude in the photo. The absolute altitude in a drone photo can be less accurate than the relative height. |

The Lat, Lon, Alt, Above Ground Level, Allow Small Altitudes, Lookup and Geolocate controls only work when
**Position** is **Manual**.

#### Flight Sim

Set **Camera → Location → Position** to **Flight Sim** to put the camera on a simulated
aircraft. The aircraft starts at the Manual position (**Cam [C] Lat/Lon/Alt**) and flies at the settings in
**Physics → Simple Flight Sim**: **TAS** (true airspeed, knots, default 500), **Jet
Heading**, **Turn Rate**, **Turn Rate Source**, **Leg Length** (seconds of straight
flight between 180° turns; 0 turns this off), **Transition Time**, **Climb Rate**
(feet per minute) and **Manual Bank**. **Leg Length** and **Transition Time** show only for
the **Manual Turn Rate** source, and **Manual Bank** only for the **Manual Bank** source.

The camera wind (**Physics → Wind**) blows the aircraft along. It is 70 knots from 285° by
default, so set it to 0 for still air.

**Roll View with Bank** (also in **Physics → Simple Flight Sim**, default off) rolls the
look camera by the bank angle of the camera track, so the horizon tilts as a pilot would
see it. The bank angle is calculated from how the camera track turns, assuming a
coordinated turn. It works only when **Camera Heading** is **Manual** or **To Target**.
While it is on, it replaces the **Roll** value.

#### Orbit

Set **Camera → Location → Position** to **Orbit** to fly the camera in a circle. The circle is set in
**Camera → Camera Tweaks** (see [below](#camera--camera-tweaks)). Orbit only moves the
camera. To keep it looking at the center, also set **Camera Heading** to **To Target**
and put the target at the same place with **Alt+Shift+X**, or on the same track.

### Camera → Heading

| Control | Default | What it does |
|---|---|---|
| **Camera Heading** | Manual | The heading source. See [Heading sources](#heading-sources-camera--heading--camera-heading). |
| **Pan (Az)** | 0 | Azimuth in degrees from true north. 0 is north, 90 is east. A magnetic compass differs from this by the local magnetic declination. Manual only. |
| **Tilt (El)** | 0 | Elevation in degrees, from -89 to 89. Positive is up. Manual only. |
| **Roll** | 0 | Roll around the view axis, in degrees. Manual and To Target only. |
| **Lock Forward Vector** | Off | When on, moving the camera does not change the direction it points in space. Pan, Tilt and Roll (or the Satellite Mode angles) change to match the new position, so the stars and other sky objects stay where they are in the view. Changing Pan, Tilt or Roll yourself sets the new direction to hold. Manual only, and not with Relative Heading. |
| **Relative Heading** | Off | When on, Pan 0 looks forward along the track and -90 looks left. In a [cockpit or passenger seat](AircraftViews.md), the angles follow the aircraft, including its pitch and bank. For a ground-locked track with **Road Track** on, Tilt 0 follows the slope of the smoothed road. For other tracks, Tilt is measured from level. Manual only. |
| **Satellite Mode** | Off | Screen-space camera movement for high and low elevation angles. See [Camera View Modes](satcam.md). Manual only. |
| **Rotation** | 0 | Screen-space rotation around the view axis. Shown only in Satellite Mode. Manual only. |
| **Use 0-360 for Pan** | Off | Shows Pan as a 0 to 360 compass bearing instead of -180 to 180. It changes only how the angle is written, not where the camera points. Typing a value above 180 into Pan ticks it for you. Manual only. |
| **Celestial Object** | Moon | The sky object to follow. Shown only when **Camera Heading** is **Celestial Lock**. |
| **Render Camera Use Traverse Track** | Off | Aims the look view at the traverse object (the yellow cube) for display only. The lines of sight, and every traverse solution, still come from the selected Camera Heading, exactly as if this were off. |
| **Roll From MX-Style Camera** | Off | Rolls the look camera as an azimuth-elevation ball turret (WESCAM MX style) would. The roll combines the aircraft's bank and pitch, taken from the camera track, with where the turret is pointing. Unlike a roll-nod pod, such a turret adds no roll in level flight. It works with every heading source, because it changes only the roll. |
| **MX Roll Amount** | 1 | How much of that roll to apply. 1 is an unstabilized two-axis turret. 0 is a fully roll-stabilized turret with a level horizon. Real turrets can be partly stabilized, so set this by matching the horizon tilt in the video. |

If both **Roll From MX-Style Camera** and **Roll View with Bank** are on, the MX-style roll
wins, because it is applied last.

#### The Heading Editor

Edit keys on the [timeline](TimeAndSync.md#editing-camera-keys) or turn on **Show
Heading Editor** in **Camera → Heading → Heading Editor**. Check the folder to apply
the curves. Closing the graph keeps them active. Zero follows the heading source exactly.

- Choose **Pan / Az**, **Tilt / El**, or **Roll** to edit that angle in degrees.
  A channel's checkbox includes or removes its contribution without deleting any keys.
- **Ctrl+click** to add a point. Drag the line or a point to change the offset.
  With **Use Heading Editor** on, dragging in the Look pane edits pan and tilt at
  the current frame. **Sync Keyframes** pairs their frame positions. Roll keeps
  its own keys.
- For a cut, put points on the last frame of one shot and the first frame of the next.
  Visible editor windows contribute diamonds to the timeline. Click a diamond to
  return to a key. **Clear** removes the keys from that editor and can be undone.

#### Turn to a direction with Go To

Press `G` (Go To) and type a direction to turn the look camera to it. Go To sets **Camera
Heading** to **Manual**, sets **Pan (Az)**, and turns off **Relative Heading** and **Satellite
Mode**. **Tilt (El)** does not change. Type the direction alone, or with a place, a date and a
time in any order: `Bingley, June 10, 9pm, looking north`. Go To turns the camera last, after
it moves the camera and sets the time. A paste onto Sitrec does the same.

| Form | Examples |
|---|---|
| A compass word | `north`, `NE` alone; `Bingley north`, `Bingley 9pm west`, `west, Bingley` |
| A word that says "direction" | `looking north`, `look to the north`, `facing NE`, `point the camera south-west`, `due east` |
| Sky and horizon | `to the north`, `in the northern sky`, `over the eastern horizon` |
| Degrees from true north | `270°`, `270 degrees`, `heading 270`, `bearing 045`, `azimuth 90`, `facing 300` |

Go To accepts all 16 compass points, as words (`north-northeast`, `north northeast`) or as
abbreviations (`NNE`). After a word such as `looking`, `facing` or `to the`, one typing error is
allowed: `look norht`, `in the nothern sky`. A compass word alone must be spelled correctly.
An abbreviation needs such a word before it, unless it is the whole text, because `Omaha, NE`
is in Nebraska.

A compass word is part of a place name when another word follows it: `North Carolina`,
`South Bend`, `in the North Sea`. A capitalized compass word right after a capitalized word is
the end of a name: `Key West`, `Bingley North`. In lower case, or after a comma, it is a
direction: `Bingley north`, `Bingley, North`. A compass word, a comma and a US state is a town:
`North, SC`, `West, Texas`. To go to a place and turn, put the direction after the place, or a comma or
`from` after the direction: `Bingley looking north`, `north, Bingley`, `looking north from Bingley`.

Go To declines these:

- `go north` and `move west`, because Go To cannot move the camera in a direction.
- `turn 90 degrees`, because Go To sets a direction and does not turn by an angle.
- Two directions, such as `north and south`.

In chat, a direction needs a word such as `look` or `facing` (`look north`), so that a
one-word reply such as `north` stays a reply. The viewing panel's place search does not take a
direction.

### Camera → FOV (Zoom)

| Control | Default | What it does |
|---|---|---|
| **Camera FOV** | Manual | The FOV source. See [Field of view sources](#field-of-view-sources-camera--fov-zoom--camera-fov). |
| **Use FOV Editor** | Off | Adds the editor curve to the current field of view. |
| **Show FOV Editor** | Off | Shows or hides the FOV Editor window. It is the same setting as **Show → Views → FOV Editor**, so the two checkboxes always agree. See [The FOV Editor](#the-fov-editor). |
| **Export for FOV Editor** | — | Samples the current FOV source on every frame and saves it as a `.fov.json` file of keyframes. Drop that file on Sitrec to load it into the FOV Editor. See [Tracks](Tracks.md). |
| **VFOV (deg)** | 30 | Vertical field of view, across the full height of the frame. This is the value the camera stores. |
| **HFOV (deg)** | from VFOV | Horizontal field of view, across the full width of the frame. It is VFOV read through the **Aspect Ratio**. Editing it sets VFOV to match. |
| **35mm Equiv (mm)** | from VFOV | The lens that would give this field of view on a 36×24 mm full-frame camera, measured across the long side of the frame. Editing it sets HFOV and VFOV to match. The slider range grows when you push past its right end. |
| **Lens (EXIF)** | Hidden | Read only. The real focal length and lens recorded in an imported photo's EXIF data. This is the true focal length on that camera's sensor, not the 35mm equivalent. On a smaller sensor, the 35mm Equiv above is the larger number. |
| **Aspect Ratio** | from the view | Read only. Width divided by height of the frame that VFOV and HFOV refer to. With **Lock Aspect** on and a video loaded, it is the video's shape, shown with the video's own pixel dimensions. With **Lock Aspect** on and no video, it is the locked value. With **Lock Aspect** off, it follows the look view pane. |
| **Lock Aspect** | Off | Holds the aspect ratio fixed, so HFOV does not change when you resize the window. Loading a video turns it on at the video's aspect, because the video defines the frame. Turn it off to give HFOV for the look view pane instead. Turning it on again locks to the video's aspect if a video is loaded, and to the pane's current aspect if not. Turning it on or off does not move the camera, because VFOV is the value the camera stores. When you remove the video, the setting from before the video comes back, unless you turned the lock off. |
| **Fisheye** (folder) | Off | See [Fisheye (Allsky) Projection](Fisheye.md). |
| **Panoramic Camera** (folder) | Off | See [Panoramic Camera](PanoramicCamera.md). |

VFOV, HFOV and 35mm Equiv only work when **Camera FOV** is **Manual**.

**Lock Aspect** is not the same as **Match Video Aspect** (below). Lock Aspect changes what
the FOV numbers mean. Match Video Aspect changes how the look view is drawn.

#### The FOV Editor

The graph and [timeline](TimeAndSync.md#editing-camera-keys) show the vertical FOV
**offset** in degrees. Sitrec adds it to the **Camera FOV** source. At 20° an offset
of −8° gives a 12° view. Positive offsets widen the view.

1. Select a camera. In **Camera → FOV (Zoom)**, choose a source and set the initial
   framing. Open **FOV Editor**, turn on **Show FOV Editor** and tick **Use FOV Editor**
   on the folder.
2. Go to the first frame of the zoom. **Ctrl+click** in the graph to place a point.
   Put it on zero if the base framing already matches.
3. Add a point at the end of the zoom. Drag it until the scene matches the video.
   Add points in between if the zoom changes speed.
4. Scrub through the shot. The offset changes linearly between points and holds
   steady outside the first and last points. Turn **Use FOV Editor** off to compare
   with the base source. Closing the window leaves the offset in use.

| To do this | Do this |
|---|---|
| Add a point | **Ctrl+click** in the graph. On a Mac, **Cmd+click** also works. |
| Move a point | Drag it. A point cannot move past the points on each side of it. |
| Move a line | Drag it, and the points at its two ends move together. If you drag a flat line up or down and the line next to it is also flat, Sitrec adds a point one frame in from that end, so the next line stays where it is. |
| Delete a point | Right-click it and select **Delete Point**. You cannot delete the only point. |
| Snap a point | With **Default Snap** off (the default), a dragged point snaps to the height of another point and to the current frame when it comes near them, and a red dashed line shows the snap. Hold **Shift** while you drag to move only horizontally or only vertically instead. **Default Snap**, in the menu on the editor's header, swaps the two modes. |
| Change the current frame | Drag the yellow line. |
| Change the In or Out frame | Drag the green (In) or red (Out) line. |
| Change the FOV scale | Drag the slider at the right edge. It changes the vertical scale around zero and leaves the points in place. |
| Move the window | Drag its header, or drag in the margin around the graph. |
| Undo an edit | **Ctrl+Z** (**Cmd+Z** on a Mac). |

A point after the last frame of the sitch, for example after you shorten the video, is drawn
faded and is not used.

The points are saved with the sitch. To copy them to a different sitch, click **Export for
FOV Editor**, select the destination camera, then drop the `.fov.json` file on Sitrec. See
[Sitrec Camera FOV in Tracks](Tracks.md#sitrec-camera-fov-fovjson).

### Camera → Lens

Hidden until the Star Tracker has fitted a lens. It then shows the fitted lens model. See
[Star Tracker](StarTracker.md).

### Camera → Camera Tweaks

Less common adjustments.

| Control | Default | What it does |
|---|---|---|
| **Free Look Camera** | Off | Fly the look camera by hand, like the main view camera. While it is on, the Location and Heading sources are suspended, but the field of view is not. Where you fly to is written into the Manual position. If **Position** was an imported track, your first move changes it to **Manual**, so the camera stays there when you turn Free Look off. With Flight Sim or Orbit, **Position** does not change: the camera goes back to that source, which now uses the moved Manual position. Touching a control in Location or Heading turns it off. See [User Interface](UserInterface.md). |
| **Switch to Ground Track at** | 0 | 0 turns this off. At any other frame, Sitrec finds where the camera's line of sight meets the ground at that frame, and aims at that ground point for every later frame. With refraction on, the line of sight is the straight line, and the camera aims at where the point is drawn (see [Atmospheric Refraction](Refraction.md#cameras-that-point-at-a-target)). |
| **Look View Orthographic** | Off | Draws the look view with a parallel (orthographic) projection instead of perspective. The size matches the current framing at the ground and scales as the camera moves. |
| **Main View Orthographic** | Off | The same, for the main view. |
| **Main Near Plane (m)** | 1 | Near clipping distance of the main view camera. Increase it to slice through buildings or terrain in front of the camera. Useful in orthographic mode. |
| **Look Y-comp** | 1 | Stretches the look view's frustum vertically, to fit more into the same height. This distorts the view. 1 is off. |
| **xOffset**, **yOffset** | 0 | Turn the look view off-center by this many degrees, horizontally or vertically (-20 to 20). Useful when the tracked object is not at the center of the video frame. |
| **Near Plane (m)** | 0.1 | Near clipping distance of the look camera. Sometimes useful for very close objects, or to cut out near objects. |
| **Camera Position Offset** (folder) | Manual offset, X/Y/Z = 0 | Choose a [cockpit or passenger seat](AircraftViews.md) or move the camera relative to its path. Positive X is right, Y is up, and Z is forward. Uses feet or meters according to your small-distance units. The offsets follow the path's heading and slope independently of Pan and Tilt, and are saved with the camera. On a ground-locked track without **Road Track** they stay level. The track and model stay in place. |
| **Diffraction Glare** (folder) | — | Adds glare from an imported point spread function. See [Diffraction Glare](DiffractionGlare.md). |
| **Orbit Target** | Manual Camera | What the Orbit position circles. **Manual Camera** is the Manual camera position (**Cam [C] Lat/Lon**). Imported tracks are added to the list, and so is a 3D object whose **Position** is **Manual**. |
| **Orbit Radius (m)** | 5000 | Radius of the circle, in meters. |
| **Orbit Altitude (m)** | 1000 | Altitude of the camera while orbiting, in meters above the WGS84 ellipsoid (HAE). This is not sea level; the two differ by the local geoid offset, up to about 100 m. |
| **Start Angle (°)** | 0 | Compass bearing from the center to the camera at frame 0. 0 is north, 90 is east. |
| **Orbit Period (s)** | 120 | Seconds for one full circle, from 60 to 300. The camera moves clockwise as seen from above. |

The orbit settings only have an effect when **Camera → Location → Position** is **Orbit**.
The Orbit Radius, Altitude and Period controls always use meters and seconds, whatever
your unit setting.

For a road camera, lock the track to **Ground** at zero height, turn on
[Road Track](Tracks.md#altitude-adjustments), enable **Relative Heading**, and set
**Offset Y** to the camera's height in the cabin. With Pan and Tilt near zero, the
camera looks along the road and pitches with the smoothed road's slope. Without Road
Track, Tilt is measured from level and the offsets stay level, because the raw ground
heights along the path change from frame to frame. X and Z let you move the camera
sideways or forward within the vehicle. These offsets use the path's direction; they
do not depend on a model's size or banking animation.

### Cockpit and passenger views

Select the Look camera, then choose the flight under **Camera → Location → Position**.
Open **Camera → Advanced → Camera Tweaks → Camera Position Offset**.

| Control | What it does |
|---|---|
| **Aircraft view** | **Cockpit view** looks ahead. **Passenger view** aims through a side window. **Manual offset** leaves the cabin and restores the previous offsets, heading and zoom. |
| **Track aircraft** | Shows the model shared by all cameras on this track. Change the model under **Objects**. Only cameras without a model on their path have an **Aircraft** picker. |
| **Seat** | Sets the eye position, aim and field of view. Try **737-300 · Classic** and **12A** for a view over the left wing. |
| **Offset X, Y, Z** | Move the eye right, up or forward as you increase the value. Choose the seat first, since changing seats resets all three. |
| **Window cleanliness (%)** | Starts at 95. Lower it to add dust and wipe marks. At 100 the glass is clear. |

See the illustrated [Cockpit and Passenger Views](AircraftViews.md) guide for
the seat plan, the designer preview and [two cameras on one flight](AircraftViews.md#two-cameras-on-one-flight).
Each camera needs its own **Position** selection. A camera on **Manual** stays
in place even with the cockpit visible.

### Camera → Smoothing

Smoothing for the camera position track (whatever the **Position** source is). It is
closed by default.

| Control | Default | What it does |
|---|---|---|
| **Smoothing Method** | savgol | none, moving, movingPolyEdge, sliding, savgol, spline or timed. See [Smoothing and interpolation](Tracks.md#smoothing-and-interpolation). |
| **Camera Smooth Window** | 20 | Window size, in frames. Larger is smoother. |
| **Camera SavGol Poly Order** | 3 | Polynomial degree for savgol, spline and timed. |
| **Camera Edge Fit Order** | 2 | Polynomial order of the fit at the ends of the track. |
| **Camera Edge Fit Window** | 100 | Window size of the fit at the ends of the track. |
| **Camera Catmull Intervals** | 20 | Control spacing for spline and timed. |

Only the controls that the selected method uses are shown. This smoothing is on by default.
It makes the camera move smoothly, but it also changes the data. To turn it off, set
**Smoothing Method** to none. An imported track also has its own smoothing, in the track's
folder. See [Tracks](Tracks.md). A seat on a linked aircraft follows its track
directly so the camera stays inside the cabin. Use the track's own smoothing
controls to adjust that flight.

### Camera → Tracking Wobble

Simulates a person keeping the camera on the target by hand. The aim drifts off center,
and when the drift passes **Amplitude**, the operator reacts and moves the camera back
toward center, not perfectly. It is added on top of the selected Camera Heading. The
wobble is repeatable: the same seed always gives the same pattern.

| Control | Default | What it does |
|---|---|---|
| **Tracking Wobble** (title checkbox) | Off | Turns the simulation on. |
| **Amplitude (deg)** | 0.5 | How far off center the aim drifts before the operator reacts. |
| **Drift Speed (deg/s)** | 0.3 | Random drift rate away from the target. |
| **Reaction Time (s)** | 0.4 | Delay between noticing the drift and starting the correction. |
| **Recenter Speed (deg/s)** | 2 | How fast the operator moves the camera back. |
| **Recenter Accuracy** | 0.7 | 1 stops the correction exactly on center. Lower values leave some error. |
| **Random Seed** | 1 | Change it for a different, but still repeatable, pattern. |

### Camera → Fit Camera to Points

Recovers an unknown camera position, heading and field of view from landmarks: points on
the video that you match to places in the world. It needs a loaded video.

1. Stop on a frame that shows landmarks you can identify, and tick the checkbox on the
   **Fit Camera to Points** title line.
2. Click a landmark on the video. Sitrec adds a control point, with one marker on the video
   and one on the ground.
3. In the main view or the look view, drag the ground marker to the real place of that
   landmark. A control point gives no information until you do this.
4. Do the same for more landmarks, spread across the frame. With the default settings, a
   fit needs at least 3 points.
5. Click **Fit Now**. Sitrec writes the result into the Manual position, **Pan (Az)**,
   **Tilt (El)** and **VFOV (deg)**. It also sets **Position**, **Camera Heading** and
   **Camera FOV** to **Manual**, so a camera that followed a track stops following it. If
   you already know the position or the field of view, tick **Lock Position** or **Lock
   FOV** first. A locked part keeps its source.
6. Read the result. **Residual** is the typical distance, in video pixels, between each
   video marker and the place where the fitted camera sees its ground point. **Observability**
   says if the points can fix all the values. A small residual alone does not show that the
   camera is right, so also compare the look view with the video.

![The Fit Camera to Points folder with a Residual of 2.97 px, beside the video view and the look view, which show the same seven numbered control points, and a small main view, which shows five of them](docimages/camera-fit-to-points.jpg)
*A fit on seven control points. The folder is dragged out of the Camera menu, and the views are rearranged so that all of them show. The video view (top right) holds one frame that Sitrec rendered from a known camera position, imported as a **Video Image**. Each video marker is a few pixels from its exact place, so that the fit has a residual. The look view is below the video view, and the main view is at the bottom left. A control point has the same number and color in all the views. In the video view, the rings are the video markers, and the value beside each ring is the residual of that point, shown after a fit. In the look view and the main view, the rings are the ground markers. In the main view, **Show Sight Lines** draws a colored line from the camera to each ground marker. Points 4 and 5 are outside the main view, so only their sight lines show there. The cyan lines with no ring are the frustum. Here, **Residual** is 2.97 px, and **Observability** is Good (position +/-73 m). The +/-73 m is an approximate error estimate from the fit, not a limit on the error. Here, the fitted camera is farther than that from the known position.*

To drive this tool from a script, see [Fit Points API](FitPointsAPI.md).

### Camera → Match Skyline

See [Camera → Match Terrain](MatchSkylineAPI.md#match-terrain).

Finds the camera position, heading, tilt and field of view from the shape of the horizon in
the video. It needs a loaded video or image that shows hills or mountains against the sky,
and an elevation source (**Terrain → Elevation Type**, not **Flat**). It needs no landmarks.

The line where the sky ends is the outline of the terrain, seen from one place in one
direction through one lens. The work has two steps, each with its button. **Detect Skyline**
finds that line in the current frame. **Match Skyline** searches the terrain around the
camera for the place and the pose that give the same line. Between the two, you can correct
the line by hand.

The tool is off until you tick the checkbox in the title of the **Match Skyline** folder.
When it is off, the rows of the folder do nothing, and its lines on the video and its grid in
the main view are hidden. Clear the checkbox to remove all of them from the views; your line,
your changes to it and the last results are kept, and show again when you tick it. If a
search runs when you clear the checkbox, the search stops.

1. Tick the checkbox in the title of the **Match Skyline** folder.
2. Put the camera near the place where the picture was taken: within **Search Radius** of
   it. Set the camera's height above the ground (**Location → Above Ground Level**). The
   search keeps this height at each place that it tries.
3. Set **VFOV (deg)** to an approximate value. The search covers from one third of it to
   three times it. If you know the lens, set the correct value and tick **Lock FOV**. If the
   look view uses the [Fisheye](Fisheye.md) or the [Panoramic Camera](PanoramicCamera.md),
   set that lens instead (see [The lens](#the-lens)). For a photo or a video from a camera in
   the hand, keep **Lock Roll** clear (see
   [A camera that is not level](#a-camera-that-is-not-level)).
4. Stop on a frame that shows the skyline, and click **Detect Skyline**. A yellow line
   shows on the video: the skyline that Sitrec found. Look at it. If it is not on the
   terrain in some places, correct it with [the Skyline Editor](#the-skyline-editor).
5. Click **Match Skyline**. The search uses the yellow line as it is on the video. If no
   time was set in the sitch (with the time controls, or from a photo or video with a
   creation time, a track or a saved sitch), the search first sets the time to 12:00 at the
   camera's place, so that the look view shows the terrain in daylight. **Status** then
   says so.
   **Progress (%)** and **Status** show the progress, and a bar shows along the bottom of
   the video. During the search, the cyan line on the video is the best match found up to
   that time, so you can see it move onto the ridge. The main view shows where the search
   looks: see [The search grid](#the-search-grid). The time depends on **Search Radius**: see
   [How long a search takes](#how-long-a-search-takes).
6. Sitrec writes the best match into the Manual position, **Pan (Az)**, **Tilt (El)** and
   **VFOV (deg)**, and sets **Position**, **Camera Heading** and **Camera FOV** to **Manual**.
   Through the Fisheye or the Panoramic Camera, it writes the FOV of that lens in place of
   **VFOV (deg)**, and does not change **Camera FOV**. Undo puts the camera back.
7. Read the result, and compare the look view with the video. The cyan line is the horizon
   of the terrain as the matched camera sees it. Where the yellow line and the cyan line are
   together, the match explains the picture. If they are not, correct the yellow line, or
   change the settings, and click **Match Skyline** again.

If you click **Match Skyline** when there is no yellow line, Sitrec detects the line first.
It also detects the line again if you moved to a different frame and made no changes to the
line by hand. In all other cases the line stays as it is until you click **Detect Skyline**.

![The main view on the left shows a camera in a valley town with its frustum toward the north-west. At the top right, the video view shows a picture of a mountain ridge behind a town and an airport, with a thin line along the top of the ridge. At the bottom right, the look view shows the same ridge, town and flat ground.](docimages/camera-match-skyline.jpg)
*A match on a picture of terrain that Sitrec rendered, imported as a **Video Image**. Before the match, the camera was 637 m away, pointed north, with a field of view of 24.6°. The match put it at a heading of 327.5° with a field of view of 14.7°. In the video view (top right), the yellow and cyan lines are together along the ridge. The look view (bottom right) now shows the same ridge and town as the picture. **Result** was "100% of the skyline to 0.5 px, position within about 170 m".*

**Result** gives three values. The percentage is the part of the picture's skyline that the
matched camera explains. Where a roof, a tree or a mast is in front of the hills, the yellow
line follows that object, and the match does not try to explain it: 46% is a good match for
a street with buildings on each side. A part counts as explained when the two lines are within
a few pixels of each other. That tolerance is larger for hills near the camera: the elevation
data has errors of a few meters, and a near hill makes those errors larger in the picture. The
pixel value is how near the two lines are along the part that is explained. The position value
shows how far away another place gives almost the same match.

A distant skyline fixes the heading and the field of view accurately, but not the position.
If you move the camera along its line of sight and change the field of view a little, a
skyline 10 km away looks almost the same. Hills near the camera fix the position much
better. If you know the position, tick **Lock Position**.

Among places along the line of sight that match equally well, the search takes the one with
an open view. The match does not use ground less than 100 m from the camera for the skyline,
because the elevation data is not accurate enough at that distance. A camera just behind the
top of its own hill thus sees the same distant skyline as a camera on the top. But the top
hides the slopes below the skyline that the picture shows. Only the view just under the
skyline counts: ground lower in the picture is often in a photograph, and it costs nothing.
A place where the ground near the camera rises above the skyline counts as wrong in those
parts of the skyline, because the picture would then show that ground as its skyline. When the
ground near the camera hides 5% or more of the view under the skyline, **Result** says so, for
example "near ground hides 30% of the view under the skyline".

A skyline with little shape can match in more than one place. **Match** then shows more than
one candidate, each with a different heading or field of view. Click **Next Match** to apply
each one, and compare each with the video.

The candidates are in order of how well they fit, best first. The percentage in **Result**
can be higher for a later candidate. Each candidate's percentage uses that candidate's own
tolerances, and a candidate whose skyline is near the camera gets larger ones. A match on a
point that can be off by 6 pixels tells less than a match on a point that must be within
1.5 pixels, so the order gives it less credit. The order also checks the shape of the whole
line with a much larger tolerance (12 pixels). A horizon that is almost level can lie on half
of a skyline and miss its highest peak by 20 pixels: it then comes after a horizon that
follows the peaks, although each misses the line by more than 1.5 pixels in many places.
Compare the pixel values too: a candidate with a larger pixel value fits the line less
closely.

#### The Skyline Editor

The search can only be as good as the yellow line. Where the line is wrong, correct it by
hand before you click **Match Skyline**. Tick **Skyline Editor**: the pointer on the video
becomes a green circle, and the two mouse buttons become two tools.

Each tool works on the columns under the circle: from the left edge of the circle to its
right edge, at all heights.

- **Left button: push up.** In those columns, all of the line that is in the circle or below
  it moves up to the top edge of the circle. Thus the circle does not have to touch the line:
  put the circle where the terrain is, with its top edge on the terrain, and the line comes
  up to it. Drag the circle along the terrain to put a length of the line on it. Use this
  where the line is on trees, or below the true skyline because of haze.
- **Shift + left button: push down.** All of the line that is in the circle or above it
  moves down to the bottom edge of the circle. Use this where the line is above the terrain,
  for example on a cloud that is in front of the skyline but that you can see past.
- **Right button: place.** All of the line in those columns, above or below the circle,
  moves to the horizontal center line of the circle. Where Sitrec found no line, this makes
  one. Drag the circle along the terrain to draw the line there.
- **Shift + right button: make inactive.** Drag the circle across the columns where the line
  is not on terrain and the terrain behind is hidden, such as a roof or a tree. All of the
  line in those columns moves to the center line of the circle and becomes inactive. An
  inactive part is red, and the search does not use it. Use it also where the line follows a
  nearer ridge in front of more distant hills: do not move the line down onto the ridge.
  Sitrec does not know that you want to leave out the distant hills, and a lower **Max
  Terrain Range (km)** does not reliably remove them. It cuts the terrain at that distance,
  and the part of the hills that is nearer stays above your line.
- **A red part becomes active again** when a push up, a push down or a place (with no Shift)
  moves it.

**[** and **]** change **Brush Size**, as for the mask brush. Each drag is one step of Undo,
and Escape during a drag cancels that drag. **Match Skyline** uses the line as you left it.

![A drawn test picture in the video view: blue sky above brown hills, with a dark building that stands above the hills. A yellow line follows the top of the hills and goes through the bottom of a clump of trees. The yellow line stops at each side of the building. Between its two ends, a level red line crosses the building below its roof. A green circle is on the right end of the red line.](docimages/camera-skyline-editor.jpg)
*The Skyline Editor on a drawn test picture. The line that Sitrec found went over the clump of trees and over the building. Left of center, the line was pushed down with Shift, off the trees and onto the ridge. A drag with Shift and the right button across the building made its columns inactive: that part of the line moved to the center line of the circle, and is red. The green circle is the cursor, at the end of that drag.*

The changes stay until you click **Detect Skyline** again, which gives the line of the
picture with no changes. Undo brings the changes back. The changes are saved with the sitch,
and Sitrec puts them back on the line after a load. Thus, before you match a different view
(a different frame of a camera that moves, or a different video), click **Detect Skyline**.

If **Detect Skyline** cannot find the skyline (haze, or sky and ground of almost the same
color), click **Flatten Skyline**. It replaces the line with a level line across the middle
of the frame, all of it active. Then shape that line with the Skyline Editor: push it up and
down onto the terrain, and make inactive the parts that you do not shape. Shape it with care,
with the video zoomed in. In a test on a skyline that rose and fell by 12 pixels, a line that
was wrong by 2 pixels gave the correct camera, and a line that was wrong by 4 pixels gave an
incorrect one. A skyline with more rise and fall permits a larger error.

The **Skyline Editor** switch is saved with the sitch, as **Edit Mask** is.

The video mask and the Skyline Editor do different work. The mask hides a part of the
picture before Sitrec finds the line. The editor corrects the line after Sitrec found it.
Only one of the two brushes can be on: **Edit Mask** turns the Skyline Editor off.

| Control | Default | What it does |
|---|---|---|
| Checkbox in the folder title | Off | Turns the tool on or off. When off, the rows do nothing, a search stops, the Skyline Editor goes off, and the lines and the search grid are hidden. Your line, your changes to it and the last results are kept. A sitch saved with the tool on opens with it on. |
| **Detect Skyline** | — | Finds the skyline in the current frame and draws it on the video in yellow, with no search. It removes the changes made with the Skyline Editor. Undo brings them back. |
| **Flatten Skyline** | — | Replaces the line with a level line across the middle of the frame, for you to shape with the Skyline Editor. Undo takes it back. |
| **Skyline Editor** | Off | Lets you correct the yellow line on the video. See [The Skyline Editor](#the-skyline-editor). |
| **Brush Size** | 4% of the video height | The radius of the Skyline Editor's cursor, in video pixels. The maximum increases with the resolution of the video. |
| **Match Skyline** | — | Searches with the yellow line as it is on the video, and applies the best match to the camera. Detects the line first if there is none. |
| **Stop** | — | Stops a search. The camera does not change. |
| **Clear Search Results** | — | Removes the search grid (the preview shows again), the cyan line and the **Result** and **Match** values of the last search. The camera stays where the search put it (Undo takes it back). The yellow line and your changes to it stay. |
| **Search Radius** | 10 km | How far from its current position the camera can be, from 1 km to 100 km. It uses the selected large units (nautical miles, miles, kilometers, or feet), and the name of the row shows the unit. A larger radius takes longer: see [How long a search takes](#how-long-a-search-takes). |
| **Grid Spacing** | 350 m | The largest distance between two places of the first search grid, from 10 m to 1,000 m. It uses the selected small units (meters or feet). For a camera in a narrow valley, use 100 m or less if the default does not find it: see [A camera in a narrow valley](#a-camera-in-a-narrow-valley). Half the spacing makes a search take approximately four times as long. More than 350 m searches differently: see [Places as cells](#places-as-cells). |
| **Terrain Resolution** | 0 | The largest distance between elevation points over the search area, from 0 to 100 m, in the selected small units. 0 lets the search choose. See [Elevation data](#elevation-data). |
| **Lock Position** | Off | Keeps the camera position, and finds only the heading, the tilt and the field of view. |
| **Lock FOV** | Off | Keeps the current field of view of the look view's lens. The search is faster. See [The lens](#the-lens). |
| **Lock Roll** | Off | Keeps the current roll. With this clear, the search finds the roll, to a maximum of 5° from the current roll. Tick it only for a picture that you know is level. See [A camera that is not level](#a-camera-that-is-not-level). |
| **FOV Search (x)** | 3 | With **Lock FOV** off, the field of view is searched from the current value divided by this, to the current value multiplied by this. |
| **Heading Search (+/- deg)** | 180 | How far each side of the current heading to search. 180 searches all headings. A smaller value is faster. |
| **Max Terrain Range (km)** | 100 | How far from the camera Sitrec looks for terrain. Increase it if the skyline is a distant mountain range. |
| **Lidar Check** | Off | After the search, fits the best answers again on a lidar survey of the ground, where one covers them. England only. See [Lidar Check](#lidar-check). |
| **Use Video Mask** | On | Ignores the parts of the frame that the video mask covers. Paint the mask over buildings, trees and captions that are in front of the skyline. See [Masking](Masking.md). Clear this if the mask covers the ground for a different tool. |
| **Show Skyline** | On | Shows the yellow and cyan lines on the video. |
| **Show Search Grid** | On | Draws the search on the terrain in the main view, and before a search a preview of the circle and the grid. See [The search grid](#the-search-grid). |
| **Next Match** | — | Applies the next candidate of the last search. |
| **Progress (%)** | 0 | How much of the search is done. |
| **Status** | Off | What the search does now, or how the last search ended. |
| **Result** | - | See above. |
| **Match** | - | The candidate that the camera has now, and the number of candidates. |

#### A camera that is not level

A camera in the hand is not level: one or two degrees of roll is usual. The roll turns the
picture, so that one end of the skyline is too high and the other end is too low. If the
skyline is a ridge with little rise and fall, that lean is larger than the shape of the
ridge. In a test on a street photo, the camera had a roll of 1.0°. With **Lock Roll** on,
the search put the camera 8 km from the correct place. With **Lock Roll** off, it put the
camera 37 m from the place that was set by hand, and **Result** was "84% of the skyline to
0.8 px".

Thus **Lock Roll** is off by default. Tick it only when you know that the picture is level:
for example, a picture that Sitrec rendered.

#### The lens

The search uses the lens that the look view draws with: the camera's own lens, the
[Fisheye](Fisheye.md) when **Fisheye Lens** is ticked, or the
[Panoramic Camera](PanoramicCamera.md) when it is on. Thus the cyan line on the video and the
skyline in the look view agree for each lens.

| Look view | FOV that the search starts from, and that a match writes |
|---|---|
| Camera | **VFOV (deg)** |
| Fisheye | **Fisheye FOV °** |
| Panoramic Camera | **Panorama HFOV °** |

With **Lock FOV** clear, the search changes only that FOV, and keeps it in the range of its
row (for **Fisheye FOV °**, 10° to the largest value that the **Projection** allows). The fisheye's **Projection**,
**Curve k**, **Circle Size %**, **Center X %**, **Center Y %** and **Roll °** stay as they
are, so set them before the search. For an allsky camera, the
[Star Tracker](Fisheye.md#star-tracker) sets them from the stars. Through the Fisheye or the
Panoramic Camera, **FOV Search (x)** applies to the focal length: for the panorama this is
the same range of **Panorama HFOV °**, and for a fisheye that is not very wide it is near the
same range of **Fisheye FOV °**.

With **Show Image Circle** ticked, the look view is black outside the image circle, and the
search does not use the part of the skyline that is there.

The search measures the skyline in the pixels of the video, and takes the look view to have
the same framing. Set the look view to the same shape as the video.

A candidate is correct only through the lens that the search used. If you change the lens
after the search (turn the Fisheye or the Panoramic Camera on or off, or change the
**Projection**, **Curve k**, **Circle Size %**, **Center X %**, **Center Y %** or **Roll °**,
or the FOV with **Lock FOV** ticked), **Next Match** does not apply a candidate, and
**Status** says why. Click **Match Skyline** again.

An orthographic look camera has no skyline to match. Clear **Look View Orthographic** before
the search. This does not apply when the Fisheye or the Panoramic Camera is on: they draw
through their own projections.

#### The search grid

With **Show Search Grid** on, Sitrec draws the search on the terrain in the main view while
**Match Skyline** runs. Use it to see where the search looked, and what it found there.

Before a search, and whenever the tool is on, the main view shows a preview: the white circle
of **Search Radius** round the camera, and the first grid that a search would try there, in
gray. Use it to set **Search Radius** and **Grid Spacing**: it changes as you change them, and
it moves with the camera. The spacing of the lines is the spacing that a search uses, which can
be wider than **Grid Spacing** for a small radius or a very large grid. With **Lock Position**
on, there is no grid, because the search tries only the camera's own place.

- The white circle is **Search Radius**.
- The first grid is a net of lines. Each crossing of two lines is a place that the search
  tries. A place that is not tried yet is gray. A place that was tried has a color for its
  result: dark blue explains nothing of the skyline, then red, then yellow, and white is the
  best place up to that time. With a radius of more than 5 km, the places that the second
  pass does not try stay gray.
- Each refinement is a small grid of three lines by three lines around each of the best
  places, at half the spacing of the grid before it. The colors are orange, pink, cyan and
  green, from the largest to the smallest.
- The green ring is the answer. Its radius is the position value of **Result** (15 m at the
  minimum).

The lines show through the terrain. The grid of a search stays until the next search, until
you change **Search Radius**, **Grid Spacing** or **Lock Position**, or until you click
**Clear Search Results**. Then the preview shows again. It is not saved.

![At the left, the Match Skyline folder, with a tick in the checkbox in its title, Search Radius at 6.2 mi, and Lock Roll clear. At the right, the main view looks north over a city in a valley and the mountains around it. A white circle encloses a net of thin lines on the terrain. Most of the lines are gray or dark blue, and some are red. Small orange and pink grids are at about ten places in the circle. A cyan line crosses the circle from the center: the edge of the camera's view.](docimages/camera-skyline-search-grid.jpg)
*The search grid after a match on a photo taken in a street in Cusco, with a Search Radius of 10 km (6.2 mi). The search first tried one place in four; the gray lines are places that it then did not need to try. The red lines are places that explained part of the skyline, and the dark blue lines are places that explained almost none of it. The small orange and pink grids are the first two refinements, round the best places. The answer is at the center, 37 m from the camera that was set by hand.*

Use the grid to find why a search went wrong. If the answer is far from where you know the
camera was, look at the grid near that place. If the lines there are dark blue, the correct
place did not explain the skyline: the line is wrong in some places, or the camera is not
level (see [A camera that is not level](#a-camera-that-is-not-level)). If the lines there are
gray, the search did not try that place: with a **Search Radius** of 5 km or less, it tries
every place. If the lines there are red or yellow but the answer is somewhere else, another
place explained the skyline better: a smaller **Search Radius** or a narrower **Heading
Search** removes it from the search.

#### How long a search takes

The places that Sitrec tries are **Grid Spacing** apart at most (350 m by default), for all
values of **Search Radius**. Thus the number of places increases with the square of the
radius, and with the square of one divided by the spacing. These times are from a computer
with 14 processor cores, for a skyline with clear shape, with the default settings:

| Search Radius | Places in the search area | Time |
|---|---|---|
| 2 km | 400 | 4 s |
| 10 km | 2,600 | 28 s |
| 50 km | 64,000 | 1 minute 40 s |
| 100 km | 256,000 | 4 minutes |

With a radius of more than 5 km, the search uses all the processor cores but one, to a
maximum of 12, and it tries each place as a square of ground: see
[Places as cells](#places-as-cells).

These times are with **Lock Roll** on. With **Lock Roll** off, a search takes 15 to 20%
longer. **Lock FOV** and a small **Heading Search (+/- deg)** each make a search faster.
**Stop** stops a search at any time.

A search with a large radius is reliable only for a skyline with clear shape. A ridge that
is almost level, or a skyline that buildings hide for a large part, can match as well in
more than one place in a large area. For such a picture, use a small radius, or set the
field of view and tick **Lock FOV**.

#### Places as cells

With a **Search Radius** of more than 5 km, or a **Grid Spacing** of more than 350 m
(1,148 ft), each place of the grid stands for a square of ground (a cell), which can hold a
summit and a valley. The terrain of a large search is coarse. It can make a summit tens of
meters too low, so a camera at the correct place can see the wrong view on it, and it rounds
off a near ridge. Thus such a search is different:

1. It tries every place of the grid two times: at the center of its cell, and at the
   highest ground of the cell with the ground of the cell itself left out (the view that a
   camera on top of the cell has).
2. It tries the best 300 cells again, at 11 points in each cell.
3. It loads finer terrain round the best 30 cells, and tries them again.

An example: a photo taken on the summit of Great Gable, in the English Lake District, and a
search of 60 miles (96.6 km) with a **Grid Spacing** of 3,000 ft (914 m), from a start
14.7 km from the camera. The search found the camera 16 m from its true position, with the
correct heading and field of view, in 49 s, on a computer with 14 processor cores.

With the default **Grid Spacing** of 350 m and a radius of 50 km, from the same start, the
search found the camera 25 m from its true position in 1 minute 40 s. A larger **Grid
Spacing** has fewer places, so it searches a large area in less time. Always compare the
candidates with the video: this way of searching has been tested on a small number of photos
only.

#### A camera in a narrow valley

When the hills that make the skyline are near the camera, the skyline changes quickly as
the camera moves. With ridges 1 km away, a place 150 m from the camera can look like a
different valley, and a place in another valley can look more like the picture. A search
with a radius of more than 5 km tries its best places again, more closely and on finer
terrain (see [Places as cells](#places-as-cells)), and this can find such a camera.

An example: a photo taken in a valley in the English Lake District, with ridges 1.1 km to
3.7 km away, and a search of 30 km round the middle of the Lake District, with the default
settings. The search found the correct valley, heading and field of view in 33 s.

If the answer does not match the picture:

- Set **Grid Spacing** to 100 m or less, so that some place of the search is near the
  camera.
- For a **Search Radius** of more than about 10 km, also set **Terrain Resolution** to 25 m
  or less. With 0, a large search uses elevation points about 40 m to 80 m apart, which round off
  the near ridges.

A different valley of a similar shape can match almost as well through a different lens. In
the example, a valley 6 km away explained the skyline almost as well as the correct valley,
with a vertical field of view of 43.7° in place of 26.4°. If you know the lens of the camera,
set the field of view and tick **Lock FOV**. Compare the cyan line with the yellow line on the
video, and compare the candidates, before you decide.

In England, tick **Lidar Check** as well. On lidar, the small crags of a near ridge tell the
two valleys apart: see [Lidar Check](#lidar-check).

#### Lidar Check

Elevation tiles have a height every 5 m to 30 m, and the heights are correct to a few
meters. That rounds off the small crags of a ridge 1 km or 2 km from the camera, so two
valleys of a similar shape can get almost the same score. A lidar survey has a height every
meter, correct to approximately 15 cm, and shows those crags. On the survey, the correct
valley matches the skyline closely and the wrong valley does not.

With **Lidar Check** ticked, after the search Sitrec:

1. Takes each answer that scores nearly as well as the best (a cost up to 1.5 times the lowest).
2. Gets lidar for the ground near the camera and for the ridges that make the skyline, to
   8 km from the camera.
3. Fits each of these answers again on the lidar, if the lidar covers almost all (95%) of the
   ground that the answer needs.
4. Puts the answers that it fitted on lidar in order among themselves, in the places that they
   had in the list. An answer that it did not fit on lidar keeps its place.

The lidar is the Environment Agency's LIDAR Composite DTM 2022 (Open Government Licence),
which covers almost all of England. Sitrec gets it from the Environment Agency's server. The
server limits how fast it answers, so the check can add up to a minute to a match. When
Sitrec cannot get the lidar (for example, the computer is offline), the match keeps the
answers from the elevation tiles. Sitrec does not keep the lidar after the match.

After the check, **Status** shows how many answers were checked on lidar, or "lidar not
used". **Result** ends with "on lidar" for an answer that was fitted on lidar. An answer
outside England, or with too little of its ground on the lidar, keeps its score, its position
and its drawn skyline from the elevation tiles. A score on lidar is lower than a score on tiles for the same match, so
Sitrec does not compare the two kinds, and you should not either.

In the Lake District example, a search of 400 m round each of the two valleys gave these
costs (lower is better):

| | Correct valley | Valley 6 km away |
|---|---|---|
| Elevation tiles | 0.476 | 0.449 |
| Lidar | 0.049 (all of the skyline within 1 px) | 0.498 |

On the elevation tiles the wrong valley scored better. On lidar the correct valley scored
much better.

#### Elevation data

Match Skyline fetches elevation data for the search. It starts with a small number of
low-detail tiles for the full **Max Terrain Range (km)**. It then fetches more detail only
for terrain that is on or near the skyline, and only where the more detailed tiles are
different from the tiles that it has. A search usually fetches 40 to 100 tiles. With a
radius of more than 5 km, it first fetches one level of tiles for the full search area, to
a maximum of approximately 220 tiles, and then more detail near the best places. A second
search near the same place fetches almost none.

**Terrain Resolution** sets the largest distance between elevation points over the search
area and 3 km past its edge. The search then also fetches the level of tiles that has points
that close, in addition to the tiles that it fetches for itself. Each halving of the
distance fetches approximately four times as many tiles, and uses four times as much memory.
Past 2,000 tiles, the search uses a coarser level, and **Status** says "terrain limited to"
the distance that it used. With 0, the search chooses as described above.

An elevation source cannot give more detail than the survey behind it. Its tiles at higher
zoom levels can be the lower level enlarged. In the English Lake District, for example, the
tiles of the default Terrarium source with points 3 m apart are the tiles with points 6 m
apart, enlarged. A **Terrain Resolution** of less than 6 m there fetches four times the
tiles and adds nothing.

The match uses the bare terrain. Buildings and trees are not in the elevation data, so a
skyline of city buildings cannot match. If terrain refraction is on
(see [Refraction](Refraction.md)), the match uses it, as the look view does.

To drive this tool from a script, see [Match Skyline API](MatchSkylineAPI.md).

### Other items in the Camera menu

| Control | Default | What it does |
|---|---|---|
| **Export Camera as KML (Photo)** | — | Saves the look camera as a Google Earth PhotoOverlay (`.kmz`), with the current video frame as the photo. Open it in Google Earth Pro to check Sitrec's camera against Google's terrain, imagery and 3D buildings. If the sitch has a traverse, its path is included as a yellow line. With no video frame, it saves a plain `.kml` with only the camera viewpoint. |
| **Match Video Aspect** | Off | Crops the look view to the video's aspect ratio, and adjusts the camera frustum to match. |
| **MQ9 Tracking** (folder) | — | Simulates an operator acquiring and tracking a scene object. See [MQ9 Tracking Simulation](MQ9TrackingSimulation.md). |
| **IR/TV Mode Switches** (folder) | — | Marks the look view as infrared (IR) or visible light (TV) from a chosen frame onward. Each switch holds until the next one. The **WescamMXUI** and **ATFLIRUI** overlays (**Show → Views**) show the mode. On TV frames, the look view skips its infrared effects. An IR switch adds no infrared look: the look view keeps its own effects. |
| **Camera Data** (folder) | Hidden | Appears when a file of camera data is loaded. It shows the rows that came from the file, and has **Drive Look View** and **Remove Camera Data**. |

---

## C. The Target menu

The target is the point or track that the camera aims at when
**Camera → Heading → Camera Heading** is **To Target**. It is also used by the **Target Object** traverse method, and the target wind (**Physics → Wind**)
is measured at it.

| Control | Default | What it does |
|---|---|---|
| **Target [X] Lat** | 32.5 | Latitude of the fixed target, in degrees. Accepts a pasted "lat, lon" pair, like the camera's. |
| **Target [X] Lon** | -118.428486 | Longitude of the fixed target, in degrees. |
| **Target [X] Alt** | 5,000 m (16,404 ft) | Altitude of the fixed target, above mean sea level (MSL). The label shows the current unit. |
| **Above Ground Level** | Off | When on, **Target [X] Alt** is a height above the ground. Switching it does not move the target: **Target [X] Alt** changes to the same position measured the new way. |
| **Allow Small Altitudes** | Off | Works like the camera's **Allow Small Altitudes**, for the **Target [X] Alt** slider. |
| **Lookup** | (empty) | Works like the camera's **Lookup**: the fixed target, the terrain and the main view move there. If the text gives no altitude, the altitude is set to the ground height there. |
| **Geolocate from IP Address** | — | Works like the camera's **Geolocate from IP Address**, for the fixed target. It turns on **Above Ground Level** and sets **Target [X] Alt** to 3 m. |
| **Go To the above position** | — | Moves the main view to look down at the target position, and terrain loads there. |
| **Target Track** | Manual | What the target is. See the choices below. |
| **Stop At** | 0 | Appears once **Camera Heading** is **To Target**. After this frame, the camera keeps aiming at where the target was at this frame, even if the target track continues. Use it to simulate losing lock on a moving target. 0 turns it off. |

**Target Track** choices:

| Choice | What it does |
|---|---|
| **Manual** | The target stays at **Target [X] Lat/Lon/Alt** for the whole sitch. |
| **Manual + Wind** | The target starts at **Target [X] Lat/Lon/Alt** and drifts with the target wind (**Physics → Wind**). The target wind is 0 knots by default, so set a wind first. |
| *An imported track* | Each imported track is added here. Select one to make it the target. If the first import into a new sitch is one file with two or more tracks, and the file does not say which track is the camera, Sitrec asks whether to use them as camera and target. See [Camera and Target from One File](Tracks.md#camera-and-target-from-one-file). |
| *A 3D object* | A 3D object whose **Position** is **Manual** is in this list under its name. Select it to make the object the target. See [Location](SceneObjects.md#location-a-manual-position-or-a-track). |

Holding **Alt+X** with the pointer over a 3D view moves the fixed target to the point under the
pointer, and keeps its altitude. **Alt+Shift+X** puts it 7 ft above the ground. The Target
Lat/Lon/Alt only have an effect when **Target Track** is **Manual** or **Manual +
Wind**.

---

## D. Recipes

### Camera on a plane, looking at another plane

1. Import the camera aircraft's track (drag it in, or **File → Import File**). It becomes
   the camera **Position**.
2. Import the other aircraft's track. Select it in **Target → Target Track**, and set
   **Camera → Heading → Camera Heading** to **To Target**, if Sitrec has not already done
   so. See [Tracks](Tracks.md).

   If both aircraft are in one file, import only that file. Sitrec asks whether to use
   the first track as the camera and the second as the target: choose **Use as camera
   and target**. For a file with three or more tracks, keep **Use the first two tracks as
   camera and target** on in the **Multiple Tracks Detected** dialog. If the tracks are the
   wrong way round, select them in **Camera → Location → Position** and **Target → Target
   Track**.
3. If the video shows a tilted horizon, try **Camera → Heading → Roll From MX-Style
   Camera** for a ball-turret camera, and adjust **MX Roll Amount** until the horizon
   matches. For a view through the windshield, follow
   [Cockpit and Passenger Views](AircraftViews.md). Choosing a seat switches the
   heading to **Manual**. Select **To Target** again to keep aiming at the other plane.
4. If the camera shakes because the track is noisy, adjust [smoothing on the
   track](Tracks.md#smoothing-and-interpolation) for a seat on a linked aircraft.
   Otherwise try **Camera → Advanced → Smoothing → Camera Smooth Window**.
5. To simulate the operator losing lock, set **Target → Stop At** to the frame where lock
   was lost.

### Camera on the ground at a known spot

1. Set **Camera → Location → Position** to **Manual**.
2. Type the address or coordinates into **Lookup** and press Enter. The camera moves
   there, at ground height, and the terrain follows. Or hold **Alt+Shift+C** with the pointer over the spot in the main
   view, to put the camera 7 ft above the ground there.
3. For a fixed height above the ground, tick **Above Ground Level** and set **Cam [C] Alt**
   to that height, for example 5.6 ft (1.7 m) for a standing person. The label shows the
   unit.
4. Aim the camera in one of two ways:
   - Leave **Camera Heading** on **Manual** and set **Pan (Az)** and **Tilt (El)**.
   - Or set **Target Track** to **Manual**, hold **Alt+Shift+X** over the thing the camera
     looks at, and set **Camera Heading** to **To Target**. Shift+X puts the target 7 ft
     above the ground there. Plain **Alt+X** keeps the target's altitude, which is 5,000 m
     (16,404 ft) in a new sitch.
5. Set the field of view with **VFOV (deg)**, or type the phone's or camera's 35mm
   equivalent focal length into **35mm Equiv (mm)**. Look for this number in the
   specification sheet, or in the details of a photo taken with the same lens. Digital
   zoom narrows the view, so treat the number as a start. With a video loaded, the aspect
   ratio comes from the video, unless you turn off **Lock Aspect**.
6. Set the date and time of the video. See [Time, Frames and Syncing](TimeAndSync.md).
7. Compare the horizon, ridges or buildings in the look view with the video. If they do
   not line up, change the position, the heading or the field of view.

### Camera on the ground, looking at an aircraft track

1. In a new sitch, import the aircraft's track first. It becomes the camera **Position**,
   and it sets the start time of the sitch.
2. Set **Camera → Location → Position** to **Manual**, and put the camera at the spot, as
   in [Camera on the ground at a known spot](#camera-on-the-ground-at-a-known-spot).
3. Select the track in **Target → Target Track**.
4. Set **Camera → Heading → Camera Heading** to **To Target**.

If you placed the camera before you imported the track, **Position** stays on **Manual**,
but the track does not set the start time. Set a time inside the track: until then, the
target does not move.

### Orbit around a point, for a presentation

1. Put the center of the orbit somewhere the camera can circle:
   - To circle a fixed place, set **Position** to **Manual** and hold **Alt+C** over the place
     (or type it into **Lookup**). Leave **Camera → Camera Tweaks → Orbit Target** on
     **Manual Camera**.
   - To circle a moving object, choose its track in **Orbit Target**.
2. Put the target at the same place: hold **Alt+Shift+X** over it with **Target Track** on
   **Manual**, or choose the same track in **Target Track**. Plain **Alt+X** keeps the
   target's altitude, which is 5,000 m (16,404 ft) in a new sitch.
3. Set **Orbit Radius (m)**, **Orbit Altitude (m)**, **Start Angle (°)** and **Orbit
   Period (s)** in **Camera → Camera Tweaks**.
4. Set **Camera → Location → Position** to **Orbit**.
5. Set **Camera → Heading → Camera Heading** to **To Target**.
6. Press play. The camera circles clockwise (as seen from above) and keeps the center in
   view.

Remember that **Orbit Altitude (m)** is above the ellipsoid, not above sea level or the
ground. With **Camera Heading** on **To Target**, the camera holds that altitude even where
the ground on the circle is higher, so it can fly below the terrain. Set **Orbit Altitude
(m)** above the highest ground on the circle.

---

## E. See also

- [Getting Started with Sitrec](CustomSitchTool.md): a first walk-through of Position,
  Heading, FOV and the target
- [Tracks](Tracks.md): importing camera and target tracks, Camera Angle Tracks
  (az/el/fov CSV files), smoothing methods and `.fov.json` files
- [Camera View Modes](satcam.md): Normal and Satellite Mode, and the 0-360 Pan setting
- [Fisheye (Allsky) Projection](Fisheye.md)
- [Panoramic Camera](PanoramicCamera.md)
- [Long Exposure/Stacking](LongExposure.md)
- [Diffraction Glare](DiffractionGlare.md): the Diffraction Glare folder in Camera Tweaks
- [MQ9 Tracking Simulation](MQ9TrackingSimulation.md): the MQ9 Tracking folder
- [Star Tracker](StarTracker.md): the Lens folder, and the Star Track heading and FOV
  sources
- [Keyboard Shortcuts](KeyboardShortcuts.md): C and X, WASD walking, and PageUp/PageDown
  for camera height
- [User Interface](UserInterface.md): Free Look, and the look view's header menu
- [Wind in Sitrec](Wind.md): the camera and target winds used by Flight Sim and Manual + Wind
- [Ground Track](GroundTrack.md): lines of sight from points on the ground
