/** @jest-environment jsdom */
import {Box3, ColorManagement, Vector3} from "three";
import {CNodeSynthBuilding} from "../src/nodes/CNodeSynthBuilding";
import {loadGenerator} from "../src/nodes/CNodeSynthBuildingProcedural";
import {CNodeOrbitTrack} from "../src/nodes/CNodeOrbitTrack";
import {LLAToECEF} from "../src/LLA-ECEF-ENU";
import {getLocalUpVector, getLocalNorthVector, getLocalEastVector} from "../src/SphericalMath";
import {Sit} from "../src/Globals";
import scene from "../data/custom/WorldTradeCenter.json";
import "../tools/vehicles/allShapes.js";
import {generateDisplayVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";

// Exercise saved buildings, placement and the actual orbit without WebGL or UI.
// Approximate the local MSL datum by a constant geoid separation over this block.
jest.mock("../src/nodes/CNode3DGroup", () => ({CNode3DGroup: class {
    constructor(v) { this.id=v.id; this.visible=v.visible; this.group=new (require("three").Group)(); }
}}));
jest.mock("../src/nodes/CNodeTrack", () => ({CNodeTrack:class {}}));
jest.mock("../src/Globals", () => ({Globals:{equatorRadius:6378137,polarRadius:6356752.314245}, Sit:{},
    markShadowCastersDirty:jest.fn(), NodeMan:{}}));
jest.mock("../src/threeExt", () => ({
    getVisiblePointBelow: p => p.clone().addScaledVector(require("../src/SphericalMath").getLocalUpVector(p),-32),
    pointAbove: (p,h) => p.clone().addScaledVector(require("../src/SphericalMath").getLocalUpVector(p),h),
    patchMaterialForLinearOutput:m=>m,
}));
jest.mock("../src/SceneLines", () => ({SceneLineSegments:require("three").LineSegments}));
jest.mock("../src/SceneLineMaterial", () => ({SceneLineMaterial:require("three").LineBasicMaterial}));
jest.mock("../src/utils", () => ({}));
jest.mock("../src/showError", () => ({}));
jest.mock("../src/CEventManager", () => ({}));
jest.mock("../src/PageStructure", () => ({}));
jest.mock("../src/i18n", () => ({}));
jest.mock("../src/CViewManager", () => ({}));
jest.mock("../src/mouseMoveView", () => ({}));

afterEach(()=>jest.restoreAllMocks());

// Check the actual openings after Sitrec has fitted the façade to its four
// corners. The rib material also covers the horizontal spandrels. Each such
// quad runs across the face, unlike a vertical rib or its narrow side return.
function checkTypicalOpenings({geometry, material}, up) {
    const group = geometry.groups.find(g => material[g.materialIndex].name === "Facade ribs");
    const point = i => new Vector3().fromBufferAttribute(geometry.attributes.position, i);
    const gaps = [], strips = [], ribs = [], reveals = [];
    let previous;
    for (let i=group.start; i<group.start+group.count; i+=6) {
        const bottom = point(i), edge = point(i+1).sub(bottom);
        // The long edges of the rib fronts run up the building, while
        // each reveal starts with a vertical edge and returns to the glass.
        const side = point(i+5).sub(bottom);
        if (side.dot(up)>350) ribs.push([bottom,point(i+1)]);
        if (edge.dot(up)>350) reveals.push(side.length());
        if (edge.length() < 50 || Math.abs(edge.dot(up)) > .1) continue;
        strips.push(side.dot(up));
        if (previous) {
            const gap = bottom.clone().sub(previous).dot(up);
            // Skip the two-story mechanical zones and the return to the
            // bottom of the next face. Keep every ordinary adjacent pair.
            if (gap > 0 && gap < 4) gaps.push(gap);
        }
        previous = point(i+5);
    }
    // Floors 9–40, 43–74 and 77–107 on each face. NIST NCSTAR 1-5A §4.2.2
    // gives 7 ft 5 in between adjacent covers on typical floors.
    expect(gaps).toHaveLength(4*(31+31+30));
    expect(strips).toHaveLength(4*(32+32+31));
    expect(Math.max(...strips.map(h=>Math.abs(h - 55*.0254)))).toBeLessThan(.001);
    expect(Math.max(...gaps.map(h=>Math.abs(h - 89*.0254)))).toBeLessThan(.001);
    expect(ribs).toHaveLength(4*59);
    expect(reveals).toHaveLength(2*ribs.length);
    const widths = ribs.flatMap(([left,right],i) => i%59 ? [left.distanceTo(ribs[i-1][1])] : []);
    const covers = ribs.map(([left,right])=>left.distanceTo(right));
    for (const [measured,inches] of [[widths,21.25],[covers,18.75],[reveals,11.5]])
        expect(Math.max(...measured.map(m=>Math.abs(m-inches*.0254)))).toBeLessThan(.001);
    expect(widths).toHaveLength(4*58);
}

// Measure the fitted north elevation. NCSTAR 1-9, fig. 5-13 shows a
// detached pair at either end in addition to the 63 contiguous windows.
function checkNorthRibbon(building, up) {
    const {geometry, material} = building.solidMesh;
    const point = i => new Vector3().fromBufferAttribute(geometry.attributes.position, i);
    const group = geometry.groups.find(g => material[g.materialIndex].name === "Ribbon windows");
    const [a,b] = building.vertices;
    const along = b.position.clone().sub(a.position).normalize();
    const outward = up.clone().cross(along);
    const count = 67;
    expect(group.count).toBe(47*count*6);
    for (const floor of [6,21,24,44]) {
        const start = group.start+(floor-1)*count*6;
        const offsets = [];
        for (let i=start; i<start+count*6; i+=6) {
            const pane = point(i);
            const fromCorner = pane.clone().add(building.solidMesh.position).sub(a.position);
            expect(Math.abs(fromCorner.dot(outward))).toBeLessThan(.1);
            expect(pane.distanceTo(point(i+5)) + 2*.076).toBeCloseTo(1.98,3);
            offsets.push(fromCorner.dot(along));
        }
        offsets.sort((a,b)=>a-b);
        const runs = [1];
        for (let i=1;i<count;i++) {
            const gap = offsets[i]-offsets[i-1];
            if (gap > 2) runs.push(1);
            else {
                expect(Math.abs(gap-1.4)).toBeLessThan(.02);
                runs[runs.length-1]++;
            }
        }
        expect(runs).toEqual([2,63,2]);
    }
}

test("the intact model begins at 10 AM New York daylight time with sunlight shadows", () => {
    const local = new Intl.DateTimeFormat("en-US", {
        timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",
        hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
    }).formatToParts(new Date(scene.startTime));
    expect(Object.fromEntries(local.map(p=>[p.type,p.value]))).toMatchObject({
        year:"2001",month:"09",day:"11",hour:"10",minute:"00",second:"00"
    });
    expect(scene.timeZone).toBe("EDT");
    expect(scene.mods.lighting).toMatchObject({shadowsEnabled:true,terrainReceivesShadow:true});
    expect(scene.mods.lookView.shadowsEnabled).toBe(true);
});

test("the full custom orbit clears the site and frames each generated exterior", async () => {
    Object.assign(Sit,scene);
    for (const method of ["setupEventListeners","createGUIFolder"])
        jest.spyOn(CNodeSynthBuilding.prototype,method).mockImplementation(()=>{});
    await loadGenerator();
    const {lat,lon,mods,frames,fps} = scene;
    expect(scene.fixedTargetPositionWind.LLA).toEqual(scene.fixedCameraPosition.LLA);
    expect(mods.CameraLOSController.choice).toBe("To Target");
    expect(mods.cameraTrackSwitch.choice).toBe("orbitCamera");
    expect(frames).toBe(fps*mods.orbitPeriod.value);
    const center = LLAToECEF(lat,lon,-32);
    const up = getLocalUpVector(center), east = getLocalEastVector(center), north = getLocalNorthVector(center);
    const local = p => {
        const d = p.clone().sub(center);
        return new Vector3(d.dot(east),d.dot(north),d.dot(up));
    };
    const aim = scene.fixedTargetPositionWind.LLA[2];
    const target = center.clone().addScaledVector(up,aim);
    const track = Object.create(CNodeOrbitTrack.prototype);
    const input = name => ({getValueFrame:()=>mods[name].value});
    track.in = {target:{p:()=>target},radius:input("orbitRadius"),period:input("orbitPeriod"),
        startAngle:input("orbitStartAngle"),altitude:input("orbitAltitude")};
    track.frames = frames;
    track.recalculate();
    expect(track.array).toHaveLength(frames);

    const corners = [], district = [];
    const old = ColorManagement.enabled;
    ColorManagement.enabled = false;
    try {
        for (const data of scene.syntheticBuildings.buildings) {
            const b = CNodeSynthBuilding.deserialize(data);
            expect(b.isProceduralBuilding()).toBe(data.buildingType !== "box");
            if (data.buildingType === "ground-ribbed-tower") {
                expect(b.buildingDesign().storeys).toBe(110);
                expect(b.vertices[0].position.distanceTo(b.vertices[1].position)).toBeCloseTo(63.14,1);
                const {geometry,material} = b.solidMesh;
                const ribs = material.find(m => m.name === "Facade ribs");
                const uv = geometry.attributes.facadeUV;
                const bands = geometry.groups.find(g => material[g.materialIndex].name === "Facade bands");
                const levels = new Set();
                for (let i=bands.start; i<bands.start+bands.count; i+=6) {
                    levels.add(uv.getY(i) + 1);
                    expect(uv.getX(i+1)).toBeCloseTo(58+18.75/40,4);
                }
                expect([...levels]).toEqual([7,8,41,42,75,76,108,109]);
                const pitch = b.buildingDesign().typicalStoreyHeight;
                expect(pitch).toBeCloseTo(12*.3048,5);
                expect(b.buildingDesign().windowHeight*pitch).toBeCloseTo(2.2606,3);
                // The filtered backing must follow the fitted office runs
                // rather than averaging the full height over all 110 levels.
                const backing = geometry.groups.find(g=>material[g.materialIndex].name === "Windows");
                const point = i => new Vector3().fromBufferAttribute(geometry.attributes.position,i);
                for (let i=backing.start; i<backing.start+backing.count; i+=6) {
                    const rows = uv.getY(i+5)-uv.getY(i);
                    expect(point(i+5).sub(point(i)).dot(up)/rows).toBeCloseTo(pitch,3);
                }
                checkTypicalOpenings(b.solidMesh, up);
                const windows = material.find(m=>m.name === "Windows");
                expect(windows.defines.SITREC_REFLECTIVE_GLASS).toBe(1);
                expect(material[bands.materialIndex].defines.SITREC_REFLECTIVE_GLASS).toBeUndefined();
                const shader = {uniforms:{}, vertexShader:"#include <begin_vertex>", fragmentShader:"#include <color_fragment>"};
                windows.onBeforeCompile(shader);
                const clear = shader.uniforms.facadeClear.value;
                expect(clear.x*1.016).toBeCloseTo(19.25*.0254,5);
                expect(clear.y*pitch).toBeCloseTo(87*.0254,5);
                // One view's LOD must not leak into the next or alter the mesh.
                const view = pixels => ({metersToPixels:()=>pixels, heightPx:800, canvas:{height:800}});
                // The review can render above display resolution. Filter at
                // display pitch there, then reset to render pitch in the next pane.
                const hi = view(1);
                hi.canvas.height *= 2 * window.devicePixelRatio;
                b.preRender(hi);
                expect(shader.uniforms.facadeScale.value).toBeCloseTo(2);
                b.postRender();
                b.preRender(view(1));
                expect(shader.uniforms.facadeScale.value).toBe(1);
                expect(ribs.visible).toBe(false);
                b.postRender();
                expect(ribs.visible).toBe(true);
                b.preRender(view(7));
                expect(ribs.opacity).toBeCloseTo(.5);
                b.postRender();
                b.preRender(view(12));
                expect(ribs.visible).toBe(true);
                expect(ribs.opacity).toBe(1);
                expect(ribs.transparent).toBe(false);
                b.postRender();
            }
            const {geometry,position,material} = b.solidMesh;
            if (data.name === "7 WTC · Vesey Street") checkNorthRibbon(b,up);
            if (data.buildingType === "ground-office-block") {
                const colors = () => material.map(m => m.color.getHexString());
                const original = colors();
                const glass = material.find(m => m.name === "Windows");
                const wall = material.find(m => m.name === "Walls");
                const difference = () => Math.abs(glass.color.r - wall.color.r);
                const full = difference();
                b.preRender({metersToPixels: () => 2, heightPx:800, canvas:{height:800}});
                expect(difference()).toBeLessThan(full * .2);
                b.postRender();
                expect(colors()).toEqual(original);
                b.preRender({metersToPixels: () => 15, heightPx:800, canvas:{height:800}});
                expect(colors()).toEqual(original);
                b.postRender();
            }
            const bounds = new Box3();
            const vertex = i => local(new Vector3().fromBufferAttribute(geometry.attributes.position,i).add(position));
            for (let i=0; i<geometry.attributes.position.count; i++) bounds.expandByPoint(vertex(i));
            expect(bounds.max.z).toBeCloseTo(data.roofAGL + data.rooflineHeightAGL,1);
            expect(bounds.min.z).toBeCloseTo(0,1);
            const points = data.name.startsWith("Context · ") ? district : corners;
            for (const x of [bounds.min.x,bounds.max.x]) for (const y of [bounds.min.y,bounds.max.y])
                for (const z of [bounds.min.z,bounds.max.z]) points.push(new Vector3(x,y,z));
            geometry.dispose();
            material.forEach(m=>m.dispose());
        }
    } finally { ColorManagement.enabled = old; }

    expect(corners).toHaveLength(34*8);
    // Guard against dropping part of the district while still checking any additions.
    expect(district.length).toBeGreaterThanOrEqual(25*8);
    // Include the optional scale figures even while hidden. A square around the
    // horizontal radius of each object's bounds covers every possible heading.
    const ids = new Set();
    expect(scene.fixedObjects).toHaveLength(21);
    for (const {id,positionID,LLA:[lat,lon,height],agl} of scene.fixedObjects) {
        ids.add(id);
        ids.add(positionID);
        expect(agl).toBe(false);
        const {objectDesign:{source},visible} = mods[id];
        const p = local(LLAToECEF(lat,lon,height-32));
        let radius, bottom, top;
        if (source.kind === "procedural") {
            const model = generateDisplayVehicle(source.recipe);
            try {
                const {min,max} = model.bounds;
                radius = Math.hypot(Math.max(-min.x,max.x),Math.max(-min.z,max.z));
                bottom = min.y;
                top = max.y;
                expect(bottom).toBeCloseTo(0,3);
                expect(visible).toBe(source.recipe.presetId === "ground-oak");
            } finally { disposeVehicle(model.root); }
        } else {
            const b = source.parameters;
            radius = source.shape === "box" ? Math.hypot(b.width,b.depth)/2 : Math.max(b.radiusTop,b.radiusBottom);
            top = b.height/2;
            bottom = -top;
            expect(visible).toBe(true);
        }
        const base = id.startsWith("wtcSoil") ? 4.66 : id.startsWith("wtcTree") ? 4.69 :
            source.recipe?.parameters.vehicleType === "car" ? .02 : 3.96;
        expect(height+bottom).toBeCloseTo(base,3);
        for (const x of [-radius,radius]) for (const y of [-radius,radius])
            for (const z of [bottom,top]) corners.push(new Vector3(x,y,z).add(p));
    }
    expect(ids.size).toBe(2*scene.fixedObjects.length);

    // Enclose each group of projected mesh bounds in a circle about the target.
    // The closest point of each camera chord can fall between sampled frames.
    const radius = Math.max(...corners.map(v=>Math.hypot(v.x,v.y)));
    const contextRadius = Math.max(...district.map(v=>Math.hypot(v.x,v.y)));
    const tan = Math.tan(mods.fovUI.value*Math.PI/360);
    const path = track.array.map(({position})=>local(position));
    let minRadius=Infinity, fill=0;
    for (const [i,camera] of path.entries()) {
        const start = camera.clone().setZ(0);
        const step = path[(i+1)%path.length].clone().setZ(0).sub(start);
        const t = step.lengthSq() ? Math.max(0,Math.min(1,-start.dot(step)/step.lengthSq())) : 0;
        minRadius = Math.min(minRadius,start.addScaledVector(step,t).length());
        const front = new Vector3(0,0,aim).sub(camera).normalize();
        const right = front.clone().cross(new Vector3(0,0,1)).normalize();
        const vertical = right.clone().cross(front);
        for (const v of corners) {
            const d=v.clone().sub(camera);
            fill = Math.max(fill, Math.abs(d.dot(vertical))/(tan*d.dot(front)),
                Math.abs(d.dot(right))/(tan*d.dot(front)));
        }
    }
    expect(minRadius - radius).toBeGreaterThan(678);
    expect(minRadius - contextRadius).toBeGreaterThan(530);
    expect(fill).toBeLessThan(.96);
});
