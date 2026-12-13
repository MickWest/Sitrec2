import {Group, Mesh, BoxGeometry, MeshBasicMaterial, Scene, Vector3} from "three";
import {jest} from "@jest/globals";
import {Globals, NodeMan, setNodeMan, setSit, setTrackManager, TrackManager} from "../src/Globals";
import {CNodeManager} from "../src/nodes/CNodeManager";
import {CNodeCamera} from "../src/nodes/CNodeCamera";
import {aircraftOnTrack} from "../src/CameraAircraftTrack";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {aircraftEye,matchesTrackDesign} from "../src/procedural/AircraftSeat";

// Minimal graph, including the position switch and independent cameras.
// The loaded track and the object may appear after the saved camera mods.
let oldManager, originalLoading, flight, selector, object, cameras;
function design(id,name=id,changes={}) {
    return createVehicleRecipe({...PRESETS.find(p=>p.id===id).parameters,...changes},name,id);
}
function setupCamera(index=1) {
    const suffix=index===1 ? "" : index;
    const camera=new CNodeCamera({id:"lookCamera"+suffix,cameraIndex:index,fov:30,aspect:1,near:1,far:8e8});
    const ptz={id:"ptzAngles"+suffix,az:10,el:4,roll:2,fov:42,nearPlane:.1,relative:false,satellite:false};
    NodeMan.add(ptz.id,ptz);
    const track={inputs:{source:selector}};
    camera.getPositionTrack=()=>track;
    cameras.push(camera);
    return {camera,ptz};
}
function mockFolder() {
    return {add:(object,property,choices)=>{
        const c={object,property,choices,
            options(v){this.choices=v;return this;},enable(v){this.enabled=v;return this;},
            name(v){this.label=v;return this;},onChange(fn){this.change=fn;return this;},
            asDisplayRow(){this.readonly=true;return this;},moveAfter(){return this;},
            tooltip(){return this;},destroy(){this.destroyed=true;}};
        return c;
    }};
}
beforeEach(()=>{
    oldManager=TrackManager; originalLoading=Globals.deserializing;
    setNodeMan(new CNodeManager());
    setSit({lat:35,lon:-88,frames:100,fps:30});
    class CNodeTrack {}
    class CNodeSwitch {}
    flight=new CNodeTrack();
    selector=Object.assign(new CNodeSwitch(),{choice:"flight",inputs:{flight,other:new CNodeTrack()}});
    cameras=[];
    object={id:"plane",modelOrGeometry:"model",proceduralModel:{recipe:design("737-800","737-800 · Southwest Airlines")},
        inputs:{position:{inputs:{sourceTrack:flight}}},baseScale:1,model:new Group()};
    setTrackManager({iterate:fn=>fn("flight",{trackNode:flight}),objectForTrack:()=>object});
});
afterEach(()=>{
    for (const c of cameras) c.aircraft.dispose();
    setTrackManager(oldManager);
    Globals.deserializing=originalLoading;
});

test("the designer only transfers the matching design to a linked camera",()=>{
    expect(matchesTrackDesign(object,design("737-800","Renamed"))).toBe(true);
    expect(matchesTrackDesign(object,design("737-800","Longer",{length:53}))).toBe(false);
    expect(matchesTrackDesign(object,design("737-800","Blue",{wingColor:"#0022ff"}))).toBe(false);
    expect(matchesTrackDesign(object,design("737-max-8"))).toBe(false);
    expect(matchesTrackDesign(null,design("piper"))).toBe(true);
    object.proceduralModel=null;
    object.currentModel={file:"data/models/B737Max8.glb"};
    expect(matchesTrackDesign(object,design("737-max-8"))).toBe(true);
    expect(matchesTrackDesign(object,design("737-max-8","Edited",{length:31}))).toBe(false);
    object.currentModel={file:"unknown.glb"};
    expect(matchesTrackDesign(object,design("737-max-8"))).toBe(false);
});

test("both cameras use the assigned exterior, independent of saved or designer model choices",async()=>{
    const {camera}=setupCamera(),{camera:other}=setupCamera(2);
    camera.aircraft.addControls(mockFolder());
    await camera.setAircraftView({mode:"passenger",seat:"19A",cleanliness:70,recipe:design("da40-ng")});
    await other.setAircraftView({mode:"passenger",seat:"18C",cleanliness:13,presetId:"737-max-8"});
    for (const c of [camera,other]) {
        expect(c.aircraft.seatView.recipe).toEqual(object.proceduralModel.recipe);
        expect(c.aircraft.object).toBe(object);
        const saved=c.modSerialize().aircraftView;
        expect(saved).not.toHaveProperty("recipe");
        expect(saved).not.toHaveProperty("presetId");
        expect(saved.trackEye.seat).toBe(saved.seat);
    }
    expect(camera.aircraft.details.map(d=>d.label)).toEqual(["Track aircraft","Seat","Window cleanliness (%)"]);
    expect(camera.aircraft.details[0]).toMatchObject({readonly:true,object:{text:"737-800 · Southwest Airlines"}});
    camera.aircraft.details[1].change("12A");
    expect(camera.aircraftView).toMatchObject({seat:"12A",cleanliness:70,trackEye:{seat:"12A"}});
    expect(other.aircraftView).toMatchObject({seat:"18C",cleanliness:13});
    await camera.setAircraftView({mode:"cockpit",presetId:"piper",seat:"Right"});
    expect(camera.aircraft.seatView.recipe.presetId).toBe("737-800");
    expect(camera.aircraftView.seat).toBe("Right");
    expect(other.aircraftView.seat).toBe("18C");
});

