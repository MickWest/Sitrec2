import {Box3, Vector3} from "three";
import {CARS} from "../tools/vehicles/cars/index.js";
import {CAR_NAMES, CHASSIS_CABS} from "../tools/vehicles/cars/names.js";
import {isStyledCar} from "../tools/vehicles/legacyParameters.js";
import {buildStyledCar} from "../tools/vehicles/styledCar.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {normalizeParameters} from "../tools/vehicles/vehicleSchema.js";
import {roadPresets as presets, visible} from "./roadVehicleFixtures";

const areaOf = mesh => {
    const v = mesh.geometry.attributes.position, [a, b, c] = [0, 1, 2].map(() => new Vector3());
    let sum = 0;
    for (let i = 0; i < v.count; i += 3) {
        a.fromBufferAttribute(v, i); b.fromBufferAttribute(v, i + 1).sub(a); c.fromBufferAttribute(v, i + 2).sub(a);
        sum += b.cross(c).length() / 2;
    }
    return sum;
};

test("every car, truck and bus preset has a styled body", () => {
    expect(presets.length).toBeGreaterThanOrEqual(36);
    // The startup bundle has the names only.
    expect(CAR_NAMES).toEqual(Object.fromEntries(Object.entries(CARS).map(([key, table]) => [key, table.name])));
    expect(CHASSIS_CABS).toEqual(Object.keys(CARS).filter(key => CARS[key].chassis));
    expect(new Set(presets.map(item => item.parameters.roadShape))).toEqual(new Set(Object.keys(CARS)));
    expect(presets.filter(item => !isStyledCar(item.parameters)).map(item => item.id)).toEqual([]);
});

describe.each(Object.entries(CARS))("road body %s", (key, table) => {
    // A table with a chassis is the cab only. "none" leaves the frame and the wheels behind it.
    const parameters = normalizeParameters({vehicleType: "car", roadShape: key, length: table.chassis ? table.length + 5 : table.length, width: table.width, height: table.height, wheelRadius: table.wheel.radius, tireWidth: .22, meshQuality: 2, cargoStyle: "none"});
    let model;
    beforeAll(() => {model = buildStyledCar(parameters, table);});
    afterAll(() => disposeVehicle(model.root));

    test("the curves run from the front bumper to the tail", () => {
        for (const curve of ["top", "edge", "belt", "plan", "low"]) {
            const rows = table[curve];
            for (let i = 1; i < rows.length; i++) expect(rows[i][0]).toBeGreaterThan(rows[i - 1][0]);
            expect([curve, rows[0][0], rows.at(-1)[0]]).toEqual([curve, 0, expect.closeTo(table.top.at(-1)[0], 6)]);
        }
        if (!table.chassis) expect(table.top.at(-1)[0]).toBeCloseTo(table.length, 6);
    });

    test("the body has its stated size and stands on its wheels", () => {
        const body = new Box3(), low = [];
        for (const part of visible(model.root)) {
            for (const v of part.geometry.attributes.position.array) if (!Number.isFinite(v)) throw new Error(part.name);
            if (table.chassis && /^(Tail |Rear |Number)/.test(part.name)) continue;
            if (/^(Body with|Hood|Side window|Underbody|Tail |Grille|Lower|Rear bumper trim|Roof unit)/.test(part.name)) body.expandByObject(part, true);
            if (part.name === "Tire") low.push(new Box3().setFromObject(part, true).min.y);
        }
        const size = body.getSize(new Vector3());
        expect(size.z).toBeCloseTo(table.top.at(-1)[0], 1);
        // The wheel arches swell a little past the stated width, and those of dual wheels swell more.
        expect(size.x).toBeGreaterThan(table.width - .03);
        expect(size.x).toBeLessThan(table.width + .07 + 2*Math.max(0, (table.flare ?? 0) - .03, ...table.flares ?? []));
        expect(body.max.y).toBeCloseTo(table.height, 1);
        const axles = table.wheel.axles?.length ?? 2;
        expect(low).toHaveLength(axles * 2 + (table.wheel.dual ? (axles - 1) * 2 : 0));
        for (const y of low) expect(y).toBeCloseTo(0, 2);
        expect(new Box3().setFromObject(model.root).min.y).toBeGreaterThan(-.005);
    });

    test("every outline in the table lands on the body", () => {
        const names = new Set(visible(model.root).map(part => part.name));
        const wanted = [...table.details, ...table.face].map(item => item.name ?? "Panel gap");
        for (const name of wanted) expect([name, names.has(name) || names.has(`${name} 1`) && names.has(`${name} -1`)]).toEqual([name, true]);
        for (const name of ["Headlamp 1", "Headlamp -1", "Tail lamp 1", "Tail lamp -1", "Front indicator 1", "Side window", "Windscreen", ...table.windows.some(item => item.on === "rear") ? ["Rear screen"] : []]) expect([name, names.has(name)]).toEqual([name, true]);
        expect(visible(model.root).filter(part => part.name === "Side window").every(part => areaOf(part) > .5)).toBe(true);
    });

    test("cutting the skin loses nothing and adds nothing", () => {
        // The bed of a pickup is a hole, so both bodies are without it.
        const whole = buildStyledCar(parameters, {...table, bed: undefined}), plain = buildStyledCar(parameters, {...table, bed: undefined, windows: [], details: [], face: [], cladding: undefined});
        const cuts = new Set(["Body with wheel arches", "Hood", "Underbody", "Window seal", "Windscreen", "Rear screen", "Side window", "Panel gap", "Wheel arch trim", "Sill trim",
            ...[...table.windows, ...table.details, ...table.face].flatMap(item => item.numbered ? [`${item.name} 1`, `${item.name} -1`] : [item.name])]);
        const skin = root => visible(root).filter(part => cuts.has(part.name) && !part.geometry.index && !(table.chassis && /^(Tail lamp|Rear )/.test(part.name))).reduce((sum, part) => sum + areaOf(part), 0);
        expect(skin(whole.root) / skin(plain.root)).toBeCloseTo(1, 3);
        for (const car of [whole, plain]) disposeVehicle(car.root);
    });
});
