import {Group, PerspectiveCamera, Raycaster, Scene, Vector3} from "three";
import {jest} from "@jest/globals";
import {buildAircraft, disposeAircraft} from "../tools/vehicles/aircraft.js";
import {cabinLayout, cabinPosition} from "../tools/vehicles/cabinLayout.js";
import {createAircraftCabin, showCabinExterior} from "../tools/vehicles/aircraftCabin.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {aircraftRecipeFor,makeAircraftSeat,aircraftChoices} from "../src/procedural/AircraftSeat";

function layoutFor(id, options={}) {
    return cabinLayout({...PRESETS.find(p=>p.id===id).parameters,...options},id);
}

test("the 737 Classic layout gives the left seat at row 12 a reproducible track offset",()=>{
    const layout=layoutFor("737-300");
    expect(layout.seats.length).toBe(149);
    expect(new Set(layout.seats.map(s=>s.code)).size).toBe(149);
    expect(layout.seats.some(s=>s.code==="12F")).toBe(false);
    const eye=cabinPosition(layout,"passenger","12A");
    expect(eye.x).toBeCloseTo(-1.434,3);
    expect(eye.z).toBeCloseTo(1.403,3);
    expect(eye.y).toBeCloseTo(.47,3);
    expect(Math.max(...layout.windows)).toBeCloseTo(10.64,2);
    expect(layout.seats.find(s=>s.code==="12D").z).toBeCloseTo(33.4*(.5-.44),3);
    const right = layout.seats.filter(s=>s.letter==="D");
    for (let i=1;i<right.length;i++) expect(right[i-1].z-right[i].z).toBeCloseTo(.762,3);
    expect(eye.pan).toBeLessThan(-60);
    const scaled=cabinPosition(layoutFor("737-300",{overallScale:2}),"passenger","12A");
    expect(scaled).toMatchObject({...eye,x:2*eye.x,y:2*eye.y,z:2*eye.z});
    expect(cabinPosition(layout,"cockpit","Right").x).toBeGreaterThan(0);
    expect(cabinPosition(layout,"cockpit","Left").x).toBeLessThan(0);
    expect(cabinPosition(layoutFor("cessna",{windows:false}),"passenger","1A")).toBeNull();
});

test.each(["777-200er","777-200lr","777-300er","777-9","737-800","a350-900"])(
    "%s keeps both aft window viewpoints inside the actual tapered fuselage", id=>{
        const model=buildAircraft(PRESETS.find(p=>p.id===id).parameters);
        const body=model.root.getObjectByName("Fuselage");
        const {seats}=layoutFor(id);
        const last=seats.filter(s=>s.row===seats.at(-1).row);
        for (const seat of [last[0],last.at(-1)]) {
            const sign=Math.sign(seat.x);
            const ray=new Raycaster(new Vector3(sign*10,seat.y,seat.z),new Vector3(-sign,0,0));
            const skin=ray.intersectObject(body)[0].point;
            expect(sign*(skin.x-seat.x)).toBeGreaterThan(.1);
        }
        // Keep each bank together and the aisle open.
        expect(last[0].x-last[1].x).toBeCloseTo(seats[0].x-seats[1].x,6);
        for (let i=1;i<last.length;i++) expect(last[i-1].x-last[i].x).toBeGreaterThan(.4);
        disposeAircraft(model.root);
    }
);

test.each([["737-300","12A"],["737-300","12C"],["737-300","8F"],["777-300er","50A"],["777-9","53K"],["piper","1B"],["737-300","Right"],["cessna","Left"],["cessna-152","Right"],["piper-warrior","1A"],["da40-ng","1B"]])(
    "%s %s looks through a real opening with removable film",(id,code)=>{
        const layout=layoutFor(id),mode=/^\d/.test(code) ? "passenger" : "cockpit";
        const eye=cabinPosition(layout,mode,code);
        const cabin=createAircraftCabin(layout,mode,100);
        const film=cabin.root.getObjectByName("Window film");
        expect(film.visible).toBe(false);
        expect(film.material.map).toBeNull();
        cabin.setCleanliness(66);
        expect(film.material.opacity).toBeCloseTo(.34);
        const map=film.material.map, disposed=jest.fn();
        map.addEventListener("dispose",disposed);
        const pan=-eye.pan*Math.PI/180,tilt=eye.tilt*Math.PI/180;
        const dir=new Vector3(Math.sin(pan)*Math.cos(tilt),Math.sin(tilt),Math.cos(pan)*Math.cos(tilt));
        const ray=new Raycaster(new Vector3(-eye.x,eye.y,eye.z),dir,.008,6);
        const through=ray.intersectObject(film)[0];
        expect(through).toBeDefined();
        ray.far=through.distance;
        expect(ray.intersectObject(cabin.root.getObjectByName("Cabin panels"))).toHaveLength(0);
        cabin.setCleanliness(0);
        expect(film.material.map).toBe(map);
        cabin.setCleanliness(100);
        expect(film.visible).toBe(false);
        cabin.dispose();
        expect(disposed).toHaveBeenCalledTimes(1);
    }
);

