/** @jest-environment jsdom */
import {Vector3} from "three";
import {LongExposure, deserializeLongExposure, serializeLongExposure} from "../src/LongExposure";
import {extinctionRGB} from "../src/ExposurePhotometry";
import {CNodeDisplayNightSky} from "../src/nodes/CNodeDisplayNightSky";
import {CStarField} from "../src/nodes/CStarField";
import {setSit, Sit} from "../src/Globals";

function makeSky() {
    setSit({satCutOff: 0.06, flareScale: 0.2});
    const node = Object.create(CNodeDisplayNightSky.prototype);
    node.camera = {position: new Vector3(6378137 + 100, 0, 0)};
    node.globe = {center: new Vector3()};
    node.satelliteMagnitudeLimitEnabled = true;
    node.satelliteMagnitudeLimit = 7.5;
    node.firstRenderTLE = true;
    const satData = [
        {magnitude: 7.5, rangeM: 100000},
        {magnitude: 7.5, rangeM: 35000000},
        {magnitude: 7.51, rangeM: 35000000},
        {magnitude: 2, rangeM: 1000000, illumination: 0},
    ].map((appearance, i) => ({
        number: i, visible: true,
        ecef: node.camera.position.clone().add(new Vector3(appearance.rangeM, 0, 0)),
        appearance: {...appearance, flux: 10 ** (-0.4 * appearance.magnitude)},
    }));
    node.satellites = {
        showSatellites: true,
        brightnessModel: "Photometric estimate",
        toSun: new Vector3(0, 1, 0), flareAngle: 5,
        renderTLEData: {satData},
        lightCloud: {material: {}, brightnessArray: new Float32Array(4), mainBrightnessArray: new Float32Array(4),
            markBrightnessNeedUpdate: jest.fn()},
        getSatelliteIllumination: p => satData.find(s => s.ecef === p).appearance.illumination ?? 1,
        getSatelliteAppearance: s => s.appearance,
        getSatelliteNormal: () => new Vector3(1, 0, 0),
        removeSatSunArrows: jest.fn(), removeSatelliteArrows: jest.fn(),
    };
    return node;
}

test("the apparent magnitude limit is inclusive and independent of range compensation", () => {
    const sky = makeSky();
    sky.updateSatelliteBrightness();
    const values = sky.satellites.lightCloud.brightnessArray;
    expect(values[0]).toBeGreaterThan(0);
    expect(values[1]).toBeGreaterThan(0);
    expect(values[2]).toBe(0);
    expect(values[3]).toBe(0); // Eclipse stays invisible regardless of the limit.
});

test("disabling the magnitude limit preserves the old cut-off and main overview", () => {
    const sky = makeSky();
    sky.updateSatelliteBrightness();
    const main = [...sky.satellites.lightCloud.mainBrightnessArray];
    sky.satelliteMagnitudeLimitEnabled = false;
    sky.fullBrightnessUpdate = true;
    sky.updateSatelliteBrightness();
    expect(sky.satellites.lightCloud.brightnessArray[0]).toBe(0);
    expect(sky.satellites.lightCloud.brightnessArray[2]).toBeGreaterThan(0);
    expect([...sky.satellites.lightCloud.mainBrightnessArray]).toEqual(main);
});

test("changing a magnitude limit refreshes every satellite in a paused frame", () => {
    const sky = makeSky();
    sky.updateSatelliteBrightness();
    sky.satelliteMagnitudeLimit = 8;
    sky.fullBrightnessUpdate = true;
    sky.updateSatelliteBrightness();
    expect(sky.satellites.lightCloud.brightnessArray[2]).toBeGreaterThan(0);
    expect(sky.fullBrightnessUpdate).toBe(false);
});

test("the legacy cone model ignores the photometric limit", () => {
    const sky = makeSky();
    sky.satellites.brightnessModel = "Legacy cone";
    sky.satelliteMagnitudeLimit = -5;
    sky.updateSatelliteBrightness();
    expect(sky.satellites.lightCloud.brightnessArray[0]).toBeGreaterThan(0);
    expect(sky.satellites.lightCloud.brightnessArray[2]).toBeGreaterThan(0);
});

