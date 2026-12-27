import {BackSide, Box3, BufferGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Mesh, MeshStandardMaterial, PlaneGeometry, RingGeometry, Vector3} from "three";
import {isAnimal} from "./animalParameters.js";

// Cheap generator metadata only. The radiometric implementation is loaded by the preview.
export const VEHICLE_THERMAL_GROUP = {name: "Thermal", note: "Estimated equilibrium surface temperatures. Power is a family load coordinate, not a calibrated throttle. Camera settings belong to IR preview.", fields: [
    {key: "thermalProfile", label: "Propulsion / material profile", type: "select", value: "auto", options: {auto: "Automatic family estimate", high_bypass_turbofan: "Turbofan", fighter: "Dry jet", piston: "Piston", turboprop: "Turboprop", turboshaft: "Turboshaft", electric: "Electric", unpowered: "Unpowered", latex: "Latex envelope", foil: "Metallized envelope", lantern: "Lantern", hotair: "Hot-air envelope", road_combustion: "Road combustion"}},
    {key: "thermalPower", label: "Engine power · fraction", type: "number", min: 0, max: 1, step: .01, value: .65},
    {key: "thermalMach", label: "Flight Mach number", type: "number", min: 0, max: 5, step: .01, value: .82},
    {key: "thermalAmbientK", label: "Local ambient · K", type: "number", min: 150, max: 350, step: .1, value: 220},
    {key: "thermalEmissivity", label: "Skin emissivity · fraction", type: "number", min: 0, max: 1, step: .01, value: .85},
]};

export function visibleVehicleBounds(root) {
    root.updateMatrixWorld(true);
    const bounds = new Box3();
    root.traverseVisible(object => {
        if (object.isSkinnedMesh) {
            object.computeBoundingBox();
            bounds.union(object.boundingBox.clone().applyMatrix4(object.matrixWorld));
        } else if (object.isMesh) bounds.union(new Box3().setFromBufferAttribute(object.geometry.attributes.position).applyMatrix4(object.matrixWorld));
    });
    return bounds;
}

export function vehicleThermalDefaults(p) {
    const rotor = p.rotorLayout && p.rotorLayout !== "none";
    const prop = p.engineType === "prop", turbine = p.engineType === "turboprop";
    const road = ["car", "truck"].includes(p.vehicleType), balloon = p.vehicleType === "balloon", kite = ["kite", "bird"].includes(p.vehicleType);
    const electric = p.vehicleType === "drone" && p.droneStyle !== "fixedwing";
    const lantern = balloon && ["lantern", "boxlantern", "pagoda"].includes(p.balloonShape);
    const heatedEnvelope = balloon && ["hotair", "solar"].includes(p.balloonShape);
    const unpowered = kite || balloon && !lantern && !heatedEnvelope || p.engineType === "none" && !rotor && !electric && !p.airframe;
    const ground = road || balloon || electric;
    return {thermalPower: unpowered ? 0 : lantern ? 1 : road || heatedEnvelope ? .3 : electric ? .5 : rotor || turbine ? .7 : .65,
        thermalMach: ground || unpowered ? 0 : rotor ? .12 : prop ? .16 : turbine ? .35 : .82,
        thermalAmbientK: ground || rotor || unpowered ? 293 : prop ? 288 : turbine ? 265 : 220, thermalEmissivity: electric ? .9 : .85};
}

// Use actual generator part names. Paint colors alone say little about IR
// emissivity, and a polished rim and a road tire share the same wheel.
function groundSurface(name,kind) {
    if (name === "Lit windows") return "lit_glass";
    if (/windows|insulator strings|insulator sheds|glass insulators|porcelain/i.test(name)) return "glass";
    if (/lens/i.test(name)) return "lamp_lens";
    if (name === "Roof") return "roof";
    if (/^(Foliage|Planting)/.test(name)) return "foliage";
    if (name === "Roof plant") return "hvac_unit";
    if (name === "Sculpture" || /^(Tubular poles|Pole cap|Vault cap)/.test(name)) return "weathered_metal";
    if (name === "Flue lining" || name === "Chimney") return "flue";
    if (/stone|concrete|mortar|brick|plinth|coping|foundation|stack|columns|basin|shell|paving|^rim$/i.test(name)) return "masonry";
    if (/wood|timber|bark|frond/i.test(name) || kind === "woodFence") return "timber";
    if (kind === "chainLink" || kind === "railing" || /steel|galvanized|wire|plate|bracket|clamp|insulator pins/i.test(name))
        return "weathered_metal";
    if (kind === "house" || kind === "garage" || kind === "officeBlock" || /cladding|doors|facade|deck/i.test(name)) return "siding";
    return "painted_skin";
}

