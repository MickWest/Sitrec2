import {Box3, Vector3} from "three";
import "../tools/vehicles/allShapes.js";
import {CARS} from "../tools/vehicles/cars/index.js";
import {CHASSIS_CABS} from "../tools/vehicles/cars/names.js";
import {buildVehicle, disposeVehicle} from "../tools/vehicles/vehicle.js";
import {normalizeParameters, parameterGroups} from "../tools/vehicles/vehicleSchema.js";
import {boxOf, roadPresets as presets, visible} from "./roadVehicleFixtures";

const chassisPresets = presets.filter(item => CHASSIS_CABS.includes(item.parameters.roadShape));
test.each(chassisPresets.map(item => [item.id, item.parameters]))("the chassis of %s fits its cab, axles and length", (id, input) => {
    const parameters = {...normalizeParameters(input), meshQuality: 1}, table = CARS[parameters.roadShape];
    const model = buildVehicle(parameters), parts = visible(model.root), tires = parts.filter(part => part.name === "Tire").map(boxOf);
    expect(tires).toHaveLength(2 * (parameters.axles + (parameters.dualRear ? parameters.axles - (parameters.axles > 3 ? 2 : 1) : 0)));
    for (const tire of tires) expect(tire.min.y).toBeCloseTo(0, 2);
    // No two tires share space, also not the two of a pair.
    tires.forEach((a, i) => tires.slice(i + 1).forEach(b => expect(a.clone().expandByScalar(-.004).intersectsBox(b)).toBe(false)));
    const all = new Box3();
    for (const part of parts) if (!/^(Mirror|Rear bumper|Crew step|Hopper|Bin lift|Hood mirror)/.test(part.name)) all.union(boxOf(part));
    expect(all.max.z).toBeLessThan(parameters.length / 2 + .12); expect(all.min.z).toBeGreaterThan(-parameters.length / 2 - .12);
    expect(all.min.y).toBeGreaterThan(-.005);
    // The cargo starts behind the cab and stays clear of the tires.
    const cab = parts.filter(part => part.name === "Body with wheel arches").map(boxOf)[0], cargo = parts.filter(part => /^(Cargo box|Cargo bed deck|Tipper tub|Cargo tank|Fifth wheel$)/.test(part.name)).map(boxOf);
    for (const box of cargo) {expect(box.max.z).toBeLessThan(cab.min.z + .02); for (const tire of tires) expect(box.min.y).toBeGreaterThan(tire.max.y - .01);}
    expect(cab.max.y).toBeCloseTo(parameters.height * parameters.cabHeight / 100, 1);
    expect(table.chassis).toBeTruthy();
    disposeVehicle(model.root);
});

test("every cargo body fits on every cab, from a toy to the largest size", () => {
    const styles = parameterGroups(normalizeParameters({vehicleType: "truck", roadShape: "cabover"})).flatMap(group => group.fields).find(field => field.key === "cargoStyle").options;
    for (const [i, cargoStyle] of Object.keys(styles).entries()) for (const [j, roadShape] of CHASSIS_CABS.entries()) {
        const sizes = [{length: 8, width: 2.5, height: 3.4, wheelRadius: .5}, {length: .01, width: .01, height: .01, wheelRadius: .01}, {length: 18, width: 3.4, height: 4.5, wheelRadius: .9}, {length: 5, width: 2.5, height: 3, wheelRadius: .9}];
        for (const size of [sizes[0], sizes[1 + (i + j) % 3]]) {
            const parameters = normalizeParameters({vehicleType: "truck", roadShape, cargoStyle, axles: 2 + (i + j) % 3, dualRear: true, dumpTilt: 30, cabHeight: 85, meshQuality: 1, ...size}), model = buildVehicle(parameters);
            for (const part of visible(model.root)) for (const v of part.geometry.attributes.position.array) if (!Number.isFinite(v)) throw new Error(`${cargoStyle} on ${roadShape}: ${part.name}`);
            for (const lens of ["Headlamp 1", "Tail lamp 1", "Tail lamp -1", "Front indicator 1"]) expect([cargoStyle, roadShape, lens, Boolean(model.root.getObjectByName(lens))]).toEqual([cargoStyle, roadShape, lens, true]);
            disposeVehicle(model.root);
        }
    }
});

