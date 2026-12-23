import {Box3, BufferGeometry, Mesh, Raycaster, Vector3} from "three";
import "../tools/vehicles/allShapes.js";
import {buildAircraft, disposeAircraft} from "../tools/vehicles/aircraft.js";
import {AIRFRAMES} from "../tools/vehicles/airframes/index.js";
import {AIRFRAME_NAMES, AIRFRAME_TRAITS} from "../tools/vehicles/airframes/names.js";
import {curve} from "../tools/vehicles/curves.js";
import {isMeasured, isStyledCar} from "../tools/vehicles/legacyParameters.js";
import {MEASURED_AIRFRAME_REVISION} from "../tools/vehicles/recipeFormat.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {parameterGroups, normalizeParameters} from "../tools/vehicles/vehicleSchema.js";
import {buildVehicle} from "../tools/vehicles/vehicle.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";

// Every preset with a measured shape is tested. A new table needs no change here.
const shapes = PRESETS.filter(item => isMeasured(item.parameters)).map(item => [item.id, AIRFRAMES[item.parameters.airframe]]);
const preset = id => PRESETS.find(item => item.id === id).parameters;
const worldPoints = ({geometry: {attributes: {position}}, matrixWorld}) =>
    Array.from({length: position.count}, (_, i) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(matrixWorld));
const vertices = root => {
    const list = [];
    root.updateWorldMatrix(true, true);
    root.traverse(object => {if (object.isMesh) for (const point of worldPoints(object)) list.push(point);});
    return list;
};

// The visible parts of a model inside a box, as small meshes with the same names and materials.
// A ray through these takes a small part of the time of a ray through a complete aircraft.
const cutOut = (root, box) => {
    const parts = [], reach = new Box3();
    root.traverse(object => {
        if (!object.isMesh || !object.visible || object.userData.thermalOnly || !box.intersectsBox(reach.setFromObject(object))) return;
        const points = worldPoints(object), index = object.geometry.index, inside = [];
        for (let i = 0; i < index.count; i += 3) {
            const triangle = [0, 1, 2].map(k => points[index.getX(i + k)]);
            if (box.intersectsBox(reach.setFromPoints(triangle))) inside.push(...triangle);
        }
        const part = new Mesh(new BufferGeometry().setFromPoints(inside), object.material);
        part.name = object.name;
        parts.push(part);
    });
    return parts;
};

