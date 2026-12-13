import {createAtmosphere, createSeaSkyTable, createStatisticalSea, sampleSeaSkyTable,
    skyViewGeometry} from "../tools/thermal/atmosphere.js";
import {workerRayGeometry} from "../tools/thermal/atmosphereWorker.js";
import {playbackSeaSource, smoothSeaSpectrum} from "../tools/thermal/interactiveSea.js";
import {apparentTemperature} from "../tools/thermal/radiometry.js";

test("the directional spectrum reuses neighboring rays, wraps in azimuth and handles both incidence limits", () => {
    const source = jest.fn((x, a) => ({channels: [1 + x*x, 2 + Math.cos(2*a)],
        firstReflectance: 1 - x, effectiveReflectance: x}));
    const sample = playbackSeaSource(source);
    const first = sample(.123, -.02);
    expect(source).toHaveBeenCalledTimes(16);
    expect(first.channels[0]).toBeCloseTo(1 + .123**2, 12);
    expect(first.channels[1]).toBeCloseTo(2 + Math.cos(.04), 4);
    expect(sample(.123, Math.PI - .02).channels[1]).toBeCloseTo(first.channels[1], 12);
    expect(sample(.124, -.021).channels[0]).toBeCloseTo(1 + .124**2, 12);
    expect(source).toHaveBeenCalledTimes(16);
    expect(sample(0, 0).channels[0]).toBe(1);
    expect(sample(1, 0).channels[0]).toBe(2);
    expect(smoothSeaSpectrum({xx: 0, xy: 0, yy: .003})).toBe(false);
    expect(smoothSeaSpectrum({xx: .03, xy: .03, yy: .03})).toBe(false);
    expect(smoothSeaSpectrum({xx: .08, xy: 0, yy: .02})).toBe(false);
});

const settings = {detectorWidth: 640, detectorHeight: 480, verticalFovDeg: .8, pathElevationDeg: -.4,
    bandMinUm: 8, bandMaxUm: 12, seaSkinTemperatureK: 293, seaWindMps: 5, seaWindDirectionRad: 0,
    seaSwellHeightM: 0, seaSwellPeriodS: 13, seaSwellDirectionRad: 0};
const geometry = (sensorAltitudeM, k = .17) => workerRayGeometry({sensorAltitudeM, earthRadiusM: 6382892,
    k, scaleHeightM: 8500, maxBendRad: .00989, maxLiftM: 25500, domainKey: String(k)});

test("a pan uses the extra validated azimuth interval only while the whole view fits", () => {
    const atmosphere = createAtmosphere(), view = skyViewGeometry(settings), ray = geometry(200);
    const sea = createStatisticalSea(settings, atmosphere, {segments: 24, count: 24, bins: 65});
    const make = axisAzimuth => createSeaSkyTable(view, [1, 0, 0], {...settings, sensorAltitudeM: 200},
        atmosphere, sea.playback, ray, {initialSamples: 9, azimuthMarginRad: .075, axisAzimuth});
    const base = make(0);
    expect(base.azimuthInterpolation.toleranceMet).toBe(true);
    expect(make(.07)).toBe(base);
    expect(make(.08)).not.toBe(base);
});

test("linear height interpolation follows a refracted horizon and keeps both sides separate", () => {
    const atmosphere = createAtmosphere();
    const view = skyViewGeometry(settings), wind = [1, 0, 0];
    const sea = createStatisticalSea(settings, atmosphere, {segments: 24, count: 24, bins: 65});
    const make = (height, water = sea.playback, k = .17) => createSeaSkyTable(view, wind,
        {...settings, sensorAltitudeM: height}, atmosphere, water, geometry(height, k),
        {initialSamples: 9, altitudeReuse: water === sea ? "none" : "linear"});
    const base = make(200);
    const sample = make(200.6);
    expect(sample.altitudeDomain).toMatchObject({minM: 200, maxM: 202, status: "validated"});
    expect(sample.altitudeDomain.maxErrorK).toBeLessThanOrEqual(.001);
    expect(sample.sensorAltitudeM).toBe(200.6);
    const evaluate = jest.spyOn(sea.playback, "evaluate");
    const later = make(201.3);
    expect(evaluate).not.toHaveBeenCalled();
    expect(later.photonRadiances).not.toEqual(sample.photonRadiances);
    expect(later.elevations).toBe(base.elevations);
    expect([...later.elevations].filter(e => e === base.horizonRad)).toHaveLength(2);
    const exact = make(201.3, sea);
    expect(exact.altitudeDomain).toBeUndefined();
    const kelvin = value => apparentTemperature(value, {band: {minUm: 8, maxUm: 12}});
    for (const dip of [-.005, -.0005, -1e-7, 1e-7, .001, .004]) {
        const value = table => kelvin(sampleSeaSkyTable(table, table.horizonRad + dip, table.axisAzimuth));
        expect(Math.abs(value(later) - value(exact))).toBeLessThan(.015);
    }
    expect(make(201.3, sea.playback, .12).altitudeDomain).toBeUndefined();
    expect(make(204).altitudeDomain).toBeUndefined();
    expect(make(199.8).altitudeDomain).toBeUndefined();
});
