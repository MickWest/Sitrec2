import {PRESETS as aircraft} from "./parameters.js";
import {HELICOPTER_PRESETS} from "./helicopterPresets.js";
import {SHIP_PRESETS} from "./shipParameters.js";
import {airlinePaint} from "./airlineLiveries.js";

// Start with Object Designer's editable families. Dimensions below describe the
// whole aircraft, so allow for winglets and rotor overhang in the controls.
// These designs keep the adjustable shape, so a measured shape of their family does not come with its values.
const adjustable = ({airframe,nationalMarkings,tipMissiles,...values}) => values;
const families = new Map([...aircraft,...HELICOPTER_PRESETS,...SHIP_PRESETS].map(p => [p.id,adjustable(p.parameters)]));
const gray = (bodyColor, wingColor = bodyColor) => ({bodyColor,wingColor,wingLowerColor:wingColor,engineColor:bodyColor});
const pusher = {droneStyle:"fixedwing", gear:true, wingShoes:3};
const variants = {
    "737-max-8-legacy":[null,{...airlinePaint("british"), engineColor:"#1c396b", bodyStyle:"transport", diameter:3.76,
        bodyHeight:1.06, noseProfile:"airliner", noseLength:13.4, tailLength:27, tailRadius:0,
        cockpitStyle:"airliner", cockpitPosition:63, cockpitLength:32,
        wingPlanform:"cranked", span:34.162, rootChord:7.55, wingPosition:40, wingHeight:-.55, taper:.22,
        sweep:28, dihedral:5.5, wingPanels:true, fairings:true, winglet:2.2, wingletCant:21, wingletStyle:"split",
        tailPosition:81, tailSpan:14.35, tailChord:4.53, tailSweep:33, tailDihedral:7, tailTaper:.29,
        finHeight:8, finChord:7.2, finSweep:39, engineType:"jet", engineCount:2, engineMount:"wing",
        engineOffset:2.55, engineDrop:.41, engineSpacing:28, engineDiameter:2.64, engineLength:4.25,
        wingColor:"#c7cbce", wingLowerColor:"#939a9e", gearStyle:"ngPair", gearHeight:.85,
        gearTrack:5.72, gearWheelbase:15.6, windows:true, windowCount:46, windowStart:15, windowEnd:84,
        windowWidth:.27, windowHeight:.42, windowLevel:.43, doors:true, gear:false}],
    "a340-600-legacy":["a340-600",{demoBands:true,accentColor:"#292463", span:61.405, bodyColor:"#f3f6fa"}],
    "legacy-a10":["mil-a10",{airframe:"adjustable",nationalMarkings:false,...gray("#abb4ba","#bbc2c6"),paintContrast:.12,accentColor:"#56646e"}],
    "legacy-ac690":["kingair",{commanderCabin:true, commanderAirframe:true, asymmetricPanes:true,
        wingHeight:.67, wingPosition:44.5, dihedral:4.02, sweep:0, taper:.37, rootChord:2.39, twist:0, thickness:15.7,
        winglet:0, diameter:1.42, bodyHeight:1.2, noseLength:23.4, tailLength:48, tailRadius:5,
        cockpitPosition:62, cockpitLength:31, cockpitStyle:"transport",cockpitPanes:4,cockpitPillar:5,cockpitEyebrows:true,
        windowCount:3, windowWidth:.398, windowLevel:.36, windowStart:24.8, windowEnd:40, windowShape:"square", windowHeight:.41,
        tailStyle:"conventional", tailPosition:92, tailSpan:6.02742, tailSweep:10.7, tailDihedral:8.25, tailChord:1.396, tailTaper:.213,
        finHeight:2.6066, finChord:1.88, finSweep:24.8, finTaper:.438,
        engineSpacing:33.1, engineDiameter:.8, engineDrop:.864, engineLength:3.59, engineOffset:-.6, propDiameter:2.36, propBlades:3,
        gearWheelbase:5.36, gearTrack:4.699, gearHeight:1.478, tireScale:160, engineColor:"#204987",accentColor:"#1c3c6b"}],
    "legacy-bell206":["heli-bell206",{rangerCabin:true, engineColor:"#f1f4f8", length:9.6, rotorDiameter:10.16, rotorPosition:26.77,
        cockpitPosition:64,cockpitLength:31,noseLength:18,tailPosition:88,finTaper:.61,finChord:.72,finHeight:1.03,finSweep:24,
        windowCount:2, windowStart:20,windowEnd:39,windowLevel:.22,windowWidth:.78,windowHeight:.63,
        diameter:1.45, rotorHeight:.68, gearHeight:.405, tailRotorRatio:16.7, livery:"solid",accentColor:"#4b5460", bodyColor:"#f3f4ef", wingColor:"#efefed"}],
    // mil-fa18e has a measured shape. This older model keeps its adjustable shape and its own values.
    "legacy-fa18f":["mil-fa18e",{...gray("#77878f","#929fa2"), airframe:"adjustable", nationalMarkings:false, tipMissiles:false, canardSpan:5.9928, roughness:.7, noseLength:35, cockpitLength:84, cockpitPosition:90,
        hornetDetails:true, displayTanks:true, blendedRoots:true, diameter:1.53, bodyHeight:.98, inletHeight:-.46, forebody:0,
        finCap:9, intakeCorners:.86, engineDiameter:1.125, canopyHeight:.79, canopyFrame:"tandem", cockpitWidth:68, cockpitPillar:7,
        wingGlove:9.1, wingHeight:.101, rootChord:5.24,wingPosition:52.7, sweep:26, taper:.31, dihedral:-1.81, wingPanels:true,
        tailSpan:7.02,tailChord:3.85,tailSweep:38.5,tailTaper:.3,tailDihedral:-.2,tailPosition:77.9,
        finSpacing:28.6,finChord:2.97,finSweep:42,finTaper:.425,finHeight:2.55,finCant:18.5,
        livery:"tail",accentColor:"#1c2730",beaconLights:false}],
    // mil-f15c has a measured shape. The older model keeps its adjustable shape and its own values.
    "legacy-f15":["mil-f15c",{airframe:"adjustable", nationalMarkings:false, finCant:0, finChord:3.492, engineLength:3.104, roughness:.7, beaconLights:true,
        ...gray("#a0abb9","#a1aeba"), paintContrast:.41,accentColor:"#798490", blendedRoots:true, inletHeight:-.14, forebody:12, finCap:5, intakeCorners:.89, cockpitLength:63, canopyHeight:.62,
        wingHeight:.5, wingPosition:45, sweep:42, rootChord:7.4, taper:.22, wingPanels:true,
        tailSpan:7.3, tailChord:3.45, tailSweep:45, tailDihedral:-5, tailPosition:78.55,
        finHeight:3.34, finSpacing:46, finTaper:.45, engineDiameter:1.49}],
    "legacy-lear75":["business",{...gray("#fafaf8"), livery:"solid",cockpitStyle:"airliner4", cockpitPosition:82,cockpitHeight:1.35, diameter:1.68, rootChord:3.15,
        wingPosition:47, sweep:16, winglet:.79, wingletCant:24, span:14.782, wingPanels:true,
        windowCount:7, windowStart:24, windowEnd:60, windowLevel:.29, windowWidth:.34, windowHeight:.49,
        cockpitLength:42, noseLength:22, tailSpan:5.46, tailChord:1.8, tailPosition:78.7,
        tailSweep:27, finHeight:2.9, finChord:2.97, engineLength:2.5, engineDiameter:.99,
        engineOffset:.34,accentColor:"#6d7e85", roughness:.27}],
    "legacy-mig29":["mil-mig29",{...gray("#cbd1cf","#c5cdca"), airframe:"adjustable", nationalMarkings:false, beaconLights:true, roughness:.7, diameter:2, paintContrast:.5,accentColor:"#616568", blendedRoots:true, inletHeight:-.68, forebody:14, finCap:9, intakeCorners:.72, cockpitLength:53, cockpitPosition:80,
        wingGlove:6.7, wingHeight:.11, wingPosition:44, sweep:40, rootChord:5.85, taper:.28,
        wingPanels:true, tailPosition:76.68, tailSpan:7.52, tailSweep:44, tailChord:2.72, finSpacing:41,
        finCant:7, finTaper:.47, engineDiameter:1.26}],
    "legacy-mq9-loaded":["mil-mq9",{airframe:"adjustable",nationalMarkings:false,...pusher,podPairs:3}],
    "legacy-mq9-clean":["mil-mq9",{airframe:"adjustable",nationalMarkings:false,...pusher,podPairs:0}],
    "legacy-pa28":["piper",{livery:"belly",accentColor:"#0b523e",wheelFairings:true,tipStripe:6,finCap:47,pinstripes:true}],
    "legacy-lcs":["ship-independence",{}],
    "legacy-sr71":[null,{craftStyle:"chine",height:4.2,bodyColor:"#191e26",accentColor:"#a7332a"}],
    "legacy-shahed":[null,{craftStyle:"delta",height:.58,bodyColor:"#e9e7df",tipHeight:88}],
    "legacy-x37":[null,{craftStyle:"orbiter",height:2.54,bodyColor:"#eaeae8",accentColor:"#292c30"}],
    "legacy-saucer":[null,{craftStyle:"saucer",height:1.4,bodyColor:"#c0bfbd",accentColor:"#666a70"}],
    "legacy-tr3b":[null,{craftStyle:"triangle",height:1,bodyColor:"#19191c",lampColor:"#e2a765",lens:4,intensity:0}],
    "legacy-tr3b-lit":[null,{craftStyle:"triangle",height:1,bodyColor:"#19191c",lampColor:"#fff8ed",lens:8,intensity:1.5}],
    "legacy-light":[null,{craftStyle:"light",lampColor:"#ffffff",intensity:900}],
};
// Use parked heights only for matching poses. For aircraft in flight, preserve
// the modeled height relative to the span instead of adding the landing gear.
const reaper = "https://www.ga-asi.com/images/products/aircraft_systems/pdf/2509_MQ-9A-BLK-5_E.pdf#page=2";
const parkedHeights = {
    "legacy-ac690":4.55, "legacy-bell206":2.83, "legacy-pa28":2.2,
    "legacy-mq9-loaded":3.81, "legacy-mq9-clean":3.81,
};
const catalog = [
    ["737-max-8-legacy","737 MAX 8 BA","Boeing · 737 MAX",39.5,35.9,
        "https://www.boeing.com/Commercial/737max","Split winglets and twin underwing engines."],
    ["a340-600-legacy","A340-600","Airbus · A330 / A340",75.36,63.45,
        "https://www.aircraft.airbus.com/sites/g/files/jlcbta126/files/2025-12/AC_A340-500-600.pdf#page=40","Four-engine A340 in the original Airbus demonstrator colors."],
    ["legacy-a10","A-10","US · Fighter / attack",16.256,17.526,
        "https://www.armyaircorpsmuseum.org/a10-warthog.cfm/aircraft.cfm","Straight wings, high rear nacelles and twin fins.","US"],
    ["legacy-ac690","AC690 Rockwell","Light aircraft",13.09,14.18,
        "https://www.twincommander.com/models/690","High-wing Twin Commander 690 with extended landing gear."],
    ["legacy-bell206","Bell 206 Helicopter","Helicopters · Light",12.11,10.16,
        "https://muzej-policije.gov.hr/UserDocsImages/muzej/Periodike/WEB_ZRAKOPLOVNA_JEDINICA_MUP-a.pdf#page=66","JetRanger with a two-blade rotor. The width shown depends on blade angle.","civil","helicopter"],
    ["legacy-fa18f","F/A-18F","US · Fighter / attack",18.3,13.7,
        "https://www.boeing.com/defense/fighters-and-bombers/fa-18-super-hornet-and-ea-18-growler","Two-seat Super Hornet with outward-canted fins.","US"],
    ["legacy-f15","F-15","US · Fighter / attack",19.44,13,
        "https://www.boeing.com/defense/fighters-and-bombers/f-15ex-eagle","Single-seat Eagle. The manufacturer link shows the later two-seat family.","US"],
    ["legacy-lear75","Lear 75","Business jets",17.7,15.5,
        "https://bombardier.com/en/media/2496/download#page=2","Learjet 75 with a T-tail and rear engines."],
    ["legacy-mig29","MiG-29","Russia · Fighter / attack",17.32,11.36,
        "https://muzeumsp.pl/eksponaty/mig-29-nr-boczny-4109-kod-nato-fulcrum/","MiG-29 with blended wing roots and twin fins.","Russia"],
    ["legacy-mq9-loaded","MQ-9 (loaded)","US · Drone",10.9728,20.1168,reaper,
        "Standard wing with extended gear and simplified external pods.","US","drone"],
    ["legacy-mq9-clean","MQ-9 (clean)","US · Drone",10.9728,20.1168,reaper,
        "Clean MQ-9A with extended gear and the standard wing.","US","drone"],
    ["legacy-sr71","SR-71","US · Reconnaissance",32.73,16.94,
        "https://www.nasa.gov/wp-content/uploads/2023/04/sp-4012v8-tables.pdf#page=209","Blackbird with a long nose, chines and slender delta wing.","US"],
    ["legacy-pa28","PA-28-181","Light aircraft",7.3,10.8,
        "https://www.piper.com/wp-content/uploads/2026/01/2026_Archer_LX_Brochure.pdf#page=3","Piper Archer with a low wing and fixed tricycle gear."],
    ["legacy-shahed","Shahed Drone","Iran · Drone",3.5,2.5,null,
        "Illustrative delta-wing silhouette with approximate dimensions.","Iran","drone"],
    ["legacy-x37","X-37","Spaceplanes",8.9154,4.5466,
        "https://www.dvidshub.net/news/printable/232877","Orbital spaceplane with X-37B dimensions.","US"],
    ["legacy-saucer","Saucer","Fictional craft",5,5,null,
        "Smooth circular disc with a low dome.","civil","fictional"],
    ["legacy-tr3b","TR-3B","Fictional craft",10.4,12,null,
        "Fictional triangular craft with amber corner lights.","civil","fictional"],
    ["legacy-tr3b-lit","TR-3B (lit)","Fictional craft",10.4,12,null,
        "Fictional triangular craft with luminous corners and an optional central light.","civil","fictional"],
    ["legacy-light","Point Light","Lights",.1,.1,null,
        "A single point source. The preview represents its glow.","civil","light"],
    ["legacy-lcs","LCS","US Navy ships",127.6,31.6,
        null,"USS Independence (LCS-2). Class dimensions with estimated deck and mast heights.","US","ship"],
];

// The state of flight for the infrared preview, where it is far from that of an airliner.
const flight = {"legacy-sr71":{thermalMach:3.2,thermalAmbientK:221},"legacy-shahed":{thermalMach:.15,thermalAmbientK:288}};
export const LEGACY_PRESETS = catalog.map(([id, modelName, category, length, wingspan, source, description,
    region = "civil", vehicleType = "aircraft"]) => {
    const [family, options] = variants[id];
    const base = families.get(family);
    const size = vehicleType === "ship" ? {length,beam:wingspan} : {length,span:wingspan};
    return {
        id, modelName, name:(id === "legacy-lcs" ? "USS Independence (LCS-2)" : modelName) + " · Legacy", category, region, vehicleType, military:region !== "civil",
        parameters:{...base,vehicleType,...size,...options,...flight[id]},
        reference:{length, wingspan, height:parkedHeights[id], source, description,
            quality:source || vehicleType === "ship" ? "Reference dimensions" : "Illustrative",
            spanLabel:({ship:"beam", helicopter:"rotor diameter", fictional:"wide", light:"marker width"})[vehicleType]},
    };
});
