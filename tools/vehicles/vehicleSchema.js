import {AIRFRAME_TRAITS} from "./airframes/names.js";
import {CAR_NAMES, CHASSIS_CABS} from "./cars/names.js";
import {PARAMETER_GROUPS as AIRCRAFT_GROUPS, normalizeParameters as normalizeAircraft, readParameterFile as readAircraftFile} from "./aircraftSchema.js";
import {VEHICLE_THERMAL_GROUP, vehicleThermalDefaults} from "./thermalTags.js";
import {LIGHT_GROUP} from "./vehicleLights.js";
import {lightTypes} from "./fixtureParameters.js";
import {BRAND_GROUP} from "./vehicleLivery.js";
import {DRONE_GROUPS, BALLOON_GROUPS, isMultirotor, isBalloon} from "./aerialParameters.js";
import {KITE_GROUPS, isKite} from "./kiteParameters.js";
import {BIRD_GROUPS, isBird} from "./birdParameters.js";
import {groundKind, groundShapeGroups, isGroundObject} from "./groundParameters.js";
import {hasMeshQuality} from "./detail.js";
import {completePerson, PERSON_THERMAL} from "./personParameters.js";
import {ANIMAL_THERMAL, isAnimal} from "./animalParameters.js";
import {craftTypes, detailGroups, isMeasured, isStyledCar, legacyGroups} from "./legacyParameters.js";
import {isShip, SHIP_GROUP} from "./shipParameters.js";
export {isShip} from "./shipParameters.js";
export {isGroundObject} from "./groundParameters.js";
export {isMultirotor, isBalloon} from "./aerialParameters.js";
export {isKite} from "./kiteParameters.js";
export {isBird} from "./birdParameters.js";

const number = (key, label, min, max, step, value) => ({key, label, min, max, step, value, type: "number"});
const choice = (key, label, options, value) => ({key, label, options, value, type: "select"});
const check = (key, label, value) => ({key, label, value, type: "checkbox"});
const color = (key, label, value) => ({key, label, value, type: "color"});
// One multiplier for every dimension of an object, for a scale model. buildVehicle (vehicle.js)
// applies it to the finished model, so a part with a fixed size in metres (a door, a wheel) is
// scaled too. `log` gives the field a slider that moves by ratio, with 1 in the middle, because
// the range is four powers of ten.
const scale = {...number("overallScale", "Overall scale · ×", 0.01, 100, 0.01, 1), log: true};
export const SCALE_GROUP = {name: "Scale", open: true,
    note: "0.1 makes a 1:10 model. Mesh quality sets polygon density for the preview, scene and GLB.",
    fields: [scale, number("meshQuality", "Mesh quality · 1–5", 1, 5, 1, 3)]};