test("old camera mods load before the object, then restore the matching seat, lean and aim exactly once",async()=>{
    const {camera,ptz}=setupCamera();
    selector.choice="other";
    await camera.setAircraftView({mode:"passenger",presetId:"737-max-8",seat:"18C",cleanliness:37});
    camera.positionOffsetX+=.045; ptz.az+=5; ptz.fov=41;
    const saved=camera.modSerialize();
    expect(saved.aircraftView.presetId).toBe("737-max-8");
    Globals.deserializing=true;
    camera.modDeserialize(saved);
    await camera._aircraftReady;
    selector.choice="flight";
    camera.aircraft.syncTrack(true);
    Globals.deserializing=false;
    const eye=aircraftEye({mode:"passenger",recipe:object.proceduralModel.recipe,seat:"18C"});
    for (let i=0;i<2;i++) {
        expect(camera.aircraftView).toMatchObject({seat:"18C",cleanliness:37,trackEye:eye});
        expect(camera.positionOffsetX).toBeCloseTo(eye.x+.045,9);
        expect(camera.positionOffsetZ).toBeCloseTo(eye.z,9);
        expect(ptz.az).toBeCloseTo(eye.pan+5,9);
        expect(ptz.fov).toBe(41);
        const resaved=camera.modSerialize();
        expect(resaved.aircraftView.recipe).toBeUndefined();
        camera.modDeserialize(resaved); await camera._aircraftReady;
    }
    await camera.setAircraftView(null);
    expect(camera.positionOffsetX).toBe(0);
    expect(ptz.az).toBe(10);
});

test("editing or rescaling the aircraft updates every seat, even with its exterior hidden",async()=>{
    const {camera,ptz}=setupCamera(), {camera:second}=setupCamera(2);
    await camera.setAircraftView({mode:"cockpit",seat:"Left"});
    await second.setAircraftView({mode:"passenger",seat:"12A",cleanliness:0});
    const before=camera.aircraft.seatView;
    camera.positionOffsetZ-=.05;
    ptz.az=18;
    object.visible=false;
    object.proceduralModel={recipe:design("737-300","Classic",{wingColor:"#ff2233"})};
    object.baseScale=2;
    camera.applyControllers(0); second.applyControllers(0);
    expect(camera.aircraft.seatView.recipe.name).toBe("Classic");
    expect(camera.aircraft.seatView).not.toBe(before);
    expect(camera.positionOffsetZ).toBeCloseTo(camera.aircraft.seatView.eye.z-.05,7);
    expect(ptz.az).toBe(18);
    expect(second.aircraftView.cleanliness).toBe(0);
    expect(second.positionOffsetX).toBeCloseTo(-1.4337*2,4);
    const unchanged=second.aircraft.seatView;
    second.applyControllers(1);
    expect(second.aircraft.seatView).toBe(unchanged);
    object.proceduralModel={recipe:design("piper")};
    second.applyControllers(2);
    expect(second.aircraftView.seat).toBe("1A");
    expect(second.positionOffsetZ).toBe(second.aircraft.seatView.eye.z);
    expect(second.aircraftView.cleanliness).toBe(0);
});

test("a path with no aircraft has the picker, and selecting a flight locks it immediately",async()=>{
    const {camera}=setupCamera();
    camera.aircraft.addControls(mockFolder());
    selector.choice="other";
    await camera.setAircraftView({mode:"passenger",seat:"12A",presetId:"737-300"});
    expect(camera.aircraft.details[0].label).toBe("Aircraft");
    selector.choice="flight";
    camera.applyControllers(0);
    expect(camera.aircraft.details[0].label).toBe("Track aircraft");
    expect(camera.aircraft.seatView.recipe.name).toContain("Southwest");
    object.modelOrGeometry="geometry";
    camera.applyControllers(1);
    expect(camera.aircraft.details[0].label).toBe("Aircraft");
    expect(camera.aircraftView.recipe.name).toContain("Southwest");
    object.modelOrGeometry="model";
    object.proceduralModel={recipe:design("cessna-152")};
    camera.applyControllers(2);
    expect(camera.aircraftView).toBeNull();
    expect(camera.aircraft.state.mode).toBe("off");
    expect(camera.aircraft.modeControl.choices).toEqual({"Manual offset":"off","Cockpit view":"cockpit"});
    await expect(camera.setAircraftView({mode:"passenger",recipe:design("737-300")})).rejects.toThrow(/no passenger seats/);
    await camera.setAircraftView({mode:"cockpit"});
    expect(camera.aircraft.seatView.recipe.presetId).toBe("cessna-152");
    object.proceduralModel=null; object.currentModel={file:"unknown.glb"};
    camera.applyControllers(3);
    expect(camera.aircraftView).toBeNull();
    expect(camera.aircraft.modeControl.enabled).toBe(false);
    expect(camera.aircraft.details[0].object.text).toContain("No interior");
});

