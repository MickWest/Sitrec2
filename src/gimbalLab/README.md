# Gimbal Lab

In a custom sitch open **Physics → Scenarios → Gimbal Analysis → Open Gimbal Lab**.
The first visit loads about 31 MB of video and model data. Save any current work
before accepting the offer to start a fresh sitch. The lab uses the Sitrec timeline.

## Inspect the geometry

- **Video** puts the recording beside the modeled Look View. Toggle ATFLIR and
  change **Target mark** to **Clouds only** to remove the marker.
- **World** keeps Sitrec's usual Main View controls. **Coast**, **Paths**,
  **Jet** and **Clouds** move that camera once. Cyan shows the platform,
  pink the candidate target, and gold the four corner rays. **Map light**
  illuminates the Main View for orientation without changing the clock.
- **World → Play flyout** starts the clip at frame 0. The Main View camera
  starts at the Look pose, keeps the cloud bank in frame as it pulls back,
  reveals both flight paths and returns over the bank before the wide view.
  The recording appears in an inset. Use the timeline to pause or seek.
  **Free camera** restores the camera you started with. The cyan jet is
  enlarged and banked to show its attitude. The two south-up plots have
  separate scale bars. Solid lines show elapsed tracks and dashed lines
  show the remaining paths.
- The gold outline marks the current Look field at an illustrative section
  235 km downrange. The four rays show how that field widens with distance.
  The location of this section is a display choice.
- **World → Save MP4** exports the whole moving flyout, original crop and
  modeled Look View at 30000/1001 fps. Choose **Cloud IDs** before exporting
  for a color-coded comparison. The file name includes the target and aim.
  World and Look share the volume, contrast and thermal polarity. World
  converts the grayscale to linear light before compositing. For steep
  viewing angles, World scales the shorter column for visibility over the
  globe. Only the Look View includes the sensor grain and target proxy.
  All three lab exports use the Render Video engine with custom layouts.
  The moving comparisons show each successive frame while rendering and
  return to your frame on completion or cancellation. **Enough** saves the
  frames rendered so far. **Abort** discards them.
- **Cloud field** uses a separate close-up camera, with an altitude coordinate
  that unwraps Earth curvature. Drag to orbit, scroll to zoom, Shift-drag to
  pan, double-click to reset. **Orbit** pulls back. Lighting and opacity are
  illustrative in both inspection views.
- **Cloud IDs** gives each density region a stable number. Eight colors repeat.
  A region stays bright if it wins at least one Look pixel with signal above
  0.01 before the overlay. The winner is the contiguous region contributing
  the greatest optical depth along that ray. Other regions together contribute
  10% of their ordinary opacity in the inspection view. Click a Look pixel
  to inspect its depth profile and isolate a region. A ray can cross many regions.
- **Fly overhead** freezes the current frame, then moves a second camera
  above the volume. The gold frustum stays with the original optical camera.
  Pause, scrub, replay, or save the 18-second MP4. The flyout uses the full
  bank for cut and depth views. Its scale bar applies at the focus distance.

## Run a trial

Choose **Target** and **Aim** before playing or exporting the flyout.
The 50 NM candidates are both level. The variable turn uses a smooth cubic
heading history. The steady turn holds a constant heading rate. KTAS is
the fitted airspeed in each candidate's own trial wind. Groundspeed (GS)
comes from successive positions. Observer and cloud winds are separate.

- **Cloud sweep** uses bearing derived from cloud motion and 2.45° depression.
- **Track target center** derives both angles from the path. The target
  remains centered. The error includes the observed offset from center.
- **Track + bumps** offsets that pointing so the target reproduces the
  measured image displacement relative to its median location. This affects
  every cloud ray and the World frustum. Measured offsets can include shape
  changes and noise. The target motion is an input to this replay.

Change flight, wind, height and refraction settings, then inspect frames
600 and 1000. The 995–1005 interval includes a brief background reversal.
The flow score compares weighted motion at correspondences in the recording.
Watch the coverage count when changing parameters. Isolating an ID does not
restrict the score to those pixels.

**Save trial** and **Load** exchange a local JSON file with the settings, frame,
probe, orbit and World camera. Isolation is temporary. **Save MP4** records
a synchronized comparison from Video or the volume in Cloud field. **Map**
shows the original reference tracks. **Back to Gimbal** restores the controls.
Closing the lab leaves the recording and reference tracks in the sitch.
A normal sitch save does not capture a lab trial.

## Sources and conventions

The ATFLIR overlay uses camera azimuth relative to the modeled nose,
elevation below or above local level, and aircraft bank for the bars.
The lab also shows nose heading, pitch, bank, observer true airspeed
and modeled height separately from target speed. The HUD uses that same
geometric altitude rounded to 10 ft. The earlier 2.227.0 display added
10 ft to approximate the pressure-altitude digits at the reference height.

The flight uses smoothed bank and true airspeed estimated from the recording.
The HUD converts that flight speed to calibrated knots and Mach with Sitrec's
air-data functions. The weather reference at the 25,000 ft trial height
is 375.845 hPa and 246.19 K. The recorded pressure altitude supplied the
reference pressure. Changes in height use a 6.5 K/km lapse rate. Matching
the original speed digits is therefore a consistency check. The elapsed
clock offset, polarity, narrow field and zoom labels describe the recording.

The [released Gimbal recording](https://www.dvidshub.net/video/956955/gimbal-uap)
supplies the 428 × 428 crop at (104, 28), frames 0–1030 at 30000/1001 fps,
without audio. The January 24 evening start, offshore location, motion models,
winds and 7/6 effective Earth radius are scenario choices. The cloud volume
fits the same recording. The recorded ellipse option uses measured shape.
Neither the colored regions nor their ranges establish actual cloud identities,
weather, filming position or target distance.

The 3,100 ft setting is the reference height of a low-cloud trial. The
volume spans a range of heights. A scenario heading of 240° coupled with
an opening azimuth of 54° left puts the initial view near 186° true.
Other headings and cloud heights are possible. All views use the same
density volume estimated from 53 masked pictures. Border pixels are
excluded and confidence decreases near the instrument graphics. The
clouds beyond the observed rays are poorly constrained.

The lab uses WebGL 2 with floating-point color buffers. Video encoding
requires a supported browser encoder. Webpack emits the assets separately.
The menu, lab, world, ID, flyout and export modules are asynchronous chunks.

- `Scene.bin` holds gzip-compressed JSON for the reference tracks, frame
  measurements, wind settings, candidate paths, correspondences and alternative layers.
- `Clouds.bin` holds a gzipped little-endian float scale followed by 760 × 80 × 1024
  bytes in downrange, altitude, cross-range order. Extinction is scale × (byte/255)².
  Grid spacing is 130, 14 and 20 meters respectively. The model spans a
  192–290 km downrange interval along a bearing of 184.2° true.
- `Regions.bin` holds the compressed volume's SHA-256 followed by 760 × 20 × 256
  little-endian labels, all gzipped. The low three bits choose a color.
  The remaining bits identify basins surrounding density peaks.
- `World.js` maps the bank to the selected globe in a local tangent frame,
  using its local curvature and the reference track's starting altitude datum.
  The optical model uses the selected refraction law. The frustum is sampled
  back onto the globe at the modeled heights. The world display is an
  approximation for orientation. Use the Look View for pixel comparisons.
