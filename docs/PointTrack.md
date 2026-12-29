# Point Tracking

**Video → Point Track**

Point Track follows an object through the video automatically, frame by frame. It turns "there
is something moving in this footage" into a position on every frame. Each position gives a
[line of sight](Glossary.md) (LOS): the straight line from the camera through the object on that
frame. Point Track can also stabilize the footage on whatever it is following.

This page has five parts:

- **A. [Simple procedures](#a-simple-procedures)**: the standard procedure
- **B. [Point tracks in traverse analysis](#b-point-tracks-in-traverse-analysis)**, and how Point Track differs from Manual Tracking and Ground Track
- **C. [Stabilization and stabilized rendering](#c-stabilization-and-stabilized-rendering)**
- **D. [Handling problems](#d-handling-problems)**: what to change when tracking goes wrong, and [what each setting does](#the-controls)
- **E. [Brightness analysis](#e-brightness-analysis)**: the frequency spectrum of an object's brightness

---

## A. Simple procedures

### Track several objects

Use **Add Point Track** for each object. Give it a **Track Name**, place its cursor,
then run the standard procedure below. **Edit Track** selects the track whose points
and settings you can change. Only that track responds to dragging and tracking keys;
the timeline also shows that track's coverage. Stop tracking before switching tracks.

Open **Track List** to control each track's **Display Track** and **Frequency Analysis**
independently. Several tracks and frequency graphs can stay visible together. With
**Single Graph** on (the default, in **Frequency Analysis Settings**), the tracks share one
graph window: each track's spectrum is a line in that track's color, and a list at the top
of the plot gives each track's largest peak. With **Single Graph** off,
each track has its own graph window, which shows its track name and stays with that track
when you change the edit selection. Use **Arrange Frequency Graphs** to place the visible
graphs side by side below the video.
The main **Frequency Analysis** checkbox shows or hides all graphs. **Frequency Analysis
Settings** applies to every track. In each Track List entry, **Frequency Radius** overrides
the shared aperture radius when it is nonzero; **0** uses the shared radius. Nonzero
radii are at least 2 pixels. All visible graphs share the largest Y-axis range any of
them needs, and use the timeline's In/Out range to compare the same interval.

Each track keeps its own points, tracking settings, smoothing and radius override.
Saving the sitch preserves the tracks, edit selection, display choices and graph windows.
An older single-track sitch opens as **Track 1**. **Delete Selected Track** removes only
the selected track and its graph, after confirmation.

The selected track also supplies **Camera + Point Track** and point-track stabilization.
Switching tracks while stabilized switches the stabilization target; selecting an empty
track turns stabilization off. Displaying a track does not select it for editing.
**Stabilize on Stars** in the [Star Tracker](StarTracker.md#stabilizing-on-the-stars) is not
point-track stabilization: selecting, clearing or deleting a track leaves it on. More point
tracking turns it off, as it does any stabilization, because the tracker must see the original
picture.

### The standard procedure

On the three reference clips in [What to expect](#what-to-expect), this procedure tracked the whole clip:

1. Open **Video → Point Track** and press **Enable Point Track**. A yellow cursor appears over
   the video. If stabilization is on, Sitrec hides the cursor. **Start Point Track**, holding
   **;** or **'**, and shift-click turn stabilization off first, and a message on the video says
   so. To see the cursor before that, press **Disable Stabilization**, in Point Track or in Motion
   Analysis, or untick **Stabilize on Stars** in **Video → Star Tracker**.
2. If you only want part of the clip, set the end of the range with the **Out** marker on the
   timeline (**Time → Out Frame [O]**, or **Alt+O** at that frame). Tracking stops at the
   Out frame.
3. Go to the first frame you want tracked, at a moment where you can see the object.
4. **Drag the yellow cursor onto the object.** The drag places the start point. A bare click,
   with no drag, does nothing.
5. Check that **Tracking Method** is **Motion (Background)**, the default. See
   [Choosing a tracking method](#choosing-a-tracking-method) for the cases where another method
   is better.
6. Press **Analyse Object**. It measures the object at this frame and sets Feature Size,
   Motion Polarity and Motion Parallax Slack to suit it. It keeps your Motion Frame Gap, unless
   the object cannot be measured at that gap: then it uses gap 1. The result shows on the button
   for a few seconds, for example *bright, size 1, gap 3, slack 0 (27 sigma)*: a bright object,
   Feature Size 1, Motion Frame Gap 3, Motion Parallax Slack 0, and a signal 27 times the noise.
7. Press **Start Point Track**. It runs as fast as the machine allows, from the current frame
   to the Out frame. A long HD clip takes a few minutes.
8. Scrub through the result. The cyan trail is the track. On the timeline, green marks frames
   where the object was detected, amber marks estimated frames, and magenta marks points you
   placed by hand. Red marks frames that have no point and are between two points; see
   [Frames with no point](#frames-with-no-point).

![The video view after a Point Track run. A solid yellow circle and a dashed yellow circle sit on a small white object, with the label Track 1: 240 (792, 239). A thin cyan line crosses the frame and has one break. Two magenta crosses lie on the line.](docimages/pointtrack-cursor-and-trail.jpg)

Point Track after a run, on a generated test clip, not real footage. The playhead is on frame 240.
The solid yellow circle is **Track Radius**, and the dashed circle is **Search Radius**. The label
gives the name of the track, the frame number, then the position in video pixels. The cyan line is
the trail. Each magenta cross is a point placed by hand. The object is out of view for part of this
clip. That part is marked as a [hidden section](#when-the-object-cannot-be-seen), so the trail has
a break there. The green reticle, the white text and the black box are part of the clip.

Do not skip step 6. With the default settings, Motion (Background) can lose a soft object
over bright ground, or can smooth away a small dot. Analyse Object picks settings for the
object you are actually tracking.

**Analyse Object also recommends a method.** If Motion (Background) is not the right method
for this object, the button says so, for example *Try High Peak: isolated bright point* or
*Try Template Match: too large or too still for Motion*. It does not change the method for you. Choose
the recommended method in **Tracking Method**, then press **Start Point Track**. See
[Which method Analyse Object recommends](#which-method-analyse-object-recommends).

### If the track goes wrong partway through

1. Stop the track, or let it finish.
2. Go to the first frame where the track is off the object.
3. Press **Clear from Here**. This deletes every point from the current frame to the Out
   frame, including your user points. When there are user points in that range, it asks first.
4. Go forward to a frame where you can see the object again, and drag the cursor onto it, or
   shift-click the object. This is a **user point**: the tracker takes it as fact and restarts from it.
5. Press **Start Point Track** again. Frames that already have points are kept.

The frames between the last good point and your user point now have no points. They are red on
the timeline, and the trail crosses them in a straight line; see
[Frames with no point](#frames-with-no-point). The traverse fits leave those frames out, so place
user points there if you need the object's path on those frames.

If a whole section is hard, follow the same steps and press **Analyse Object** after step 4. The
best settings can change as the object's size and contrast change. New settings apply only to
the frames you cleared.

### When the object cannot be seen

Sometimes the object is not in the video for a time: it is off screen, it is behind something, or
the camera changes mode. Mark those frames as a **hidden section**. A hidden section holds no
points, and the traverse analysis does not use its frames.

1. Go to the first frame where you cannot see the object.
2. Press **Hidden From Here**. The section runs to the last frame, or to the frame before the next
   hidden section.
3. Go to the first frame where you can see the object again, and press **Visible From Here**. The
   section ends on the frame before. On the first frame of a section, **Visible From Here** removes
   the whole section.
4. Put a user point on the object at that first visible frame.

You can mark the sections before or after you track. A section keeps the points it covers, but
nothing uses them while the frames are hidden. When **Visible From Here** or **Clear
Hidden/Visible** shows those frames again, their points come back, user points too. So step 2 does
not lose the track after the section, even though the section first runs to the last frame.

A running track stops at the first hidden frame. When a user point is on the first frame after the
section, the track jumps to that point and continues. If not, it stops, and a message on the video
tells you where to put a user point. The track does not start on a hidden frame.

Hidden frames are gray on the timeline and the cursor is gray on them. A label at the top left of
the video gives the section. Nothing is interpolated across a hidden section, and the trail has a
break there. A hidden section is an end of the track: a frame between a point and a section gets
the straight line through the two nearest points on its own side, as a frame after the last point
does. Undo and Redo include the sections, and the sections and the points they cover are saved
with the sitch. **Clear from Here**, **Clear User Points** and **Clear Auto Points** keep the
sections, and also delete the covered points that they apply to. **Clear Hidden/Visible** removes
all the sections and keeps the points. **Reset All Point Track** deletes everything: the points,
the sections and the stabilization made from the track.

Mark a section a little wider than the frames where the object is fully off screen. A tracker can
lock onto something else while only part of the object shows at the edge of the frame.

### Stepping frame by frame

Hold **`'`** to track one frame at a time at about playback speed, which is useful for watching
a difficult stretch. Hold **`;`** to go back. Note that `;` is not "tracking backwards": it
**deletes** the points as it goes, user points included, so use it to undo a bad run. These keys
do not move the sitch's **Start Time**, which uses `Alt`+`;` and `Alt`+`'`. With
**Sitrec → Settings → Require Alt for Shortcuts** off they do: holding `;` also moves the Start
Time back, one second per screen update, and the first hold of `'` can move it forward before
tracking starts. If the time matters, use **Clear from Here** instead, or set the Start Time
again afterwards.
See [Time, Frames and Syncing](TimeAndSync.md#keys-for-time-and-frames).

If a frame cannot be decoded (for example, a damaged frame), **`'`** and **Start Point Track**
both continue with the next frame. **Start Point Track** keeps a point that the frame already
has. **`'`** measures each frame again, so it removes an old automatic point from that frame
and marks the frame as not measured; your user points always stay.

### Lights at night, and stars

For a single light against a dark sky, choose **High Peak** (or **Center on Bright**) instead of
Motion (Background). There is no background texture to register (to align one frame with
the next), so Motion (Background) can pick the wrong polarity, and a peak fit is more accurate
for a point of light. Analyse Object recommends High Peak in this case. Set **Feature Size** to
suit the light: about 1 for a 3 px point.

For several nearby dots, **Center on Bright/Dark/Color** centres on one connected group of
matching pixels. Separate objects inside the tracking circle are excluded. Set the threshold
so background pixels do not join the objects together. For **Center on Bright**, the
**Brightness Threshold** must be above the background level around the object. The default,
128, is below a bright background: every pixel in the tracking circle then matches, the point
follows the background and not the object, and every frame gets a point. Both tracking
radii can be reduced to 1 pixel when needed; a smaller Search Radius helps preserve the
identity of close neighbours. With **High Peak**, neighbours of the same brightness inside
the Search Radius make each frame ambiguous, and those frames get no point: reduce
**Search Radius** until it holds only the one object.

### Large objects with structure

For a vehicle, an aircraft seen close, or anything much bigger than the tracking circles, use
**Template Match**. Motion (Background) cannot track a large object: the object overlaps its
own earlier positions and cancels itself out, so Analyse Object shows *Try Template Match:
too large or too still for Motion*. The detail (*object not clear here*) goes to the browser
console.

Template Match compares every frame with the patch you started on. When the object turns or
changes size on screen, for example a truck as the aircraft circles it, the match gets worse
and the track can be lost. When that happens, go to the frame, press **Clear from Here**,
**drag the cursor onto the object** to place a user point, and track again. The template
restarts from what the object looks like there.

### What to expect

On the three reference clips used to test Point Track, the standard procedure tracks the
whole clip. These clips were also used to develop Point Track, so other footage can give a
different result.

| Clip | Object | Result |
|---|---|---|
| Simulated aircraft video, 640×480, 900 frames | 6 px object over farmland, with a wobbling camera | every frame, within 1.7 px of the true position |
| Sea and sky with wind turbines, 1920×1080, 2981 frames | 3 px white dot, black redaction boxes | every frame, continuous lock |
| Desert, hand-held long lens, 1920×1080, 1810 frames | soft bright blob among bright rocks | every frame (79 of 1810 estimated, mostly through a saturated stretch) |

### Saving the track

The track is saved with the sitch, user points included. Sitrec has no export for the positions
alone. With the [Frequency Analysis](#frequency-analysis-of-brightness) graph open, **Export CSV**
in **Frequency Analysis Settings** lists the pixel position of each source frame in the In/Out
range, in its `x_original_px` and `y_original_px` columns. When **Output Smoothing** is on, these are the
smoothed positions. The button does nothing until the graph shows a spectrum: every frame in the
range needs a position, and the aperture must stay clear of the mask and the image edge. The
`position` column says `interpolated` for a [frame with no point](#frames-with-no-point) and for
an estimated point.

---

## B. Point tracks in traverse analysis

A traverse is a possible path for the object along its lines of sight. See
[Traverse Methods](TraverseMethods.md). You need this part only to find such a path.

### From a point track to a line of sight

Sitrec turns the tracked pixel into a direction. It treats the camera as a pinhole: the line of
sight goes from the camera through the pixel, and the camera's vertical field of view spans the
full height of the video as it is shown (after any rotation). Manual Tracking (**Camera + Object
Track**) uses the same calculation, so the same pixel gives the same line of sight in both. The
size of the video pane, and how you zoom or pan the video, do not change the line of sight. To use
it:

1. Set up the camera: its position, where it points on each frame, and its field of view. See
   [The Camera and Target Menus](CameraAndTarget.md). If the footage shows stars, the
   [Star Tracker](StarTracker.md) can estimate the pointing and the field of view.
2. Track the object as in part A.
3. Set **Traverse → LOS Source** to **Camera + Point Track**.
4. Choose a method in **Traverse → LOS Traverse Method**. See [Traverse Methods](TraverseMethods.md).

Output Smoothing (see [Smoothing the output](#smoothing-the-output)) applies to the line of
sight as well as to the trail.

The line of sight follows the object only where the track has a point. Make sure that the track
covers every frame you analyse:

- Estimated (amber) points go into the line of sight in the same way as detected points. Check
  them before you use the track.
- A frame with no point is not an observation. That is a frame of a hidden section (see
  [When the object cannot be seen](#when-the-object-cannot-be-seen)), a frame between two points
  (interpolated: the tracker did not find the object, or you deleted the point), a frame beside a
  hidden section, and a frame before the first point or after the last. Its position is a guess,
  and a fit that used a guess as an observation would fit the guess. On those frames the line of
  sight is a placeholder that turns smoothly from the last tracked ray before them to the first one
  after them (or holds the one side that has a ray).
- The LOS Traverse Methods put the object on a straight line across those frames. The Global Fits
  leave them out of the fit. Analyze Traverse Methods leave them out of the fits and of the LOS
  error. The methods that place the object at a range along each line of sight (Minimum Speed,
  the plausible-path and horizontal-speed methods, and the altitude and air-speed sweeps) still put
  a point on each placeholder; their error figures leave those frames out.
- The cursor, the trail, stabilization and Frequency Analysis still use the straight line across
  an interpolated gap. Only the traverse analysis leaves those frames out.

### Point Track, Manual Tracking and Ground Track

Sitrec has three ways to get a line of sight from a video. They are easy to confuse:

| | **Point Track** | **Manual Tracking** | **Ground Track** |
|---|---|---|---|
| Menu | Video → Point Track | Traverse → Manual Tracking | Traverse → Ground Track |
| LOS Source | Camera + Point Track | Camera + Object Track | Camera + Ground Track |
| Who finds the positions | the computer, on every frame | you, at keyframes; a curve joins them | you, at keyframes |
| What is stored | a pixel in the video | a pixel in the video | a place on the ground |
| Needs the field of view | yes | yes | no |
| Also gives | stabilization | angular size, from a second point on each keyframe (**Use Size Point**) | an upper limit on the range |

- Use **Point Track** when the object is visible for most of the clip. It measures every
  frame, so it keeps detail that keyframes would miss.
- Use **Manual Tracking** when you need only a few well-chosen keyframes, or when you want the
  object's angular size from its two ends. Place its points with **Ctrl+click** (**Cmd+click**
  on a Mac) on the video.
- Use **[Ground Track](GroundTrack.md)** when the object passes in front of terrain you can
  identify. It needs no field of view, and it says the object was no further away than the
  ground behind it.

Two things with similar names are not part of this:

- The **Manual Tracking** button in the MQ-9 tracking simulation releases that simulation's
  automatic track. It is not the Traverse menu's Manual Tracking.
- **Video → Motion Analysis → Stabilize Video** removes camera shake from the whole frame, so the
  background holds still and the object keeps its motion. It does not follow an object. Point
  Track's stabilization (part C) holds the object still instead.

### The field of view matters

A point track gives only a pixel. The line of sight also needs the camera's position, its pointing
on every frame, and its field of view. The conversion from a pixel offset to an angle uses the
FOV, so it scales every off-centre angle. A 10% error in the FOV gives about a 10% error in every
angular rate, and that error goes into range, speed and acceleration. (This holds for a narrow
field of view. The conversion uses a tangent, so at a 60° FOV a 10% error gives about a 12.5% rate
error near the centre of the frame.) The conversion also assumes a lens without distortion, so
accuracy falls toward the
edges, and a cropped video has its optical centre off the frame centre.

If there are stars in the footage, the [Star Tracker](StarTracker.md) can estimate the field of
view. The estimate assumes a lens without distortion. For a wide lens, use **Fit lens from stars**.
The **Lens** row in its [GUI reference](StarTracker.md#gui-reference) says which angle the result
gives.

If the field of view is not known, a [Ground Track](GroundTrack.md) avoids it.

---

## C. Stabilization and stabilized rendering

When you have a track, Sitrec can shift every frame so the tracked point stays still. This
makes shaky or long-lens footage much easier to watch. It also makes it easier to see whether
the object moves relative to the background, or relative to the stars.

1. Track the object (part A).
2. Press **Stabilize**. The video now moves so the tracked point stays fixed. The cursor, trail
   and user points are hidden while stabilization is on. To see or edit the track, press
   **Disable Stabilization**. More point tracking turns stabilization off by itself: **Start Point
   Track**, holding **;** or **'**, and shift-click do, because the tracker must see the original
   picture. A message on the video says so. Press **Enable Stabilization** to turn it on again.
3. Use **Enable Stabilization / Disable Stabilization** to switch between the stabilized and
   the original view.
4. To save a video, press **Render Stabilized Expanded** or **Render Stabilized Video**. The
   render covers the In/Out range.

| Control | What it does |
|---|---|
| **Stabilize** | Applies the current track to the video. Press it again after you change the track |
| **Enable / Disable Stabilization** | Switches the stabilized view on or off without losing it |
| **Stabilize Centers** (on) | Holds the tracked point at the centre of the view. When it is off, the point stays where it was on the first tracked frame |
| **Render Stabilized Expanded** | Exports the stabilized video on a larger canvas, so no part of the picture is cut off. Use this one unless the output must keep the frame size |
| **Render Stabilized Video** | Exports at the frame size. Picture that moves outside the frame is lost, and the edges can show black |
| **Include Video Readout** | Adds the Video Readout (frame counter, time code, dates) and any visible OSD Tracker readouts to the rendered video |

Both renders start from the size at which Sitrec plays the video. **Max Resolution** in Settings
limits that size (720P by default). Set it to None to render from the source size.

Stabilization uses the smoothed output. If the stabilized video still jitters, try an
[Output Smoothing](#smoothing-the-output) of 3–5 frames. The stabilized view updates at once.
Between tracked points the shift is interpolated. Hidden frames are shown without a shift.

---

## D. Handling problems

### Symptoms and fixes

| What you see | Likely cause | What to do |
|---|---|---|
| No yellow cursor appears | Stabilization is on, so Sitrec hides the cursor | Press **Disable Stabilization**, in Point Track or in Motion Analysis, or untick **Stabilize on Stars** in **Video → Star Tracker**. **Start Point Track** and shift-click also turn it off |
| **Analyse Object** says *Try Template Match: too large or too still for Motion* for a small object, or *object not clear here* | The object does not stand out to Motion (Background) at this frame, or the cursor is not on it. The button shows *object not clear here* only when the selected method is already the one it would recommend | Move the cursor exactly onto the object and analyse again, or analyse at a frame where it is clearer |
| The track follows something else nearby | A look-alike (rock, wave, light) is almost as strong as the object | Follow [If the track goes wrong partway through](#if-the-track-goes-wrong-partway-through), and press **Analyse Object** on the object. Lower **Search Radius** |
| The track jumps to on-screen text or a reticle | White or grey overlay is not recognized as overlay | Paint a [mask](Masking.md) over it and keep **Use Mask** on |
| The track drops out while the object hovers | Motion (Background) cannot see an object that is still relative to the ground | Expected. Place user points on the frames you need, or use *Template Match* or a *Center on* method for that section |
| Many amber (estimated) frames | The object was hard to detect, so those frames were joined by a straight line or by the camera motion | Check them. To measure them again, follow [If the track goes wrong partway through](#if-the-track-goes-wrong-partway-through): **Start Point Track** keeps frames that already have points, amber ones included. Or place user points |
| Red marks on the timeline, and red parts of the trail | Those frames have no point, so the track is a straight line across them | **Go to Next Untracked** goes to each gap. See [Frames with no point](#frames-with-no-point) |
| The track sits on the edge of the object, not its centre | A slow or large object stays in the background samples and is partly subtracted | Raise **Motion Frame Gap** |
| The track is lost during a fast pan or zoom | The older background samples no longer cover this part of the frame | Lower **Motion Frame Gap**. Analyse again after the zoom |
| Hilly terrain or buildings give false detections | The background cannot be cancelled exactly at an angle | Raise **Motion Parallax Slack** to 2–3 |
| A faint object keeps dropping out | Its detections are below the threshold | Lower **Motion Threshold** a little |
| The track keeps jumping to clutter | Weak peaks in clutter are accepted | Raise **Motion Threshold** |
| The marker jitters between bright parts of one object | Several peaks on the same object | Use **Output Smoothing** 3–5 |
| Dragging the current point moves an older point | Earlier user points overlap inside the cursor | Turn on **Edit Head Only** |
| Template Match drifts onto the background | **Track Radius** is too big, so the template contains background | Reduce **Track Radius** |
| Template Match loses an object that turned | The template no longer matches the object's new appearance | Press **Clear from Here** at that frame and place a user point; the template restarts from it |
| High Peak or Template Match leaves red (interpolated) frames | The peak or match was not clear enough to trust | Expected: these methods add no point instead of guessing, and the track crosses those frames in a straight line. Place user points on the frames you need. **Output Smoothing** does not fill gaps |
| The object escapes between frames | **Search Radius** is too small for its speed | Increase **Search Radius** |

When nothing on this list helps, turn on **Show Motion Field**. If you still cannot see the object
after you change **Motion Frame Gap** and **Motion Parallax Slack**, try a different method (or
Manual Tracking).

### Choosing a tracking method

| Method | Use it when |
|---|---|
| **Motion (Background)** | The object is small, or looks like the clutter it crosses: the same brightness, size or texture. Best on the three terrain/sea test clips (see [the table](#which-method-analyse-object-recommends)) |
| **Template Match** | The object is large and has visible structure, such as a vehicle. Place a user point when it turns on screen |
| **Optical Flow** | The object is textured and looks much the same through a short run. It follows corners from the first frame of the run, and it reads the whole frame at each step, so it is much slower than Template Match. When it finds no corners to follow, or follows none of them, it leaves the frame without a point instead of repeating the last position |
| **Auto Bright Spot** | A small, bright, compact object that might disappear and return. The search widens automatically after a miss |
| **Auto Dark Spot** | The same automatic search and recovery for a dark spot on a lighter background |
| **Center on Bright** | A bright point on a darker or plain background, such as a light at night or a dot on sky |
| **Center on Dark** | A dark point on a bright background, such as a distant object against overcast sky |
| **Center on Color** | The object is distinguished by color rather than brightness |
| **High Peak** | An isolated bright point, such as a light at night. It finds the peak to a fraction of a pixel, and leaves a frame without a point when the peak is not clear |
| **Low Peak** | The same for dark points |
| **SAM2 (Meta)** | Segmentation-based tracking. Local development builds only |

### Auto Bright Spot

Place the cursor on the object in a clear frame. Choose **Auto Bright Spot** for a bright disk
or **Auto Dark Spot** for a dark one and start tracking. You can skip **Analyse Object**. The method works best with a disk
roughly 3–8 pixels across in the decoded picture. It runs locally and loads on first use.

The tracker predicts the next position from recent measurements and checks the brightness of
the core against its surroundings. It also checks for the original brightness when the background
becomes pale. After a miss it expands the search and eventually looks near the picture center.
It avoids the outer 10% of the frame during wide searches to reduce false matches on captions.
A large jump needs confirmation on the next independent image. A held frame cannot confirm
a jump. Flat backgrounds and unconfirmed frames stay unmeasured.

Similar bright objects can still cause a switch. Review the trail, especially after a gap.
User points take priority. Use **Template Match** for large textured objects.

### Reconstruct a balloon in 3D

1. Open **File → File Analysis → [MISB Pointing Review](TimeAndSync.md#misb-pointing-review)**.
   Drop overlapping TS clips of the **same object** from different cameras.
   Keep **Show reference** off. Use **Angles first** when the cameras can roll.
2. Select **Auto Bright Spot** or **Auto Dark Spot** and click **Track balloon**. Each camera runs the selected
   tracker independently, starting near the center. The green line above each graph shows
   measurements. **Follow marks** magnifies the object. Click a decoded frame to correct a
   position. **Use manual marks** switches between corrected and automatic measurements.
   If a video section fails to decode, the review reports the skipped frames and resumes
   at the next key frame. Other cameras continue tracking.
3. Inspect **3D intervals**. Click an interval to jump to its start. Hover to see the largest
   distance from a fitted position to a contributing ray. The fit always uses absolute UTC,
   even in **Align starts**. It needs video PTS, field of view, platform location and pointing.
   Samples must agree to half the faster camera interval or 20 ms, whichever is shorter.
   The fit rejects nearly parallel rays, points behind a camera and large disagreements.
   Joined marks are excluded. Gaps split the result into separate tracks of at least two points.
4. Optionally enable **Show reference**. The 3D RMS compares the completed fit with one
   recorded position per matching UTC. The tracker and fit use neither target coordinates
   nor slant range. Timestamps alone cannot establish that clips show the same object.
5. Click **Add to sitch** to import timed tracks with altitude in metres above mean sea level.
   A fresh sitch takes the time span of the reconstruction. An established sitch keeps its
   timeline. Undo removes the imported intervals together. Save the sitch to keep them.

With **Show reference** on, **Add & compare truth** appears when a single labeled truth
series covers the full reconstruction without gaps or conflicting positions. Choose it
instead of **Add to sitch** to import both and open [Compare Tracks](Tracks.md#compare-tracks).
If you already added the reconstruction, **Add truth & compare** adds only the reference.
For an ordinary recorded target the button says **Add & compare target**. These coordinates
may be estimates. Verify their source before treating the difference as a measurement error.
All reconstructed intervals are on A and the recorded reference is on B. Click **Overview** to
frame both paths. Reopen **MISB Pointing Review** from the menu to return to your marks.
The review compares exact UTC matches. Compare Tracks samples the current sitch timeline,
so its frame count and RMS can differ.

### How Motion (Background) works

Every other method asks *what does the object look like?* In some videos that question has no
answer. A dot crossing a city of rooftops of the same size and brightness, or a bright object
crossing a desert of equally bright rocks, defeats template matching and the centroid methods.

**Motion (Background)** asks instead: *which pixels move differently from the ground around
them?* The scene behind the object moves as one rigid thing as the camera pans. Sitrec measures
that motion, predicts what the background should look like in this frame, and subtracts it.
What remains shows candidate objects, together with sensor noise and imperfect registration.
The tracker checks how strong and how consistent they are before it accepts one.

It follows that **an object that stops moving relative to the ground disappears**. While it
hovers over fixed terrain it is, as far as this method can tell, part of the background.

A still camera can make registration easier, but the object must move far enough between the
sampled frames. A slow or large object can stay in most of those samples and be partly
subtracted from itself, which leaves an edge instead of its centre. A higher **Motion Frame
Gap** helps then. A fast pan or zoom may need closer samples.

### Which method Analyse Object recommends

On the test clips, the wrong method lost the object quickly (see the table below), so Analyse Object also
looks at the raw image at the cursor and recommends a method:

1. **Motion (Background)**, if the motion measurement finds the object with the same polarity
   (brighter or darker) that the raw image shows. This is the usual case: a small object over
   terrain, sea or sky.
2. **High Peak** (or **Low Peak** for a dark object), if not, and the object is an isolated point:
   a clear peak at the cursor, at least 8 times the spread of the background around it. This
   is the light-on-a-dark-sky case.
3. **Template Match** otherwise: an object too large or too still for Motion (Background), and
   not an isolated point.

The console shows the measurements behind the recommendation.

Measured on five test clips, each method's share of frames within 10 px of the reference track:

| Clip | Motion (Background) | Template Match | Center on Bright | High Peak | Recommended |
|---|---|---|---|---|---|
| Small object over farmland | **100%** | 6% | 77% | 71%, the rest not found | Motion (Background) |
| Dot on sky with wind turbines | **100%** | 96% | **99%** | **99%** | Motion (Background) |
| Blob among bright rocks | **100%** | 6% | 7% | 36% | Motion (Background) |
| Truck seen from an aircraft | refused | **100%** over 501 frames, before it turns | 7% | 0% | Template Match |
| Light on a dark sky | wrong polarity | 96% | 92% | **96%**, the rest not found | High Peak |

The reference for the farmland clip is the simulation's true position. For each other clip it is
one method's track, checked on the video frames: Motion (Background) for the turbines and rocks,
Template Match for the truck, High Peak for the light. A 100% in those cells compares a method
with its own track.

### What Analyse Object measures

**Analyse Object** tries each combination of polarity (bright or dark), parallax slack and
feature size at the cursor, and keeps the one that makes the object stand out most clearly.

The two ends of the range need very different numbers. A 3 px dot on smooth sky wants Feature
Size 1; a soft blob on rough desert wants 4. On one test clip the same footage gives a
confident track at Feature Size 1 and almost no detections at 4.

It also checks for look-alikes. The tracker accepts a detection only when it clearly beats the
next strongest thing within the Search Radius, after weighting their distance from the predicted
position. While following, that weighting uses the recent motion and feature size, so widening
the search does not make a distant neighbour as plausible as the selected object. During a wide
reacquisition it uses the whole search area. Analyse Object checks for competition too. If the
strongest setting leaves nearby clutter almost as strong as the object, and another setting is
nearly as strong but separates the object clearly, it chooses that one. On one test clip,
Feature Size 2 was slightly stronger at the first frame, but it left rocks almost as bright as
the object. Feature Size 4 was as strong and stood out 14 times above them, and it tracks the
whole clip.

**It measures the frame you are on.** An object's size and contrast change through a long
clip. The console report lists close alternatives; if tracking fades later, try one of them, or
analyse again inside the difficult section. If the object is not clear where you analyse, it
changes nothing. The button then shows the method it recommends instead, or *object not clear
here* if that is already the selected method; the console has the detail.

### Show Motion Field

**Show Motion Field** draws what the tracker works from: the current frame with the
background's motion subtracted. It works after **Enable Point Track**, and only when **Tracking
Method** is Motion (Background). Mid-grey means "explained by the background", and black means
masked out. Bright means that the pixel differs from the prediction in the direction of **Motion
Polarity**: brighter, darker, or either way for *Either*. With **Motion Polarity** set to *Brighter
than background* or *Darker than background*, a pixel that differs the other way shows darker than
mid-grey. A strong difference reaches black, so black does not always mean masked. The field shows
at once whether the object stands out, what else does, and whether something the tracker followed
was real.

Colored symbology (cursors, letters, readouts) and solid black redaction boxes are recognized
and ignored, also when they move across the frame. **Grey or white overlay is not**, because
nothing tells it apart from the picture. Mask it. The test is on the color of each pixel, so
Motion (Background) also ignores a strongly colored object and strongly tinted footage. Use
another method for those.

![The motion field of the same frame. The picture is mid-grey, with the outlines of fields and buildings in black and white. A bright spot sits inside the yellow cursor. The white text at the top is bright. The reticle and a box at the lower right are black.](docimages/pointtrack-motion-field.jpg)

**Show Motion Field** on the clip and frame of the picture in
[The standard procedure](#the-standard-procedure). **Motion Polarity** is *Brighter than background*,
as Analyse Object chose. **Motion Parallax Slack** is set to 0 for this picture. Analyse Object chose
2 on this clip, and at 2 the outlines are darker. The bright spot inside the yellow cursor is the
object. The white text at the top is also bright, because it is an overlay that Sitrec cannot
recognize. The green reticle and the solid black box are recognized and masked out, so they are
black here. The outlines of fields, buildings and round spots remain because the prediction of the
background is not exact. Each shows a bright side and a dark side, and these can reach full white
and full black. The black in those outlines is a strong difference, not a mask.

### The controls

| Control | Default | Range | What it does |
|---|---|---|---|
| **Tracking Method** | Motion (Background) | — | See [Choosing a tracking method](#choosing-a-tracking-method). Changing it during a run clears the track |
| **Track Radius** | 30 | 1–100 | The inner solid circle: the template size, or the maximum extent of the connected object used for a centroid. Template Match needs **Search Radius** larger than **Track Radius**; otherwise no later frame gets a point. Optical Flow needs 6 or more in the decoded video (more when **Analysis Resolution** is below the source size); below that no frame gets a point |
| **Search Radius** | 50 | 1–300 | The outer dashed circle: how far from the predicted position the tracker looks |
| **Feature Size** | 4 | 1–20 | The blur width (Gaussian sigma, in analysed pixels) that suits the object. It is smaller than the object: a 3 px dot is about 1. Used by High/Low Peak and Motion (Background), and to weight nearby pixels in the *Center on* methods. Set by Analyse Object |
| **Motion Polarity** | Either | — | Whether the object is brighter or darker than its background. *Either* works but is noisier; Analyse Object picks one |
| **Motion Frame Gap** | 3 | 1–12 | How many frames apart the background samples are |
| **Motion Parallax Slack** | 0 | 0–5 | Pixels of background shift to forgive: 0 for flat ground seen from above, 2–3 for hills or buildings seen at an angle |
| **Motion Threshold** | 6 | 3–30 | How far above the noise a detection must be before it is accepted |
| **Use Mask** | on | — | Ignore masked parts of the frame (Motion and the *Center on* methods) |
| **Brightness Threshold** | 128 | 0–255 | Cut-off for the *Center on* methods |
| **Tracking Color** | red | — | For *Center on Color*: the target color |
| **Color Distance** | 80 | 0–442 | For *Center on Color*: how far a pixel's color may be from the Tracking Color. 442 matches everything |
| **Output Smoothing** | Off | Off, 2–10 frames | Smooths the output track; see below |
| **Edit Head Only** | off | — | Only the point at the current frame can be dragged; see below |
| **Show N Keyframes** | 20 | 0–100 | Draws only this many user points (magenta crosses), the ones nearest the current frame |
| **Go to Next Untracked** | — | — | Go to the next frame, from the In frame to the Out frame, that has no tracked point; see [Frames with no point](#frames-with-no-point). Hidden frames are not untracked |
| **Hidden From Here** / **Visible From Here** | — | — | Start a hidden section at the current frame, or end it on the frame before; see [When the object cannot be seen](#when-the-object-cannot-be-seen) |
| **Clear from Here** | — | — | Delete all points, user points included, from the current frame to the Out frame. When the range holds user points, it asks first |
| **Clear Hidden/Visible** | — | — | Remove every hidden section. The points that the sections covered come back |
| **Clear User Points** / **Clear Auto Points** | — | — | Delete only your points (asks first), or only the tracker's |
| **Reset All Point Track** | — | — | Delete the whole track: all points, the hidden sections, and the stabilization made from the track. The cursor goes to the center of the video, with one point on the current frame. The settings do not change. A running track stops first. Then it asks, when the track has more than one point |

You can set these controls before you press **Enable Point Track**, except **Edit Head Only**,
**Show N Keyframes** and the buttons. The tracker starts with the values the menu shows. A saved
sitch always loads with its own saved values. A setting that the save does not have gets the
default in this table, except that a save with no Tracking Method loads as Template Match.

Track Radius and Search Radius are in **original video** pixels, so they do not change when you
resize the view or when the video plays at a lower resolution. Feature Size and Parallax Slack
are in the pixels actually analysed, so run **Analyse Object** again after you change the
analysis resolution.

### Analysis resolution

**Analysis Resolution** defaults to **Original (no limit)**, so small objects are measured with
every source pixel, even when Settings limits normal playback to 720p. **Use Settings** follows
the playback limit; a smaller size is faster and uses less memory. **Analysis pixels** shows the
size in use and warns when it is smaller than the source.

Changing this, or the Settings video limit, clears the decoded frames. A running analysis
stops, so it cannot mix measurements made at two resolutions; start it again. Existing points
keep their original video coordinates.

### Using a mask

If the object passes in front of trees or a rooftop, or near burned-in on-screen text, mask
those areas and keep **Use Mask** on. See [Masking](Masking.md#what-uses-the-mask). Motion (Background) and the
*Center on* methods use the mask; Motion also leaves masked pixels out of the camera
registration and the background model. Template Match, Optical Flow and High/Low Peak do not
use the mask.

### User points and auto points

A track holds two kinds of point:

- **Auto points** are what the tracker found. Detections are green on the timeline; estimated
  points are amber. Both can be recomputed.
- **User points** are the ones you place by dragging the cursor onto the object, or with a
  shift-click on it. They are drawn
  as magenta crosses and marked magenta on the timeline. Tracking never overwrites them, never
  interpolates over them, and restarts from each one.

Where the tracker cannot see the object, place user points by eye. Go back to the first of them
and press **Start Point Track**. The run goes forward from that frame and measures the frames
after it. With Motion (Background), a later detection joins back to the user point with an
estimated line. Frames that it still cannot measure have no point, so the track crosses them in a
straight line. Place a user point on any frame where the object did not move straight. A wrong user point is worse than none, because nothing will correct it.

**Clear User Points** deletes only yours and asks first. **Clear Auto Points** deletes only the
tracked points, so you can track again from the same guidance. User points are saved with the
sitch.

### Frames with no point

A frame of the track can have no point. This occurs where the tracker did not find the object,
and after you delete points: with `;`, with `Delete`, or with **Clear from Here** and a later user
point. A frame between two points is **interpolated**: the cursor and the trail use the straight
line between the points on each side. The line of sight there is not an observation, so the
traverse fits leave the frame out; see
[From a point track to a line of sight](#from-a-point-track-to-a-line-of-sight). These frames are red on the timeline, the
trail is red across them, and on such a frame the cursor is red, with **interpolated** after the
position. When you play or scrub the video, the cursor follows that line, so you can drag it to
the object, or shift-click the object, to place a user point.

Only a [hidden section](#when-the-object-cannot-be-seen) stops the line: the frames there have no
position, and the trail has a break. A section is an end of the track, as the first and last
points are, so the frames beside it get the line from their own side.

![The video view and the timeline on a generated test clip. The cursor is two red circles, with the red label Track 1: 204 (699, 262) interpolated. The cyan trail is red where it passes the cursor, and has a second short red part further along. The timeline below is green, with two red marks, one of them at the playhead, magenta marks, and a gray part.](docimages/pointtrack-untracked-frames.jpg)

The same generated test clip, with the points of two short stretches deleted. The playhead is on
frame 204, inside the first stretch, so the cursor is red and its label ends with
**interpolated**. Each stretch is a red part of the trail and a red mark on the timeline. The gray
part of the timeline is the hidden section where the object is out of view, and the trail has its
break there.

**Go to Next Untracked** moves the playhead to the next frame, from the In frame to the Out frame,
that has no tracked point: an interpolated frame, an estimated (amber) frame, or a frame before
or after the track. A
tracked point is one that the tracker detected or that you placed. A message on the video gives
the frames of that gap. Press the button again for the next gap. After the last gap it goes back
to the first. It does nothing while a track runs.

To track the frames of a gap, put the cursor on the object and press **Start Point Track**, or
place user points. [Frequency Analysis](FrequencyAnalysis.md#frames-with-no-tracked-point) measures
interpolated and estimated frames at their positions, and shows a warning.

### Leaving the frame and coming back

While Motion (Background) searches for a lost object, it adds no point. The search starts from
the last known position, not from a line across the gap. When you play the video afterward, the
frames of the loss are on the straight line between the points on each side.

After a short loss inside the frame, the next clear detection that fits the object's motion ends
the loss. After the object leaves the frame, a return needs a second consistent detection, or a
user point that the running track reaches. Then Sitrec estimates the path between the two
observations, using the measured camera motion. These points are marked
**estimated** (amber). They are reconstructions, not observations: turns, acceleration,
parallax or registration errors can make them wrong. If the camera registration fails, the
off-screen gap gets no points, and the track crosses it in a straight line. If the object was out
of view there, mark those frames as a [hidden section](#when-the-object-cannot-be-seen). A return inside the frame is joined with a straight line, also
marked estimated.

A user point that you place after you stop does not track the gap before it. **Start Point Track**
runs forward from the current frame, so if you start on that point, the frames before it stay on
the straight line to it. To track the gap, start on a point before it.

During a longer loss, the tracker also searches the whole area from time to time. A return found
that way needs three
consistent sightings and a matching feature in the raw image. Mask readouts and reticles before
you track a cluttered clip.

**Background: stationary** in the status means the camera is locked on the scenery. The tracker
keeps the object's motion relative to the scenery through a pan–lock–pan change. **Registration
unavailable** is different: Sitrec has not classified the camera motion. This is normal at the
start of a run and during a slow pan. It also shows when the camera motion cannot be measured. It
does not mean that the camera stopped.

### Smoothing the output

**Output Smoothing** is **Off** or **2–10 frames**. Try 3–5 frames when the point jumps between
bright parts of the same object. The centred average reduces that jitter without moving a steady
track forward or back in time. Longer windows also soften real changes in motion.

Smoothing changes the trail, the graphs, the line of sight, stabilization and stabilized
exports. It does not change the raw points; choose **Off** to see them. User points stay exactly
where you placed them, and smoothing does not reach across a user point or an empty gap.

Smoothing gives a steadier reference point. It does not find the object's true centre, and it
does not repair a track that has followed a different object.

### Editing the track

- **Drag the cursor onto the object** to place or replace the point at the current frame.
- **Shift-click the object** to do the same in one step: the cursor goes to the click, also
  inside the cursor's circle, and the current frame gets a user point there. Hold the button down
  to drag it on from there. In mask editing and on manual tracking handles, Shift keeps its own use
  there. On a stabilized picture, the point goes on the object where you see it, and
  stabilization turns off. On a hidden frame the cursor moves, but no point is stored.
- Near the top edge of the video, the cursor and the user points are under the view's header
  bar and its resize edge. A press on them still grabs them, and the header stays hidden while
  the mouse is over them.
- **`Delete`** or **`Backspace`** removes the user point (magenta cross) within 5 screen pixels
  of the mouse. It does not remove auto points; use **Clear from Here** or **Clear Auto Points**.
- Placing new points partway through a track is normal. It is usually better than fighting the
  settings.

### Edit Head Only

When an object moves slowly, the track doubles back and many earlier points sit inside the
yellow cursor. A drag then grabs any earlier user point it lands on, which can move a point from
two seconds ago without you noticing.

With **Edit Head Only** on, a drag can move only the point at the current frame. The rest of the
track is still drawn, but faded: the cyan path at 25% and the other points at 10%. Clicks pass
over them. `Delete` / `Backspace` still removes the user point under the mouse. Turn it off to adjust
an earlier point directly.

---

## E. Brightness analysis

### Frequency analysis of brightness

Frequency Analysis looks for repeating brightness changes in a tracked object, such as wings
flapping or a flashing light. Track the object through the interval, set **In/Out**, then turn
on **Video → Point Track → Frequency Analysis**. The green circle shows the measuring aperture;
its radius is independent of the tracking and search circles.

See the dedicated [Frequency Analysis guide](FrequencyAnalysis.md) for the controls, frame-rate
and pixel limits, diagrams explaining the DFT/FFT calculation, CSV export, and ways that small
objects and noisy backgrounds can produce misleading peaks. **Export CSV** in **Frequency
Analysis Settings** includes the measured positions used for each source frame.

---

## See also

- [Ground Track](GroundTrack.md) — a line of sight from places on the ground, with no field of view needed
- [Masking](Masking.md) — keep the tracker off overlays, trees and buildings
- [Star Tracker](StarTracker.md) — estimate the field of view instead of assuming it
- [Traverse Methods](TraverseMethods.md) — what to do with the line of sight
- [Keyboard Shortcuts](KeyboardShortcuts.md)
