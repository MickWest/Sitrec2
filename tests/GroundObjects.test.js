import {ColorManagement, Line3, Vector3} from "three";
import "../tools/vehicles/allShapes.js";
import {PRESETS, parameterFile, readParameterFile} from "../tools/vehicles/vehicleParameters.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {generateVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {animateVehicleLights} from "../tools/vehicles/vehicleLights.js";
import {buildTransmissionTower, towerCapacity, towerClamp} from "../tools/vehicles/transmissionTower.js";
import {towerLevels} from "../tools/vehicles/towerLevels.js";

const ground = PRESETS.filter(p => p.vehicleType === "ground");
const towers = ground.filter(p => p.parameters.groundKind === "pylon");
const barriers = ground.filter(p => p.category === "Ground objects · Walls and fences");

test("ribbed towers fit specified office stories above the entrance without moving the roof", () => {
    const preset = ground.find(p=>p.id === "ground-ribbed-tower");
    const base = {...preset.parameters, storeys:12, storeyHeight:4, firstBand:3, bandInterval:6};
    const uniform = towerLevels(createVehicleRecipe(base).parameters);
    expect(uniform.levels).toEqual(Array.from({length:13},(_,i)=>4*i));
    const recipe = createVehicleRecipe({...base, typicalStoreyHeight:3, servicePairHeight:10});
    const p = readVehicleRecipe(JSON.parse(JSON.stringify(recipe))).parameters;
    expect(towerLevels(p).levels).toEqual([0,5,10,15,20,23,26,29,32,37,42,45,48]);
    expect(towerLevels({...p,typicalStoreyHeight:6})).toEqual(uniform);
});

test("ribbed tower recipes keep opening and glazing settings opt-in", () => {
    const preset = ground.find(p=>p.id === "ground-ribbed-tower");
    const defaults = createVehicleRecipe(preset.parameters).parameters;
    expect(defaults).toMatchObject({openingFraction:.5, glassSetback:.28, windowFrame:0, glassReflection:0});
    const glazing = {openingFraction:.53125,glassSetback:.2921,windowFrame:.0254,glassReflection:.42};
    const saved = createVehicleRecipe({...preset.parameters,...glazing});
    expect(readVehicleRecipe(JSON.parse(JSON.stringify(saved))).parameters).toMatchObject(glazing);
});

test("an office ribbon replaces only the first face and preserves separate end runs", () => {
    const preset = ground.find(p => p.id === "ground-office-block");
    const recipe = createVehicleRecipe({...preset.parameters,width:25,length:13,storeys:2,
        ribbonCount:9,ribbonEnds:2,ribbonHeight:1.85,ribbonFrame:.05,windowSpacing:3,litFraction:0});
    const restored = readVehicleRecipe(JSON.parse(JSON.stringify(recipe)));
    expect(restored.generatorRevision).toBe(20);
    const model = generateVehicle(restored);
    try {
        const vertices = name => model.root.getObjectByName(name).geometry.attributes.position;
        expect(vertices("Ribbon windows").count).toBe((9+2+2)*2*6);
        expect(vertices("Windows").count).toBe((8+4+4)*2*6);
        expect(vertices("Ribbon windows").getZ(0)).toBeCloseTo(-6.535,3);
    } finally {disposeVehicle(model.root);}
});

test.each(["truncated","stepped","dome"])("office %s crown survives a recipe round trip", roofStyle => {
    const preset = ground.find(p => p.id === "ground-office-block");
    const recipe = createVehicleRecipe({...preset.parameters, roofStyle, roofRise:12, storeyHeight:4, storeys:24});
    const restored = readVehicleRecipe(JSON.parse(JSON.stringify(recipe)));
    expect(restored.generatorRevision).toBe(20);
    expect(restored.parameters.roofStyle).toBe(roofStyle);
    const model = generateVehicle(restored);
    try {
        expect(model.bounds.max.y).toBeCloseTo(108);
        expect(model.bounds.min.y).toBeCloseTo(0);
    } finally {disposeVehicle(model.root);}
});

