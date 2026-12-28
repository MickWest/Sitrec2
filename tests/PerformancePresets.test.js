// The performance presets (src/PerformancePresets.js): every preset sets every Performance
// Tweak; on a software renderer the Software values go down and are never saved; and the
// pixel ratio of the 2D overlays.
import {Globals, setNodeMan, setSit} from "../src/Globals";
import {newSitchStarsMain} from "../src/StartupDefaults";
import {applyPerformancePreset, applyStarsInNewSitchMain, lowerForSoftwareRenderer, overlayPixelRatio, PERFORMANCE_PRESET_NAMES,
    PERFORMANCE_PRESETS, presetNameFor, resetSoftwareDowngradeForTests, settingsToStore,
    softwareRendererDowngrade} from "../src/PerformancePresets";
import {sanitizeSettings} from "../src/SettingsManager";

const SOFTWARE = PERFORMANCE_PRESETS.Software;

let views, terrainUI;
beforeEach(() => {
    resetSoftwareDowngradeForTests();
    Globals.regression = false;
    Globals.settings = {performancePreset: "Balanced", ...PERFORMANCE_PRESETS.Balanced, theme: "dark"};
    views = {mainView: {applyPerformanceSettings: jest.fn()}, lookView: {applyPerformanceSettings: jest.fn()}};
    terrainUI = {doRefresh: jest.fn()};
    setNodeMan({
        iterate: callback => Object.entries(views).forEach(([id, node]) => callback(id, node)),
        get: id => (id === "terrainUI" ? terrainUI : views[id]),
    });
    jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test("every preset sets every Performance Tweak", () => {
    const tweaks = Object.keys(PERFORMANCE_PRESETS.Balanced).sort();
    expect(tweaks).toEqual(["atmosphere", "fpsLimit", "maxDetails", "msaaSamples", "renderScale",
        "startupStarsMain", "tileDetail", "tileSegments", "videoMaxSize"]);
    for (const [name, preset] of Object.entries(PERFORMANCE_PRESETS)) {
        expect([name, Object.keys(preset).sort()]).toEqual([name, tweaks]);
    }
    // Each tweak is also a saved setting: the settings check keeps every preset's values.
    for (const preset of Object.values(PERFORMANCE_PRESETS)) {
        for (const key of tweaks) expect(sanitizeSettings({[key]: preset[key]})[key]).toBe(preset[key]);
    }
});

test("Max Details 15 is the maximum zoom of the standard elevation sources", () => {
    // AWS Terrarium 15, National Map 14 (config/config.js.example): Software and Minimal do
    // not change elevations or AGL readouts from them.
    expect(SOFTWARE.maxDetails).toBe(15);
    expect(PERFORMANCE_PRESETS.Minimal.maxDetails).toBe(15);
});

test("uses the Software values", () => {
    const downgrade = lowerForSoftwareRenderer(views.mainView);
    expect(Globals.settings).toMatchObject(SOFTWARE);
    expect(Globals.settings.performancePreset).toBe("Software");
    expect(downgrade.changes.map(c => c.key)).toEqual(
        ["renderScale", "msaaSamples", "tileSegments", "tileDetail", "atmosphere", "startupStarsMain", "maxDetails", "videoMaxSize"]);
    expect(Globals.settings.atmosphere).toBe(false);
    expect(softwareRendererDowngrade()).toBe(downgrade);
});

test("software detection disables live and scripted materials even at the lowest preset", () => {
    expect(Globals.photorealisticMain).toBe(true);
    expect(Globals.softwareRendererDetected).toBe(false);
    applyPerformancePreset("Software");
    // Selecting a preset alone does not identify a software renderer.
    expect(Globals.photorealisticMain).toBe(true);
    const release = views.mainView.disposePhotoMaterials = jest.fn();
    const releaseLook = views.lookView.disposePhotoMaterials = jest.fn();
    const previous = Globals.scriptedVideo;
    Globals.scriptedVideo = {photorealistic: true};
    try {
        expect(lowerForSoftwareRenderer(views.lookView)).toBeNull();
        expect(Globals.softwareRendererDetected).toBe(true);
        expect(Globals.photorealisticMain).toBe(false);
        expect(Globals.scriptedVideo.photorealistic).toBe(false);
        expect(release).toHaveBeenCalledTimes(1);
        expect(releaseLook).toHaveBeenCalledTimes(1);
        expect(Globals.settings).not.toHaveProperty("photorealisticMain");
        // A second view must not reset a subsequent manual choice.
        Globals.photorealisticMain = true;
        lowerForSoftwareRenderer(views.mainView);
        expect(Globals.photorealisticMain).toBe(true);
        expect(Globals.scriptedVideo.photorealistic).toBe(false);
        expect(release).toHaveBeenCalledTimes(1);
    } finally {
        Globals.scriptedVideo = previous;
    }
});

test("the first software context can arrive before settings and the script manager", () => {
    Globals.settings = undefined;
    expect(lowerForSoftwareRenderer()).toBeNull();
    expect(Globals.softwareRendererDetected).toBe(true);
    expect(Globals.photorealisticMain).toBe(false);
});

test("refreshes the other views and the terrain, not the view that is being built", () => {
    lowerForSoftwareRenderer(views.mainView);
    expect(views.mainView.applyPerformanceSettings).not.toHaveBeenCalled();
    expect(views.lookView.applyPerformanceSettings).toHaveBeenCalledTimes(1);
    expect(terrainUI.doRefresh).toHaveBeenCalledTimes(1);
});

test("never raises a setting that is already lower", () => {
    Object.assign(Globals.settings, {performancePreset: "Custom", ...PERFORMANCE_PRESETS.Minimal, fpsLimit: 20, maxDetails: 10});
    const downgrade = lowerForSoftwareRenderer();
    // The 20 fps and Max Details 10 stay; the rest goes to the Software values.
    expect(Globals.settings).toMatchObject({fpsLimit: 20, maxDetails: 10, renderScale: 0.35, tileDetail: 0.35,
        atmosphere: false});
    expect(Globals.settings.performancePreset).toBe("Custom");
    expect(downgrade.changes.map(c => c.key)).toEqual(["renderScale", "tileDetail", "atmosphere"]);
    expect(Globals.settings.startupStarsMain).toBe(false);
});

test("a video size with no limit goes down to 360P", () => {
    Globals.settings.videoMaxSize = "None";
    lowerForSoftwareRenderer();
    expect(Globals.settings.videoMaxSize).toBe("360P");
});

test("changes nothing when the settings are already as low, or in a regression run", () => {
    applyPerformancePreset("Software");
    Globals.settings.performancePreset = "Software";
    expect(lowerForSoftwareRenderer()).toBeNull();
    expect(softwareRendererDowngrade()).toBeNull();

    resetSoftwareDowngradeForTests();
    Object.assign(Globals.settings, {performancePreset: "Quality", ...PERFORMANCE_PRESETS.Quality});
    Globals.regression = true;
    expect(lowerForSoftwareRenderer()).toBeNull();
    expect(Globals.settings.renderScale).toBe(1);
});

test("lowers the settings only once per page", () => {
    expect(lowerForSoftwareRenderer()).not.toBeNull();
    // The user picks Quality; a second software view must not lower it again.
    Object.assign(Globals.settings, {performancePreset: "Quality", ...PERFORMANCE_PRESETS.Quality});
    lowerForSoftwareRenderer();
    expect(Globals.settings.renderScale).toBe(1);
});

test("the saved settings keep the user's own values while the lowered values are in force", () => {
    lowerForSoftwareRenderer();
    Globals.settings.theme = "light";   // another setting changes and is saved
    const stored = settingsToStore(Globals.settings);
    expect(stored).toMatchObject({performancePreset: "Balanced", ...PERFORMANCE_PRESETS.Balanced, theme: "light"});
    expect(Globals.settings.renderScale).toBe(0.35);    // the page still uses the lower value
});

test("after the user changes a performance setting, the settings that they see are saved", () => {
    lowerForSoftwareRenderer();
    Object.assign(Globals.settings, {performancePreset: "Quality", ...PERFORMANCE_PRESETS.Quality});
    expect(settingsToStore(Globals.settings)).toBe(Globals.settings);
    // It stays so, also if the values later match the lowered ones again.
    applyPerformancePreset("Software");
    Globals.settings.performancePreset = "Software";
    expect(settingsToStore(Globals.settings)).toBe(Globals.settings);
});

test("selecting a preset sets every tweak, and the preset is named by its values", () => {
    Object.assign(Globals.settings, {performancePreset: "Custom", ...PERFORMANCE_PRESETS.Quality, maxDetails: 7});
    applyPerformancePreset("Software");
    expect(Globals.settings).toMatchObject(SOFTWARE);
    expect(presetNameFor(Globals.settings)).toBe("Software");
    expect(presetNameFor(PERFORMANCE_PRESETS.Fast)).toBe("Fast");
    expect(presetNameFor({...PERFORMANCE_PRESETS.Fast, maxDetails: 20})).toBe("Custom");
});

test("a preset saved as Potato loads as Minimal, with the Minimal values", () => {
    // The old Potato values: 20 fps, Max Details 10.
    const saved = {performancePreset: "Potato", renderScale: 0.5, msaaSamples: 0, fpsLimit: 20, tileSegments: 16,
        maxDetails: 10, videoMaxSize: "360P", theme: "dark"};
    const loaded = sanitizeSettings(saved);
    expect(loaded).toMatchObject({performancePreset: "Minimal", ...PERFORMANCE_PRESETS.Minimal});
    expect(presetNameFor(loaded)).toBe("Minimal");
    // Other names are not renamed, and a name that is not a preset is dropped.
    expect(sanitizeSettings({performancePreset: "Fast", fpsLimit: 15})).toEqual({performancePreset: "Fast", fpsLimit: 15});
    expect(sanitizeSettings({performancePreset: "constructor"})).toEqual({});
});

test("the preset names and Tile Detail pass the settings check", () => {
    expect(PERFORMANCE_PRESET_NAMES).toEqual(["Quality", "Balanced", "Fast", "Minimal", "Software", "Custom"]);
    for (const name of PERFORMANCE_PRESET_NAMES) {
        expect(sanitizeSettings({performancePreset: name}).performancePreset).toBe(name);
    }
    expect(sanitizeSettings({tileDetail: 0.35}).tileDetail).toBe(0.35);
    expect(sanitizeSettings({tileDetail: 0.4}).tileDetail).toBe(0.35);
    expect(sanitizeSettings({tileDetail: 7}).tileDetail).toBe(1);
    expect(sanitizeSettings({tileDetail: "x"}).tileDetail).toBeUndefined();
    expect(sanitizeSettings({atmosphere: false}).atmosphere).toBe(false);
    expect(sanitizeSettings({atmosphere: "false"}).atmosphere).toBeUndefined();
});

describe("Stars in New Sitch Main", () => {
    let nightSky;
    beforeEach(() => {
        nightSky = {setStarsMain: jest.fn()};
        setNodeMan({
            iterate: callback => Object.entries(views).forEach(([id, node]) => callback(id, node)),
            get: id => (id === "NightSkyNode" ? nightSky : id === "terrainUI" ? terrainUI : views[id]),
        });
        setSit({name: "custom"});
        Globals.sitchEstablished = false;
    });
    afterEach(() => { Globals.sitchEstablished = false; });

    test("gives the main view's stars in a new custom sitch only", () => {
        Globals.settings.startupStarsMain = false;
        expect(newSitchStarsMain()).toBe(false);
        Globals.sitchEstablished = true;            // a saved or loaded sitch
        expect(newSitchStarsMain()).toBe(true);
        Globals.sitchEstablished = false;
        setSit({name: "gimbal"});
        expect(newSitchStarsMain()).toBe(true);
    });

    test("the software downgrade turns them off in a new sitch, not in a saved one", () => {
        lowerForSoftwareRenderer();
        expect(nightSky.setStarsMain).toHaveBeenCalledWith(false);

        resetSoftwareDowngradeForTests();
        nightSky.setStarsMain.mockClear();
        Object.assign(Globals.settings, {performancePreset: "Balanced", ...PERFORMANCE_PRESETS.Balanced});
        Globals.sitchEstablished = true;
        lowerForSoftwareRenderer();
        expect(Globals.settings.startupStarsMain).toBe(false);
        expect(nightSky.setStarsMain).not.toHaveBeenCalled();
    });

    test("a change by the user sets them in any open sitch", () => {
        Globals.sitchEstablished = true;
        Globals.settings.startupStarsMain = false;
        applyStarsInNewSitchMain();
        expect(nightSky.setStarsMain).toHaveBeenCalledWith(false);
    });
});

test("2D overlays follow Render Scale only on a software renderer, never under ratio 1", () => {
    Globals.settings.renderScale = 0.35;
    expect(overlayPixelRatio(2)).toBe(2);                  // no software renderer: unchanged
    lowerForSoftwareRenderer();
    expect(overlayPixelRatio(2)).toBe(1);                  // 2 x 0.35 = 0.7, held at 1
    expect(overlayPixelRatio(1)).toBe(1);
    Globals.settings.renderScale = 0.85;
    expect(overlayPixelRatio(2)).toBeCloseTo(1.7);
    Globals.settings.renderScale = 1;                      // Quality, or an image export
    expect(overlayPixelRatio(2)).toBe(2);
});
