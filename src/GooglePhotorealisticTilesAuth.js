import {CesiumIonAuthPlugin, GoogleCloudAuthPlugin} from "3d-tiles-renderer/plugins";
import {TileUsageTracker} from "./TileUsageTracker";
import {isProviderBlocked} from "./BYOKUsage";

const GOOGLE_3D_TILES_HOSTNAME = "tile.googleapis.com";
const GOOGLE_3D_TILES_ROOT_PATH = "/v1/3dtiles/root.json";
const GOOGLE_3D_TILES_BASE_URL = `https://${GOOGLE_3D_TILES_HOSTNAME}`;
const SESSION_DURATION = 3 * 60 * 60 * 1000;
const ROOT_URL = GOOGLE_3D_TILES_BASE_URL + GOOGLE_3D_TILES_ROOT_PATH;
const LOCAL_BASE_URL = "https://local.invalid/";

// Shared auth/session and root tileset cache keyed by API token.
const sharedStateByApiKey = new Map();

function parseURL(uri) {
    try {
        return new URL(uri, LOCAL_BASE_URL);
    } catch {
        return null;
    }
}

function cloneRootTileset(rootTileset) {
    if (typeof structuredClone === "function") {
        return structuredClone(rootTileset);
    }
    return JSON.parse(JSON.stringify(rootTileset));
}

function isResponseLike(value) {
    return !!value
        && typeof value === "object"
        && typeof value.ok === "boolean"
        && typeof value.json === "function";
}

async function normalizeRootTilesetResponse(result, uri) {
    if (isResponseLike(result)) {
        if (!result.ok) {
            throw new Error(
                `SharedGoogleCloudAuthPlugin: Failed to load root tileset "${uri}" with status ${result.status} : ${result.statusText}`
            );
        }
        return result.json();
    }
    return result;
}

function getRootCacheKey(uri) {
    const parsed = parseURL(normalizeGooglePhotorealisticRequestURL(uri));
    if (!parsed) return uri;
    return `${parsed.origin}${parsed.pathname}`;
}

function normalizeGooglePhotorealisticRequestURL(uri) {
    const parsed = parseURL(uri);
    if (!parsed) return uri;

    // Google root tilesets can reference child assets with root-relative paths
    // (e.g. "/v1/3dtiles/..."). Resolve those to the Google tiles host so auth
    // and fetches keep working even when relative URLs are emitted.
    if (parsed.hostname === "local.invalid" && parsed.pathname.startsWith("/v1/3dtiles/")) {
        return `${GOOGLE_3D_TILES_BASE_URL}${parsed.pathname}${parsed.search}`;
    }

    return parsed.toString();
}

export function isGooglePhotorealisticRootRequest(uri) {
    const parsed = parseURL(normalizeGooglePhotorealisticRequestURL(uri));
    if (!parsed) return false;
    return parsed.hostname === GOOGLE_3D_TILES_HOSTNAME
        && parsed.pathname === GOOGLE_3D_TILES_ROOT_PATH;
}

export function isGooglePhotorealisticTileRequest(uri) {
    const parsed = parseURL(normalizeGooglePhotorealisticRequestURL(uri));
    if (!parsed) return false;
    return parsed.hostname === GOOGLE_3D_TILES_HOSTNAME
        && parsed.pathname.startsWith("/v1/3dtiles/")
        && parsed.pathname !== GOOGLE_3D_TILES_ROOT_PATH;
}

export function getSharedGooglePhotorealisticState(apiToken) {
    const stateKey = apiToken ?? "__missing_api_key__";
    let state = sharedStateByApiKey.get(stateKey);
    if (!state) {
        state = {
            auth: null,
            rootTilesetRequests: new Map(),
        };
        sharedStateByApiKey.set(stateKey, state);
    }
    return state;
}

// Test helper to keep caching deterministic per test case.
export function _resetSharedGooglePhotorealisticStateForTests() {
    sharedStateByApiKey.clear();
}

export class SharedGoogleCloudAuthPlugin extends GoogleCloudAuthPlugin {
    constructor({apiToken, sharedState = null, ...options}) {
        // Library auto-refresh opens a billable root on any 4xx, even
        // throttling or a missing child. Route renewals through the cap.
        super({apiToken, ...options, autoRefreshToken: false});

        this.sharedState = sharedState ?? getSharedGooglePhotorealisticState(apiToken);
        if (!this.sharedState.auth) {
            this.sharedState.auth = this.auth;
        } else {
            this.auth = this.sharedState.auth;
        }
    }

