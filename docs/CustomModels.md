# Objects and 3D Models

An object in Sitrec can be a simple geometric shape such as a sphere or a box, a built-in model such as an aircraft, a drone or a ship, a preset vehicle such as a balloon or a tethered aerostat, a 3D model that you import, or a flock of birds. This page explains each one, the model file formats that Sitrec accepts, and how to prepare a model in Blender. To add an object to a sitch, see [Adding Objects and Tracks](SceneObjects.md).

- [Object Designer](#object-designer), [Lights](#lights), [Geometry](#geometry) and [Material and thermal settings](#material-and-thermal-settings)
- [Built-in Models](#built-in-models) and [Procedural Custom Objects](#procedural-custom-objects)
- [Ground objects](#ground-objects), including transmission towers, utility poles, trees and boulders, and [Buildings](#buildings)
- [Dimensions](#dimensions)
- [Supported Model Formats](#supported-model-formats), including [PLY Files](#ply-files)
- [Custom Models using Blender](#custom-models-using-blender), including [Aircraft navigation lights](#aircraft-navigation-lights)
- [Flocks](#flocks)

## Object Designer

In **Objects**, open the folder for the object you want to change and click **Object Designer…**. You can also right-click an object in the view and use **Object Designer…** in its editor. The name below the preview tells you which design you are editing. The object's name in the sitch stays the same when you change its design.

The designer opens on **Designs** with the object type **Common**. This page has one or more of the usual objects of each type, such as an airliner, a helicopter, a drone, a car, a balloon and a person, and a sphere and a box. To see the other designs, choose a different object type or type in the search box, which looks through all the types.

1. Choose **Geometry** for a shape, **Model** for a built-in or imported 3D model, or **Designs** for an editable preset. **All** searches across the three sections.
2. Select a tile and drag the preview to look around the object. Scroll to zoom. Use the tabs under the preview to edit the object. Double-click a design to open its **Customize** page.
3. Click **Use this object** to apply all changes in one undo step. **Current object** restores the starting design in the preview. **Cancel** closes the designer and leaves the scene unchanged.

Older sitches open with their geometry, models and custom designs converted automatically. The saved file changes only when you save the sitch again.

The object's folder also holds **Name** and the controls for positioning and showing the object. **On Track** opens the associated track. Objects you create have **Delete Object** at the end of the folder. To experiment with lighting and size, open **Sitrec → Model Inspector**. Its red, green and blue lines mark the axes and the yellow arrow points toward the sun.

### Lights

In **Object Designer → Designs**, set **All object types** to **Lights**. The preview shows a wall and a floor with 1 m tiles. The lamp starts 3 m above the floor. Only the fixture goes into your scene.

| Preset | Use | Controls |
| --- | --- | --- |
| Point light | A bare bulb shining in all directions | Brightness in candela, diameter and range |
| Spotlight | A beam you can aim | Full beam angle, edge softness, range, diameter, pan and tilt |
| Area light | A rectangular panel that lights one side | Brightness in cd/m², width, height, pan, tilt and roll |
| Strip light | A long, narrow panel | The same controls as Area light |

For a wall light, put the object on the wall. Choose **Area light**, aim **Pan** away from the wall, set **Tilt** to −90° and increase **Arm length** to spread the light farther down the wall. Pan turns right at positive angles. Tilt is 0° straight ahead and 90° straight up. Roll turns the panel about its beam. A larger panel at the same brightness sends out more light.

Click **Use this object**. Open **Objects → [object name] → Lights** for live changes to the same settings. **Illuminate surfaces** controls light on nearby objects, terrain and ground overlays. **Show source** controls the fixture and its visible glow independently. A range of 0 on a point light or spotlight removes the distance cutoff. Brightness still falls with distance.

The original **Point Light · Legacy** keeps its saved glow and illumination settings. Choose one of the new presets to replace it. A frozen GLB retains the editable light in Sitrec. Other GLB viewers see a broad spotlight in place of a rectangular panel.

### Geometry

Choose **Sphere** and set **Radius (m)**, or choose **Box** and set **Width (m)**, **Height (m)** and **Depth (m)**. After you apply the shape, its main dimensions also appear directly in the object's folder. Changes there take effect immediately. Open the designer again to see the same values or adjust the segment counts under **Mesh Detail**.

**Size & rotation** sets the rotation about each local axis and an optional **Model length (m)**. A positive length scales the whole object proportionally to that length along its local Z axis. Set it to 0 to use the shape's dimensions or the original size of a model.

### Material and thermal settings

In **Material**, choose a surface with **Material Type**. To replace a model's own paint, choose **Normal** for **Model display** and turn on **Apply Material**. Leave it off to keep the original textures.

| Material | Appearance |
| --- | --- |
| basic | Flat color independent of sunlight |
| lambert | Matte surface with an optional **Emissive** color |
| phong | Highlights controlled by **Specular** and **Shininess** |
| physical | Surface properties including roughness, metalness and transmission |
| envMap | Reflections of the scene in Sitrec, or the studio in the preview |
| gradient | A color ramp across the shape, with palettes such as Ironbow and Black Hot |
| checkerboard | A pattern of two colors |

For a close view of a reflective object, choose **envMap** and enable **Scene Reflections**. The surface reflects the view's cloud layers and nearby 3D tiles. The Sun supplies the moving highlight. A low **Roughness** keeps roofs and clouds distinct. Sitrec keeps nearby tiles loaded even when the camera faces the sky, so this option can increase tile traffic. The designer preview still uses studio lighting.

Use **Thermal** for the physical thermal image in Look View. You can keep the model's thermal properties or set one temperature and emissivity for the object. Each design has its own surfaces, such as glass, tires, skin, fur, engine covers and exhausts, and their heat follows the engine load, the speed and the air temperature. For solid shapes, **Solar surface heating (estimated)** can calculate a temperature for each face from the sunlight, air flow and internal heat. This replaces the uniform settings. The preview in the picker shows visible light.

### Built-in Models

In **Model**, select a tile such as **737 MAX 8 BA** and click **Use this object**. The object's folder also gives you quick access to **Model length (m)**. A model with lights has a **Lights** folder for their settings.

### Procedural Custom Objects

Choose **Designs → All object types → Legacy** to see editable versions of the built-in models. Each also appears under its object type. In the preview, **A · Model** shows the original GLB and **B · Design** shows the editable version. Use **View** beside A/B to compare the top, front, back, side or diagonal view. Orbit or zoom on either side. **Use this object** applies the side you see. You can switch back and forth without losing edits to the pair.

Expand **Sources and dimensions** in the Design tab or Customize to see the preset's reference measurements and sources. The preview gives the size of the current object, which can change as you edit it.

Legacy designs generate their shapes and paint from editable parameters. You can use and export them independently of the original files. Real aircraft and ships use published dimensions where available. The saucer and triangular craft have illustrative dimensions. The legacy point light preview shows a glow.

**Designs** includes aircraft, helicopters, road vehicles, drones, balloons, sky lanterns, kites, birds, ships and ground objects. Select a preset and click **Customize…** to edit its parts. **Back** keeps the draft in the picker, where you can adjust its material and thermal settings. **Apply to object** applies the draft directly. **Freeze as GLB** in the object's folder stores the generated model with the sitch and retains the editable design.

**Save to My models** keeps a personal copy in this browser. **Export design** creates a design file that you can bring back with **Import design…**. If your design uses an imported model, drop that model into the receiving sitch first. To build a preset and export a GLB outside a sitch, use **Sitrec → Extra Tools → Object Designer**. See the [Object Designer guide](https://github.com/MickWest/Sitrec2/blob/main/tools/vehicles/README.md).

Open a family such as **Boeing 737**, **DJI drones** or **Pylons** to preview its first matching variant. Select another variant to preview it. Collapsing the family keeps your selection. A search for `B737 300` goes directly to the Classic. Favorites, recent designs and personal copies remain individually selectable. For passenger aircraft you can try airline paint in the picker and edit the upper and lower wing colors separately under **Livery & details**.

To see the flight from inside, set **Camera → Location → Position** to the aircraft's track. Edit the track's aircraft, turn off **IR** and choose **Cockpit** or **Passenger**. Pick a **Seat**, drag to look around and scroll to zoom. **Use in Look View** copies the seat, aim, zoom and window cleanliness to that camera. Every camera on the flight uses the track model. If you change the design, use **Apply to object** on the track aircraft first. See [Cockpit and Passenger Views](AircraftViews.md#preview-a-seat-in-the-designer).

**Mesh quality** adjusts the number of polygons used for curved and detailed parts. Use **IR** beside **Grid**, **Wireframe**, **Orbit** and **Night** for a thermal preview. The preview uses a faster pass while you drag, then redraws at full quality.

In the designer, **Scale → Overall scale** multiplies every dimension of the object, from 0.01 to 100. A value of 0.1 makes a 1:10 scale model of the object. A positive **Model length (m)** overrides the length in the scene.

With **Animate moving parts** on, propellers, rotors and wheels turn as the sitch time runs, and the tails and tentacles of a kite move in the wind. A kite design also has the mass, lifting area, lift and drag that **Add → Kite** uses: see [Kites](SceneObjects.md#kites).

#### Ships

Choose **Ships** under **Object type**. The catalog includes a Flight IIA Arleigh Burke-class destroyer, a Nimitz-class carrier, a container ship, a ferry and a harbor tug. Search for **LCS** to see the Freedom-class monohull and the Independence-class trimaran. **USS Independence (LCS-2) · Legacy** is paired with the original LCS model for A/B comparison.

Set a ship track to mean sea level to place the waterline at the track altitude. The bow points along local +Z. **Customize…** lets you edit length, beam, hull draft, deck height and paint. On Freedom, turn off **Angular camouflage** for plain paint. Set the hull number to zero to hide it.

#### Ground objects

Open **People** to choose a man or a woman in one of many outfits, with or without a phone. Open **Animals** for dogs, cats, cows, horses, deer, coyotes, a black bear, a raccoon, a mountain lion and Bigfoot.

![People in different outfits, some with a phone](docimages/custom-models-people.jpg)

In **Customize…**, the controls of a person are in three groups:

- **Body.** Set the height, the weight in kilograms, the muscle and the age. The shape comes from measured human bodies. More weight at the same height gives a heavier body, with the fat where a man or a woman of that age carries it. A tall person has longer legs for their height, and is not only a larger copy. The height is from the ground to the top of the head, in shoes, without the hair or a hat. **Face variation** gives other faces.
- **Clothes.** Choose the top, the bottoms, the shoes, the hat and their colors. The clothes are fitted to the body, so they also fit after you change the weight.
- **Pose and phone.** Turn **Holding a phone** on for a two-handed grip. Set the distance to the phone, its elevation and roll, and choose portrait or landscape. With the phone off, choose arms at the sides, pointing or shading the eyes, and set how far the person looks up. **Walking stride** above zero shows a step.

To follow a witness camera or fly into the display, use [the scripted person and phone camera](ScriptedVideo.md#from-a-person-to-the-phone-camera).

![Animals: dog, cat, coyote, horse, cow, deer, bear, raccoon, mountain lion and Bigfoot](docimages/custom-models-animals.jpg)

For an animal, set the height at the shoulder, the build, the leg and muzzle length, the coat and its markings. **Pose** can be standing or walking, and dogs, cats, coyotes and mountain lions can also sit. Lower **Head up or down** to make a horse or a cow graze. **Eye shine** makes the eyes return light, as they do toward a lamp or a flash at night.

In an infrared view, the bare skin of people and animals is near body temperature. Clothes and fur are nearer to the temperature of the air. The **Thermal** group has the air temperature, the wind, the insulation and the emissivity. The temperatures are estimates from the heat that flows from the body to the air. They change with the garment: a puffer jacket is colder on the outside than a T-shirt.

Open **Houses & sheds** to choose a shed, cottage, ranch house, townhouse, mansion or another residential plan. For homes and multi-story blocks, **Stories** multiplied by **Story height** sets the wall height. **Roof rise** adds height above the eaves.

Choose **Garages** for a separate building. Place and rotate it independently of the house. Set the width across the doors and the length from front to back. Change **Garage doors** to choose the number of openings. For a two-car garage you can have one wide door or two narrower doors. The ground menu also has **Add → Building Type → Garages**.

For a whole line of mapped towers, import a power grid from a region or drop an Overpass Turbo KML. Right-click the support you want to change. [Import a power network and edit its poles](SceneObjects.md#importing-power-lines-and-supports)

To place a single object by hand, right-click the ground in a custom sitch and choose **Add → Static 3D Object**. In its edit window, open **Object Designer… → Designs**, set **Object type** to **Ground objects**, select a preset and click **Use this object**. To put its base on the terrain, open **Location**, turn on **Above Ground Level** and set **Alt** to zero.

Search for **Walls and fences** to find a brick wall, a chain-link fence, white or brown picket fences, a good-neighbor fence with alternating boards, and two styles of metal railings. Use **Customize…** to set the length and height of a straight run. Its placement point is halfway between the ends at ground level.

Choose **Radio tower with lights** for a 60 m red-and-white lattice tower. The red beacon at the tip flashes every two seconds and three red side markers stay lit. Under **Object Designer… → Customize… → Radio tower**, you can change the height, brightness and flash timing, or switch off the lights.

Search for `transmission` to see all 20 transmission structures. The region filter narrows the results to **US** or **Europe**. The first gallery shows ten regional designs. The presets also include the US stacked-crossarm and horizontal single-circuit towers, a generic British lattice tower and seven UK L-series towers.

![Top row, US timber H-frame, braced line-post monopole, double-circuit davit, three-pole angle structure and guyed-V tower. Bottom row, German Danube, barrel and single-level towers, British T-pylon and Dutch Wintrack twin poles.](docimages/transmission-structures.jpg)

Search for **UK suspension** or a series designation such as **L4**. Each UK preset represents a standard-height double-circuit suspension tower (type D), used on straight runs. The seven models below are shown at the same scale. L2 and L3 have three nearly equal-width crossarms. L4(m) is a compact tower with shallow, open arms. The much larger L6 has a wide middle arm. The L3 and L6 presets use the Blaw Knox and Balfour Beatty versions respectively. [British tower series](https://telcontar.net/Power/pylons/series) · [L2 field guide (PDF)](https://www.pylons.org/members/field/L2.pdf)

![Seven UK suspension towers at the same scale, from left to right: L2 (41.6 m), L3 (36.8 m), L4(m) (26.1 m), L6 (50 m), L7(c) (26.9 m), L8(c) (46.4 m) and L12 (46.5 m).](docimages/uk-suspension-towers.jpg)

Open **Object Designer… → Customize…** to adjust **Height** and **Crossarm span**. On a lattice tower you can change the braced sections. On a monopole you can change the pole base diameter. **Regional design** changes the arrangement of the poles, crossarms and insulators. Click **Apply to object** to see the result in the sitch. To run a wire between this support and another one, open **Wire connections → Add To**. [Change wire connections](SceneObjects.md#change-wire-connections)

The ground presets also include North American and British timber utility poles, a French concrete pole, an industrial chimney and a cooling tower. For vegetation, choose a spreading oak, conifer or palm. **Crown width** changes the spread, and **Shape seed** gives a different tree of the same type. Boulders also have a shape seed, along with **Width**, **Depth** and **Irregularity**.

#### Buildings

The table below covers hangars, offices, apartments and warehouses. For houses, sheds and garages, see [Ground objects](#ground-objects). In **Object Designer… → Customize…**, set the width, length and roof rise. For offices and apartments, **Stories** and **Story height** set the wall height. For hangars and warehouses, use **Wall height (to the eaves)**. To shape a building with handles on the terrain, right-click the ground and choose **Add → Building Type**. See [Building types](SceneObjects.md#building-types).

| Entry | Kind | Preset size: width × length, wall height, roof rise |
|---|---|---|
| **Arched hangar · four barrel-vault bays** | Arched hangar | 120 × 60 m, 7 m, 9 m. Four barrel vaults of circular section, side by side across the width, over a 2.6 m brick plinth |
| **Arched hangar · one bay** | Arched hangar | 40 × 50 m, 4 m, 12 m. One half-ellipse vault, a 1.2 m plinth and 9 m doors on the front end |
| **Flat-roof office block** | Office block | 30 × 12 m, 10.5 m, flat. Three floors of windows, and a 0.6 m parapet |
| **Banded office building · low hip roof** | Office block | 36 × 13 m, 7 m, 1.6 m. Two floors, bands of a second color between the rows of windows, and a hip roof |
| **Apartment block** | Office block | 40 × 14 m, 24 m, flat. Eight floors, with 35% of the windows lit |
| **Gabled warehouse** | Warehouse | 30 × 50 m, 7 m, 3 m. A gable roof, a 1 m plinth and two doors, 5 × 5 m, on the front end |
| **Aircraft hangar · gabled, one wide door** | Warehouse | 70 × 60 m, 16 m, 4 m. A gable roof, a 1.5 m plinth and one door, 62 m wide and 15 m high |

The width is across the gable ends. The length runs along the ridge or the vaults.

Each kind has these settings, in **Object Designer… → Customize…** here and in the **Design** folder of a building in Sitrec:

- **Arched hangar**: **Arched bays** (1 to 16), **Arch profile** (*Circular segment* or *Half ellipse*), **End-wall eave · m** (0 keeps the end walls at the wall height; a lower value makes the vaults meet in valleys at the wall height, and the outer vaults carry on down to the end walls), **Brick plinth · m** and **Doors on the front end · m** (the height of the sliding doors, one per bay; 0 for none). The colors are **Wall cladding**, **Plinth**, **Roof** and **Doors**.
- **Office block**: **Stories**, **Parapet (flat roof) · m**, **Window spacing · m**, **Window width · fraction of spacing**, **Window height · fraction of story**, **Lit windows · fraction** and **Shape seed**, which chooses the lit windows. **Pitched roof** (*Gable · ridge along the length* or *Hip · sloped ends*) applies when the roof rise is more than 5 cm: in Sitrec, when Ridgeline Height is more than 5 cm above Roof Edge Height. With no rise, the roof is flat, behind the parapet. The colors are **Walls**, **Bands between window rows**, **Glass**, **Lit glass** and **Roof**. The bands are drawn only when their color differs from the wall color.
- **Warehouse**: **Pitched roof**, **Plinth · m**, **Doors on the front end** (the count), **Door width · m** and **Door height · m**. The colors are **Wall cladding**, **Plinth**, **Roof** and **Doors**.

#### Birds

Choose **Birds → Pterodactyl** for a flying pterosaur with a 6 m wingspan, a short tail and a long crest that sweeps back over the neck. In **Customize… → Bird**, drag **Head crest** to change its length. Set it to **0** for a smooth head.

The **Birds** type of the Object Designer has 40 birds in flight: gulls, pelicans, cranes, a raven and a crow, pigeons and doves, geese, swans, a duck, eagles, a hawk, a vulture, a heron, an egret, a stork, seabirds, an owl and small birds. Some species have more than one plumage. Each bird has the typical length and wingspan of its species, so its size on the screen is correct for its distance.

![Twelve of the bird presets. Ten have their wings up in a wingbeat. The turkey vulture and the frigatebird glide](docimages/custom-models-birds.jpg)

With **Animate moving parts** on in the **Design** tab, the wings move with sitch time. Choose **Customize… → Wing motion** to adjust the flight.

- **Flight** selects **Flapping**, **Gliding** or **Flap, then glide** for bursts of wingbeats separated by glides.
- **Wingbeats per second** starts at a measured or estimated cruising rate. To match a video, count the wingbeats or use [Frequency Analysis](FrequencyAnalysis.md).
- **Flap angle, up and down** and **Wing fold on the upstroke** set the size of the stroke and how far the outer wing folds.
- **Wing angle in a glide** sets the angle of the held wings above the horizontal.
- **Wingbeats before each glide** and **Length of each glide · s** control the bursts.

The **Plumage** folder has the colors of the bird and its marks: the wing tips, the flight feathers, wing bars, a head mark and a tail band. With **Animate moving parts** off, a bird has its wings in the glide position. The wing position is a function of the sitch time, so a frame looks the same when you play to it and when you jump to it. A bird does not bank or steer: its path and its speed come from the track of its object. The [Object Designer guide](https://github.com/MickWest/Sitrec2/blob/main/tools/vehicles/README.md#birds) has all the controls.

### Dimensions

Geometry dimensions are in meters. You can see the dimensions of the bounding box of an object by checking "Display Bounding Box" in the Objects menu. This will display the dimensions in your default units (feet or meters). They show in the main view, not in the look view.

![Superegg shape with its bounding box dimensions in feet, and the Display Bounding Box row highlighted](docimages/Model-Viewer-dimensions.jpg)

For a superegg, **Length (m)** is measured from the center to one end. In the figure, the Length of 4 m gives a height of 8 m (26.25 ft), and the **Radius (m)** of 2.6 m gives a width of 5.2 m (17.06 ft).

## Supported Model Formats

Sitrec supports two model file formats. Plain `.gltf` files are not accepted; export as `.glb`.

- **GLB** (.glb) — Binary glTF format. Includes geometry, materials, and textures in a single file. This is the primary format for authored models (aircraft, drones, etc.). Created via Blender or other 3D tools.
- **PLY** (.ply) — Polygon File Format. Sitrec handles three types of PLY content:
  - **Mesh PLY** (contains faces): Rendered as a standard lit mesh. Vertex colors are used if present.
  - **Gaussian Splat PLY** (header contains `scale_0…scale_2` and `rot_0…rot_3` properties): Rendered using instanced elliptical Gaussian splatting with back-to-front sorting. This is the format produced by 3D Gaussian Splatting tools.
  - **Point Cloud PLY** (vertices only, no faces or splat attributes): Rendered as a point cloud with size attenuation.

Drop a file into the Model Inspector or a sitch that accepts model files. The model appears in **Object Designer… → Model** for every object in the sitch. If you have an object's edit window open, that object takes the model. Otherwise the file goes to the main object, usually the Traverse Object in a custom sitch. Point clouds and Gaussian splats use a point preview in the designer.

### Filename Length Parameter

You can embed the real-world length of a model directly in its filename using the format `~L<value><units>~`. When Sitrec loads the model, it reads this parameter and automatically sets the model scale so the model's length along its forward (local Z) axis matches the specified length. Note this is the fore-aft length, not necessarily the longest dimension of the model.

**Format:** `modelname~L<number><units>~.glb` (or `.ply`). A `#` can be used in place of either `~`.

**Supported units:**
- Meters: `m`, `meter`, `meters` — e.g. `shahed~L3.5m~.glb` (3.5 meters)
- Feet: `f`, `ft`, `feet` — e.g. `drone~L24.5ft~.glb` (24.5 feet)
- No unit defaults to feet — e.g. `thing~L100~.glb` (100 feet)

Units are not case-sensitive. A parameter with any other unit is ignored.

This is particularly useful for models that don't have a consistent internal scale, or when you want to quickly try different sizes without editing the model. The filename sets the initial length. Change **Model length (m)** in the object's folder or under **Size & rotation** in Object Designer. The sitch retains your choice on reload.

### PLY Files

PLY files don't go through the Blender export pipeline. They are typically produced by:
- **3D scanning** software (mesh or point cloud output)
- **Gaussian Splatting** training tools (e.g. from COLMAP → 3DGS training)
- **Point cloud** capture tools (LiDAR, photogrammetry)

Sitrec auto-detects which type of PLY it is by inspecting the file header. If the PLY has face elements, it's loaded as a mesh. If it has `scale_0`/`rot_0` attributes, it's treated as a Gaussian splat. Otherwise it's rendered as a point cloud.

Sitrec treats a PLY file as Z-up: the file's +Z axis becomes up and its −Y axis becomes forward. If a model comes in on its side, use **Rotate X°** to correct it.

Gaussian splat PLY files are rendered with proper elliptical splatting and per-frame back-to-front sorting for correct transparency. The filename length parameter (`~L...~`) works with PLY files too, and measures along the file's Y axis.

## Custom Models using Blender

The geometries are only intended for simple tests. For more flexibility you can create or import a custom model.

Models are typically authored in GLB format. You don't need to use Blender to make them, but that's the only documented pipeline. Other tools should be similar.

Internally, Sitrec uses the metric system. So you need to set this in Blender if you want your models to be consistently sized.
![Blender Units panel with Unit System set to Metric and Length set to Meters](docimages/blender-units.jpg)

### Blender Orientation and scale

When creating a model, such as an aircraft, the forward direction should be along the negative y-axis. The glTF export turns Blender −Y into +Z, which is the forward axis in Sitrec. In Blender, you can see the directions of the axes with the axes widget. RGB, Red, Green, and Blue are X, Y, and Z.

The aircraft should be centered so its center of gravity is at the origin. This generally means the Y-axis will pass through the nose.

The aircraft should be level, as if it is wheels down. Angle of attack adjustments are done at run-time. This usually means the wings and horizontal stabilizers are level.

The size of the object can be seen in the bounding box dimensions. Ensure this matches expectations. The bounding box only works for single objects. To check the size of a multi-part model, use "Display Bounding Box" in Sitrec.

![Aircraft in Blender with its rotation applied, so that Dimensions Y is the length, and the Dimensions panel highlighted](docimages/blender-dimensions.jpg)

### Blender materials 

Blender commonly uses the "Principled BSDF" material, an industry standard "physical" material which is largely supported in WebGL, and hence in Sitrec. For more details, see:
<https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html>

If you import a model from a format like FBX, Collada, or Wavefront/OBJ, you might need to adjust the material in Blender before exporting. If a material is opaque and you expected it to be transparent, give the Alpha input of the Principled BSDF a value below 1, or connect an alpha texture to it. The exporter sets the glTF alpha mode from the material's nodes, not from the Blend Mode setting.

### Blender Exporting

You will edit the model in Blender and save to a .blend file. For Sitrec, export as .glb, which is the binary version of glTF, including both geometry and materials in a single file.
To export a file, use **File → Export → glTF 2.0 (.glb/.gltf)**, and choose the .glb (glTF Binary) format — Sitrec does not accept .gltf.

Click on "Remember Export Settings" and then ensure the following are set:
![Blender glTF export settings with Selected Objects, Active Scene, Custom Properties, Punctual Lights and +Y Up on, and Lighting Mode set to Standard](docimages/Blender-glb-export.jpg)

With **Selected Objects** on, select the objects to export first. For what these settings do on an aircraft with navigation lights, see [Power and exporter settings](#power-and-exporter-settings).

Then export the file. If you want to embed a known real-world length, rename the file to include a length parameter (e.g. `my-drone~L3.5m~.glb`). You should now be able to drag and drop this into the Sitrec Model Inspector or a custom sitch.

### Aircraft navigation lights

Include working navigation lights when authoring aircraft models. A red or green lens mesh, even with an emissive material, is only visible geometry. **Sitrec's light glows, flashing controls, and long-exposure light trails require actual Blender light objects exported into the GLB.** Keep the small lens meshes for close views and put the corresponding light objects at their exposed surfaces.

#### Placement and orientation

Use the aircraft's left and right as seen by its pilot looking forward. With the Blender orientation documented above, **nose −Y and up +Z**, the port/left wing is **+X**, and the starboard/right wing is **−X**. After the normal Y-up glTF export, coordinates map as `(x, y, z) Blender → (x, z, −y) glTF`: forward becomes +Z, up becomes +Y, and port remains +X. Do not reverse the navigation colors based on the side of a screenshot.

| Light | Placement | Color | Behavior |
|---|---|---|---|
| Left position | Port wingtip, Blender +X | Red `(1, 0, 0)` | Steady |
| Right position | Starboard wingtip, Blender −X | Green `(0, 1, 0)` | Steady |
| Tail position | Aft-facing tail position appropriate to the aircraft | White `(1, 1, 1)` | Steady |
| Anti-collision beacon | Fin, fuselage top and/or belly, according to the aircraft | Red | Flashes |
| Strobes | Wingtip and/or tail locations appropriate to the aircraft | White | Short flashes |
| Landing/taxi lights, if included | Actual lamp positions; aim spotlights forward | White | Steady; switch visibility in Sitrec as needed |

This is an authoring convention for a recognizable aircraft light layout. Sitrec does not simulate the angular visibility sectors of real navigation lights, and aircraft differ in their equipment. Check references for the specific aircraft.

Use **Point** lights for position lights, strobes, and beacons. A **Spot** light can represent a landing beam. A Blender spotlight emits along its local −Z axis; aim that axis toward the aircraft's forward direction. Sitrec currently also creates a visible glow for a spotlight, and that glow does not obey the spotlight's beam angle.

Keep each lamp a separate light object. Mesh joining must include only the exterior meshes, not the lamps. Give both the object and its Light data a meaningful, stable name, such as `Left_Position_Red`, `Right_Strobe_White`, or `Beacon_Top_Red`. Unique names make the Lights menu understandable and avoid changes to generated light IDs and flash phases when re-exporting.

**Hierarchy matters:** export lights as unparented objects at their final model-space positions, alongside the aircraft meshes, with no transformed enclosing Empty. Ordinary Blender collections are fine. The current billboard implementation copies the imported light's *local* position into the owning Sitrec object's group; it does not reconstruct arbitrary nested parent transforms. A light under a rotated, scaled, or translated parent can therefore illuminate from one position while its visible glow appears elsewhere. Bake the aircraft's orientation and scale, then position the lights in that same coordinate system. Verify placement after import, not just in Blender.

#### Flash timing: custom properties on the Light data

Select a light and open **Light Data Properties → Custom Properties** (the light-bulb tab). Add numeric floating-point properties with these exact, case-sensitive names:

| Property | Meaning | Example |
|---|---|---|
| `strobeEvery` | Seconds from the start of one flash cycle to the next | `1.0` |
| `strobeLength` | Seconds the light stays on in each cycle | `0.1` |

Use positive values with `strobeLength < strobeEvery`. For a steady light, omit both properties. A missing or zero `strobeEvery` is treated as steady. When `strobeEvery` is present and nonzero, a missing or zero `strobeLength` falls back to **0.1 seconds** on import. Store numbers, not strings such as `"1 second"`.

The preferred location is the **Light data**, not its mesh lens, collection, material, or scene. In Python, this means `lamp.data["strobeEvery"]`, not `lens["strobeEvery"]`. With **Custom Properties** enabled during export, Blender writes Light-data properties into `KHR_lights_punctual.lights[].extras`; Three.js copies them into the imported light's `userData`, where Sitrec reads them. Properties on the light *object* can also work when that exported node is the light itself—the built-in 737 uses node extras—but Light-data properties avoid depending on whether the exporter inserts a wrapper node.

Sitrec generates `strobeOffset` from a hash of the complete light node ID, giving each flashing light a repeatable phase between 0 and approximately 5 seconds. **A Blender custom property named `strobeOffset` is not used by the current importer.** Adjust **Strobe Offset (s)** in Sitrec to align or stagger flashes. Equal periods do not imply synchronized flashes. Changing an object/light name can change its initial phase.

Flashing runs against simulation time (`par.time`), not Blender keyframes or wall-clock time. No animation export is required. During playback, Sitrec has a fallback to keep very short flashes from disappearing between sampled frames. Consequently, an extremely short flash can occupy one displayed frame; the long-exposure renderer instead integrates its actual duty cycle between samples. The present model supports one rectangular on-window per period, not a double-flash pattern.

#### Power and exporter settings

The working PA-28 reference uses **10 W** for its steady red/green position lights and **50 W** for white strobes, with `strobeEvery = 1.0` and `strobeLength = 0.01`. These are useful established Sitrec settings, not measured lamp specifications. The built-in 737 provides another convention: about **10 W** for position lights and white strobes (2.0 s period, 0.1 s flash), and **20 W** for its red belly beacon (1.0 s period, 0.1 s flash).

For a straightforward Blender 5.2 light, use constant color and Power, **Normalize enabled**, **Exposure 0**, and no custom light shader node network. Export with the glTF lighting mode **Standard** (`export_import_convert_lighting_mode='SPEC'`). The standard point/spot conversion is:

`glTF intensity = Blender Power × 683 / (4π)`

| Blender Power | Exported intensity, approximately |
|---|---:|
| 10 W | 543.514 |
| 20 W | 1087.028 |
| 50 W | 2717.571 |

Different exporter lighting modes, Exposure, non-normalized lights, and light shader nodes can change this conversion. Check the exported value instead of assuming Blender's Power number is Sitrec's Intensity number. Blender's light radius is also not Sitrec's **Radius** control: the latter controls the solid core of the glow.

In **File → Export → glTF 2.0**, enable:

- **Punctual Lights** (`export_lights=True`), which writes `KHR_lights_punctual`.
- **Custom Properties** (`export_extras=True`), which preserves flash timing.
- **Selected Objects** (`use_selection=True`), with the aircraft meshes **and** operational lights selected.
- **Active Scene** (`use_active_scene=True`), especially when the Blender file contains multiple aircraft scenes. Selection alone can include selected objects from other scenes.
- **+Y Up** (`export_yup=True`) and the Standard lighting mode above.

Exclude studio lights, cameras, ground planes, and other presentation objects from the selection. Hiding them in the viewport is not a reliable export filter. In particular, do not export a studio Point or Sun light under an arbitrary name: Sitrec would treat it as part of the model's light system.

This minimal Python example assumes the current scene is already in meters with the documented axes. The coordinates are illustrative; move the lamps to the actual lenses before exporting:

```python
import bpy

# Select the aircraft's exterior meshes before running this example.
aircraft_meshes = [obj for obj in bpy.context.selected_objects if obj.type == 'MESH']
if not aircraft_meshes:
    raise RuntimeError('Select the aircraft exterior meshes first')

def aircraft_light(name, position, color, watts=10.0, every=None, length=0.1):
    data = bpy.data.lights.new(name=name, type='POINT')
    data.color = color
    data.energy = watts
    data.normalize = True
    data.exposure = 0.0
    if every is not None:
        data['strobeEvery'] = float(every)
        data['strobeLength'] = float(length)
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = position
    return obj

nav_left = aircraft_light('Left_Position_Red', (5.4, 0.2, 0.15), (1, 0, 0))
nav_right = aircraft_light('Right_Position_Green', (-5.4, 0.2, 0.15), (0, 1, 0))
nav_tail = aircraft_light('Tail_Position_White', (0, 4.95, 0), (1, 1, 1))
strobe_left = aircraft_light('Left_Strobe_White', (5.4, 0.3, 0.15),
                             (1, 1, 1), watts=50, every=1.0, length=0.01)
strobe_right = aircraft_light('Right_Strobe_White', (-5.4, 0.3, 0.15),
                              (1, 1, 1), watts=50, every=1.0, length=0.01)
beacon = aircraft_light('Beacon_Tail_Red', (0, 4.4, 1.11),
                         (1, 0, 0), watts=20, every=1.0, length=0.1)

lamps = [nav_left, nav_right, nav_tail, strobe_left, strobe_right, beacon]
bpy.ops.object.select_all(action='DESELECT')
for obj in aircraft_meshes + lamps:
    obj.select_set(True)
bpy.ops.export_scene.gltf(
    filepath='/absolute/output/path/aircraft~L7.32m~.glb',
    export_format='GLB',
    use_selection=True,
    use_active_scene=True,
    export_yup=True,
    export_lights=True,
    export_extras=True,
    export_import_convert_lighting_mode='SPEC',
    export_cameras=False,
    export_animations=False,
)
```

#### What Sitrec does with the lights

Sitrec finds the lights in the imported model, turns off their illumination, and makes an **Objects → [model] → Lights** folder. Each light gets a camera-facing glow and these controls:

| Control | Effect |
|---|---|
| Light Visible | Enables the glow and permits illumination; defaults to 1 (on) |
| Light Illuminates | Allows the actual light to illuminate scene surfaces; defaults to 0 (off) |
| Intensity | Sets the modeled lamp intensity. Brighter lamps are visible farther away and have a larger glow. |
| Color | Changes both the light and its glow |
| Radius | Changes the glow's bright central core, not a physical lamp radius |
| Strobe Every / Length / Offset (s) | Timing controls, present only when flashing was enabled on import |

The live glow gets fainter with the square of the viewing distance, and the eye needs a brighter light against a daylight sky. At dusk, a bright white strobe can stand out while the steady position lights remain faint. Each frame includes the portion of a flash that occurred during its exposure. Spotlights follow the model's beam direction. Point lights shine in all directions, including models that use point lights for their red and green navigation lamps.

With **Flock** enabled, each member carries the model's lamps at their mounting points. Each aircraft has a repeatable offset in its flash cycle and preserves the timing between its own lamps. With **Light Illuminates** enabled, up to eight nearby instances of each lamp also light surrounding surfaces.

The figure shows the PA-28-181 at night, with the **Lights** folder open. The red glow is the left position light, the green glow is the right position light, and the white glow is the landing spotlight. **Point_1** is a strobe, so its folder has the three Strobe rows. The two strobes show no glow here because this frame is between flashes.

![PA-28-181 at night with red, green and white light glows, beside the Lights folder of the Objects menu](docimages/custom-models-lights.jpg)

The names `Sky_Dome`, `Light`, `Moon_Light`, `Lensflare_Source`, and `Sun_light` are explicitly ignored. This is a short, case-sensitive list, not a general studio-light detector. Avoid these names for operational lamps and exclude studio lighting from the GLB altogether. Name substrings such as "strobe" or "beacon" do **not** enable flashing; only the custom properties do that.

With **HDR Point Sources** enabled, [Long Exposure/Stacking](LongExposure.md) replaces the live glows with photometric point sources. The current conversion is `effective candela = imported intensity × 0.2 × Light Brightness`, followed by inverse-square falloff and atmospheric extinction. For a flashing lamp, Sitrec converts effective intensity to the peak of a rectangular pulse and integrates the time that pulse overlaps the exposure. Each Flock member produces its own trail. `Light Visible` still gates the source; `Light Illuminates` need not be on for it to appear in the exposure.

#### Verification before delivering a model

1. Inspect the saved `.blend`: count operational lights, check left/right colors from the pilot's perspective, confirm final coordinates, and read flash properties from each Light data block. Save the file with the lights included.
2. Parse the **exported GLB**. Confirm `extensionsUsed` contains `KHR_lights_punctual`; check every light's type, color, intensity and extras; confirm its node has the intended translated position. Ensure there are no studio lights or extra aircraft scenes. Do not infer success from the Blender preview.
3. Load it with Three.js `GLTFLoader`, the same loader family Sitrec uses. Verify the resulting light objects have numeric `userData.strobeEvery` and `userData.strobeLength`, and that local positions already match model-space positions. A property on a parent Group is not sufficient.
4. Drag the GLB into **Model Inspector** or a new custom sitch. Open **Lights**, verify the expected names, inspect from both sides and behind, and play at dusk/night so daylight suppression does not hide the result. Toggle an individual light to check it is attached to the correct lens; check both views and change Model Length to verify the lights stay attached.
5. Check at least one flashing light at an on-time and an off-time. If synchrony matters, set matching Strobe Offset values in Sitrec and save the sitch. For long-exposure work, verify steady colored trails and dashed white/red flashes with HDR Point Sources enabled.

Common failures are missing Punctual Lights, missing Custom Properties, selecting only the joined mesh, placing timing properties on a lens mesh, reversed port/starboard colors, a lamp named `Light`, nested transforms, and exporting a preview light by accident.

#### Reference files and implementation

The repository's **`data/models/PA28.glb`** contains five punctual lights: two position lights, two strobes, and a landing spotlight.

For developers who check or extend this pipeline, read the current implementation rather than assuming all fields in Blender are supported:

- [`CNode3DObject.js`](https://github.com/MickWest/Sitrec2/blob/main/src/nodes/CNode3DObject.js): `lightNamesToIgnore` and `extractLightsFromModel()`.
- [`CNode3DLight.js`](https://github.com/MickWest/Sitrec2/blob/main/src/nodes/CNode3DLight.js): custom-property handling, phase generation, controls, flashing, and camera-facing glow placement/scaling.
- The live brightness and flash model is in [ModelLightDisplay.js](https://github.com/MickWest/Sitrec2/blob/main/src/ModelLightDisplay.js). Long exposures integrate the light over each sample interval in [LongExposure.js](https://github.com/MickWest/Sitrec2/blob/main/src/LongExposure.js).
- The installed Three.js `GLTFLoader.js`: `GLTFLightsExtension._loadLight()` and `assignExtrasToUserData()`.
- The installed Blender glTF exporter's `blender/exp/lights.py`: property export and power conversion. Exporter behavior described here was checked against Blender 5.2.1 LTS.

## Flocks

Check "Flock" in an object's menu to draw it as a flock of birds in place of the one object. Each bird is the object's own model or geometry, so set that up first: for example, a sphere of radius 0.5 for a bird about one meter across, or a bird from **Object Designer… → Designs** (see [Birds](#birds)). The wings of a bird design beat in the flock, and each bird of the flock is at a different moment of the wingbeat. The propellers and rotors of other custom objects turn in a flock in the same way. The flock follows the object's track, and the track runs through the middle of the flock, not through its leader. An object that is not on a track gives a flock that holds station about that one point.

The figure shows a flock of 18 spheres of radius 0.5, seen from above, with the Canada Goose species. One arm of the V is longer because this species sets an Asymmetry of 0.5.

![Flock of 18 black spheres in a V seen from above, beside the Flock Parameters folder with the Canada Goose species](docimages/custom-models-flock.jpg)

The "Flock Parameters" folder appears below the checkbox. It shows only the controls that apply to the current Formation. V Angle, Asymmetry and Shape Drift are for V and Echelon. V-ness, Birds per Formation and Snaking are for V, Echelon, Line Astern and Line Abreast.

- **Species**: Sets the flock up as one kind of bird flies, from field measurements where there are any: Northern Bald Ibis, Canada Goose, White Pelican, Starling Murmuration, Starling, Dunlin, Pigeon and Gull. It is a place to start. Change a control that the species sets and it goes back to Custom. It does not set the number of birds, and it cannot set the size of a bird or the speed of the flock, which are the object's geometry and its track: hover over the control to see the wingspan and flight speed of the species.
- **Number of Birds**: With 1, a single bird flies a wavering path about the track. Push against the top of the slider to extend its range into the thousands.
- **Formation**: V, Echelon (one arm of a V) and Line Astern (one behind another) have a leader. Line Abreast is side by side. Irregular Front is a broad, shallow band with a ragged edge, as gulls, waders, ducks and pigeons fly. Cluster is a rounded mass, as starlings fly. Murmuration is a starling flock over its roost, simulated bird by bird (see below).
- **V-ness**: How closely the birds hold the lines of the formation, from a loose cluster (0) to a clean formation (1).
- **V Angle** and **Asymmetry**: The angle between the arms, and how unequal they are. Both vary widely in real flocks. The Canada Goose species sets a V Angle of 70 degrees and an Asymmetry of 0.5, which gives a J (one arm longer).
- **Shape Drift**: How freely the flock changes shape as birds change places. At 0 the two arms keep their lengths. Above 0, a bird at the end of one arm may cross to the end of the other, so a V becomes a J and a J an Echelon, as flocks of geese do. The Asymmetry is the shape the flock keeps coming back to, less firmly as Shape Drift grows, and not at all at 1.
- **Birds per Formation**: A flock larger than this flies as several formations near each other, as large flocks of geese do.
- **Front Depth**: For an Irregular Front, its depth as a fraction of its width.
- **Elongation** and **Long Axis (deg)**: For a Cluster, the length of its long horizontal axis as a multiple of its short one, and the direction of that axis from the direction of flight (0 is along the flight, 90 is across it). The Starling species sets an Elongation of 2 and a Long Axis of 45 degrees.
- **Spacing (m)**: The distance between neighboring birds. In a V or an Echelon it is measured across the direction of flight, where birds keep about one wingspan apart. The V Angle then sets how far behind each bird is.
- **Looseness** and **Wander Period (s)**: How far each bird wanders from its place, as a fraction of the spacing, and how long it takes.
- **Snaking**: How far the line swings from side to side, as a fraction of the spacing. Each bird follows the path of the bird ahead, so the swing travels down the line from front to back.
- **Vertical Spread**: The height of the flock as a fraction of its shorter horizontal dimension. The Starling species sets 0.36.
- **Change of Place (s)**: How often each bird changes place. A bird trades places with the bird next to it: in a formation with a leader, with the bird ahead of it, which is how the lead changes hands. The Northern Bald Ibis species sets one change every 45 seconds. 0 means never.
- **Wheeling (m)** and **Wheel Period (s)**: How far the whole flock swings away from the track. Over a fixed point the flock circles it; along a moving track it weaves.
- **Turn Lag (s)**: How long the formation takes to turn to a new direction of flight. Keep it small for geese, whose V points where they fly. Make it large for starlings and pigeons, whose flock keeps its arrangement through a turn, so that birds at the front come out of the turn on the side.
- **Random Seed**: Changes the random arrangement and motion. The same seed always gives the same flock, and a frame looks the same whether you play to it or jump to it.

### Murmurations

The Murmuration formation is not a fixed shape. Each bird steers by its six or seven nearest neighbors and banks into its turns, and the flock turns, stretches, splits and changes shape by itself as it sweeps around a roost at the object's position. The **Starling Murmuration** species selects it, with a spacing of 1.1 m, a cruise speed of 10 m/s and a roost radius of 150 m. It is based on the StarDisplay model of Hildenbrandt, Carere and Hemelrijk (2010), which was checked against measured starling flocks over their roost in Rome. Sitrec changes that model's banking rule and its vertical pull toward the roost. Its controls are:

- **Number of Birds**: Use hundreds or thousands. Real murmurations can be far larger.
- **Spacing (m)**: The mean distance from a bird to its nearest neighbor. The flocks measured in Rome were 0.7 to 1.5 m.
- **Cruise Speed (m/s)**: The birds' flying speed. The flocks in Rome flew at 7 to 15 m/s.
- **Roost Radius (m)**: How far from the object the flock ranges before it turns back.
- **Random Seed**: A different flight.

The flock is simulated from before the start of the sitch to its end, which for thousands of birds in a short sitch takes a few seconds, and longer in a long sitch. It is done in the background: the folder title shows how far it has got, and the flock appears as soon as its first seconds are ready. If the object moves along a track, the whole murmuration moves with it.

The simulated flocks are a little too level: real starling flocks rise and fall more. They also are not denser at the border than in the middle, as real flocks are. There is no predator in the model, so there are none of the dark waves that run through a flock under attack.

In a Cluster or an Irregular Front, the model puts a bird's nearest neighbors beside it rather than ahead of it or behind it, and puts the birds a little closer together at the border of the flock than in its middle. A Cluster is not a murmuration: it keeps the shape and spacing that its parameters set. For a flock that moves by itself, use Murmuration.

Each bird points along its own direction of flight and banks into its turns. A bird cannot fly sideways, so a wander that is too large for its period is slowed down until the bird's motion within the flock is no more than about 15% of the speed of the flock.
