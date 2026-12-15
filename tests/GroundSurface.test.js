import {imageRegion, surfaceUniforms} from "../src/GroundSurface";

test("an ordinary image keeps its full region without joints", () => {
    const u = surfaceUniforms({edgeFeather:0, slabSize:5, concrete:false});
    expect(u.imageCorners.value.map(p=>p.toArray())).toEqual([[0,0],[1,0],[1,1],[0,1]]);
    expect(u.slabSize.value).toBe(0);
    expect(u.edgeFeather.value).toBe(0);
});

test("a rotated source region is separate from the ground quad and is copied on load", () => {
    const uv = [[.23,.28],[.42,.15],[.51,.34],[.32,.47]];
    const region = imageRegion(uv);
    const u = surfaceUniforms({imageRegion:region, edgeFeather:.15, concrete:true, slabSize:4.5});
    expect(u.imageCorners.value.map(p=>p.toArray())).toEqual(uv);
    expect(u.slabSize.value).toBe(4.5);
    expect(u.edgeFeather.value).toBe(.15);
    uv[0][1] = NaN;
    expect(region[0][1]).toBe(.28);
    expect(imageRegion(uv)).toBeNull();
    expect(imageRegion(uv.slice(1))).toBeNull();
    expect(imageRegion([[1,0],[0,1],[1,1],[0,1.1]])).toBeNull();
});
