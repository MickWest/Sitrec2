jest.mock("../src/doppler/DopplerArchive", () => ({
    FlightArchive: jest.fn(), scanFlightArchive: jest.fn(), readArchiveTrack: jest.fn(),
}));
jest.mock("../src/doppler/DopplerElevation", () => ({DopplerElevation: class {
    async initialize() {}
    async at() { return 0; }
}}));

import {readArchiveTrack, scanFlightArchive} from "../src/doppler/DopplerArchive";
import {searchFlightArchive} from "../src/doppler/DopplerArchiveSearch";
import {atArrival, nearestApproach, observerTrack, prepareTrack, toECEF} from "../src/doppler/DopplerModel";
import {newEvent, SEARCH_DEFAULTS} from "../src/doppler/DopplerSearch";

test("a near-sonic sensitivity trial leaves the nominal Doppler fit and the other trial intact", async () => {
    const track = {id: "test", points: Array.from({length: 31}, (_, time) => ({
        lat: 37, lon: -122 + (time - 15) * .00349, time, altitudeM: 3600, groundSpeedMS: 311, headingDegrees: 90,
    }))};
    readArchiveTrack.mockResolvedValue(track);
    scanFlightArchive.mockResolvedValue({flights: [{id: track.id, base: 0}], stats: {}, samples: {
        length: 1, flight: [0], time: [15], lat: [37], lon: [-122], speedMin: [311], speedMax: [311], flags: [1],
    }});
    expect(() => prepareTrack(track, 315)).toThrow(/near-sonic/);
    const obs = observerTrack(prepareTrack(track, 320), toECEF(37, -122, 0), 320);
    const event = {...newEvent(nearestApproach(obs, 320).arrival), start: 19, end: 34, speedMin: 300, speedMax: 325,
        trace: [20, 22, 25, 30, 33].map(time => ({time, frequency: 130 * atArrival(obs, time, 320).factor}))};
    const result = await searchFlightArchive({
        files: [{name: "sample.tar", size: 100, lastModified: 0}], events: [event],
        settings: {...SEARCH_DEFAULTS, soundSpeed: 320, recordingStart: 0},
        archiveOptions: {bounds: [36.99, -122.01, 37.01, -121.99], coarseStep: 2000, heightBands: [0], keep: 1,
            refineCount: 1, fineStep: 1000, soundSpeedCheck: 5},
    });
    expect(result.results[0].events[0].rmsHz).toBeLessThan(.001);
    expect(result.stats).toMatchObject({soundSpeedLowRank: 0, soundSpeedLowFailed: 1, soundSpeedHighRank: 1, soundSpeedHighFailed: 0});
    expect(result.soundSpeedPairs[0].low).toBeNull();
    expect(Number.isFinite(result.soundSpeedPairs[0].high)).toBe(true);
});
