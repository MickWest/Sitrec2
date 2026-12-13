# Cockpit and Passenger Views

Use **Camera → Advanced → Camera Tweaks → Camera Position Offset → Aircraft view**
to look through a windshield or a passenger window. **Position** chooses the
flight the camera follows. **Seat** places your eye inside the aircraft and sets
the initial direction and zoom.

![A 737-800 in the Main view on the left. Two Look views on the right show the tilted horizon through the windshield above and the left wing through a passenger window below.](docimages/aircraft-views-one-flight.jpg)

*One flight, three views. Camera 2 looks forward from the left pilot seat.
Camera 1 looks over the wing from 19A. [Set up both views](#two-cameras-on-one-flight).*

## Start with the flight

1. Open a custom sitch. If you have flight data, drag the [track file](Tracks.md)
   into Sitrec. To try a moving view without a file, use
   [Flight Sim](CameraAndTarget.md#flight-sim) in the next step.
2. Choose the camera at the top of **Camera**. Under **Location → Position**,
   select the aircraft's track or **Flight Sim**. **Manual** keeps the camera
   in one place so you can inspect the interior.
   If you have several cameras, check the number beside **Camera Position Offset**.
   A Look pane's header selects which camera the pane shows. It leaves the
   camera selected for editing unchanged.
3. Expand **Advanced** near the bottom of **Camera**, then **Camera Tweaks →
   Camera Position Offset**. If the flight has a model, **Track aircraft**
   shows its name. All cameras on the flight use that model. To change it,
   open the flight's object under **Objects** and [choose a model](CustomModels.md).
4. Set **Aircraft view** to **Cockpit view** or **Passenger view** and choose
   a **Seat**. Sitrec offers only the views the model supports. **Cockpit only**
   means there are no passenger seats. **No interior** leaves **Manual offset**
   available. If the position has no model, you can choose **Aircraft** here.

![Two Camera Position Offset panels. On the left, Track aircraft shows the Southwest 737-800 and Seat is set to 18C. On the right, the Aircraft menu offers a choice of models.](docimages/aircraft-views-track.png)

*On the left, the track supplies the 737-800. You can change seats, but the
aircraft name is read-only. On the right, a camera with a **Manual** position
has its own aircraft menu. The same rule applies to cockpit and passenger views.*

For the examples below, use **737-300 · Classic** on the track object or
choose it in **Aircraft** on a bare track. The seat positions and window
spacing use the plane's dimensions. On airliners the outer seats can move
inward where the fuselage narrows near the tail. The wings and engines you see
through the windows come from the track model.

The cabin uses flat panels with window openings. Sitrec hides the outer skin
for this camera, and hides the panels in exterior views. Some panel corners
extend beyond the curved skin. Use the seat view to compare sight lines and
framing. The panels are too approximate for measuring cabin clearances.

## Try a pilot seat

Set **Aircraft view** to **Cockpit view** and **Seat** to **Left**.
Press play and watch the terrain through the windshield. Switch to
**Right** to see how the windshield posts move across the scene. Some aircraft
offer a single **Center** position.

The cockpit starts looking forward, tilted down 6° with a 67° vertical field of
view. Drag in the Look pane to look around. Scroll to zoom. The interior is
simplified. Watch the horizon through the windshield to see the bank angle.
The gauges on the instrument panel stay fixed during flight.

## Try passenger seat 12A

Set **Aircraft view** to **Passenger view** and **Seat** to **12A**.
Sitrec aims slightly forward through the left window,
tilted down 10° with a 63° vertical field of view. Change to **12C** to see
the same window from the aisle, or **13F** to look out on the right.

![Seat plan for rows 11 to 13 of the 737-300, nose up. The arrow from 12A points through the left window. The Look view shows the wing below the horizon.](docimages/aircraft-views-12a.jpg)

*The 737-300 reference layout has 149 seats. The rows on the two sides are
staggered and there is no 12F. Airline layouts vary. When matching footage,
compare the window frame and wing position as well as the seat number.*

## Adjust the view

**Choose the seat before fine-tuning.** Selecting a seat resets the
offsets, aim and field of view. To recover the starting view, choose another
seat and then switch back.

| What you want to change | Control |
|---|---|
| Where you look | **Camera → Heading → Pan (Az)** and **Tilt (El)**. Choosing a seat sets **Camera Heading** to **Manual** and turns on **Relative Heading**. Pan 0° looks forward, −90° (270°) left and 90° right. Tilt 0° follows the aircraft's nose. |
| How the camera tilts sideways | **Camera → Heading → Roll** starts at 0°. Leave it there to hold the camera level with the cabin as the aircraft banks. |
| How much of the window you see | **Camera → FOV (Zoom) → VFOV (deg)**. Choosing a seat sets **Camera FOV** to **Manual**. Increase the angle to see more of the frame. Decrease it to zoom in on the scenery. |
| Where your eye is | In **Camera Position Offset**, increase **Offset X** to move right, **Offset Y** to move up or **Offset Z** to move toward the nose. The axes move with the aircraft even when you turn to look sideways. |
| Dust and wipe marks | **Window cleanliness (%)** starts at 95. Set it to 100 for clear glass or lower it to make the marks more visible. |

![The Camera Position Offset panel shows Passenger view, Diamond DA40 NG, seat 1A and window cleanliness 0. Spots on the window are visible against the sky and wing.](docimages/aircraft-views-offsets.jpg)

*At 0% the window marks are strongest. This camera has no model on its path,
so it has an Aircraft picker. The offsets here are in feet. Check the units
on your controls before entering a value.*

The offsets measure from the aircraft's position on the path. For example,
12A in the full-size 737-300 starts at about **X −1.43 m, Y +0.47 m, Z +1.40 m**.
To lean 5 cm closer to the left window, change X to **−1.48 m** (about **−4.86 ft**).
Small changes matter when the window is close to your eye.

Choosing a seat turns off **Free Look Camera** and **Satellite Mode** and
switches to perspective. If the cabin disappears after you move the camera,
turn off **Free Look Camera** in **Camera Tweaks**.
If only nearby parts of the frame disappear, check **Near Plane (m)** in the
same folder. Choosing a seat sets this to **0.008** so you can see objects
close to the camera.

## Two cameras on one flight

1. Set up **Camera 1** at a passenger window. Note the name under **Position**.
2. Click **Camera → Add Camera**. The new camera starts at the current viewpoint
   with **Position** set to **Manual**. With **Camera 2** selected, choose
   **the same flight track** under **Location → Position**.
3. Set **Aircraft view** to **Cockpit view**. Both cameras now use the same
   **Track aircraft**. Choose the pilot seat for Camera 2.
4. Choose **View → Look Views → Add Look View**. Set **Look 1** to **Camera 1**
   and **Look 2** to **Camera 2**. Use **Tile Main and Looks** if the panes overlap.

![Left, Look Views assigns Look 2 to Camera 2. Right, the Camera menu shows Camera 2 selected with Position still set to Manual.](docimages/aircraft-views-look-2.png)

*Why is Look 2 stationary? The left menu tells you which camera it shows.
On the right, change **Position** from **Manual** to the flight track.
**Camera Heading** can stay on **Manual** so you can look around.*

If both panes change seats together, check that each shows a different camera.
If one view stays still during playback, check that camera's **Position**.
Save the sitch after changing it so the camera follows the flight when you reopen it.

Changing the track model updates both views. Sitrec keeps each seat number when
it can. If the new layout lacks that seat, check the first available seat that
Sitrec selects. If the new model lacks the entire view, the camera returns to
**Manual offset** and continues along its path.

Both seats follow the linked aircraft's motion, including banking when enabled.
If the view shakes, adjust [smoothing on the track](Tracks.md#smoothing-and-interpolation)
for both cameras. On a path without a linked object, use each camera's own
**Advanced → Smoothing** controls.

## Preview a seat in the designer

Select the Look camera and its track first. In the object's folder, click
**Object Designer…**. Keep the current design or choose an aircraft under
**Designs**, then click **Customize…**. Turn off **IR** and select **Cockpit** or **Passenger**.
Only supported views appear. For example, the Cessna 152 has cockpit seats
only. The 172S also offers rear seats **1A** and **1B**.

Choose a seat, drag to aim and scroll to zoom. **Fit** restores the seat's
starting view. The **XYZ** readout here always uses meters.
**Use in Look View** copies the seat, aim, zoom and window setting to the
selected camera. It keeps the camera's current track. If you see **Different
track model**, open the track's aircraft in **Objects**. Use **Apply to object**
there to change the design for all its cameras. On a path without a model,
**Use in Look View** also supplies the design. The standalone [Object Designer](CustomModels.md#procedural-custom-objects)
can preview seats. Only the designer inside Sitrec has **Use in Look View**.

## Save or leave the seat

[Save the sitch](SavingAndLoading.md) while seated to keep each camera's
seat, offsets, aim, zoom and window setting. The track object stores the
shared design. Opening an older sitch with conflicting designs uses the
track model. An exported GLB contains only the exterior.

To leave the cabin, set **Aircraft view → Manual offset**. This restores
the offsets, heading and zoom you had before entering. The camera continues
to follow its current **Position** source.
