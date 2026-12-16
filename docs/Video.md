# Rendering and Exporting Video

**Video → Render Video**

Once you have a sitch that shows what you want, this is how you get it out — as a video file
to post, or as a single still frame. This page also covers video with MISB (Motion Imagery
Standards Board) metadata, and the optional simulations of analog video and of filming a screen.

---

## Quick export

1. Set the In and Out frames (`Alt`+`I` and `Alt`+`O`) around the part you want.
2. Press the green **Render Video** button in **Video**. The preview opens with **Viewport** selected, or **Script** during scripted playback.
3. Drag the timebar to check the shot. Press **Render Video** in the preview to export it.

The viewport preview shows all visible views at the current frame and updates
as 3D tiles arrive. The loading option takes effect when you press **Render Video**,
starting at the In frame. **Cancel** or **Escape** returns to the same playhead position.

The browser downloads the video file when the render ends. For a better result, see
[Getting a good-looking export](#getting-a-good-looking-export).

---

## The render buttons

Choose **Video** or **Single Image** at the top of the sidebar, then choose what to render.

| Target | What it captures |
|---|---|
| **Viewport** | All visible views, insets and overlays in the current layout, as a video or still image |
| **Single View** | The view selected in *View to Render* with its labels and overlays, as a video or still image |
| **Script** | The [active camera script](ScriptedVideo.md#rendering) with its own timeline, layouts and captions, at 1080p60 or 4K60 |
| **Fullscreen** | The viewport after Sitrec hides the menus and enters fullscreen |
| **Browser** | The tab or window you choose in the browser's sharing prompt, including its visible controls |
| **Source Video** | The source recording at its original resolution with adjustments and annotations applied |
| **Render Fade** | A [crossfade](#render-fade) between a view and its video overlay |
| **Video Frame** | A still of the displayed video with annotations |
| **Look Panorama** | A PNG stitched from the Look view across the In/Out range |

Ordinary video exports advance through the **In/Out range** one frame at a time.
**Browser** captures the shared surface at each step. Choose the Sitrec tab when
prompted. Sitrec waits for the shared picture size to settle as the sharing bar
appears. If you resize the window later, the picture keeps its proportions and
may have black borders. A-B in a label or tooltip means the In/Out range.

[**Video → Skip Video Gaps**](TimeAndSync.md#how-the-video-lines-up) applies to
In/Out renders of the scene. Each long gap plays in two seconds with a notice that shows
the length of the gap. When audio is included, the next recording starts with its picture.
**Source Video** uses the source recording's own frames.

For a side-by-side of video and simulation, use **Viewport** and set up the
layout first with the view presets (`Alt`+`1` to `Alt`+`8`).

**Viewport** and **Fullscreen** use each thermal view's
**Fast physical IR preview** setting. Views with **Use Look 1 display settings**
checked follow Look 1. Leave fast preview on for playback quality at the selected
detector resolution. Turn it off for reference optics and subpixel sampling.
The exporter draws every requested frame, so a busy scene can take longer than live
playback. Both **Balanced** and **Wait for all** wait for the thermal image to settle.

The renders do not include every mark on screen. Viewport renders and a single-view render of the
video view include the Video Readout, annotations, the Motion Analysis overlay, enabled
[celestial overlays](Celestial.md) and, while **Enable Point Track** is on, the Point Track cursor
and trail. Celestial names and lines enabled after a star solve use this normal export path,
including their label density and a photo's saved sky registration. The Star Tracker's separate
diagnostic circles, quad lines and analysis names are left out. To record those, use *Browser*,
which captures the tab as shown. *Source Video* adds annotations only.

Other tools have their own video exports, for example stabilized video in
[Point Tracking](PointTrack.md#c-stabilization-and-stabilized-rendering), panorama videos in
[Motion Analysis](MotionAnalysis.md#d-panoramas) and a widening video in
[Frequency Analysis](FrequencyAnalysis.md#render-a-widening-video). Motion Analysis has no export for its
[background stabilization](MotionAnalysis.md#stabilize-the-video-on-the-background). To save that
stabilization, use *Source Video*.

> ### Source Video applies your adjustments
>
> Sitrec re-encodes the video at its original resolution and includes these changes.
>
> - **Video Adjustments** — brightness, contrast, levels, curves, any filter you enabled
> - **Video Rotation**
> - **Stabilization** from Point Track or Motion Analysis, if it is on
> - **Zoom and pan**, if you have zoomed the video view past 100 %
> - **Annotations**, composited on top at full resolution
>
> It is also re-encoded, so it is lossy even if you changed nothing.
>
> For an unchanged copy, use the original file.

## Choosing the view

Choose **Single View** and pick a view from *View to Render*. Each overlay appears
with its parent view. For a shortcut, click the camera icon in a view's header.
The same preview opens with **Single View** and that view already selected.

## The render dialog

The sidebar shows options for the selected output. Drag the timebar under the preview
or use the playback buttons. With the timebar focused, these keys control the preview.

| Key | Action |
|---|---|
| Space | Play or pause |
| Left / Right or comma / period | Step back or forward one frame |
| Shift + Left / Right | Jump ten frames |
| Home / End | Go to the first or last frame |
| Escape | Cancel and restore the main playhead |

The timebar follows the output sequence, including loops and fades. **Unique frames only**
removes duplicates during export. The preview still shows each frame. For a single
image you can choose a frame anywhere in the sitch.

**Viewport** and **Single View** use the export compositor, including visible labels,
effects, watermark and attribution. **Fullscreen** and **Browser** show a viewport
sample until you start the export. **Look Panorama** previews the Look view before stitching.
Video previews show the picture before compression. Pause a JPEG preview to check
the effect of the quality setting.

Tick **Test pattern** to inspect analog artifacts on saturated vertical
edges and a fine grating. The export still uses the scene.

Each preview starts with *Pure digital (no filter)* and *Recorded off a screen* off. Pressing
**Render Video** or **Render Single Image** does save your camera settings, *Output resolution*, *Bitrate* and *Keyframe interval*,
so re-ticking *Recorded off a screen* brings the camera settings back. **Cancel** saves nothing.

If the [live video format effects](#live-video-format-effects) are switched on and the
render includes the look view, they are baked into the output. The preview indicates
when the scene already includes those effects.
The dialog's own signal format and off-a-screen settings are then applied on top, so the
two can stack.

### Signal format

Puts the rendered frames through a simulation of an analog video path on their way to the
encoder. This is not a color grade with grain over it: Sitrec splits the picture into luma
(brightness) and chroma (color), modulates the chroma onto a simulated color subcarrier, adds the
two into one signal, and then demodulates it. Dot crawl (small dots that creep along color edges),
cross-color rainbowing (false colors in fine detail), chroma bleed (color that spreads past its
edge) and luma/chroma crosstalk come from that process, so they change with the picture.

| Format | What it is |
|---|---|
| **Pure digital (no filter)** | No filter. The rendered frames, untouched. This is the default |
| **NTSC (525/60 color)** | US broadcast composite. Dot crawl and cross-color rainbowing |
| **EIA RS-170 (525/60 monochrome)** | The pre-color US studio standard. Luminance only, no subcarrier |
| **PAL (625/50 color)** | European composite. Phase-alternating V axis, softer vertical color |
| **VHS (SP)** | Color-under tape. Smeared color, head-switching tear at the bottom, tape noise |
| **VHS (worn, 3rd generation)** | A copy of a copy on a played-out tape. Dropouts, tracking error, grain |

![The same test pattern of vertical color bars in four formats. Pure digital has clean edges and a sharp patch of fine white lines at the top right. NTSC has a fine dot pattern over the bars, and the patch of lines is a pale blur. VHS (SP) has soft color edges. VHS (worn, 3rd generation) has faded colors, horizontal lines across the picture, and bright white dashes.](docimages/video-signal-formats.jpg)

The dialog's preview of the *Colour bars* test pattern in four formats. In NTSC, a fine dot pattern
covers the bars, and the fine white lines at the top right blur into pale stripes with false color. In
VHS (SP), color spreads past the edges of the bars. In VHS (worn, 3rd generation), the color fades,
horizontal lines cross the picture, and the bright dashes are dropouts.

**Output resolution** chooses between the raster you rendered at and the format's own
active picture — 640×480 for the 525-line formats, 768×576 for PAL. Rendering 16:9 to a 4:3
format letterboxes it.

**Signal detail** opens the individual parameters behind whichever preset is selected:
luma and chroma bandwidth in MHz, chroma timing error, edge pre-emphasis, comb filter
strength, Y/C separation (Y is luma and C is chroma; 0 is composite, 1 is an S-Video or component
feed), chroma gain, hue error, time-base error (line-to-line horizontal instability), head
switching, tape noise, dropouts, interlace combing, ghosting, scan lines, vertical chroma smear,
and the number of tape generations to run.

**Dropouts** are short losses of signal, each a fraction of one scan line. Most are concealed the
way a VCR's dropout compensator does it: the last good line repeats, so you see a short horizontal
smear of repeated picture. The rest show as bright, grainy, monochrome dashes.

**Tape noise** is one level from 0 to 1, starting at 0.05. Its *character* is not a
setting: luma noise is fine grain, and color noise is broader horizontal smears. Their widths come
from the format's luma and chroma bandwidths, so the level only says how much. VHS has narrower
channels than NTSC, so at the same level both its grain and its smears are about 1.5 times wider.

The bandwidths and line timings in the presets are based on the published figures for each
standard. The other values are severity settings. The sliders are there for when you want a
specific look.

### Recorded off a screen

Simulates pointing a phone at a monitor playing the video. Runs after the signal format,
because that is the order it happens in.

![The same test clip filmed off a simulated screen at two distances. At Distance 0.90 m the picture fills the frame. At Distance 2.00 m the picture is smaller, with a gray band around it and black all around that, and its bottom edge is wider than its top edge.](docimages/video-recorded-off-screen.jpg)

The dialog's preview of a test clip with *Recorded off a screen* ticked and the **Phone, handheld**
preset. At the preset's *Distance* of 0.90 m, the screen fills the frame. At 2.00 m, the dark room
shows around the screen, and the gray band is the monitor bezel. **Keystone** makes the bottom edge
of the screen wider than the top edge.

Three **Camera** presets — **Phone, handheld**, **Phone, handheld (unsteady)** and
**Phone, on a tripod** — set everything below, which you can then adjust:

- **Camera and screen** — camera HFOV, aspect ratio, screen width, distance and extra crop:
  the physical setup that decides how much of the frame the screen fills (see
  [Where the camera is standing](#where-the-camera-is-standing)).
- **Handheld** — wobble amount, speed, and *variation*, which modulates the amount over
  time so the shot has steady stretches and unsteady ones instead of a constant buzz.
  Plus slow drift and rotation. Nothing crops in to hide the wobble: if the framing leaves room
  around the screen, you see the screen's edge move. Raise *Extra crop* or reduce *Distance* to
  keep it out of shot.
- **Exposure** — auto exposure meters the frame and chases the target rather than snapping
  to it, so it visibly hunts. Bias, adaptation speed, a highlight knee and a clipping
  control for how hard the highlights blow out, black crush, black lift and bloom.
- **Lens and screen** — keystone, barrel distortion, chromatic aberration, edge
  softness, the screen's own pixel grid and its pitch (the moiré comes from the beat
  between that grid and the output raster, not from a drawn-on pattern), the rolling refresh
  beat, a reflection on the glass, the monitor bezel, vignette and sensor noise.

All three camera presets start with **Barrel distortion** at **0.015**. Positive
values bow straight edges outward. Set it to **0** for straight lines, or move
the slider below zero for pincushion distortion, which bows edges inward.

### Image Compression

Choose **Single Image**. **None (PNG)** preserves the rendered pixels without quality loss and is the default each time the dialog opens. **JPEG (.jpg)** uses the independent **JPEG quality** slider. The video bitrate and keyframe interval do not affect still images. Panoramas always use PNG.

### Video Compression

| Control | Default | What it does |
|---|---|---|
| **Container / codec** | MP4 (H.264) | Choose a [format](#format) when the browser supports more than one |
| **Automatic bitrate** | On | Scales with output size and frame rate, from 8 to 120 Mbit/s. A 1080p60 movie uses 16 Mbit/s and a 4K60 movie uses 64 Mbit/s |
| **Bitrate** | Automatic | Adjust the value to set a fixed bitrate. Check **Automatic bitrate** to follow the output size again |
| **Keyframe interval** | 30 frames | Frames between keyframes. Lower seeks better and compresses worse |

**Defaults** restores automatic bitrate and the initial compression settings, without touching the signal format or
the off-a-screen settings. If your browser cannot encode MP4 it restores the container it
can encode instead.

---

## Format

| Option | Container | Codec |
|---|---|---|
| **MP4 (H.264)** | `.mp4` | AVC — the default, and the one to use unless you have a reason not to |
| **MISB TS (H.264)** | `.ts` | AVC video with frame-synchronized MISB camera and track metadata |
| **WebM (VP8)** | `.webm` | VP8 — the default on Firefox, when Firefox can encode VP8. Sitrec cannot load WebM files back in |

The dropdown appears when your browser supports more than one option. If it supports only one, that one
is used and the control is hidden. Support is probed by asking the browser's video encoder
whether it can handle each configuration. If none work, you can still use **Single Image**.

Choose **MISB TS (H.264)** in **Video Compression → Container / codec**.
The file includes camera position, orientation,
field of view, and the source frame's UTC time. The selected target track is included when
available. A selected **Truth Track** in the traverse analysis controls is included as a separate
metadata stream and is recognized as truth when the file is opened in Sitrec.

MISB TS does not fall back to another format: if the browser cannot encode it at the
render's resolution, the export stops with an error rather than silently dropping the
metadata.

For **Single View**, metadata describes that view's camera. Source-video and
combined-view exports use the look camera. A combined-view export therefore describes the
look camera, rather than every panel in the image.
Metadata describes the camera before image cropping, rotation, and simulated lens or screen effects.

## Settings

| Control | Default | What it does |
|---|---|---|
| **Loops** | 1 | Repeat the clip up to 20 times in one file. Useful for short events you want people to be able to watch repeatedly |
| **Use HD/Retina Export** | off | Renders at your display's device pixel ratio (2 on a Retina display, so 4× the pixels). It applies to **Viewport**, **Fullscreen**, a whole-viewport **Render Fade**, **Render Widening Video** and a single-view render of the video view. **Automatic bitrate** accounts for larger frames |
| **Include Audio** | None selected | Check each recording you want in this export. Leave all unchecked for silent video. The mix includes checked recordings even when hidden or muted during playback. **Source Video** offers only its own sound. Each new preview starts with no selection. Audio requires decoded sound, one forward pass at 1× speed and no skipped frames. **Render Fade** and **Script** omit audio. |
| **Unique frames only** | off | Scans the In/Out range of the source video first and skips source frames that duplicate the previous one (for example, repeated frames from a frame-rate conversion). The output keeps its frame rate, so the clip becomes shorter. Has no effect without a video |
| **Unique threshold** | 1.0 | How different a frame has to be to be kept, as mean absolute difference in grey level. Lower keeps more frames |
| **Background loading** | Balanced | Controls how long the exporter waits for the scene to load before it captures each frame |

- **No wait** uses the tiles already loaded. Use it for a quick check of timing and layout.
- **Balanced** gives a new camera angle time to fill in. As the camera moves, smaller
  3D tile requests can finish in the background. Each camera counts separately, so a
  fully loaded overview cannot mask missing detail in a close-up. Try this first for
  a video with several views. Some detail may still change during the shot.
- **Wait for all** waits for the terrain, 3D tiles and other background work to
  settle on every frame. Choose it when a change of detail would spoil the shot.

The preview opens immediately and updates as the scene loads. For a still of the
scene, either wait mode waits for the full image when you press **Render Single Image**.
**Browser** also uses the full wait in either wait mode.

## While it is running

A progress panel appears with two buttons:

- **Enough** — stop early and keep what has rendered so far.
- **Abort** — stop and discard the output.

During a **Browser** recording the title bar shows progress. Press **Enter** to stop
early and save, or **Escape** to abort.

Odd pixel dimensions are rounded up to even before encoding, since the codecs require it. If
your chosen resolution is not supported, the exporter falls back to another format
automatically (except for MISB TS, which fails rather than drop its metadata); if nothing supports it you will get a `No codec supports W×H` error — resize
the view and try again.

## Exporting a single frame

1. Open **Video → Render Video** and choose **Single Image**.
2. Choose **Viewport**, **Single View** or **Video Frame**. Scrub to the frame you want.
3. Choose PNG or JPEG under **Image Compression** and press **Render Single Image**.

**Video Frame** saves the displayed video at the size of the video view with annotations,
adjustments, rotation and zoom. Enlarge the view for more pixels.

**Look Panorama** builds a PNG panorama from the look view across the
In/Out range. It places each frame from the point where the look camera's line of sight meets the
terrain or the globe.

## Render Fade

**Video → Render Video → Render Fade**

Renders the chosen view while crossfading between the simulation and the video overlay, as
if the look view's *Vid Overlay Trans %* slider were being moved up and down. Useful for a
direct comparison of the recreation against the footage.

Load a video and choose a view with a video overlay, normally the Look view.
To compare the same instant, scrub to a frame before selecting **Render Fade**.
The timebar then lets you preview the crossfade. Press **Render Video** to save it.
The duration is Initial Delay + Fades × (Fade Time + Hold Time).

| Control | Default | What it does |
|---|---|---|
| **Start With** | Look | The view the render opens on. *Look* is the simulation alone, *Video* is the video overlay alone |
| **Initial Delay (s)** | 1 | Seconds on the starting view before the first fade |
| **Fade Time (s)** | 1 | Seconds each crossfade takes |
| **Hold Time (s)** | 2 | Seconds on each view after a fade arrives on it |
| **Fades** | 2 | Number of crossfades. Each goes to the other view, so 2 goes there and back |
| **Hold Current Frame** | on | Freezes on the current frame for a still comparison. Off plays the In/Out range while fading, looping it if the fades outlast the clip |
| **Render Whole Viewport** | off | Renders every visible view as laid out on screen, not just the one view. The fade still runs on the look view's overlay |

---

## Getting a good-looking export

A few things that make more difference than the settings do:

1. **Set the layout first.** Use a view preset (`Alt`+`1` to `Alt`+`8`), then hold `Q` to fine-tune. The viewport
   render captures that layout. Every render also stamps the Sitrec version at the top right and
   the map and data attribution at the bottom right, except *Source Video*.
2. **Set the In/Out range** (`Alt`+`I` and `Alt`+`O`) so you export the part that matters.
3. **Choose Background loading**. Start with **Balanced** and use **Wait for all**
   if you can see tiles changing during the shot.
4. **Check the frame rate.** At normal speed the output runs at the sitch's own frame rate.
   Speeding playback up past 1× caps the output at 60 fps (dropping frames rather than
   producing an unplayable rate); slowing it down gives you a slow-motion file. Below 1× the output frame rate drops with the
   speed (0.5× of a 30 fps sitch gives 15 fps), so slow motion is also choppier.
   *Source Video* uses the frame rate in the video file's own header, not a
   frame rate you set by hand for the video. If ping-pong is on, every render in this menu except
   *Render Fade* plays the In/Out range forward and back.
5. **Consider the burned-in readouts.** The Video Readout puts frame numbers, timecode and dates
   into the frame. The Look View Readout puts the date and time, and the traverse object's speed,
   g-force and altitude, there. The numbers then travel with the picture. *Source Video*
   leaves them out.

---

## Live video format effects

**Effects → Video Format Effects**

The same analog simulation, running on screen over the look view instead of only on an
export. Useful for judging a look interactively, and for showing a recreation as it would
appear on a given recording format.

It carries the same *Format* list and the main severity controls — tape noise, time-base
error, head switching, dropouts, interlace combing, scan lines, color smear — plus
*Recorded off a screen* and, under it, a **Camera Tweaks** folder holding every camera
parameter. The two keep their settings separately, so tuning one does not disturb the other.

### Where the camera is standing

The first four entries in Camera Tweaks describe the physical setup rather than a look, and
between them they decide how much of the frame the screen fills:

| Control | What it is |
|---|---|
| **Camera HFOV** | Horizontal field of view of the lens, in degrees. Default 65 |
| **Aspect ratio** | Shape of the camera's own frame, width over height — 1.78 is 16:9. Letterboxed into the view when it differs, because that is what watching phone footage in a wider window looks like |
| **Screen width** | Physical width of the screen being filmed, in metres |
| **Distance** | How far the camera is from it, in metres |

**Bezel width** and **Bezel brightness** draw the monitor's frame around the screen — the
width as a fraction of the screen's width, so it stays the same all the way round. It is a
real object in the room rather than a border drawn on the picture, so it is metered,
vignetted and grained with everything else: a dark bezel gets brighter as the auto exposure
opens up, and a hard enough *Black crush* will take it to black entirely. The glass
reflection stays on the glass and does not spill onto it, or into the room. The bezel shows only
when the framing leaves room around the screen. With a 16:9 picture at the camera presets, that
needs *Distance* above about 1 m.

The screen's half-width subtends `atan((width/2) / distance)` at the lens, and the frame's
half-width subtends half the field of view; the ratio of their tangents decides the framing. So
standing back, widening the lens or filming a smaller screen all shrink the picture in frame and
let the dark room in around it, and moving in or narrowing the lens crops into the screen.
**Extra crop** is a manual adjustment on top, for when you want a particular framing without
arguing with the numbers.

**It includes the on-screen display.** The HUD, the compass and the annotation layer are
composited into the picture before the effect runs, so they are degraded along with it
rather than sitting crisp on top. That is the difference between this and the other
entries in the Effects menu: those are shader passes inside the 3D render and can only
ever see the 3D scene, so this one runs after every view has drawn.

Two consequences of that:

- It costs two full-frame copies per frame that the other effects do not pay.
- The effect animates while the sitch is playing. Paused, the picture holds still — which
  is what a paused tape looks like — and any setting you change still takes effect
  immediately.

**It starts switched off in a new session.** It needs a *Format* other than *Pure digital (no
filter)*, or *Recorded off a screen* ticked. With neither, ticking it changes nothing. Its format
and tuning are remembered, so ticking it back on resumes where it was. A saved sitch stores the
format, the tuning and the on/off state, and restores them when it is loaded.

When it is on, renders that include the look view bake it into the output (see
[The render dialog](#the-render-dialog)).

---

## See also

- [Scripted Camera Moves](ScriptedVideo.md) — for scripted, repeatable camera moves rather
  than hand-flown ones
- [Long Exposure/Stacking](LongExposure.md) — trails rather than motion
- [Keyboard Shortcuts](KeyboardShortcuts.md)
