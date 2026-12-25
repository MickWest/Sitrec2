// Civil and utility rotorcraft families. The fuselage is an editable visual
// approximation; rotor diameter is not the overall turning-rotor envelope.
const base = {bodyStyle: "helicopter", diameter: 1.7, bodyHeight: 1.08, noseLength: 23, tailLength: 26,
    cockpitStyle: "helicopter", cockpitPanes: 4, cockpitPosition: 62, cockpitLength: 40, cockpitWidth: 98, cockpitPillar: 4,
    wings: false, span: 3, winglet: 0, tailStyle: "conventional", tailPosition: 83, tailSweep: 8, finSweep: 24,
    engineType: "none", engineMount: "top", engineCount: 1, engineDiameter: 0.45, engineLength: 1.3,
    rotorLayout: "single", rotorPosition: 34, rotorHeight: 0.45, rotorBlades: 3,
    windows: true, windowCount: 2, windowStart: 26, windowEnd: 43, windowWidth: 0.48, windowHeight: 0.55, windowLevel: 0.1, windowShape: "square",
    gear: true, gearStyle: "skids", gearHeight: 0.35, doors: false, livery: "stripe", bodyColor: "#e4e8e7", wingColor: "#c5cdd1", accentColor: "#bb4039"};
const entries = [];
const drawn = description => ({quality: "Three-view drawing and photographs · external shape", description});
const photographed = description => ({quality: "Side photographs · external shape", description});
// A type with an airframe has a measured shape: see airframes/. Its other values set the older adjustable shape.
const paint = (bodyColor, accentColor, more = {}) => ({bodyColor, wingColor: bodyColor, accentColor, engineColor: "#56524c", ...more});
function add(id, name, length, rotorDiameter, blades, source, changes = {}, measured) {
    entries.push({id: `heli-${id}`, name, category: "Helicopters · civil & utility", region: "General", role: "Helicopter",
        parameters: {...base, length, rotorDiameter, rotorBlades: blades, tailSpan: rotorDiameter * 0.22, tailChord: length * 0.06,
            finHeight: length * 0.10, finChord: length * 0.11, ...changes},
        reference: {length, wingspan: rotorDiameter, spanLabel: "rotor diameter", lengthLabel: "fuselage",
            quality: measured?.quality ?? "Approximate family proportions", source,
            description: measured ? measured.description + " No particular operator livery is represented." : "Civil family reference. Fuselage, glazing and equipment are editable visual approximations; no particular operator livery is represented."}});
}
add("r22", "R22-style · two-seat piston", 6.6, 7.67, 2, "https://www.robinsonheli.com/",
    {airframe: "r22", diameter: 1.35, windowCount: 1, cockpitLength: 48, gearHeight: 0.28, ...paint("#e8e6dc", "#47534f")},
    photographed("Measured on side photographs: bubble cabin, open engine bay with the cooling fan, tall mast fairing, thin rising tail boom and two-blade rotor."));
add("r44", "R44-style · four-seat piston", 9.0, 10.06, 2, "https://www.robinsonheli.com/",
    {airframe: "r44", diameter: 1.55, cockpitLength: 45, ...paint("#b23a2b", "#e9e4d6")},
    photographed("Measured on side photographs: four-seat cabin with a wide windshield, tall mast fairing, tail boom, one-sided tailplane and two-blade rotor."));
add("r66", "R66-style · light turbine", 9.0, 10.06, 2, "https://www.robinsonheli.com/",
    {airframe: "r66", diameter: 1.65, ...paint("#5e2230", "#d9bf85")},
    photographed("Measured on side photographs: wider five-seat cabin, engine deck with cooling louvers, tall mast fairing, tail boom and two-blade rotor."));
add("bell206", "Bell 206-style · light utility", 9.6, 10.16, 2, "https://www.bellflight.com/",
    {airframe: "bell206", diameter: 1.65, noseLength: 21, stabilizerPosition: 71, tailChord: .43, tailTaper: .96, tailSweep: 0, tailDihedral: 0, ...paint("#e9ebe8", "#2f5f8c")},
    drawn("Measured cabin with chin and eyebrow panes, engine deck with two bent exhausts, mid-boom tailplane, swept fin and two-blade rotor."));
add("bell407", "Bell 407-style · utility", 10.6, 10.67, 4, "https://www.bellflight.com/products/bell-407",
    {airframe: "bell407", diameter: 1.8, engineType: "jet", windowCount: 3, ...paint("#e9ebe8", "#a5333a")},
    drawn("Measured longer cabin with three side windows, blunt engine deck, tailplane with end plates, swept fin and four-blade rotor."));
add("bell505", "Bell 505-style · light cabin", 10.5, 11.28, 2, "https://www.bellflight.com/products/bell-505",
    {airframe: "bell505", diameter: 1.8, cockpitLength: 49, cockpitHeight: 1.15, ...paint("#a92f33", "#ece9e2")},
    photographed("Measured on side photographs: wraparound windshield, round engine deck with one exhaust, high tail boom, swept fin and two-blade rotor."));