// Skin and clothes have very different temperatures. The names are those of the parts in person.js.
function personSurface(mesh) {
    if (mesh.parent?.name === "Phone" || mesh.parent?.name === "Camera housing") return "person_phone";
    return {Skin: "person_skin", Eyes: "person_skin", Hands: "person_hands", Hair: "person_hair", "Brows and lashes": "person_hair",
        Top: "person_top", Bottoms: "person_bottoms", Socks: "person_bottoms", Hat: "person_hat", Shoes: "person_footwear", Soles: "person_footwear",
        Buckles: "weathered_metal", Glasses: "composite"}[mesh.name] ?? "person_top";
}

const animalSurface = name => ({Coat: "animal_coat", Fur: "animal_coat", Ears: "animal_ears", "Mane and tail": "animal_hair", Eyes: "animal_skin", Nose: "animal_skin", "Bare skin": "animal_skin", Horns: "animal_hair"})[name] ?? "animal_coat";

function shipSurface(name) {
    if (/glazing/i.test(name)) return "glass";
    // The rims and roof vents of these ships are the openings of the engine exhausts.
    if (/^(Funnel outlets|Funnel rim|Roof vents)/.test(name)) return "ship_uptake";
    if (/^(Funnel|Stack)/.test(name)) return "ship_funnel";
    if (/vent|louver/i.test(name)) return "ship_vent";
    if (/\bdeck$|landing strip|hatch cover|walkway|platform|^Landing circle|roof$/i.test(name) && !/cross deck/.test(name)) return "ship_deck";
    if (/fender/i.test(name)) return "rubber";
    if (/radome|^dome/i.test(name)) return "composite";
    return "painted_skin";
}

