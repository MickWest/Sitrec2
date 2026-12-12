import {rasterSources, rasterErrorScale, rasterHorizon, sampleHeight} from "../src/RasterTerrainPolicy";
import {viewColorPolicy} from "../src/rendering/ViewColorPipeline";

test("distance refinement preserves the foreground and saturates at twice the detail", () => {
    expect([0, 10000, 17500, 25000, Infinity].map(rasterErrorScale)).toEqual([1, 1, 1.5, 2, 2]);
});

test("bilinear terrain displacement respects texel centers and clamps border samples", () => {
    const grid = {width: 2, height: 2, data: [10, 20, 30, 40]};
    expect(sampleHeight(grid, .25, .25)).toBe(10);
    expect(sampleHeight(grid, .5, .5)).toBe(25);
    expect(sampleHeight(grid, 2, -.1)).toBe(20);
});

test("XYZ imagery uses the configured axis order, with legacy fallback for other mappings", () => {
    const source = {layers: {default: {}}, mapURL: (z, x, y) => [z, y, x].join("/")};
    const ui = {dynamic: true, elevationType: "AWS_Terrarium", mapSources: {test: source},
        elevationSources: {AWS_Terrarium: source}};
    expect(rasterSources(ui, "test").imageURL).toBe("{z}/{y}/{x}");
    expect(rasterSources({...ui, elevationType: "Flat"}, "test")).toBeUndefined();
    expect(rasterSources({...ui, dynamic: false}, "test")).toBeUndefined();
    source.xyzTemplate = "{z}/{x}/{y}.pngraw";
    expect(rasterSources(ui, "test")).toBeUndefined();
    delete source.xyzTemplate;
    source.mapping = 4326;
    expect(rasterSources(ui, "test")).toBeUndefined();
});

test("additional Look views use the same exposure and color pipeline as Look 1", () => {
    const view = {id: "lookView", toneMappingEnabled: true, isXRPresenting: () => false,
        viewExposure: .75, opticsBeforeSensor: true};
    expect(viewColorPolicy({...view, id: "lookView3", isLookView: true}, 1))
        .toEqual(viewColorPolicy(view, 1));
});

test("globe culling requires every corner to be hidden with room for mountains and refraction", () => {
    const radii = {x: 6378137, z: 6356752};
    const eye = {x: radii.x + 10000, y: 0, z: 0};
    const point = (angle, height = 0) => ({
        x: (radii.x + height) * Math.cos(angle), y: (radii.x + height) * Math.sin(angle), z: 0,
    });
    const hidden = rasterHorizon(eye, radii, 36500);
    expect(hidden([point(0.4), point(0.5), point(0.6)])).toBe(true);
    expect(hidden([point(0.4), point(0.01)])).toBe(false);
    expect(hidden([point(0.15)])).toBe(false);
    expect(rasterHorizon(eye, radii, 0)([point(0.15)])).toBe(true);
    expect(hidden([point(0.3, 200000)])).toBe(false);
    expect(hidden([])).toBe(false);
    expect(rasterHorizon(point(0, -10), radii, 36500)).toBeNull();
    const pole = rasterHorizon({x: 0, y: 0, z: radii.z + 500}, radii, 36500);
    expect(pole([{x: 0, y: 0, z: -radii.z}])).toBe(true);
});
