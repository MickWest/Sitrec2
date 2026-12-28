// The Performance Preset values (Sitrec > Settings > Performance Preset), and the Software
// preset that Sitrec uses on a page whose 3D views draw with a software renderer.
//
// This module imports only Globals and VideoAnalysisResolution, so that CNodeView3D,
// SettingsManager and CustomSupport can all import it without a circular import.

import {Globals, NodeMan} from "./Globals";
import {disposeLivePhotoMaterials} from "./scriptedVideo/ScriptPhotoView";
import {isNewCustomSitch} from "./StartupDefaults";
import {notifyVideoResolutionSettingsChanged, VIDEO_RESOLUTIONS} from "./VideoAnalysisResolution";

// Bulk knob set for the Performance Preset dropdown. Tuned for integrated GPUs
// and 16 GB hi-DPI laptops: render-scale shrinks the squared per-pixel work,
// reduced MSAA cuts the multisample resolve, and lower terrain detail/segments
// cut both CPU traversal and GPU vertex work. Lines retain their configured
// display width and smooth coverage at every preset, including without MSAA.
// Every preset sets every Performance Tweak (tests/PerformancePresets.test.js checks this).
//
// Software is for a computer that draws 3D graphics without a GPU. There, each draw call
// and each shaded pixel costs much, so it draws fewer, coarser terrain tiles (tileDetail) with
// fewer triangles, and no look-view atmosphere (sky gradient and haze, about 5 ms per frame).
// Measured in SwiftShader, two 3D views at a display pixel ratio of 2: about 25 renders/s,
// against about 10 with the old Potato render values (private/notes/SoftwareRenderingFrameCost.md).
//
// maxDetails 15 (Software, Minimal) is the maximum zoom of the standard elevation sources
// (AWS Terrarium 15, National Map 14), so elevations and AGL readouts from them do not change.
// It caps the zoom of the map images and the drawn mesh, and of a custom elevation source with a
// higher maximum zoom (docs/Terrain.md).
export const PERFORMANCE_PRESETS = {
    Quality:  { renderScale: 1,    msaaSamples: 4, fpsLimit: 60, tileSegments: 64, tileDetail: 1, atmosphere: true, startupStarsMain: true, maxDetails: 25, videoMaxSize: "1080P" },
    Balanced: { renderScale: 0.85, msaaSamples: 2, fpsLimit: 30, tileSegments: 32, tileDetail: 1, atmosphere: true, startupStarsMain: true, maxDetails: 20, videoMaxSize: "720P" },
    Fast:     { renderScale: 0.7,  msaaSamples: 0, fpsLimit: 30, tileSegments: 16, tileDetail: 1, atmosphere: true, startupStarsMain: true, maxDetails: 15, videoMaxSize: "480P" },
    Minimal:  { renderScale: 0.5,  msaaSamples: 0, fpsLimit: 30, tileSegments: 16, tileDetail: 1, atmosphere: true, startupStarsMain: false, maxDetails: 15, videoMaxSize: "360P" },
    Software: { renderScale: 0.35, msaaSamples: 0, fpsLimit: 30, tileSegments: 16, tileDetail: 0.35, atmosphere: false, startupStarsMain: false, maxDetails: 15, videoMaxSize: "360P" },
};

export const SOFTWARE_PRESET = "Software";
export const PERFORMANCE_PRESET_NAMES = [...Object.keys(PERFORMANCE_PRESETS), "Custom"];

// Presets that had another name. A saved old name loads as the new preset, with the new preset's
// values (sanitizeSettings in SettingsManager.js). The server accepts the old names, so that the
// browser can do this; sitrecServer/settings.php.
export const RENAMED_PERFORMANCE_PRESETS = {Potato: "Minimal"};

const PERFORMANCE_KEYS = ["performancePreset",
    ...new Set(Object.values(PERFORMANCE_PRESETS).flatMap(preset => Object.keys(preset)))];

// A preset sets only its own keys: Software leaves maxDetails as it is.
export function applyPerformancePreset(name) {
    const p = PERFORMANCE_PRESETS[name];
    if (!p) return; // "Custom" or unknown — leave settings alone
    Object.assign(Globals.settings, p);
    notifyVideoResolutionSettingsChanged();
}

// Push the current renderScale + msaaSamples into every CNodeView3D so changes
// take effect without reloading the page. The renderer keeps its WebGL context;
// only the offscreen render targets are recreated (cheap). A view that is still
// being built (skipView) reads the settings itself, later in its setup.
export function applyRenderPerformanceSettings({refreshTerrain = true, skipView = null} = {}) {
    NodeMan.iterate((id, node) => {
        if (node !== skipView && typeof node?.applyPerformanceSettings === "function") {
            node.applyPerformanceSettings();
        }
    });
    // Also refresh terrain so a tileSegments/maxDetails change in a preset
    // takes effect immediately rather than waiting for the next pan.
    if (!refreshTerrain) return;
    const terrainUI = NodeMan.get("terrainUI", false);
    if (terrainUI && typeof terrainUI.doRefresh === "function") {
        terrainUI.doRefresh();
    }
}

