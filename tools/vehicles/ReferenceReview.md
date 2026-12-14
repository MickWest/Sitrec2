# Vehicle reference review

## Maintaining the source record

Open **Sources and dimensions** on a preset in Object Designer. The browser,
the editor and the CSV export share the records in `presetReferences.js`.
Use `node scripts/vehicleReferences.mjs > references.csv` from the repository
root to generate one row per source. A preset with no recorded source still
gets one row. An optional JSON file argument maps publication titles to URLs.

Keep metric targets, axis labels, the primary link and a description on
each preset's `reference`. Record the publication, variant, original units,
conversion decisions, source discrepancies and any separate photo credits
in `presetReferences.js`. Distinguish overall length from fuselage length,
span from rotor diameter and waterline beam from overall beam. Describe any
estimated dimensions explicitly. A photo supplies proportions unless a
measurement is documented. Editing a recipe leaves the source record intact.

The Legacy designs use independent procedural geometry and paint. The
F/A-18F uses a supplied multi-view drawing for proportions. Its original
model is available for silhouette comparison. The Commander uses the [Twin Commander 690 specifications](https://www.twincommander.com/models/690),
the supplied dimensioned three-view drawings and two photographs. The metric table
sets the overall size. The drawings set the 6.02742 m tail span and 4.699 m wheel track. The MQ-9A uses a 36 ft length and
66 ft span, with 12.5 ft height for the extended gear versions.

## Earlier catalog review

| Set | Coverage and limits |
| --- | --- |
| 40 Boeing/Airbus airliners | Manufacturer dimensions, cockpit pane families, upper decks and wingtip configurations. Linked sources and target dimensions appear beside each preset. Cabin layouts remain representative. |
| 136 military presets | Published dimensions where available; otherwise explicitly marked estimates. Family review covers canopy arrangement, cabin/navigator glazing, wing/tail configuration, engine count and mounting, and rotor layout. Operator variants inherit the reviewed family geometry. |
| 22 general aircraft | Includes the high-wing Cessnas, Piper Archer and Warrior, DA40 NG, conventional and V-tail Bonanzas, Baron and SR22. Family contours and seating are representative. |
| 15 civil helicopters | Manufacturer family references and rotor dimensions; approximate fuselages, cabins and equipment. Length excludes the turning rotor envelope. |
| 36 road vehicles | Generic body classes, not named makes or model years. Cab, glazing, wheel openings, axles and cargo geometry are checked for visual consistency. There is no single definitive reference for these generic designs. |
| 34 civil drones | Five parcel-delivery designs including a lift-and-cruise wing. Named manufacturer families plus generic FPV, six-arm and eight-arm examples. Rotor layout, guards, camera lens count and equipment distinguish families. Body contours and motor spacing are editable approximations; status LEDs are generic visual defaults. |
| 20 kites | Five illuminated variants and 15 base designs include diamond, delta, rokkaku, sled, box, parafoil and octopus. They are not named products. The octopus follows photographs of soft ram-air octopus kites: a wide head with open cells at its front, eyes low on its sides and eight tapering tentacles. Sizes are typical of each type. Mass, lifting area, lift and drag are estimates, not measurements of a kite, and no kite preset has a published reference. |
| 41 birds and relatives | One pterosaur and 40 modern birds. Common species in the flight pose, with more than one plumage of some species. They are generic examples, not one bird. Length and wingspan are the middle of the range on the linked species page; for a bird that flies with its neck drawn back, the length in flight is an estimate. Body proportions, wing and tail shapes and plumage colors are estimates from photographs. 24 presets (19 species) have a measured wingbeat rate from a published paper, and 16 have an estimate: README.md ("Sizes and wingbeat rates of the presets") has the table and the sources. The number of wingbeats in a burst, the length of a glide, the flap angle and the wing fold are estimates for every preset. |
| 57 ground objects | Houses and sheds, utility structures, warehouses, office blocks, fences and other scenery. Dimensions represent common examples. |
| 22 balloons and lanterns | Generic envelope classes and color schemes. Hot-air gores, suspended equipment, inflated foil outlines, blimp fins and open lantern rims are modeled. No particular balloon registration or lantern product is replicated. |

Some public Chinese, Iranian and Russian material supplies photographs without
reliable dimensions or lamp diagrams. Those presets retain estimate labels. A
manufacturer family page is evidence for that family, not proof of every variant's
dimensions. Exact glazing outlines, surface curvature, landing gear assemblies,
intakes, nozzle sections and equipment remain simplified throughout the catalog.

## Corrections made during the review

| Feature | Correction and reference |
| --- | --- |
| Airliner cockpit | Continuous wraparound windshield outline, with narrow adjustable pillars. Six-pane and four-pane layouts are separate. [Boeing planning drawings](https://www.boeing.com/commercial/airports/plan-manuals), [Airbus characteristics](https://www.aircraft.airbus.com/en/customer-care/fleet-wide-care/airport-operations-and-aircraft-characteristics/aircraft-characteristics). |
| Fighter joints | Fin roots embed in the sampled fuselage. Engine fairings share their exhaust joint exactly; intake fairings terminate inside the skin. This prevents floating parts during normal parameter edits; it is overlapping geometry, not a boolean solid. |
| An-124 | Conventional low tailplane replaces an inherited T-tail. [Antonov family reference](https://www.antonov.com/en/history/an-124-ruslan), [EUROCONTROL dimensions](https://contentzone.eurocontrol.int/aircraftperformance/details.aspx?GroupFilter=3&ICAO=A124). |
| H130/H135/H145/H160 | Enclosed tail rotors replace open ones. H145 uses five main blades; H160 tail-rotor diameter is 1.20 m. Fin details and rotor cant remain simplified. [Airbus Fenestron history](https://www.airbus.com/en/newsroom/stories/2022-07-safety-innovation-2-the-fenestron). |
| Flying-wing drones | A separate lambda planform replaces the shared B-2 sawtooth outline. [Dassault nEUROn](https://www.dassault-aviation.com/en/defense/neuron/), [B-2 dimensions](https://www.northropgrumman.com/what-we-do/aircraft/b-2-stealth-bomber/technical-details). |
| Harrier | Four side nozzles replace a conventional rear jet exhaust. Adjustable nozzle tilt and tailplane anhedral are available. [Museum of Flight Harrier](https://www.museumofflight.org/exhibits-and-events/aircraft/mcdonnell-douglas-av-8c-harrier), [RAF Museum GR7 family reference](https://www.rafmuseum.org.uk/harrier-gr7/). |
| H-6K | Wing-root engine arrangement replaces rear fighter exhausts; retains a solid radar nose. [Public H-6K reference](https://eng.mod.gov.cn/xb/Home/Focus/4901926.html). |
| J-7 | Separate horizontal tailplanes replace an inherited tailless delta configuration. |
| General F-16-style example | Integrated exhaust and chin intake replace the rear-pod defaults. [Manufacturer family reference](https://www.lockheedmartin.com/en-us/products/f-16.html). |
| Concorde | Production dimensions, ogival wing stations, one fin, paired inlet ducts, four outlets and two main bogies. Gear down selects a 5° nose droop. The visor, duct contours and wheel details remain approximate. [Airframe dimensions](https://www.heritageconcorde.com/airframe-dimensions), [main gear](https://www.heritageconcorde.com/mainlandinggear), [nose gear](https://www.heritageconcorde.com/nose-landing-gear-steering), [three-view drawing, appendix 1](https://www.baaa-acro.com/sites/default/files/2021-02/F-BTSC.pdf#page=188). |

## Historical measurements against the bundled GLBs

This table predates the Legacy designs. The current source records supersede these comparisons for sizing and paint.

Sizes are span × height × length in metres, measured from transformed mesh
vertices. The two columns include the airframe as supplied in each file or
preset. Gear state, propeller position, winglets and small protrusions
contribute to those bounds. The last column gives approximate upper and
lower wing colors sampled from each GLB's base paint, before scene lighting.

| Local reference | GLB (m) | Generated preset (m) | Upper / lower sRGB |
| --- | --- | --- | --- |
| MQ9-clean | 19.86 × 2.73 × 8.58 | 20.12 × 3.28 × 10.97 | `#a5a5a5` / `#646464` |
| PA28 | 10.91 × 2.92 × 7.41 | 10.80 × 2.20 × 7.30 | `#f6f6f6` / `#f7f7f7` |
| B737Max8 | 36.44 × 12.19 × 39.39 | 35.95 × 11.78 × 39.50 | `#c8cac8` / `#7b7b7b` |
| A340-600 | 63.37 × 16.24 × 75.24 | 63.49 × 16.77 × 75.36 | `#b8bcb8` / `#c0c0c0` |

For the wing samples, cast rays from both directions at five span
stations from 42% to 83% of the semispan. Take the median of each channel
across the intersected paint and textures. The samples can contain baked
shading. The **Wing upper surface** and **Wing underside** controls allow
independent adjustments. Airline markings use simplified procedural shapes.

- The clean exterior uses the 66 ft span and 36 ft length of NASA's
  [Ikhana](https://airbornescience.nasa.gov/aircraft/Ikhana).
  The [side view](https://www.nasa.gov/image-article/ikhana-7/) and
  [aircraft description](https://www.nasa.gov/wp-content/uploads/2023/03/sp-4544.pdf#page=23)
  inform the raised nose profile, tail and pusher propeller. The local file
  is considerably shorter.
- The [Cessna 152 handbook](https://clemsonflyingclub.org/wp-content/uploads/2020/11/C152-Pilot-Operating-Handbook.pdf#page=8)
  shows the optional strobe tips, wheel spacings, short cabin and rear glazing.
  The two seats are both on the flight deck. The [Warrior III handbook](https://www.camarilloairport.com/downloads/N356ND_AFM-POH.pdf#page=16)
  supplies the PA-28-161 outline and dimensions. The 75% power cruise and
  [service ceiling](https://aopa.org/go-fly/aircraft-and-ownership/aircraft-fact-sheets/piper-warrior)
  are approximate.
- For the [Diamond DA40 NG](https://www.diamondaircraft.com/en/private-owners/aircraft/da40/tech-specs/),
  use the manufacturer's [profile drawing](https://www.diamondaircraft.com/fileadmin/diamondaircraft/products/da40/DA40-tech-specs-dimensions.png)
  and the [three views](https://www.caa.govt.nz/assets/aircraft/type-acceptance-reports/Diamond_DA40.pdf#page=16).
  The wheel track is dimensioned. Wheelbase and the canopy outline are estimated
  from the side view. The reference height is to the T-tail with a blade parked down.
- For the [Cessna 172S](https://cessna.txtav.com/piston/cessna-skyhawk)
  see the [three-view drawing](https://data.ntsb.gov/Docket/Document/docBLOB?FileExtension=.PDF&FileName=Cessna+172S+Three+View+Drawing-Master.PDF&ID=40398219#page=1)
  and [gear dimensions](https://mxdocs.thrustinstitute.com/wp-content/uploads/2025/06/240903411-Cessna-172-Maintenance-Manual_unlocked-compressed.pdf#page=107).
  The high wing, lifting struts, wheel spacing and cowl distinguish the Skyhawk.
- The PA-28 preset uses the [Archer LX dimensions](https://www.piper.com/wp-content/uploads/2026/01/2026_Archer_LX_Brochure.pdf#page=3)
  and [gear stations](https://mxdocs.thrustinstitute.com/wp-content/uploads/2025/06/PA28-181-MM-pages-1-compressed.pdf#page=105).
  The fuselage has holes for the glazing to avoid overlapping faces.
- The [737 Classic cabin drawing](https://www.boeing.com/content/dam/boeing/v2/airports/acaps/737CL_REV_E.pdf#page=44)
  informs the 149-seat reference layout. The [737 NG](https://www.boeing.com/content/dam/boeing/v2/airports/acaps/737NG_REV_C.pdf#page=200),
  [737 MAX](https://www.boeing.com/content/dam/boeing/v2/airports/acaps/737MAX_RevK.pdf#page=26)
  and [A320](https://www.airbus.com/sites/default/files/2023-05/Airbus-techdata-AC-A320_0523.pdf#page=110)
  airport planning drawings inform airframe and wheel positions. Seat codes
  select representative camera positions. Carriers change layouts between aircraft.

## Lights

PA28 and B737Max8 use named point and spot lights with `strobeEvery` and
`strobeLength` extras. The designer uses the same convention. Counts vary
with the selected family, gear position and light switches. Position colors
follow the [FAA night operations handbook](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/12_afh_ch11.pdf#page=6).

| Example | Visible lights checked |
| --- | --- |
| [Cessna 152](https://clemsonflyingclub.org/wp-content/uploads/2020/11/C152-Pilot-Operating-Handbook.pdf) | Combined cowl lamp, fin beacon and tip strobes. |
| [Diamond DA40 NG](https://flymyflight.com/wp-content/uploads/2025/02/da40ng_poh.pdf#page=303) | Landing and taxi lights on the left wing, tip position and strobe lights. |
| [Skyhawk](https://www.purdueaviationllc.com/storage/app/media/Forms/172S%20POH%20and%20AFM.compressed.pdf#page=273) | Landing and taxi lights in the left leading edge, tip strobes, tail position light and fin beacon. |
| [Archer](https://www.aeroelectric.com/Reference_Docs/Piper/pa-28-181_mmv1994.pdf#page=434) | Paired outboard landing lamps and wingtip lights. Installations differ by year. |
| [Cirrus](https://cirrusaircraft.com/wp-content/uploads/2023/05/SR-Owners-Guide-Digital.pdf#page=10) | Aft white lights at the tips and landing lights at the nose and tips. See also the [SR22 pilot information manual](https://cfi.thomas-daniel.com/POH/pdf/SR22_G7_Touch%2B_PIM.2025-05-07.pdf#page=111). |
| [737 family](https://www.hssgweb.com/usr/uploads/2025/01/1179873066.pdf#page=462) | Aft white lights, top and bottom red beacons, wing and tail strobes. |

Intensities, flash sequences and beam angles are editable visual defaults.
The thermal preview uses material classes and approximate heat sources.
Surface finish, sky reflection, load and weather can change apparent brightness.
See the [FLIR emissivity tables](https://support.flir.com/docdownload/assets/dl/t559495-en-us%24aa.pdf#page=81)
for examples of how surface treatment changes emissivity. Performance
guidance and thermal images are for scene reconstruction only.

## Drone and balloon reference scope

Published drone dimensions mix folded bodies, unfolded frames and rotating-propeller
envelopes. The tool therefore labels its dimensions as generated envelope estimates,
with separate motor-center spacing and rotor diameter. Sources used for family
layout and dimension conventions include [DJI Mini 4 Pro](https://www.dji.com/mini-4-pro/specs),
[DJI Air 3S](https://www.dji.com/support/product/air-3s),
[DJI Inspire 3](https://www.dji.com/inspire-3/specs),
[DJI Avata 2](https://www.dji.com/avata-2/specs),
[Parrot ANAFI](https://www.parrot.com/en/drones/technical-specifications-anafi-fpv),
[Skydio X10](https://www.skydio.com/x10/technical-specs), and
[Freefly Alta X](https://freeflysystems.com/alta-x/specs).
Mini/Air/Mavic derivatives share a compact body generator. Inspire uses a long spine
and booms; Phantom uses a smooth shell; FPV decks, guarded frames, multiple camera
lenses and paired agricultural rotors are separate options. Folding mechanisms,
individual sensor apertures and exact molded contours remain simplified.

[Cameron's envelope families](https://cameronballoons.com/envelopes/) and
[N-type gores](https://cameronballoons.com/n-type/) inform the hot-air examples.
[Vaisala sounding systems](https://www.vaisala.com/en/sounding-systems-radiosondes)
provide the weather-balloon/payload family reference. Party balloons, solar tubes,
foil outlines and paper lanterns are generic visual designs. Their sizes and colors
are example values, with no manufacturer performance claim. Spherical envelopes
use rounded poles; foil markings follow the inflated surface instead of floating
on a rectangular decal. Sky lantern glow and burner lights are artistic defaults.
