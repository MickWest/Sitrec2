# Keyboard Shortcuts

Most of Sitrec's interaction is mouse-driven, but some of it is only reachable from the
keyboard, such as the `/` crosshair on a video view. Other keys are quicker ways to reach
controls that are also in a menu: for example, measurements are also in **Show → Measurements**,
and camera placement is also in the right-click menu on the ground.

Press **K** in a custom sitch (see [Getting Started](CustomSitchTool.md)) to show a short summary overlay in the app.

Two conventions used below:

- **Tap** — press and release.
- **Hold** — keep the key down; the action lasts until you release it. Some held keys act at the
  mouse position, or change what a drag does.

Keys are ignored while you are typing in a text field, except `Tab`, which still shows or hides
the AI assistant.

## Keys that need Alt

By default, the keys that change the sitch or the screen need **Alt** (**Option** on a Mac):
`I`, `O`, `F`, `U`, `E`, `C`, `X`, `;`, `'` and `1`–`8`. Then a key that you press by accident does
not move your In/Out range, your camera or your Start Time. The tables below write these keys as
`Alt`+`I`.

On Windows and Linux, some browsers use `Alt`+`F` and `Alt`+`E` to open their own menu, and
then Sitrec does not get the key. Use `Alt`+`Shift`+`F` and `Alt`+`Shift`+`E` there. They do the
same thing, and the message and the **K** overlay show them in this form. On a Mac, use
`Option`+`F` and `Option`+`E`.

If you press one of these keys without Alt, Sitrec does not do the action. It shows a short
message in the main view, for example *Key I to set In frame is now Option+I*. The **K** overlay
shows each key as it works now.

To use these keys without Alt, as in versions before this setting, turn off
**Sitrec → Settings → Require Alt for Shortcuts**. Keys of a tool do not change: the Annotation
tool letters in **Edit Mode** and the Point Track keys `;` and `'` work without Alt.

---

## Playback and frames

