// Resolve loose workers and vendor files against the selected immutable build.
// Preserve the existing relative URL in tests and non-browser entry points.
export function buildAssetURL(relative) {
    return typeof window !== 'undefined' && window.__SITREC_ASSET_BASE__
        ? new URL(relative, window.__SITREC_ASSET_BASE__).href : relative;
}

// Resolve a file that is not in a build's own asset tree against the channel-neutral
// application entry. A build's tree holds only tools/shf/ of tools/ (scripts/quickship.mjs,
// copyFrontend), so every other tools/ file needs this, not buildAssetURL.
export function appEntryURL(relative) {
    return typeof window !== 'undefined' && window.__SITREC_APP_BASE__
        ? new URL(relative, window.__SITREC_APP_BASE__).href : relative;
}