// Parts that the rules below leave as plain paint. The first match gives the surface.
const piston = p => p.engineType === "prop" || p.craftStyle === "delta";
const rotary = p => !!p.rotorLayout && p.rotorLayout !== "none";
const engineCover = p => piston(p) ? "piston_cowl" : rotary(p) ? "helicopter_engine_bay" : "nacelle_skin";
const hotMetal = p => piston(p) ? "piston_stack" : p.engineType === "jet" ? "jet_nozzle" : "hot_outlet";
const AIRCRAFT_PARTS = [
    // The front nozzles of a vectored-thrust jet blow air from the fan.
    [/^Cold nozzle/, engineCover],
    // The openings come before the pipes around them.
    [/(exhaust|stack|nozzle) (opening|slot)/i, p => piston(p) ? "piston_stack" : p.engineType === "jet" || rotary(p) ? "jet_cavity" : "hot_outlet"],
    [/exhaust (nozzle|ring|cone|duct|stub|box|stack|surround|bevel)|(engine|inner|outer|pod|center) exhaust|^(Hot|Flat) nozzle|^Engine ring|core cowl (inner|outer)/i, hotMetal],
    [/^Exhaust (shroud|panel)/, p => rotary(p) ? "exhaust_heated_boom" : "nacelle_skin"],
    [/^(Engine (bay skin|section|shroud|housing|nacelle|cowl|cover|deck|hump|shoulder|mount fairing)|(Inner|Outer) (engine )?nacelle|Turbine cowling|(Inner|Outer) fan cowl|Cooling fan housing|Cowl slit|Cowl joint|Cowling (vent|face|trim)|Center engine duct|Engine -?\d)/, engineCover],
    // Air that has passed the cylinders or the oil cooler shows through these openings.
    [/oil cooler|^Cooling (fan )?inlet/i, p => rotary(p) ? "gearbox_fairing" : "oil_cooler"],
    [/^(Engine (intake|inlet)|Inlet( duct)?$|Intake$|Dorsal inlet)/, () => "intake_cavity"],
    [/^(Landing lamp|Roof light|Search light|Nose lamp)/, () => "lamp_lens"],
    [/^Aft ring$/, () => "jet_nozzle"], [/^Outlet$/, () => "jet_cavity"], [/^Rear hub$/, engineCover],
    [/^(Transmission (fairing|cowl)|Ducted fin motor|Rotor pylon|Mast fairing|Gearbox|Aft pylon|Forward pylon|Tail gearbox)/, () => "gearbox_fairing"],
    [/^(Rotor (cuff|pitch link|head cover)|Pod spindle)/, p => rotary(p) ? "rotor_hub" : "composite"],
    [/radome|^Radar (dome|beam|cap)$|^Search radar/i, () => "composite"],
    [/^(Intake duct|Nose intake|Engine intake barrel)/, () => "intake_cavity"],
    [/^(Fan blade|Tail metal|Rocket (pod|launcher)|Missile tubes)/, () => "weathered_metal"],
    [/^Cabin side pane/, () => "glass"],
    [/^(Pilot|Ejection seat)/, () => "fabric"],
];
const DRONE_PARTS = [
    [/^(Motor (base|cap|mount)|Lower motor)/, () => "electric_motor"], [/^(Battery light|Light strip)/, () => "lamp_lens"],
    [/battery (?!light)|battery$/i, () => "battery"],
    [/^Flight controller/, () => "speed_controller"],
    [/^(Center shell|Case lid|Courier frame|Camera (housing|side plate)|Sensor housing|Top sensor)/, () => "drone_shell"],
    [/^(Forward|Rear|Downward) sensor$|^Lens/, () => "glass"],
    [/^(Arm|Landing|Gear leg|Leg joint|Guard|Blade|Rear foot|Skid|Gimbal|Load mount|Upper frame|Lower frame|Rotor hub|RTK|Tail boom|Propeller tip)/, () => "composite"],
];
const ROAD_PARTS = [
    [/^(Rear screen|Door glass|Mirror glass|Sign glass)/, () => "glass"], [/^Engine grille/, () => "road_hood"],
    [/^(Grille|Side vent|Lower intake|Center intake|Side intake|Engine louver|Hood scoop|Fender vent)/, () => "road_radiator"],
    [/^Underbody/, p => p.thermalProfile === "electric" ? "battery" : "road_underbody"],
    [/^(Exhaust tip|Exhaust bore)/, () => "road_tailpipe"], [/^Exhaust stack/, () => "road_exhaust"],
    [/^(Brake caliper|Wheel back plate)/, () => "road_brake"],
    [/^Roof unit/, () => "hvac_unit"],
    [/^(Fuel tank|Air tank)/, () => "bare_metal"],
    [/^(Drive shaft|Leaf spring|Chassis rail|Frame crossmember|Fifth wheel|Spare rim|Ladder)/, () => "weathered_metal"],
    [/^(Mudflap|Window seal|Wiper)/, () => "rubber"], [/^(Emergency lamp|Taxi roof sign|Reversing light|Cab clearance light|Scene light|Roof lamp)/, () => "lamp_lens"],
    [/^(Seat|Passenger seats|Headrest|Cabin (floor|lining)|Rear shelf|Dashboard)/, () => "fabric"],
];
const BALLOON_PARTS = [
    [/^(Burner|Gondola mount)/, () => "weathered_metal"], [/^(Basket floor|Wicker|Open lantern rim|Lantern cross)/, () => "timber"], [/^Radiosonde/, () => "fabric"],
];
function partSurface(name, p) {
    const parts = p.vehicleType === "balloon" ? BALLOON_PARTS : ["car", "truck"].includes(p.vehicleType) ? ROAD_PARTS :
        p.vehicleType === "drone" && p.droneStyle !== "fixedwing" && !p.engineType ? DRONE_PARTS :
        // The builder of the adjustable aircraft works with its own parameters, which have no vehicle type.
        ["aircraft", "drone", undefined].includes(p.vehicleType) ? AIRCRAFT_PARTS : [];
    return parts.find(([test]) => test.test(name))?.[1](p);
}