test("tall blocks retain the handle height and the open space below the walls", () => {
    const preset = ground.find(p => p.id === "ground-office-block");
    // The roof handle clears the preset story height so the total height governs.
    const recipe = createVehicleRecipe({...preset.parameters, height: 420, storeyHeight: undefined, storeys: 110, clearance: 8});
    const restored = readVehicleRecipe(JSON.parse(JSON.stringify(recipe)));
    expect(restored.generatorRevision).toBe(20);
    expect(restored.parameters.storeys).toBe(110);
    const model = generateVehicle(restored);
    try {
        expect(model.bounds.max.y).toBeCloseTo(420);
        const walls = model.root.getObjectByName("Walls").geometry;
        walls.computeBoundingBox();
        expect(walls.boundingBox.min.y).toBeCloseTo(8);
        expect(model.bounds.min.y).toBeCloseTo(0);
    } finally {disposeVehicle(model.root);}
});

test("garage doors, glazing and extra stories stay within their own footprint", () => {
    const garage = ground.find(p => p.id === "ground-garage-triple");
    const make = changes => generateVehicle(createVehicleRecipe({...garage.parameters, ...changes}));
    const bare = make({garageBays:1,doorWindows:false,sideDoor:false,garageWindows:false});
    const multiple = make({garageBays:3,storeys:2,storeyHeight:3,roofRise:2});
    try {
        expect(bare.root.getObjectByName("Windows")).toBeUndefined();
        expect(multiple.root.getObjectByName("Windows").userData.thermal.zone).toBe("glass");
        expect(multiple.root.getObjectByName("Walls").userData.thermal.zone).toBe("siding");
        expect(multiple.root.getObjectByName("Steel hardware").userData.thermal.zone).toBe("weathered_metal");
        expect(multiple.root.getObjectByName("Door recesses").geometry.attributes.position.count)
            .toBeGreaterThan(bare.root.getObjectByName("Door recesses").geometry.attributes.position.count);
        expect(multiple.stats.size.x).toBeCloseTo(garage.parameters.width, 5);
        expect(multiple.stats.size.z).toBeCloseTo(garage.parameters.length, 5);
        expect(multiple.stats.size.y).toBeCloseTo(8, 5);
    } finally {disposeVehicle(bare.root); disposeVehicle(multiple.root);}
});

test.each(barriers.map(p => [p.id, p]))("%s keeps its edited run centered at ground level", (_, preset) => {
    const recipe = createVehicleRecipe({...preset.parameters, length: 7.3, height: 1.45, overallScale: .5});
    expect(recipe.generatorRevision).toBe(4);
    const model = generateVehicle(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))));
    try {
        expect(model.bounds.min.z).toBeCloseTo(-7.3 / 4);
        expect(model.bounds.max.z).toBeCloseTo(7.3 / 4);
        expect(model.bounds.min.y).toBeCloseTo(0);
        expect(model.bounds.max.y).toBeCloseTo(1.45 / 2);
    } finally {disposeVehicle(model.root);}
});

test("good-neighbor boards sit on both faces of the rails and pickets sit on one", () => {
    for (const preset of barriers.filter(p => p.parameters.groundKind === "woodFence")) {
        const model = generateVehicle(createVehicleRecipe(preset.parameters));
        try {
            const boards = model.root.getObjectByName("Fence boards").geometry;
            boards.computeBoundingBox();
            expect(boards.boundingBox.min.x).toBeLessThan(0);
            expect(boards.boundingBox.max.x > 0).toBe(preset.parameters.boardStyle === "shadowbox");
        } finally {disposeVehicle(model.root);}
    }
});

test("the revised tower generator opens British pylons saved before the crossarm fix", () => {
    const p = towers.find(p => p.id === "ground-british-pylon");
    const current = createVehicleRecipe(p.parameters,p.name,p.id);
    expect(current.generatorRevision).toBe(2);
    const old = {...current,generatorRevision:1,parameters:{...current.parameters}};
    delete old.parameters.shaftDiameter;
    delete old.parameters.woodColor;
    expect(readVehicleRecipe(old).parameters).toEqual(current.parameters);
});

function towerMembers(p, simple) {
    const members = [];
    buildTransmissionTower(p, {simple, box() {}, beam(name,color,a,b) {members.push({name,a,b});}});
    return members;
}