test("the track object wins over a camera marker and changing Position releases it",()=>{
    const marker={id:"cameraObject",modelOrGeometry:"model",rootTrack:flight,proceduralModel:{recipe:design("piper")}};
    NodeMan.add(marker.id,marker);
    const {camera}=setupCamera();
    camera.getPositionTrack=()=>selector;
    object.rootTrack=flight;
    NodeMan.add(object.id,object);
    expect(aircraftOnTrack(camera)).toBe(object);
    selector.choice="other";
    expect(aircraftOnTrack(camera)).toBeUndefined();
});

test("the seat shares the track's geometry and current materials without hiding or disposing the track mesh",async()=>{
    const {camera}=setupCamera();
    const wing=new Mesh(new BoxGeometry(),new MeshBasicMaterial());
    wing.name="Wing 1";
    const body=new Mesh(new BoxGeometry(),new MeshBasicMaterial()); body.name="Fuselage";
    object.model.add(wing,body);
    const released=jest.fn(); wing.material.addEventListener("dispose",released); wing.geometry.addEventListener("dispose",released);
    const view={camera:camera.camera,scene:new Scene()};
    const basis={right:new Vector3(-1,0,0),up:new Vector3(0,1,0),forward:new Vector3(0,0,1)};
    await camera.setAircraftView({mode:"passenger",seat:"12A"});
    for (const x of [1,2]) {
        wing.position.x=x;
        const restore=camera.aircraft.seatView.mount(view,basis,camera);
        const shown=view.scene.getObjectByName("Wing 1");
        expect(shown).not.toBe(wing);
        expect(shown.geometry).toBe(wing.geometry);
        expect(shown.material).toBe(wing.material);
        expect(shown.matrix.elements[12]).toBe(x);
        expect(view.scene.getObjectByName("Fuselage")).toBeUndefined();
        expect(body.visible).toBe(true);
        restore(); expect(view.scene.children).toHaveLength(0);
        wing.material=new MeshBasicMaterial();
    }
    await camera.setAircraftView(null);
    expect(released).not.toHaveBeenCalled();
    expect(wing.parent).toBe(object.model);
});

test("the previous wings never appear under a replacement model while it loads",async()=>{
    const {camera}=setupCamera();
    const view={camera:camera.camera,scene:new Scene()};
    const basis={right:new Vector3(-1,0,0),up:new Vector3(0,1,0),forward:new Vector3(0,0,1)};
    function install() {
        object.installedModel=object.currentModel;
        object.model=new Group();
        const mesh=new Mesh(new BoxGeometry(),new MeshBasicMaterial());
        mesh.name="Wing 1";
        object.model.add(mesh);
        return mesh.geometry;
    }
    function wingGeometry() {
        camera.applyControllers(0);
        const unmount=camera.aircraft.seatView.mount(view,basis,camera);
        const geometry=view.scene.getObjectByName("Wing 1")?.geometry;
        unmount();
        return geometry;
    }
    object.currentModel={vehicleKey:"old"};
    const first=install();
    await camera.setAircraftView({mode:"passenger",seat:"12A"});
    expect(wingGeometry()).toBe(first);
    object.currentModel={vehicleKey:"new"};
    object.proceduralModel={recipe:design("737-300")};
    expect(wingGeometry()).toBeUndefined();
    const second=install();
    expect(wingGeometry()).toBe(second);
    expect(camera.aircraft.seatView.recipe.presetId).toBe("737-300");
});

test("an imported track on a raw spline locks the model on its smoothed path until detached",async()=>{
    const {camera}=setupCamera();
    const smooth={};
    const position={getObject:()=>smooth};
    object.inputs.position.inputs.sourceTrack=position;
    setTrackManager({iterate:fn=>fn("flight",{splineEditorNode:flight,smoothedTrackNode:smooth,trackNode:smooth}),
        objectForTrack:()=>object});
    await camera.setAircraftView({mode:"passenger",seat:"12A",presetId:"737-300"});
    expect(camera.aircraft.object).toBe(object);
    expect(camera.aircraft.seatView.recipe.presetId).toBe("737-800");
    position.getObject=()=>selector.inputs.other;
    camera.applyControllers(0);
    expect(camera.aircraft.object).toBeUndefined();
    expect(camera.aircraftView.recipe.presetId).toBe("737-800");
});