export function tagThermalMesh(mesh, p) {
    if (mesh.userData.thermal) return mesh;
    const name = mesh.name;
    let zone = "painted_skin";
    if (/glazing|window|windscreen|windshield|canopy|camera lens|sensor glazing/i.test(name) && !/surround|frame|mask|sill|seal|fairing/i.test(name)) zone = "glass";
    if (/^(Nacelle|Engine fairing|Rotor nacelle)/.test(name)) zone = p.engineType === "prop" ? "piston_cowl" : "nacelle_skin";
    if (/^(Integrated exhaust|Exhaust rim|Vectoring exhaust$|Nozzle shoulder)/.test(name)) zone = "jet_nozzle";
    // A measured airframe names its engine parts after their place, such as "Inner fan cowl 1" or "Engine nacelle 2 -1".
    if (p.airframe && p.engineType === "jet" && !name.startsWith("Intake") && / (cowl|nacelle)( -?\d+)*$/i.test(name)) zone = /core cowl/.test(name) ? "jet_nozzle" : "nacelle_skin";
    if (/^(Exhaust$|Exhaust opening|Vectoring exhaust opening)/.test(name)) zone = p.engineType === "jet" ? "jet_cavity" : "painted_skin";
    if (/Transmission housing|Rotor mast|Upper rotor mast/.test(name)) zone = "helicopter_gearbox";
    if (name === "Rotor hub" && p.vehicleType !== "drone") zone = rotary(p) ? "rotor_hub" : "weathered_metal";
    if (/^Motor \d|^Winch motor|^Motor hub/.test(name)) zone = "electric_motor";
    if (/^(Cooling vent|ESC|Electronics|Gimbal housing|Camera body)/.test(name)) zone = "speed_controller";
    if (/^(Battery cover|Battery pack)/.test(name)) zone = "battery";
    if (/^Payload|^Cargo band|^Parcel label|^Basket wall|^Suspension line|^Tether/.test(name)) zone = "fabric";
    if (/^Rotor arm|^Propeller blade|^Propeller guard|^Cinema boom|^Motor stay|^Rotor blade/.test(name)) zone = "composite";
    if (/gear.* (hub|leg|axle|sleeve|brace)$|^Intake rim|^Fan hub|^Landing gear strut|^Alloy|^Wheel spoke|^Hub cap|^Axle/.test(name)) zone = "weathered_metal";
    if (/^Tire|^Tyre|wheel well|tire$/i.test(name)) zone = "rubber";
    if (/envelope|Balloon neck|Airship tail fin/i.test(name)) zone =
        ["foil", "star", "heart"].includes(p.balloonShape) ? "metallized_envelope" :
        ["lantern", "boxlantern", "pagoda"].includes(p.balloonShape) ? "lantern_envelope" :
        ["hotair", "solar"].includes(p.balloonShape) ? "hotair_envelope" : p.balloonShape === "blimp" ? "fabric" : "latex_envelope";
    if (name === "Lantern flame / burner") zone = "lantern_flame";
    if (["car", "truck"].includes(p.vehicleType)) {
        if (name === "Tire") zone = "road_tire";
        if (name === "Wheel recess") zone = "road_brake";
        if (name === "Chassis floor" && p.thermalProfile === "electric") zone = "battery";
    }
    if (/lens$|headlamp|tail lamp|indicator/i.test(name) && name !== "Camera lens") zone = "lamp_lens";
    if (zone === "painted_skin") zone = partSurface(name, p) ?? zone;
    if (p.vehicleType === "bird") zone = name === "Bill, eyes and feet" ? "bird_exposed_skin" : name === "Bird body" ? "bird_body" : /inner wing|membrane/.test(name) ? "bird_inner_wing" : "bird_feathers";
    if (p.vehicleType === "ship") zone = shipSurface(name);
    if (p.vehicleType === "light") zone = name === "Housing" ? "lamp_housing" : name === "Mounting arm" ? "weathered_metal" : "lamp_source";
    if (p.vehicleType === "kite" && zone !== "lamp_lens") zone = /spar|rod|frame/i.test(name) ? "composite" : "fabric";
    if (p.vehicleType === "ground") zone = p.groundKind === "person" ? personSurface(mesh) : isAnimal(p.groundKind) ? animalSurface(name) : groundSurface(name,p.groundKind);
    mesh.userData.thermal = {zone};
    return mesh;
}

