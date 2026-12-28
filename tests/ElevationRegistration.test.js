jest.mock("three/addons/lines/LineMaterial.js", () => require("./__mocks__/three-addons-stub.js"));
jest.mock("three/addons/lines/LineGeometry.js", () => require("./__mocks__/three-addons-stub.js"));
jest.mock("three/addons/lines/Line2.js", () => require("./__mocks__/three-addons-stub.js"));
jest.mock("../src/FastComputeVertexNormalsAsync", () => ({fastComputeVertexNormalsAsync: async () => {}}));
jest.mock("../src/js/get-pixels-mick", () => ({}));
jest.mock("../src/EGM96Geoid", () => ({
    geoidCorrectionForTile: () => ({}), interpolateGeoidOffset: () => 0, meanSeaLevelOffset: () => 0,
}));

import {BufferAttribute, BufferGeometry, Vector3} from "three";
import {Globals} from "../src/Globals";
import {QuadTreeTile} from "../src/QuadTreeTile";
import {QuadTreeMapElevation} from "../src/QuadTreeMapElevation";
import {CTileMappingGoogleMapsCompatible, CTileMappingGoogleCRS84Quad} from "../src/WMSUtils";
import {sampleElevationTile} from "../src/ElevationSampling";
import {terrainMeshHeightError} from "../src/TerrainGeometryError";

function sourceTile(kind, size = 256) {
    const tile = Object.assign(Object.create(QuadTreeTile.prototype), {
        x: 0, y: 0, z: 1, tileLayers: 1, map: {options: {zScale: 1}},
    });
    const heights = Float32Array.from({length: size ** 2}, (_, i) => i % size < 192 ? 100 : 200);
    if (kind === "raw") Object.assign(tile, {shape: [size, size], elevation: heights});
    if (kind === "GeoTIFF") tile.computeElevationFromGeoTIFF(heights, size, size);
    if (kind === "Terrarium" || kind === "Mapbox") {
        const data = new Uint8Array(size ** 2 * 4);
        heights.forEach((h, i) => {
            const value = kind === "Mapbox" ? (h + 10000) * 10 : (h + 32768) * 256;
            data.set([value >> 16, value >> 8, value, 255], i * 4);
        });
        const pixels = {shape: [size, size, 4], data};
        if (kind === "Mapbox") tile.computeElevationFromRGBA_MB(pixels);
        else tile.computeElevationFromRGBA(pixels);
    }
    return tile;
}

async function compareAtStep(source, mapProjection, child, expected, zScale = 1) {
    const elevationMap = Object.assign(Object.create(QuadTreeMapElevation.prototype), {
        maxZoom: 1, options: {mapProjection, zScale},
        getTile: (x, y, z) => x === 0 && y === 0 && z === 1 ? source : undefined,
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float64Array(17 * 17 * 3), 3));
    const tile = Object.assign(Object.create(QuadTreeTile.prototype), {
        x: child ? 1 : 0, y: 0, z: child ? 2 : 1, map: {options: {mapProjection, elevationMap}, elevationMap},
        mesh: {position: new Vector3(), geometry}, altitudeBounds: {generation: 0}, cullingState: {},
        generateElevationColorTexture: async () => {},
    });
    // Column 12/16 of the full tile or 8/16 of its eastern child.
    const column = child ? 8 : 12;
    const lat = mapProjection.getNorthLatitude(.5, tile.z);
    const lon = mapProjection.getLeftLongitude(tile.x + column / 16, tile.z);
    await tile.recalculateCurve();
    const i = 8 * 17 + column;
    const mesh = new Vector3().fromBufferAttribute(geometry.attributes.position, i).length() - Globals.equatorRadius;
    const query = elevationMap.getElevationInterpolated(lat, lon, tile.z);
    expect(query).toBeCloseTo(expected, 6);
    expect(mesh).toBeCloseTo(query, 6);
    const fraction = child ? .5 : 1;
    const colors = tile.generateHeightmapFromTileData(source, source.shape[0], tile.x, 0, fraction, fraction, 1, 17);
    expect(colors.heightmap[i]).toBeCloseTo(query, 6);
    // Include both ends of each axis in this tile, independently of which
    // adjacent tile a geographic lookup would select on the seam.
    for (const [x, y] of [[0, 0], [16, 16], [4, 16], [16, 7]]) {
        const index = y * 17 + x;
        const point = new Vector3().fromBufferAttribute(geometry.attributes.position, index);
        const u = (tile.x + x / 16) * fraction, v = y / 16 * fraction;
        const height = sampleElevationTile(source, u, v) * zScale;
        expect(point.length() - Globals.equatorRadius).toBeCloseTo(height, 6);
        expect(colors.heightmap[index]).toBeCloseTo(height, 5);
    }
    geometry.dispose();
}

