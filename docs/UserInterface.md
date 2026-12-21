# Sitrec User Interface

This page describes the Sitrec screen: menus, sliders, views, view headers, measurements, units, settings, time controls and 3D navigation. If you are new to Sitrec, start with [Getting Started](CustomSitchTool.md), then read the first list below. The second list is reference.

- **The basics:** [The Menu System](#the-menu-system), [Folders](#folders), [Checkboxes](#checkboxes), [Sliders](#sliders), [Color Pickers](#color-pickers), [Views/Windows](#viewswindows), [Navigating the Main View in 3D](#navigating-the-main-view-in-3d), [Time and Date User Interface](#time-and-date-user-interface)
- **Reference:** [The View Header](#the-view-header), [Per-view controls](#per-view-controls), [Measurements](#measurements), [Milliradian Reticle](#milliradian-reticle), [Units](#units), [Custom graphs](#custom-graphs), [Sitrec → Settings](#sitrec--settings), [Dark and light themes](#dark-and-light-themes), [Changing the Terrain](#changing-the-terrain)

Sitrec is a web application that will run in many popular desktop browsers like Chrome, Safari, Edge, or Firefox
but also refer to the [browser compatibility](SavingAndLoading.md#browser-support) section for details on local file system support. 
To run it you just enter or click on the URL of the installation. 
In this documentation I'll assume you are using the standard Metabunk installation at:

<https://www.metabunk.org/sitrec/>

You can add parameters to the address to open a particular sitch, load a file, or set the camera location or start time — see [URL Parameters](URLParameters.md).

## The Menu System

Sitrec's menus are similar to Mac/Windows menus in that there's a menu bar, and you can click on a menu to open or close it.

You can also drag the menu off the menu bar by clicking on the title (The name of the menu, e.g., "File"), and then dragging down. This will leave that menu open at the position you choose on screen. 

Drop a menu past the left or right edge of the screen and it docks in a sidebar on that side and stays open. Drag it out by its title to float it again.

To re-dock a menu in the menu bar, either drag it to the top of the screen, or double-click on the title. 

## Search Documentation

Open **Help → Documentation → Search Documentation** to search guide titles and page text.
Enter a few words, such as `wing flapping`, `frame rate`, or `background`. Results show the
page title, matching section and a short excerpt, with matching search terms highlighted.
Click a result to open that section in a
new tab. Press **Escape** or **Close** to return to Sitrec.

The search ignores letter case and matches word beginnings for words of at least three
letters: `wing flap` also finds `wings flapping`. All meaningful search words must match in
the same section or its title. Try fewer words if there are no results. Typing a phrase gives
nearby words a higher rank; quotation marks are not required.

Guide matches come first. **What's New in Sitrec** and the **Detailed Changelog** each
search only the latest release and show at most one matching section, at the end of the
results in that order. Older releases are not included in search results.

The **Search menus…** field at the top of Help finds controls in the current menus.
**Search Documentation** finds explanations in the guides, including features that are not
currently visible as controls.

## Diagnose System Issues

When a part of Sitrec does not work, for example with an error such as *Loading chunk 7024
failed*, open **Help → Diagnose System Issues…**. Sitrec checks its own files, the server, the
security policy of the site and the browser, and then shows a report. Each problem has a short
code, such as `E1 CHUNK-404`, a line that says what fails, and a line that says what to do.

Click **Copy Report**, or select the text, and send it to the person who runs the site. If you
cannot copy text from the computer, write down the codes and their titles. The report contains
no sitch data and no position. For what each check means, see
[Installing Sitrec](dev/Installing-and-configuring.md#diagnose-system-issues).

## Folders

Some menus have folders - essentially a sub menu - that you can expand. For example, the Object menu has one folder per object, and each object folder has its own Material folder. 

Some folders have a checkbox at the right end of their title line. It switches the thing the folder controls on or off: each object folder's checkbox shows or hides that object, and **Show → Camera View Frustum** shows or hides the frustum. When the checkbox is off, most controls in the folder are greyed out until you switch it on again. A few that still work while it is off, such as Name and Delete, stay live.

## Checkboxes

Options that apply separately to the Main and Look views share one row with two checkboxes. The left box is **M** (Main), and the right box is **L** (Look). Faint letters appear inside unchecked boxes; checkmarks replace them when enabled. Each box changes only its own view. This applies to grids, labels, pins, measurements, tracks, compasses, time displays and per-view shadows. Hover a box for its description. The matching view-header controls use the same settings.

To set several checkboxes at once, press one and drag over the others without releasing the mouse button. Each checkbox you pass over is set the same way as the first one: on if you pressed an unticked box, off if you pressed a ticked one. This works for the checkboxes in menu rows and for the checkboxes on folder titles, so with the object folders closed you can drag down the Objects menu to hide or show several objects. Every checkbox under the pointer is set, including the rows of an open folder that the drag passes through. Greyed-out checkboxes are skipped.

## Sliders

Most values in Sitrec are edited via sliders. You can modify these in various ways:

- Dragging the slider will quickly adjust the value.
- Editing the number directly - click on the number and type in a new value
- Dragging the number _vertically_ will change it in small increments
- Clicking on the number and then using the up/down arrows will change the number in single steps
- Right-click a slider or its name to set its range and step.
- Double-click the name to put the value back to where it started.
- Right-click a slider row and choose **Large slider** for fine adjustments on a full-width bar near the bottom of the window. Click outside it or press Escape to close it.

Most sliders will stop at the left or right minimum or maximum values, but some, such as the hours/minutes, etc., will wrap around and increment/decrement the slider above them. This makes it very convenient to adjust the time by dragging the seconds slider.

Some sliders will expand in scale if you drag over the right side, or contract in scale if you drag over the left side.

## Color Pickers
![Color Picker.jpg](docimages/Color-Picker.jpg)

Color pickers let you edit the hex value of the color directly, or you can change the hue, saturation and intensity with the slider and the 2D color selector. You can also switch between RGB, HSL, and HEX inputs. Clicking on the eyedropper tool allows you to sample a color from anywhere on screen. 

## Views/Windows

In Sitrec the screen is divided into windows called "Views". Typically, this will consist of:

- The main view: the "god's eye view" looking down at the world
- The look view: the simulated view through the camera set to match the video
- The video view: the original video.
- Overlay Views: Various overlays, things like compasses, or simulated camera HUDs.
- Graph views: various graphs showing things like the speed and altitude of the proposed target object. 
- Editor views: things like spline editors used to make a custom curve for something like Azimuth or Bank Angle.
- Simulator views: things like the simulated aircraft displays in the Gimbal sitches.

![The Sitrec screen with the menu bar at the top and the playback bar at the bottom. The main view fills the left half and shows a flight track over green land. On the right, from the top, are the video view, the look view and a graph with a blue speed line and a red altitude line](docimages/user-interface-views.jpg)
*The screen with four views. The main view is on the left. On the right, from the top, are the video view, the look view and a [custom graph](#custom-graphs). Each header is [pinned](#the-view-header) here, so each view shows its name. The video view shows a test clip. In the main view, the white line is the track, the cyan lines are the camera frustum, the red lines are lines of sight, and the green text is a measurement.*

You can modify a view in various ways:

- Double-click an empty part of the strip at the top of a view, or press the ⛶ icon on its header, to hide all the other views and make this one full-screen. Do it again to go back. A double-click inside a view does not do this.
- Under the **Show → Views** menu, you can toggle individual views on and off.
- **Hold the `Q` key** and drag a view to move it on screen.
- **Hold `Q`** and drag the corners or sides of a view to resize it.
- Where two views touch, drag the shared edge to resize both. This does not need `Q`.
- **View → Reset Layout** puts the open views back in a clean default grid.

`Q` is what separates "I am editing the layout" from "I am flying the camera" — without it, dragging inside a 3D view navigates the camera instead. Holding it highlights the edges of every movable view, and moves and resizes snap to their neighbours.

These layout changes are stored with the sitch when you save it (**File → Server → Save** or **Save As**, or **File → Local → Save Local** — see [Saving and Loading Sitches](SavingAndLoading.md)).

## Navigating the Main View in 3D

The main view is a 3D view on the world, very similar in concept to other 3D viewers like Google Earth. To move the camera around, you use the mouse

- Left Drag is like dragging the world around. The camera is what actually moves.   
- Right Drag tilts the viewpoint without moving the camera
- Center Drag rotates the camera around a point in the world
- With no middle button, Shift + drag does the same as Center Drag, and Ctrl (or Command) + drag does the same as Right Drag.
- The mouse wheel zooms in and out.
- Shift + the mouse wheel changes the camera's field of view instead of moving it. This is the same zoom the look view's wheel does, and it works in the look view too when [*Free Look Camera*](#free-look) is on (where the plain wheel is moving the camera). The Look camera's field of view can also be set exactly under Camera → FOV (Zoom). In a sitch whose Look camera takes its field of view from the recorded data - MISB metadata, or a track's zoom - Shift + the wheel does nothing on that view, because that value is a measurement of what the real camera did.

This camera is only your viewpoint in the main view. Moving it does not move the look camera, which simulates the camera that made the video. For a trackpad or a touch screen, see **Help → Mouse, touch and pen controls**.

When **Camera → Heading → Camera Heading** is **Manual**, a drag in the look view turns the look camera (its pan and tilt angles), and the view follows the mouse at once. What Sitrec calculates from the camera for the whole sitch — the lines of sight, ground tracks and angle graphs — is calculated again when the drag pauses for half a second. When every line of sight is the same line, as for a camera that does not move, the main view draws that one line, and it follows the drag at once. With **To Target**, the target aims the camera, and a drag does not change the view.

If you get lost, you can select "Reset Camera" from the View menu. This will put the camera back to the start position. In the custom sitch tool, it will put the camera back to the position calculated when you last imported a track. You can also get this by pressing "." on the numeric keypad.

You can also set a default with **Snapshot Camera** in the View menu.

## Time and Date User Interface

This section is a short introduction. [Time, Frames and Syncing](TimeAndSync.md) is the full reference for the Time menu, frames, Video FPS, the In and Out frames, and syncing a video to a track.

Sitrec is simulating a period of time. This time has a start time and a duration. There's three concepts of time that you need to understand in Sitrec:

### Frame Number/Time

A video has a total number of frames, and a specific number for frames per second (fps). A frame number can also be expressed as a time since the start of the video. The timeline in the **playback bar** at the bottom of the screen represents the frame. You can modify this in various ways:

- Drag on the timeline
- Drag the "Time (sec)" or "Frame in Video" sliders in the "Time" menu (or adjust the sliders as described earlier)
- Hold the Left or Right arrows to advance time forwards or backwards at the normal rate.
- Hold the Up and Down arrows to move through time at 10x speed: Up goes back, Down goes forward
- Tap `,` or `.` to single-step one frame backwards or forwards (hold to repeat).
- Tap `<` or `>` (Shift+`,` / Shift+`.`) to jump to the previous or next stop on the timeline: a timeline marker, the In or Out frame, or a keyframe that a tool has marked. If there is no stop in that direction, nothing happens.
- On a video view, right drag in the window to scrub time
- Press Space to play or pause.

The full table of time keys is in [Keys for time and frames](TimeAndSync.md#keys-for-time-and-frames).

### Start Time and Now Time

Start Time is the time at which the video starts. i.e. it's the time at frame 0 (the first frame) of the video. Using the correct time is crucial to recreate a video. Often the start time comes from the video data, but you also might need to edit it manually to find a match.

Now Time is the time at the current frame in the video. Essentially it's the start time of the video plus the frame time.

![The Time menu, with rows from Live Mode down to Playback Speed, open over the look view. The Now Time shows in white at the lower right of the look view, on two lines](docimages/time-menu.jpg)
*The Time menu, dragged off the menu bar, over the look view. **Time (sec)** is 20, so **nowTime** is 20 seconds after **startTime**. The two lines at the lower right of the look view are the Now Time.*

The Time menu shows both, in the **startTime** and **nowTime** rows near the top. When **Time (sec)** is zero they are the same.

The sliders for Year, Month, Day, etc. show the Now Time. Their labels are pink while **Use Time Zone in UI** is on: the sliders then show the time in the **Time Zone** row, not UTC. To sync the simulation and the video, go to a frame where something distinctive happens, then set the date and time of that moment. The Start Time follows.

The look view displays the Now Time in UTC format and in the user-selected time zone.

For time-lapse videos, you can adjust the simulation speed. To play back faster or slower without changing the simulation, use **Playback Speed** in the Time menu (1 = normal, 2 = twice as fast, 0.25 = quarter speed).

## The View Header

Move the mouse to the top edge of a view and, after a moment, a thin header bar fades in, with the view's name on the left and a few icons on the right (⛶ fullscreen, 📌 pin, and ✕ close). Text panels such as Notes also have ⧉ pop out. Pin the header to keep it on screen. In the main, look and video views the header is drawn over the picture: it does not move or resize the picture, so while it shows it hides a thin strip at the top. Graphs, editors and other panels start with their header already showing. The header is also the drag handle: drag it to move the view, no `Q` needed. Double-clicking an **empty** part of the bar toggles fullscreen, the same as the ⛶ icon.

### Header menus

The name on the left is a menu, and it holds the controls that only affect *that* view:

- **Main** — Measurements, Labels, Pins, Lines of Sight, Current LOS, Camera Frustum, Lat/Lon Grid, Show Tracks, Extend Tracks to Ground, Compass, Time Display, Object Scale, Field of View, Y-Compress, and a Night Sky group (satellites, star names, only label planets, equatorial grid).
- **Look** — Free Look, Measurements, Labels, Pins, All Tracks, Lat/Lon Grid, Show Tracks, Extend Tracks to Ground, Compass, Time Display, Readout, North Up, Y-Compress, a Night Sky group (satellites, star names, only label planets, equatorial grid, celestial vectors), and an Overlay group (camera overlay, transparency, color key, ground video).
- **Video** — Zoom %, Rotation, Readout, Grid, Annotations, EXIF / Metadata, Remove Video, an Adjustments group (effects, brightness, contrast) and a Masking group.

A **readout** is the panel of figures drawn over a view — whichever of the date, time, frame number, timecode, speeds and altitudes you have switched on. Each view has its own: the look view's is the **Look View Readout** and the video view's is the **Video Readout** (Show → Look View Readout and Video → Video Readout, where you choose which figures appear). Switching one on before you have chosen anything gives you something to see — the frame number on the video, the UTC clock on the look view — placed top right. In a view's own menu the row is just **Readout**, because the menu you opened already says which view it is.

These are the *same* controls as the ones in the Show, View and Video menus, not copies: changing one changes the other. It is one setting, shown in two places. The header simply puts them where they apply, under short names — "Measurements in Look" is just "Measurements" under **Look**, and the original wording is still in the tooltip. An item that does not apply to the current sitch (no video loaded, no night sky) is left out rather than shown greyed.

**Object Scale** in the Main menu is an extra size multiplier for 3D objects that applies *only* in the main view, on top of Objects → Global Scale. It is for finding a small object from far out without changing what the look view — the camera's own view — would really see.

### Header icons

Next to the name, the busiest of those are repeated as one-click icons.

![Three header bars, one under the other, named Main, Look and Video. Each has a row of small icons after the name, and fullscreen, pin and close icons at the right end. Lit icons have a pale plate behind them, and dim icons are grey](docimages/user-interface-view-headers.jpg)
*The header bars of the main view, the look view and the video view. Each is pinned, so its pin has a pale plate behind it. Only the look view shows the time in this sitch, so only the **Look** bar has the clock.*

**Main** and **Look** open with the same run, in the same order, so a glance along either bar reads the same way:

| Icon | Control |
|---|---|
| struck-through eye | Declutter |
| **L** | Labels |
| map pin | Pins |
| green dimension line | Measurements |
| green ruler | V/B Measure: off, the line, or the line with its circle (the icon becomes a ring); each click moves to the next |
| a track | Show Tracks |
| a track with a curtain under it | Extend Tracks to Ground |
| a satellite | Satellites |
| a star and an **S** | Star/Planet Names |
| a globe with latitude and longitude lines | Lat/Lon Grid |
| compass rose | Compass |
| clock face | Time Display |

**Main** then adds the three things only it draws: red parallel lines for Lines of Sight, a white line down a greyed-out frustum for Current LOS, and a cyan triangle for the Camera Frustum.

**Look** puts **Free Look** — three orthogonal axes — *ahead* of that run, because it is the one button that says who is flying the camera rather than what the view is drawing, and it then adds a data panel for its readout and the **video overlay** button after it. **Video** adds the data panel for its own. Click the camera icon at the end of a view's bar to open [Render Preview](Video.md#the-render-dialog) with **Single View** and that view selected. You can scrub, play, switch views, or choose **Single Image** to save a PNG or JPEG.

**Video** also has **100%**, which sets the video zoom to 100% and stays lit while it is there. At 100% the whole frame fits in the view, as large as it can be. It remembers the zoom it took you away from, so pressing it again puts the video back exactly where it was.

An icon whose control is off is drained of color and dimmed, so a glance along the header tells you what the view is showing. They are the same controls again, not a third copy — click the icon or the menu row, it makes no difference — and an icon whose control does not exist here (no compass, no night sky, no clock drawn on this view) is simply absent.

### Declutter

**Declutter** is the first icon of that run, and it hides most of what is drawn over that view in one press: labels, pins, measurements, the V/B measure, tracks, star names, the lat/lon grid, lines of sight, the frustum, the compass, the clock and the readout. It does not change Satellites, Current LOS, the equatorial grid, celestial vectors or the video overlay. It lights up to say the view is clear. Press it again and exactly the ones that were showing come back. If you switch something back on by hand in between, Declutter re-arms, and the next press clears the view again from wherever it now stands.

### Free Look

**Free Look** hands the look camera to the mouse, so it flies exactly like the main view's camera — left-drag moves the world, middle-drag orbits the point under the cursor, right-drag looks around, the wheel zooms, and WASD walks. While it is on, the Camera menu's Location and Heading sources are suspended, because you are the one aiming. Where you fly to is written into the camera's Location as you go, so switching it off keeps the camera exactly where you left it — which makes the mode a way of *choosing* a camera position, not just a way of looking around.

Free Look is also the one icon that stays on screen when the header is hidden. It sits exactly where it would be on the bar, and it is a working button: press it and you are back out of the mode. With a mouse you will usually not need to — moving the pointer up to it brings the bar in around it, and you press the real one — but on a touch screen, where there is no hover to bring the bar back, it is the way out. Nothing shows there when Free Look is off.

Because those sources are suspended, touching any of them switches Free Look off first: change anything under Camera → Location or Camera → Heading — or press **Alt+C** to drop the camera on the point under the cursor — and the camera comes back off the mouse, with **Free look disabled** shown briefly over the look view. Nothing is lost: the camera stays where you flew it, and the control you just reached for takes effect from there.

Camera → FOV (Zoom) is the exception, because the field of view is not part of the pose and is never suspended. VFOV, HFOV, 35mm Equiv and Shift + the wheel all keep working while you fly, so you can frame what you have flown to without leaving the mode.

### Show Tracks

**Show Tracks** is a switch for each view: the button on the main view's header bar hides or shows the tracks in the main view only, and the button on the look view's header bar does the same in the look view only. In the Tracks menu they are **Show Tracks in Main** and **Show Tracks in Look**. Each is a switch of its own rather than a write over every track: it decides whether tracks are drawn in that view at all, and each track keeps its own setting underneath it. So you can turn it off to clear the view and turn it back on to find exactly the tracks you had showing — nothing is remembered because nothing was changed. To go further and switch every track back on, including the ones you turned off one at a time, **double-click** it on the main view's header bar (or use **Show Every Track** in the Tracks menu).

In the **look view** a track appears only when its own **Show in look view** is on, and that is off by default. So a new sitch draws no tracks in the look view, and the look view's **Show Tracks** is on only while the look view draws at least one track. If you turn it on when the look view would still draw no track, it also turns on **Show in look view** for every track that is showing. Otherwise it leaves each track's own setting alone, as the main view's switch does: turn it off and on again and you get the same tracks back. Tracks you have hidden are left alone — they are not drawn anywhere, so there is nothing yet to say about which views would draw them. To turn on **Show in look view** for every showing track while the look view's **Show Tracks** is on, use **Match Look View to Show Tracks** in the Tracks menu.

### Extend Tracks to Ground

**Extend Tracks to Ground** works over every track at once and does remember what it found: turning it back off restores the ones that were extended. **Double-clicking** it is the blunt version — it clears it on every track and forgets the mixture.

### Video overlay

In **Look → Overlay**, select **MQ9**, **Wescam MX**, **ATFLIR**, **Milliradian Reticle**, or **None**. Each camera has its own selection. If you move a camera to another Look pane, its selection follows it. **Show → Views** controls the same overlays. Choosing **None** leaves the video controls and **Ground Video** unchanged.

Importing a transport stream (TS) video selects **MQ9** by default. When you sync several TS recordings and add matching Look views, each camera starts with MQ9. Syncing the same recordings again or reopening a saved scene keeps your choices.

The **video overlay** button looks like two overlapping frames. Click to hide the video or restore it at its previous transparency. Hover over the button to adjust the slider. You can also use **Look → Overlay → Transparency %** or **View → Vid Overlay Trans %**. All three controls share the same setting. On a touch screen, tap the button to toggle the video and use the Look menu to adjust transparency.

## The left toolbar and object movement

Move the pointer to the left edge of Main or Look view to reveal its vertical toolbar. Use
its pin to keep it visible. Both toolbars have a **Move mode** icon: click it to open the
choices **Surface**, **Camera plane**, **In / out** and **Screen plane**. The selection is
shared between the two views.

Hold **Opt** (Option) on a Mac or **Alt** on Windows or Linux to show this icon at its normal
position even when the toolbar is hidden. Holding the same key also reveals the move widget
near an editable object, so you can drag the widget or the object itself. **Opt+M** on a Mac,
or **Alt+M** on Windows or Linux, cycles the four modes.

See [Moving Objects](MovingObjects.md) for the constraints, widget colors, drag directions
and altitude locks. Camera plane and In / out use the Look camera in both views; Screen
plane uses the camera of the view where the drag starts.

## Per-view controls

Anything that can be shown in one view but not another is a **pair** of controls, named the same way throughout: "Labels in Main" and "Labels in Look", "Equatorial Grid in Main" and "Equatorial Grid in Look", and so on. The two are independent — neither is a master switch for the other — so a ticked box always means the thing is on in that view. In the view's own header menu the "in Main" / "in Look" is dropped, because the menu you opened already says which view it is. The celestial grids and the constellation lines have a third control, "in Video", which draws them over the video (see [Celestial Display](Celestial.md)).

## Measurements

**Show → Measurements** holds the measurements drawn in the 3D views. A measurement is either the **altitude** of one thing (its height above ground level (AGL) and above [mean sea level (MSL)](GIS.md#three-kinds-of-height)) or the **distance** between two things. **Measurements in Main** and **Measurements in Look** turn all of them on or off in each view. The [V/B measurement](KeyboardShortcuts.md#placing-things-in-the-world) is separate: **V/B Measure in Main** / **in Look** show it, **V/B Circle in Main** / **in Look** add its circle, and the ruler icon on each view's header bar cycles through off, the line, and the line with its circle.

In a custom sitch, **Add Measurement** opens a dialog. Select the measurement type, then select the thing to measure: first its kind (Camera, Traverse, Track, Satellite, 3D Object, Pin or Building), then the item in the list. A distance has a **From** and a **To**. You can also set a label (text shown above the value), the color, the line width, and units that are different from the sitch units. For a building, the measurement uses the middle of the roof. A list with many items has a filter box above it: type part of a name or a number to make the list shorter.

The **Satellite** list starts with the two tracks in **Satellites → Satellite to Track** ("Satellite" and "Satellite 2", shown with the name of the satellite each one follows). After them come all the satellites in the loaded satellite data, with their NORAD numbers. The two kinds of entry can give different positions for the same satellite. A Satellite to Track track uses one set of orbital elements for the full sitch: the set that is best for the first frame. A satellite from the list uses the best set for the time of each frame, the same as the satellites drawn in the sky. If a satellite fires its engine during the sitch, use the satellite from the list.

Each measurement then has its own entry in the folder. The checkbox at the right end of the entry shows or hides that measurement. Click the entry to open the same dialog, where you can change it, show or hide it with **Show**, or **Delete** it. Click the entry again to close the dialog and keep the changes. Click a different entry, or **Add Measurement**, to keep the changes and open that dialog instead. A new custom sitch starts with three measurements: the camera altitude, the traverse altitude, and the distance from the camera to the traverse. The two traverse measurements are not drawn until the traverse has a real target: a traverse method other than **Target Object**, a target track that you loaded, or a Target position that you set. In a view where one end of a measurement is behind the Earth, that end has no arrowhead, and the Earth hides the part of the line behind it. The label is hidden when its own point is behind the Earth. A sitch saved before this feature is converted when it is loaded, and it is saved in the new form. If the thing a measurement uses is deleted, the measurement is not drawn, and its dialog shows the missing item as "not found".

## Milliradian Reticle

**Show → Views → Milliradian Reticle** draws the ranging reticle and the clock of a handheld
thermal imager's display over the look view. The reticle is centered on the look view. Its ticks
are 1 milliradian (mrad) apart, with a longer tick every 5 mrad. The spacing comes from the look
camera's field of view and from the look view's **Video Zoom**, so you can read the size or the
offset of an object in milliradians at any zoom.

Like the real display, it has two reticles, chosen by the width of the video image in
milliradians. With no video loaded, a 4:3 area in the middle of the view counts as the image.

- An image 21.8 mrad wide or wider shows the wide reticle: 15 mrad to the left and right, 10 mrad
  up and 5 mrad down, with the numbers 5, 10 and 15 under the horizontal bar.
- A narrower image shows the narrow reticle: 3 mrad in each direction, with end marks only and
  the number 3.

![Two views of the same size, each showing the Moon on a black sky with no video loaded and a clock at the lower left. On the left, the wide reticle with the numbers 5, 10 and 15. On the right, the narrow reticle with the number 3, on a larger Moon](docimages/user-interface-mrad-reticle.jpg)
*The wide reticle (left) and the narrow reticle (right). The look camera follows the Moon, so the
center of each reticle is on the center of the Moon. The dark part of the Moon does not show.*

Its settings are in **View → Reticle OSD**, which is shown while the reticle is on:

- **Show Clock** draws the date and time in the lower left of the image, as MM/DD/YY HH:MM:SS.
  It shows the time in the zone selected in **Time → Time Zone**.
- **Clock at Start** is what the camera's clock read at the start of the sitch, as
  MM/DD/YY HH:MM:SS, for a camera whose clock was not set correctly. The clock then counts on
  from that reading. Leave it empty to show the time in the zone selected in **Time → Time Zone**.

## Units

**Physics → Units** sets the unit system for speeds, distances and altitudes shown in the menus, readouts and graphs. It has four values:

| Units | Distance | Altitude | Speed | Vertical speed |
|---|---|---|---|---|
| **Nautical** | nautical miles (NM) | feet (ft) | knots (kt) | feet per minute (fpm) |
| **Imperial/US** | miles (mi) | feet (ft) | miles per hour (mph) | feet per minute (fpm) |
| **Metric** | kilometers (km) | meters (m) | kilometers per hour (km/h) | meters per second (m/s) |
| **Feet only** | feet (ft) | feet (ft) | feet per hour (fph) | feet per minute (fpm) |

A change converts the values already in the menus, so the sitch itself does not change: 1 NM becomes 1.852 km. The unit system is saved with the sitch. To choose the units that a *new* sitch starts in, use **Sitrec → Settings → New Sitch Startup → Units**.

## Custom graphs

**Show → Graphs → Add Custom Graph** opens a new graph window. Each graph has its own folder in **Show → Graphs**, named from its graph ID until you give it a **Title**. The same controls are available from the graph window’s header menu. In the folder:

- Choose an **entity**, then a **measurement** for each axis. **X entity** and **X measure** control the horizontal axis; **Timeline** offers **Frame** (the whole clip) and **Frame A→B** (only the In/Out range).
- **Y1 entity (left)** with **Y1 measure**, and the same two rows for Y2 and Y3 (both on the right) — up to three measurements, on a left axis and two right axes. **None** leaves a series out. Changing one axis leaves the others alone.
- **Show Last (secs)** — 0 plots the whole clip. Any other value plots only the last seconds up to the current frame, so the trace scrolls during playback.
- **Show**, **Dark** and **Toggle Legend** — show or hide the graph, set its theme, and show or hide its legend.
- **Remove** — deletes the graph.

Entities appear as their sources become available: tracks and objects, Point Track, CamMotion, Analyze Motion, Horizon, Sun, and numeric values read from the video's on-screen display (OSD). Their measurement lists include units and update as sources are added, removed or renamed. An unavailable saved selection stays selected so it can reconnect when its source returns.

Tracks and objects offer ground speed, 3D speed, vertical speed, heading, acceleration in g, altitude above the WGS84 ellipsoid (HAE), and slant range from the look camera where applicable. Speed and altitude Y axes keep a minimum span of 10 in the displayed units, centered on the data. HAE is not height above terrain or mean sea level. Slant range uses the look camera's position at each frame. Object values follow the underlying position track before display-only ground-clamp adjustments. Acceleration is the magnitude of the second position derivative, expressed in g; it does not include a gravity offset.

Choose **Add Custom Graph** from an object's menu or a track's editing/display menu to open a named graph with ground speed on the left and altitude on the right. You can then choose other measurements in its header menu.

Custom graphs are available in a custom sitch and in other sitches you can modify, and they are saved with the sitch.

## Sitrec → Settings

**Sitrec → Settings** holds your own preferences. They are not part of a sitch. When you are logged in they are saved to the server; otherwise they are saved in your browser's cookies.

- **Language** — the language of the user interface. A change reloads the page, so save your work first.
- **Theme** — Classic, Dark or Light colors for the menus and the 2D views. See [Dark and light themes](#dark-and-light-themes).
- **Performance Preset** — **Quality**, **Balanced**, **Fast** or **Minimal**, for fast or slow computers, and **Software**, for a computer that draws 3D graphics without a GPU. It shows **Custom** after you change a setting in **Performance Tweaks**. When the browser draws the 3D views without a GPU (software rendering), Sitrec uses the Software values for that page: 35% render scale, no antialiasing, fewer and coarser terrain tiles, Max Details 15, no sky gradient or haze, no stars in the main view of a new sitch, and video up to 360P. A setting that is already lower stays as it is. Max Details 15 is the maximum zoom of the standard elevation sources, so elevations and AGL readouts from them stay the same, but a point picked on the drawn ground can move a little. Every preset sets every Performance Tweak. Your saved settings do not change. A preset that you then select is used and saved as usual.
- **Performance Tweaks** — the individual settings: **Render Scale**, **Antialiasing (MSAA)**, **Tile Segments**, **Tile Detail** (how fine the terrain map tiles are), **Atmosphere** (the look view's sky gradient and haze), **Stars in New Sitch Main** (stars and planets in the main view: a change sets them in the open sitch, and every new sitch starts with this value; a saved sitch keeps its own), **Max Details** (terrain detail), **Frame Rate Limit**, and **Max Resolution** (the largest size of a decoded video frame).
- **AI Model**, **Sitrec Focused**, **Voice Model**, **Enable old AI models**, **AI Effort** and **Refusal Fallback** — settings for the AI Assistant. They are shown only when the assistant is available. See [The AI Assistant](AIAssistant.md).
- **API Keys…** — use your own keys for the AI Assistant, map and terrain providers, and data feeds. See [Your API Keys](APIKeys.md).
- **SITREC_ ENV Override…** — your own values for the `SITREC_` settings that the installation lets you change. Type lines in `shared.env` format (`SITREC_NAME=value`); each line replaces the installation's setting of that name, for you only. The text is saved with your other settings. Use **Save and Reload** to see a change, because most settings are read when Sitrec starts. A few are read before your settings load and do not change even after a reload: `SITREC_TERRAIN_URL`, `SITREC_CHANNELS_ENABLED` and `SITREC_TRACK_STATS`. Only names that start with `SITREC_` and that the installation allows (its `ALLOW_OVERRIDE` setting) are used, and only for what the browser reads: a setting that the server reads does not change. When the installation allows no setting, this entry is not shown.
- **Center Sidebar** — turns on a third menu sidebar between split views. Drag a menu to the divider line to dock it there.
- **Show Attribution** — the credit for the map and elevation data, drawn over the view.
- **Show Filename** — the name of the current video file, drawn at the bottom of the view and in exported videos.
- **New Sitch Startup** — how a new sitch begins: its **Units**, and an optional start location (**Use Start Location**, **Start Latitude**, **Start Longitude**, **Start Altitude (m)**), and **3D Buildings** when a 3D buildings source is available. Whether a new sitch shows stars and planets in the main view is set by **Performance Tweaks → Stars in New Sitch Main**. A saved sitch always uses its own units, camera and stars.
- **Use Beta updates** — on installations that offer a Beta version, use it instead of the fully reviewed Shipped version. After a change, Sitrec asks whether to reload now. When a Shipped version that is newer than the Beta arrives, that Beta is retired: everyone gets Shipped until a Beta at least as new is available. A sitch saved with a retired Beta opens in Shipped without a question.

## Dark and light themes

**Sitrec → Settings → Display Settings → Theme** sets the colors of the user interface. It has three values:

| Theme | Result |
|---|---|
| **Classic** | The look before themes, and the start condition. The menus are dark, and each view has its own original colors: most are dark, and the classic curve graphs (Show → Graphs) are white |
| **Dark** | Dark menus, and every view that has a theme is white on black |
| **Light** | Light menus, and every view that has a theme is black on white. Light suits printed figures |

The views that have a theme are the 2D panels: the graphs (Show → Graphs, custom graphs, the [Video QP Graph](VideoQPGraph.md)), the curve editors such as the FOV Editor, Notes, the chat and debug panels, and the Audio Spectrum. The 3D views and the video view do not change.

A change of the Theme setting sets **all** of those views to the new mode. After that, each view is independent:

- The **◐** button in the header of a view, to the left of the fullscreen button, changes **that view only**.
- **Shift + click** on the ◐ button changes that view, and then sets **all other views** to the same mode. The menus do not change: only the Theme setting changes them.

A view draws its lines in colors that are clear on its background. When a graph has a color for one theme only, Sitrec calculates the color for the other theme: greys are mirrored (white text becomes black text), and a color keeps its hue but becomes darker for a white background or lighter for a black one.

The Theme setting is saved with your other settings, not in a sitch. A sitch saves the mode of a view when you set that view yourself with its ◐ button, or when the view is not in your theme. So a sitch that you open follows your own theme, except for a view that its author set on purpose, such as one white graph. A mode that was saved stays saved when the sitch is saved again.

## Changing the Terrain

The Terrain menu has two separate dropdowns that are easy to confuse:

- **Map Type** — the *imagery* painted onto the ground. The standard Metabunk installation defaults to "ESRI World Imagery" (satellite). The full list depends on the installation's configuration and typically includes MapBox, several ESRI layers (World Imagery, Hillshade, Topo, Shaded Relief), USGS layers, Open Streetmap, MapTiler, EOX, and day-by-day satellite mosaics (Black Marble city lights, MODIS and VIIRS true color).
- **Elevation Type** — the *shape* of the ground: the digital elevation model. This is a different setting from Map Type, and it is the one that determines terrain heights, ground-level readouts and anything that intersects the ground. The default is AWS Terrarium; a National Map 3DEP source is available for the US.

Changing Map Type changes only what you see. Changing Elevation Type changes measurements.

With **3D Buildings** on and **Buildings Source** set to **Google Photorealistic**, the situation changes again: the basemap is suppressed and the visible ground is the tile mesh, which includes buildings and trees and is a different surface from the elevation model. See [GIS Concepts in Sitrec](GIS.md) for what that means for altitudes.

If Sitrec cannot load the Google Photorealistic scene, it turns off **3D Buildings** and restores the selected map and elevation model in all views. Turn **3D Buildings** on again to retry. If you save while it is off, the sitch will reopen with the map.

[Terrain and Elevation](Terrain.md) describes the Terrain menu in full, and elevation-source configuration is covered in [Custom map, elevation, and water sources](dev/CustomTerrainSources.md).