// Each label in the list has a body of its own, so no choice shows a plain chassis or the body of another choice.
test.each([["a styled cab", {roadShape: "cabover"}, 10], ["the ambulance cab", {roadShape: "vanCab"}, 10], ["the adjustable body", {roadShape: "sculpted"}, 7], ["the straight-sided body", {roadShape: "angular"}, 7]])("every rear body in the list of %s looks different", (_, shape, count) => {
    const parameters = {vehicleType: "truck", length: 8, width: 2.5, height: 3.3, wheelRadius: .5, axles: 3, dualRear: true, cabHeight: 88, meshQuality: 1, ...shape};
    const {options} = parameterGroups(normalizeParameters(parameters)).flatMap(group => group.fields).find(field => field.key === "cargoStyle");
    expect(Object.keys(options)).toHaveLength(count);
    const looks = Object.keys(options).map(cargoStyle => {
        const input = normalizeParameters({...parameters, cargoStyle}), model = buildVehicle(input);
        expect(input.cargoStyle).toBe(cargoStyle);
        // The name and the size of each part.
        const look = visible(model.root).map(part => `${part.name} ${boxOf(part).getSize(new Vector3()).toArray().map(v => v.toFixed(2))}`).sort().join();
        disposeVehicle(model.root);
        return look;
    });
    expect(new Set(looks).size).toBe(count);
});

test("an open bed has sides and an end, and a design without one says so", () => {
    const parameters = normalizeParameters({...presets.find(item => item.id === "road-flatbed").parameters, cargoStyle: "pickup"}), model = buildVehicle(parameters);
    const names = new Set(visible(model.root).map(part => part.name)), deck = boxOf(model.root.getObjectByName("Cargo bed deck")), sides = boxOf(model.root.getObjectByName("Bed side"));
    for (const name of ["Bed side", "Bed end", "Bed post"]) expect([name, names.has(name)]).toEqual([name, true]);
    expect(sides.max.y - deck.max.y).toBeGreaterThan(.4); expect(sides.max.x - sides.min.x).toBeCloseTo(parameters.width, 1);
    const {options} = parameterGroups(parameters).flatMap(group => group.fields).find(field => field.key === "cargoStyle");
    expect(options.none).toBe("Bare chassis");
    // A recipe from a styled cab still opens as an adjustable body.
    expect(normalizeParameters({...parameters, roadShape: "sculpted", cargoStyle: "fire"}).cargoStyle).toBe("box");
    disposeVehicle(model.root);
});

test("the hoist of a tipper stays on its bed, and a second steered axle turns with the first", () => {
    const {parameters} = presets.find(item => item.id === "road-dump-four");
    for (const dumpTilt of [0, 25, 55]) {
        const model = buildVehicle({...normalizeParameters(parameters), dumpTilt, steering: 20, meshQuality: 1}); model.root.updateMatrixWorld(true);
        const bed = model.root.getObjectByName("Cargo bed"), front = bed.getObjectByName("Tipper front"), rods = visible(model.root).filter(part => part.name === "Hoist cylinder");
        // The thinnest rod is the last one, and its upper end touches the front wall.
        const end = rods.at(-1).localToWorld(new Vector3(0, .5, 0)), wall = new Box3().setFromBufferAttribute(front.geometry.attributes.position);
        expect(wall.distanceToPoint(bed.worldToLocal(end))).toBeLessThan(.09);
        const turn = axle => model.root.getObjectByName(`Wheel mount 1 ${axle}`).rotation.y;
        expect(turn(0)).toBeCloseTo(20 * Math.PI / 180, 6); expect(turn(1)).toBeGreaterThan(.1); expect(turn(1)).toBeLessThan(turn(0)); expect(turn(2)).toBe(0);
        disposeVehicle(model.root);
    }
});

test("a cab on a chassis shows the controls of its axles and cargo, and the length stretches the chassis only", () => {
    const parameters = normalizeParameters(presets.find(item => item.id === "road-box-heavy").parameters), keys = parameterGroups(parameters).flatMap(group => group.fields.map(field => field.key));
    expect(keys).toEqual(expect.arrayContaining(["axles", "wheelbase", "dualRear", "cargoStyle", "cargoLevel", "dumpTilt", "cargoColor", "cabHeight"]));
    expect(keys.filter(key => ["cabFront", "beltLevel", "sideWindows", "spoiler"].includes(key))).toEqual([]);
    const cab = length => {const model = buildVehicle({...parameters, length, meshQuality: 1}), size = boxOf(model.root.getObjectByName("Windscreen")).getSize(new Vector3()); disposeVehicle(model.root); return size;};
    expect(cab(12).distanceTo(cab(10))).toBeLessThan(1e-4);
});
