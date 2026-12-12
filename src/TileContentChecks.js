// Checks on the content of a fetched map tile. Both terrain imagery paths use them:
// QuadTextureMaterial and the per-view raster terrain (RasterTileFetch.js).
import {OSM_TILE_URL_PATTERN} from "./tileFetchOptions";

// ESRI World Imagery's "Map Data Not Yet Available" placeholder tile is
// returned with HTTP 200 OK for any tile beyond the available zoom level
// for that area. The bytes are identical for every placeholder request
// (verified with SHA-256 against multiple out-of-coverage tiles, 2026).
//
// Detection by SIZE is unreliable — real ocean tiles can be smaller than
// the placeholder (e.g. tile 12/603/1900 is 1652 bytes vs the placeholder
// at 2521 bytes). And ETag isn't accessible from JS — ESRI doesn't include
// `Access-Control-Expose-Headers: ETag` in its CORS headers, so
// `response.headers.get('ETag')` returns null.
//
// So we identify by content fingerprint: SHA-256 of the blob bytes. To
// avoid hashing every tile fetched, we gate on size === placeholder size
// first; only candidates of the exact placeholder size get hashed and
// compared. This adds zero overhead to ~99.9% of fetches.
export const ESRI_WORLD_IMAGERY_URL_PATTERN = /\/World_Imagery\/MapServer\/tile\//i;
const ESRI_PLACEHOLDER_SIZE = 2521;
const ESRI_PLACEHOLDER_SHA256 =
    '9eafd300d61393184a4abc1d458564cfd1cd9b6f9c4e9c74687045c0a0e5b858';

export async function isLikelyEsriPlaceholderTile(url, blob) {
    if (!ESRI_WORLD_IMAGERY_URL_PATTERN.test(url)) return false;
    if (blob.size !== ESRI_PLACEHOLDER_SIZE) return false;
    const buf = await blob.arrayBuffer();
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    const hashHex = Array.from(new Uint8Array(hashBuf))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
    return hashHex === ESRI_PLACEHOLDER_SHA256;
}

// OSM can serve this access-block notice as a valid PNG with HTTP 200.
// Match the content, not just its dimensions or size: real tiles vary in size.
export async function isOsmBlockedTile(url, blob) {
    if (!OSM_TILE_URL_PATTERN.test(url) || blob.size !== 6987) return false;
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
        === 'b02c44252dac5a5e820ecef1e9bf9200e9407c042df668a466a1aa81a9ecca7a';
}
