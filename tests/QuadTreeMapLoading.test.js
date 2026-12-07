jest.mock("three/addons/lines/LineMaterial.js", () => require("./__mocks__/three-addons-stub.js"));
jest.mock("three/addons/lines/LineGeometry.js", () => require("./__mocks__/three-addons-stub.js"));
jest.mock("three/addons/lines/Line2.js", () => require("./__mocks__/three-addons-stub.js"));
jest.mock("../src/QuadTreeTile", () => ({QuadTreeTile: jest.fn()}));

import {QuadTreeMapTexture} from "../src/QuadTreeMapTexture";
import {CTileMappingGoogleCRS84Quad, CTileMappingGoogleMapsCompatible} from "../src/WMSUtils";

test("late Mercator heights update the overlapping geographic meshes, including detached descendants", () => {
    const map = Object.create(QuadTreeMapTexture.prototype);
    map.options = {mapProjection: new CTileMappingGoogleCRS84Quad()};
    map.elevationMap = {options: {mapProjection: new CTileMappingGoogleMapsCompatible()}};
    const mesh = {};
    const patch = {z: 9, x: 87, y: 75, mesh};
    const neighbor = {z: 9, x: 87, y: 74, mesh};
    const finer = {z: 10, x: 175, y: 150, mesh};
    map.allTiles = new Set([patch, neighbor, finer, {z: 9, x: 87, y: 198, mesh},
        {z: 9, x: 86, y: 75, mesh}, {z: 8, x: 43, y: 37, mesh}, {...patch, mesh: null}]);
    expect([...map.tilesUsingElevation(9, 87, 198)]).toEqual([patch, neighbor, finer]);
    expect([...map.tilesUsingElevation(9, 87, 199)]).toEqual([patch, finer]);
});

test("aligned grids refresh the matching branch only", () => {
    const map = Object.create(QuadTreeMapTexture.prototype);
    map.options = {mapProjection: new CTileMappingGoogleMapsCompatible()};
    map.elevationMap = {options: {mapProjection: new CTileMappingGoogleMapsCompatible()}};
    const child = {mesh: {}};
    const root = {mesh: {}, children: [null, child]};
    map.tileCache = {5: {2: {3: root}}};
    expect([...map.tilesUsingElevation(5, 2, 3)]).toEqual([root, child]);
    expect([...map.tilesUsingElevation(5, 3, 2)]).toEqual([]);
});

test("tracks high-resolution loads after initial readiness without repeating the loaded callback", async () => {
    const map = Object.create(QuadTreeMapTexture.prototype);
    Object.assign(map, {loaded: false, scene: {}, pendingTileLoads: new Set(), loadedCallback: jest.fn()});
    let finishInitial;
    const initial = new Promise(resolve => {finishInitial = resolve;});
    map.trackTileLoading("initial", initial);
    expect(map.pendingTileLoads.size).toBe(1);
    finishInitial(); await initial;
    expect(map.loaded).toBe(true);
    expect(map.loadedCallback).toHaveBeenCalledTimes(1);

    let finishHighRes;
    const highRes = new Promise(resolve => {finishHighRes = resolve;});
    map.trackTileLoading("highres", highRes);
    expect(map.pendingTileLoads.has("highres")).toBe(true);
    finishHighRes(); await highRes;
    expect(map.pendingTileLoads.size).toBe(0);
    expect(map.loadedCallback).toHaveBeenCalledTimes(1);
});
