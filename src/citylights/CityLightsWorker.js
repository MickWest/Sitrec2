import {PMTiles} from "pmtiles";
import {VectorTile} from "@mapbox/vector-tile";
import {PbfReader} from "pbf";
import {buildingStyle, encodeCompact, ROAD_CLASSES, stableHash} from "./CityLightsData";
import {cityLightsTiles, latestCityLightsRelease} from "./CityLightsRegion";
import {rasterCityLights} from "./CityLightsRaster";
import {rasterThermalGround} from "./ThermalGroundRaster";

const bucket = "https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com";
// Resolve once per worker so both views and all cached regions use the same data.
async function openSources() {
    let release;
    try {
        const response = await fetch(`${bucket}/?list-type=2&prefix=tiles/`);
        if (response.ok) release = latestCityLightsRelease(await response.text());
    } catch {
        // Some networks allow archive reads but block bucket listings.
    }
    release ??= "2026-12-16.0";
    const root = `${bucket}/tiles/${release}`;
    return {release, buildings: new PMTiles(`${root}/buildings.pmtiles`), transportation: new PMTiles(`${root}/transportation.pmtiles`)};
}
let sources;
// Keep stripped geometry only. Full source tiles contain much larger property
// tables. Two regions cover the normal main/look views without an endless cache.
const cache = new Map(), latest = new Map(), queue = new Map();
let running = false;

async function loadRegion(region, cancelled, progress) {
    if (cache.has(region.key)) return cache.get(region.key);
    sources ??= await openSources();
    const started = performance.now(), tasks = cityLightsTiles(region), features = new Array(tasks.length);
    let cursor = 0, completed = 0, bytes = 0;
    async function loadTiles() {
        while (cursor < tasks.length && !cancelled()) {
            const index = cursor++, tile = tasks[index];
            const result = await sources[tile.theme].getZxy(tile.z, tile.x, tile.y);
            if (cancelled()) return;
            const records = []; features[index] = records;
            if (result) {
                bytes += result.data.byteLength;
                const layer = new VectorTile(new PbfReader(new Uint8Array(result.data))).layers[tile.theme === "buildings" ? "building" : "segment"];
                if (layer) for (let i = 0; i < layer.length; i++) {
                    const feature = layer.feature(i), props = feature.properties, kind = tile.theme === "buildings" ? 0 : 1;
                    if ((!kind && props.is_underground) || (kind && (props.subtype !== "road" || !ROAD_CLASSES.includes(props.class)
                        || /is_tunnel|is_indoor|is_under_construction/.test(props.road_flags || "")))) continue;
                    const geometry = feature.loadGeometry();
                    const paths = geometry.map(ring => ring.map(point => [
                        Math.round(Math.max(0, Math.min(1, ((tile.unwrappedX + point.x / feature.extent) * tile.scale - region.x0) / region.across)) * 65535),
                        Math.round(Math.max(0, Math.min(1, ((tile.y + point.y / feature.extent) * tile.scale - region.y0) / region.across)) * 65535),
                    ]));
                    const seed = stableHash(props.id ?? feature.id ?? `${tile.theme}/${tile.z}/${tile.x}/${tile.y}/${i}`);
                    records.push({kind, paths, seed, style: kind ? ROAD_CLASSES.indexOf(props.class) : buildingStyle(geometry, seed, feature.extent)});
                }
            }
            completed++;
            if (completed % 8 === 0 || completed === tasks.length) progress(`Loading roads and buildings: ${completed}/${tasks.length}`);
        }
    }
    // Wait for all requests on error, so retries never exceed this concurrency.
    const results = await Promise.allSettled(Array.from({length: 6}, loadTiles));
    const failure = results.find(result => result.status === "rejected");
    if (failure) throw failure.reason;
    if (cancelled()) return null;
    const data = encodeCompact({...region, release: sources.release}, features.flat());
    const source = {data, bytes, loadMs: performance.now() - started};
    if (cache.size >= 2) cache.delete(cache.keys().next().value);
    cache.set(region.key, source);
    return source;
}

async function processQueue() {
    if (running) return;
    running = true;
    try {
        while (queue.size) {
            const [view, request] = queue.entries().next().value;
            queue.delete(view);
            const {id, region, roadFraction, pathFraction, thermalGround} = request;
            const cancelled = () => latest.get(view) !== id;
            const progress = text => {if (!cancelled()) self.postMessage({view, id, progress: text});};
            try {
                const source = await loadRegion(region, cancelled, progress);
                if (!source || cancelled()) continue;
                progress(thermalGround ? "Preparing thermal ground mask…" : "Preparing city lights…");
                // The thermal ground mask (road, building and path coverage) uses the same region data format. Its
                // owner (ThermalGroundMask) starts its own worker, so it shares this cache only with its own
                // requests, not with City lights.
                const result = thermalGround ? rasterThermalGround(source) : await rasterCityLights(source, roadFraction, pathFraction, cancelled);
                if (result && !cancelled()) self.postMessage({view, id, ...result}, [result.pixels]);
            } catch (error) {
                if (!cancelled()) self.postMessage({view, id, error: error.message});
            }
        }
    } finally { running = false; }
}

self.onmessage = ({data}) => {
    latest.set(data.view, data.id);
    if (data.cancel) {queue.delete(data.view); return;}
    queue.set(data.view, data);
    processQueue();
};