test("a mounted cockpit uses the track axes, camera layers and animation flag only for this draw",()=>{
    const seat=makeAircraftSeat({mode:"cockpit",presetId:"cessna",seat:"Left",cleanliness:100});
    const {x,y,z}=seat.eye, scene=new Scene(), camera=new PerspectiveCamera();
    const basis={right:new Vector3(0,0,-1),up:new Vector3(0,1,0),forward:new Vector3(-1,0,0)};
    const origin=new Vector3(5e6,-1e6,1e5);
    camera.position.copy(origin).addScaledVector(basis.right,x).addScaledVector(basis.up,y).addScaledVector(basis.forward,z);
    const node={positionOffsetX:x,positionOffsetY:y,positionOffsetZ:z};
    for (const enabled of [true,false,true]) {
        camera.layers.set(enabled?3:5);
        const unmount=seat.mount({scene,camera},basis,{...node,_aircraftAnimation:enabled},4);
        const group=scene.getObjectByName("Onboard view");
        expect(group.position.distanceTo(origin)).toBeLessThan(1e-7);
        expect(new Vector3(0,0,1).applyQuaternion(group.quaternion).distanceTo(basis.forward)).toBeLessThan(1e-8);
        expect(group.getObjectByName("Wing 1").layers.test(camera.layers)).toBe(true);
        expect(group.getObjectByName("Fuselage").visible).toBe(false);
        expect(group.getObjectByName("Propeller blade").visible).toBe(!enabled);
        expect(group.getObjectByName("Propeller sweep").visible).toBe(enabled);
        unmount();
        expect(scene.children).toHaveLength(0);
    }
    seat.dispose();
});

test("leaving a scaled cabin restores only the parts hidden when entering",()=>{
    const root=new Group(), scaled=new Group(); scaled.name="Overall scale";root.add(scaled);
    const parts=["Fuselage","Wing 1","previously hidden"].map(name=>{
        const g=new Group();g.name=name;scaled.add(g);return g;
    });
    parts[2].visible=false;
    const restore=showCabinExterior(root);
    expect(parts.map(p=>p.visible)).toEqual([false,true,false]);
    restore();
    expect(parts.map(p=>p.visible)).toEqual([true,true,false]);
});

test.each([["PA28","piper"], ["B737Max8","737-max-8"], ["A340-600","a340-600"]])(
    "the bundled %s uses the matching reference cabin and respects edited designs", (name,id) => {
        const object={modelOrGeometry:"model",currentModel:{file:"data/models/"+name+".glb"}};
        expect(aircraftRecipeFor(object,"cockpit").presetId).toBe(id);
        expect(aircraftRecipeFor(object,"passenger").presetId).toBe(id);
        const preset=PRESETS.find(p=>p.id==="cessna");
        object.proceduralModel={recipe:{parameters:{...preset.parameters,windows:false}}};
        expect(aircraftRecipeFor(object,"cockpit")).toBe(object.proceduralModel.recipe);
        expect(aircraftRecipeFor(object,"passenger")).toBeUndefined();
        object.modelOrGeometry="geometry";
        expect(aircraftRecipeFor(object,"cockpit")).toBeUndefined();
    }
);

test("the two-place Cessna has cockpit positions only and four-place trainers have one rear row", () => {
    expect(Object.values(aircraftChoices("passenger"))).not.toContain("cessna-152");
    expect(Object.values(aircraftChoices("cockpit"))).toContain("cessna-152");
    const trainer=layoutFor("cessna-152");
    expect(trainer.pilots.map(p=>p.code)).toEqual(["Left","Right"]);
    expect(trainer.seats).toHaveLength(0);
    for (const id of ["da40-ng","piper-warrior","piper","cessna","skylane"]) {
        expect(layoutFor(id).seats.map(p=>p.code)).toEqual(["1A","1B"]);
    }
});
