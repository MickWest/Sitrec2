# Recreate a video with MCP

Start with a new custom sitch. Drop the video into it and connect [SitrecBridge](MCPBridge.md).
An agent can inspect the open video and build tracks without a separate copy of the source.
Ask it to match the camera and motion first, then the image, and to report what it measured
and what it had to assume. Keep an untouched copy of the original recording.

## Find the controls for this build

Call `sitrec_list_tabs`, confirm the numeric ID with the user if ambiguous, and retain it.
Before each tab-specific call verify that ID in a fresh list and pass it as `tab`.
Stop if the ID disappears. The examples below omit this common argument.

* Read `sitrec_guide`. Call `sitrec_api_list` with `includeMenus: false` for function names and arguments.
* Call `sitrec_search_docs` with `{"query":"camera angle tracks"}`. Pass a returned
  `file` to `sitrec_read_doc`, for example `{"file":"docs/Tracks"}`. Follow `nextOffset`
  as `offset` until null. Search uses the same index as Help.
* Call API functions through `sitrec_api_call`. Use `listMenus`, then `listMenuControls`
  for the desired menu. Read the current options before using `setMenuValue`.
  After a change check the result, any error dialogs and the value in the scene.

## Measure the footage

Use `sitrec_get_sitch` and `sitrec_get_frame` to record frame count, rate, start time
and playback state. A new sitch's date and centre can be defaults. Look for timestamps,
position readouts, landmarks, zoom changes, cuts, changes of polarity and duplicate frames.
Check the last frame of the shot before treating the whole video as one continuous track.

For a contact sheet call `sitrec_get_video_frames` with
`{"frames":[0,25,50,75,100,125],"columns":3,"maxWidth":320}` on a clip with at least 126 frames.
For a readout use `{"frames":[0,25],"crop":{"x":0,"y":400,"width":640,"height":80},"maxWidth":640}`
on a 640 × 480 video. Coordinates are source pixels from the upper left. Cropping precedes
downscaling. Omit columns for separate, unlabelled JPEGs in request order.
Request up to 36 frames. Reduce the batch on a decode timeout or size error.
This reads the video stream's frame numbers, without moving the playhead. Check offsets
and speed before comparing them with sitch frames. See [Time, Frames and Syncing](TimeAndSync.md).

Use the same source dimensions for measurements throughout. Record object centre, visible
width, horizon angle and fixed landmarks at several frames. Reserve additional frames
for checks. A known span and field of view constrain range only after allowing for
foreshortening. One moving point in a video rarely establishes both trajectories.

## Make timed tracks

Set the sitch start time first. Import the camera and subject separately. The following
`sitrec_api_call` creates a short example track. Replace the samples with measured data.

```json
{
  "fn": "createTrack",
  "args": {
    "name": "Camera 1",
    "points": [
      {"time":"2026-01-01T12:00:00Z","lat":51.47,"lon":-0.46,"alt":120,"heading":90,"pitch":0,"roll":0,"azimuth":15,"elevation":-5,"sensorRoll":0,"vfov":12},
      {"time":"2026-01-01T12:00:01Z","lat":51.47,"lon":-0.459,"alt":120,"heading":91,"pitch":0,"roll":1,"azimuth":14,"elevation":-5,"sensorRoll":0,"vfov":12}
    ]
  }
}
```

Supply two or more increasing times as ISO timestamps with a zone or Unix milliseconds.
Use degrees and metres above mean sea level. For position alone omit the angle fields.
Supply the same columns on every row. Heading, pitch and roll describe the platform.
Azimuth, elevation and sensorRoll are relative to it. The vertical and horizontal
fields of view are `vfov` and `hfov`. Use a different name for each track.

The call takes the normal CSV import path, including undo and saving with the sitch.
Check `listTracks` for assignments. Use the returned trackID with `getTrackPosition`.
Check the Camera and Target selectors explicitly, including pointing and zoom.
If you have landmarks of known position, use [Fit Points](FitPointsAPI.md) to constrain
the camera. Measure a runway threshold crossing or another fixed event to check timing.
Compare the horizon, object position and projected dimensions near the start, closest
approach and end before tuning image effects.

## Match an infrared image

In the Look view select Physical Thermal. Start with the sensor band and aspect ratio.
For older long-wave footage try the estimated AGEMA 1000 class 8–12 µm preset.
Determine black-hot or white-hot from the image. Measure brightness on the sky,
background and aircraft before changing gain. Fit edge softness separately with video
blur. Compare settled frames after scrubbing, since dragging can show a simplified view.

For a jet such as Concorde, select its editable design in Object Designer.
Use **Thermal surface** to adjust sky/ground reflection. In **Customize → Jet exhaust**,
enable **Show thermal exhaust**. Set core temperature in kelvin, length in metres and
spread as a half-angle. Set turbulence to zero for a smooth plume or pattern speed to
zero to freeze the billows. Apply the design. The gas appears in Physical Thermal.
An agent can also use `sitrec_list_nodes` to find the aircraft object ID, then call
`sitrec_api_call` with `{"fn":"setJetExhaust","args":{"id":"Aircraft","enabled":true,"temperatureK":650,"length":35,"spread":3,"turbulence":0.65,"speed":88}}`.
Replace Aircraft with the object node ID. This requires an editable jet design.

For a takeoff with a broad hot region and two long trails, one starting point is
`length: 600`, `temperatureK: 610`, `nearWidth: 5.6`, `spread: 1.7`, `turbulence: 0.72`
and `runway: true`. **Near width** controls the initial expansion in nozzle diameters.
Use 1 to leave only the spread angle. Increasing spread alone can merge separate trails.
Length is the maximum extent of the cooler gas. The hot core stays close to the nozzle.
Sitrec approximates the runway as a level plane under the aircraft. **Shorten after liftoff**
reduces a long wake as the outlets rise from 15 to 75 m above that plane.

The nested layers are a visual estimate. Pattern speed describes visible texture motion
and does not measure exhaust gas velocity. Avoid counting the same plume twice if an
older scene already contains a separate exhaust model.

## Verify and save

Check the most visible features from each available angle. A successful toggle only
confirms that the feature draws. For example, a takeoff can show one broad dark
region from the side and two distinct fading trails from behind.

1. Match aircraft scale. In a side view, sample several lines across the plume at the
   same distance behind the nozzles in both images. Count pixels past the same
   brightness threshold and check whether gaps appear. Avoid runway markings.
2. Adjust near width for the initial plume. Check edge softness against other edges
   before changing sensor blur. In rear views compare separation, width farther back,
   contrast and fade distance. Check the transition into the climb.
3. When a difference is visible, change one setting and compare again across the
   same frames. Keep improvements that hold up on a reserved frame too. If a setting
   improves one angle and spoils another, identify the tradeoff and record the residual.

Step to the reserved frames with `sitrec_set_frame`. Use `sitrec_screenshot` for the
Look view and compare with the corresponding source frames at the same scale.
Report pixel errors and timing differences, including any intervals that do not match.
Check adjacent frames for motion. A close visual match does not uniquely determine
range, temperatures or lens calibration.

Use `saveSitch` with a fresh name and an agreed destination. Local saving may need a
folder selected by the user. Server saving can upload the source video and tracks.
Confirm success before reloading. When possible reopen and check the tracks, timing,
camera selections and image settings again.
