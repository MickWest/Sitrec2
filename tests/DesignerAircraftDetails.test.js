import {Box3, Raycaster, Vector3} from "three";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {buildVehicle, disposeVehicle} from "../tools/vehicles/vehicle.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {AIRLINES, airlinePaint} from "../tools/vehicles/airlineLiveries.js";

const preset = id => PRESETS.find(p => p.id === id).parameters;

test.each(["piper","cessna","piper-warrior","cessna-152","da40-ng"])("%s has real pane openings even at low tessellation", id => {
    for (const meshQuality of [1,3,5]) {
        const p = {...preset(id),meshQuality};
        const model = buildVehicle(p);
        const hull = model.root.getObjectByName("Fuselage");
        expect(model.root.getObjectByName("Glazing frame returns")).toBeDefined();
        for (const pane of model.root.children.filter(m => /^(Cabin window |Windshield )/.test(m.name))) {
            const center = new Box3().setFromObject(pane,true).getCenter(new Vector3());
            const normal = center.clone().setZ(0).normalize();
            const ray = new Raycaster(center.clone().addScaledVector(normal,1),normal.negate(),0,1.3);
            expect(ray.intersectObject(pane).length).toBeGreaterThan(0);
            expect(ray.intersectObject(hull)).toHaveLength(0);
        }
        disposeVehicle(model.root);
    }
});

test.each(["737-max-8","legacy-mq9-clean","piper","a340-600","biplane"])("%s has independently painted upper and lower surfaces on both wings", id => {
    const recipe = createVehicleRecipe({...preset(id),wingColor:"#e04132",wingLowerColor:"#136ada"});
    const restored = readVehicleRecipe(JSON.parse(JSON.stringify(recipe)));
    expect(restored.parameters.wingLowerColor).toBe("#136ada");
    const model = buildVehicle(restored.parameters);
    for (const wing of model.root.children.filter(o => /^(Upper wing|Wing) -?1$/.test(o.name))) {
        const {geometry:g,material} = wing;
        expect(material.map(m => "#" + m.color.getHexString())).toEqual(["#e04132","#136ada"]);
        expect(g.groups).toHaveLength(2);
        expect(g.groups[0].count + g.groups[1].count).toBe(g.index.count);
        for (const group of g.groups) {
            let meanY = 0;
            for (let i=group.start; i<group.start+group.count; i++) meanY += g.attributes.normal.getY(g.index.getX(i));
            expect(meanY/group.count * (group.materialIndex ? -1 : 1)).toBeGreaterThan(.5);
        }
    }
    disposeVehicle(model.root);
    delete recipe.parameters.wingLowerColor;
    expect(readVehicleRecipe(recipe).parameters.wingLowerColor).toBe("#e04132");
});

test.each(Object.keys(AIRLINES))("paint %s generates two-sided, exportable markings", id => {
    const p = {...preset("737-max-8"),...airlinePaint(id)};
    const model = buildVehicle(p);
    for (const side of [-1,1]) {
        const wordmark = model.root.getObjectByName(`Airline wordmark ${side}`);
        expect(wordmark.geometry.attributes.position.count).toBeGreaterThan(20);
        expect(model.root.getObjectByName(`${id === "british" ? "Tail ribbon" : "Tail marking"} ${side}`)).toBeDefined();
    }
    expect(model.stats.size.x).toBeCloseTo(35.9,1);
    expect(model.stats.size.z).toBeCloseTo(39.5,1);
    disposeVehicle(model.root);
});

test.each(["cessna","skylane","piper","sr22","bonanza-g36","baron","cessna-152","piper-warrior","da40-ng"])(
    "%s meets the three-view dimensions and wheel stations", id => {
        const {parameters:p,reference} = PRESETS.find(v=>v.id===id);
        const model=buildVehicle({...p,gear:true});
        const tire = name => model.root.getObjectByName(name+" gear tire");
        const port=tire("Port main"), starboard=tire("Starboard main"), nose=tire("Nose");
        const size=model.stats.size;
        expect(size.y).toBeCloseTo(reference.height,2);
        expect(size.x).toBeCloseTo(reference.wingspan,2);
        expect(size.z).toBeCloseTo(reference.length,2);
        expect(port.position.x-starboard.position.x).toBeCloseTo(p.gearTrack,4);
        expect(nose.position.z-port.position.z).toBeCloseTo(p.gearWheelbase,4);
        for (const wheel of [port,starboard,nose]) {
            expect(new Box3().setFromObject(wheel,true).min.y).toBeCloseTo(model.bounds.min.y,5);
        }
        disposeVehicle(model.root);
    });