test.each(towers.map(p => [p.id,p.parameters]))("%s has a physical insulator at every wire port in both detail levels", (_,p) => {
    const count = towerCapacity(p);
    for (const simple of [false,true]) {
        const strings = towerMembers(p,simple).filter(m => m.name === "Insulator strings");
        const unique = new Set();
        for (let i=0; i<count; i++) {
            const [x,level] = towerClamp(p,i), clamp = new Vector3(x,level*p.height,0);
            unique.add(clamp.toArray().join(","));
            expect(strings.some(({a,b}) => a.distanceTo(clamp)<1e-6 || b.distanceTo(clamp)<1e-6)).toBe(true);
        }
        expect(unique.size).toBe(count);
    }
});

const ukTowers = towers.filter(p => p.id.startsWith("ground-uk-"));
test.each(["ground-british-pylon","ground-pylon",...ukTowers.map(p => p.id)])("%s crossarm chords meet the modelled mast legs", id => {
    const preset = towers.find(p => p.id === id);
    for (const [simple,bays] of [[true,8],[false,4],[false,9],[false,14]]) {
        const p = {...preset.parameters,bays};
        const members = towerMembers(p,simple);
        const steel = members.filter(m => m.name === "Galvanized steel");
        const hangers = members.filter(m => m.name === "Insulator strings").map(m => m.a);
        // Mast corner legs run up within one quadrant, or from it to the apex.
        const legs = steel.filter(({a,b}) => b.y>a.y && Math.abs(a.x)===Math.abs(a.z) &&
            Math.abs(b.x)===Math.abs(b.z) && a.x*b.x>=0 && a.z*b.z>=0).map(({a,b}) => new Line3(a,b));
        const chords = steel.filter(({a,b}) => a.z!==0 && Math.abs(a.x)===Math.abs(a.z) &&
            hangers.some(tip => b.distanceTo(tip)<1e-6));
        expect(chords).toHaveLength(p.armLevels*8);
        const at = new Vector3();
        for (const {a} of chords) {
            expect(legs.some(leg => leg.closestPointToPoint(a,true,at).distanceTo(a)<1e-6)).toBe(true);
        }
    }
});

test("UK suspension towers keep six distinct clamps and the characteristic order of arm widths", () => {
    expect(ukTowers).toHaveLength(7);
    for (const {parameters} of ukTowers) {
        const p = {...parameters, armLevels:1};
        expect(towerCapacity(p)).toBe(6);
        const [top,middle,bottom] = [1,3,5].map(index => towerClamp(p,index));
        expect(top[1]).toBeGreaterThan(middle[1]);
        expect(middle[1]).toBeGreaterThan(bottom[1]);
        expect(middle[0]).toBeGreaterThan(top[0]);
        if (["ukL2","ukL3"].includes(p.towerStyle)) {
            expect(bottom[0]).toBeGreaterThan(middle[0]);
        } else {
            expect(middle[0]).toBeGreaterThan(bottom[0]);
        }
    }
});

test.each([false, true])("oak materials use linear RGB with host color management %s", enabled => {
    const oak = ground.find(p => p.id === "ground-oak");
    const recipe = createVehicleRecipe({...oak.parameters, woodColor: "#804020", leafColor: "#408020"});
    const previous = ColorManagement.enabled;
    let model;
    try {
        ColorManagement.enabled = enabled;
        model = generateVehicle(recipe);
        expect(ColorManagement.enabled).toBe(enabled);
        // IEC sRGB channels 128, 64 and 32, decoded before the foliage tint is applied.
        const bark = model.root.getObjectByName("Bark").material.color;
        expect(bark.r).toBeCloseTo(.215861, 6);
        expect(bark.g).toBeCloseTo(.051269, 6);
        expect(bark.b).toBeCloseTo(.014444, 6);
        const leaves = model.root.getObjectByName("Foliage 2").material.color;
        expect(leaves.r).toBeCloseTo(.051269 * .88, 6);
        expect(leaves.g).toBeCloseTo(.215861 * .88, 6);
        expect(leaves.b).toBeCloseTo(.014444 * .88, 6);
    } finally {
        ColorManagement.enabled = previous;
        if (model) disposeVehicle(model.root);
    }
});