// One coarse model with its gear down answers every question about a shape. With more than a
// hundred shapes, a full build for each question would take many minutes.
describe.each(shapes)("measured shape %s", (id, table) => {
    let model;
    beforeAll(() => {model = buildAircraft({...preset(id), gear: true, tipMissiles: false, meshQuality: 1}); model.root.updateWorldMatrix(true, true);});
    afterAll(() => disposeAircraft(model.root));

    test("the stations of every section run from front to rear", () => {
        const sections = [table.body.rings, ...[table.canopy ?? []].flat().map(canopy => canopy.rings), ...table.lofts.map(loft => loft.rings)];
        for (const rings of sections) for (let i = 1; i < rings.length; i++) expect(rings[i][0]).toBeGreaterThan(rings[i - 1][0]);
    });

    test("the model has finite geometry at the published size", () => {
        const {length, span, rotorDiameter} = preset(id), turning = new Set(), solid = [];
        for (const {parent} of model.propellers) parent.traverse(part => turning.add(part));
        // The spinner of a nose propeller is part of the length.
        const counts = part => !turning.has(part) || part.name === "Propeller spinner";
        model.root.traverse(part => {if (part.isMesh && !part.userData.thermalOnly && counts(part)) solid.push(...vertices(part));});
        expect(vertices(model.root).every(v => [v.x, v.y, v.z].every(Number.isFinite))).toBe(true);
        const size = new Box3().setFromPoints(solid).getSize(new Vector3());
        // A sensor can stand ahead of a helicopter's nose, and a published length leaves out the nose probe.
        const probe = Math.max(0, ...(table.probes ?? []).flatMap(({from, to}) => [-from[0], -to[0]])) * length / table.length;
        expect(size.z).toBeGreaterThan(length - .001);
        expect(size.z).toBeLessThan(length * (table.rotors ? 1.06 : 1) + probe + .02);
        if (table.rotors) {
            const [main] = model.propellers, hub = main.getWorldPosition(new Vector3());
            expect(2 * Math.max(...vertices(main).map(v => v.distanceTo(hub))) / rotorDiameter).toBeCloseTo(1, 1);
        } else {
            // The lamp lenses stand slightly proud of the wingtips.
            expect(size.x).toBeGreaterThanOrEqual(span - .001);
            expect(size.x).toBeLessThan(span + .1);
        }
    });

    test("the fins, wings and tail grow out of the skin", () => {
        const skins = [], fins = [], wings = [], roots = [];
        model.root.traverse(object => {
            if (!object.isMesh) return;
            if (object.name === "Fuselage" || table.lofts.some(loft => object.name.startsWith(loft.name))) skins.push(object);
            if (/^Vertical fin/.test(object.name)) fins.push(object);
            if (/^Wing( -?1)?$/.test(object.name)) wings.push(object);
        });
        const ray = new Raycaster();
        model.root.traverse(object => {
            const panel = object.isMesh && table.panels.find(item => new RegExp(`^${item.name}( -?1)?$`).test(object.name));
            if (!panel) return;
            // The root edge is the lowest one of a fin, and the one nearest to the centerline of a wing.
            const upright = panel.plane === "side", points = vertices(object), out = upright ? point => point.y : point => Math.abs(point.x);
            const root = Math.min(...points.map(out)), edge = points.filter(point => out(point) < root + .01);
            const middle = edge.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(edge.length);
            // A fin cap covers the open top edge of its fin, and a wingtip the open end of its wing.
            const base = {"Fin cap": "Vertical fin", Wingtip: "Wing"}[panel.name];
            if (base) {
                const part = model.root.getObjectByName(object.name.replace(panel.name, base));
                roots.push([object.name, Math.max(...vertices(part).map(out)) >= out(middle) - 1e-6]);
                return;
            }
            ray.set(new Vector3(middle.x, 100, middle.z), new Vector3(0, -1, 0));
            // A tailplane can stand on the fin.
            // A fence stands on the wing.
            const [hit] = ray.intersectObjects(/fence/.test(object.name) ? wings : upright ? skins : [...skins, ...fins], false);
            roots.push([object.name, Boolean(hit) && hit.point.y >= middle.y]);
        });
        expect(roots.length).toBeGreaterThanOrEqual(table.panels.length);
        expect(roots.filter(([, buried]) => !buried)).toEqual([]);
    });

    // The end of an engine section or a tail shelf inside an exhaust shows as a painted disc.
    if (table.nozzles) test("nothing but the exhaust shows inside each nozzle", () => {
        const scale = preset(id).length / table.length, ray = new Raycaster(), seen = new Set();
        table.nozzles.flatMap(item => item.mirror ? [item, {...item, w: -item.w}] : [item]).forEach(({w = 0, h, inner}, index) => {
            const cavity = model.root.getObjectByName(`Exhaust opening ${index + 1}`).getWorldPosition(new Vector3()), [end, radius] = inner[0];
            const rear = new Vector3(cavity.x, cavity.y, (table.length / 2 - end) * scale);
            expect(cavity.y).toBeCloseTo(h * scale, 5);
            // From the open end to just behind the closed end: a ray that finds nothing here has left the exhaust.
            const wide = radius * scale * 1.5, parts = cutOut(model.root, new Box3(new Vector3(rear.x - wide, rear.y - wide, rear.z - .02), new Vector3(rear.x + wide, rear.y + wide, cavity.z + .1)));
            for (const share of [0, .4, .8]) for (let k = 0; k < 8; k++) for (const lean of [0, .2, -.2]) {
                // A small turn, because a ray that runs along the seam of two triangles can pass between them.
                const turn = k * Math.PI / 4 + .05, side = new Vector3(Math.cos(turn), Math.sin(turn), 0);
                ray.set(rear.clone().addScaledVector(side, share * radius * scale).setZ(rear.z - .01), new Vector3(0, 0, 1).addScaledVector(side, lean).normalize());
                seen.add(ray.intersectObjects(parts, false)[0]?.object.name);
            }
        });
        expect([...seen].filter(name => !/xhaust/.test(name ?? "sky"))).toEqual([]);
    });

    test("the wheels stand on one ground plane", () => {
        // An aircraft with a tail wheel can stand nose up, so the plane goes through the front and rear wheels.
        const wheels = [];
        model.root.traverse(object => {
            if (!object.isMesh || !/tyre|tire|wheel/i.test(object.name)) return;
            const box = new Box3().setFromObject(object);
            wheels.push({y: box.min.y, z: box.getCenter(new Vector3()).z});
        });
        const lowest = list => list.reduce((a, b) => b.y < a.y ? b : a), middle = wheels.reduce((sum, {z}) => sum + z, 0) / wheels.length;
        const front = lowest(wheels.filter(({z}) => z > middle)), rear = lowest(wheels.filter(({z}) => z <= middle));
        const slope = (rear.y - front.y) / (rear.z - front.z), ground = z => front.y + slope * (z - front.z);
        expect(Math.abs(slope)).toBeLessThan(table.rotors ? .13 : .02);
        expect(wheels.filter(({y, z}) => y < ground(z) + .05).length).toBeGreaterThanOrEqual(3);
        const turning = new Set(model.propellers.map(({parent}) => parent)), fixed = [];
        model.root.children.forEach(part => {if (!turning.has(part)) fixed.push(...vertices(part));});
        expect(fixed.filter(({y, z}) => y < ground(z) - .02)).toEqual([]);
    });

    test("the recipe needs the measured generator and keeps its shape", () => {
        const recipe = createVehicleRecipe(preset(id), "Test", id);
        expect(recipe.generatorRevision).toBe(MEASURED_AIRFRAME_REVISION);
        expect(readVehicleRecipe(JSON.parse(JSON.stringify(recipe)))).toEqual(recipe);
    });
});

