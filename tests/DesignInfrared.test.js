import "../tools/vehicles/allShapes.js";
import en from "../src/i18n/en.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {generateVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {withThermalVehicle} from "../tools/vehicles/thermalPreview.js";
import {skinTemperature, ZONE_TABLE} from "../tools/thermal/signatures.js";

// The surfaces that the infrared view draws for a preset: the rise above the skin in K, and if one of them has no data.
function surfaces(id, changes = {}) {
    const preset = PRESETS.find(item => item.id === id), quality = "meshQuality" in preset.parameters ? {meshQuality: 1} : {};
    const model = generateVehicle(createVehicleRecipe({...preset.parameters, ...quality, ...changes}, preset.name, id));
    const zones = {}, fallback = [];
    try {
        withThermalVehicle(model, signature => model.root.traverseVisible(mesh => {
            if (!mesh.isMesh) return;
            const {zone, temperatureK, fallback: missing} = mesh.userData.thermal;
            zones[zone] = Math.max(zones[zone] ?? -Infinity, temperatureK - signature.airframe.temperatureK);
            if (missing) fallback.push(`${mesh.name}: ${zone}`);
        }));
    } finally {disposeVehicle(model.root);}
    return {zones, fallback};
}

// Surfaces that each design must show, with the least rise in K.
test.each([
    ["ship-burke", {ship_uptake: 100, ship_funnel: 10, ship_vent: 5}], ["ship-container", {ship_uptake: 100}], ["ship-ferry", {ship_uptake: 100}],
    ["mil-b2", {jet_cavity: 200, nacelle_skin: 20}], ["mil-fa18e", {jet_cavity: 200, nacelle_skin: 20}], ["mil-f16c", {nacelle_skin: 20}],
    ["legacy-sr71", {jet_cavity: 200}], ["legacy-shahed", {piston_cowl: 30}], ["mil-mq9", {nacelle_skin: 20, hot_outlet: 200}],
    ["atr", {nacelle_skin: 20, hot_outlet: 200}], ["dc3", {piston_cowl: 30, piston_stack: 200}],
    ["mil-uh60", {exhaust_heated_boom: 20, gearbox_fairing: 10, helicopter_gearbox: 20}],
    ["drone-mavic3", {electric_motor: 20, battery: 10, drone_shell: 3}],
    ["road-sedan", {road_hood: 20, road_radiator: 20, road_tailpipe: 60, road_brake: 20, road_underbody: 5}],
    ["road-city-bus", {road_hood: 20, hvac_unit: 5}], ["road-tractor-us", {road_exhaust: 200, road_hood: 20}],
    ["ground-oak", {foliage: 0}], ["light-spot", {lamp_housing: 15, lamp_source: 15}],
    ["bird-gull-herring", {bird_inner_wing: 4, bird_body: 2, bird_feathers: 0}],
    ["ground-deer", {animal_face: 10, animal_legs: 3, animal_coat: 3}],
])("%s has its heat sources, and data for every surface", (id, expected) => {
    const {zones, fallback} = surfaces(id);
    expect(fallback).toEqual([]);
    for (const [zone, rise] of Object.entries(expected)) expect([zone, zones[zone] >= rise]).toEqual([zone, true]);
});

test("heat follows the engine: none in an electric car's exhaust, a nuclear carrier's funnel or a stopped ship", () => {
    const electric = surfaces("road-ev-sedan").zones;
    expect(electric).not.toHaveProperty("road_tailpipe");
    expect(electric).not.toHaveProperty("road_hood");
    expect(surfaces("ship-nimitz").zones).not.toHaveProperty("ship_uptake");
    const {zones} = surfaces("ship-burke", {thermalPower: 0, thermalSolarK: 0});
    expect(zones.ship_uptake).toBeCloseTo(0);
    expect(zones.ship_funnel).toBeCloseTo(0);
});

test.each(["piston", "turboprop", "turboshaft", "fighter", "high_bypass_turbofan"])("the %s profile heats the engine parts of any aircraft", thermalProfile => {
    for (const id of ["mil-mq9", "dc3", "mil-uh60", "mil-hawk", "business"]) {
        const {zones, fallback} = surfaces(id, {thermalProfile, thermalPower: .65});
        expect([id, fallback]).toEqual([id, []]);
        expect([id, Math.max(...Object.values(zones)) > 150]).toEqual([id, true]);
    }
});

test("an animal is warmest where the coat is thin, and a bird where the flight muscles are", () => {
    const deer = surfaces("ground-deer").zones, gull = surfaces("bird-gull-herring").zones;
    expect(deer.animal_skin).toBeGreaterThan(deer.animal_face);
    expect(deer.animal_face).toBeGreaterThan(deer.animal_thin_coat);
    expect(deer.animal_thin_coat).toBeGreaterThan(deer.animal_coat);
    expect(gull.bird_inner_wing).toBeGreaterThan(gull.bird_body);
    expect(gull.bird_body).toBeGreaterThan(gull.bird_feathers);
});

test("a ship that was saved before ships had engine heat gets the default load", () => {
    const old = createVehicleRecipe(PRESETS.find(item => item.id === "ship-tug").parameters);
    old.parameters.thermalPower = 0;
    delete old.parameters.thermalSolarK;
    expect(readVehicleRecipe(old).parameters.thermalPower).toBe(.6);
});

test("a supersonic skin loses heat by radiation", () => {
    // 363 to 378 K is published for Concorde at Mach 2.02, away from the nose.
    expect(skinTemperature(217, 2.02)).toBeGreaterThan(355);
    expect(skinTemperature(217, 2.02)).toBeLessThan(378);
    expect(skinTemperature(220, 1)).toBeCloseTo(skinTemperature(220, 1.0001), 1);
});

test("every surface has a label for the zone controls", () => {
    expect(ZONE_TABLE.filter(({id}) => !en.thermal.zones[id]).map(({id}) => id)).toEqual([]);
});