| Key | Action |
|---|---|
| `Space` | Play / pause |
| `,` and `.` | Step one frame back / forward (hold to repeat) |
| `←` / `→` | Step back / forward; hold to run continuously |
| `↑` / `↓` | Scrub quickly backward / forward (10× speed) |
| `<` and `>` (Shift+`,` / Shift+`.`) | Jump to the previous / next **timeline stop**: a timeline marker, the **In** or **Out** frame, or a **keyframe** a tool has published. Does nothing if there is no stop in that direction — it deliberately does not fall back to single-stepping. Right-click the timeline to add markers (see [Time, Frames and Syncing](TimeAndSync.md#the-playback-bar)) |
| `G` | Go To: prompts for a frame number (jumps there and pauses; a frame outside the In/Out range becomes the new In or Out frame), a date and/or time (`12pm`, `15:20`, `17:33 UTC`, `12/25`, `Jan 6, 2020`, `3pm EST`; every form is in [Date and time formats](TimeAndSync.md#date-and-time-formats)), a coordinate in any format, a place name to fly the camera to, a direction to turn the look camera to (`looking north`, `270°`; see [Turn to a direction with Go To](CameraAndTarget.md#turn-to-a-direction-with-go-to)), or the two or three lines of a TLE, which are loaded as a satellite. Going to a location also drops a pin labeled with the requested place or coordinates, or uses the pin with that label that is already there. Pasting text onto Sitrec (Ctrl/Cmd+V outside a text field) runs it through the same parser |
| `Alt`+`I` | Set the **In** frame (start of the In/Out range) |
| `Alt`+`O` | Set the **Out** frame (end of the In/Out range) |

The other frame keys stop at the In and Out frames. The In/Out range matters for more than
playback: every Global Fit and the whole traverse
analysis fit **only** the sightlines inside it. See [Traverse Methods](TraverseMethods.md).

## Time

| Key | Action |
|---|---|
| `Alt`+`;` and `Alt`+`'` (hold) | Nudge the Start Time backwards / forwards, one second per screen update |
| … with `Shift` | ×10 |

Hold `Alt`+`'` to slide the stars or a satellite into place when you sync a video against the sky.

With **Require Alt for Shortcuts** off, `;` and `'` work without Alt, and `Alt` makes them ×1000.

## View layout

| Key | Action |
|---|---|
| `Q` (hold) | **Move and resize views.** Hold `Q` and drag a view to move it; drag its edge or corner to resize. Edges highlight while held, and moves snap to neighbouring views |
| `Alt`+`1` – `Alt`+`8` | Switch view preset — see below. Use the number row: numpad `1`, `3`, `7` and `9` move the main camera (numpad `.` resets it) |
| `Alt`+`U` | Show / hide the menu bar and the playback bar |
| `Alt`+`Shift`+`F` (`Option`+`F` on a Mac) | Toggle fullscreen |
| Double-click an empty part of a view's header | Make it fullscreen; double-click again to restore. The ⛶ icon does the same. Only works on views that allow it — a few, such as the video histogram, deliberately disable it |

`Q` exists because most views use the mouse for camera navigation, so a bare drag inside a 3D
view flies the camera instead of moving the window. Without `Q`, drag a view's header to move
it, or drag an edge, a corner or the seam between two views to resize it.

### View presets

| Key (with `Alt`) | Preset |
|---|---|
| `1` | **Default** (main view left, video and look view stacked right) |
| `2` | **SideBySide** |
| `3` | **TopandBottom** |
| `4` | **ThreeWide** |
| `5` | **TallVideo** |
| `6` | **VideoLookHorizontal** (video and look view) |
| `7` | **VideoLookVertical** (video and look view) |
| `8` | **TwoVideos** |

![The eight view presets, each a small capture with tags that name its views. 1 Default: main view on the left, video above look view on the right. 2 SideBySide: main view and look view. 3 TopandBottom: main view above look view. 4 ThreeWide: main view, video and look view in three equal columns. 5 TallVideo: main view on the left half, then narrow video and look view columns. 6 VideoLookHorizontal: video above look view. 7 VideoLookVertical: video and look view side by side. 8 TwoVideos: two video views side by side](docimages/keyboardshortcuts-view-presets.jpg)

*The eight view presets, without the menu bar and the playback bar. The number above each capture is its key, pressed with `Alt`. The white tags name the views: they are added to this picture, and the app does not show them. Presets 1 to 7 have one video loaded. Preset 8 has the same test clip in both video views.*

The same presets are in **View → View Preset**, so you can see which one you are on. While the
second video view holds a video or image, each preset except **TwoVideos** shows it as a
smaller view over the main view, or over the look view when the main view is hidden (see
[Loading and Adjusting Video](LoadingVideo.md)).

## Placing things in the world

| Key | Action |
|---|---|
| `Shift` + right-click | Open the **Ground** menu at the terrain under the pointer in Main or Look view, even behind a pin, track or object |
| `Alt` (`Opt` on a Mac, hold) | Reveal the move widget near an editable object, then drag the object or widget. Also show the Move mode icon at its usual left-toolbar position in both Main and Look views |
| `Ctrl` + click the move widget | Switch to the amber rotation ring. Drag left or right to change **Rotate Y°**. Ctrl-click again to return to moving. [Rotate an object](MovingObjects.md#rotate-an-object) |
| `Alt`+`M` (`Opt`+`M` on a Mac) | Cycle object movement modes: **Surface**, **Camera plane**, **In / out**, **Screen plane** |
| `Alt`+`C` (hold) | Move the **camera** to the point under the mouse, at its current altitude. If the camera **Position** is a track, it changes to **Manual** |
| `Alt`+`X` (hold) | Move the **target** to the point under the mouse, at its current altitude. Works only when **Target Track** is **Manual** or **Manual + Wind** |
| `Alt`+`Shift`+`C` / `Alt`+`Shift`+`X` | Same, but also drop the altitude to **7 ft (about 2.1 m) above the ground** — eye level, not ground level |
| `V` (hold) | Set the **start** point of a measurement |
| `B` (hold) | Set the **end** point of a measurement |
| `T` (hold) | Move the terrain square: it follows the cursor while `T` is held (only when Dynamic Subdivision is off) |
| `Alt`+`Shift`+`E` (`Option`+`E` on a Mac) | Extend all tracks to the ground, or, if any track is extended, stop extending all of them. The same as **Contents → Toggle ALL [E]xtend To Ground** |

**Surface** keeps the green disk at constant altitude, with red arrows for altitude changes.
**Camera plane** uses the plane through the object, the Look camera, and its right vector.
When viewed edge-on, its blue grid tilts so you can grab it: drag sideways to move across,
up to move farther, and down to move nearer. **In / out** uses the line from the Look camera
through the object; drag its perspective arrows up to push away and down to pull closer.
That line appears in Main View during the drag. **Screen plane** moves across the initiating
view at fixed depth, using a purple grid. Planes and lines stay fixed for each drag. Explicit
track altitude locks take priority; unlock altitude to use the plane and in/out modes.

Click the **Move mode** icon on either view's left toolbar to select a mode from its menu.
See [Moving Objects](MovingObjects.md) for the full guide, including dragging the object
itself, keeping its normal opacity, and undoing a move.

For `Alt`+`C`, `Alt`+`X`, `V` and `B`, hold the keys and move the mouse over the ground in the main
view or the look view. You do not need to click.

A new sitch has no V/B measurement. The first press of `V` or `B` puts that end of a new
measurement under the mouse and the other end one foot to the east of it. Hold the key and
move the mouse to drag that end. When there is a measurement, `V` moves its start and `B`
moves its end. The two ends always stay at least one foot apart. To remove the measurement,
drag one end onto the other and release the key.

The V/B measurement shows the distance and true heading from V toward B, measured clockwise
from north (0° north, 90° east). A dot marks the V end and an arrowhead marks the B end. The
ruler icon on the header bar of the main view and of the
look view sets how that view draws it: off, the line, or the line with a circle centered on V
through B. Each click moves to the next state. The same settings are **V/B Measure in Main** /
**in Look** and **V/B Circle in Main** / **in Look** under **Show → Measurements**. They are
separate from **Measurements in Main** / **in Look**, which show and hide the other
measurements. The line and the circle stay visible over terrain.

## Moving the camera

For the complete gesture reference, open **Help → Mouse, touch and pen controls**. With the **K** overlay open, hover over a tool to see its controls.

In the main 3D view:

| Input | Action |
|---|---|
| Left drag | Drag the world around (the camera moves) |
| Right drag | Aim the camera without moving it |
| Middle drag | Orbit around a point in the world |
| Mouse wheel | Move toward or away from the pointer; in PTZ mode, change field of view |
| `Shift` + wheel | Change field of view |
| `Shift` + drag | Same as Middle drag |
| `Cmd` or `Ctrl` + drag | Aim the camera without moving it |
| `-` / `=` | Zoom out / in |
| Numpad `.` | Reset the camera to its start position |

In the **look view**, when the camera is manually positioned, you can walk:

| Key | Action |
|---|---|
| `W` `A` `S` `D` | Walk forward / left / back / right (about 10 m/s at 60 fps) |
| `PageUp` / `PageDown` | Raise / lower the camera at the same speed as walking |
| `Shift` | Move faster (about 50 m/s at 60 fps), including altitude changes |

WASD preserves the camera's altitude, or its height above ground when **Above Ground Level** is
on. Where [3D tiles](Terrain.md) are loaded, a step below the tile surface raises the camera to
5 ft above it. On plain terrain, rising ground lifts the camera, so it does not go below the
surface. With **Free Look Camera** on, or after a dropped photo or video gives the altitude, the
camera can go below the ground.

The old Night Sky sitch is not in the sitch menu now, but old links to it still open. Its look
camera has its own `W` `A` `S` `D` movement, not the walk described above.

## Files and editing

| Key | Action |
|---|---|
| `Cmd`/`Ctrl` + `S` | Save |
| `Cmd`/`Ctrl` + `O` | Open (the server sitch browser) |
| `Cmd`/`Ctrl` + `N` | New sitch |
| `Cmd`/`Ctrl` + `Z` | Undo |
| `Cmd`/`Ctrl` + `Y` or `Shift`+`Cmd`/`Ctrl`+`Z` | Redo |

Release the pointer to finish a drag. Undo returns the object, slider, or view to where it
started. A point-tracking run also takes one step, even when you stop it early. In a text
field, the shortcut edits the text. Leave the field to use scene history.

## Panels and overlays

| Key | Action |
|---|---|
| `Tab` | Show / hide the AI assistant |
| `K` | Show / hide the keyboard-shortcut overlay |
| `N` | Show / hide notes (`Shift`+`N` docks them) |
| `/` (hold) | Crosshair on a video view; click while held to pin it. Press `/` again to clear it |
| `Esc` | Hide the notes, or the AI assistant when it floats; leave track edit mode |

## Tool-specific

| Key | Action | Where |
|---|---|---|
| `[` / `]` | Smaller / larger brush | Masking; Paint On Ground |
| `Alt` + paint | Erase instead of paint | Masking |
| `Shift` + drag | Rectangle fill (`Alt`+`Shift` = rectangle erase) | Mask editing |
| `'` (hold) | Advance frame by frame, tracking as it goes | Point Track |
| `;` (hold) | **Rewind, deleting tracked positions as it goes.** Not backward tracking — use it to undo a bad run | Point Track |
| `Delete` / `Backspace` | Delete the keyframe under the mouse | Point Track |
| `Shift` + click | Move the cursor to the click and place a user point there; hold to drag it on. On a stabilized picture it also turns stabilization off | Point Track |
| `Delete` / `Backspace` | Delete the building, cloud layer or ground overlay being edited | Buildings, clouds, overlays |
| `S` `P` `B` `L` `A` `R` `E` `T` `I` `X` | Select, Pencil, Brush, Line, Arrow, Rectangle, Ellipse, Text, Image, Eraser tool | Annotations, in **Edit Mode** |
| `J` / `K` | Previous / next keyframe | Horizon Extractor |
| `\` | Start editing the first OSD track. While you edit, keys type into the value: `Tab` goes to the next track, `[` / `]` step one frame, and `Enter` or `Esc` stops editing | OSD Tracker |
| `PageUp` / `PageDown` | Previous / next OSD keyframe | OSD Tracker |
| `←` / `→` | Previous / next result, in tile order; wraps at the ends | Traverse analysis results |
| `↑` / `↓` | Result above / below in the grid | Traverse analysis results |
| `Enter` | Expand the selected result's graph; again to return to the list | Traverse analysis results |
| `Esc` | Close the expanded graph, or else the results | Traverse analysis results |
| `Space` | Play / pause the results timeline | Traverse analysis results |
| `Space` | Play or pause | [Render Preview](Video.md#the-render-dialog) timebar |
| `←` / `→` or `,` / `.` | Step one frame backward or forward. Hold `Shift` with the arrows to step ten frames | Render Preview timebar |
| `Home` / `End` | Jump to the first or last frame | Render Preview timebar |
| `Esc` | Cancel and restore the main playhead | Render Preview |
| `Esc` | Abort the recording | During a **Browser** recording. Other renders use **Abort** on the progress panel |
| `Enter` | Stop early and keep the recording | During a **Browser** recording. Other renders use **Enough** |

---

## Keys that collide

A few keys are bound in more than one place:

- **`O`** is *Set Out frame*, and is also bound as a show/hide toggle for lines of sight. The
  toggle never fires — `O` sets the Out frame and nothing else.
- **`I`** shadows a glare-sprite toggle in the Gimbal sitches the same way.
- **`K`** is the shortcuts overlay and also *next keyframe* in the Horizon Extractor.
- **Annotation tool keys** in **Edit Mode** also run a normal action on the same key: `B` also
  sets the end of the V/B measurement.
- With **Require Alt for Shortcuts** off, more keys collide:
  - **`;`** and **`'`** drive both the Start Time nudge and the Point Track hold keys while Point
    Track is enabled. A rewind with `;` also moves the Start Time back, one second per screen
    update. The Start Time does not move while `'` is tracking, but the first hold of `'` can
    move it forward before tracking starts. With the setting on, Point Track uses `;` and `'`, and
    the Start Time uses `Alt`+`;` and `Alt`+`'`.
  - In Annotation **Edit Mode**, `I` also sets the In frame, `E` also extends the tracks to the
    ground, and `X` also moves the target.
- **`V`**, **`G`**, **`C`**, **`X`**, **`E`**, **`N`**, **`P`** are bound to show/hide toggles in
  the legacy Gimbal/GoFast sitches.

---

## See also

- [User Interface](UserInterface.md) — menus, views, and the time controls
- [Saving and Loading Sitches](SavingAndLoading.md)
- [Point Tracking](PointTrack.md)
- [Masking](Masking.md)
