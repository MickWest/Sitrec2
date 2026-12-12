// The download step of the per-view raster terrain (the fetchTile of RasterTileCache).
// It applies the rules of the quadtree imagery path (QuadTextureMaterial): referrer
// rules, service availability, usage limits, and checks on the tile content.
import {TileUsageTracker} from "./TileUsageTracker";
import {ServiceAvailability} from "./ServiceAvailability";
import {tileFetchOptions} from "./tileFetchOptions";
import {isLikelyEsriPlaceholderTile, isOsmBlockedTile} from "./TileContentChecks";

// ESRI World Imagery tile URLs end in /tile/{z}/{y}/{x}.
const ESRI_TILE = /\/tile\/(\d+)\/(\d+)\/(\d+)(?=[?#]|$)/;

// isElevation: a tile of the elevation source. The quadtree path never counted
// those against the imagery usage limits, so this path does not either. The
// elevation tree (QuadTreeTile) reads the same tiles through the same cache and
// records their service failures itself, with its rule for "Local" elevation,
// so this path does not record them a second time.
// cached(url): the stored bytes of another tile, if the cache has them.
export async function fetchRasterTile(url, options, {isElevation = false, cached} = {}) {
    if (!isElevation && TileUsageTracker.isBlocked(TileUsageTracker.identifyService(url))) {
        throw Error("Tile request limit reached");
    }
    const service = isElevation ? null : ServiceAvailability;
    let response;
    try {
        response = await fetch(url, {...options, ...tileFetchOptions(url)});
    } catch (error) {
        // The request failed completely (not a cancel): count it against the service.
        if (error.name === "TypeError") service?.recordFailureByUrl(url);
        throw error;
    }
    // A 404 or 403 is a missing tile. Only server errors count against the service.
    if (response.status >= 500) service?.recordFailureByUrl(url);
    if (!response.ok) return response;
    const blob = await response.blob();
    if (await isOsmBlockedTile(url, blob)) {
        console.warn('OpenStreetMap blocked a tile request. Check identification, caching and the tile usage policy.');
        throw Error("BlockedTile");
    }
    // Past the imagery of an area, ESRI sends a "Map Data Not Yet Available" picture.
    // A failed tile leaves a hole in the terrain, so show part of the parent, enlarged.
    // Like the quadtree path, a placeholder is not a usable tile and is not counted.
    if (await isLikelyEsriPlaceholderTile(url, blob)) return overzoomEsriTile(url, options, cached);
    // An error page sent with status 200 is not a tile. A server that labels tiles
    // with a non-image type is accepted when the content decodes as an image.
    if (!blob.type.startsWith("image/") && !(await decodesAsImage(blob))) throw Error("NotAnImage");
    // Count only usable tiles, as the quadtree path does after its decode.
    if (!isElevation) TileUsageTracker.trackTile(url);
    service?.recordSuccessByUrl(url);
    return new Response(blob, {status: response.status, statusText: response.statusText});
}

async function decodesAsImage(blob) {
    try {
        (await createImageBitmap(blob)).close();
        return true;
    } catch {
        return false;
    }
}

// Up to four sibling placeholders need the same parent. The tile tree has usually
// loaded it already: then use the cache's bytes, which for a placeholder parent are
// its own enlarged parent. Otherwise share one download of it, made without a
// caller's abort signal so that one cancelled sibling does not fail the others.
const parentTiles = new Map();
const MAX_PARENT_TILES = 64;

// Resolves to {blob} or {status}. Only a parent that downloaded is kept: a failure is
// dropped at once, so that the next request for a sibling tries again.
function parentTile(url, options, cached) {
    const stored = cached?.(url);
    if (stored) return Promise.resolve({blob: stored});
    let parent = parentTiles.get(url);
    if (!parent) {
        parent = fetchRasterTile(url, {...options, signal: undefined}, {cached})
            .then(async r => (r.ok ? {blob: await r.blob()} : {status: r.status, statusText: r.statusText}));
        parentTiles.set(url, parent);
        if (parentTiles.size > MAX_PARENT_TILES) parentTiles.delete(parentTiles.keys().next().value);
        const forget = () => { if (parentTiles.get(url) === parent) parentTiles.delete(url); };
        parent.then(result => { if (!result.blob) forget(); }, forget);
    }
    return parent;
}

async function overzoomEsriTile(url, options, cached) {
    const match = ESRI_TILE.exec(url);
    const [z, y, x] = match ? match.slice(1).map(Number) : [];
    if (!(z > 0)) throw Error("PlaceholderTile");
    const parent = await parentTile(url.replace(ESRI_TILE, `/tile/${z - 1}/${y >> 1}/${x >> 1}`), options, cached);
    // The parent's own status, so a 429 or 503 makes the cache wait and try again.
    if (!parent.blob) return new Response(null, {status: parent.status, statusText: parent.statusText});
    const image = await createImageBitmap(parent.blob);
    const w = image.width / 2, h = image.height / 2;
    const canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, (x & 1) * w, (y & 1) * h, w, h, 0, 0, image.width, image.height);
    image.close();
    return new Response(await canvas.convertToBlob({type: "image/jpeg", quality: 0.92}));
}
