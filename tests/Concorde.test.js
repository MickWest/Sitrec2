import {Box3, Vector3} from "three";
import {buildAircraft, disposeAircraft} from "../tools/vehicles/aircraft.js";
import {PRESETS} from "../tools/vehicles/parameters.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";

const p = PRESETS.find(item => item.id === "concorde").parameters;
const build = overrides => buildAircraft({...p, ...overrides});
const station = z => p.length / 2 - z;

test("Concorde has a continuous ogee and a single swept fin without tailplanes", () => {
    const {root, stats} = build();
    expect(stats.size.x).toBeCloseTo(25.56, 2);
    expect(stats.size.z).toBeCloseTo(62.10, 2);
    expect(stats.size.y).toBeCloseTo(11.4, 2);
    expect(root.getObjectByName("Tailplane 1")).toBeUndefined();
    expect(root.getObjectByName("Vertical fin 1")).toBeDefined();
    for (const side of [-1, 1]) {
        const vertices = root.getObjectByName("Wing "+side).geometry.attributes.position;
        const edge = s => {
            const v = [];
            for (let i = 0; i < vertices.count; i++)
                if (Math.abs(vertices.getX(i)-12.78*s*side)<.002) v.push(station(vertices.getZ(i)));
            return [Math.min(...v), Math.max(...v)];
        };
        const [le,te] = edge(0);
        expect(te-le).toBeCloseTo(27.66,2);
        for (const [s,x] of [[.25,24.6],[.5,34],[.75,39.3],[1,46.1]]) {
            expect(edge(s)[0]).toBeCloseTo(x,0);
            expect(edge(s)[1]).toBeGreaterThan(47);
        }
    }
    disposeAircraft(root);
});

test("a twin nose gear and two four-wheel bogies share a contact plane", () => {
    const {root} = build();
    const tires = root.children.filter(o=>o.name.endsWith(" tire") && !o.name.includes("bumper"));
    expect(tires).toHaveLength(10);
    const mean = (objects,axis) => objects.reduce((sum,o)=>sum+o.position[axis],0)/objects.length;
    const nose = tires.filter(o=>o.name.startsWith("Nose"));
    const main = tires.filter(o=>!nose.includes(o));
    expect(nose).toHaveLength(2);
    expect(station(mean(nose,"z"))).toBeCloseTo(19.23,2);
    expect(mean(nose,"z")-mean(main,"z")).toBeCloseTo(18.19,2);
    expect(mean(main.filter(o=>o.position.x>0),"x") * 2).toBeCloseTo(7.72,2);
    for (const tire of tires) expect(new Box3().setFromObject(tire,true).min.y).toBeCloseTo(-5,2);
    const raised = build({gear:false});
    expect(raised.root.children.some(o=>o.name.endsWith(" tire"))).toBe(false);
    const tip = r => r.getObjectByName("Fuselage").geometry.attributes.position.getY(0);
    expect(tip(raised.root)-tip(root)).toBeCloseTo(.65,1);
    disposeAircraft(raised.root);
    disposeAircraft(root);
});

test("the two engine pairs end abreast and their thermal openings follow the visible ducts", () => {
    const {root,thermalAnchors} = build();
    expect(thermalAnchors).toHaveLength(4);
    const points = thermalAnchors.map(a => a.parent.localToWorld(new Vector3(...a.position)));
    expect(points.map(v=>Math.round(v.x*10)).sort((a,b)=>a-b)).toEqual([-62,-46,46,62]);
    for (const [i,point] of points.entries()) {
        const anchor = thermalAnchors[i];
        expect(station(point.z)).toBeCloseTo(48.5,1);
        expect(point.y).toBeLessThan(-1);
        expect(point.distanceTo(anchor.cavity.getWorldPosition(new Vector3()))).toBeLessThan(.001);
        expect(anchor.cavity.userData.thermal.zone).toBe("jet_cavity");
        expect(anchor.wall.userData.thermal.zone).toBe("jet_nozzle");
        expect(root.getObjectByName("Engine pylon "+(i+1))).toBeUndefined();
    }
    disposeAircraft(root);
});

test("Object Designer preserves new options and the shapes in older Concorde saves", () => {
    const recipe = createVehicleRecipe(p,"Concorde","concorde");
    expect(recipe.generatorRevision).toBe(12);
    expect(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))).parameters).toMatchObject({
        noseProfile:"concorde",wingPlanform:"ogival",engineMount:"ducts",gearStyle:"bogie"});
    const legacy = createVehicleRecipe({...p,noseProfile:"auto",wingPlanform:"taper",engineLength:6,
        engineMount:"paired",gearStyle:"tricycle"},"Original","concorde");
    expect(legacy.generatorRevision).toBeLessThan(12);
    expect(readVehicleRecipe(legacy).parameters.wingPlanform).toBe("taper");
});
