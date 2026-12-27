// wt docker advertises its private loopback origin and starts its bridge in
// the linked checkout. HTTPS previews share an origin. Only the exact app
// page (including index.html and scene parameters) belongs to this pair.
export function worktreePreview(conn) {
    if (!/^http:\/\/localhost:[1-9]\d{0,4}$/.test(conn?.pairedOrigin)) return null;
    const match = /^\/Users\/[^/]+\/sitrec-agents\/([a-zA-Z0-9][\w.-]*(?:\/[\w-][\w.-]*)*)$/.exec(conn.cwd || "");
    if (!match || match[1].includes("..") || /^sitrec(?:\/|$)/i.test(match[1])) return null;
    return "https://local.metabunk.org/" + match[1] + "/";
}

export function matchesPair(conn, url) {
    if (!conn?.pairedOrigin) return false;
    let page;
    try { page = new URL(url); } catch { return false; }
    if (page.origin === conn.pairedOrigin) return true;
    const preview = worktreePreview(conn);
    if (!preview) return false;
    if (page.hostname === "127.0.0.1" && page.origin.replace("127.0.0.1", "localhost") === conn.pairedOrigin) return true;
    const path = page.origin + page.pathname;
    return path === preview || path === preview + "index.html" || path === preview.slice(0, -1);
}

export function visibleTo(conn, url) {
    // Unpaired host tools inventory all tabs. Preserve non-worktree bridges'
    // existing explicit-target behavior, including for the full sandbox.
    return !worktreePreview(conn) || matchesPair(conn, url);
}