test.each([
    ["737-300",4.01,12.45,5.23,11.11], ["737",4.09,15.60,5.72,12.51],
    ["737-700",4.09,12.60,5.72,12.51], ["737-max-8",4.09,15.60,5.72,12.28],
    ["a319ceo",5.07,11.04,7.59,11.92], ["a320",5.07,12.64,7.59,11.92],
    ["a321neo",5.07,16.90,7.59,11.92],
])("%s uses paired wheels at the published stations and a common ground plane", (id,offset,base,track,height) => {
    const p=preset(id), model=buildVehicle({...p,gear:true});
    const wheels=model.root.children.filter(m=>m.name.endsWith(" tire"));
    expect(wheels.length).toBe(6);
    for (const wheel of wheels)
        expect(new Box3().setFromObject(wheel,true).min.y).toBeCloseTo(model.bounds.min.y,5);
    const axis=name=>new Box3().setFromPoints(wheels.filter(w=>w.name.startsWith(name)).map(w=>w.position)).getCenter(new Vector3());
    const nose=axis("Nose"), main=axis("Port main");
    expect(p.length/2-nose.z).toBeCloseTo(offset,3);
    expect(main.x-axis("Starboard main").x).toBeCloseTo(track,3);
    expect(nose.z-main.z).toBeCloseTo(base,3);
    expect(model.stats.size.y).toBeCloseTo(height,1);
    const engine=new Box3().setFromObject(model.root.getObjectByName("Nacelle"),true);
    expect(engine.min.y-model.bounds.min.y).toBeGreaterThan(.35);
    if (id==="737-300") {
        expect(model.root.getObjectByName("Aft overwing exit outline 1")).toBeUndefined();
        expect(model.root.getObjectByName("Forward overwing exit outline 1")).toBeDefined();
    }
    disposeVehicle(model.root);
});

test.each(["piper","sr22","cessna","skylane","737-800"])("%s lights use the intended positions", id => {
    const model=buildVehicle(preset(id));
    const get=name=>model.root.getObjectByName(name);
    expect(get("Left Strobe").position.x).toBeGreaterThan(5);
    expect(get("Right Strobe").position.x).toBeLessThan(-5);
    if (id==="cessna" || id==="skylane") {
        expect(get("Rear windscreen")).toBeDefined();
        expect(get("Left Landing").position.x).toBeCloseTo(3.08,1);
        expect(get("Right Landing")).toBeUndefined();
        expect(get("Rear Strobe")).toBeUndefined();
        expect(get("Upper Red Beacon").position.z).toBeLessThan(-3);
    } else if (id!=="737-800") {
        expect(get("Left Landing").position.x).toBeGreaterThan(5);
        expect(get("Right Landing").position.x).toBeLessThan(-5);
        expect(get("Upper Red Beacon")).toBeUndefined();
    }
    if (id==="sr22" || id==="737-800") {
        expect(get("Left Rear White").position.x).toBeGreaterThan(5);
        expect(get("Right Rear White").position.x).toBeLessThan(-5);
        expect(get("Rear Position White")).toBeUndefined();
    }
    if (id==="piper" || id==="737-800") expect(get("Rear Strobe")).toBeDefined();
    if (id==="sr22") expect(get("Landing Spotlight")).toBeDefined();
    disposeVehicle(model.root);
});

test("the civil pusher layout follows the nose gear and lets the designer override the light defaults", () => {
    const p={...preset("legacy-mq9-clean"),gear:false};
    expect(p).toMatchObject({beaconLights:false, landingLayout:"gear"});
    const clean=buildVehicle(p);
    expect(clean.lamps.some(({light})=>light.isSpotLight || light.name.includes("Beacon"))).toBe(false);
    expect(clean.stats.size.x).toBeCloseTo(20.1168,3);
    expect(clean.stats.size.z).toBeCloseTo(10.9728,3);
    expect(clean.root.getObjectByName("Wing 1").geometry.attributes.color).toBeDefined();
    const extended=buildVehicle({...p,gear:true,beaconLights:true});
    expect(extended.root.getObjectByName("Upper Red Beacon")).toBeDefined();
    expect(extended.root.getObjectByName("Landing Spotlight").position.z)
        .toBeCloseTo(extended.root.getObjectByName("Nose gear tire").position.z,4);
    for (const model of [clean,extended]) disposeVehicle(model.root);
});

test("the Cessna 152 and Warrior share one cowl light while the Diamond has two left wing lights", () => {
    for (const id of ["cessna-152","piper-warrior","da40-ng"]) {
        const model=buildVehicle({...preset(id),taxiLights:true});
        const lights=model.lamps.filter(({light})=>light.isSpotLight).map(({light})=>light);
        if (id==="da40-ng") {
            expect(lights).toHaveLength(2);
            expect(lights.every(l=>l.position.x>1)).toBe(true);
            expect(model.root.getObjectByName("Left Rear White")).toBeDefined();
        } else {
            expect(lights).toHaveLength(1);
            expect(lights[0].position.x).toBeCloseTo(0,5);
        }
        if (id==="cessna-152") {
            const propeller=model.root.getObjectByName("Propeller");
            const bottom=propeller.getWorldPosition(new Vector3()).y-preset(id).propDiameter/2;
            expect(bottom-model.bounds.min.y).toBeCloseTo(.3048,3);
        }
        disposeVehicle(model.root);
    }
});

test.each(["piper","piper-warrior"])("%s has a non-slip walk on only the starboard upper wing",id=>{
    const model=buildVehicle({...preset(id),wingLowerColor:"#efefef"});
    for(const side of [1,-1]) {
        const {geometry:g}=model.root.getObjectByName("Wing "+side);
        for(const layer of g.groups) {
            let minimum=1;
            for (let i=layer.start;i<layer.start+layer.count;i++)
                minimum=Math.min(minimum,g.attributes.color.getX(g.index.getX(i)));
            expect(minimum<.1).toBe(side<0 && layer.materialIndex===0);
        }
    }
    disposeVehicle(model.root);
});
