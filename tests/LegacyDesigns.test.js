import {PRESETS, parameterGroups} from "../tools/vehicles/vehicleParameters.js";
import {createVehicleFilter} from "../tools/vehicles/catalog.js";
import {createVehicleRecipe,readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {generateDisplayVehicle,generateVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {referenceRecord} from "../tools/vehicles/presetReferences.js";

const presets = PRESETS.filter(createVehicleFilter({kind:"legacy"}));

test("Legacy offers twenty pairs, also available in their ordinary sections", () => {
    expect(presets).toHaveLength(20);
    expect(new Set(presets.map(p => p.modelName)).size).toBe(20);
    for (const preset of presets) {
        expect(createVehicleFilter({kind:preset.vehicleType})(preset)).toBe(true);
        expect(preset).not.toHaveProperty("file");
        expect(parameterGroups(preset.parameters).some(g => g.fields.some(f => f.type==="color"))).toBe(true);
    }
});

test.each(presets.map(p => [p.id,p]))("%s regenerates without a preset ID, asset or texture", (_,preset) => {
    const {parameters,reference} = preset;
    const recipe = createVehicleRecipe(parameters,preset.name);
    const json = JSON.stringify(recipe);
    expect(json.length).toBeLessThan(6000);
    expect(json).not.toMatch(/\.glb|data:|https?:|boeing737/i);
    const restored = readVehicleRecipe(JSON.parse(json));
    expect(restored.parameters).toEqual(parameters);
    const model = generateDisplayVehicle(restored);
    const {x,y,z} = model.stats.size;
    expect(model.stats.triangles).toBeGreaterThan(0);
    expect(x).toBeCloseTo(reference.wingspan,2);
    // Two-blade rotor is parked across the fuselage. Overall published
    // length includes the forward reach of the rotating blade.
    const length = preset.vehicleType === "helicopter" ?
        model.propellers[0].position.z + parameters.rotorDiameter/2 - model.bounds.min.z : z;
    expect(length).toBeCloseTo(reference.length,2);
    if (reference.height) expect(y).toBeCloseTo(reference.height,2);
    const textures = new Set();
    const invalid = new Set();
    model.root.traverse(part => {
        if (part.isMesh && !part.geometry.attributes.position.array.every(Number.isFinite)) invalid.add(part.name);
        for (const material of [part.material].flat()) {
            if (material && Object.values(material).some(value => value?.isTexture)) textures.add(part.name);
        }
    });
    expect([...textures]).toEqual([]);
    expect([...invalid]).toEqual([]);
    disposeVehicle(model.root);
});

test("the loaded and clean variants share a fixed-wing design with editable pods", () => {
    const [loaded,clean] = presets.filter(p => p.modelName.startsWith("MQ-9")).map(p => p.parameters);
    expect(loaded).toMatchObject({droneStyle:"fixedwing",podPairs:3,gear:true});
    expect({...loaded,podPairs:0}).toEqual(clean);
    for (const p of [loaded,clean]) {
        const model = generateDisplayVehicle(createVehicleRecipe(p));
        expect(model.root.children.filter(part => part.name==="External pod")).toHaveLength(p.podPairs*2);
        disposeVehicle(model.root);
    }
});

test("reference records preserve catalog measurements and distinguish illustrative models", () => {
    for (const preset of PRESETS) {
        const record = referenceRecord(preset);
        if (!preset.reference || preset.parameters.craftStyle === "light") {
            expect(record).toBeNull();
            continue;
        }
        expect(record.dimensions).not.toMatch(/NaN|undefined/);
        if (preset.reference.source) expect(record.entries.map(row => row[2])).toContain(preset.reference.source);
        if (preset.modelName && record.quality !== "Illustrative") expect(record.entries.length).toBeGreaterThan(1);
    }
    const ship = presets.find(p => p.id === "legacy-lcs");
    expect(ship.parameters).toMatchObject({shipStyle:"independence",hullNumber:2});
    expect(referenceRecord(ship).entries[0][1]).toContain("127.6 m");
    for (const p of PRESETS.filter(p => p.parameters.pusherDetails && p.id.startsWith("legacy-"))) {
        expect(createVehicleRecipe(p.parameters).generatorRevision).toBe(15);
        expect(referenceRecord(p).dimensions).toContain("10.9728 m");
        expect(referenceRecord(p).entries.some(([,note]) => note.includes("66 ft"))).toBe(true);
    }
});

test.each(["legacy-a10"])("%s has level inner wings, raised outer wings and endplate fins", id => {
    const preset = PRESETS.find(p=>p.id===id);
    const p = preset.parameters;
    expect(referenceRecord(preset).entries.some(([title])=>title.endsWith("3-view.svg"))).toBe(true);
    expect(p.length).toBeCloseTo(16.256,4);
    expect(p.span).toBeCloseTo(17.526,4);
    const model = generateVehicle(createVehicleRecipe(p));
    const wing = model.root.getObjectByName("Wing 1").geometry.attributes.position;
    const leading = station => {
        let z = -Infinity, y;
        for (let i=0;i<wing.count;i++) {
            if (Math.abs(wing.getX(i)-station*p.span/2)>.0001 || wing.getZ(i)<=z) continue;
            z=wing.getZ(i);
            y=wing.getY(i);
        }
        return y;
    };
    expect(leading(1/3)).toBeCloseTo(leading(0),4);
    expect(leading(.9)).toBeGreaterThan(leading(0)+.36);
    for (const side of [-1,1]) {
        const g=model.root.getObjectByName("Vertical fin "+side).geometry;
        g.computeBoundingBox();
        expect((g.boundingBox.min.x+g.boundingBox.max.x)/2).toBeCloseTo(side*p.tailSpan/2,3);
        expect(g.boundingBox.min.y).toBeLessThan(leading(0));
    }
    expect(model.root.children.filter(o=>o.name==="Tucked wheel")).toHaveLength(2);
    disposeVehicle(model.root);
});

test("the Super Hornet keeps the clipped stabilizers aft of the engines", () => {
    const {parameters} = presets.find(p => p.id === "legacy-fa18f");
    const model = generateVehicle(createVehicleRecipe(parameters));
    const outlet = model.root.getObjectByName("Exhaust opening 1");
    for (const side of [-1,1]) {
        const geometry = model.root.getObjectByName("Tailplane "+side).geometry;
        geometry.computeBoundingBox();
        expect(geometry.boundingBox.min.z).toBeLessThan(outlet.position.z-.5);
        expect(geometry.boundingBox.max.z).toBeGreaterThan(outlet.position.z+2);
    }
    expect(model.root.children.filter(o => o.name === "Headrest")).toHaveLength(2);
    disposeVehicle(model.root);
});

test("Commander has the drawing’s tail span, wheel track and common ground plane", () => {
    const preset = presets.find(p => p.id === "legacy-ac690");
    const recipe = createVehicleRecipe(preset.parameters);
    expect(recipe.generatorRevision).toBe(16);
    expect(referenceRecord(preset).entries.some(([,note])=>note.includes("15 ft 5 in"))).toBe(true);
    const model = generateVehicle(recipe);
    const part = name => model.root.getObjectByName(name);
    const port = part("Port main gear tire"), starboard = part("Starboard main gear tire");
    expect(port.position.x-starboard.position.x).toBeCloseTo(185*.0254,4);
    for (const tire of [port,starboard,part("Nose gear tire")]) {
        tire.geometry.computeBoundingBox();
        expect(tire.position.y+tire.geometry.boundingBox.min.x).toBeCloseTo(model.bounds.min.y,4);
    }
    for (const side of [-1,1]) {
        const tail = part("Tailplane "+side).geometry;
        tail.computeBoundingBox();
        const tip = side>0 ? tail.boundingBox.max.x : -tail.boundingBox.min.x;
        expect(tip*2).toBeCloseTo(237.3*.0254,4);
    }
    expect(model.propellers).toHaveLength(2);
    expect(model.root.getObjectsByProperty("name","Cowling face")).toHaveLength(2);
    disposeVehicle(model.root);
});

test("Commander front windows meet the side panes without a dip at the center post", () => {
    const preset = presets.find(p => p.id === "legacy-ac690");
    const model = generateVehicle(createVehicleRecipe(preset.parameters));
    for (const side of [-1,1]) {
        const bounds = name => {
            const geometry = model.root.getObjectByName(name+" "+side).geometry;
            geometry.computeBoundingBox();
            return geometry.boundingBox;
        };
        const front = bounds("Windshield front");
        const lateral = bounds("Windshield side");
        expect(Math.abs(front.max.y-lateral.max.y)).toBeLessThan(.12);
        expect(Math.abs(front.min.y-lateral.min.y)).toBeLessThan(.08);
        expect(front.min.z).toBeGreaterThan(lateral.min.z);
        const vertices = model.root.getObjectByName("Windshield front "+side).geometry.attributes.position;
        let centerTop = -Infinity;
        for (let i=0;i<vertices.count;i++) {
            expect(side*vertices.getX(i)).toBeGreaterThan(0);
            if (Math.abs(vertices.getX(i))<.08) centerTop = Math.max(centerTop,vertices.getY(i));
        }
        expect(centerTop).toBeGreaterThan(lateral.max.y-.035);
        expect(bounds("Upper cockpit pane").min.y).toBeGreaterThan(lateral.max.y);
    }
    disposeVehicle(model.root);
});

test("the saucer has a circular rim at every diameter", () => {
    const {parameters} = presets.find(p => p.modelName==="Saucer");
    for (const span of [3,8]) {
        const model = generateDisplayVehicle(createVehicleRecipe({...parameters,span}));
        const points = model.root.getObjectByName("Disc").geometry.attributes.position;
        const radii = [];
        for (let i=0; i<points.count; i++) if (points.getY(i)===0)
            radii.push(Math.hypot(points.getX(i),points.getZ(i)));
        expect(radii.length).toBeGreaterThan(100);
        expect(Math.min(...radii)).toBeCloseTo(span/2,5);
        expect(Math.max(...radii)).toBeCloseTo(span/2,5);
        disposeVehicle(model.root);
    }
});

test.each([
    ["legacy-mq9-loaded","pusherDetails","Tip fence upper"],
    ["legacy-mq9-clean","pusherDetails","Dorsal cap"],
    ["legacy-a10","thunderboltDetails","Canopy bow"],
    ["legacy-bell206","rangerCabin","Turbine cowling"],
    ["a340-600-legacy","demoBands","Demonstrator titles"],
    ["legacy-lcs","trimaranDetails","Sloped deckhouse"],
    ["legacy-fa18f","blendedRoots","Wing shoulder"],
    ["legacy-fa18f","displayTanks","External tank"],
    ["legacy-fa18f","hornetDetails","Dorsal blade"],
    ["legacy-pa28","pinstripes","Waist pinstripe"],
])("%s can disable optional detail in a standalone recipe", (id,key,part) => {
    const {parameters} = presets.find(p => p.id===id);
    for (const enabled of [true,false]) {
        const model = generateDisplayVehicle(createVehicleRecipe({...parameters,[key]:enabled}));
        expect(Boolean(model.root.getObjectByName(part))).toBe(enabled);
        disposeVehicle(model.root);
    }
});

test.each(["legacy-bell206"])("%s has mid-boom stabilizers ahead of the fin", id => {
    const {parameters} = PRESETS.find(p => p.id===id);
    const model = generateDisplayVehicle(createVehicleRecipe(parameters));
    const bounds = name => {
        const {geometry} = model.root.getObjectByName(name);
        geometry.computeBoundingBox();
        return geometry.boundingBox;
    };
    const fin = bounds("Vertical fin 1");
    for (const side of [-1,1]) {
        const plane = bounds(`Tailplane ${side}`);
        const station = .5 - (plane.min.z + plane.max.z) / (2 * parameters.length);
        expect(station).toBeGreaterThan(.68);
        expect(station).toBeLessThan(.76);
        expect(plane.min.z).toBeGreaterThan(fin.max.z);
    }
    disposeVehicle(model.root);
});

test("triangle variants default to three lamps and keep the center light optional", () => {
    for (const {parameters} of presets.filter(p => p.parameters.craftStyle === "triangle")) {
        for (const centerLamp of [false,true]) {
            const model = generateDisplayVehicle(createVehicleRecipe({...parameters,centerLamp}));
            expect(model.root.children.filter(o => o.name==="Lens")).toHaveLength(centerLamp ? 4 : 3);
            disposeVehicle(model.root);
        }
    }
});