// Stars in New Sitch Main (startupStarsMain) is the main view's Stars and Planets in a new sitch
// (StartupDefaults.newSitchStarsMain). A change by the user, directly or through a preset, also
// sets it in the open sitch. The software downgrade sets it only in a new sitch, so that a saved
// sitch opens as it was saved. The main view's stars cost about 7 ms per frame in SwiftShader.
export function applyStarsInNewSitchMain({newSitchOnly = false} = {}) {
    if (newSitchOnly && !isNewCustomSitch()) return;
    NodeMan.get("NightSkyNode", false)?.setStarsMain?.(Globals.settings?.startupStarsMain !== false);
}

// The preset whose values the settings have, or "Custom".
export function presetNameFor(settings) {
    for (const [name, values] of Object.entries(PERFORMANCE_PRESETS)) {
        if (Object.entries(values).every(([key, value]) => settings[key] === value)) return name;
    }
    return "Custom";
}

// ---------------------------------------------------------------------------------------
// Software rendering. The page uses the Software values, for this page only. With the
// standard elevation sources, ground elevations and AGL readouts stay the same (maxDetails 15,
// above); the drawn ground, and so a point picked on it, is coarser. A setting that is already
// lower stays.

const SOFTWARE_RENDER_LIMITS = PERFORMANCE_PRESETS[SOFTWARE_PRESET];

// The lower of a current value and a limit. "None" (no video limit) is the largest size. For a
// switch (atmosphere), off costs less. For every other key, a smaller number costs less.
function lowerValue(key, current, limit) {
    if (key === "videoMaxSize") {
        return VIDEO_RESOLUTIONS.indexOf(limit) > VIDEO_RESOLUTIONS.indexOf(current) ? limit : current;
    }
    if (typeof limit === "boolean") return limit && current !== false;
    return typeof current === "number" && current <= limit ? current : limit;
}

let softwareDowngrade = null;   // {changes: [{key, from, to}], stored, applied}, once per page

// Lower the render settings on the first software renderer of the page. A regression run keeps
// its fixed settings. Returns the downgrade, or null when nothing changed.
export function lowerForSoftwareRenderer(skipView = null) {
    // An existing Software preset may already be at every numeric limit.
    // Apply the two session defaults independently of those limits. The
    // script manager may be created before or after the first 3D view.
    if (!Globals.softwareRendererDetected) {
        Globals.softwareRendererDetected = true;
        Globals.photorealisticMain = false;
        if (Globals.scriptedVideo) Globals.scriptedVideo.photorealistic = false;
        disposeLivePhotoMaterials(NodeMan);
    }
    if (softwareDowngrade || Globals.regression || !Globals.settings) return softwareDowngrade?.changes.length ? softwareDowngrade : null;
    const settings = Globals.settings;
    const stored = Object.fromEntries(PERFORMANCE_KEYS.map(key => [key, settings[key]]));
    const changes = [];
    for (const [key, limit] of Object.entries(SOFTWARE_RENDER_LIMITS)) {
        const to = lowerValue(key, settings[key], limit);
        if (to !== settings[key]) changes.push({key, from: settings[key], to});
    }
    softwareDowngrade = {changes, stored, applied: null};
    if (!changes.length) return null;

    for (const {key, to} of changes) settings[key] = to;
    settings.performancePreset = presetNameFor(settings);
    softwareDowngrade.applied = Object.fromEntries(PERFORMANCE_KEYS.map(key => [key, settings[key]]));
    notifyVideoResolutionSettingsChanged();
    // At startup there is no terrain yet, and its tiles read the new values when they are made.
    applyRenderPerformanceSettings({skipView});
    if (changes.some(c => c.key === "startupStarsMain")) applyStarsInNewSitchMain({newSitchOnly: true});
    console.log(`[WebGL] Software renderer: render settings lowered for this page (${
        changes.map(c => `${c.key} ${c.from} -> ${c.to}`).join(", ")}); saved settings not changed`);
    return softwareDowngrade;
}

// Backing pixels per CSS pixel of a 2D overlay canvas (labels, readouts, the night-sky and
// video overlays). With a software renderer the overlays are cleared, drawn and composited on
// the CPU every frame, and on a display with a pixel ratio of 2 they can cost more than the 3D
// passes. So Render Scale applies to them too: the display ratio times Render Scale, but never
// below one backing pixel per CSS pixel, so text stays as sharp as on a standard display.
export function overlayPixelRatio(displayRatio) {
    if (!softwareDowngrade) return displayRatio;
    const scale = Globals.settings?.renderScale ?? 1;
    return Math.min(displayRatio, Math.max(1, displayRatio * scale));
}

export function softwareRendererDowngrade() {
    return softwareDowngrade?.changes.length ? softwareDowngrade : null;
}

// The settings to save. While the lowered values are still in force, the saved settings keep
// the user's own values, so the downgrade never reaches stored or server settings (and so a
// computer with a GPU never gets it). When the user changes any performance setting, that is
// their choice, and the settings that they see are saved from then on.
export function settingsToStore(settings) {
    const d = softwareDowngrade;
    if (!d?.applied) return settings;
    if (PERFORMANCE_KEYS.every(key => settings[key] === d.applied[key])) return {...settings, ...d.stored};
    d.applied = null;
    return settings;
}

// For unit tests only.
export function resetSoftwareDowngradeForTests() {
    softwareDowngrade = null;
    Globals.softwareRendererDetected = false;
    Globals.photorealisticMain = true;
}
