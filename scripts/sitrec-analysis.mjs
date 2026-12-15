#!/usr/bin/env node
// Offline entry point. Bundle only the selected, fixed source entry. User
// input is always data, never part of an import path or generated code.
import {build} from "esbuild";
import {openAsBlob} from "node:fs";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import catalog from "../tools/SitrecBridge/capabilities.cjs";
import analysis from "../tools/SitrecBridge/analysisTools.cjs";

const operations = {
    inspectTS:["analysis/TSMetadataScanner", "MPEG transport stream file. Return stream types, packet counts and continuity errors."],
    thermalRadiance:["AgentThermalRadiance", "JSON {temperatureK,minUm,maxUm} for an ideal blackbody band."],
    timing:["analysis/MisbTimingStats", "JSON array of presentation timestamps in microseconds, in display order."],
    spectrum:["pointFrequency/PointFrequencyStatistics", "JSON {values:[...],fps:number} with at least 16 samples for a uniformly sampled brightness or position series."],
    geodetic:["GeodesyMath", "JSON array of WGS84 ECEF [x,y,z] metre triples. Return latitude and longitude in degrees and ellipsoid height in metres."],
    trackCSV:["TrackFiles/TrackAPI", "JSON {name,points:[{time,lat,lon,alt},...]} to importable CSV text. Time is UTC ISO and altitude is metres MSL."],
    ray:["refraction/RefractionPhysics", "JSON {heightM,angleDeg,distancesM:[...]} for a standard atmosphere above a spherical Earth."],
};

async function load(entry) {
    const result = await build({stdin:{contents:'export * from "./'+entry+'"',resolveDir:fileURLToPath(new URL("../src/",import.meta.url))},
        write:false, bundle:true, platform:"node", format:"esm", logLevel:"silent"});
    return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
}

async function run(op, file) {
    if (!Object.hasOwn(operations,op)) throw new Error("This operation needs an open Sitrec scene or is unknown. Use list.");
    const api = await load(operations[op][0]);
    if (op === "inspectTS") {
        const scan = await api.scanTransportStreamForMetadata(await openAsBlob(file));
        if (!scan.streams.length) throw new Error("No MPEG transport streams found.");
        return {packetCount:scan.packetCount, streams:scan.streams.map(({pid,stream_type,codec_name,packets,continuityErrors,pesEntries}) =>
            ({pid,stream_type,codec_name,packets,continuityErrors,pesCount:pesEntries.length}))};
    }
    const data = JSON.parse(await readFile(file,"utf8"));
    if (op === "thermalRadiance") {
        analysis.validateAnalysis(op,data);
        return api.thermalRadiance(data);
    }
    if (op === "trackCSV") return api.trackToCSV(data.name,data.points);
    if (op === "timing" && Array.isArray(data) && data.length >= 2 && data.every(Number.isFinite)) {
        const {intervals,gaps,...summary} = api.analyzeTimelineValues(data,{unitScale:1e6});
        return {...summary,firstGaps:gaps.slice(0,20)};
    }
    if (op === "spectrum" && Array.isArray(data.values) && data.values.length >= 16 &&
        data.values.every(Number.isFinite) && Number.isFinite(data.fps) && data.fps > 0) {
        const {frequencies,amplitude,...summary} = api.amplitudeSpectrum(data.values,data.fps);
        return summary;
    }
    if (op === "geodetic" && Array.isArray(data)) return data.map(p => {
        if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite) || !Math.hypot(...p)) throw new Error(operations[op][1]);
        const [lat,lon,heightHAEM] = api.ecefToGeodetic(...p,6378137,6356752.314245179);
        return {latDeg:lat*180/Math.PI,lonDeg:lon*180/Math.PI,heightHAEM};
    });
    if (op === "ray") {
        const {heightM,angleDeg,distancesM:d} = data;
        if (Number.isFinite(heightM) && heightM >= 0 && Number.isFinite(angleDeg) && Math.abs(angleDeg) < 89 &&
            Array.isArray(d) && d.length && d.every((x,i) => Number.isFinite(x) && x >= 0 && x <= 500000 && (!i || x >= d[i-1]))) {
            const radius = 6371000;
            const ray = api.traceRay({height:heightM,angle:angleDeg*Math.PI/180,distances:d,radius,medium:api.atmosphere(api.normalizeSettings())});
            return {radiusM:radius,hitDistanceM:ray.hitDistance ?? null,rows:d.map((distanceM,i) =>
                ({distanceM,heightM:ray[i*3+2] ? ray[i*3]-api.groundY(distanceM,radius) : null}))};
        }
    }
    throw new Error(operations[op][1]);
}

const [command="list",name,file] = process.argv.slice(2);
try {
    let value;
    if (command === "list") value = {offline:Object.keys(operations), scene:catalog.tasks.map(([menu,,,operation]) => ({menu,operation}))};
    else if (command === "find") value = catalog.searchTasks(process.argv.slice(3).join(" "));
    else if (command === "describe" && Object.hasOwn(operations,name)) value = {input:operations[name][1]};
    else if (command === "describe" && Object.hasOwn(analysis.analysisTools,name)) value = analysis.analysisTools[name];
    else if (command === "run" && file) value = await run(name,file);
    else throw new Error("Use list, find <task>, describe <operation>, or run <offline operation> <input file>.");
    console.log(typeof value === "string" ? value : JSON.stringify(value));
} catch (error) {
    console.error(JSON.stringify({error:error.message}));
    process.exitCode = 1;
}