export function thermalOnly(mesh, zone) {
    mesh.userData.thermal = {zone}; mesh.userData.thermalOnly = true; mesh.visible = false;
    return mesh;
}

// Partition existing triangles, with no displaced duplicate emitting layer.
// Visible geometry and exports retain the original mesh and its exact topology.
export function thermalPartition(mesh, select, zone) {
    const own = mesh.userData.thermal.zone;
    return thermalSplit(mesh, center => select(center) ? zone : own, id => id === own ? "remaining skin" : "heated section", [zone, own]);
}

/** Give each triangle its own surface. zoneAt gets the middle of a triangle and its first vertex number. */
export function thermalSplit(mesh, zoneAt, suffixOf = id => id, order = []) {
    const position = mesh.geometry.attributes.position, index = mesh.geometry.index;
    const zones = new Map(order.map(id => [id, []])), center = new Vector3(), corner = new Vector3();
    for (let triangle = 0; triangle < (index?.count ?? position.count); triangle += 3) {
        const vertices = [0, 1, 2].map(offset => index ? index.getX(triangle + offset) : triangle + offset);
        center.set(0, 0, 0);
        for (const vertex of vertices) center.add(corner.fromBufferAttribute(position, vertex));
        const id = zoneAt(center.divideScalar(3), vertices[0]);
        if (!zones.has(id)) zones.set(id, []);
        zones.get(id).push(...vertices);
    }
    for (const [id, indices] of zones) if (!indices.length) zones.delete(id);
    if (zones.size < 2) return [];
    mesh.userData.thermalHidden = true;
    const parts = [];
    for (const [id, indices] of zones) {
        const suffix = suffixOf(id);
        const geometry = new BufferGeometry();
        for (const [key, attribute] of Object.entries(mesh.geometry.attributes)) geometry.setAttribute(key, attribute.clone());
        geometry.setIndex(indices);
        const part = thermalOnly(new Mesh(geometry, Array.isArray(mesh.material) ? mesh.material[0] : mesh.material), id);
        part.name = `${mesh.name} ${suffix}`; part.position.copy(mesh.position); part.quaternion.copy(mesh.quaternion); part.scale.copy(mesh.scale);
        mesh.parent.add(part);
        parts.push(part);
    }
    return parts;
}

// The skin over an engine that is inside the airframe, and the tail boom behind a helicopter's exhaust.
// It uses the engines that the design has: the outlets (model.thermalAnchors) and the propeller on the center line.
// The lengths are estimates: a jet engine with its jet pipe takes about a quarter of a fighter's length.
const bodyParts = /^(Fuselage|Lifting body|Engine trunk|Intake trunk|Intake fairing|Shoulder fairing|Center body|Wing body|Tail shelf|Fin shelf|Boat tail|Flying wing|Center fairing|Tail boom)/;
export function heatAirframe(model, p) {
    if (!["aircraft", "drone"].includes(p.vehicleType) || p.engineType === "none" || p.vehicleType === "drone" && p.droneStyle !== "fixedwing") return;
    const {root} = model, rotor = rotary(p), outlets = [], pods = [];
    root.updateMatrixWorld(true);
    for (const {parent, position, axis, radius} of model.thermalAnchors ?? [])
        outlets.push({at: parent.localToWorld(new Vector3(...position)), aft: axis[2] < -.5, radius});
    const bodies = [];
    root.traverse(part => {if (part.isMesh && /nacelle|cowl/i.test(part.name)) pods.push(new Box3().setFromObject(part));});
    root.traverse(part => {if (part.isMesh && !part.userData.thermalOnly && !part.userData.thermalHidden && part.userData.thermal?.zone === "painted_skin" && bodyParts.test(part.name)) bodies.push(part);});
    if (!bodies.length) return;
    const bounds = new Box3(); for (const body of bodies) bounds.expandByObject(body);
    const length = bounds.max.z - bounds.min.z, half = Math.max(...bodies.filter(b => /^(Fuselage|Lifting|Center)/.test(b.name)).map(b => new Box3().setFromObject(b).max.x), 0) || bounds.max.x * .2;
    const world = new Vector3(), split = (test, zone) => {for (const body of bodies) if (!body.userData.thermalHidden)
        thermalPartition(body, center => test(world.copy(center).applyMatrix4(body.matrixWorld)), zone);};
    if (rotor) {
        // Forward flight and the rotor's downwash carry the exhaust aft and a little down. The gas widens on the way.
        if (p.rotorLayout !== "tiltrotor") split(c => outlets.some(({at, radius}) => {
            const aft = at.z - c.z;
            return aft > 0 && aft < .3 * length && Math.hypot(c.x - at.x, c.y - at.y + .12 * aft) < 2 * radius + .2 * aft;
        }), "exhaust_heated_boom");
    } else if (p.engineType === "jet") {
        // An engine in a pod warms its own casing only.
        const inside = outlets.filter(({at}) => !pods.some(box => at.x > box.min.x && at.x < box.max.x));
        split(c => inside.some(({at, radius}) => c.z < at.z + .25 * length && Math.abs(c.x - at.x) < 2.5 * radius), "nacelle_skin");
    } else {
        const propeller = (model.propellers ?? []).map(hub => hub.getWorldPosition(new Vector3())).find(at => Math.abs(at.x) < .3 * half);
        if (!propeller) return;
        const front = propeller.z > (bounds.min.z + bounds.max.z) / 2, near = outlets.map(({at}) => at.z).filter(z => Math.abs(z - propeller.z) < .3 * length);
        const edge = front ? Math.min(propeller.z - .12 * length, ...near) : Math.max(propeller.z + .12 * length, ...near);
        split(c => Math.abs(c.x) < 1.1 * half && (front ? c.z > edge : c.z < edge), piston(p) ? "piston_cowl" : "nacelle_skin");
    }
}

