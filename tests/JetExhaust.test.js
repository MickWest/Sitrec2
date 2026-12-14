import {Box3, Group} from "three";
import {PRESETS} from "../tools/vehicles/parameters.js";
import {generateVehicle} from "../tools/vehicles/generator.js";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {withThermalVehicle} from "../tools/vehicles/thermalPreview.js";
import {createExhaustMotion} from "../src/procedural/ExhaustMotion";
import {addJetExhaust} from "../tools/vehicles/jetExhaust.js";

const aircraft = PRESETS.find(p => p.id === "concorde").parameters;
function build(settings) {
    return generateVehicle(createVehicleRecipe({...aircraft, ...settings}));
}

test("jet exhaust is opt-in, follows each engine and only appears in thermal draws", () => {
    const plain = build({});
    const model = build({jetExhaust:true, exhaustLength:50, exhaustTemperatureK:700});
    try {
        expect(createExhaustMotion(plain.root)).toBeUndefined();
        expect(model.stats.size.toArray()).toEqual(plain.stats.size.toArray());
        const jets = [];
        model.root.traverse(m => {if (m.userData.exhaust) jets.push(m);});
        expect(jets).toHaveLength(28);
        expect(jets.every(m => !m.visible)).toBe(true);
        withThermalVehicle(model, () => {
            expect(jets.every(m => m.visible && m.userData.thermal.volume)).toBe(true);
            expect(Math.max(...jets.map(m=>m.userData.thermal.temperatureK))).toBeCloseTo(700);
        });
        expect(jets.every(m => !m.visible)).toBe(true);
        const original = jets[0].userData.thermal;
        withThermalVehicle(model, () => {
            const temperatures = jets.slice(0, 7).map(m => m.userData.thermal.temperatureK);
            expect(temperatures[0]).toBeGreaterThan(300);
            expect(temperatures[6]).toBeCloseTo(700);
            expect(temperatures).toEqual([...temperatures].sort((a, b) => a - b));
        }, {airTemperatureK:300});
        expect(jets[0].userData.thermal).toBe(original);
        const pose = createExhaustMotion(model.root);
        expect(new Box3().setFromObject(model.root)).toEqual(new Box3().setFromObject(plain.root));
        const positions = jets[0].geometry.attributes.position;
        expect(positions.getZ(positions.count - 1)).toBe(-50);
        pose(1);
        const a = positions.array.slice();
        pose(2);
        expect(positions.array.slice(0,48)).toEqual(a.slice(0,48));
        expect(positions.array).not.toEqual(a);
        pose(1);
        expect(positions.array).toEqual(a);
    } finally {disposeVehicle(plain.root); disposeVehicle(model.root);}
});

test("a broad side view can keep separate rear trails without enlarging the nozzle", () => {
    const parent = new Group();
    const outlet = {parent, position:[0,0,0], axis:[0,0,-1], radius:.62, engineIndex:0};
    const parameters = {exhaustLength:600, exhaustSpread:1.7, exhaustTemperatureK:610};
    try {
        for (const exhaustNearWidth of [1, 5.6]) addJetExhaust(outlet, {...parameters, exhaustNearWidth});
        const [thin, wide] = parent.children.filter(m => m.name === "Engine0ExhaustLayer0");
        // The 600 m shell has one ring per metre. Compare the same points
        // on the rim, just behind the engine, and well down the runway.
        const radius = (mesh, d) => mesh.geometry.attributes.position.getX(16 * d);
        expect(radius(wide, 0)).toBe(radius(thin, 0));
        expect(radius(wide, 8)).toBeGreaterThan(3 * radius(thin, 8));
        expect(radius(wide, 300) - radius(thin, 300)).toBeLessThan(.01);
    } finally {disposeVehicle(parent);}
});

test.each([{exhaustSpeed:0},{exhaustTurbulence:0}])("a static plume stays still with %j", settings => {
    const model = build({jetExhaust:true, ...settings});
    try {
        const pose = createExhaustMotion(model.root);
        const positions = model.root.getObjectByName("Engine0ExhaustLayer0").geometry.attributes.position;
        pose(0);
        const a = positions.array.slice();
        pose(1);
        expect(positions.array).toEqual(a);
    } finally {disposeVehicle(model.root);}
});