// The controls have the same code for every shape, so one jet and one helicopter are enough.
describe.each(["mil-jf17", "mil-uh60"])("controls of %s", id => {
    const p = {...preset(id), meshQuality: 1}, rotary = Boolean(AIRFRAMES[p.airframe].rotors);
    const build = changes => buildAircraft({...normalizeParameters({...p, ...changes}), meshQuality: 1});

    test("the size controls stretch the model", () => {
        const wide = rotary ? "rotorDiameter" : "span";
        const base = build({}), long = build({length: p.length * 1.1}), broad = build({[wide]: p[wide] * 1.2});
        if (rotary) expect(long.stats.size.y).toBeGreaterThan(base.stats.size.y * 1.05);
        else expect(long.stats.size.z / base.stats.size.z).toBeCloseTo(1.1, 3);
        expect(broad.stats.size.x / base.stats.size.x).toBeCloseTo(1.2, 1);
        for (const model of [base, long, broad]) disposeAircraft(model.root);
    });

    test("each shape and paint control changes the model", () => {
        const signature = changes => {
            const model = build(changes), colors = [];
            model.root.traverse(object => {
                if (!object.isMesh) return;
                const tones = object.geometry.attributes.color?.array ?? [];
                colors.push(`${object.name}${object.material.color?.getHexString()}${object.material.roughness}${tones.reduce((sum, tone) => sum + tone, 0)},${object.geometry.attributes.position.count}`);
            });
            const size = model.stats.size, text = `${size.x.toFixed(3)},${size.y.toFixed(3)},${size.z.toFixed(3)} ${colors.join()}`;
            disposeAircraft(model.root);
            return text;
        };
        const base = signature({});
        const groups = parameterGroups(normalizeParameters(p)).filter(group => ["Measured airframe", "Paint & markings"].includes(group.name));
        const fields = groups.flatMap(group => group.fields);
        expect(fields.length).toBeGreaterThan(8);
        for (const field of fields) {
            const now = p[field.key] ?? field.value;
            const next = field.type === "checkbox" ? !now : field.type === "color" ? "#123456" : field.type === "select" ? "adjustable" : now * 1.05;
            expect([field.key, signature({[field.key]: next}) !== base]).toEqual([field.key, true]);
        }
    });
});

test("only the measured aircraft and the styled cars ask for the measured generator", () => {
    for (const item of PRESETS.filter(item => item.parameters.craftStyle === undefined && !isMeasured(item.parameters) && !isStyledCar(item.parameters)))
        expect(createVehicleRecipe(item.parameters, "Test", item.id).generatorRevision).toBeLessThan(MEASURED_AIRFRAME_REVISION);
    expect(isMeasured({vehicleType: "bird"})).toBe(false);
    // The startup bundle has the names only.
    expect(AIRFRAME_NAMES).toEqual(Object.fromEntries(Object.entries(AIRFRAMES).map(([key, table]) => [key, table.name])));
    for (const [trait, keys] of Object.entries(AIRFRAME_TRAITS)) expect([trait, keys]).toEqual([trait, Object.keys(AIRFRAMES).filter(key => AIRFRAMES[key][trait])]);
    expect(Object.keys(AIRFRAMES).sort()).toEqual(shapes.map(([id]) => preset(id).airframe).sort());
});

test("the side lamps of every measured helicopter shine at their lenses", () => {
    for (const [id, table] of shapes.filter(([, table]) => table.rotors)) {
        const model = buildVehicle({...preset(id), meshQuality: 1});
        for (const [side, role] of [[1, "Left Position Red"], [-1, "Right Position Green"]]) {
            const lens = new Box3().setFromObject(model.root.getObjectByName(`Navigation lens ${side}`)), light = model.root.getObjectByName(role).getWorldPosition(new Vector3());
            expect([id, lens.distanceToPoint(light) < .06]).toEqual([id, true]);
        }
        disposeAircraft(model.root);
    }
});

test("the station curve meets each measurement and does not overshoot", () => {
    const rows = [[0, 0], [1, 1], [2, 1], [3, .2], [5, .1]], at = curve(rows);
    for (const [x, y] of rows) expect(at(x)[1]).toBeCloseTo(y, 9);
    for (let x = 1; x <= 2; x += .05) expect(at(x)[1]).toBeCloseTo(1, 9);
    for (let x = 0; x <= 5; x += .05) expect(at(x)[1]).toBeLessThanOrEqual(1 + 1e-9);
});
