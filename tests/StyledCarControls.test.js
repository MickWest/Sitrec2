import {Box3, Vector3} from "three";
import "../tools/vehicles/allShapes.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {MEASURED_AIRFRAME_REVISION} from "../tools/vehicles/recipeFormat.js";
import {buildVehicle, disposeVehicle} from "../tools/vehicles/vehicle.js";
import {normalizeParameters, parameterGroups} from "../tools/vehicles/vehicleSchema.js";
import {roadPresets as presets, visible} from "./roadVehicleFixtures";

// The gap between a tire and its opening, seen from the side: [smallest, largest], in meters.
const wheelGaps = model => {
    const lips = visible(model.root).filter(part => part.name === "Wheel arch lip"), tires = visible(model.root).filter(part => part.name === "Tire"), gaps = [], v = new Vector3();
    for (const tire of tires) {
        const box = new Box3().setFromObject(tire, true), center = box.getCenter(new Vector3()), radius = (box.max.y - box.min.y) / 2;
        const lip = lips.find(part => {const at = new Box3().setFromObject(part).getCenter(new Vector3()); return Math.abs(at.z - center.z) < .3 && at.x * center.x > 0;});
        const outline = lip.geometry.attributes.position;
        for (let i = 0; i < outline.count / 2; i++) {v.fromBufferAttribute(outline, i); gaps.push(Math.hypot(v.y - center.y, v.z - center.z) - radius);}
    }
    return [Math.min(...gaps), Math.max(...gaps)];
};
test.each(["road-sedan", "road-supercar", "road-suv", "road-city", "road-pickup-crew", "road-panel-van", "road-city-bus", "road-coach"])("the wheel openings of %s follow the wheel size and the body size", id => {
    const parameters = {...normalizeParameters(presets.find(item => item.id === id).parameters), meshQuality: 2};
    const [first, last] = (() => {const model = buildVehicle(parameters), gaps = wheelGaps(model); disposeVehicle(model.root); return gaps;})();
    expect(first).toBeGreaterThan(.02); expect(last).toBeLessThan(.09);
    for (const changes of [{wheelRadius: .22}, {wheelRadius: parameters.wheelRadius * 1.08}, {wheelRadius: .9}, {length: parameters.length * 1.4}, {height: parameters.height * 1.3}, {length: 3, height: 1.1, width: 1.3}]) {
        const model = buildVehicle({...parameters, ...changes}), [low, high] = wheelGaps(model);
        // The gap shrinks with a body that is smaller than its preset, and does not grow with a larger one.
        const share = Math.min(1, (changes.length ?? parameters.length) / parameters.length, (changes.height ?? parameters.height) / parameters.height);
        expect([changes, low > first * share - .012, high < last * share + .012]).toEqual([changes, true, true]);
        // The largest wheel stays under the shoulder of the body.
        expect(new Box3().setFromObject(model.root).min.y).toBeGreaterThan(-.005);
        disposeVehicle(model.root);
    }
});

test("each lamp shines at its lens, where Sitrec draws the glow", () => {
    for (const item of presets) {
        const model = buildVehicle({...item.parameters, meshQuality: 1});
        for (const side of [1, -1]) for (const [name, role] of [["Headlamp", "headlight"], ["Tail lamp", "tail light"]]) {
            const lens = new Box3().setFromObject(model.root.getObjectByName(`${name} ${side}`), true);
            const light = model.root.getObjectByName(`${side > 0 ? "Left" : "Right"} ${role}`).getWorldPosition(new Vector3());
            expect([item.id, name, lens.distanceToPoint(light) < .06]).toEqual([item.id, name, true]);
        }
        disposeVehicle(model.root);
    }
});

test("a styled car keeps its shape in a recipe, and stretches with its size controls", () => {
    const {parameters} = presets.find(item => item.id === "road-sedan"), recipe = createVehicleRecipe(parameters, "Test", "road-sedan");
    expect(recipe.generatorRevision).toBe(MEASURED_AIRFRAME_REVISION);
    expect(readVehicleRecipe(JSON.parse(JSON.stringify(recipe)))).toEqual(recipe);
    const base = buildVehicle(normalizeParameters(parameters)), large = buildVehicle(normalizeParameters({...parameters, length: parameters.length * 1.1, height: parameters.height * 1.2}));
    expect(large.stats.size.z / base.stats.size.z).toBeCloseTo(1.1, 2);
    expect(large.stats.size.y / base.stats.size.y).toBeCloseTo(1.2, 1);
    for (const model of [base, large]) disposeVehicle(model.root);
});

test("the designer shows only the controls that act on a styled car, and each switch changes it", () => {
    const parameters = normalizeParameters(presets.find(item => item.id === "road-suv").parameters);
    const keys = parameterGroups(parameters).flatMap(group => group.fields.map(field => field.key));
    expect(keys).toEqual(expect.arrayContaining(["roadShape", "length", "wheelRadius", "steering", "bodyColor", "glassColor"]));
    expect(keys.filter(key => ["cabFront", "beltLevel", "sideWindows", "cargoStyle", "axles"].includes(key))).toEqual([]);
    const count = changes => {const model = buildVehicle({...parameters, ...changes}), n = visible(model.root).length; disposeVehicle(model.root); return n;};
    for (const key of ["roofRack", "lightbar", "roofSign", "spoiler", "sideStripe", "mirrors", "grille", "glazing"]) expect([key, count({[key]: true})]).not.toEqual([key, count({[key]: false})]);
    const adjustable = parameterGroups({...parameters, roadShape: "sculpted"}).flatMap(group => group.fields.map(field => field.key));
    expect(adjustable).toEqual(expect.arrayContaining(["cabFront", "beltLevel", "sideWindows"]));
});
