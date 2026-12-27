import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {COMMON_OBJECTS, VEHICLE_TYPES, groupVehiclePresets, createVehicleFilter} from "../tools/vehicles/catalog.js";
import {generateVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";

const preset = id => PRESETS.find(p => p.id === id);
const search = query => groupVehiclePresets(PRESETS.filter(createVehicleFilter({query})));

test("expandable model families keep variants in catalog order and search inside each group", () => {
    const all = groupVehiclePresets(PRESETS);
    const catalog = all.flatMap(g => g.members.map(p => p.id));
    expect(catalog.sort()).toEqual(PRESETS.map(p => p.id).sort());
    expect(new Set(catalog).size).toBe(PRESETS.length);
    const classic = search("B737");
    expect(classic).toHaveLength(1);
    expect(classic[0].family).toBe("Boeing 737");
    expect(classic[0].members).toEqual(PRESETS.filter(p => p.id.startsWith("737")));
    expect(search("B737-300")).toEqual(search("B737 300"));
    expect(search("B737-800")[0].members.map(p=>p.id)).toEqual(["737", "737-800"]);
    expect(search("B787-9")[0].members).toEqual([preset("787")]);
    expect(search("B737 300")).toEqual([{family:undefined,members:[preset("737-300")]}]);
    expect(search("DJI").map(g => g.family)).toContain("DJI drones");
    expect(search("pylons").map(g => g.family)).toEqual(["Pylons"]);
    const copy = {...preset("737"),savedId:"copy"};
    expect(groupVehiclePresets([copy, ...classic[0].members])[0]).toEqual({members:[copy]});
});

test("the common designs exist once each and cover every type", () => {
    const common = PRESETS.filter(createVehicleFilter({kind:"common"}));
    expect(common.map(p => p.id).sort()).toEqual(COMMON_OBJECTS.filter(key => !key.startsWith("geometry:")).sort());
    expect(new Set(common.map(p => p.vehicleType))).toEqual(new Set(Object.keys(VEHICLE_TYPES)));
});

test("path metadata separates SI velocity ranges and altitudes from indicated speeds and Mach", () => {
    for (const {performance:p} of PRESETS) {
        expect(p.minSpeedMps).toBeGreaterThanOrEqual(0);
        if (p.maxSpeedMps === null) expect(["tethered","drift"]).toContain(p.basis);
        else expect(p.maxSpeedMps).toBeGreaterThanOrEqual(p.minSpeedMps);
        if (p.cruiseSpeedMps !== null) {
            expect(p.cruiseSpeedMps).toBeGreaterThanOrEqual(p.minSpeedMps);
            expect(p.cruiseSpeedMps).toBeLessThanOrEqual(p.maxSpeedMps);
        }
        if (p.altitudeM !== null) {
            expect(p.altitudeM).toBeGreaterThan(0);
            expect(p.altitudeKind).toBeTruthy();
        }
    }
    expect(preset("737-300").performance).toMatchObject({vSpeeds:{VMO:340},mmo:.82,speedUnit:"KCAS"});
    expect(preset("cessna").performance).toMatchObject({speedUnit:"KIAS",vSpeeds:{VNE:163}});
    expect(preset("cessna").performance.cruiseSpeedMps).toBeCloseTo(124*1852/3600);
    expect(preset("cessna").performance.altitudeM).toBeCloseTo(14000*.3048);
    expect(preset("drone-flycart30").performance).toMatchObject({minSpeedMps:0,maxSpeedMps:20,basis:"horizontal"});
});

test.each(["ground-mansion","ground-apartment-block","ground-office-block","ground-cottage"])(
    "%s height follows both story controls through serialization", id => {
        const {parameters} = preset(id);
        const value = createVehicleRecipe({...parameters,storeys:2,storeyHeight:3.75});
        expect(value.parameters.height).toBe(7.5);
        expect(readVehicleRecipe(JSON.parse(JSON.stringify(value))).parameters).toEqual(value.parameters);
    }
);

test("a pre-story-height office block keeps its edited eave height", () => {
    const value = createVehicleRecipe(preset("ground-office-block").parameters);
    value.generatorRevision=8;
    delete value.parameters.storeyHeight;
    value.parameters.height=13;
    const p=readVehicleRecipe(value).parameters;
    expect(p.height).toBe(13);
    expect(p.storeyHeight).toBeCloseTo(13/3);
    expect(createVehicleRecipe({...p,storeys:4}).parameters.height).toBeCloseTo(52/3);
});

test("garages form a separate family and houses never add a garage wing", () => {
    const homes = search("Houses & sheds")[0];
    const garages = search("garage");
    expect(garages).toHaveLength(1);
    expect(garages[0].family).toBe("Garages");
    expect(garages[0].members.map(p => p.id)).toEqual([
        "ground-garage-single", "ground-garage-double", "ground-garage-twin",
        "ground-garage-triple", "ground-garage-modern", "ground-garage-loft",
    ]);
    expect(homes.family).toBe("Houses & sheds");
    expect(homes.members).toHaveLength(13);
    for (const {parameters} of homes.members) {
        expect(parameters.groundKind).toBe("house");
        expect(parameters.housePlan).not.toBe("garage");
        expect(parameters).not.toHaveProperty("garageBays");
        const home = generateVehicle(createVehicleRecipe(parameters));
        try {
            expect(home.root.getObjectByName("Door recesses")).toBeUndefined();
        } finally {disposeVehicle(home.root);}
    }
});

test("older house recipes keep the edited footprint without rebuilding the adjacent garage", () => {
    const recipe = createVehicleRecipe(preset("ground-ranch").parameters);
    recipe.generatorRevision = 9;
    Object.assign(recipe.parameters, {housePlan:"garage", garageBays:2, width:17, length:11});
    const restored = readVehicleRecipe(recipe);
    expect(restored.parameters).toMatchObject({housePlan:"single", width:17, length:11});
    expect(restored.parameters).not.toHaveProperty("garageBays");
    const house = generateVehicle(restored);
    try {
        expect(house.stats.size.x).toBeCloseTo(17, 5);
        expect(house.stats.size.z).toBeCloseTo(11, 5);
        expect(house.root.getObjectByName("Door recesses")).toBeUndefined();
    } finally {disposeVehicle(house.root);}
});

test("delivery models have distinct airframes, adjustable loads and spinning rotors", () => {
    const group=search("delivery drones")[0];
    expect(group.members.map(p=>p.id)).toEqual(expect.arrayContaining(["drone-flycart30","drone-flycart100",
        "drone-wingcopter198","drone-parcel-hex"]));
    for (const {parameters:p} of group.members) {
        const model=generateVehicle(createVehicleRecipe(p));
        const empty=generateVehicle(createVehicleRecipe({...p,deliveryLoad:"none"}));
        try {
            expect(model.propellers.length).toBeGreaterThanOrEqual(p.rotorCount);
            expect(model.stats.triangles).toBeGreaterThan(empty.stats.triangles);
        } finally {disposeVehicle(model.root); disposeVehicle(empty.root);}
    }
});