// Published in the A340-600 aircraft planning document: separate fan/core
// nozzles, projecting plug, 3.14 m cowl width.
// Estimated: assigning the external section labels to flow surfaces, plug radii
// and setback. These are an axisymmetric surrogate, not surveyed internal sizes.
const separateFlowGeometry = Object.freeze({
    fanOuterRadiusM: 1.345, coreUpstreamRadiusM: .755, coreExitRadiusM: .675,
    nozzleLengthM: 1.41, plugUpstreamRadiusM: .40, plugExitRadiusM: .36, plugLengthM: 1.15,
    pylonEndAreaM2: .01, pylonUndersideAreaM2: .50,
    status: "estimated", source: "Axisymmetric separate-flow surrogate; the published A340-600 aircraft planning document constrains external scale only",
});

// Use the A340-600's existing 2.95 m visual recipe diameter as the unit scale;
// it is a procedural approximation, not the published 3.14 m cowl width.
// Other turbofan recipes scale this same estimated layout with nacelle diameter.
// No visible vertices or transforms are changed. Thin opaque surfaces provide
// real depth occlusion; the two wall faces never emit into the same sightline.
export function addSeparateFlowThermalOutlet(parent, {position, nacelleDiameter, engineIndex}) {
    const scale = nacelleDiameter / 2.95, g = separateFlowGeometry;
    const fanRadius = g.fanOuterRadiusM * scale, upstreamRadius = g.coreUpstreamRadiusM * scale;
    const exitRadius = g.coreExitRadiusM * scale, length = g.nozzleLengthM * scale;
    const plugRadius = g.plugUpstreamRadiusM * scale, plugExit = g.plugExitRadiusM * scale;
    const fanZ = position[2], exitZ = fanZ - length;
    const material = new MeshStandardMaterial({color: "#555555"});
    const parts = [];
    const add = (name, geometry, zone, center, surfaceMaterial = material) => {
        const part = thermalOnly(new Mesh(geometry, surfaceMaterial), zone);
        part.name = `Thermal ${name} ${engineIndex + 1}`;
        part.position.set(position[0] + center[0], position[1] + center[1], center[2]);
        part.userData.thermalEngineIndex = engineIndex;
        part.userData.thermalGeometry = {status: g.status, source: g.source};
        parent.add(part); parts.push(part); return part;
    };
    // 128 facets keep projected areas within 0.1% of the circular surrogate.
    const ring = (name, inner, outer, zone) => {
        const part = add(name, new RingGeometry(inner, outer, 128), zone, [0, 0, fanZ]);
        part.rotation.y = Math.PI; return part;
    };
    const shell = (name, startRadius, endRadius, startZ, endZ, zone) => {
        const part = add(name, new CylinderGeometry(endRadius, startRadius, startZ - endZ, 128, 1, true),
            zone, [0, 0, (startZ + endZ) / 2]);
        part.rotation.x = -Math.PI / 2; return part;
    };
    const cavity = ring("turbofan cavity", plugRadius, upstreamRadius, "turbofan_cavity");
    const fan = ring("fan duct", upstreamRadius, fanRadius, "turbofan_fan_duct");
    const wall = shell("core nozzle exterior", upstreamRadius, exitRadius, fanZ, exitZ, "turbofan_core_nozzle");
    const innerMaterial = material.clone(); innerMaterial.side = BackSide;
    const inner = add("core nozzle inner wall", wall.geometry, "turbofan_core_inner", [0, 0, wall.position.z], innerMaterial);
    inner.quaternion.copy(wall.quaternion);
    const shoulder = shell("plug shoulder", plugRadius, plugExit, fanZ, exitZ, "turbofan_plug");
    const plug = shell("plug", plugExit, 0, exitZ, exitZ - g.plugLengthM * scale, "turbofan_plug");

    // Calculated square underside from the estimated 0.50 m² allowance, with
    // end height = 0.01 m² / width. Estimated placement above the core exit,
    // extending aft under the pylon. Its silhouette replaces
    // any fan/nozzle area it covers through normal depth testing, never addition.
    // Unobstructed area: A = .01*cos(theta) + .50*sin(theta) at 0°/5° below.
    const shieldWidth = Math.sqrt(g.pylonUndersideAreaM2) * scale;
    const shieldHeight = g.pylonEndAreaM2 * scale * scale / shieldWidth;
    const shieldY = upstreamRadius;
    const shieldEnd = add("pylon shield end", new PlaneGeometry(shieldWidth, shieldHeight),
        "turbofan_pylon_shield", [0, shieldY + shieldHeight / 2, exitZ - shieldWidth]);
    shieldEnd.rotation.y = Math.PI;
    const shieldUnder = add("pylon shield underside", new PlaneGeometry(shieldWidth, shieldWidth),
        "turbofan_pylon_shield", [0, shieldY, exitZ - shieldWidth / 2]);
    shieldUnder.rotation.x = Math.PI / 2;
    return {parent, position: [position[0], position[1], exitZ], axis: [0, 0, -1], radius: exitRadius,
        engineIndex, cavity, wall, inner, shoulder, plug, fan, shieldEnd, shieldUnder, parts};
}

