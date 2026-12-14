import {Vector3} from "three";
import {createVehicleFilter} from "../tools/vehicles/catalog";
import {generateVehicle} from "../tools/vehicles/generator";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe";
import {copyProceduralModel} from "../tools/vehicles/recipeFormat";
import {disposeVehicle} from "../tools/vehicles/vehicle";
import {PRESETS, readParameterFile} from "../tools/vehicles/vehicleParameters";

const ships = PRESETS.filter(createVehicleFilter({kind: "ship"}));

test("saving an early ship design raises its minimum generator revision without altering its dimensions", () => {
    const preset = ships.find(ship => ship.id === "ship-ferry");
    const recipe = createVehicleRecipe({...preset.parameters, beam: 20}, preset.name, preset.id);
    const legacy = {...recipe, generatorRevision: 8};
    expect(readVehicleRecipe(legacy)).toEqual(recipe);
    expect(copyProceduralModel({mode: "procedural", recipe: legacy}).recipe).toEqual(recipe);
    expect(legacy.generatorRevision).toBe(8);
    const future = {...legacy, generatorRevision: 99};
    expect(copyProceduralModel({mode: "frozen", file: "ship.glb", recipe: future}).recipe).toEqual(future);
});

test("finds the destroyer by ship name and separates Navy and civilian ships", () => {
    expect(ships.filter(createVehicleFilter({query: "John Finn", region: "US"})).map(p => p.id)).toEqual(["ship-burke"]);
    expect(ships.filter(createVehicleFilter({region: "civil"}))).toHaveLength(3);
});

test.each(ships.map(ship => [ship.id, ship]))("%s preserves waterline, dimensions and recipe on reload", (_, ship) => {
    const recipe = createVehicleRecipe(ship.parameters, ship.name, ship.id);
    expect(readParameterFile(recipe).parameters).toEqual(ship.parameters);
    const model = generateVehicle(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))));
    const detailed = ["legacy-lcs","ship-independence","ship-freedom"].includes(ship.id);
    expect(model.recipe.generatorRevision).toBe(detailed ? 14 : 11);
    expect(readVehicleRecipe({...recipe, generatorRevision: 8})).toEqual(recipe);
    expect(model.stats.size.x).toBeCloseTo(ship.parameters.beam, 3);
    expect(model.stats.size.z).toBeCloseTo(ship.parameters.length, 3);
    expect(model.bounds.min.y).toBeCloseTo(-ship.parameters.draft, 3);
    if (ship.id === "ship-burke") {
        const landing = model.root.getObjectByName("Landing circle").getWorldPosition(new Vector3());
        expect(landing.z).toBeCloseTo(-55, 0);
        expect(landing.y).toBeCloseTo(4, 1);
    }
    disposeVehicle(model.root);
});

test.each([
    ["ship-freedom",118.1,17.6,0],
    ["ship-independence",127.6,31.6,2],
    ["legacy-lcs",127.6,31.6,2],
])("%s retains class dimensions, hull form and deck details without a preset ID", (id,length,beam,count) => {
    const {parameters} = ships.find(ship=>ship.id===id);
    expect(parameters).toMatchObject({length,beam,draft:4.3});
    for(const hullNumber of [0,24,999]) {
        const recipe = createVehicleRecipe({...parameters,hullNumber});
        const model = generateVehicle(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))));
        const {root} = model;
        expect(root.children.filter(o=>o.name==="Side hull")).toHaveLength(count);
        expect(root.getObjectByName(count ? "Center hull" : "Monohull")).toBeDefined();
        expect(!!root.getObjectByName("Hull number")).toBe(hullNumber!==0);
        expect(root.getObjectByName("Landing circle").position.y).toBeGreaterThan(parameters.freeboard*1.003);
        expect(root.children.every(o=>!o.material?.map)).toBe(true);
        expect(root.children.every(o=>!o.isMesh || o.geometry.attributes.position.array.every(Number.isFinite))).toBe(true);
        disposeVehicle(root);
    }
});