const scaleOnly = {...SCALE_GROUP, fields: [scale], note: "0.1 makes a 1:10 model."};
export const ROAD_GROUPS = [
    {name: "Body & cabin", open: true, fields: [
        choice("roadShape", "Body style", {angular:"Straight-sided",sculpted:"Rounded panels",
            ...CAR_NAMES}, "angular"),
        number("length", "Body length · m", 0.01, 18, 0.01, 4.65), number("width", "Body width · m", 0.01, 3.4, 0.01, 1.82),
        number("height", "Height · m", 0.01, 4.5, 0.01, 1.46), number("clearance", "Ground clearance · m", 0.01, 0.8, 0.01, 0.17),
        number("beltLevel", "Belt line · % height", 35, 70, 1, 54), number("cabFront", "Cabin starts · % from front", 3, 45, 1, 30),
        number("cabRear", "Cabin ends · % from front", 35, 98, 1, 82), number("cabHeight", "Cabin roof · % height", 60, 100, 1, 100),
        number("roofWidth", "Roof width · % body", 65, 100, 1, 87), number("windshieldRake", "Windscreen rake · °", 0, 60, 1, 35),
        number("rearRake", "Rear window rake · °", 0, 60, 1, 32),
    ]},
    {name: "Windows & doors", fields: [check("glazing", "Window glazing", true),
        number("sideWindows", "Side panes per side", 1, 12, 1, 2), number("pillarWidth", "Window pillars · cm", 2, 20, 0.5, 6),
        number("doorsPerSide", "Doors per side", 1, 4, 1, 2), color("glassColor", "Glass color", "#173346") ]},
    {name: "Wheels & stance", open: true, fields: [
        number("wheelRadius", "Wheel radius · m", 0.01, 0.9, 0.01, 0.34), number("tireWidth", "Tire width · m", 0.01, 0.6, 0.01, 0.24),
        number("wheelbase", "Wheelbase · % body length", 38, 82, 1, 60), number("track", "Wheel track · % body width", 68, 104, 1, 88),
        choice("axles", "Axle count", {2: "2", 3: "3", 4: "4"}, 2), check("dualRear", "Dual rear tires", false),
        number("steering", "Front-wheel steering · °", -38, 38, 1, 0),
    ]},
    {name: "Cargo & equipment", fields: [
        choice("cargoStyle", "Rear body", {none: "Passenger body", pickup: "Open pickup bed", box: "Cargo box", flatbed: "Flatbed", dump: "Tipper body", tanker: "Tank", fifthwheel: "Tractor fifth wheel", compactor: "Refuse compactor", fire: "Fire engine body", ambulance: "Ambulance body"}, "none"),
        number("cargoLevel", "Cargo top · % height", 55, 100, 1, 100), number("dumpTilt", "Tipper lift · °", 0, 55, 1, 0),
        check("roofRack", "Roof rails / equipment rack", false), check("spoiler", "Rear spoiler", false),
        check("lightbar", "Emergency lightbar", false), check("roofSign", "Taxi roof sign", false),
        check("mirrors", "Door mirrors", true), check("grille", "Front grille", true),
    ]},
    {name: "Paint & trim", fields: [color("bodyColor", "Body paint", "#526f91"), color("cargoColor", "Cargo paint", "#d7dadd"),
        color("trimColor", "Trim / stripe", "#252d36"), check("sideStripe", "Contrasting side stripe", false),
        number("roughness", "Paint roughness", 0.15, 1, 0.01, 0.38)]},
];
export const isRoad = p => p.vehicleType === "car" || p.vehicleType === "truck";
export const vehicleKind = p => p.craftStyle || isShip(p) || isGroundObject(p) || isRoad(p) || p.vehicleType === "drone" || isBalloon(p) || isKite(p) || isBird(p) ? p.vehicleType : p.rotorLayout !== "none" && p.rotorLayout ? "helicopter" : "aircraft";
const groundThermal = {name: "Thermal", note: "Estimated surface properties. Solar warming is the rise on a sunlit roof. Other materials warm by a fraction of this amount.", fields: [
    ...VEHICLE_THERMAL_GROUP.fields
        .filter(field => ["thermalAmbientK", "thermalEmissivity"].includes(field.key))
        .map(field => field.key === "thermalAmbientK" ? {...field, value: 293} : {...field, label:"Surface emissivity at reference paint"}),
    number("thermalSolarK","Solar warming · K",0,40,.5,3),
]};
const heatedGround = {...groundThermal,fields:[...groundThermal.fields,number("thermalPower","Interior / flue heating",0,1,.01,.3)]};
const craftThermal = {name: "Thermal", fields: VEHICLE_THERMAL_GROUP.fields
    .filter(field => ["thermalAmbientK", "thermalEmissivity"].includes(field.key))
    .map(field => field.key === "thermalAmbientK" ? {...field, value: 293} : field)};
const shipThermal = {...craftThermal, note: "Estimated surface temperatures. The engine load heats the funnels, the exhaust outlets and the machinery vents. Solar warming is the rise of a deck in the sun.",
    fields: [...craftThermal.fields, number("thermalPower","Engine load · fraction",0,1,.01,.6), number("thermalSolarK","Solar warming · K",0,40,.5,3)]};