// Anchors use the same parent transform and dimensions as the visible engine.
// Radii and the short internal wall are geometric estimates, not engine measurements.
export function addThermalOutlet(parent, {position, radius, engineIndex, cavity = null, axis = [0, 0, -1], zone = "jet_nozzle", cavityZone = "jet_cavity"}) {
    const material = new MeshStandardMaterial({color: "#555555"});
    const direction = new Vector3(...axis).normalize(), center = new Vector3(...position);
    const wall = thermalOnly(new Mesh(new CylinderGeometry(radius, radius, radius * .35, 24, 1, true), material), zone);
    wall.material = material.clone(); wall.material.side = DoubleSide;
    wall.name = `Thermal nozzle ${engineIndex + 1}`;
    wall.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction);
    wall.position.copy(center).addScaledVector(direction, radius * .175); parent.add(wall);
    const rim = thermalOnly(new Mesh(new RingGeometry(radius, radius * 1.06, 24), material), zone);
    rim.name = `Thermal nozzle rim ${engineIndex + 1}`;
    rim.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), direction);
    rim.position.copy(center).addScaledVector(direction, radius * .35); parent.add(rim);
    if (!cavity) {
        cavity = thermalOnly(new Mesh(new CircleGeometry(radius, 24), material), cavityZone);
        cavity.name = `Thermal cavity ${engineIndex + 1}`;
        cavity.position.copy(center); cavity.quaternion.copy(rim.quaternion); parent.add(cavity);
    } else cavity.userData.thermal = {zone: cavityZone};
    for (const part of [wall, rim, cavity]) part.userData.thermalEngineIndex = engineIndex;
    return {parent, position: [...position], axis: [...axis], radius, engineIndex, cavity, wall, rim};
}