test.each([
    ["raw", 256, 200], ["raw", 257, 200], ["Terrarium", 256, 150],
    ["Mapbox", 256, 150], ["GeoTIFF", 256, 125], ["GeoTIFF", 257, 200],
])("%s %i mesh, color and geographic query agree at a steep step", async (kind, size, expected) => {
    const source = sourceTile(kind, size);
    for (const projection of [new CTileMappingGoogleMapsCompatible(), new CTileMappingGoogleCRS84Quad()]) {
        for (const child of [false, true]) await compareAtStep(source, projection, child, expected);
    }
});

test.each([["Terrarium", 150], ["GeoTIFF", 125]])("resampled %s children inherit parent edge heights", (kind, expected) => {
    const source = sourceTile(kind);
    const child = Object.assign(Object.create(QuadTreeTile.prototype), {x: 1, y: 0, z: 2});
    const grid = child.buildElevationFromAncestor(source);
    for (const u of [.491, .499, .501, .506]) {
        expect(sampleElevationTile(grid, u, .5)).toBeCloseTo(sampleElevationTile(source, .5 + u / 2, .25), 5);
    }
    expect(sampleElevationTile(grid, 0, 0)).toBe(100);
    expect(sampleElevationTile(grid, .5, 1)).toBe(expected);
    expect(sampleElevationTile(grid, 1, 1)).toBe(200);
});

test("area pixels clamp at the tile edges, and the mesh error samples their centers", () => {
    const tile = {elevationRegistration: "area", elevation: new Float32Array([0, 100, 0, 100])};
    expect(sampleElevationTile(tile, 0, 0)).toBe(0);
    expect(sampleElevationTile(tile, .25, .25)).toBe(0);
    expect(sampleElevationTile(tile, .75, .75)).toBe(100);
    expect(sampleElevationTile(tile, 1, 1)).toBe(100);
    expect(terrainMeshHeightError(tile.elevation, 2, 1, 0, 0, 1, 1, 0, "area")).toBe(25);
});

test("the elevation worker uses the registered samples within a parent tile", () => {
    const oldSelf = global.self;
    try {
        global.self = {postMessage: jest.fn()};
        require("../src/ElevationInterpolationWorker");
        const source = sourceTile("Terrarium");
        self.onmessage({data: {
            positionCount: 9, latLonData: new Float32Array(18),
            elevationData: source.elevation, elevationSize: 256, elevationRegistration: source.elevationRegistration,
            tileZ: 2, elevationZoom: 1, tileOffsetX: 1, tileOffsetY: 0, tileFractionX: .5, tileFractionY: .5,
            zScale: 1, tileCenterX: 6378137, tileCenterY: 0, tileCenterZ: 0,
        }});
        const result = self.postMessage.mock.calls[0][0];
        expect(result.vertexPositions[4 * 3]).toBe(150);
    } finally {
        global.self = oldSelf;
    }
});

test("a zero terrain scale flattens mesh, colors and query together", async () => {
    const source = sourceTile("Terrarium");
    await compareAtStep(source, new CTileMappingGoogleMapsCompatible(), false, 0, 0);
    await compareAtStep(source, new CTileMappingGoogleCRS84Quad(), true, 0, 0);
});

test("a missing PNG sample uses its center in the parent but stays masked for flood queries", () => {
    const source = sourceTile("Terrarium");
    const child = Object.assign(Object.create(QuadTreeTile.prototype), {
        x: 1, y: 0, z: 2, map: source.map, parent: source,
    });
    const data = new Uint8Array(3 * 3 * 4);
    child.computeElevationFromRGBA({shape: [3, 3, 4], data});
    expect(sampleElevationTile(child, .5, .5)).toBe(150);
    expect(sampleElevationTile(child, .5, .5, true)).toBeNull();
});

test("a sloping GeoTIFF uses both edge posts and intermediate parent edges", async () => {
    const source = sourceTile("GeoTIFF", 257);
    source.elevation.forEach((_, i, data) => { data[i] = 100 + i % 257 + Math.floor(i / 257); });
    await compareAtStep(source, new CTileMappingGoogleMapsCompatible(), false, 420);
    await compareAtStep(source, new CTileMappingGoogleCRS84Quad(), true, 356);
});
