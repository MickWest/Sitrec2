import {Vector3} from "three";
import {thermalRadiance} from "../src/AgentThermalRadiance";
import {sampleVideoStatistics} from "../src/AgentAnalysis";
import {frameRange, sampleTrack, sampleSightLines, compareSightLines, compareSatellite, inspectVideoTiming, projectVideoPixel, samplePointTrack} from "../src/AgentAnalysis";
import {NodeMan, TrackManager} from "../src/Globals";
import {videoForCamera} from "../src/CameraContext";
import {findBestSatellite, loadLEOSatrecsForDate} from "../src/SatelliteSearch";

jest.mock("../src/Globals", () => ({
    Sit:{frames:201, fps:20, simSpeed:2},
    GlobalDateTimeNode:{frameToDate:f => new Date(100*f)},
    NodeMan:{get:jest.fn()}, TrackManager:{get:jest.fn()},
}));
jest.mock("../src/configUtils", () => ({isServerless:false}));
jest.mock("../src/CameraContext", () => ({selectedCameraIndex:() => 1, videoForCamera:jest.fn()}));
jest.mock("../src/LLA-ECEF-ENU", () => ({ECEFToLLAVD_radii:p => p}));
jest.mock("../src/SphericalMath", () => ({getAzElFromPositionAndForward:() => [90,0]}));
jest.mock("../src/SatelliteSearch", () => ({
    loadLEOSatrecsForDate:jest.fn(), findBestSatellite:jest.fn(), satelliteECEF:() => null, satelliteSunlit:() => null,
}));

const interval = {startFrame:0, endFrame:5, stride:2};
jest.mock("../src/videoQP/VideoQPAnalysis", () => ({
    displayIndexForFrame:(video,frame) => Math.floor(frame/video.videoSpeed),
}));
test("reports only available graph measurements at the mapped display index", async () => {
    const graphs = {
        video:{videoData:{videoSpeed:2}},
        videoQPGraph:{qpResult:() => ({mean:[NaN,19],min:[0,12],max:[0,24],pictureType:["","P"]})},
        videoTonalGraph:{result:{counts:[0,120]},value:field => field === "median" ? 42 : NaN},
    };
    NodeMan.get.mockImplementation(id => graphs[id]);
    const {rows} = await sampleVideoStatistics(interval);
    expect(rows[0]).toEqual({frame:0,displayIndex:0});
    expect(rows[1]).toMatchObject({frame:2,displayIndex:1,median:42,meanQP:19,picture:"P"});
    expect(rows[2]).toEqual({frame:4,displayIndex:2});
});
test("thermal band integrates a 300 K blackbody and rejects reversed bounds", async () => {
    const result = await thermalRadiance({temperatureK:300,minUm:8,maxUm:12});
    expect(result.wattsPerSquareMetreSteradian).toBeCloseTo(38.50,2);
    await expect(thermalRadiance({temperatureK:300,minUm:12,maxUm:8})).rejects.toThrow(/upper/);
});
test("inclusive range never fabricates the off-stride endpoint or silently truncates", () => {
    expect(frameRange(interval,6)).toEqual([0,2,4]);
    expect(() => frameRange({},201)).toThrow(/stride/);
    expect(() => frameRange({stride:0},201)).toThrow(/positive/);
});
test("uses scene time and actual sampled separation, breaking speed at missing frames", () => {
    TrackManager.get.mockImplementation(id => ({trackNode:{getValue:f => ({
        position:new Vector3(6378137, id === "a" ? f : 3, 0), unobserved:f===4,
    })}}));
    const result = sampleTrack({...interval,endFrame:6,id:"a",otherId:"b"});
    expect(result.closest).toMatchObject({frame:2,rangeM:1});
    expect(result.rows[1].intervalSpeedMps).toBeCloseTo(10);
    expect(result.skipped).toEqual([4]);
    expect(result.rows[2].intervalSpeedMps).toBeUndefined();
});

test("the two existing fits distinguish a stationary point from a fixed direction", async () => {
    NodeMan.get.mockReturnValue({id:"JetLOS", frames:201, v:f => ({
        position:new Vector3(6378137,f,0), heading:new Vector3(100,-f,0), unobserved:f===1,
    })});
    expect(sampleSightLines({...interval,stride:1}).observed).toBe(5);
    const fits = await compareSightLines(interval);
    expect(fits.stationaryMeanErrorDeg).toBeLessThan(0.001);
    expect(fits.directionMeanErrorDeg).toBeGreaterThan(0.5);
    expect(fits.meanRangeM).toBeCloseTo(100,0);
    loadLEOSatrecsForDate.mockResolvedValue([{}]);
    findBestSatellite.mockReturnValue({satrec:{jdsatepoch:1}, name:"Candidate", errDeg:55});
    expect(await compareSatellite(interval)).toMatchObject({meanAngularErrorDeg:55, catalogDate:"1970-01-01"});
    expect(findBestSatellite.mock.calls[0][2](2).valueOf()).toBe(400);
});

test("timing uses source presentation timestamps and bounds the result", async () => {
    videoForCamera.mockReturnValue({videoData:{source:{framePTSus:[0,40000,40000,80000]}}});
    const result = await inspectVideoTiming();
    expect(result.duplicateCount).toBe(1);
    expect(result.spanS).toBeCloseTo(0.08);
    expect(result.intervals).toBeUndefined();
});


test("a central video pixel projects onto the camera heading", async () => {
    const nodes = {
        video:{originalVideoWidth:100,originalVideoHeight:60,videoData:{effectiveRotation:90}},
        JetLOSCameraCenter:{getValueFrame:()=>({
            position:new Vector3(6378137,0,0), heading:new Vector3(0,1,0),
            up:new Vector3(0,0,1),right:new Vector3(1,0,0),
        })},
        fovSwitch:{getValueFrame:()=>60},
    };
    NodeMan.get.mockImplementation(id => nodes[id]);
    const ray = await projectVideoPixel({frame:0,x:50,y:30});
    expect(ray.directionECEF).toEqual([0,1,0]);
    await expect(projectVideoPixel({frame:0,x:100,y:30})).rejects.toThrow(/coordinates/);
});

test("does not count extrapolated data in closest approach", () => {
    TrackManager.get.mockImplementation(() => ({trackNode:{getValue:f => ({position:new Vector3(6378137,f,0)}),
        getDataFrameSpan:()=>({first:1,last:3})}}));
    expect(sampleTrack({...interval,id:"a"})).toMatchObject({valid:1,skipped:[0,4]});
});

test("point sampling distinguishes estimates and does not expose hidden positions", async () => {
    const {pointTracks} = require("../src/PointTrackRegistry");
    pointTracks.push({trackId:"one",frameStatus:f=>f===1 ? 5 : 3,getRawInterpolatedPosition:()=>({x:12,y:5})});
    try {
        const r = await samplePointTrack({id:"one",startFrame:0,endFrame:1});
        expect(r.rows).toEqual([{frame:0,status:"estimated",x:12,y:5},{frame:1,status:"hidden"}]);
    } finally { pointTracks.pop(); }
});
