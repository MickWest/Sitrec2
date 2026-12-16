// Resolve loose workers and vendor files against the selected immutable build.
// Preserve the existing relative URL in tests and non-browser entry points.
export function buildAssetURL(relative) {
    return typeof window !== 'undefined' && window.__SITREC_ASSET_BASE__
        ? new URL(relative, window.__SITREC_ASSET_BASE__).href : relative;
}

// Read a small JSON file of the build folder, never from a cache.
export async function readBuildFile(name, timeout = 8000) {
    try {
        const url = new URL(buildAssetURL(name), window.location.href);
        url.searchParams.set("t", String(Date.now()));
        const response = await fetch(url.href, {cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(timeout)});
        return {status: response.status, value: response.ok ? await response.json().catch(() => null) : null};
    } catch {
        return {status: 0, value: null};
    }
}

// Resolve a file that is not in a build's own asset tree against the channel-neutral
// application entry. A build's tree holds only tools/shf/ of tools/ (scripts/quickship.mjs,
// copyFrontend), so every other tools/ file needs this, not buildAssetURL.
export function appEntryURL(relative) {
    return typeof window !== 'undefined' && window.__SITREC_APP_BASE__
        ? new URL(relative, window.__SITREC_APP_BASE__).href : relative;
}