    async fetchData(uri, options) {
        const normalizedUri = normalizeGooglePhotorealisticRequestURL(uri);

        const state = this.sharedState;
        if (state.expiresAt && Date.now() >= state.expiresAt) {
            state.rootTilesetRequests.clear();
            this.auth.sessionToken = null;
            state.expiresAt = 0;
        }
        if (!isGooglePhotorealisticRootRequest(normalizedUri)) {
            if (isGooglePhotorealisticTileRequest(normalizedUri)) {
                if (state.expiresAt === 0) {
                    await this.sharedRoot(ROOT_URL, {});
                }
                TileUsageTracker.trackGoogle3DTile();
            }
            return this.auth.fetch(normalizedUri, options);
        }

        return cloneRootTileset(await this.sharedRoot(normalizedUri, options));
    }

    async sharedRoot(normalizedUri, options) {
        const state = this.sharedState;
        const cacheKey = getRootCacheKey(normalizedUri);
        let rootRequest = this.sharedState.rootTilesetRequests.get(cacheKey);
        if (!rootRequest) {
            // A cache miss here means we are about to mint a NEW Google session, which is
            // the billable unit. If the user set their own daily session cap and has
            // reached it, stop before spending their money. Cached roots are unaffected,
            // so an already-loaded view keeps working — only new sessions are refused.
            if (isProviderBlocked("google-maps")) {
                throw new Error(
                    "Google 3D daily session limit reached. You set this cap in Settings → "
                    + "API Keys; raise or clear it there, or wait until tomorrow."
                );
            }
            if (Date.now() < state.retryAfter) throw new Error("Google 3D root request temporarily unavailable");
            TileUsageTracker.trackGoogle3DRootSession();
            // The initiating pane can disappear while other views still need the session.
            rootRequest = Promise.resolve(this.auth.fetch(normalizedUri, {...options, signal: undefined}))
                .then(result => normalizeRootTilesetResponse(result, normalizedUri))
                .then(rootTileset => {
                    if (!rootTileset || typeof rootTileset !== "object" || !rootTileset.root) {
                        throw new Error("SharedGoogleCloudAuthPlugin: Invalid root tileset payload.");
                    }
                    state.expiresAt = Date.now() + SESSION_DURATION;
                    return rootTileset;
                })
                .catch(error => {
                    if (state.expiresAt === 0) state.retryAfter = Date.now() + 30000;
                    this.sharedState.rootTilesetRequests.delete(cacheKey);
                    throw error;
                });

            this.sharedState.rootTilesetRequests.set(cacheKey, rootRequest);
        }

        return rootRequest;
    }
}

export class TrackedCesiumIonAuthPlugin extends CesiumIonAuthPlugin {
    constructor(options) {
        super(options);
        // URL-restricted Ion tokens need the application's origin. The library's
        // initial endpoint lookup bypasses renderer.fetchOptions, so apply this
        // to its authentication helper as well as tile requests below. Never
        // send the page path or query (which can contain a shared sitch URL).
        const refreshToken = this.auth.refreshToken.bind(this.auth);
        this.auth.refreshToken = options => refreshToken({...options, referrerPolicy: "strict-origin"});
    }

    trackBytesFromResponse(response) {
        if (!response || typeof response !== "object") return;
        const headers = response.headers;
        if (!headers || typeof headers.get !== "function") return;

        const contentLength = headers.get("content-length");
        const bytes = Number.parseInt(contentLength, 10);
        if (Number.isFinite(bytes) && bytes > 0) {
            TileUsageTracker.trackCesiumOSM3DBytes(bytes);
        }
    }

    fetchData(uri, options) {
        const result = super.fetchData(uri, {...options, referrerPolicy: "strict-origin"});
        if (result) {
            TileUsageTracker.trackCesiumOSM3DTile();
        }
        if (!result || typeof result.then !== "function") {
            this.trackBytesFromResponse(result);
            return result;
        }

        return result.then(response => {
            this.trackBytesFromResponse(response);
            return response;
        });
    }
}
