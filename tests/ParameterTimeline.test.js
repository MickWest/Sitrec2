import {insertKey, makeTrack, sampleTrack} from "../src/timeline/Tracks";
import {migratePixelZoom} from "../src/SitchMigrations";
import {neutralEffect} from "../src/rendering/ViewColorPipeline";

const target = {menu:"effects", path:"Rendering Effects/Defocus", kind:"number", value:0, min:0, max:5};
const curve = (keys, interpolation) => makeTrack(target, {keys, interpolation}, 100);

test("seeks in either direction, interpolates, holds endpoints and round-trips", () => {
    const track = JSON.parse(JSON.stringify(curve([[60,4],[20,0],[80,2]])));
    expect([99, 50, 0, 60, 70, 20].map(f => sampleTrack(track, f))).toEqual([2,3,0,4,3,0]);
    expect(sampleTrack(curve([[0,0],[40,4]],"smooth"),10)).toBe(.625);
    expect(sampleTrack(curve([[0,0],[40,4]],"hold"),39)).toBe(0);
    expect(insertKey(track.keys,60,3)).toEqual([[20,0],[60,3],[80,2]]);
    expect(track.keys[1][1]).toBe(4);
});

test("rejects invalid, duplicate, out-of-range or nonnumeric keys", () => {
    for (const keys of [[], [[2,1],[2,3]], [[100,1]], [[1.5,2]], [[0,Infinity]], [[0,-1]], [[1,"2"]]]) {
        expect(() => curve(keys)).toThrow();
    }
    expect(() => curve([[1,1]],"unknown")).toThrow();
});

test("discrete controls hold and hex colors interpolate", () => {
    const bool = {kind:"boolean",value:true};
    const keys = [[0,false],[10,true]];
    expect(sampleTrack(makeTrack(bool,{keys},11),9)).toBe(false);
    expect(() => makeTrack(bool,{keys,interpolation:"linear"},11)).toThrow();
    expect(() => makeTrack({kind:"option",options:["on"],value:"on"},{keys:[[0,"off"]]},1)).toThrow();
    const color = makeTrack({kind:"color",value:"#010101"},{keys:[[0,"#00ff00"],[2,"#ff00ff"]]},3);
    expect(sampleTrack(color,1)).toBe("#808080");
});

test("legacy custom saves keep active pixel zoom but don't silently switch zoom when enabling effects", () => {
    for (const enabled of [true,false]) {
        const scene = {name:"custom",lookView:{effects:{pixelZoom:{id:"pixelZoomNode"}}},
            mods:{lookView:{effectsEnabled:enabled},pixelZoomNode:{enabled:true}}};
        migratePixelZoom(scene);
        expect(scene.mods.pixelZoomNode.enabled).toBe(enabled);
        scene.mods.pixelZoomNode.enabled = !enabled;
        migratePixelZoom(scene);
        expect(scene.mods.pixelZoomNode.enabled).toBe(!enabled);
    }
});

test("neutral settings skip all default custom passes", () => {
    const uniforms = Object.fromEntries(Object.entries({h:0,v:0,amount:0,magnifyFactor:1,inputBlack:0,
        outputBlack:0,inputWhite:1,outputWhite:1,gamma:1}).map(([k,value]) => [k,{value}]));
    for (const name of ["hBlur","vBlur","StaticNoise","Levels","JPEGArtifacts","pixelZoom"]) {
        expect(neutralEffect(name,uniforms)).toBe(true);
    }
    uniforms.gamma.value = 1.1;
    uniforms.h.value = .01;
    expect(neutralEffect("Levels",uniforms)).toBe(false);
    expect(neutralEffect("hBlur",uniforms)).toBe(false);
    expect(neutralEffect("Invert",uniforms)).toBe(false);
});
