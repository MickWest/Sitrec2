// Fetch options for a map tile request, shared by the tile loader
// (QuadTextureMaterial.js) and the recovery probe (ServiceAvailability.js), so a
// probe gets the answer a real tile request would.

export const OSM_TILE_URL_PATTERN = /^https:\/\/(?:[abc]\.)?tile\.openstreetmap\.org\//i;

// Mapbox token restrictions and OSM's tile policy require the app origin.
// Limit this exception to those hosts; never send the page path/query.
// Mapbox can cache a 403 for hours after the site's URL is approved. On
// the existing retry only, replace that cached error with a fresh response.
export function tileFetchOptions(url, retryStatus) {
    if (/^https:\/\/api\.mapbox\.com\//.test(url)) {
        return retryStatus === 403
            ? {referrerPolicy: 'strict-origin', cache: 'reload'}
            : {referrerPolicy: 'strict-origin'};
    }
    if (OSM_TILE_URL_PATTERN.test(url)) {
        return {referrerPolicy: 'strict-origin'};
    }
    return {};
}