// Most aircraft sliders reshape the adjustable model. A measured shape gets only those that act on it.
function measuredGroups(p) {
    const fields = [...AIRCRAFT_GROUPS, ...detailGroups(p)].flatMap(group => group.fields);
    const pick = names => Object.entries(names).map(([key, label]) => {
        const field = fields.find(f => f.key === key);
        return field && {...field, label: label || field.label};
    }).filter(Boolean);
    const has = trait => AIRFRAME_TRAITS[trait].includes(p.airframe), rotary = has("rotors");
    const size = rotary ? {rotorDiameter: "Main rotor diameter · m"} : {span: has("tipMissile") ? "Span across wingtip rails · m" : "Span · m"};
    return [
        {name: "Measured airframe", open: true, note: `Length ${rotary ? "scales the whole body" : "and span stretch the measured shape"}. Choose Adjustable shape for all the outline controls.`,
            fields: pick({airframe: "", length: "Length · m", ...size, gear: "", ...has("tipMissile") ? {tipMissiles: ""} : {}})},
        {name: "Paint & markings", open: true, fields: pick({bodyColor: "", wingColor: rotary ? "Tail surfaces" : "Wings & tail", accentColor: rotary ? "Rotor blades" : "Radome & antennas",
            engineColor: rotary ? "Engine exhausts" : "Exhaust petals", roughness: "", nationalMarkings: "", navLights: ""})},
        ...has("nozzles") ? [AIRCRAFT_GROUPS.find(group => group.name === "Jet exhaust")] : [],
    ];
}
// A styled car has its own cabin, doors and lamps, so the outline controls of the adjustable body do not act on it.
const styledCarFields = ["roadShape", "length", "width", "height", "glazing", "glassColor", "wheelRadius", "tireWidth", "steering",
    "roofRack", "spoiler", "lightbar", "roofSign", "mirrors", "grille", "bodyColor", "trimColor", "sideStripe", "roughness"];
// A cab on a chassis also has the controls of the axles and of the body behind it.
const chassisFields = [...styledCarFields.filter(key => key !== "spoiler"), "cabHeight", "wheelbase", "axles", "dualRear", "cargoStyle", "cargoLevel", "dumpTilt", "cargoColor"];
// Each kind of body offers only the rear bodies that it can show. ROAD_GROUPS has them all, because a recipe can hold any of them.
const chassisOnly = ["compactor", "fire", "ambulance"];
const withRearBodies = (groups, change) => groups.map(group => ({...group, fields: group.fields.map(field => field.key === "cargoStyle" ? {...field, options: change(field.options)} : field)}));
const adjustableRoadGroups = withRearBodies(ROAD_GROUPS, options => Object.fromEntries(Object.entries(options).filter(([key]) => !chassisOnly.includes(key))));
const styledGroups = (keys, note) => ROAD_GROUPS.map(group => ({...group, fields: group.fields.filter(field => keys.includes(field.key)), ...(group.name === "Body & cabin" ? {note} : {})}));
const styledCarGroups = styledGroups(styledCarFields, "The styled body stretches with its length, width and height. Choose Rounded panels for all the outline controls.");
const chassisGroups = withRearBodies(styledGroups(chassisFields, "The cab keeps its shape, and the chassis takes the rest of the length. Choose Rounded panels for all the outline controls."),
    options => ({...options, none: "Bare chassis", pickup: "Open bed with sides"}));