add("h125", "H125-style · utility single", 10.93, 10.69, 3, "https://www.airbus.com/en/products-services/helicopters/civil-helicopters/h125/h125-technical-information",
    {airframe: "h125", diameter: 1.9, engineType: "jet", windowCount: 3, ...paint("#22396a", "#e6e8e8")},
    photographed("Measured on side photographs: rounded nose with lower side windows, engine cowl with one exhaust, tail boom, tailplane, swept fin and three-blade rotor."));
add("h130", "H130-style · sightseeing", 10.68, 10.69, 3, "https://www.airbus.com/en/products-services/helicopters/civil-helicopters/h130",
    {airframe: "h130", tailRotorStyle: "ducted", tailRotorRatio: 10, diameter: 2.1, cockpitLength: 46, windowCount: 3, ...paint("#2447a0", "#c5343a")},
    photographed("Measured on side photographs: wide cabin with a full-height windshield, engine cowl, forward-swept landing skids and a shrouded tail rotor."));
add("h135", "H135-style · medical / police twin", 10.2, 10.4, 4, "https://www.airbus.com/en/products-services/helicopters/civil-helicopters/h135",
    {airframe: "h135", tailRotorStyle: "ducted", tailRotorRatio: 10, diameter: 2, engineType: "jet", engineCount: 2, sensorTurret: true, ...paint("#e7c62c", "#ad3a34")},
    drawn("Measured egg-shaped cabin with chin panes, engine deck with two side exhausts, thin tail boom, end plates and a shrouded tail rotor."));
add("h145", "H145-style · rescue twin", 11.7, 10.8, 5, "https://www.airbus.com/en/products-services/helicopters/civil-helicopters/h145",
    {airframe: "h145", tailRotorStyle: "ducted", tailRotorRatio: 10, diameter: 2.2, engineType: "jet", engineCount: 2, windowCount: 3, ...paint("#c0392f", "#eceae4")},
    photographed("Measured on side photographs: radar nose, long cabin with clamshell rear doors, engine deck, shrouded tail rotor with a tall fin and five-blade rotor."));
add("h160", "H160-style · medium twin", 13.96, 13.4, 5, "https://www.airbus.com/en/products-services/helicopters/civil-helicopters/h160",
    {airframe: "h160", tailRotorStyle: "ducted", tailRotorRatio: 10, diameter: 2.4, engineType: "jet", engineCount: 2, gearStyle: "tricycle", windowCount: 4, ...paint("#e9ebea", "#46525c")},
    photographed("Measured on side photographs: dark window band, high engine deck, two-level tailplane, canted shrouded tail rotor and five swept-tip blades."));
add("aw109", "AW109-style · light executive twin", 11.46, 10.83, 4, "https://helicopters.leonardo.com/en/products/aw109-grandnew",
    {airframe: "aw109", diameter: 1.9, engineType: "jet", engineCount: 2, gearStyle: "tricycle", ...paint("#e7e9e8", "#275e7a")},
    drawn("Measured slim nose and cabin, raised rotor pylon, two engine cowls, tapered tail cone, swept fin and four-blade rotor."));
add("aw139", "AW139-style · medium transport", 13.8, 13.8, 5, "https://helicopters.leonardo.com/en/products/aw139",
    {airframe: "aw139", diameter: 2.6, engineType: "jet", engineCount: 2, gearStyle: "tricycle", windowCount: 4, windowShape: "round", ...paint("#26356b", "#d8dbdc")},
    photographed("Measured on a side photograph: long cabin, wheel sponsons, high engine deck with side exhausts, rising tail boom and five-blade rotor."));
add("s76", "S-76-style · executive / offshore", 13.2, 13.41, 4, "https://www.lockheedmartin.com/en-us/products/sikorsky-s-76-helicopter.html",
    {airframe: "s76", diameter: 2.5, engineType: "jet", engineCount: 2, gearStyle: "tricycle", windowCount: 4, ...paint("#eceae4", "#a5333a")},
    drawn("Measured pointed nose with chin windows, long low cabin, wide engine deck with a rotor pylon, tapered tail cone, swept fin and four-blade rotor."));
add("s92", "S-92-style · offshore / rescue", 17.1, 17.17, 4, "https://www.lockheedmartin.com/en-us/products/sikorsky-s-92-helicopter.html",
    {airframe: "s92", diameter: 3.2, engineType: "jet", engineCount: 2, engineDiameter: 0.7, engineLength: 2, gearStyle: "tricycle", windowCount: 6, windowShape: "round", rotorHeight: 0.8, ...paint("#eceae4", "#b8352f")},
    photographed("Measured on side photographs: tall cabin with square windows, two engine nacelles, fuel sponsons, tail boom, one-sided tailplane and four-blade rotor."));
add("cougar", "AS532 SC Cougar · maritime camera", 14.1, 15.6, 4,
    "https://revistamarina.cl/revistas/1989/4/gjordana.pdf", {
        cougarCabin:true, cameraFollowsLook:false, diameter:2.24, bodyHeight:2.19/2.24,
        rotorPosition:100*(7.05-2.821)/14.1, rotorHeight:.55, tailRotorRatio:100*3.05/15.6,
        engineType:"jet", engineCount:2, gear:false, gearStyle:"tricycle", windowCount:5,
        sensorTurret:true, landingLights:false, strobeLights:false, livery:"none",
        bodyColor:"#99a5ad", accentColor:"#748491", roughness:.51,
    });
export const HELICOPTER_PRESETS = entries;
