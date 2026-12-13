import {atmosphericBands, blackbodyBands, createAtmosphere, createRangeLUT, evaluatePhotonPath,
    sourceRangeLUT, transmitRadiance} from "../tools/thermal/atmosphere.js";
import {inBandRadiance, PHOTON_SCALE} from "../tools/thermal/radiometry.js";
import {detectorCounts, displayCodes, processCounts, psfSpectrum, temporalHistoryKey} from "../tools/thermal/sensorMath.js";
import {normalizeSettings, settingsForPreset} from "../tools/thermal/thermalSchema.js";

const band = {minUm: 8, maxUm: 12};
const total = a => a.reduce((s,x) => s+x,0);
const scene = {sensorAltitudeM: 0, elevationRad: 0, slantRangeM: 1000};

test("the long-wave preset uses the narrow scanner field, PAL timing and its own display response", () => {
    const s = settingsForPreset("AGEMA1000");
    expect(s).toMatchObject({bandMinUm: 8, bandMaxUm: 12, frameRateHz: 25, displayCurve: "linear",
        gainMode: "automatic", polarity: "blackHot"});
    expect(s.verticalFovDeg).toBeCloseTo(3.3,1);
    expect(360/Math.PI * Math.atan(s.pixelPitchM*s.detectorWidth/(2*s.focalLengthM))).toBeCloseTo(5, 2);
    expect(normalizeSettings(JSON.parse(JSON.stringify(s)))).toMatchObject({bandMinUm: 8, bandMaxUm: 12});
    expect(() => normalizeSettings({bandMinUm: 4, bandMaxUm: 10})).toThrow(/band/i);
    expect(() => createRangeLUT({maxRangeM: 1, band: {minUm: 5, maxUm: 8}})).toThrow(/band/i);
});

test("the scanner's fitted video response applies its pedestal only in white hot", () => {
    const s = settingsForPreset("AGEMA1000");
    const drive = new Float32Array([0, .5, 1]);
    expect([...displayCodes(drive, s)]).toEqual([255, 156, 0]);
    expect([...displayCodes(drive, {...s, polarity: "whiteHot"})]).toEqual([0, 77, 235]);
    expect(settingsForPreset("MX15")).toMatchObject({polarityAffineGain: 1, polarityAffineOffset: 0});
});

test("recording blur softens clipped codes without changing gain, detector history or the opposite edge", () => {
    const s = settingsForPreset("AGEMA1000");
    const off = {...s, videoBlurPx: 0};
    const counts = Float32Array.from({length: 30}, (_, i) => i < 15 ? 0 : 16383);
    const sharp = processCounts(counts, 30, 1, off);
    const video = processCounts(counts, 30, 1, s);
    expect(settingsForPreset("MX15").videoBlurPx).toBe(0);
    expect(temporalHistoryKey(s)).toBe(temporalHistoryKey(off));
    expect(video.window).toEqual(sharp.window);
    expect(video.drive).toEqual(sharp.drive);
    expect([...sharp.codes.slice(14, 16)]).toEqual([255, 0]);
    expect(video.codes[0]).toBe(255);
    expect(video.codes[29]).toBe(0);
    expect(video.codes[14]).toBeGreaterThan(127);
    expect(video.codes[14]).toBeLessThan(200);
    expect(video.codes[14]+video.codes[15]).toBe(255);
    expect(video.codes.every(Number.isInteger)).toBe(true);
    expect(processCounts(counts, 1, 30, s).codes).toEqual(video.codes);
});

test.each([band, {minUm: 8.41, maxUm: 10.65}, {minUm: 3, maxUm: 5}])("Planck integration through %j keeps the 12-column texture layout", band => {
    const bins = atmosphericBands(band);
    expect(bins).toHaveLength(12);
    bins.slice(1).forEach((bin,i) => expect(bin.minM).toBeCloseTo(bins[i].maxM,14));
    for (const T of [240, 288, 700]) {
        const sum = total(blackbodyBands(T, {quantity: "photon", band}));
        expect(sum/inBandRadiance(T,band).photon).toBeCloseTo(1,7);
    }
});

test.each([{minUm:8.1,maxUm:8.2}, {minUm:3.12,maxUm:3.27}])("a filter inside one subband only averages that subband", band => {
    const path = evaluatePhotonPath(scene, createAtmosphere(), {band});
    expect(path.flatTransmission).toBeCloseTo(path.transmission[0], 10);
});

test("a long-wave horizontal path retains contrast, and conserves an isothermal field", () => {
    const temperatureK = 288.15;
    const atmosphere = createAtmosphere({surfaceTemperatureK: temperatureK, surfaceWaterVaporDensityKgM3: .0064,
        visibilityM: Infinity});
    const path = evaluatePhotonPath(scene,atmosphere,{band});
    const bb = blackbodyBands(temperatureK, {quantity:"photon",band});
    expect(path.flatTransmission).toBeGreaterThan(.80);
    expect(path.flatTransmission).toBeLessThan(.95);
    const table = createRangeLUT({maxRangeM:1000, size: 3, sensorAltitudeM:0, band, atmosphere});
    const radiance = sourceRangeLUT(table, bb);
    for (const value of radiance) expect(value / (total(bb)/PHOTON_SCALE)).toBeCloseTo(1,4);
    expect(transmitRadiance(path,bb).observedRadiance / total(bb)).toBeCloseTo(1,4);
});

test("received PSF photons, ADC input and saturation use the selected spectral window", () => {
    const s = normalizeSettings({sensorPreset:"AGEMA1000", fieldMode:"focalLength", psfRangeM: 1000, sensorAltitudeM: 150,
        detectorWidth: 4,detectorHeight: 1, noiseEnabled:false,shadingK:0,fixedPatternFraction:0});
    const spectrum = psfSpectrum(s);
    expect(spectrum.meanWavelengthM).toBeGreaterThan(8e-6);
    expect(spectrum.meanWavelengthM).toBeLessThan(12e-6);
    expect(total(spectrum.bins.map(b=>b.weight))).toBeCloseTo(1,10);
    const inputs = Float32Array.from([285, 290, 300, 700], T=>inBandRadiance(T,band).photon/PHOTON_SCALE);
    const [cool, warm, reference, hot] = detectorCounts(inputs,s);
    expect(warm).toBeGreaterThan(cool);
    expect(reference).toBeGreaterThan(warm);
    expect(Math.abs(reference-s.adcOffsetCounts-8191.5)).toBeLessThanOrEqual(1);
    expect(hot).toBeGreaterThan(16000);
});