// One wall of an unheated balloon. These are estimates for sensitivity studies.
// Store only two independent fractions in the recipe.
function filmGroup(p) {
    if (!isBalloon(p)) return null;
    const foil = ["foil", "star", "heart"].includes(p.balloonShape);
    if (!foil && !["oval", "sphere"].includes(p.balloonShape)) return null;
    return {name: "Infrared film", note: "Estimates per wall. Reflectance is the remaining fraction. A closed balloon transmits through two walls. Mirror direction applies to opaque film only.", fields: [
        number("filmDeltaK", "Temperature above air · K", -100, 100, .1, 0),
        number("filmEmissivity", "Emissivity", 0, 1, .01, foil ? .05 : .8),
        number("filmTransmittance", "Transmittance", 0, 1, .01, foil ? 0 : .15),
        number("filmMirror", "Sky/ground mirror fraction", 0, 1, .01, foil ? 1 : 0),
    ]};
}

export function parameterGroups(p) {
    if (p.craftStyle) {
        const groups = legacyGroups(p);
        if (p.vehicleType==="light") return groups;
        return [scaleOnly,...groups,p.vehicleType === "fictional" ? craftThermal : VEHICLE_THERMAL_GROUP];
    }
    if (isShip(p)) {
        const extra = [];
        if (p.shipStyle === "independence" && p.trimaranDetails !== undefined)
            extra.push(check("trimaranDetails","Detailed trimaran hull and decks",true));
        if (p.shipStyle === "freedom") extra.push(check("disruptivePaint","Angular camouflage",true));
        const hull = extra.length ? {...SHIP_GROUP,fields:[...SHIP_GROUP.fields,...extra]} : SHIP_GROUP;
        return [scaleOnly,hull,shipThermal];
    }
    if (isGroundObject(p)) return [hasMeshQuality(p) ? SCALE_GROUP : scaleOnly, ...groundShapeGroups(p),
        p.groundKind === "person" ? PERSON_THERMAL : isAnimal(p.groundKind) ? ANIMAL_THERMAL : ["officeBlock","ribbedTower","house","garage","chimney"].includes(p.groundKind) ? heatedGround : groundThermal];
    if (isMeasured(p)) return [SCALE_GROUP, ...measuredGroups(p), BRAND_GROUP, LIGHT_GROUP, VEHICLE_THERMAL_GROUP];
    // Kites have their own LED controls; neither kites nor birds carry lettering.
    if(isKite(p))return [SCALE_GROUP,...KITE_GROUPS,VEHICLE_THERMAL_GROUP];
    if(isBird(p))return [SCALE_GROUP,...BIRD_GROUPS,VEHICLE_THERMAL_GROUP];
    const groups=isMultirotor(p)?DRONE_GROUPS:isBalloon(p)?BALLOON_GROUPS:isStyledCar(p)?(CHASSIS_CABS.includes(p.roadShape)?chassisGroups:styledCarGroups):isRoad(p)?adjustableRoadGroups:AIRCRAFT_GROUPS;
    const lightFields=isBalloon(p)?["lightsEnabled","lightGain"]:isMultirotor(p)?["lightsEnabled","positionLights","landingLights","strobeLights","beaconLights","lightGain","flashPeriod","flashDuration"]:null;
    const lights=lightFields?{...LIGHT_GROUP,note:isBalloon(p)?"Warm light follows the flame. Envelope glow is set in Basket, tether & glow.":"Editable status LEDs and auxiliary lights. Colors are generic visual defaults, not flight-status telemetry.",fields:LIGHT_GROUP.fields.filter(f=>lightFields.includes(f.key)).map(f=>({...f,label:({positionLights:"Motor status LEDs",landingLights:"Downward auxiliary light",strobeLights:"White strobe",beaconLights:"Red beacon"})[f.key]??f.label}))}:LIGHT_GROUP;
    const shown = p.engineType === "jet" ? groups : groups.filter(group => group.name !== "Jet exhaust");
    const film = filmGroup(p);
    return [SCALE_GROUP,...(groups === AIRCRAFT_GROUPS ? detailGroups(p).map(group => ({...group, fields: group.fields.filter(f => !f.measuredOnly)})) : []),...shown,BRAND_GROUP,lights,VEHICLE_THERMAL_GROUP,...(film ? [film] : [])];
}
// The parameters that every type of object has: the scale, the lights, the lettering and the thermal values.
function lightParameters(input) {
    const result={};
    for(const f of [...SCALE_GROUP.fields,...LIGHT_GROUP.fields,...BRAND_GROUP.fields,...VEHICLE_THERMAL_GROUP.fields]) {
        const v=input[f.key] ?? vehicleThermalDefaults(input)[f.key];
        if(f.type==="number")result[f.key]=Number.isFinite(v)?Math.max(f.min,Math.min(f.max,f.step === 1 ? Math.round(v) : v)):f.value;
        else if(f.type==="select")result[f.key]=Object.hasOwn(f.options,v)?v:f.value;
        else if(f.type==="color")result[f.key]=typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v)?v:f.value;
        else result[f.key]=typeof v==="boolean"?v:f.value;
    }
    return result;
}
function normalizeFields(input, groups, p) {
    for (const f of groups.flatMap(g => g.fields)) {
        const v = input[f.key];
        if (f.type === "number") {const n = Number.isFinite(v) ? v : f.value; p[f.key] = Math.max(f.min, Math.min(f.max, f.step === 1 ? Math.round(n) : n));}
        else if (f.type === "select") p[f.key] = Object.hasOwn(f.options, v) ? (typeof f.value === "number" ? Number(v) : v) : f.value;
        else if (f.type === "color") p[f.key] = typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : f.value;
        else p[f.key] = typeof v === "boolean" ? v : f.value;
    }
    return p;
}
export function normalizeParameters(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Vehicle parameters must be an object.");
    if (input.craftStyle) {
        const {craftStyle} = input;
        if (typeof craftStyle !== "string" || !Object.hasOwn(craftTypes,craftStyle)) throw new Error("Unknown craft style.");
        const p = {craftStyle, vehicleType:craftTypes[craftStyle], overallScale:1};
        if (p.vehicleType === "drone") p.droneStyle = "fixedwing";
        if (["fictional","light"].includes(p.vehicleType))
            Object.assign(p,{thermalProfile:"unpowered",thermalPower:0,thermalMach:0});
        if (craftStyle === "light" && input.lightType !== undefined) {
            if (typeof input.lightType !== "string" || !Object.hasOwn(lightTypes,input.lightType)) throw new Error("Unknown light type.");
            p.lightType = input.lightType;
        }
        return normalizeFields(input,parameterGroups(p),p);
    }
    if (isShip(input)) {
        // Ships saved before they had engine heat hold a power of 0 that nobody chose.
        const {thermalPower, ...rest} = input;
        return normalizeFields(input.thermalSolarK === undefined ? rest : input, parameterGroups(input), {
            vehicleType: "ship", thermalProfile: "unpowered", thermalPower: 0, thermalMach: 0,
        });
    }
    if (isGroundObject(input)) {
        if (input.groundKind === "person") input = completePerson(input);
        const p = normalizeFields(input,parameterGroups(input),{
            vehicleType:"ground",groundKind:groundKind(input),thermalProfile:"unpowered",thermalPower:0,thermalMach:0,
        });
        if (p.storeys !== undefined) {
            // A previous design or the scene's roof handle supplies total
            // eaves height. Preserve even an unusual historic floor spacing.
            const limit = ["officeBlock", "ribbedTower"].includes(p.groundKind) ? 1000 : 300;
            if (Number.isFinite(input.height) && (!Number.isFinite(input.storeyHeight) ||
                Math.abs(input.height - input.storeyHeight*p.storeys)<1e-7 && input.height<=limit))
                p.storeyHeight = Math.max(.5,Math.min(limit,input.height))/p.storeys;
            p.height = p.storeys*p.storeyHeight;
        }
        return p;
    }
    const drone=isMultirotor(input),balloon=isBalloon(input),kite=isKite(input),bird=isBird(input);
    if (!isRoad(input) && !drone && !balloon && !kite && !bird) {
        const aircraft = normalizeAircraft(input);
        // Aircraft normalization retains geometry fields only. Apply light
        // defaults here so an edited recipe always wins over its family.
        const beaconLights = aircraft.bodyStyle !== "pusher" && !["archer","warrior","diamond","cirrus"].includes(aircraft.cabinStyle);
        const landingLayout = aircraft.bodyStyle === "pusher" ? "gear" : "auto";
        return {...aircraft, vehicleType: input.vehicleType==="drone"?"drone":"aircraft",
            ...(input.vehicleType==="drone"?{droneStyle:"fixedwing"}:{}), ...lightParameters({landingLayout,beaconLights,...input})};
    }
    const defaults=balloon||kite||bird?{positionLights:false,landingLights:false,beaconLights:false,strobeLights:false}:drone?{landingLights:false,beaconLights:false,strobeLights:false}:{};
    const p = {vehicleType: input.vehicleType, ...(drone?{droneStyle:"multirotor"}:{}), ...lightParameters({...defaults,...input})};
    normalizeFields(input, drone?DRONE_GROUPS:balloon?BALLOON_GROUPS:kite?KITE_GROUPS:bird?BIRD_GROUPS:ROAD_GROUPS, p);
    const film = filmGroup(p);
    if (film) {
        normalizeFields(input, [film], p);
        p.filmTransmittance = Math.min(p.filmTransmittance, 1 - p.filmEmissivity);
    }
    if(isRoad(p)) {
        // The adjustable body has no compactor, fire or ambulance body. A box takes its place.
        if (!isStyledCar(p) && chassisOnly.includes(p.cargoStyle)) p.cargoStyle = "box";
        p.cabRear = Math.max(p.cabFront + 18, p.cabRear);
        p.wheelRadius = Math.min(p.wheelRadius, p.height * 0.31, p.length / (p.axles * 3.3));
        p.clearance = Math.min(p.clearance, p.wheelRadius * 1.2);
    } else if(drone) {
        // Expand the frame when a larger propeller would intersect its neighbor.
        // Guard rims need more separation than an unguarded rotor disc.
        const clearance=p.rotorGuards?1.14:1.03;
        const minSpan=p.rotorDiameter*clearance/(p.rotorCount===4?1:Math.sin(Math.PI/p.rotorCount));
        if (p.droneBody === "hybrid") {
            const spacing = p.rotorCount===8 ? .29 : 1/(p.rotorCount/2-1);
            p.armSpan = Math.max(p.armSpan,p.width,p.rotorDiameter*clearance/spacing);
            p.armLength = Math.max(p.armLength,p.length*.85,p.rotorDiameter*clearance);
        } else {
            p.armSpan = Math.max(p.armSpan,p.width,minSpan);
            p.armLength = Math.max(p.armLength,p.length*.85,minSpan);
        }
        p.armRise=Math.max(p.armRise,-p.height*.20);
        p.armThickness=Math.min(p.armThickness,p.rotorDiameter*.2);
    }
    return p;
}
export function parameterFile(parameters, name = "My vehicle") {
    return {format: "sitrec-procedural-vehicle", version: 1, name: String(name).slice(0, 100), parameters: normalizeParameters(parameters)};
}
export function readParameterFile(data) {
    if (data?.format === "sitrec-procedural-aircraft") {
        const legacy = readAircraftFile(data); return parameterFile(legacy.parameters, legacy.name);
    }
    if (!data || data.format !== "sitrec-procedural-vehicle" || data.version !== 1 || !data.parameters ||
        typeof data.parameters !== "object" || Array.isArray(data.parameters) || (!Object.hasOwn(craftTypes,data.parameters.craftStyle) &&
        !["car", "truck", "aircraft","drone","balloon","kite","bird","ground","ship"].includes(data.parameters.vehicleType)))
        throw new Error("Choose an Object Designer or legacy Aircraft Designer parameter file (version 1).");
    return parameterFile(data.parameters, typeof data.name === "string" ? data.name : "Imported vehicle");
}
