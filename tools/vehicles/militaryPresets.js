// Public-reference visual models. Dimensions describe the selected configuration,
// not an assertion about fleet status. Fine contours remain editable estimates.
import {AIRLINER_PRESETS} from "./airlinerPresets.js";

const B = "https://www.boeing.com/defense/";
const LM = "https://www.lockheedmartin.com/en-us/products/";
const UAC = "https://uacrussia.ru/en/aircraft/lineup/";
const AIRBUS = "https://www.airbus.com/en/products-services/";
const china = "https://eng.mod.gov.cn/xb/News_213114/Features/16241501.html";
const china20 = "https://eng.mod.gov.cn/2025xb/H_251589/F/16478359.html";
const iran = "https://iranpress.ir/content/14903/iran-army-unveils-yasin-jet-trainer";
const russianRotors = "https://rostec.ru/en/media/news/russian-helicopters-to-present-a-wide-range-of-military-rotorcraft-at-the-army-2021-forum/";
const museum = "https://www.rafmuseum.org.uk/london/things-to-see-and-do/on-display/";
const gray = {livery: "solid", bodyColor: "#7d8587", wingColor: "#7d8587", engineColor: "#6e7779", accentColor: "#596668", roughness: 0.7,
    windows: false, windowCount: 0, doors: false, winglet: 0, navLights: true};
const fighter = { ...gray, bodyStyle: "jet", noseProfile: "smooth", diameter: 1.65, bodyHeight: 0.85, noseLength: 29, tailLength: 22, tailRadius: 40,
    cockpitStyle: "canopy", cockpitPosition: 76, cockpitLength: 43, cockpitWidth: 60, canopyHeight: 0.48, canopyFrame: "front", cockpitPillar: 3,
    taper: 0.23, sweep: 40, dihedral: 0, wingPosition: 49, wingHeight: -0.12, thickness: 5, twist: 0,
    tailStyle: "conventional", tailSweep: 37, finSweep: 36, finCant: 0, engineMount: "integrated", engineCount: 1, engineType: "jet", intakeStyle: "side"};
const twin = {...fighter, diameter: 2.1, bodyHeight: 0.72, tailStyle: "twin", engineCount: 2, finCant: 12, cockpitWidth: 45};
const delta = {...fighter, tailStyle: "none", canards: true, sweep: 55, taper: 0.07, wingPosition: 52};
const trainer = {...fighter, cockpitPosition: 85, cockpitLength: 72, canopyFrame: "tandem", canopyHeight: 0.65, sweep: 24, taper: 0.4, intakeStyle: "side"};
const transport = {...gray, bodyStyle: "transport", diameter: 4, bodyHeight: 1.1, noseLength: 17, tailLength: 28,
    cockpitStyle: "transport", cockpitPosition: 60, cockpitLength: 30, cockpitWidth: 96, cockpitHeight: 0.9, cockpitPillar: 7,
    sweep: 20, taper: 0.35, dihedral: -2, wingPosition: 40, wingHeight: 0.75, thickness: 12, twist: -2, tailStyle: "t",
    tailSweep: 26, finSweep: 32, engineType: "jet", engineCount: 4, engineMount: "wing", engineSpacing: 31, engineOffset: 0.8,
    windowShape: "round", windowWidth: 0.35, windowHeight: 0.35, windowStart: 27, windowEnd: 70, windowLevel: 0.05};
const propTransport = {...transport, engineType: "turboprop", tailStyle: "conventional", sweep: 4, taper: 0.45, engineDiameter: 1.2,
    engineLength: 3.3, engineDrop: 0.15, propDiameter: 4.1, propBlades: 6, cockpitPanes: 6, cockpitEyebrows: true};
const helicopter = {...gray, bodyStyle: "helicopter", diameter: 2.4, bodyHeight: 1.05, noseLength: 21, tailLength: 25,
    cockpitStyle: "helicopter", cockpitPanes: 4, cockpitPosition: 65, cockpitLength: 37, cockpitWidth: 98, cockpitHeight: 1, cockpitPillar: 6,
    wings: false, span: 3, sweep: 0, wingHeight: -0.1, wingPosition: 40, taper: 0.75, dihedral: 0,
    tailStyle: "conventional", tailSweep: 12, finSweep: 28, tailPosition: 88,
    engineType: "jet", engineMount: "top", engineCount: 2, engineDiameter: 0.7, engineLength: 2,
    rotorLayout: "single", rotorPosition: 35, rotorHeight: 0.65, rotorBlades: 4,
    windows: true, windowCount: 3, windowStart: 25, windowEnd: 46, windowWidth: 0.65, windowHeight: 0.65, windowLevel: 0.2, windowShape: "square",
    gear: true, gearHeight: 0.6};
const attackHelicopter = {...helicopter, diameter: 1.35, bodyHeight: 1.6, cockpitStyle: "canopy", cockpitPosition: 85, cockpitLength: 95,
    cockpitWidth: 87, canopyHeight: 0.65, canopyFrame: "tandem", cockpitPillar: 6, windows: false, windowCount: 0,
    wings: true, span: 5, sensorTurret: true};
const drone = {...gray, bodyStyle: "glider", diameter: 0.9, bodyHeight: 1.15, noseLength: 19, tailLength: 29,
    cockpit: false, windows: false, sweep: 4, taper: 0.38, wingPosition: 40, wingHeight: 0.25, dihedral: 2, thickness: 12,
    tailStyle: "v", tailSweep: 18, engineType: "prop", engineCount: 1, engineMount: "pusher", engineDiameter: 0.6, engineLength: 1.1,
    propDiameter: 1.8, propBlades: 3, sensorTurret: true};
const wing = {...gray, bodyStyle: "flyingwing", diameter: 3, bodyHeight: 0.4, noseLength: 26, tailLength: 45, wings: true,
    wingPlanform: "flying", wingHeight: 0, thickness: 8, tailStyle: "tailless", engineType: "none", cockpit: false, sensorTurret: false};

const catalog = [];
function add(region, role, id, name, length, span, base, source, description, changes = {}, dimensions = "Reference dimensions") {
    const rotor = (changes.rotorLayout ?? base.rotorLayout ?? "none") !== "none";
    const p = {rootChord: length * 0.25, tailSpan: span * 0.40, tailChord: length * 0.13,
        finHeight: length * 0.16, finChord: length * 0.18, engineDiameter: length * 0.075, engineLength: length * 0.16,
        canardSpan: span * 0.44, ...(rotor ? {tailSpan: (changes.rotorDiameter ?? base.rotorDiameter ?? 16) * 0.25, tailChord: length * 0.06, finHeight: length * 0.09, finChord: length * 0.10} : {}), ...base, ...changes, length, span};
    // Keep swept tails inside the stated fuselage length. Other controls remain
    // independent; rotors and deployed gear can extend the overall envelope.
    const finSweep = Math.tan((p.finSweep ?? 36) * Math.PI / 180) * p.finHeight;
    const tailReach = Math.max(p.tailChord * 0.75,
        Math.tan((p.tailSweep ?? 32) * Math.PI / 180) * p.tailSpan / 2 + p.tailChord * 0.15);
    const reach = Math.max(finSweep + p.finChord * 0.05, tailReach + (p.tailStyle === "t" ? finSweep : 0));
    p.tailPosition = Math.min(p.tailPosition ?? 85, 100 * (1 - (reach + 0.15) / length));
    for (const key of Object.keys(p)) if (typeof p[key] === "number") p[key] = Math.round(p[key] * 10000) / 10000;
    const item = {id: `mil-${id}`, name, category: `${region} · ${role}`, region, role, military: true, parameters: p,
        reference: {length, wingspan: rotor ? p.rotorDiameter : span + 2 * (p.winglet ?? 0) * (p.wingletStyle === "raked" ? 1 : Math.tan((p.wingletCant ?? 0) * Math.PI / 180)), spanLabel: rotor ? "rotor diameter" : "span",
            lengthLabel: rotor ? "fuselage" : "length", quality: dimensions, source, description}};
    catalog.push(item); return item;
}
function derivative(region, role, id, name, parent, source, description, changes = {}, dimensions) {
    const original = catalog.find(item => item.id === `mil-${parent}`);
    return add(region, role, id, name, changes.length ?? original.parameters.length, changes.span ?? original.parameters.span, original.parameters, source, description, changes, dimensions ?? original.reference.quality);
}
function airliner(region, role, id, name, parent, source, description, changes = {}) {
    const original = AIRLINER_PRESETS.find(item => item.id === parent);
    return add(region, role, id, name, changes.length ?? original.reference.length, changes.span ?? original.parameters.span,
        {...original.parameters, ...gray, winglet: original.parameters.winglet}, source, description, changes);
}
const estimated = "Approximate dimensions · visual reference";

