// The public standalone tools under tools/, listed once for the Sitrec > Extra Tools menu
// (built in src/index.js). Labels and tooltips are menus.main.extraTools.tools.<key> in
// src/i18n/en.js.
//
// A tool is public when it has a card on the Tools index page, tools/index.html. When you
// add or remove a card there, add or remove its entry here too. tests/extraTools.test.js
// compares this list with that page, so the two cannot drift apart unnoticed.
//
// `path` is relative to tools/ and names the page itself, never a bare directory, so a
// link does not depend on the server's directory index.
//
// Beta previews need their own SHF and an explicit filename on the static server.
// Shipped uses the standalone PWA so its bookmarks, updates and offline cache are shared.
export const SHF_TOOL = {key: "shf", path: "shf/index.html", perBuild: true};

export function extraToolURL(tool, appBase, assetBase, channel) {
    if (tool.perBuild && channel === "beta") return assetBase + "tools/" + tool.path;
    if (tool.key === "shf" && channel === "shipped" && appBase !== assetBase) return appBase + "tools/shf/";
    // A local or portable copy may have no directory index.
    return appBase + "tools/" + tool.path;
}

export const EXTRA_TOOLS = [
    {key: "losViewer", path: "los-viewer.html"},
    {key: "flowGen", path: "flowgen.html"},
    {key: "px4Viewer", path: "px4-viewer.html"},
    {key: "irBalloon", path: "IRBalloon/index.html"},
    {key: "compass", path: "compass/index.html"},
    SHF_TOOL,
    {key: "psfStudio", path: "psf/index.html"},
    {key: "aircraftDesigner", path: "vehicles/index.html"},
    {key: "xmlWindAnalyzer", path: "xml-wind/index.html"},
    {key: "benchmark", path: "benchmark.html"},
];