test.each(ground.map(p => [p.id,p]))("%s restores its design in metres at ground level", (_,preset) => {
    const recipe = createVehicleRecipe(preset.parameters,preset.name,preset.id);
    const restored = readVehicleRecipe(JSON.parse(JSON.stringify(recipe)));
    expect(restored).toEqual(recipe);
    expect(readParameterFile(parameterFile(recipe.parameters)).parameters).toEqual(recipe.parameters);
    const model = generateVehicle(restored);
    try {
        expect(model.bounds.min.y).toBeCloseTo(0, 4);
        // A building's height is the wall height to the eaves; its roof rises roofRise above that.
        const building = ["archedHangar", "officeBlock", "ribbedTower", "plaza", "house", "garage", "warehouse"].includes(recipe.parameters.groundKind);
        const top = recipe.parameters.height + (building ? recipe.parameters.roofRise : 0);
        // The height of an animal is that of its shoulder, and a raised arm or a stride changes the size of a person.
        const upright = !/Animals/.test(preset.category) && !["point","shade"].includes(recipe.parameters.armPose) && !recipe.parameters.stride;
        if (upright) expect(Math.abs(model.stats.size.y - top)).toBeLessThan(.05);
        expect(model.stats.size.toArray().every(v => Number.isFinite(v) && v > 0)).toBe(true);
        expect(model.root.children.filter(part => part.isMesh).length).toBeLessThan(10);
        expect(model.lamps).toHaveLength(recipe.parameters.groundKind === "radioTower" ? 4 : 0);
        if (["pole","pylon"].includes(recipe.parameters.groundKind)) {
            const points = model.root.userData.connectionPoints;
            const incoming = points.filter(p => p.tag === "in"), outgoing = points.filter(p => p.tag === "out");
            expect(incoming.length).toBeGreaterThan(0);
            expect(incoming.map(p => p.position)).toEqual(outgoing.map(p => p.position));
            expect(points.every(p => p.position.every(Number.isFinite))).toBe(true);
        }
    } finally {disposeVehicle(model.root);}
});

test("the radio tower's beacon follows the saved timing and its three side markers stay lit", () => {
    const preset = ground.find(p => p.id === "ground-radio-tower");
    const recipe = createVehicleRecipe({...preset.parameters, height: 80, overallScale: .5, flashPeriod: 3, flashDuration: .25});
    const model = generateVehicle(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))));
    const unlit = generateVehicle(createVehicleRecipe({...recipe.parameters, lightsEnabled: false}));
    try {
        const beacon = model.lamps.find(lamp => lamp.light.name === "Top beacon");
        const sides = model.lamps.filter(lamp => lamp !== beacon);
        expect(beacon.light.userData).toMatchObject({vehicleLight: true, strobeEvery: 3, strobeLength: .25, strobeOffset: 0});
        expect(beacon.light.position.y).toBeCloseTo(39.88);
        expect(sides).toHaveLength(3);
        for (const [time, on] of [[0, true], [.3, false], [3, true], [.3, false]]) {
            animateVehicleLights(model, time);
            expect(beacon.light.intensity > 0).toBe(on);
            expect(beacon.glow.material.opacity > 0).toBe(on);
            for (const marker of sides) {
                expect(marker.light.intensity).toBeGreaterThan(0);
                expect(marker.light.userData.strobeEvery).toBeUndefined();
                expect(marker.light.position.y).toBeCloseTo(18, 0);
            }
        }
        expect(unlit.lamps).toHaveLength(0);
        expect(unlit.stats.size.toArray()).toEqual(model.stats.size.toArray());
    } finally {
        disposeVehicle(model.root);
        disposeVehicle(unlit.root);
    }
});

test.each(ground.filter(p => p.parameters.seed).map(p => [p.id,p]))("%s regenerates the same shape from its saved seed", (_,preset) => {
    const shape = seed => {
        const model = generateVehicle(createVehicleRecipe({...preset.parameters, seed}));
        // All the vertices: a building's seed only chooses which windows are lit, which can leave
        // the last few vertices of each mesh the same for two seeds.
        try {return model.root.children.flatMap(mesh => Array.from(mesh.geometry.attributes.position.array));}
        finally {disposeVehicle(model.root);}
    };
    expect(shape(47)).toEqual(shape(47));
    expect(shape(48)).not.toEqual(shape(47));
});