// United States: current and familiar Cold War families, including naval types.
add("US", "Fighter / attack", "f14", "F-14A Tomcat · wings forward", 19.1, 19.55, twin,
    "https://airandspace.si.edu/collection-objects/grumman-f-14dr-tomcat/nasm_A20040156000",
    "Measured airframe with a tandem canopy, raked box intakes, two engine trunks under a flat center body, wings forward, twin fins and ventral fins, in gray. Markings are approximate.",
    {airframe: "f14a", rootChord: 4.6, cockpitLength: 62, canopyFrame: "tandem", sweep: 20, finCant: 5, wingGlove: 7, nationalMarkings: true, bodyColor: "#a3adb1", wingColor: "#a3adb1", accentColor: "#5d676c", engineColor: "#5c5751", roughness: .65, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Fighter / attack", "f15c", "F-15C Eagle", 19.43, 13.05, twin, B + "fighters-and-bombers/f-15ex-eagle",
    "Measured round nose, raked square intakes, broad shoulders, upright twin fins and saw-tooth tailplanes, in two-tone gray.",
    {airframe: "f15c", rootChord: 5.5, tailChord: 2.522, finHeight: 3.104, finChord: 3.492, engineDiameter: 1.455, engineLength: 3.104, cockpitLength: 42, finCant: 0, nationalMarkings: true, bodyColor: "#939da1", wingColor: "#939da1", wingLowerColor: "#939da1", accentColor: "#7d878c", engineColor: "#4c4a48", roughness: 0.6, beaconLights: false}, "Three-view drawing and photographs · external shape");
derivative("US", "Fighter / attack", "f15e", "F-15E Strike Eagle", "f15c", B + "fighters-and-bombers/f-15ex-eagle",
    "Measured Eagle airframe with a long two-seat canopy and conformal fuel tanks along the intakes, in dark gray.",
    {airframe: "f15e", rootChord: 5.5, tailChord: 2.522, finHeight: 3.104, finChord: 3.492, engineDiameter: 1.455, engineLength: 3.104, cockpitLength: 67, canopyFrame: "tandem", finCant: 0, bodyColor: "#4d5255", wingColor: "#4d5255", wingLowerColor: "#4d5255", accentColor: "#43474a", engineColor: "#454341"});
derivative("US", "Fighter / attack", "f15ex", "F-15EX Eagle II", "f15e", B + "fighters-and-bombers/f-15ex-eagle", "Two-seat Strike Eagle shape with conformal fuel tanks, in the lighter gray of the Eagle II.",
    {airframe: "f15ex", rootChord: 5.5, tailChord: 2.522, finHeight: 3.104, finChord: 3.492, engineDiameter: 1.455, engineLength: 3.104, cockpitLength: 67, canopyFrame: "tandem", finCant: 0, bodyColor: "#5a6165", wingColor: "#5a6165", wingLowerColor: "#5a6165", accentColor: "#50565a"});
add("US", "Fighter / attack", "f16c", "F-16C Fighting Falcon", 15.03, 9.45, fighter, LM + "f-16.html",
    "Measured chin intake, bubble canopy, blended root extensions and two-tone gray paint. The span is across bare wingtip rails; wingtip missiles make it 9.96 m.",
    {airframe: "f16c", rootChord: 4.4, tailSpan: 3.984, tailChord: 1.9578, finHeight: 2.4096, finChord: 2.7108, engineDiameter: 1.1295, engineLength: 2.4096, canardSpan: 4.3824, cockpitWidth: 65, canopyFrame: "none", intakeStyle: "chin", wingGlove: 2.2, nationalMarkings: true, tipMissiles: true, bodyColor: "#929b9f", wingColor: "#69737a", wingLowerColor: "#929b9f", accentColor: "#7d868a", engineColor: "#4b4c4e", roughness: 0.6, beaconLights: false});
add("US", "Fighter / attack", "fa18c", "F/A-18C Hornet", 17.07, 11.43, twin, B + "fighters-and-bombers/fa-18-super-hornet-and-ea-18-growler",
    "Measured root extensions, D-shaped intakes, canted fins and two-tone gray paint. The span is across bare wingtip launchers; wingtip missiles add to it.",
    {airframe: "f18c", rootChord: 4.3, sweep: 26, finCant: 20, wingGlove: 5, tipMissiles: true, nationalMarkings: true, bodyColor: "#868f95", wingColor: "#868f95", wingLowerColor: "#a0a9ad", accentColor: "#98a0a4", engineColor: "#544d49", roughness: 0.62, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Fighter / attack", "fa18e", "F/A-18E Super Hornet", 18.31, 13.05, twin, B + "fighters-and-bombers/fa-18-super-hornet-and-ea-18-growler",
    "Measured large root extensions, slanted intakes, saw-tooth wing and canted fins. The span is across bare wingtip launchers; wingtip missiles make it 13.62 m.",
    {airframe: "f18e", rootChord: 5, tailSpan: 5.448, canardSpan: 5.9928, sweep: 28, finCant: 20, wingGlove: 5.8, tipMissiles: true, nationalMarkings: true, bodyColor: "#868f95", wingColor: "#868f95", wingLowerColor: "#a0a9ad", accentColor: "#98a0a4", engineColor: "#544d49", roughness: 0.62, beaconLights: false}, "Side profile, plan view and photographs · external shape");
derivative("US", "Fighter / attack", "ea18g", "EA-18G Growler · electronic warfare", "fa18e", B + "fighters-and-bombers/fa-18-super-hornet-and-ea-18-growler",
    "Two-seat Super Hornet airframe with receiver pods on the wingtips. The jamming pods below the wings are omitted.", {airframe: "ea18g", rootChord: 5, tailSpan: 5.448, canardSpan: 5.9928, cockpitLength: 66, canopyFrame: "tandem", sweep: 28, finCant: 20, wingGlove: 5.8, tipMissiles: false, span: 13.62});
add("US", "Fighter / attack", "f22", "F-22A Raptor", 18.90, 13.56, twin, LM + "f-22.html",
    "Measured stealth airframe with a gold-tinted one-piece canopy, leaning intakes, canted fins, large tailplanes and two flat nozzles, in two-tone gray.",
    {airframe: "f22a", rootChord: 7.4, diameter: 2.8, bodyHeight: 0.53, cockpitWidth: 38, canopyFrame: "none", taper: 0.2, sweep: 42, finCant: 28, nationalMarkings: true, bodyColor: "#8a9498", wingColor: "#8a9498", wingLowerColor: "#8a9498", accentColor: "#747f84", engineColor: "#5a5a57", roughness: .55, beaconLights: false}, "Three-view drawing and photographs · external shape");
const f35 = "https://www.lockheedmartin.com/f35/mediakit.html";
add("US", "Fighter / attack", "f35a", "F-35A Lightning II", 15.67, 10.67, {...twin, engineCount: 1}, f35,
    "Measured hull with raked diverterless intakes, canted fins, serrated exhaust and light edge tape. The gun fairing is on the port side only.",
    {airframe: "f35a", tailChord: 2.041, finHeight: 2.512, finChord: 2.826, engineLength: 2.512, canardSpan: 4.708, tailPosition: 80.6316, nationalMarkings: true, canopyFrame: "none", diameter: 2.5, bodyHeight: 0.68, cockpitWidth: 45, rootChord: 5.7, sweep: 35, finCant: 25, tailSpan: 6.86, engineDiameter: 1.25,
        bodyColor: "#7a7d7d", wingColor: "#7a7d7d", wingLowerColor: "#7a7d7d", accentColor: "#858887", engineColor: "#4a4d55", roughness: 0.5, beaconLights: false}, "Three-view drawing and photographs · external shape");
derivative("US", "Fighter / attack", "f35b", "F-35B Lightning II", "f35a", f35,
    "Measured F-35 hull with the broad lift-fan hump and shorter canopy of the short take-off version, without the internal gun. The lift-fan doors are closed.",
    {airframe: "f35b", tailChord: 2.028, finHeight: 2.496, finChord: 2.808, engineLength: 2.496, canardSpan: 4.708, tailPosition: 80.5199, length: 15.6});
derivative("US", "Fighter / attack", "f35c", "F-35C Lightning II", "f35a", f35,
    "Measured F-35 hull with the larger folding wing, tailplane and fins of the carrier version, a hook fairing and twin nose wheels. Wings unfolded.",
    {airframe: "f35c", tailChord: 2.041, finHeight: 2.512, finChord: 2.826, engineLength: 2.512, canardSpan: 5.764, tailPosition: 77.8478, length: 15.7, span: 13.1, tailSpan: 8.02});
add("US", "Fighter / attack", "a10", "A-10C Thunderbolt II", 16.256, 17.526, fighter, "https://museumofaviation.org/portfolio/a-10a-thunderbolt-ii/",
    "Measured airframe with a framed canopy, nose gun, high rear engines, main wheels that stand out of their pods, twin fins and pylons, in two grays. Markings are approximate.", {
        airframe:"a10c", nationalMarkings:true, thunderboltDetails:true, wheelBulges:true, diameter:1.38, bodyHeight:1.29, noseLength:22, tailRadius:0,
        cockpitLength:91, cockpitPosition:89, canopyHeight:.684, cockpitWidth:59, cockpitPillar:5,
        rootChord:3.05, taper:.71, sweep:5.2, dihedral:5.5, wingPosition:47, wingHeight:-.604, thickness:16.7, wingPanels:true,
        tailStyle:"twin", tailSpan:5.686, tailPosition:89.6, tailChord:1.94, tailSweep:0, tailDihedral:0, tailTaper:1,
        finHeight:3.008, finChord:2.18, finTaper:.61, finSpacing:100, finSweep:8, finCant:0,
        engineMount:"rear", engineCount:2, intakeStyle:"none", rearEngineRise:.578,
        engineDiameter:1.542, engineOffset:1.31, engineLength:3.39, engineSpacing:16.3, beaconLights:false, strobeLights:false,
    });
add("US", "Fighter / attack", "f4", "F-4E Phantom II", 19.2, 11.71, {...fighter, engineCount: 2},
    "https://airandspace.si.edu/collection-objects/mcdonnell-f-4s-phantom-ii/nasm_A19890038000",
    "Measured fighter with a tandem canopy, nose gun fairing, splitter-plate intakes, upturned outer wings, drooping tailplanes and two exhausts under the tail, in tan and green camouflage.",
    {airframe: "f4e", rootChord: 5.5, diameter: 1.9, cockpitLength: 63, canopyFrame: "tandem", sweep: 45, nationalMarkings: true, bodyColor: "#a68c67", wingColor: "#a68c67", wingLowerColor: "#b4b6b2", accentColor: "#2f3231", engineColor: "#5c5751", roughness: .7, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Fighter / attack", "f5e", "F-5E Tiger II", 14.45, 8.13, {...fighter, engineCount: 2},
    "https://www.northropgrumman.com/what-we-do/aircraft/f5-tiger", "Measured narrow-waisted airframe with half-round intakes, small wings with a root extension, and wingtip launchers. Gray splinter paint of an aggressor squadron.",
    {airframe: "f5e", rootChord: 3.3, tailChord: 1.9084, finHeight: 2.3488, finChord: 2.6424, engineDiameter: 0.55, engineLength: 2.3488, diameter: 1.2, canopyHeight: 0.65, sweep: 32, nationalMarkings: true, tipMissiles: true, bodyColor: "#a9b0b0", wingColor: "#a9b0b0", wingLowerColor: "#a9b0b0", accentColor: "#24282b", engineColor: "#5c5854", roughness: .55});
add("US", "Bomber", "b1b", "B-1B Lancer · wings forward", 44.5, 41.8, {...transport, bodyStyle: "jet"}, B + "fighters-and-bombers/b-1-lancer",
    "Measured blended bomber with its wings forward, a stepped cockpit, nose vanes, paired engine housings and a mid-fin tailplane, in dark gray.",
    {airframe: "b1b", rootChord: 7, engineDiameter: 1.5, engineLength: 5, diameter: 3.1, noseLength: 27, cockpitStyle: "airliner4", cockpitPosition: 68, cockpitLength: 18, cockpitWidth: 80, cockpitHeight: 0.8, wingPosition: 47, wingHeight: -0.15, tailStyle: "conventional", engineMount: "paired", wingGlove: 11, tailPosition: 85, nationalMarkings: true, bodyColor: "#4a5054", wingColor: "#4a5054", wingLowerColor: "#4a5054", accentColor: "#3f4549", engineColor: "#4b4844", roughness: .6}, "Three-view drawing and photographs · external shape");
add("US", "Bomber", "b2", "B-2A Spirit", 21.03, 52.43, wing, "https://www.northropgrumman.com/what-we-do/aircraft/b-2-stealth-bomber/technical-details",
    "Measured flying wing with a saw-tooth rear edge, a blended cockpit hump, two engine humps with top intakes and exhaust troughs, in dark gray.",
    {airframe: "b2a", diameter: 4.6, bodyHeight: 0.45, cockpit: true, cockpitStyle: "airliner4", noseProfile: "airliner", cockpitLength: 26, cockpitWidth: 88, nationalMarkings: true, bodyColor: "#51585c", wingColor: "#51585c", wingLowerColor: "#51585c", accentColor: "#454b4f", engineColor: "#4b4844", roughness: .65}, "Three-view drawing and photographs · external shape");
add("US", "Bomber", "b52h", "B-52H Stratofortress", 48.6, 56.4, transport, B + "fighters-and-bombers/b-52",
    "Measured slab-sided bomber with a long swept wing, eight engines in twin pods, wing tanks, chin sensors, outrigger wheels and a tall fin, in dark gray.",
    {airframe: "b52h", rootChord: 10, engineDiameter: 1.25, engineLength: 4.1, diameter: 3.7, cockpitHeight: 0.8, sweep: 35, dihedral: -3, tailStyle: "conventional", engineMount: "paired", engineSpacing: 32, tailPosition: 85, engineCount: 8, nationalMarkings: true, bodyColor: "#555c60", wingColor: "#555c60", wingLowerColor: "#555c60", accentColor: "#4a5054", engineColor: "#4b4844", roughness: .65}, "Three-view drawing and photographs · external shape");
add("US", "Transport", "c130h", "C-130H Hercules", 29.79, 40.41, propTransport, LM + "c130.html",
    "Measured round cabin with many-paned flight deck, black or gray radome, wheel fairings, upswept ramp, wing fuel tanks and square-tipped four-blade propellers.",
    {airframe: "c130h", rootChord: 5, windows: true, windowCount: 5, nationalMarkings: true, bodyColor: "#8b9398", wingColor: "#8b9398", wingLowerColor: "#8b9398", accentColor: "#70787d", engineColor: "#4a4846", roughness: 0.62, beaconLights: false}, "Three-view drawing and photographs · external shape");
derivative("US", "Transport", "c130j30", "C-130J-30 Super Hercules", "c130h", LM + "c130.html",
    "Measured Hercules airframe with two fuselage plugs, curved six-blade propellers and no wing tanks.",
    {airframe: "c130j30", rootChord: 5.2, tailSpan: 16.152, tailChord: 4.4681, finHeight: 5.4992, finChord: 6.1866, canardSpan: 17.7672, windows: true, windowCount: 6, tailPosition: 85, length: 34.36, bodyColor: "#7f878c", wingColor: "#7f878c", wingLowerColor: "#7f878c", accentColor: "#6a7277"});
add("US", "Transport", "c17", "C-17A Globemaster III", 53.04, 51.75, transport, B + "tankers-and-transports/c-17-globemaster",
    "Measured airlifter with a framed flight deck, high swept wing with winglets, four turbofans, wide gear fairings, a swept-up tail and a T-tail, in gray.",
    {airframe: "c17", rootChord: 11, tailSpan: 20.72, tailChord: 6.89, finHeight: 8.48, finChord: 9.54, engineDiameter: 2.3, engineLength: 4.5, canardSpan: 22.792, diameter: 6.9, bodyHeight: 0.95, cockpitHeight: 0.72, cockpitPanes: 4, wingletCant: 0, tailPosition: 78.2353, engineCount: 4, winglet: 0, nationalMarkings: true, bodyColor: "#8b9397", wingColor: "#8b9397", wingLowerColor: "#8b9397", accentColor: "#838b8f", engineColor: "#4b4a47", roughness: .6}, "Three-view drawing and photographs · external shape");
add("US", "Transport", "c5m", "C-5M Super Galaxy", 75.31, 67.89, transport, LM + "c-5.html",
    "Measured airlifter with a high cockpit above a hinged nose, long gear fairings, four large turbofans, anhedral wing and a T-tail with a bullet fairing, in gray.",
    {airframe: "c5m", rootChord: 12.8, engineDiameter: 2.7, engineLength: 5.3, diameter: 6.7, cockpitPosition: 80, cockpitHeight: 0.8, engineCount: 4, nationalMarkings: true, bodyColor: "#8b9397", wingColor: "#8b9397", wingLowerColor: "#8b9397", accentColor: "#838b8f", engineColor: "#4b4a47", roughness: .6}, "Three-view drawing and photographs · external shape");
add("US", "Tanker", "kc135", "KC-135R Stratotanker", 41.53, 39.88, transport, "https://www.boeing.com/content/dam/boeing/boeingdotcom/history/pdf/Boeing_Products.pdf",
    "Measured tanker with a blank cabin, framed flight deck, four large engine pods, a boom operator pod, a refueling boom and a tall fin with a probe, in gray. Markings are approximate.",
    {airframe: "kc135r", rootChord: 8, engineDiameter: 1.8, engineLength: 3.4, diameter: 3.66, cockpitStyle: "airliner", sweep: 35, wingHeight: -0.5, tailStyle: "conventional", refuelBoom: true, tailPosition: 85, nationalMarkings: true, engineCount: 4, bodyColor: "#8d979b", wingColor: "#8d979b", accentColor: "#4f595e", engineColor: "#6a6660", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
airliner("US", "Tanker", "kc46", "KC-46A Pegasus", "767-200er", B + "tankers-and-transports/kc-46-pegasus",
    "Tanker on the 767 with a blank cabin, a refueling boom, hose pods under the wings and two large engines, in gray. The outline is an estimate from photographs and published sizes.",
    {airframe: "kc46a", refuelBoom: true, length: 50.5, span: 47.57, nationalMarkings: true, engineCount: 2, bodyColor: "#8d979b", wingColor: "#8d979b", accentColor: "#7d878b", engineColor: "#6a6660", roughness: .55, strobeLights: false});
add("US", "Patrol / AEW / reconnaissance", "e3", "E-3 Sentry", 46.61, 44.42, transport, B + "patrol-early-warning-and-battle-management",
    "Measured 707 airframe with a rotating radar dome on two struts, side antenna fairings and four slim engine pods, in light gray. Markings are approximate.",
    {airframe: "e3", rootChord: 8.9, engineDiameter: 1.35, diameter: 3.76, cockpitStyle: "airliner", sweep: 35, wingHeight: -0.5, tailStyle: "conventional", radarStyle: "disc", radarSize: 9.1, tailPosition: 85, nationalMarkings: true, engineCount: 4, bodyColor: "#a3adb1", wingColor: "#a3adb1", accentColor: "#5d676c", engineColor: "#6a6660", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
airliner("US", "Patrol / AEW / reconnaissance", "e7", "E-7 Wedgetail", "737-700", B + "patrol-early-warning-and-battle-management/e-7-aewc",
    "Radar aircraft on the 737-700 with a tall radar base under a wide flat cap, ventral fins and wingtip pods, in gray. The outline is an estimate from photographs and published sizes.",
    {airframe: "e7a", winglet: 0, radarStyle: "beam", radarSize: 10.8, length: 33.6, span: 35.8, nationalMarkings: true, engineCount: 2, bodyColor: "#a3adb1", wingColor: "#a3adb1", accentColor: "#8d979b", engineColor: "#6a6660", roughness: .55, strobeLights: false});
add("US", "Patrol / AEW / reconnaissance", "e2d", "E-2D Advanced Hawkeye", 17.6, 24.56, propTransport,
    "https://www.northropgrumman.com/what-we-do/aircraft/e-2d-advanced-hawkeye",
    "Measured radar aircraft with a rotating dome on a pylon and struts, deep turboprop nacelles, eight-blade propellers and a tail with four fins, in gray. Markings are approximate.",
    {airframe: "e2d", rootChord: 3.5, tailSpan: 7.5, finHeight: 2.1, diameter: 2.2, tailStyle: "quad", engineCount: 2, radarStyle: "disc", radarSize: 7.3, finCant: 0, tailPosition: 85, nationalMarkings: true, engineType: "turboprop", bodyColor: "#a3adb1", wingColor: "#a3adb1", accentColor: "#4c565b", engineColor: "#4d4b47", roughness: .65, strobeLights: false}, "Three-view drawing and photographs · external shape");
airliner("US", "Patrol / AEW / reconnaissance", "p8", "P-8A Poseidon", "737", B + "patrol-early-warning-and-battle-management/p-8-poseidon",
    "Patrol aircraft on the 737-800 with raked wingtips, large observation windows, a sensor turret, a rear weapon bay and wing pylons, in gray. The outline is an estimate from photographs and published sizes.",
    {airframe: "p8a", canardSpan: 15.092, windowWidth: 0.45, windowHeight: 0.55, windows: true, winglet: 1.67, wingletStyle: "raked", windowCount: 3, length: 39.47, span: 37.64, nationalMarkings: true, engineCount: 2, bodyColor: "#a3adb1", wingColor: "#a3adb1", accentColor: "#8d979b", engineColor: "#6a6660", roughness: .55, strobeLights: false});
add("US", "Patrol / AEW / reconnaissance", "p3", "P-3C Orion", 35.61, 30.37, propTransport, LM + "p-3.html",
    "Patrol aircraft with four long nacelles over a low wing, sensor turret, round windows, dorsal fin and a magnetic sensor boom, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "p3c", rootChord: 4.5, windows: true, windowCount: 5, diameter: 3.4, wingHeight: -0.35, nationalMarkings: true, engineType: "turboprop", engineCount: 4, bodyColor: "#a9b2b5", wingColor: "#a9b2b5", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false}, "Side photographs · external shape");
add("US", "Patrol / AEW / reconnaissance", "u2", "U-2S Dragon Lady", 19.2, 31.39, fighter, LM + "u2-dragon-lady.html",
    "Measured long-span airframe with side intakes, wing pods, a small framed canopy, bicycle wheels and outrigger wheels, in flat black.",
    {airframe: "u2s", rootChord: 3.2, engineDiameter: 1.2, diameter: 1.6, cockpitLength: 34, taper: 0.3, sweep: 3, wingPosition: 38, nationalMarkings: true, bodyColor: "#1b1e20", wingColor: "#1b1e20", accentColor: "#141617", engineColor: "#3f3d39", roughness: .85, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Trainer", "t38", "T-38C Talon", 14.14, 7.7, trainer, "https://www.northropgrumman.com/what-we-do/air/t-38-talon",
    "Measured slim airframe with two canopies, round-lipped intakes, thin wings and a bare metal tail, in dark gray.",
    {airframe: "t38c", rootChord: 3.1, engineDiameter: 0.55, diameter: 1.1, sweep: 28, engineCount: 2, nationalMarkings: true, bodyColor: "#474f55", wingColor: "#474f55", wingLowerColor: "#474f55", accentColor: "#3b4247", engineColor: "#2a2928", roughness: .5});
add("US", "Trainer", "t6", "T-6A Texan II", 10.16, 10.19, trainer, "https://defense.txtav.com/en/t-6c",
    "Measured trainer airframe with a tandem canopy, chin intake, side exhaust stacks and a four-blade propeller, in the white, navy and red of US Air Force training.",
    {airframe: "t6a", rootChord: 1.9, engineDiameter: 0.7, engineLength: 0.8, noseLength: 32, tailRadius: 0, sweep: 3, nationalMarkings: true, bodyColor: "#e8e8e3", wingColor: "#e8e8e3", wingLowerColor: "#e8e8e3", accentColor: "#16243f", engineColor: "#5a5750", roughness: .4, beaconLights: false, engineType: "turboprop", engineMount: "nose", intakeStyle: "none"}, "Three-view drawing and photographs · external shape");
add("US", "Helicopter / tiltrotor", "uh60", "UH-60M Black Hawk", 15.27, 3, helicopter, LM + "sikorsky-black-hawk-helicopter.html",
    "Measured cabin, engine nacelles, canted tail rotor and swept blade tips. Fuselage length excludes rotor sweep.",
    {airframe: "uh60m", nationalMarkings: true, rotorDiameter: 16.36, rotorBlades: 4, bodyColor: "#43483e", wingColor: "#43483e", accentColor: "#2c2f2c", engineColor: "#3b3d38", roughness: 0.8, strobeLights: false});
derivative("US", "Helicopter / tiltrotor", "mh60r", "MH-60R Seahawk", "uh60", LM + "sikorsky-mh-60-seahawk-helicopters.html", "Naval H-60 with a sensor nose, a search radar under the cockpit, a sonobuoy launcher and a forward tail wheel.",
    {airframe: "mh60r", sensorTurret: true, bodyColor: "#8f9699", wingColor: "#8f9699", accentColor: "#3c4143", engineColor: "#5b6163"});
add("US", "Helicopter / tiltrotor", "ah64", "AH-64E Apache", 15.06, 5.23, attackHelicopter, B + "military-rotorcraft/ah-64-apache",
    "Measured slab-sided hull with a tandem flat-pane cockpit, side equipment bays, nose sights, mast radar, stub wings with rockets and missiles, and a scissor tail rotor. Fuselage length excludes rotor sweep.",
    {airframe: "ah64e", rootChord: 1.2, tailChord: 0.8808, finHeight: 1.3212, finChord: 1.468, engineDiameter: 0.8, nationalMarkings: true, rotorDiameter: 14.63, rotorBlades: 4, bodyColor: "#4b4a3d", wingColor: "#4b4a3d", accentColor: "#2b2c28", engineColor: "#3b3a34", roughness: 0.8, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Helicopter / tiltrotor", "ch47", "CH-47F Chinook", 15.54, 3.78, {...helicopter, bodyStyle: "transport"}, B + "military-rotorcraft/h-47-chinook",
    "Measured box cabin with side fuel tanks, framed nose glazing, round portholes, engine pods with intake screens and tandem three-blade rotors that turn in opposite directions. Fuselage length excludes rotor sweep.",
    {airframe: "ch47f", rootChord: 3.865, tailSpan: 4.575, tailChord: 0.9276, finHeight: 1.3914, finChord: 1.546, canardSpan: 1.32, windowCount: 6, diameter: 3.2, tailLength: 19, windowEnd: 77, windowShape: "round", nationalMarkings: true, rotorLayout: "tandem", rotorDiameter: 18.29, rotorBlades: 3, tailStyle: "tailless", bodyColor: "#6f6c53", wingColor: "#6f6c53", accentColor: "#2b2b27", engineColor: "#5b5543", roughness: 0.8, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Helicopter / tiltrotor", "ch53k", "CH-53K King Stallion", 22.3, 3, helicopter, LM + "sikorsky-ch-53k-helicopter.html",
    "Measured large cabin with barrel intake filters, side fairings, a center engine intake, loading ramp, canted fin, gull tailplane, refueling probe and a seven-blade rotor, in gray. Fuselage length excludes rotor sweep.",
    {airframe: "ch53k", engineDiameter: 1.1, windowCount: 5, diameter: 4.1, engineCount: 3, nationalMarkings: true, rotorDiameter: 24.08, rotorBlades: 7, bodyColor: "#7f8b90", wingColor: "#7f8b90", accentColor: "#3a4145", engineColor: "#4b5054", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Helicopter / tiltrotor", "ah1z", "AH-1Z Viper", 14.12, 3.28, attackHelicopter, "https://www.bellflight.com/products/h1",
    "Measured narrow hull with a tandem cockpit, nose sight, chin gun, flared rotor pylon, side engines, stub wings with stores, and landing skids. Fuselage length excludes rotor sweep.",
    {airframe: "ah1z", rootChord: 0.8, tailChord: 0.8166, finHeight: 1.2249, finChord: 1.361, diameter: 1.1, nationalMarkings: true, gearStyle: "skids", rotorDiameter: 14.63, rotorBlades: 4, bodyColor: "#7f8b90", wingColor: "#7f8b90", accentColor: "#3a4145", engineColor: "#4b5054", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Helicopter / tiltrotor", "uh1y", "UH-1Y Venom", 13.98, 3, helicopter, "https://www.bellflight.com/products/h1",
    "Measured cabin with framed windshields, chin windows, sensor turret, flared rotor pylon, side engines and landing skids. Fuselage length excludes rotor sweep.",
    {airframe: "uh1y", rootChord: 3.4075, tailSpan: 3.6575, tailChord: 0.8178, finHeight: 1.2267, finChord: 1.363, windowCount: 2, noseLength: 19, nationalMarkings: true, gearStyle: "skids", rotorDiameter: 14.88, rotorBlades: 4, bodyColor: "#7f8b90", wingColor: "#7f8b90", accentColor: "#3a4145", engineColor: "#4b5054", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("US", "Helicopter / tiltrotor", "v22", "V-22 Osprey", 17.48, 13.97, transport, B + "military-rotorcraft/v-22-osprey",
    "Measured transport with side sponsons, a high wing, an H-shaped tail and two pods with three-blade rotors. The pods tilt between hover and forward flight. Markings are approximate.",
    {airframe: "v22", rootChord: 2.8, tailSpan: 5.6, finHeight: 2.1, engineDiameter: 1.25, engineLength: 3.2, diameter: 2.8, sweep: 0, tailStyle: "twin", engineType: "none", finCant: 0, nationalMarkings: true, rotorLayout: "tiltrotor", rotorDiameter: 11.61, rotorBlades: 3, rotorTilt: 0, bodyColor: "#8d979b", wingColor: "#8d979b", accentColor: "#3a4145", engineColor: "#4b5054", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");
// NASA SP-2009-4544, p. 12. The drawing gives overall dimensions and chords.
// Remaining contours and lamp positions are visual estimates for a clean airframe.
add("US", "Drone", "mq9", "MQ-9A Reaper · clean", 10.9728, 20.1168, drone,
    "https://www.nasa.gov/wp-content/uploads/2023/03/sp-4544.pdf#page=23",
    "Raised forebody, tapered wings, Y-tail and three-blade pusher propeller, measured on a side photograph and on NASA’s published wing and tail of the civil Ikhana. Markings are approximate.",
    {airframe: "mq9a", nationalMarkings: true, bodyStyle: "pusher", pusherDetails:true, diameter: 1.24, bodyHeight: .89, noseLength: 29, tailLength: 30,
        wingletStyle:"fence",winglet:.255,wingletCant:0,
        rootChord: 1.6561, taper: .4417, sweep: 2.65, wingPosition: 48.1, wingHeight: .06, dihedral: 0, twist: -.8,
        tailStyle: "y", tailTaper: .52, tailSpan: 6.76, tailChord: 1.38, tailPosition: 77.8, tailSweep: 11.1, tailDihedral: 27.3,
        finHeight: 1.42, finChord: 1.32, finSweep: 22, engineType: "turboprop", engineDiameter: .72, engineLength: 1.92,
        propDiameter: 2.84, gearHeight: 1.185, gearTrack:3.6, tireScale:124, gearWheelbase:3.48, wingPanels:true,
        bodyColor: "#b5bbc1", wingColor: "#aeb5bd", wingLowerColor: "#939da6", engineColor: "#a0a8b0", accentColor:"#526172"});
add("US", "Drone", "rq4", "RQ-4B Global Hawk", 14.5, 39.9, drone, "https://www.northropgrumman.com/what-we-do/air/global-hawk",
    "High-altitude drone with a bulbous nose, a long narrow wing, an engine above the rear hull and a V-tail, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "rq4b", rootChord: 2.6, engineDiameter: 0.95, engineLength: 2.8, diameter: 1.8, noseLength: 14, sweep: 8, engineType: "jet", engineMount: "top", sensorTurret: false, nationalMarkings: true, engineCount: 1, bodyColor: "#7f8b91", wingColor: "#7f8b91", accentColor: "#4c565b", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Side photographs · external shape");

// European designs, including shared multinational programmes.
add("Europe", "Fighter / attack", "typhoon", "Eurofighter Typhoon", 15.96, 10.95, {...delta, engineCount: 2}, "https://world.eurofighter.com/the-aircraft/performance",
    "Measured airframe with a curved chin intake, nose canards, large delta wing, wingtip pods, a fin-root scoop and two engines, in gray.",
    {airframe: "typhoon", rootChord: 7, engineDiameter: 0.85, canardSpan: 5.4, diameter: 1.7, intakeStyle: "chin", nationalMarkings: true, bodyColor: "#8e989c", wingColor: "#8e989c", wingLowerColor: "#8e989c", accentColor: "#818b8f", engineColor: "#5c5751", roughness: .6, engineCount: 2, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Fighter / attack", "rafalec", "Dassault Rafale C", 15.27, 10.84, {...delta, engineCount: 2},
    "https://www.dassault-aviation.com/en/defense/rafale/specifications-and-performance-data/",
    "Measured blended airframe with a single-seat canopy, close canards, intakes under the shoulders, refueling probe, fin-tip pod and two engines, in gray.",
    {airframe: "rafalec", rootChord: 7.6, tailSpan: 4.36, tailChord: 1.989, finHeight: 2.448, finChord: 2.754, engineDiameter: 0.8, engineLength: 2.448, canardSpan: 5.1, diameter: 1.8, nationalMarkings: true, bodyColor: "#7e888d", wingColor: "#7e888d", wingLowerColor: "#7e888d", accentColor: "#5b6367", engineColor: "#5c5751", roughness: .6, engineCount: 2, beaconLights: false}, "Three-view drawing and photographs · external shape");
derivative("Europe", "Fighter / attack", "rafaleb", "Dassault Rafale B", "rafalec", "https://dassault-aviation.publispeak.com/2023-annual-report/doc/article/44/",
    "Measured two-seat Rafale with a long tandem canopy and a center frame.", {airframe: "rafaleb", rootChord: 7.6, tailSpan: 4.36, tailChord: 1.989, finHeight: 2.448, finChord: 2.754, engineDiameter: 0.8, engineLength: 2.448, canardSpan: 5.1, diameter: 1.8, cockpitLength: 68, canopyFrame: "tandem"});
add("Europe", "Fighter / attack", "mirage2000", "Mirage 2000-5", 14.3, 9.1, {...delta, canards: false},
    "https://dassault-aviation.publispeak.com/2023-annual-report/doc/article/44/",
    "Measured airframe with half-cone side intakes, framed canopy, low delta wing, filleted fin and one exhaust, in two-tone blue-gray camouflage.",
    {airframe: "mirage2000", rootChord: 7.5, diameter: 1.5, sweep: 58, canards: false, nationalMarkings: true, bodyColor: "#a3afb6", wingColor: "#a3afb6", wingLowerColor: "#aab4ba", accentColor: "#40484d", engineColor: "#5c5751", roughness: .6, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Fighter / attack", "gripenc", "Saab Gripen C", 14.1, 8.4, delta, "https://www.saab.com/products/gripen-c-series",
    "Measured canard delta with box intakes, saw-tooth wing, wingtip rails, fin sensor pod and one exhaust, in gray. Markings are approximate.",
    {airframe: "gripenc", rootChord: 5.6, canardSpan: 4.4, diameter: 1.4, nationalMarkings: true, bodyColor: "#8f9a9f", wingColor: "#8f9a9f", accentColor: "#59646a", engineColor: "#5c5751", roughness: .72, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Fighter / attack", "gripene", "Saab Gripen E", 15.2, 8.6, delta, "https://www.saab.com/products/gripen-e-series",
    "Measured Gripen C airframe at the published size of the E, with wider wing roots that hold the main wheels and a search sensor ahead of the windshield. The changes are estimates from photographs.",
    {airframe: "gripene", rootChord: 6.2, canardSpan: 4.5, diameter: 1.6, nationalMarkings: true, bodyColor: "#8f9a9f", wingColor: "#8f9a9f", accentColor: "#59646a", engineColor: "#5c5751", roughness: .72, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Fighter / attack", "tornado", "Panavia Tornado IDS · wings forward", 16.72, 13.91, {...trainer, engineCount: 2},
    "https://www.panavia.de/aircraft/",
    "Measured two-seat airframe with raked box intakes, wing gloves, wings in the forward position, a tall fin with sensor pods, and two exhausts, in gray. Markings are approximate.",
    {airframe: "tornado", rootChord: 4.2, finHeight: 3.5, engineDiameter: 0.85, diameter: 1.8, sweep: 25, wingGlove: 4.5, tailPosition: 82.9941, nationalMarkings: true, bodyColor: "#838e94", wingColor: "#838e94", accentColor: "#4c565b", engineColor: "#5c5751", roughness: .72, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Fighter / attack", "harrier", "Harrier GR9", 14.12, 9.25, fighter, "https://www.rafmuseum.org.uk/harrier-gr7/",
    "Measured airframe with a raised canopy, large round-lipped intakes, four turning nozzles, belly strakes, a drooping wing with outrigger wheels, and a drooping tailplane, in gray. Markings are approximate.",
    {airframe: "harrier", rootChord: 3.8, diameter: 1.8, tailRadius: 0, canopyHeight: 0.8, sweep: 34, dihedral: -8, wingHeight: 0.7, engineMount: "vectored", tailDihedral: -12, nationalMarkings: true, bodyColor: "#7d888e", wingColor: "#7d888e", accentColor: "#4c565b", engineColor: "#5c5751", roughness: .72, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Fighter / attack", "jaguar", "SEPECAT Jaguar GR1", 16.83, 8.69, {...fighter, engineCount: 2},
    "https://www.rafmuseum.org.uk/blog/jaguar-the-accidental-cold-war-warrior/",
    "Measured airframe with a framed canopy, box intakes, a high swept wing, two exhausts under the tail boom, fin sensor and ventral fins, in gray and green camouflage. The pattern and the markings are approximate.",
    {airframe: "jaguar", rootChord: 3.7, engineDiameter: 0.65, diameter: 1.45, dihedral: -3, wingHeight: 0.55, nationalMarkings: true, bodyColor: "#747d82", wingColor: "#747d82", accentColor: "#33393a", engineColor: "#5c5751", roughness: .72, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Transport", "a400m", "Airbus A400M Atlas", 45.1, 42.4, {...propTransport, tailStyle: "t"}, AIRBUS + "defence/military-aircraft/a400m",
    "Transport with a wide round hull, high swept wing, four turboprops with eight-blade propellers, large gear fairings, T-tail and a refueling probe, measured on a side drawing, in gray. Widths and markings are approximate.",
    {airframe: "a400m", rootChord: 9.5, engineDiameter: 1.6, engineLength: 4.7, diameter: 5.64, sweep: 15, cockpitPanes: 4, cockpitEyebrows: false, nationalMarkings: true, engineType: "turboprop", engineCount: 4, bodyColor: "#8a959a", wingColor: "#8a959a", accentColor: "#33393c", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Transport", "c295", "Airbus C295", 24.46, 25.81, {...propTransport, engineCount: 2}, AIRBUS + "defence/military-aircraft/c295",
    "Measured high-wing transport with a framed flight deck, cabin windows, gear fairings, long turboprop nacelles, six-blade propellers and a swept-up tail with a long fin fillet, in gray.",
    {airframe: "c295", rootChord: 3.3, tailChord: 3.185, finHeight: 3.4, finChord: 4.41, engineDiameter: 0.95, windows: true, windowCount: 6, diameter: 2.7, sweep: 2, nationalMarkings: true, engineType: "turboprop", bodyColor: "#8f999d", wingColor: "#8f999d", wingLowerColor: "#8f999d", accentColor: "#22272a", engineColor: "#4d4b47", roughness: .6}, "Three-view drawing and photographs · external shape");
add("Europe", "Transport", "c27j", "Leonardo C-27J Spartan", 22.7, 28.7, {...propTransport, engineCount: 2},
    "https://aircraft.leonardo.com/products/c-27j-spartan-next-generation",
    "Transport with a deep round hull, large flight-deck panes, two nacelles with six-blade propellers, gear fairings and a tall fin, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "c27j", rootChord: 4.2, windows: true, windowCount: 4, diameter: 3.33, nationalMarkings: true, engineType: "turboprop", engineCount: 2, bodyColor: "#89948f", wingColor: "#89948f", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false}, "Side photographs · external shape");
airliner("Europe", "Tanker", "a330mrtt", "Airbus A330 MRTT", "a330-200", AIRBUS + "defence/military-aircraft/a330-mrtt",
    "Tanker on the A330 with passenger windows, winglets, hose pods and a refueling boom, in gray. The outline is an estimate from photographs and published sizes.",
    {airframe: "a330mrtt", canardSpan: 25.6498, windows: true, windowCount: 65, refuelBoom: true, length: 58.82, span: 60.3, nationalMarkings: true, engineCount: 2, bodyColor: "#9da7ab", wingColor: "#9da7ab", accentColor: "#8d979b", engineColor: "#6a6660", roughness: .55, strobeLights: false});
add("Europe", "Patrol / AEW / reconnaissance", "atlantic2", "Dassault Atlantique 2", 31.7, 37.5, {...propTransport, engineCount: 2},
    "https://dassault-aviation.publispeak.com/2023-annual-report/doc/article/44/",
    "Patrol aircraft with a two-lobe hull, two large nacelles, chin radar, wingtip pods, dorsal fin and a magnetic sensor boom, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "atlantique2", rootChord: 5.1, windows: true, windowCount: 4, diameter: 3.3, bodyHeight: 1.4, navigatorWindows: true, nationalMarkings: true, engineType: "turboprop", engineCount: 2, bodyColor: "#959fa3", wingColor: "#959fa3", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false}, "Side photographs · external shape");
add("Europe", "Patrol / AEW / reconnaissance", "globaleye", "Saab GlobalEye", 30.3, 28.7, {...transport, bodyStyle: "jet"},
    "https://www.saab.com/products/globaleye",
    "Radar aircraft on a business jet, with a long radar beam on struts, a belly radar, a sensor turret, rear engines and fences on the T-tail, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "globaleye", rootChord: 5, engineDiameter: 1.25, diameter: 2.7, cockpitStyle: "airliner4", sweep: 33, wingHeight: -0.5, engineMount: "rear", radarStyle: "beam", radarSize: 9, nationalMarkings: true, engineCount: 2, bodyColor: "#8d979b", wingColor: "#8d979b", accentColor: "#6d787d", engineColor: "#5c5751", roughness: .5, strobeLights: false}, "Side photographs · external shape");
add("Europe", "Trainer", "hawk", "BAE Hawk T2", 12.43, 9.94, trainer, "https://www.raf.mod.uk/aircraft/hawk-t2/",
    "Measured two-seat trainer with a stepped canopy, small shoulder intakes, a low wing with tip rails, drooping tailplane and one exhaust, in black. Markings are approximate.",
    {airframe: "hawk", rootChord: 3.1, diameter: 1.4, canopyHeight: 0.8, sweep: 28, nationalMarkings: true, bodyColor: "#1e2225", wingColor: "#1e2225", accentColor: "#2c3135", engineColor: "#4a4845", roughness: .4, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Trainer", "m346", "Leonardo M-346", 11.49, 9.72, {...trainer, engineCount: 2},
    "https://aircraft.leonardo.com/en/products/m-346",
    "Measured on the drawing of the Yak-130, which shares its design: broad root extensions, saw-tooth wing, slanted intakes and twin exhausts, in light gray. The nose and the wingtips are estimates from photographs.",
    {airframe: "m346", rootChord: 3.6, engineDiameter: 0.7, diameter: 1.6, wingGlove: 2.5, nationalMarkings: true, bodyColor: "#a7b1b5", wingColor: "#a7b1b5", accentColor: "#59646a", engineColor: "#5c5751", roughness: .7, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Trainer", "pc21", "Pilatus PC-21", 11.23, 9.11, trainer, "https://www.pilatus-aircraft.com/en/pc-21",
    "Turboprop trainer with a one-piece canopy over two stepped seats, exhaust stubs, a low swept-tip wing, dorsal fillet and a five-blade propeller, measured on side photographs, in dark blue. Widths and markings are approximate.",
    {airframe: "pc21", rootChord: 1.9, engineDiameter: 0.75, engineLength: 0.8, diameter: 1.15, noseLength: 32, tailRadius: 0, sweep: 5, engineMount: "nose", intakeStyle: "none", nationalMarkings: true, engineType: "turboprop", bodyColor: "#26345c", wingColor: "#26345c", accentColor: "#1d2023", engineColor: "#5c5751", roughness: .4, strobeLights: false}, "Side photographs · external shape");
add("Europe", "Helicopter", "tiger", "Airbus Tiger", 13.85, 4.52, attackHelicopter, AIRBUS + "helicopters/military-helicopters/tiger",
    "Measured stepped tandem cockpit with flat panes, chin gun, roof sight, engine housings with raised exhausts, stub wings with stores, swept fin with end plates and a four-blade rotor, in three-color camouflage. Fuselage length excludes rotor sweep.",
    {airframe: "tiger", rootChord: 1.05, diameter: 1.2, nationalMarkings: true, rotorDiameter: 13, rotorBlades: 4, bodyColor: "#56604a", wingColor: "#56604a", accentColor: "#2b2e2a", engineColor: "#3f3d36", roughness: .8, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Helicopter", "nh90", "NHIndustries NH90 TTH", 16.13, 3, helicopter, "https://www.nhindustries.com/",
    "Measured cabin with sloped sides, framed windshields, sliding door, engine deck, exhaust ducts, gear fairings, four-blade rotor and a one-sided tailplane, in green camouflage. Fuselage length excludes rotor sweep.",
    {airframe: "nh90", diameter: 3, nationalMarkings: true, rotorDiameter: 16.3, rotorBlades: 4, bodyColor: "#4f5b3f", wingColor: "#4f5b3f", accentColor: "#2b2e2a", engineColor: "#3f3d36", roughness: .8, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Helicopter", "h225m", "Airbus H225M", 16.62, 3, helicopter, AIRBUS + "helicopters/military-helicopters/h225m/h225m-technical-information",
    "Measured cabin with framed windshields, six side windows, twin round intakes, side exhausts, gear fairings, a domed five-blade rotor and a one-sided tailplane, in green. Fuselage length excludes rotor sweep.",
    {airframe: "h225m", rootChord: 4.1975, tailChord: 1.0074, finHeight: 1.5111, finChord: 1.679, windowCount: 5, diameter: 2.9, nationalMarkings: true, rotorDiameter: 16.2, rotorBlades: 5, bodyColor: "#4d5548", wingColor: "#4d5548", accentColor: "#2c2f2a", engineColor: "#3f3d36", roughness: .78, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Helicopter", "aw101", "Leonardo AW101 Merlin", 19.53, 3, helicopter, "https://helicopters.leonardo.com/en/products/aw101",
    "Measured large cabin with framed windshields, wide engine deck, tall rotor pylon, belly radome, gear fairings, swept loading ramp and a five-blade rotor with paddle tips. Fuselage length excludes rotor sweep.",
    {airframe: "aw101", windowCount: 4, diameter: 3.3, engineCount: 3, nationalMarkings: true, rotorDiameter: 18.59, rotorBlades: 5, bodyColor: "#6d777b", wingColor: "#6d777b", accentColor: "#3a4145", engineColor: "#4b4a47", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Helicopter", "aw159", "Leonardo AW159 Wildcat", 12.35, 3, helicopter, "https://helicopters.leonardo.com/en/products/aw159",
    "Measured cabin and engine deck with a chin radar, nose sensor turret, angular fin, low tailplane with end plates, wheels and a four-blade rotor with paddle tips, in gray. Fuselage length excludes rotor sweep.",
    {airframe: "aw159", rootChord: 3.3725, tailChord: 0.8094, finHeight: 1.2141, finChord: 1.349, windowCount: 2, diameter: 2.2, sensorTurret: true, nationalMarkings: true, rotorDiameter: 12.8, rotorBlades: 4, bodyColor: "#7b878c", wingColor: "#7b878c", accentColor: "#3a4145", engineColor: "#4b4a47", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Europe", "Drone", "neuron", "Dassault nEUROn · demonstrator", 10, 12.5, wing,
    "https://www.dassault-aviation.com/en/defense/neuron/",
    "Flying wing with a kite-shaped center, one intake above the nose, a flat exhaust and cropped wingtips, in dark gray. The outline is an estimate from photographs at the published size.",
    {airframe: "neuron", engineDiameter: 0.65, diameter: 2.2, engineType: "jet", flyingWingShape: "lambda", engineMount: "integrated", intakeStyle: "top", nationalMarkings: true, engineCount: 1, bodyColor: "#4f575b", wingColor: "#4f575b", accentColor: "#33393c", engineColor: "#5c5751", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");

// Chinese domestic families. Many public releases provide photographs, but no
// engineering dimensions. Those entries explicitly retain an estimate label.
add("China", "Fighter / attack", "j7", "Chengdu J-7G", 14.88, 8.32, {...delta, canards: false}, china,
    "Measured airframe with a small nose intake, cranked delta wing, slim spine and separate tailplanes, in light gray.",
    {airframe: "j7g", rootChord: 5.6, diameter: 1.25, sweep: 57, tailStyle: "conventional", intakeStyle: "nose", nationalMarkings: true, bodyColor: "#a7afb1", wingColor: "#a7afb1", wingLowerColor: "#a7afb1", accentColor: "#4d5a55", engineColor: "#5c5751", roughness: .55, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Fighter / attack", "j8", "Shenyang J-8F", 21.59, 9.34, {...fighter, engineCount: 2}, china,
    "Long fighter with a radar nose, splitter-plate intakes, delta wing, dorsal spine, ventral fin and two exhausts. The plan is measured on a silhouette and the side on a photograph of a scale model. Markings are approximate.",
    {airframe: "j8f", rootChord: 6.5, engineDiameter: 0.85, diameter: 1.6, taper: 0.08, sweep: 59, nationalMarkings: true, bodyColor: "#a7b0b2", wingColor: "#a7b0b2", accentColor: "#3a4145", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Fighter / attack", "j10c", "Chengdu J-10C", 16.9, 9.75, delta, "https://www.mod.gov.cn/gfbw/wzll/yw_214068/4830500.html",
    "Measured airframe with a box chin intake, close canards, blended delta wing, tall fin and ventral fins, in gray.",
    {airframe: "j10c", rootChord: 6.9, diameter: 1.7, canopyFrame: "none", intakeStyle: "chin", nationalMarkings: true, bodyColor: "#848f95", wingColor: "#848f95", wingLowerColor: "#848f95", accentColor: "#747f85", engineColor: "#5c5751", roughness: .6, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Fighter / attack", "j11b", "Shenyang J-11B", 21.9, 14.7, twin, china,
    "Measured Flanker body with a single-seat canopy, long root extensions, a dark radome and two-tone gray paint.",
    {airframe: "j11b", rootChord: 6.2, engineDiameter: 1.25, diameter: 2.5, cockpitWidth: 43, finCant: 0, wingGlove: 6.5, nationalMarkings: true, bodyColor: "#747d82", wingColor: "#747d82", wingLowerColor: "#747d82", accentColor: "#3b4144", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false}, "Three-view drawings of the Su-27 family and photographs · external shape");
derivative("China", "Fighter / attack", "j15", "Shenyang J-15", "j11b", china,
    "Carrier Flanker with forward canards, a single-seat canopy and a short tail sting; wings unfolded.",
    {airframe: "j15", rootChord: 6.2, engineDiameter: 1.25, canardSpan: 6, diameter: 2.5, cockpitWidth: 43, finCant: 0, wingGlove: 6.5, canards: true, nationalMarkings: true, bodyColor: "#8b9396", wingColor: "#8b9396", wingLowerColor: "#8b9396", accentColor: "#7c8488", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false, length: 21.65});
derivative("China", "Fighter / attack", "j16", "Shenyang J-16", "j11b", "https://www.mod.gov.cn/gfbw/wzll/yw_214068/4830500.html",
    "Two-seat Flanker-family canopy, tall square-cut fins, no nose probe and dark low-visibility paint.",
    {airframe: "j16", rootChord: 6.2, engineDiameter: 1.25, diameter: 2.5, cockpitLength: 67, cockpitWidth: 43, canopyFrame: "tandem", finCant: 0, wingGlove: 6.5, nationalMarkings: true, bodyColor: "#565f64", wingColor: "#565f64", wingLowerColor: "#565f64", accentColor: "#474f54", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false});
add("China", "Fighter / attack", "j20", "Chengdu J-20", 21.2, 13.01, {...twin, canards: true}, "https://www.mod.gov.cn/gfbw/wzll/yw_214068/4830500.html",
    "Measured stealth airframe with a gold-tinted one-piece canopy, wedge intakes, canards, delta wing, canted all-moving fins and ventral fins, in dark gray.",
    {airframe: "j20", rootChord: 7, tailSpan: 7, tailChord: 0.3, finHeight: 3.264, finChord: 3.672, engineDiameter: 1.53, engineLength: 3.264, canardSpan: 7, diameter: 2.7, bodyHeight: 0.6, cockpitWidth: 40, canopyFrame: "none", taper: 0.12, sweep: 48, tailStyle: "twinnone", finCant: 26, nationalMarkings: true, bodyColor: "#59636a", wingColor: "#59636a", wingLowerColor: "#59636a", accentColor: "#4c555b", engineColor: "#4b4844", roughness: .6, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Fighter / attack", "jh7a", "Xi’an JH-7A", 22.32, 12.8, {...trainer, engineCount: 2}, china,
    "Two-seat fighter-bomber with box intakes, a high swept wing with a saw-tooth, large ventral fins and two exhausts, measured on a side photograph, in light gray. Widths and markings are approximate.",
    {airframe: "jh7a", rootChord: 5.1, engineDiameter: 1.1, diameter: 1.9, sweep: 45, wingHeight: 0.6, nationalMarkings: true, bodyColor: "#a7b0b2", wingColor: "#a7b0b2", accentColor: "#33393c", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Side photographs · external shape");
add("China", "Fighter / attack", "jf17", "JF-17 Thunder · joint design", 14.33, 8.84, fighter, "https://www.pac.org.pk/jf-17",
    "Measured fuselage sections, diverterless intakes, root extensions and wing. The span is across bare wingtip rails; wingtip missiles make it 9.44 m.",
    {airframe: "jf17", tailSpan: 3.776, canardSpan: 4.1536, nationalMarkings: true, tipMissiles: false, diameter: 1.45, rootChord: 3.9, wingGlove: 2.5, sweep: 40,
        bodyColor: "#a7b0b0", wingColor: "#a7b0b0", wingLowerColor: "#a7b0b0", accentColor: "#838e92", engineColor: "#565b60", roughness: 0.62,
        beaconLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Bomber", "h6k", "Xi’an H-6K", 34.8, 33, transport, "https://eng.mod.gov.cn/xb/News_213114/Features/16233376.html",
    "Measured bomber hull with a swept wing, engines in the wing roots, gear pods and a tall fin. The radar nose, the large intakes and the six pylons with missiles follow photographs. Markings are approximate.",
    {airframe: "h6k", rootChord: 8, engineDiameter: 1.5, engineLength: 6.4, diameter: 2.9, noseLength: 24, cockpitStyle: "airliner", cockpitPosition: 88, cockpitLength: 19, sweep: 37, wingHeight: 0, tailStyle: "conventional", engineMount: "shoulder", engineOffset: 0, intakeStyle: "none", navigatorWindows: false, tailPosition: 85, nationalMarkings: true, engineCount: 2, bodyColor: "#7f8b91", wingColor: "#7f8b91", accentColor: "#5b666c", engineColor: "#5c5751", roughness: .7, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Transport", "y8", "Shaanxi Y-8", 34.02, 38, propTransport, china,
    "The measured An-12 airframe, which the Y-8 copies, at its own published length, in gray. Markings are approximate.",
    {airframe: "y8", rootChord: 5.5, windows: true, windowCount: 5, diameter: 3.9, navigatorWindows: true, nationalMarkings: true, engineType: "turboprop", engineCount: 4, bodyColor: "#a7b0b2", wingColor: "#a7b0b2", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Transport", "y9", "Shaanxi Y-9", 36.06, 38, propTransport, china,
    "The An-12 airframe at the published length of the Y-9, with a radar nose, no tail turret and six-blade propellers. The changes are estimates from photographs.",
    {airframe: "y9", rootChord: 5.5, windows: true, windowCount: 5, diameter: 3.9, nationalMarkings: true, engineType: "turboprop", engineCount: 4, bodyColor: "#7f8b91", wingColor: "#7f8b91", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Transport", "y20", "Xi’an Y-20", 47, 45, transport, china20,
    "Transport with a wide round hull, high swept wing, four long engine pods, large gear fairings and a T-tail, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "y20", rootChord: 10.5, engineDiameter: 2.4, engineLength: 4.6, diameter: 5.5, nationalMarkings: true, engineCount: 4, bodyColor: "#6f7a80", wingColor: "#6f7a80", accentColor: "#4c565b", engineColor: "#6a6660", roughness: .6, strobeLights: false}, "Side photographs · external shape");
derivative("China", "Tanker", "yy20", "Xi’an YY-20A tanker", "y20", china20,
    "The Y-20 airframe with hose pods under the outer wings and one refueling station on the rear hull. The pods are estimates from photographs.", {airframe: "yy20", rootChord: 10.5, engineDiameter: 2.4, engineLength: 4.6, diameter: 5.5, nationalMarkings: true, engineCount: 4, bodyColor: "#6f7a80", wingColor: "#6f7a80", accentColor: "#4c565b", engineColor: "#6a6660", roughness: .6, strobeLights: false});
derivative("China", "Patrol / AEW / reconnaissance", "kj500", "KJ-500 airborne early warning", "y9", "https://eng.mod.gov.cn/2025xb/H_251589/F/16454974.html",
    "Radar aircraft on the Y-9 airframe with a fixed dome on a pylon, side antenna pods, roof antennas and tail end plates, measured on photographs, in blue-gray over a light belly. Markings are approximate.", {airframe: "kj500", rootChord: 5.5, windowCount: 5, diameter: 3.9, radarStyle: "disc", radarSize: 7, nationalMarkings: true, engineType: "turboprop", engineCount: 4, bodyColor: "#8fa9ac", wingColor: "#8fa9ac", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false});
derivative("China", "Patrol / AEW / reconnaissance", "kj200", "KJ-200 airborne early warning", "y8", china,
    "Radar aircraft on the Y-9 airframe with a long radar beam on struts, roof antennas and tail end plates, in blue-gray over a light belly. The changes are estimates from photographs.", {airframe: "kj200", rootChord: 5.5, windows: true, windowCount: 5, diameter: 3.9, navigatorWindows: false, radarStyle: "beam", radarSize: 10, nationalMarkings: true, engineType: "turboprop", engineCount: 4, bodyColor: "#8fa9ac", wingColor: "#8fa9ac", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false});
add("China", "Trainer", "l15", "Hongdu L-15 / JL-10", 12.27, 9.48, {...trainer, engineCount: 2}, china,
    "Two-seat trainer with broad root extensions, slanted intakes, wingtip rails and two exhausts, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "l15", rootChord: 3.6, engineDiameter: 0.7, diameter: 1.55, wingGlove: 2.7, nationalMarkings: true, bodyColor: "#7e898f", wingColor: "#7e898f", accentColor: "#4c565b", engineColor: "#5c5751", roughness: .65, strobeLights: false}, "Side photographs · external shape");
add("China", "Trainer", "k8", "Hongdu K-8 / JL-8", 11.6, 9.63, trainer, "https://www.pac.org.pk/k-8",
    "Two-seat trainer with a framed canopy, small side intakes, a low straight wing, belly tank and one exhaust, measured on a side photograph, in white. Widths and markings are approximate.",
    {airframe: "k8", rootChord: 2.6, diameter: 1.25, sweep: 5, nationalMarkings: true, bodyColor: "#dfe3e2", wingColor: "#dfe3e2", accentColor: "#8d979b", engineColor: "#5c5751", roughness: .45, strobeLights: false}, "Side photographs · external shape");
add("China", "Helicopter", "z10", "Changhe Z-10", 14.15, 4.6, attackHelicopter, china,
    "Measured stepped tandem cockpit with flat panes, nose sight, chin gun, round engine nacelles with raised exhausts, stub wings with stores and a five-blade rotor, in dark green. Fuselage length excludes rotor sweep.",
    {airframe: "z10", rootChord: 1.1, diameter: 1.25, nationalMarkings: true, rotorDiameter: 13, rotorBlades: 5, bodyColor: "#4a5147", wingColor: "#4a5147", accentColor: "#262a26", engineColor: "#3f3d36", roughness: .8, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Helicopter", "z19", "Harbin Z-19", 12.05, 3.8, attackHelicopter, china,
    "Tandem cockpit, nose turret, engine deck, stub wings, tail end plates and a rotor inside the tail fin, measured on side photographs, in dark gray. Fuselage length excludes rotor sweep.",
    {airframe: "z19", rootChord: 0.85, tailChord: 0.72, finHeight: 1.08, finChord: 1.2, diameter: 1.1, tailRotorRatio: 10, nationalMarkings: true, tailRotorStyle: "ducted", rotorDiameter: 11.9, rotorBlades: 4, bodyColor: "#3b4146", wingColor: "#3b4146", accentColor: "#22272a", engineColor: "#3f3d36", roughness: .75, strobeLights: false}, "Side photographs · external shape");
add("China", "Helicopter", "z20", "Harbin Z-20", 15.27, 3, helicopter,
    "https://www.xinhuanet.com/english/2019-10/19/c_138485818.htm",
    "The measured Black Hawk hull with a five-blade rotor, a taller rounded rotor pylon and rear antenna fairings, estimated from photographs, in dark green. Fuselage length excludes rotor sweep.",
    {airframe: "z20", rootChord: 3.95, tailSpan: 4, tailChord: 0.948, finHeight: 1.422, finChord: 1.58, diameter: 2.5, nationalMarkings: true, rotorDiameter: 16.36, rotorBlades: 5, bodyColor: "#454c42", wingColor: "#454c42", accentColor: "#262a26", engineColor: "#3b3d38", roughness: .8, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Helicopter", "z8", "Changhe Z-8", 19.1, 3, helicopter, china,
    "Measured boat-hulled cabin with a glazed nose, twin top intakes, side floats on struts, loading ramp, six-blade rotor and one-sided tailplane, in green. Fuselage length excludes rotor sweep.",
    {airframe: "z8", rootChord: 4.85, tailChord: 1.164, finHeight: 1.746, finChord: 1.94, windowCount: 5, diameter: 3.4, engineCount: 3, nationalMarkings: true, rotorDiameter: 18.9, rotorBlades: 6, bodyColor: "#596657", wingColor: "#596657", accentColor: "#2f3430", engineColor: "#3f3d36", roughness: .75, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Drone", "wingloong2", "Wing Loong II", 11, 20.5, drone, "https://www.ecns.cn/2017/02-28/247122.shtml",
    "Propeller drone with a deep nose, sensor turret, long wings with stores, V-tail and an engine intake over the rear hull. The outline is an estimate from photographs. Markings are approximate.",
    {airframe: "wingloong2", rootChord: 1.85, diameter: 1.1, nationalMarkings: true, engineType: "turboprop", engineCount: 1, bodyColor: "#9aa3a6", wingColor: "#9aa3a6", accentColor: "#33393c", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("China", "Drone", "ch4", "CASC CH-4", 8.5, 18, drone, china,
    "Propeller drone with a deep nose, sensor turret, long narrow wings with stores and a V-tail. The outline is an estimate from photographs. Markings are approximate.",
    {airframe: "ch4b", rootChord: 1.4, nationalMarkings: true, engineType: "turboprop", engineCount: 1, bodyColor: "#a3abad", wingColor: "#a3abad", accentColor: "#33393c", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");

// Russia and Soviet-origin families still familiar in modern service.
add("Russia", "Fighter / attack", "mig21", "MiG-21bis", 14.7, 7.15, {...delta, canards: false}, museum,
    "Measured airframe with a shock cone in the nose intake, framed canopy, deep spine, delta wing and separate tailplanes, in gray lacquer.",
    {airframe: "mig21bis", rootChord: 5.6, engineDiameter: 0.9, diameter: 1.25, sweep: 57, tailStyle: "conventional", intakeStyle: "nose", nationalMarkings: true, bodyColor: "#a9adab", wingColor: "#a9adab", wingLowerColor: "#a9adab", accentColor: "#3c6a52", engineColor: "#5c5751", roughness: .42, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Fighter / attack", "mig23", "MiG-23ML · wings forward", 16.7, 13.97, fighter, museum,
    "Measured fighter with its wings forward, box intakes with splitter plates, a small framed canopy, a long fin fillet, a ventral fin and one exhaust, in green, sand and brown camouflage.",
    {airframe: "mig23", rootChord: 3.9, sweep: 16, wingHeight: 0.6, wingGlove: 4.6, nationalMarkings: true, bodyColor: "#918c69", wingColor: "#918c69", wingLowerColor: "#9cb3bd", accentColor: "#5d6a5c", engineColor: "#5c5751", roughness: .7, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Fighter / attack", "mig29", "MiG-29", 17.32, 11.36, twin, UAC + "military/mig-35/",
    "Measured lifting body with raked intakes, root extensions, slatted upper intakes and two canted fins, in gray and green camouflage.",
    {airframe: "mig29", rootChord: 4.8, engineDiameter: 1, diameter: 2, sweep: 42, finCant: 5, wingGlove: 4.3, nationalMarkings: true, bodyColor: "#a5adab", wingColor: "#a5adab", wingLowerColor: "#a5adab", accentColor: "#5d676d", engineColor: "#5c5751", roughness: .6, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Fighter / attack", "mig31", "MiG-31BM", 22.69, 13.46, {...twin, canopyFrame: "tandem"}, UAC + "military/",
    "Measured interceptor with a flush tandem canopy, large raked box intakes, high swept wings with fences, twin fins, ventral fins and two large exhausts, in gray.",
    {airframe: "mig31", rootChord: 6, engineDiameter: 1.3, diameter: 2.5, cockpitLength: 64, sweep: 41, wingHeight: 0.7, finCant: 0, nationalMarkings: true, bodyColor: "#98a4a9", wingColor: "#98a4a9", wingLowerColor: "#98a4a9", accentColor: "#6c767b", engineColor: "#5c5751", roughness: .6, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Fighter / attack", "su27", "Su-27S Flanker", 21.94, 14.7, twin, UAC + "military/su-35/",
    "Measured blended body, separate engine nacelles, raked box intakes, tail sting and upright fins, in gray and blue camouflage.",
    {airframe: "su27", rootChord: 6.1, engineDiameter: 1.3, diameter: 2.5, finCant: 0, wingGlove: 6, nationalMarkings: true, bodyColor: "#86aabd", wingColor: "#86aabd", wingLowerColor: "#86aabd", accentColor: "#d3d7d3", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false}, "Three-view drawings and photographs · external shape");
derivative("Russia", "Fighter / attack", "su30", "Su-30SM", "su27", UAC + "military/su-30sm/",
    "Measured Flanker body with a tandem canopy, forward canards and a refueling probe.",
    {airframe: "su30sm", rootChord: 6.1, engineDiameter: 1.3, canardSpan: 6, diameter: 2.5, cockpitLength: 68, canopyFrame: "tandem", finCant: 0, wingGlove: 6, canards: true, nationalMarkings: true, bodyColor: "#7fa3b6", wingColor: "#7fa3b6", wingLowerColor: "#7fa3b6", accentColor: "#d3d7d3", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false});
derivative("Russia", "Fighter / attack", "su33", "Su-33 · wings unfolded", "su27", UAC + "military/",
    "Single-seat carrier Flanker with canards and a short tail sting; wings and tailplanes unfolded.",
    {airframe: "su33", rootChord: 6.1, engineDiameter: 1.3, canardSpan: 6, diameter: 2.5, finCant: 0, wingGlove: 6, canards: true, nationalMarkings: true, bodyColor: "#79a5bd", wingColor: "#79a5bd", wingLowerColor: "#79a5bd", accentColor: "#d3d7d3", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false, length: 21.65});
add("Russia", "Fighter / attack", "su34", "Su-34", 22.24, 14.7, twin, UAC + "military/su-34/",
    "Measured wide hull with a side-by-side cockpit, a chined radome, canards and a long tail boom on the Flanker wing and engines. The length is without the nose probe; with it, 23.34 m.",
    {airframe: "su34", rootChord: 6.2, tailChord: 3.0342, finHeight: 3.7344, finChord: 4.2012, engineDiameter: 1.3, engineLength: 3.7344, canardSpan: 6, noseProfile: "airliner", diameter: 3, bodyHeight: 0.65, noseLength: 27, cockpitStyle: "transport", cockpitPosition: 79, cockpitLength: 23, cockpitWidth: 92, finCant: 0, cockpitHeight: 0.95, wingGlove: 6, canards: true, nationalMarkings: true, bodyColor: "#4c9fb0", wingColor: "#4c9fb0", wingLowerColor: "#4c9fb0", accentColor: "#777d80", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false}, "Three-view drawings and photographs · external shape");
add("Russia", "Fighter / attack", "su35", "Su-35S", 21.9, 14.75, twin, UAC + "military/su-35/",
    "Measured Flanker body with a single-seat canopy, no nose probe and no canards, in dark blue-gray.",
    {airframe: "su35", rootChord: 6.1, engineDiameter: 1.3, diameter: 2.5, finCant: 0, wingGlove: 6.2, nationalMarkings: true, bodyColor: "#55646f", wingColor: "#55646f", wingLowerColor: "#55646f", accentColor: "#8d979c", engineColor: "#4d4a47", roughness: 0.65, beaconLights: false}, "Three-view drawings and photographs · external shape");
add("Russia", "Fighter / attack", "su57", "Su-57", 20.1, 14.1, twin, UAC + "military/su-57/",
    "Measured stealth airframe with a wide lifting body, hinged root extensions, separate engine trunks, canted all-moving fins and a flat tail sting, in two-tone gray.",
    {airframe: "su57", rootChord: 7.5, engineDiameter: 1.25, diameter: 3, bodyHeight: 0.48, cockpitWidth: 35, finCant: 25, wingGlove: 5, nationalMarkings: true, bodyColor: "#8c9ba4", wingColor: "#8c9ba4", wingLowerColor: "#b3c0c7", accentColor: "#6f7d86", engineColor: "#5c5751", roughness: .6, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Fighter / attack", "su24", "Su-24M · wings forward", 22.53, 17.64, {...fighter, engineCount: 2}, UAC + "military/",
    "Measured strike aircraft with a wide side-by-side cockpit, box intakes, wing gloves with the wings forward, large tailplanes and two exhausts, in light gray with a white belly.",
    {airframe: "su24m", rootChord: 4.7, engineDiameter: 1.1, noseProfile: "airliner", diameter: 2.4, cockpitStyle: "transport", cockpitPosition: 85, cockpitLength: 23, cockpitWidth: 92, sweep: 16, wingHeight: 0.6, wingGlove: 5, nationalMarkings: true, bodyColor: "#9aa6ab", wingColor: "#9aa6ab", wingLowerColor: "#9aa6ab", accentColor: "#d5d8d6", engineColor: "#5c5751", roughness: .6, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Fighter / attack", "su25", "Su-25", 15.53, 14.36, fighter, UAC + "military/",
    "Measured attack aircraft with a flat-pane cockpit, long side nacelles, shoulder wing with tip pods and pylons, twin nose probes and a tail antenna boom, in green, sand and brown camouflage.",
    {airframe: "su25", rootChord: 3.9, engineDiameter: 0.85, diameter: 1.6, cockpitLength: 36, sweep: 19, wingHeight: 0.45, engineCount: 2, nationalMarkings: true, bodyColor: "#7b8262", wingColor: "#7b8262", wingLowerColor: "#8fb0c1", accentColor: "#5d6a5c", engineColor: "#45423c", roughness: .75, beaconLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Bomber", "tu160", "Tu-160 · wings forward", 54.1, 55.7, {...transport, bodyStyle: "jet"}, UAC + "strategic/tu-160/",
    "Measured blended bomber with its wings forward, a slim stepped nose, paired engine housings, inner flap fences and a mid-fin tailplane, in white.",
    {airframe: "tu160", rootChord: 8.8, engineDiameter: 1.6, engineLength: 6.5, noseLength: 28, cockpitStyle: "airliner4", cockpitPosition: 78, cockpitLength: 18, cockpitWidth: 82, wingPosition: 48, tailStyle: "conventional", engineMount: "paired", wingGlove: 12, tailPosition: 85, nationalMarkings: true, bodyColor: "#e4e7e7", wingColor: "#e4e7e7", wingLowerColor: "#e4e7e7", accentColor: "#dfe2e1", engineColor: "#5c5751", roughness: .45}, "Three-view drawing and photographs · external shape");
add("Russia", "Bomber", "tu95", "Tu-95MS Bear", 49.13, 50.04, propTransport, UAC + "strategic/tu-95ms/",
    "Measured bomber with a refueling probe, swept wing with fences, four long nacelles with pairs of opposite-turning propellers, gear pods, tail guns and a swept tail, in silver-gray.",
    {airframe: "tu95ms", rootChord: 8.5, tailChord: 6.435, finHeight: 7.92, finChord: 8.91, engineLength: 5, diameter: 2.9, noseLength: 23, cockpitStyle: "airliner", cockpitPosition: 85, cockpitLength: 22, sweep: 35, contraProps: true, engineType: "turboprop", nationalMarkings: true, bodyColor: "#b9bfc0", wingColor: "#b9bfc0", wingLowerColor: "#b9bfc0", accentColor: "#8a9294", engineColor: "#4b4a47", roughness: .4}, "Three-view drawing and photographs · external shape");
add("Russia", "Bomber", "tu22m3", "Tu-22M3 · wings forward", 42.46, 34.28, {...transport, bodyStyle: "jet"}, UAC + "strategic/tu-22m3/",
    "Bomber with a long pointed nose, large raked box intakes, wings forward, a tall fin with a gun housing at its root and two exhausts, measured on a side photograph, in light gray over white. Widths and markings are approximate.",
    {airframe: "tu22m3", rootChord: 7, engineDiameter: 1.7, diameter: 3, noseLength: 29, cockpitStyle: "airliner", cockpitPosition: 80, cockpitLength: 19, tailStyle: "conventional", engineMount: "integrated", wingGlove: 10, intakeStyle: "side", tailPosition: 85, nationalMarkings: true, engineCount: 2, bodyColor: "#aab5ba", wingColor: "#aab5ba", accentColor: "#9aa5ab", engineColor: "#5c5751", roughness: .5, strobeLights: false}, "Side photographs · external shape");
add("Russia", "Transport", "il76", "Il-76MD-90A", 46.59, 50.5, transport, UAC + "transport/il-76md-90a/",
    "Measured transport with a glazed navigator nose over a chin radome, high swept wing, four engine pods, wide gear fairings and T-tail, in gray. Markings are approximate.",
    {airframe: "il76", rootChord: 9, engineDiameter: 1.9, engineLength: 4.7, diameter: 4.8, navigatorWindows: true, engineCount: 4, nationalMarkings: true, bodyColor: "#b9c1c4", wingColor: "#b9c1c4", accentColor: "#8f999d", engineColor: "#6a6660", roughness: .55, strobeLights: false}, "Three-view drawing and photographs · external shape");
derivative("Russia", "Tanker", "il78", "Il-78M tanker", "il76", UAC + "transport/il-76md-90a/",
    "Measured Il-76 airframe with hose pods under the outer wings and no tail turret. The pods are estimates from photographs.", {airframe: "il78", rootChord: 9, engineDiameter: 1.9, engineLength: 4.7, diameter: 4.8, navigatorWindows: true, nationalMarkings: true, bodyColor: "#b9c1c4", wingColor: "#b9c1c4", accentColor: "#8f999d", engineColor: "#6a6660", roughness: .55, strobeLights: false});
derivative("Russia", "Patrol / AEW / reconnaissance", "a50", "Beriev A-50", "il76", UAC + "strategic/",
    "Measured radar aircraft with a rotating dome on two struts, a solid nose, a refueling probe, side strakes and a satellite antenna fairing. Markings are approximate.", {airframe: "a50", rootChord: 9, engineDiameter: 1.9, engineLength: 4.7, diameter: 4.8, navigatorWindows: true, radarStyle: "disc", radarSize: 9, nationalMarkings: true, bodyColor: "#b9c1c4", wingColor: "#b9c1c4", accentColor: "#8f999d", engineColor: "#6a6660", roughness: .55, strobeLights: false});
add("Russia", "Transport", "an12", "Antonov An-12", 33.1, 38, propTransport, "https://www.antonov.com/en/history/an-12",
    "Transport with a glazed navigator nose, chin radome, high wing, four turboprops, gear fairings, tail turret and a long dorsal fin, measured on a side photograph, in gray. Widths and markings are approximate.",
    {airframe: "an12", rootChord: 5.5, windows: true, windowCount: 5, diameter: 4.1, navigatorWindows: true, nationalMarkings: true, engineType: "turboprop", engineCount: 4, bodyColor: "#a3aeb2", wingColor: "#a3aeb2", accentColor: "#3a4145", engineColor: "#4d4b47", roughness: .6, strobeLights: false}, "Side photographs · external shape");
add("Russia", "Transport", "an26", "Antonov An-26", 23.8, 29.2, {...propTransport, engineCount: 2}, "https://www.antonov.com/en/history/an-26",
    "Measured high-wing transport with a framed flight deck, side bubble window, portholes, long nacelles, four-blade propellers and a rear loading ramp, in light gray.",
    {airframe: "an26", rootChord: 4.1, windows: true, windowCount: 6, diameter: 2.8, engineType: "turboprop", nationalMarkings: true, bodyColor: "#a7aeb0", wingColor: "#a7aeb0", wingLowerColor: "#a7aeb0", accentColor: "#6e7678", engineColor: "#4b4a47", roughness: .55}, "Three-view drawing and photographs · external shape");
add("Russia", "Transport", "an124", "Antonov An-124 Ruslan", 69.1, 73.3, transport, "https://www.antonov.com/en/history/an-124-ruslan",
    "Measured airlifter with a high cockpit above a hinged nose, ten-axle gear fairings, four turbofans, anhedral wing, tail fin with a long fillet and low tailplane, in white and gray.",
    {airframe: "an124", rootChord: 13.4, engineDiameter: 3, engineLength: 5.8, diameter: 7.3, cockpitPosition: 84, cockpitLength: 24, tailStyle: "conventional", tailPosition: 85, engineCount: 4, nationalMarkings: true, bodyColor: "#e4e7e7", wingColor: "#c9cfd0", wingLowerColor: "#c9cfd0", accentColor: "#dfe2e1", engineColor: "#4b4a47", roughness: .45}, "Three-view drawing and photographs · external shape");
add("Russia", "Trainer", "yak130", "Yakovlev Yak-130", 11.49, 9.84, {...trainer, engineCount: 2}, UAC + "military/yak-130/",
    "Measured two-seat airframe with broad root extensions, a saw-tooth wing and tailplane, slanted intakes and twin exhausts, in blue-gray. Markings are approximate.",
    {airframe: "yak130", rootChord: 3.6, engineDiameter: 0.65, diameter: 1.55, wingGlove: 2.5, nationalMarkings: true, bodyColor: "#6f8896", wingColor: "#6f8896", wingLowerColor: "#aebdc4", accentColor: "#3c4850", engineColor: "#5c5751", roughness: .7, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Helicopter", "mi8", "Mi-8 / Mi-17 transport", 18.42, 3, helicopter, russianRotors,
    "Measured cabin with round portholes, twin dust separators, side exhausts, external tanks and a five-blade rotor. The port-side tail rotor is that of the Mi-17.",
    {airframe: "mi17", rootChord: 4.5425, tailSpan: 5.325, tailChord: 1.0902, finHeight: 1.6353, finChord: 1.817, windowCount: 5, diameter: 3.1, windowEnd: 51, windowShape: "round", nationalMarkings: true, rotorDiameter: 21.29, rotorBlades: 5, bodyColor: "#66704f", wingColor: "#66704f", accentColor: "#2f3331", engineColor: "#4a453d", roughness: 0.8, strobeLights: false}, "Side-view drawing, published widths and photographs · external shape");
add("Russia", "Helicopter", "mi24", "Mi-24V Hind", 17.51, 6.54, attackHelicopter, russianRotors,
    "Measured slab-sided hull with two bubble cockpits, dust separators, drooping stub wings with rocket pods, a troop cabin and a five-blade rotor. Fuselage length excludes rotor sweep and the nose boom.",
    {airframe: "mi24v", rootChord: 1.8, windows: true, windowCount: 3, diameter: 2, bodyHeight: 1.3, dihedral: -10, windowStart: 29, windowEnd: 45, nationalMarkings: true, rotorDiameter: 17.3, rotorBlades: 5, bodyColor: "#8d8765", wingColor: "#8d8765", accentColor: "#2f3331", engineColor: "#4a453d", roughness: 0.8, strobeLights: false}, "Three-view drawing, published widths and photographs · external shape");
add("Russia", "Helicopter", "mi28", "Mi-28N", 16.85, 4.9, attackHelicopter, russianRotors,
    "Measured stepped cockpit with flat panes, nose sensor, sight turret, chin gun, large engine nacelles, stub wings with stores, tail wheel and a five-blade rotor, in green and tan. Fuselage length excludes rotor sweep.",
    {airframe: "mi28n", rootChord: 1.2, nationalMarkings: true, rotorDiameter: 17.2, rotorBlades: 5, bodyColor: "#5d6b52", wingColor: "#5d6b52", accentColor: "#2c2f2a", engineColor: "#3f3d36", roughness: .78, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Helicopter", "ka52", "Ka-52 Alligator", 13.5, 7.3, {...attackHelicopter, cockpitStyle: "helicopter"}, russianRotors,
    "Wide side-by-side cockpit, radar nose, nose turret, side gun, engine nacelles with side exhausts, wings with stores, two opposite-turning rotors and a tail without a rotor, measured on side photographs, in camouflage. Fuselage length excludes rotor sweep.",
    {airframe: "ka52", rootChord: 1.5, diameter: 2.2, bodyHeight: 0.95, cockpitPosition: 65, cockpitLength: 40, cockpitWidth: 98, rotorHeight: 0.85, nationalMarkings: true, rotorLayout: "coaxial", rotorDiameter: 14.5, rotorBlades: 3, bodyColor: "#6d7550", wingColor: "#6d7550", accentColor: "#7f9c98", engineColor: "#3f3d36", roughness: .78, strobeLights: false}, "Side photographs · external shape");
add("Russia", "Helicopter", "ka27", "Ka-27 Helix", 11.3, 3, {...helicopter, bodyStyle: "transport"}, russianRotors,
    "Measured compact cabin with large nose windows, round engine intakes, chin radome, two opposite-turning rotors on one mast, four landing gear legs and tail end plates. Fuselage length excludes rotor sweep.",
    {airframe: "ka27", tailSpan: 3.8, finHeight: 1.3, windowCount: 2, diameter: 2.9, finCant: 0, nationalMarkings: true, rotorLayout: "coaxial", tailStyle: "twin", rotorDiameter: 15.9, rotorBlades: 3, bodyColor: "#98a5a8", wingColor: "#98a5a8", accentColor: "#4c575b", engineColor: "#4b4a47", roughness: .7, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Helicopter", "mi26", "Mi-26 Halo", 33.73, 3, helicopter, russianRotors,
    "Measured heavy transport with a framed flight deck, domed dust separators, side exhausts, round windows, loading ramp, twin-wheel landing gear and an eight-blade rotor, in gray. Fuselage length excludes rotor sweep.",
    {airframe: "mi26", engineDiameter: 1.3, windowCount: 8, diameter: 5, windowEnd: 53, windowShape: "round", nationalMarkings: true, rotorDiameter: 32, rotorBlades: 8, bodyColor: "#8f9aa0", wingColor: "#8f9aa0", accentColor: "#3a4145", engineColor: "#4b4a47", roughness: .72, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Drone", "orion", "Orion / Inokhodets", 8, 16, drone, "https://kronshtadt.ru/",
    "Propeller drone with a white nose cover, slender hull, long wings, V-tail and a two-blade propeller. The outline is an estimate from photographs. Markings are approximate.",
    {airframe: "orion", rootChord: 1.5, nationalMarkings: true, engineType: "turboprop", engineCount: 1, bodyColor: "#8d999e", wingColor: "#8d999e", accentColor: "#d5d9d8", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Russia", "Drone", "s70", "S-70 Okhotnik · demonstrator", 14, 19, wing, UAC + "military/",
    "Large flying wing with a kite-shaped center, one intake above the nose and a round exhaust, in gray. The outline is an estimate from photographs and approximate sizes.",
    {airframe: "s70", engineDiameter: 1.1, diameter: 3.5, engineType: "jet", flyingWingShape: "lambda", engineMount: "integrated", intakeStyle: "top", nationalMarkings: true, engineCount: 1, bodyColor: "#7f8b91", wingColor: "#7f8b91", accentColor: "#4c565b", engineColor: "#5c5751", roughness: .7, strobeLights: false}, "Three-view drawing and photographs · external shape");

// Iran includes indigenous types and identifiable imported families. These are
// historical/operator presets, not a claim that a particular airframe is active.
const sand = {bodyColor: "#9b9579", wingColor: "#9b9579", engineColor: "#898774", accentColor: "#70795f"};
for (const [id, label, role, {description, ...own} = {}] of [["f14", "F-14A Tomcat", "Fighter / attack", {airframe: "f14a_iran", bodyColor: "#c7aa7c", wingColor: "#c7aa7c", wingLowerColor: "#b8bcba", accentColor: "#2f3231", engineColor: "#5c5751",
        description: "Measured Tomcat airframe with its wings forward, in sand, brown and green camouflage with a gray belly. The pattern and the markings are approximate."}], ["f4", "F-4E Phantom II", "Fighter / attack", {airframe: "f4e_iran", bodyColor: "#c7aa7c", wingColor: "#c7aa7c", wingLowerColor: "#b8bcba", accentColor: "#2f3231", engineColor: "#5c5751",
        description: "Measured Phantom airframe in sand, brown and green camouflage with a gray belly. The pattern and the markings are approximate."}],
    ["f5e", "F-5E Tiger II", "Fighter / attack", {airframe: "f5e_iran", bodyColor: "#b8935c", wingColor: "#b8935c", wingLowerColor: "#a5aeb0", accentColor: "#24282b", engineColor: "#5c5854",
        description: "Measured F-5E airframe in the sand, green and brown camouflage of photographs. Markings are approximate."}], ["mig29", "MiG-29", "Fighter / attack", {airframe: "mig29_iran", bodyColor: "#9bb7c1", wingColor: "#9bb7c1", wingLowerColor: "#9bb7c1", accentColor: "#4a5257", engineColor: "#5c5751",
        description: "Measured MiG-29 airframe with dark fin caps, in the light blue, sand and green camouflage of photographs. Markings are approximate."}], ["su24", "Su-24MK", "Fighter / attack", {airframe: "su24_iran", bodyColor: "#c2a87c", wingColor: "#c2a87c", wingLowerColor: "#a9bcc4", accentColor: "#3a3833", engineColor: "#5c5751",
        description: "Measured Su-24 airframe with its wings forward, in sand, brown and green camouflage with a light blue belly. The pattern and the markings are approximate."}],
    ["c130h", "C-130H Hercules", "Transport", {airframe: "c130h_iran", bodyColor: "#c2a26b", wingColor: "#c2a26b", wingLowerColor: "#c2a26b", accentColor: "#26272a", engineColor: "#4a4846",
        description: "Measured Hercules airframe with a black radome, wing tanks and four-blade propellers, in the sand and brown camouflage of photographs. Markings are approximate."}],
    ["p3", "P-3F Orion", "Patrol / reconnaissance", {airframe: "p3f_iran", bodyColor: "#a3adb0", wingColor: "#a3adb0", accentColor: "#4c565b", engineColor: "#4d4b47",
        description: "Measured Orion airframe in gray over a light belly. The paint and the markings are approximate."}], ["yak130", "Yak-130", "Trainer", {airframe: "yak130_iran", bodyColor: "#b7a27c", wingColor: "#b7a27c", wingLowerColor: "#a9b9c1", accentColor: "#3a3833", engineColor: "#5c5751",
        description: "Measured Yak-130 airframe in sand, brown and green camouflage with a light belly. The pattern and the markings are approximate."}],
    ["ch47", "CH-47C Chinook", "Helicopter", {airframe: "ch47c_iran", bodyColor: "#cfc3a4", wingColor: "#cfc3a4", accentColor: "#2f302a", engineColor: "#5d5a4d",
        description: "Measured Chinook hull with plain engine intakes, in the sand and olive camouflage of photographs. Markings are approximate."}]]) {
    const parent = catalog.find(item => item.id === `mil-${id}`);
    derivative("Iran", role, `iran-${id}`, `${label} · Iranian scheme`, id, parent.reference.source,
        description ?? `${parent.reference.description} Generic Iranian colors; operator details approximate.`, {...sand, ...own});
}
derivative("Iran", "Fighter / attack", "saeqeh", "HESA Saeqeh", "f5e", "https://irannewsdaily.com/wp-content/uploads/2023/04/1402-01-28.pdf",
    "Measured F-5 airframe with two canted fins and box intakes, in dark blue and yellow. Markings are approximate.",
    {airframe: "saeqeh", rootChord: 3.3, tailChord: 1.9084, finHeight: 2.3488, finChord: 2.6424, engineDiameter: 0.55, engineLength: 2.3488, diameter: 1.2, canopyHeight: 0.65, sweep: 32, tailStyle: "twin", finCant: 20, tipMissiles: false, length: 14.03, bodyColor: "#18233a", wingColor: "#18233a", wingLowerColor: "#8e979c", accentColor: "#14171a", engineColor: "#5c5854"});
derivative("Iran", "Fighter / attack", "kowsar", "HESA Kowsar · two seat", "f5e", "https://irannewsdaily.com/wp-content/uploads/2023/04/1402-01-28.pdf",
    "Measured F-5 airframe with the longer two-seat cockpit of the F-5F, in dark blue and yellow. Markings are approximate.",
    {airframe: "kowsar", rootChord: 3.3, tailChord: 1.9084, finHeight: 2.3488, finChord: 2.6424, engineDiameter: 0.55, engineLength: 2.3488, diameter: 1.2, cockpitLength: 74, canopyHeight: 0.65, canopyFrame: "tandem", sweep: 32, tipMissiles: false, length: 15.72, bodyColor: "#18233a", wingColor: "#18233a", wingLowerColor: "#dd9f1e", accentColor: "#14171a", engineColor: "#5c5854"});
add("Iran", "Trainer", "yasin", "HESA Yasin", 12.3, 10.4, {...trainer, ...sand, engineCount: 2}, iran,
    "Two-seat trainer with a large canopy, engines at the sides of the hull, a high straight wing and a deep tail, measured on a side photograph, in the green of the first aircraft. Widths and markings are approximate.",
    {airframe: "yasin", rootChord: 3.1, tailChord: 1.5925, finHeight: 1.96, finChord: 2.205, engineDiameter: 0.65, engineLength: 1.96, diameter: 1.5, sweep: 18, tailPosition: 84.0305, nationalMarkings: true, engineCount: 2, bodyColor: "#55735a", wingColor: "#55735a", accentColor: "#22272a", engineColor: "#5c5751", roughness: .7, strobeLights: false}, "Side photographs · external shape");
add("Iran", "Trainer", "pc7iran", "Pilatus PC-7 · Iranian scheme", 9.78, 10.4, {...trainer, ...sand}, "https://www.pilatus-aircraft.com/en/pc-7",
    "Measured trainer with a tandem canopy, low straight wing, exhaust stubs and a three-blade propeller, in sand, brown and green. The pattern and the markings are approximate.",
    {airframe: "pc7_iran", rootChord: 1.8, engineDiameter: 0.65, engineLength: 0.8, noseLength: 32, tailRadius: 0, sweep: 2, engineMount: "nose", intakeStyle: "none", nationalMarkings: true, engineType: "turboprop", bodyColor: "#c2ab7c", wingColor: "#c2ab7c", wingLowerColor: "#a9b4b8", accentColor: "#26272a", engineColor: "#5c5751", roughness: .7, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Iran", "Helicopter", "ah1jiran", "AH-1J SeaCobra · Iranian scheme", 13.59, 3.28, {...attackHelicopter, ...sand}, "https://www.bellflight.com/products/h1",
    "Measured narrow hull with a tandem cockpit, chin gun, side engine housings, stub wings with launchers, two-blade rotor and landing skids, in desert tan. Fuselage length excludes rotor sweep.",
    {airframe: "ah1j_iran", rootChord: 0.9, tailChord: 0.816, finHeight: 1.224, finChord: 1.36, diameter: 1.05, nationalMarkings: true, gearStyle: "skids", rotorDiameter: 13.41, rotorBlades: 2, bodyColor: "#b6957a", wingColor: "#b6957a", accentColor: "#35332f", engineColor: "#4f463d", roughness: .8, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Iran", "Drone", "shahed129", "Shahed 129", 8, 14.2, drone, "https://dam.gcsp.ch/files/doc/iran-forward-defence-strategy-en",
    "Propeller drone with a round slender hull, sensor turret, straight wings with guided bombs, V-tail and three-blade propeller, in sand over gray. The plan is measured on a silhouette. Markings are approximate.",
    {airframe: "shahed129", rootChord: 1.5, tailSpan: 6.4, canardSpan: 7.04, tailPosition: 83.1782, nationalMarkings: true, engineType: "turboprop", engineCount: 1, bodyColor: "#c9ad78", wingColor: "#c9ad78", accentColor: "#26272a", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Three-view drawing and photographs · external shape");
add("Iran", "Drone", "mohajer6", "Mohajer-6", 5.67, 10, drone, "https://www.tehrantimes.com/news/438266/Iranian-Army-unveils-new-drone-called-Mohajer-6",
    "Propeller drone with a short hull, high wing, two tail booms joined by a high tailplane, a guided missile under each wing and a three-blade propeller, measured on a side photograph, in cream. Markings are approximate.",
    {airframe: "mohajer6", rootChord: 1.35, tailSpan: 3.7, finHeight: 0.85, diameter: 0.7, tailStyle: "boom", finCant: 0, tailPosition: 84.8031, nationalMarkings: true, engineType: "turboprop", engineCount: 1, bodyColor: "#d3ceb9", wingColor: "#d3ceb9", accentColor: "#2c4f86", engineColor: "#5c5751", roughness: .6, strobeLights: false}, "Side photographs · external shape");

export const MILITARY_PRESETS = catalog;
