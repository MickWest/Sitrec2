# Object Designer

The Object Designer builds 3D models of aircraft, helicopters, drones,
cars, trucks, balloons, sky lanterns, kites, birds, ships and ground objects from presets and sliders.
Put a model on a Sitrec object, or export it as a GLB (binary glTF) 3D model
file. The models are procedural: code generates them from a set of parameters.
They are visual models, and they do not simulate flight or lift. The one
exception is a kite: its design has flight values that **Add Kite** in Sitrec
uses (see [Kites](#kites)). A bird beats its wings at the rate in its design
(see [Birds](#birds)).

This tool was named Vehicle Designer. Its address, `tools/vehicles/`, its design
files and its saved designs are not changed.

In **Ground objects → Utilities**, the **Regional design** control changes the pole
or pylon silhouette. The utility poles include North American timber crossarms,
a British timber pole with a steel crossarm and a French concrete pole with a
vaulted head. Lattice towers include North American stacked crossarms, a broad
horizontal US single-circuit tower and a British three-tier double-circuit tower.
Each has a gallery preset with starting dimensions. Regional designs are visual
approximations. The British designs use operator examples from [UK Power Networks](https://media.umbraco.io/uk-power-networks/240nl2qn/ecs-01-1006-overhead-line-manual-erect-conductors-and-pole-top-equipment.pdf)
and [National Grid](https://www.nationalgrid.com/document/154026/download).
Examples of the vaulted head and horizontal tower are available from [Sicame](https://www.sicamefrance.com/pdffr/8996?lang=fr)
and [AEP](https://www.aep.com/newsroom/resources/docs/AEP_Interstate_Project-Technologies.pdf).

Ten more transmission presets cover these visually distinct arrangements. Each phase
has an incoming and outgoing clamp. A double-circuit model has six phase positions.

| Region | Preset | What to look for |
| --- | --- | --- |
| US | Timber H-frame | Two wood poles, crossed braces and three hanging strings under one timber beam |
| US | Braced line-post monopole | Three short, braced insulators on alternating sides of a single pole |
| US | Double-circuit davit monopole | Three pairs of swept steel arms on a tapered shaft |
| US | Three-pole angle structure | Three separate shafts, each carrying one phase on a short arm |
| US | Guyed-V lattice tower | Two open lattice legs rise from a central foot to a broad head with four guy wires |
| Germany | Danube (Donaumast) | Two phases on a short upper tier and four on a wider lower tier |
| Germany | Barrel (Tonnenmast) | Three pairs of arms, widest at the middle tier |
| Germany | Single-level (Einebenenmast) | All six phases share one broad crossarm |
| Britain | T-pylon | Two diamond insulator assemblies hang from a single crossarm |
| Netherlands | Wintrack | Two tapered poles with three pairs of inward-facing insulators |

US examples appear in the [Bonneville Power Administration transmission history](https://www.bpa.gov/-/media/Aep/environmental-initiatives/cultural-resources/transmission-projects/bpa-transmission-lines-historic-context-report.pdf),
[Bureau of Reclamation transmission line manual](https://www.usbr.gov/tsc/techreferences/mands/mands-pdfs/TrnsLine.pdf),
[Idaho Power structure comparison](https://www.energy.gov/sites/prod/files/2013/07/f2/Transmission_Henke_0.pdf)
and [AEP's West Virginia guyed-V project](https://www.aep.com/news/stories/view/1726/).
European examples come from [Amprion's mast drawings](https://ultranet.amprion.net/Downloads/Antragsunterlagen-Abschnitt-C/%C2%A7-8-Nabeg-Unterlagen/Vorh2_BFP8_AbsC_Hauptdokument.pdf),
[National Grid's T-pylon](https://www.nationalgrid.com/media-centre/press-releases/all-t-pylons-fully-wired-major-milestone-hinkley-connection-project)
and [TenneT's Wintrack brochure](https://netztransparenz.tennet.eu/fileadmin/user_upload/Company/Publications/Corporate_Brochures/The_Wintrack_pylon_2012.pdf).

## Standalone editor

Open **Sitrec → Extra Tools → Object Designer**, or `tools/vehicles/index.html`
on a built Sitrec site. Presets are on the left, the preview is in the center
and editing controls are on the right. On narrow screens the
preview sits above the controls. The fullscreen button hides browser chrome where supported.

Choose **Browse models…** to expand family tiles and select a thumbnail, or
use the preset list and previous/next arrows. Then drag sliders or type exact values. The model
updates live, including during a drag. Edits preserve the camera; **Fit** (or **F**) frames the new shape. Drag to orbit,
scroll to zoom, and right-drag to pan. The presets use approximate proportions
inspired by common vehicles, not manufacturer engineering geometry. Filter by object
type or region, or search a name. The previous/next buttons cycle through the filtered
results, with wrapping. Left/right arrow keys (or [ and ]) also cycle when you are
not editing a control. Selecting an entry previews it immediately.

**Scale → Mesh quality** changes polygon density on curved parts. Level 3
is the default. Use 1 for a light mesh and 5 for close-ups. It affects the
generated model, including exports. Objects built from flat panels alone
omit this control.

**Scale → Overall scale** multiplies every dimension of the object, from 0.01 to
100. A value of 0.1 makes a 1:10 scale model. The other controls keep the
full-size dimensions, and the read-outs under the preview show the scaled sizes.
The preview grid stays in place and keeps its spacing as you adjust Overall scale.
The slider moves by ratio, with 1 in the middle. The lamps move with the model.
Their intensity changes with the square of the scale, so a scale model looks the
same as the full-size object from a distance that is in proportion. The lifting
area of a kite also changes with the square of the scale. The scale does not
change the mass of a kite or the wingbeat rate of a bird.

Each length in metres has a lower limit of 0.01 m or less. A number box keeps the
text that you type. It applies its limits when you press Enter or leave the box.

Aircraft folders are **Airframe**, **Cockpit glazing**, **Wings**, **Tail & canards**,
**Engines & propellers**, **Rotors & mission details**, **Livery & details**,
**SITREC livery**, **Lights** and **Thermal**. Winglets, biplanes, support struts, T-tails,
V-tails, twin fins, canards, unpowered gliders, and 1, 2, 3, 4 or 8 engines are supported. Wing tips can
be straight, blended/sharklet, split, fences, or raked. The tip size is vertical
height for winglets and horizontal extension per side for raked tips. Wing sweep is
leading-edge sweep. The **Main wing span** parameter excludes winglets; the
**Wingspan** readout includes them. The fuselage length excludes protruding parts.
Wing area and aspect ratio describe the main wing's tapered or cranked planform,
including the section through the body, excluding canards, tip extensions and a second wing.

**Cockpit glazing → Position** slides the windshield or canopy along the nose;
smaller values move it forward. Position and length are percentages of the nose
length, so they scale with the airframe. Width changes how far the glazing wraps
around the fuselage. Side setback, pane count and pillar width shape a paneled
windshield; canopy rise shapes a bubble canopy. Automatic uses a canopy for
gliders and jets with no cabin windows, a crown windshield for light aircraft,
and a six-pane front-and-side windscreen for other aircraft. The airliner layout
has two front, two sliding side and two aft panes. A separate four-pane layout
serves the 787 and A220 presets. The pane count follows the selected airliner
layout. **Dark surround / mask** is on by default for the A350, A330neo and A220
presets, and it works on any airliner, transport or helicopter windscreen.
Those panes share a continuous wraparound outline; pillar width controls the thin
gaps between them without separating the front and side window bands.
Both styles stay attached to the fuselage as their position changes. These
controls save with the design; older parameter files receive suitable defaults.

## Cockpit and passenger views

Choose **Cockpit** on an aircraft with pilot seats or **Passenger** for a cabin
seat. The Cessna 152 has two cockpit seats. The Cessna 172S, Skylane, Piper
Archer and Warrior, Cirrus SR22 and Diamond DA40 NG have a rear row as well. Pick a **Seat**, then drag to look around. Scroll to zoom and
use **Fit** to center the view. **Window cleanliness** ranges from dusty at
zero to completely clear at 100. Switch off **IR** to see the cabin options.

The XYZ readout gives the camera offset in meters from the track, with positive
X to the right, Y up and Z forward. On the 737-300, try **12A** on the left.
Its 149-seat reference layout follows the [737 Classic airport planning manual, page 44](https://www.boeing.com/content/dam/boeing/v2/airports/acaps/737CL_REV_E.pdf#page=44).
The other layouts use window stations, seat pitch and cabin width. Actual airline
arrangements vary. Interior panels, trim and instruments are illustrative.

Inside Sitrec, select the Look camera and set **Camera → Location → Position** to
the flight track first. **Use in Look View** copies the seat, direction,
vertical field of view and window cleanliness. All cameras on the flight use
its track model. If the preview differs, apply your changes to the aircraft
on the track first. Only a camera without a model on its path can take a
design directly from the preview. With **Position** set to **Manual**, the
view stays in one place.

You can also pick a seat under **Camera → Advanced → Camera Tweaks → Camera
Position Offset → Aircraft view**. **Manual offset** restores the previous
offsets, aim and zoom. See [Cockpit and Passenger Views](../../docs/AircraftViews.md)
for an illustrated example with two cameras on one flight.
The interior belongs to the camera. Only the exterior goes into an exported GLB.

## Save and export

The editor has these file and preview controls:

- **Save design / Open** round-trip a versioned `.vehicle.json` parameter file. Legacy `.aircraft.json` files still open.
  The last design also restores from browser storage when available. Preset
  selection replaces the current parameters; save a design before switching if
  you want to retain it. **Reset preset** restores the selected built-in preset.
- **Export GLB** downloads only the vehicle, including materials, vehicle lights and parameter
  metadata. The grid, camera, studio lights and preview effects are excluded.
  Coordinates are metres, +Y up, +Z forward, +X port. The filename includes the
  actual model length as `~L…m~` for Sitrec's model import. Load it via
  **File → Import File** or drop the GLB into Sitrec.
- **Snapshot** saves the current 3D view as a PNG, excluding the control panel.
- **Spin rotors / props** (or **Spin wheels**) animates the relevant assemblies; GLB exports retain their static design pose.
  For a kite the box is **Move tails in a 12-knot wind**, and it is on when you choose a kite.
  For a bird the box is **Flap wings**, and it is on when you choose a bird.

## Use a procedural model in Sitrec

Each object in a sitch has a folder in the **Objects** menu (see
[Objects and 3D Models](https://github.com/MickWest/Sitrec2/blob/main/docs/CustomModels.md)).
Open **Object Designer…**. **Geometry** offers simple shapes, **Model** has the
stock models and files imported into this sitch, and **Designs** has the editable
presets. It opens on the **Common** designs, listed in `COMMON_OBJECTS` in `catalog.js`. The object's folder mirrors the main shape dimensions or model length.
Use **Size & rotation**, **Material** and **Thermal** in the designer to edit
the instance. The picker offers search, type and region filters, Favorites,
Recently used and **My models**. Open a family such as **Boeing 737** or **Pylons** to see its variants and
preview the first one that matches your filters. A specific search such as `737-300` can go directly to one model.
Select a model to orbit its preview, then **Use this object**. The
object in the sitch changes to the chosen model. The preview of a kite moves its
tails as in a steady 12-knot wind, and the preview of a bird beats its wings.

The preview lists **Speed (est.)**, typical cruise speed, altitude reference
and applicable V-speeds where available. Hover over the speed range to see
what it measures. Ships show knots through the water. Changing the ship
silhouette updates both speeds. The tug estimate assumes no tow. An airspeed
differs from ground speed in wind. Indicated and calibrated limits have their
own labels and Mach is listed separately. Resizing a model leaves the speed
estimates unchanged. They do not constrain a path or a traverse.
Presets store the speed range in m/s and altitude in meters, with its
meaning, in `performance`. Wind-driven objects have no fixed maximum ground
speed.

For homes, open **Houses & sheds**. Choose a shed, cottage, ranch house,
townhouse or mansion, then adjust the footprint, roof, trim and windows.
Homes and multi-story buildings use **Stories** × **Story height** for the
wall height. **Roof rise** adds height above it. Older designs derive story
height from their existing wall height.

Open **Garages** to place a garage independently. Choose a single, double,
twin-door, three-car, flat-roof or carriage garage. Adjust the number of
doors, their height, style and glazing, and the side entry. Additional
stories sit above the parking bays. In a scene use **Add → Building Type →
Garages** to fit a garage to its own footprint.

**People and animals.** The body of a person comes from `personBodyData.js`: the base mesh and shape targets of
MakeHuman (CC0 1.0), reduced by `scripts/generatePersonBody.mjs`. `personBody.js` mixes them for a height, weight,
muscle, age and sex, and solves the mix that has the body mass index of the given weight. `personTailor.js` drapes
cloth on that body, and `personOutfits.js` is the table of garments. `personRig.js` poses the result. The proportions of
the animals are in `animalShapes.js`, as fractions of the height at the shoulder, measured from side and front views.
`implicitSurface.js` makes one closed skin around them. Their surface temperatures are a heat balance in
`tools/thermal/signatures.js`.

For a ground object, right-click its intended location, choose **Add 3D Object**,
then **Object Designer… → Designs → Ground objects**. The transmission pylon has
adjustable height, foot spacing, crossarm span, crossarm levels and lattice sections.
**Radio tower with lights** has a flashing red top beacon and steady side markers.
Its editor controls the tower dimensions, paint, brightness and beacon timing.
Other presets include a wooden telegraph pole, an industrial chimney, a cooling
tower, oak, pine and palm trees, and a boulder. The tree and boulder shape seeds
give repeatable variations. The origin of each ground model is at its base.

Search for **Walls and fences** to find a running-bond brick wall, an open diamond-mesh chain-link fence,
white pointed pickets, brown dog-ear pickets, a good-neighbor fence, black metal railings with vertical balusters,
and galvanized horizontal pipe railings. Each run has an editable length, height and colors. Fence and railing
posts divide the length into equal bays within the selected maximum spacing. The good-neighbor fence alternates
overlapping boards on opposite sides of the rails.

For hangars and warehouses, set **Wall height (to the eaves)** directly. For offices and
apartments, use **Stories** and **Story height**. In Sitrec, right-click the ground and
choose **Add → Building Type** to place a building at its preset size. Drag the handles to
adjust its footprint and heights.

**Customize…** opens the full live designer. **Apply to object** accepts the
draft, **Back** returns to the picker and keeps the draft, and **Cancel** leaves
the scene unchanged. To edit a design in place, reopen **Object Designer…** and
choose **Customize…**. The object's size and material settings stay with it.
Select **Model** to choose a stock model or an imported file.

Sitches save a complete parameter snapshot, its name and a generator revision.
They do not depend on the preset still existing, or on another user's library.
Save a design with **Save to My models** in the picker or **My models +** in the
editor. The browser stores My models locally in IndexedDB. **Export design** in
the picker saves a `.object.json` file with the source, size, rotation, material
and thermal settings. The standalone editor can read the recipe from a procedural
object file. **Import design…** also reads older aircraft and vehicle recipes.
Save an imported design to keep it in My models. The catalog and preview load
only when you open the designer.

**Freeze as GLB** stores generated geometry, materials and lights as an ordinary
sitch asset. Normal local-folder and shared-sitch saving includes that asset.
The parameter snapshot remains attached, so **Object Designer… → Customize…** can create a new
procedural version later. Frozen geometry can still load when its generator
revision is unavailable. For long-term exact geometry, keep a frozen copy.
Procedural strobes and moving parts use simulation-frame time, so scrubbing and
frame exports repeat the same pose. Light edits in the object's Lights folder
survive design edits and freezing.

## Concorde

The production preset measures 62.10 m from the probe to the tail, spans
25.56 m and stands 11.40 m high with the gear extended. The **Landing gear extended** control
lowers the nose by 5° for takeoff and extends the twin nose wheels and two
four-wheel main bogies. The paired ducts have four separate thermal outlets.
Older saved designs retain their original shapes. Select Concorde again to
start from the revised preset. See the [reference review](ReferenceReview.md)
for drawings and limitations.

## Boeing and Airbus presets

There are 40 airliner presets plus 19 regional, propeller, light and special
configurations. The selector groups airliners by manufacturer and family.

| Family | Variants |
| --- | --- |
| Boeing 737 Classic | -300 with original tips, single overwing exits and paired main wheels |
| Boeing 737 NG | -700, -800, -900ER; an additional -800 paint-reference preset |
| Boeing 737 MAX | 7, 8, 9, 10, with split tips |
| Boeing 747 | -400 and -8 Intercontinental, with short upper decks |
| Boeing 757 | -200 and -300, original tips |
| Boeing 767 | -200ER, -300ER, -400ER |
| Boeing 777 / 777X | -200ER, -200LR, -300ER, -9 with tips extended |
| Boeing 787 | -8, -9, -10 |
| Airbus A220 | -100, -300 |
| Airbus A320 family | A319/A320/A321 ceo with fences, and neo with sharklets |
| Airbus A330 | -200, -300, -800neo, -900neo |
| Airbus A340 | -300, -600 |
| Airbus A350 | -900, -1000 |
| Airbus A380 | -800, full double deck |

Each airliner displays its **preset reference** length/span, configuration notes
and a manufacturer source link. These are the original preset targets; edited
dimensions appear in the live preview metrics. Stretches preserve the physical
nose and tail sections rather than stretching the entire airframe. The generated
airliner length and span are checked against those targets (span within 0.10 m,
including the thickness of the tips). Other contours, engine shapes, door
positions and window counts remain visual approximations, not engineering data.
Window counts do not represent a particular airline seating plan.

Airframe controls include an upper-deck hump and its length. Upper-deck window
start/end, count and level are independent, allowing a short 747 deck or a full
A380 deck. Door arrangements include overwing exits and four/five doors per side.
The 737 and A320 families use paired wheels and model-specific gear locations.
Other gear layouts are simplified. The 777-9 is shown with tips
extended; the presets do not simulate a folding mechanism. Published design
dimensions do not imply certification or service status.

Research checked September 24, 2026: [Boeing 737 NG](https://www.boeing.com/commercial/737ng),
[737 MAX](https://www.boeing.com/commercial/737max), [777](https://www.boeing.com/commercial/777),
[777X](https://www.boeing.com/commercial/777x), [787](https://www.boeing.com/commercial/787),
and the dimension drawings in [Boeing's airport planning manuals](https://www.boeing.com/commercial/airports/plan-manuals)
for the 747/757/767. Airbus dimensions and configurations come from its
[aircraft characteristics manuals](https://www.aircraft.airbus.com/en/customer-care/fleet-wide-care/airport-operations-and-aircraft-characteristics/aircraft-characteristics)
and individual model specifications linked in the selector. The 757/767 use the
plan-view overall lengths in their manuals. A320ceo presets use the original
34.10 m fence configuration; neo presets use the 35.80 m sharklet configuration.

### Airline paint and wings

The picker has an **Airline livery** selector. In the editor, use **Livery &
details → Paint scheme**. Choose from 20 stylized schemes including British
Airways, American, Delta, United, Southwest, Lufthansa, Emirates, Qantas and ANA.
Markings are generated locally and adapt to the model. They represent a typical
color scheme and may differ from an individual aircraft. **Wing upper surface**
and **Wing underside** set independent colors. A saved design that only
specifies one wing color uses it on both faces.

## 737-800 paint reference

The **737-800 · British Airways reference** preset has a lowered radome, a low
six-pane windscreen, a cranked main wing, blended winglets, fuller tail, flattened
nacelles, cabin window rows, doors and overwing exits. The generated envelope is 39.47 m long and about 35.78 m across
the winglets, consistent with the rounded 39.5 m / 35.8 m dimensions in
[Boeing's 737NG specifications](https://www.boeing.com/commercial/737ng).
Pane contours and paint markings are hand-built procedural approximations. They are not manufacturer geometry or
official airline artwork. The red/navy ribbons and wordmark use mesh geometry,
so they export without fonts or texture files. Cabin window size, vertical level,
start/end positions and count remain editable.

## Military aircraft presets

The catalog includes 136 military presets. All other presets appear under the
**Civil & general** region filter. Search by aircraft name or role, then filter by region. Region groups
refer to design families or the named operator scheme, not exclusive ownership.
The set covers modern and Cold War families; it is not an inventory of every
historical aircraft, subvariant or current fleet. Demonstrators are named as such.

| Region | Presets | Main families |
| --- | ---: | --- |
| US | 42 | F-14/15/16/18/22/35, F-4/5, A-10, B-1/2/52, C-5/17/130, KC-135/46, E-2/3/7, P-3/8, U-2, T-6/38, H-1/47/53/60/64, V-22, MQ-9, RQ-4 |
| Europe | 24 | Typhoon, Rafale, Mirage 2000, Gripen, Tornado, Harrier, Jaguar, A400M, C295, C-27J, A330 MRTT, Atlantique, GlobalEye, Hawk, M-346, PC-21, Tiger, NH90, H225M, AW101/159, nEUROn |
| China | 24 | J-7/8/10/11/15/16/20, JH-7, JF-17, H-6K, Y-8/9/20, YY-20, KJ-200/500, L-15, K-8, Z-8/10/19/20, Wing Loong II, CH-4 |
| Iran | 16 | F-14/4/5, MiG-29, Su-24, Saeqeh, Kowsar, C-130, P-3, Yak-130, Yasin, PC-7, CH-47, AH-1J, Shahed 129, Mohajer-6 |
| Russia (Soviet-origin types included) | 30 | MiG-21/23/29/31, Su-24/25/27/30/33/34/35/57, Tu-22M/95/160, Il-76/78, A-50, An-12/26/124, Yak-130, Mi-8/24/26/28, Ka-27/52, Orion, S-70 |

Antonov presets identify their Ukrainian design origin in their notes. Iranian
imported types reuse the appropriate family geometry with generic colors, not
a verified unit livery or a claim about present serviceability.

The reference panel links to manufacturer pages, museum collections, operator
publications, or public photographic references. **Approximate dimensions · visual
reference** means the linked source supports identification/proportions, but does
not establish an engineering dimension sheet for that exact variant. Even where
length and span are published, body cross-sections, pane contours, cabin-window
counts and component placements are visual estimates. Reference dimensions stay
fixed while the live readouts show edits. Helicopters state fuselage length and
one main rotor diameter separately; neither is the overall turning-rotor envelope.

Other editable geometry includes:

- Framed single and tandem canopies; tall transport and helicopter windscreens
  with two, four, six or eight panes, upper cockpit windows, and lower navigator glazing.
- Round portholes, rectangular cabin windows and shortened cabin rows. Drones
  have no cockpit or cabin windows. The H-6K uses a solid nose, while the Il-76
  includes lower nose glazing. The Su-34 has a wide side-by-side flight deck.
- Single, coaxial, tandem and tilting rotors. **Tiltrotor forward tilt** changes
  the nacelles and rotor axes live. Main wings can be disabled for helicopters.
- Flying wings, root extensions, four-fin tails, twin booms, integrated exhausts,
  chin/side/dorsal intakes, paired engine pods and contra-rotating propellers.
- Dorsal radar discs/beams, under-nose sensor turrets, tanker booms and skid gear.

Research and representative photo/drawing review: September 24, 2026. Examples
include [Boeing B-52 dimensions and eight-engine layout](https://www.boeing.com/defense/fighters-and-bombers/b-52),
[Lockheed Martin C-130 photographs](https://www.lockheedmartin.com/en-us/products/c130.html),
[Dassault Rafale imagery](https://www.dassault-aviation.com/en/defense/rafale/),
[Airbus A400M brochure, dimension drawing on pages 24–25](https://image.contactad.airbus.com/lib/fe2d1171756404747c1678/m/1/7f52cf78-0b6e-49b2-8028-4cc0b85158bd.pdf),
[AVIC-supplied Wing Loong II photograph](https://www.ecns.cn/2017/02-28/247122.shtml),
[Iran Press Yasin unveiling photograph](https://iranpress.ir/content/14903/iran-army-unveils-yasin-jet-trainer),
[Ka-52 photographs by Fedor Leukhin](https://commons.wikimedia.org/wiki/File:Russian_Air_Force_Kamov_Ka-52_(19009439283).jpg),
and [UAC's aircraft catalog](https://uacrussia.ru/en/aircraft/lineup/military/).
These are reference links; photographs are not bundled or used as textures.

Variable-sweep aircraft start with wings forward; the sweep slider changes the
procedural planform rather than simulating a real pivot mechanism. Tiltrotors
have a true geometric tilt control. Air intakes, exhausts, landing gear, sensor
fairings and helicopter fuselages are simplified. Separate stepped cockpit tubs,
exact camouflage, markings, folding blades/wings and external stores are not
modeled. Flying-wing area is an approximate planform area. No aerodynamic or
operational performance is simulated.

### Measured shapes

All military presets have a measured shape instead of the adjustable one. So do the 15 civil helicopter families, the
business, regional and propeller transports (Gulfstream, CRJ, Falcon, ATR, King Air, DC-3) and the three generic
fighters, which use the shapes of the F-16C, F/A-18E and Rafale in plain paint. Their sections, intakes, rotors, windows, panel lines and markings come from line drawings and photographs:
the reference record of each preset names them, and says which parts are estimates. **Shape** shows which one is in use.
Length and span, or length and rotor diameter, stretch it. The other outline controls are hidden because
they have no effect. **Adjustable shape** brings them back.

`measuredAirframe.js` builds each shape from a table of measurements in `airframes/`. The top of that
file explains the rows. To add an aircraft:

1. Write its table in `airframes/`, in meters from the nose tip, as read from a drawing at the published
   length. A variant can share a table: `flanker.js` makes eight aircraft and `f15.js` makes three. `engines.js` has the turbofans, pylons and cabin windows, and `civil.js` the skids, rotors and stripes, for every family. End each nozzle's `inner` rows just behind the engine section, or its flat end shows in the exhaust. A test checks this.
2. Add it to `airframes/index.js`, its name to `airframes/names.js` and its key to the file list in `shapes.js`. Add a
   new file to the import map in `index.html`. Sitrec loads the names at startup. It loads the file of a shape only
   when a model needs that shape, and all of them only with the designer or an aircraft seat view. Code that builds a
   model outside those must wait for `prepareVehicle()` first. `tests/VehicleStartup.test.js` checks all of this.
3. Set `airframe` in its preset, and add its sources to `presetReferences.js`.
4. If another preset starts from this one, as the Legacy F-15 does, give that one `airframe: "adjustable"` and
   its own values, or it takes the new shape.

`tests/MeasuredAirframe.test.js` finds each new table by itself.

Make the thumbnail of each changed preset again with `scripts/generateVehicleThumbnails.mjs`. It also runs
`scripts/stampVehicleThumbnails.mjs`, which gives the thumbnails a new address so that browsers drop the old
pictures. A test fails if the pictures and the address do not agree.

Gear positions, cockpit details and internal ducts are estimates. So are the canard, sensor and fin
differences between the Su-27 versions, the equipment of the MH-60R, the widths of the Mi-8, the stores of the
AH-64E and the conformal tanks of the F-15E and F-15EX. The drawings are for measurement only: no drawing data is
in this repository. Sitrec 2.225.1 and earlier cannot open a recipe with a measured shape.

## Cars, trucks and civil helicopters

The catalog has 36 generic road classes and 15 civil helicopter families. Cars
include hatchbacks, sedans, wagons, sports cars, SUVs, taxis and patrol cars.
Trucks include pickups, vans, ambulances, box trucks, flatbeds, tippers, tankers,
tractors, fire/refuse trucks, buses and coaches. These are generic classes, not
named production vehicles.

All 36 have styled bodies: **Body style** shows which one is in use. A styled body has a cabin behind real
window openings, shaped lamps, door gaps and wheel wells. It stretches with its length, width and height, and it
keeps the controls for wheels, steering, equipment and paint. **Rounded panels** and **Straight-sided** give the
adjustable bodies, with controls for cabin proportions and pillars.

Heavy trucks, the light box truck and the ambulance are a styled cab on a chassis. The cab keeps its shape, and the
length stretches the chassis. **Rear body** puts a cargo box, flatbed, open bed with sides, tipper, tank, tractor coupling, refuse compactor,
fire engine body or ambulance body on any of the five cabs. **Axle count**, **Wheelbase**, **Cargo top** and **Tipper lift** act on it.

`styledCar.js` builds a car from five curves in a table in `cars/`: the centerline, the roof edge, the belt line, the
plan view and the sill. The top of that file explains them. `truckBody.js` builds the chassis and the cargo bodies in real meters. To add a car, write its table in `cars/`, add it to
`cars/index.js`, its name to `cars/names.js` and its file to the import map in `index.html`, and set `roadShape` in its preset. `parts.js` has the lamps, grilles and tails, which fit themselves
to the size of the car. `tests/StyledCars.test.js` finds each new table by itself, and `tests/StyledTrucks.test.js` puts every
cargo body on every cab. Sitrec 2.225.1 and earlier cannot open a recipe with a styled car or truck.

Civil helicopter presets include R22/R44/R66, Bell 206/407/505, H125/130/135/145/160,
AW109/139, S-76 and S-92 families. The Airbus H130/H135/H145/H160 use enclosed tail
rotors. The military catalog also includes single, coaxial, tandem and tiltrotor
layouts. Rotor diameter and fuselage length are separate: neither is the full
turning-rotor envelope. Fuselage/glazing proportions remain family approximations.

## Drones, balloons and sky lanterns

`droneShell.js` builds the shaped bodies of the multirotors: folding camera drone, one-piece shell, raised-arm camera drone,
tube-arm work drone, ducted body and racing frame. **Body profile** selects one. The profiles with "older shape" in their name
are in `multirotor.js`. Saved designs keep them. Both use the same controls and the same motor layout.

**Delivery drones** includes the [DJI FlyCart 30](https://www.dji.com/flycart-30/specs),
[FlyCart 100](https://www.dji.com/flycart-100/specs), [Wingcopter 198](https://wingcopter.com/wingcopter-198)
in hover configuration and two generic parcel carriers. Adjust the cargo or
show the empty airframe.

**Drones** also has fixed-wing drones and 29 other multirotor examples.
DJI Mini, Air, Mavic, Phantom, Inspire, Neo, Avata, FPV, Matrice and Agras families;
Autel EVO, Parrot ANAFI, Skydio, Yuneec and Freefly; and generic FPV, hexacopter
and octocopter layouts. Body profile, motor spacing, propeller diameter, blade count,
coaxial pairs, guards, camera pitch/yaw, antennas, payload and gear are editable.
The frame expands when larger propellers need more clearance. Dimensions describe
the generated model, not a verified reproduction of the manufacturer's airframe.
The reference readout includes the swept rotor envelope; live overall dimensions
use the current blade positions. Status LEDs have editable visual defaults.

**Balloons & sky lanterns** has 22 examples: hot-air and gas balloons, weather
and pilot balloons, latex party balloons, round/star/heart foil balloons, blimps,
a tethered aerostat, a solar tube, and round, square and tapered paper lanterns.
Change envelope dimensions, panel count, bulge, colors, rainbow/striped/checker
patterns, metallic finish, opacity, basket, radiosonde, gondola, fins and tether.
Lanterns have open lower rims, support frames, a flame and adjustable warm glow;
**Night** shows that glow clearly. Balloon models have no aircraft navigation lights.
These are visual models; lift, buoyancy and heating are not simulated.

## Kites

**Kites** has examples of seven types: diamond, delta, rokkaku (hexagon), sled,
box, parafoil and octopus. A kite model has its nose toward +Z, which is the
direction the wind comes from, and its origin is the tow point, where the flying
line attaches. **Flying attitude, nose up** tilts the sail or the head.

The octopus is a soft ram-air kite: a wide head with open cells at its front and
eyes low on its sides, and eight inflated tentacles around its rear rim. The size
in a preset name is the total length. The head is about a quarter of it.

**Tails & tentacles** sets the number of tails, their type (flat ribbon or
inflated tube), length, width, taper, fan angle and droop. Each tail is a chain of
short joints. A wave runs along the chain to the tip, and it grows on the way. The
phase of the wave comes from the length of air that has passed the kite, so the
motion is faster in a stronger wind and slower for a longer tail:

- **Wave length · % of tail** is the length of one wave along the tail
- **Wave speed · % of wind speed** is how fast the wave moves along the tail. The
  default of 55% is an estimate, not a measurement
- **Droop in a 12-knot wind** is the angle below the horizontal at which a tail
  leaves the kite. It sags by as much again along its length. In a lighter wind
  the tails hang lower, and in a calm they do not move

The preview and the thumbnails use a steady wind of 6 m/s (about 12 knots). On a
kite from **Add Kite** in Sitrec, the tails use the wind at the kite on each frame.
The motion is a function of the frame, so scrubbing and frame exports repeat it.

**Flight** has the values that **Add Kite** uses to find where the kite flies:

| Field | What it is |
| --- | --- |
| **Mass · kg** | The mass of the kite, without its line |
| **Lifting area · m²** | The area that the lift and drag coefficients refer to. With 0, it comes from the shape: a fraction of width × length, which for the octopus is the plan area of the head |
| **Lift coefficient** | Lift = ½ × air density × wind speed² × area × this value |
| **Drag coefficient** | Drag, in the same way. It includes the tails and the bridle |

The line angle at the kite comes from tan(angle) = (lift − weight) / drag. The
read-outs under the preview show the **LIFTING AREA** and the **MINIMUM WIND**, at
which the lift equals the weight. The mass of each preset is an estimate from its
fabric area and frame. The lift and drag coefficients are estimates for each kite
type (for example 0.90 and 0.45 for a delta, and 0.55 and 0.60 for an octopus).
None of these values is a measurement of a real kite. See
[Kites](https://github.com/MickWest/Sitrec2/blob/main/docs/SceneObjects.md#kites)
for the flight model and the line.

Kites have no SITREC livery. **LED lights** adds a radial array of fixed bulbs
to the underside of any kite. The three **LED delta kite · 6 m** presets start
with rotating spokes, expanding fireworks, or an automatic light show. They
use a full triangular sail; **Delta tail notch** adjusts its trailing edge.

The patterns are rotating spokes, a rotating bar, a spiral chase, expanding
fireworks, chasing rings, a rainbow wheel, twinkle, color pulse, steady lights,
and an automatic sequence. Only color and intensity change: the bulbs stay
fixed to the fabric. **Fixed radial strips**, **LEDs per strip**, and **Center
rings** set the array's bulb count. **Array diameter**, **Array center**, and
**Array rotation** place it; the diameter is reduced where needed to fit the sail.

Adjust the pattern's speed (negative reverses it), phase, number of lit arms,
width, unlit level, brightness, and three colors or a rainbow palette. Speed 0
holds the pattern at the chosen phase. The automatic sequence has a duration
control for each pattern. **Underside**, **Night**, and **Animate lights** help
inspect the show in the designer. These are visual examples, with estimated
dimensions, mass and brightness, rather than calibrated models of particular kits.

In Sitrec, the object's **LED lights** folder changes the pattern without
rebuilding the array. **Object Designer… → Customize…** changes its layout. The LEDs use the
same light nodes as aircraft lamps and contribute to long exposures. They use
sitch time, including simulation speed, so scrubbing repeats the same colors
and intensities. Saves and **Freeze as GLB** retain the pattern settings and
fixed positions; other GLB viewers see static punctual lights unless they
implement Sitrec's pattern metadata. Existing kite designs start with LEDs off.

**LED Tail** is independent of the sail array. Enable it to attach a fixed number
of bulbs along every existing tail or tentacle. It defaults to **Solid color** in
blue; the other patterns are chasing lights, comet, alternating colors, rainbow
chase, pulse, and twinkle. Tail colors, intensity, speed, phase, repeats, width,
background level, and phase between tails are adjustable. Negative speed reverses
the pattern and zero freezes it. **LEDs per tail** changes the layout; **Tails &
tentacles** controls the number, dimensions and wind motion of the tails. A kite
with zero tails needs a tail added before it can display tail LEDs.

The two **LED tail kite** presets provide a solid-blue 12 m tail with 64 LEDs,
and twin 8 m tails with 48 LEDs each running a rainbow chase. Both use a 3 m delta
kite. Their gallery previews and thumbnails use night lighting. Opening a design
with sail or tail LEDs also starts the designer in **Night**; the checkbox can
switch it back to daylight.

Tail lamps and lenses are attached to the moving joints, including in GLB exports.
They retain their local positions while the fabric moves; Sitrec's aircraft-light
billboards follow their transformed positions for each view. The effect is inspired
by the lit-tail examples in [Blue UFO Over Hawaii](https://www.metabunk.org/threads/blue-ufo-over-hawaii.11526/).

## Birds

**Birds** has 40 examples of common species in flight: gulls, pelicans, cranes, a
raven and a crow, pigeons and doves, geese, swans and a duck, eagles, a hawk and a
vulture, a heron, an egret and a stork, seabirds, an owl and small birds. Some species have
more than one plumage, for example an adult and a young herring gull, and four
colors of pigeon. A bird model has its bill toward +Z and its left wing toward
+X. Its origin is on the body axis, between the wing roots.

The **Pterodactyl** preset has a 6 m wingspan and the long, swept-back crest of a large
*Pteranodon*. Its slender jaws continue into an arched nape. The neck
narrows below it and widens again at the shoulders. **Bird → Head crest** sets how far the
crest sweeps back, as a percentage of head length. At **0** the crown is smooth. The neck
contour, colors and wingbeat are illustrative.
[Pterodactylus skull and crest specimens](https://doi.org/10.1007/s12542-012-0159-8) · [Pteranodon crest](https://www.amnh.org/explore/ology/ology-cards/358-pteranodon-longiceps) · [Ultraviolet study of *Pterodactylus* specimens](https://doi.org/10.1080/14772019.2024.2421845)

Each wing has a bent elbow, three small free digits at the wrist and an elongated fourth
digit supporting the outer membrane. The curved trailing edge reaches the ankle and stays
attached as the wrist moves. [Fossil evidence for the flight membrane](https://www.app.pan.pl/article/item/app20090145.html)

**Bird** sets the body. **Length, bill tip to tail tip** is the length of the
model in its flight pose. All the other sizes of the body are percentages of it,
so one value changes the size of the bird. **Neck in flight** is stretched
forward (a crane, a goose, a swan) or drawn back (a heron, a pelican). A bird
with its neck drawn back is shorter in flight than the length in a field guide,
which is for a bird with its neck straight: the length of those presets is an
estimate. **Legs in flight** are tucked in, or they trail behind the tail, and
**Feet beyond the tail tip** sets how far. The legs are not part of the length.

**Wings** sets the wingspan, which is for flat wings, and the shape of the wing.
Each wing has an inner part and an outer part that join at the wrist, which is
the bend at the front edge of the wing:

- **Wing chord · % of wingspan** is the width of the wing from front to rear
- **Inner wing · % of wing length** is the share of the wing that is inside the
  wrist. It is small for a swift and large for an albatross
- **Outer wing swept back** is the angle of the bend at the wrist. It gives a
  gull its M shape
- **Outer wing droop** lowers the outer wing in a glide
- **Wing tip** can be pointed, rounded, fanned into separate feathers, or a membrane supported by a long wing finger

**Tail** sets the length of the tail, the angle of its fan and its shape:
rounded, square, wedge (a raven), long and pointed (a mourning dove) or forked (a
swallow, a frigatebird).

### Wing motion

| Field | What it is |
| --- | --- |
| **Flight** | **Flapping**, **Gliding · wings held still**, or **Flap, then glide** |
| **Wingbeats per second** | The number of complete wingbeats (down and up) in one second |
| **Flap angle, up and down** | How far the wing goes above and below the middle of its stroke |
| **Wing fold on the upstroke** | How much the outer wing bends down and folds back while the wing goes up. It is large for a pigeon and small for a goose |
| **Wing angle in a glide, + is up** | The angle of the held wing above the horizontal. A turkey vulture holds its wings in a V |
| **Wingbeats before each glide** | For **Flap, then glide**: the number of wingbeats in each burst |
| **Length of each glide · s** | For **Flap, then glide**: the time that the wings are still after each burst |

Each wing moves at two joints. The shoulder moves the whole wing up and down
and turns its front edge down on the downstroke. The wrist bends the outer wing
down and back on the upstroke, a little after the inner wing. The body moves
down a small distance while the wings go up, and up while they go down. With
**Flap, then glide** the wings leave the glide position and go back to it in
half a wingbeat.

The preview beats the wings in real time. The **WINGBEAT** read-out under the
preview shows the rate. In Sitrec the wings move with the sitch time, so
scrubbing and frame exports repeat the same wing position, and **Freeze as GLB**
keeps the motion. With **Animate moving parts** off in Sitrec, the wings are in
the glide position. At the 30 frames per second of most video, a wingbeat of
6 per second has only five frames, so a fast wingbeat does not look smooth, as in
a real video.

### Sizes and wingbeat rates of the presets

The length and the wingspan of a preset are the middle of the range on the
species page that its **Reference ↗** link opens. The two pelicans, the heron and
the egret fly with the neck drawn back, so their length is an estimate of the
length in flight: 85% of that value for the pelicans, and 75% for the heron and
the egret.

A rate with a source is the mean of the measured values in that source. A rate
marked **Estimate** is not a measurement: no measured value was found, and the
rate was set by comparison with measured species of similar size and wing shape.
For example, the two crows are set from the hooded crow, at 3.84 per second in
Pennycuick 2001. A gliding preset keeps its rate, which it uses when you change
its **Flight** to flapping.

| Preset | Length · m | Wingspan · m | Flight | Wingbeats per second | Source of the rate |
| --- | ---: | ---: | --- | ---: | --- |
| Herring gull · adult | 0.60 | 1.40 | Flapping | 3.05 | Pennycuick 1990 |
| Herring gull · first year, brown | 0.60 | 1.40 | Flapping | 3.05 | Pennycuick 1990 |
| Ring-billed gull | 0.48 | 1.11 | Flapping | 3.2 | Estimate |
| Laughing gull · black hood | 0.39 | 1.04 | Flapping | 2.74 | Pennycuick 1990 |
| Black-headed gull · brown hood | 0.37 | 1.05 | Flapping | 3.27 | Pennycuick 2001 |
| Great black-backed gull | 0.71 | 1.60 | Flapping | 2.9 | Pennycuick 1990 |
| American white pelican | 1.32 | 2.70 | Flap, then glide | 2.5 | Estimate |
| Brown pelican | 1.07 | 2.15 | Flap, then glide | 3.01 | Pennycuick 1990 |
| Sandhill crane | 1.20 | 2.00 | Flapping | 2.8 | Estimate |
| Whooping crane | 1.32 | 2.15 | Flapping | 2.6 | Estimate |
| Common crane | 1.15 | 2.10 | Flapping | 2.7 | Estimate |
| Common raven | 0.63 | 1.35 | Flapping | 3.3 | Estimate |
| American crow | 0.46 | 0.93 | Flapping | 3.8 | Estimate |
| Rock pigeon · blue-gray, two bars | 0.33 | 0.65 | Flapping | 5.48 | Taylor et al. 2019 |
| Rock pigeon · dark checker | 0.33 | 0.65 | Flapping | 5.48 | Taylor et al. 2019 |
| Rock pigeon · red and white | 0.33 | 0.65 | Flapping | 5.48 | Taylor et al. 2019 |
| White dove · release dove | 0.33 | 0.65 | Flapping | 5.48 | Taylor et al. 2019 |
| Mourning dove | 0.31 | 0.41 | Flapping | 7.5 | Estimate |
| Eurasian collared dove | 0.32 | 0.51 | Flapping | 6.5 | Estimate |
| Canada goose | 0.93 | 1.56 | Flapping | 4 | Estimate |
| Snow goose | 0.76 | 1.50 | Flapping | 4.3 | Estimate |
| Mute swan | 1.50 | 2.20 | Flapping | 3.38 | Pennycuick 2001 |
| Tundra swan | 1.32 | 1.90 | Flapping | 3.6 | Estimate |
| Mallard · male | 0.58 | 0.90 | Flapping | 8.4 | Williamson, Dial & Biewener 2001, in slow flight |
| Bald eagle · adult | 0.86 | 2.05 | Flap, then glide | 2.72 | Pennycuick 1990 |
| Bald eagle · young, dark | 0.86 | 2.05 | Flap, then glide | 2.72 | Pennycuick 1990 |
| Golden eagle | 0.84 | 2.07 | Gliding | 2.5 | Laurent et al. 2021, as given by Gupta et al. 2024 |
| Red-tailed hawk | 0.55 | 1.28 | Gliding | 3.5 | Estimate |
| Turkey vulture | 0.72 | 1.75 | Gliding | 2.99 | Pennycuick 1990 |
| Great blue heron | 0.86 | 1.84 | Flapping | 2.55 | Pennycuick 1990 |
| Great egret | 0.69 | 1.50 | Flapping | 2.79 | Pennycuick 1990 |
| White stork | 1.08 | 1.85 | Flap, then glide | 2.8 | Estimate |
| Magnificent frigatebird | 1.02 | 2.30 | Gliding | 2.24 | Pennycuick 1990 |
| Laysan albatross | 0.81 | 1.99 | Gliding | 3 | Estimate |
| Northern gannet | 0.94 | 1.75 | Flap, then glide | 3.53 | Pennycuick 1990 |
| Double-crested cormorant | 0.80 | 1.19 | Flapping | 5.03 | Pennycuick 1990 |
| Barn owl | 0.34 | 0.88 | Flapping | 4.4 | Krishnan et al. 2022 |
| European starling | 0.21 | 0.37 | Flapping | 10.6 | Pennycuick 2001 |
| Common swift | 0.17 | 0.39 | Flap, then glide | 8.6 | Henningsson, Spedding & Hedenström 2008 |
| Barn swallow | 0.18 | 0.33 | Flap, then glide | 7 | Estimate |

The sources:

- **Pennycuick 1990**: C. J. Pennycuick, "Predicting wingbeat frequency and
  wavelength of birds", Journal of Experimental Biology 150, 171–185, Table 3.
  Birds in level cruising flight in Florida.
- **Pennycuick 2001**: C. J. Pennycuick, "Speeds and wingbeat frequencies of
  migrating birds compared with calculated benchmarks", Journal of Experimental
  Biology 204, 3283–3294, Table 2. Migrating birds at Falsterbo, Sweden.
- **Krishnan et al. 2022**: Journal of the Royal Society Interface 19, 20220168,
  Table 2. Wild birds with accelerometers.
- **Taylor et al. 2019**: PLoS Biology 17, e3000299. Homing pigeons in flights
  alone, with accelerometers.
- **Henningsson, Spedding & Hedenström 2008**: Journal of Experimental Biology
  211, 717. One swift in a wind tunnel, from 8.3 to 9.1 per second at air speeds
  from 9.2 to 8.0 m/s.
- **Williamson, Dial & Biewener 2001**: Journal of Experimental Biology 204, 495.
  Only the abstract was read. It gives 8.4 per second in slow level flight and
  8.9 in ascending flight. No rate for cruising flight was found.
- **Laurent et al. 2021**: Proceedings of the National Academy of Sciences. The
  paper was not read: the value of about 2.5 per second is as Gupta et al. 2024
  (arXiv 2412.00231) give it.

The two Pennycuick papers give the rate while the bird flaps, not an average
that includes its glides. That is the rate that **Flap, then glide** uses in
each burst. Two sources do not agree for the northern gannet (3.53 in Pennycuick
1990, 3.9 in Krishnan et al. 2022) and for the rock pigeon (5.2 to 5.5 in free
flight, 6.7 in a wind tunnel). The number of wingbeats in each burst and the
length of each glide are estimates for every preset.

### Plumage

**Plumage** has the colors of the back, the breast and belly, the head, the neck,
the upper wing, the underwing, the tail, the bill, the legs and the eye. The
back color changes to the belly color on the sides of the body.

- **Head mark** adds a cap, a cheek patch (a Canada goose), a neck ring (a
  mallard) or a mark on the back of the neck (a collared dove), in the **Head
  mark color**
- **Wing marks** puts the **Wing mark color** on the wing tips (a gull, a snow
  goose), on the flight feathers at the rear of the wing (a white pelican, a
  white stork), on the flight feathers of the underside only (a turkey
  vulture), or on two bars across the inner wing and the tips (a rock pigeon).
  **Wing mark size** sets how far the mark reaches
- **Tail tip band** sets the size and the color of a band at the end of the
  tail (a rock pigeon, a mourning dove)

The plumage is vertex colors on one material, so a bird is five meshes: the body,
and an inner and an outer part of each wing.

The sizes are typical values for each species. The shapes and the colors are
estimates from photographs, and they are not measurements of a bird. Birds have
no lights and no SITREC livery. The IR preview estimates separate temperatures
for the body, the inner wing with the flight muscles, the flight feathers and exposed skin. The tail and the legs do not move,
and the bird does not bank or steer: in Sitrec its path and its speed come from
the track of its object.

## Adaptive SITREC livery

In **SITREC livery**, select **SITREC · globe & lettering**. It applies a white and
blue identity with original SITREC lettering and a latitude/longitude globe.
Body markings fit airliners and helicopter cabins; slender jets and flying wings
use the wing surfaces. Road markings fit the lower body or cargo box. Fin globes
follow the fin surface. Drone markings fit the battery deck, and balloon markings
follow the envelope or inflated foil surface. Marking scale and blue color are editable. The identity
stays selected while cycling presets; Reset preset restores the original paint.
Artwork is mesh geometry, so GLB exports need no external font or texture files.

## Procedural vehicle lights

The **Lights** folder controls position lights, landing lights/headlights, beacons,
aircraft strobes, taxi lights, beam angle, aim,
intensity, flash timing and road indicators. **Night** changes the preview lighting,
and **Animate lights** animates beacons/strobes/indicators and kite LED patterns. Switching the procedural lights off leaves unlit lenses.

The implementation was compared with the repository's `PA28.glb` and
`B737Max8.glb` assets and Sitrec's light importer. Exports contain
`KHR_lights_punctual` point/spot lights and `strobeEvery`/`strobeLength` extras;
Sitrec detects these and creates its normal Lights controls. Landing beams point
forward with an adjustable downward angle. Only the vehicle lights are exported.
Preview light output is reduced for the studio; the exported intensities are
editable visual defaults, not calibrated photometry.

Aircraft use red port, green starboard and white rear position lights following
the [FAA night operations handbook](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/12_afh_ch11.pdf).
Transport defaults use wing-root landing lights. The Skyhawk has separate
landing and taxi lamps in the left wing. The Archer has outboard landing lamps
and the SR22 has lamps in the nose and tips. Gear-mounted lights depend on
**Landing gear extended**. Designs use representative family installations.
Helicopter position lights attach to the cabin rather than rotating blades.
Road vehicles use headlights, red tail lights and selectable amber indicators;
service presets can add flashing roof lamps. See [reference review](ReferenceReview.md)
for the source coverage and remaining geometry limits.

## Infrared preview

Check **IR** next to Grid, Wireframe, Orbit and Night. While you drag or adjust
a slider, a faster pass reduces the work per frame. A stationary view returns
to the selected full settings. **IR view** offers Near and Far.

- **Near** uses the normal view's camera: the same position, direction and field
  of view, so both preview modes show the same picture. Drag to orbit, scroll to
  zoom, use the view buttons, or type the **Distance to the vehicle**; the
  camera is shared, so the normal view follows. The image keeps the selected
  sensor's detector rows, pixel pitch and f-number at this field of view (the
  focal length follows the field and the aperture follows the f-number); the
  detector columns follow the preview's shape. **Digital zoom** has no effect
  in this view.
- **Far** places the sensor at a range and aspect around the vehicle, as below.

Both views use the real distance for the atmospheric path and as the
point-response range (PSF source range). In the near view that range follows the
distance once a zoom has stopped.

For an example far view, use **A340-600**, range **125000 m**, aspect azimuth
**0°** and elevation **0°** for a direct rear view.
Positive aspect elevation puts the sensor above the vehicle. Azimuth turns from
the tail toward the port side. These are body-relative viewing angles; the
atmospheric ray elevation and sensor altitude are independent environment inputs.
The default MX-15 class sensor uses 675 mm focal length, a 640 × 512 detector
and 0.869° vertical optical field: about **3.704 m per detector pixel at 125 km**.
The readout shows the current field and metres per detector pixel.
The image keeps the detector aspect ratio inside the available preview area.
Optical field/focal length and digital zoom are separate. The far view hides the
view buttons and **Fit**; use the range and aspect controls to change the
physical view.

The **Thermal** recipe folder contains propulsion/material profile, power,
local ambient temperature, Mach and skin emissivity. These scalar parameters
save with the design and GLB recipe metadata. Old designs receive defaults without changing their visible geometry. Camera, atmosphere,
processing and display controls persist separately in this browser and do not
travel with the design. The sensor menu is generated from the shared thermal
schema, including units, tooltips and each preset value's published, measured,
calculated or estimated status. An edited preset value is marked **Edited**.

The picture comes from surface photon radiance, atmospheric transfer, diffraction
and scatter, native detector sampling, exposure, noise and 14-bit conversion,
then gain/level and 8-bit display processing. Choose manual, automatic, plateau
equalization or fixed radiometric gain, black/white hot polarity, and radiance
or detector-count diagnostics. Plateau equalization is the initial preview setting:
a percentile window clips a small hot part together with all that is near it. Paint, glass and
metal reflect the same modeled sky and ground (**Reflected environment source**).
The readout shows the detector count under the pointer and the full detector
frame's minimum, maximum and median. Pointer coordinates include digital zoom;
statistics include pixels outside the displayed crop. With detector noise on,
the preview draws a new noise frame at the sensor frame rate, and the readout
updates after an edit or a camera move and when the pointer moves. With noise
off, the preview draws only after a change. **Snapshot** saves the
selected mode. Library thumbnails and the preset picker use the normal view.

Each part of a design gets a surface from its name (`thermalTags.js`), and `signatures.js` has the
temperature, emissivity, transmittance and mirror share of each surface. `heatAirframe()` warms the skin over
an engine that is inside the airframe, and the tail boom behind a helicopter's exhaust, from the positions of the
outlets. A surface can have a rise that follows the load (a tailpipe) and one that is constant while the engine runs
(a radiator, which a thermostat holds). A part with no rule is plain paint, so add a rule when you add a hot part,
glass or bare metal. `tests/DesignInfrared.test.js` checks the main heat sources of each type.

Vehicle surface temperatures, emissivities and their equilibrium power response
are family estimates. The hot aperture at the rear of the A340 engine is about
630 K at the preset's default **Thermal** values. It changes with power, Mach and
ambient temperature, and it is not a measured engine operating point.
Podded engines on a **Streamlined jet** body reuse the visible rear disc, with an
estimated radius of 0.28 times nacelle diameter, and add a short nozzle wall and
rim only for IR. Other podded jet engines, including the A340-600, replace that
disc in IR with an estimated fan duct, core nozzle, plug and pylon shield, scaled
from the nacelle diameter. Integrated exhausts use their visible opening. The
heated rear nacelle occupies its rear quarter.
Propeller stacks and helicopter outlets are approximate placements derived from
the generated engine/cabin dimensions. Road hood regions and exhaust outlets,
electric motor/controller/battery covers, and balloon envelopes carry distinct
zones. Internal brakes and concealed engine parts are not exposed as hot skins.
Paint markings are omitted in IR so they do not add a second emitting surface.
The lantern flame is a crude continuum proxy supplied by the shared signature model; it is not a resolved gas flame.

Aperture, scatter, exposure and electronics remain estimates where the preset
says so. The atmosphere is a reduced transfer model. By default the background
comes from that model and changes with ray elevation, and rays below the horizon
meet the sea model. Set **Sky source** to **Manual temperature** for one uniform
brightness temperature. Plumes, trails, transient cooling and material spectra
are not modeled here. Sensor nonuniformity is limited to the estimated **Edge
shading** and **Residual fixed pattern** controls, which are on by default. Gain
and blur can merge the four engine sources into two broad groups; a display match
alone does not establish source size, temperature or detector saturation. The
preview is not compared with any video.
The renderer requires WebGL 2 with floating-point color targets. Allocation or
render errors appear above the image; reduce optical sampling/support if needed.

## Limits

The generator permits unusual combinations; it does not check structural
feasibility, aerodynamics, or component interference. The geometry is intended
for visual reconstruction and prototyping. Glazing is opaque and there is no
interior.

Some details have a fixed size in metres: the doors and the lettering of an
airliner, and the least radius of a wheel. On a design with very small dimensions
they are out of proportion. To make a small object, use **Overall scale** and
keep the dimensions of the full-size object.

## Standalone copy

There are no runtime network services or CDN dependencies. For a standalone
copy, start from a built site, not from the source tree: only the build has the
`vendor/` modules and license, and the version stamps in `index.html`. Copy these
built directories and keep them beside each other so relative imports resolve:

- **`tools/vehicles/`**, including `vendor/` and `thumbnails/`
- **`tools/thermal/`**
- **`tools/psf/`**: the IR preview imports its `fft.js`

Open the standalone copy over HTTP(S), not `file://`, so browser module loading
works.

## Development

Both entry points use the same editor markup, styles, parameter controls and
model code. Shared modules live in `tools/vehicles/`: `generator.js` prepares
models and metadata, `exportGLB.js` handles clean exports, `studio.js` handles
preview rendering and camera fitting, `motion.js` poses moving parts, and
`catalog.js` / `files.js` handle filtering and recipe files. `kiteFlight.js` has
the flight values and the line statics of a kite, with no imports, so Sitrec can
use it without the model generator. `bird.js` builds a bird, and puts a
`vehicleFlap` record on each joint that moves; `motion.js` reads only those
records, so a frozen GLB copy moves in the same way. The Sitrec modules
adapt these to object controls, scene persistence and the model library.
Keep vehicle behavior in the shared modules; the standalone entry point only
mounts the editor. GLB export and Freeze as GLB use the same exporter and retain
the same recipe, light and motion metadata.

The normal webpack build copies these files, stamps the import map in
`index.html` with the build version, and adds a matching Three.js renderer,
OrbitControls and GLTFExporter from the installed dependency, with its license.
Thermal code loads on first use, including in the embedded editor's separate
webpack chunk.

On `localhost`, `127.0.0.1`, `[::1]` and `local.metabunk.org` only, enabling IR
exposes `window.vehicleThermal`, which includes `pipeline`, current `settings`
(including sensor range and aspect), `set(key, value)`, and
`readDetectorCounts()`. It is removed when the editor closes and is not exposed
on other hosts. Counts are native-grid 14-bit values in bottom-row-first order.

The former `tools/aircraft/` URL redirects to `tools/vehicles/`, retaining query
parameters and fragments.