test("realistic points retain flux and range is applied only once", () => {
    const sky = makeSky();
    const cloud = sky.satellites.lightCloud;
    sky.updateSatelliteBrightness();
    const main = [...cloud.mainBrightnessArray];
    sky.realisticSatellites = true;
    sky.fullBrightnessUpdate = true;
    sky.updateSatelliteBrightness();
    expect(cloud.brightnessArray[0]).toBeCloseTo(0.001, 8);
    expect(cloud.brightnessArray[0]).toEqual(cloud.brightnessArray[1]);
    expect(cloud.brightnessArray[2]).toBe(0);
    expect(cloud.brightnessArray[3]).toBe(0);
    expect([...cloud.mainBrightnessArray]).toEqual(main);
});

function makeUniforms() {
    return Object.fromEntries(["realistic", "extinctionK", "reddening", "physical", "pointScale",
        "distanceReference", "baseScale"].map(key => [key, {value: 0}]));
}

test("the two endpoints of a star trail retain their own atmospheric colors", () => {
    const current = extinctionRGB(0, 0.15, 1, true);
    const previous = extinctionRGB(1, 0.15, 1, true, new Float32Array(3));
    expect(previous[1]).toBeCloseTo(1, 2);
    expect(current[1]).toBeLessThan(previous[1]);
    expect(current[0]).toBeGreaterThan(current[2]);
});

test("stars use the stack settings without a satellite catalog and preserve zero and false on load", () => {
    const sky = makeSky();
    sky.realisticSatellites = true;
    sky.satellites.renderTLEData = null;
    const uniforms = makeUniforms();
    sky.starField = {lightCloud: {material: {uniforms}}};
    const view = {isLookView: true, camera: {position: new Vector3(6378137, 0, 0)}};
    try {
        deserializeLongExposure(null);
        sky.updateSatelliteScales(view);
        expect(uniforms.realistic.value).toBe(true);
        expect(uniforms.extinctionK.value).toBeCloseTo(0.15);
        expect(uniforms.reddening.value).toBe(true);
        const [r,g,b] = extinctionRGB(0, uniforms.extinctionK.value, 1, uniforms.reddening.value);
        expect(r).toBeGreaterThan(g);
        expect(g).toBeGreaterThan(b);
        view.camera.position.x += 11555;
        sky.updateSatelliteScales(view);
        expect(uniforms.extinctionK.value).toBeCloseTo(0.15 * Math.exp(-11555/8400), 6);
        Object.assign(LongExposure.params, {extinctionK: 0, reddening: false});
        const save = serializeLongExposure();
        deserializeLongExposure(null);
        deserializeLongExposure(save);
        sky.updateSatelliteScales(view);
        expect(uniforms.extinctionK.value).toBe(0);
        expect(uniforms.reddening.value).toBe(false);
    } finally {
        deserializeLongExposure(null);
    }
});

test("Look views share the star response but have independent atmosphere settings", () => {
    const sky = makeSky();
    Object.assign(Sit, {starScale: 0.75, satScale: 2, physicalPointSources: false});
    const field = sky.starField = Object.create(CStarField.prototype);
    sky.realisticSatellites = true;
    const uniforms = sky.satellites.lightCloud.material.uniforms = makeUniforms();
    const stars = makeUniforms();
    field.lightCloud = {material: {uniforms: stars}};
    const view = {isLookView: true, adjustPointScale: x => x * 2, atmosphereEnabled: true};
    sky.updateSatelliteScales(view);
    expect(uniforms.realistic.value).toBe(true);
    expect(uniforms.extinctionK.value).toBeGreaterThan(0);
    expect(stars.extinctionK.value).toBe(uniforms.extinctionK.value);
    expect(stars.reddening.value).toBe(uniforms.reddening.value);
    const mag = 1.5;
    const flux = 10 ** (-0.4 * mag);
    expect(uniforms.pointScale.value * Math.cbrt(flux)).toBeCloseTo(
        field.magnitudeToFlux(mag) * view.adjustPointScale(field.displayScale(Sit.starScale)));
    Sit.physicalPointSources = true;
    sky.updateSatelliteScales({...view, atmosphereEnabled: false});
    expect(uniforms.physical.value).toBe(true);
    expect(uniforms.extinctionK.value).toBe(0);
    expect(stars.extinctionK.value).toBe(0);
    expect(uniforms.pointScale.value * flux).toBeCloseTo(field.magnitudeToHDRFlux(mag) * Sit.starScale);
    Sit.satScale = 0;
    sky.updateSatelliteScales(view);
    expect(uniforms.pointScale.value).toBe(0);
    sky.satellites.brightnessModel = "Legacy cone";
    sky.updateSatelliteScales(view);
    expect(uniforms.realistic.value).toBe(false);
    expect(uniforms.distanceReference.value).toBe(3000000);
});
