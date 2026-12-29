const fs = require('fs');
const vm = require('vm');
const babel = require('@babel/core');

// Runs the real deserialize/finishDeserialization with the managers they touch stubbed.
// Importing the module itself would pull in three/addons, which Jest cannot load.
const source = fs.readFileSync(require.resolve('../src/CustomManagerSerialize.js'), 'utf8');
const code = babel.transformSync(source, {configFile: false, plugins: [() => ({visitor: {
    ImportDeclaration(p) { p.remove(); },
    ExportNamedDeclaration(p) { p.replaceWith(p.node.declaration); },
}})]}).code;

const {t} = require('../src/i18n');

function harness() {
    const settings = {chatModel: 'default-model', aiEffort: 'low', tileSegments: 64};
    const Globals = {loadGeneration: 1, settings, showLabelsMain: true, objectScale: 1};
    const mainView = {id: 'mainView'};
    const context = {
        console: {log: jest.fn(), warn: jest.fn(), error: jest.fn()},
        Globals, Sit: {}, par: {}, GlobalDateTimeNode: {timeSetSerial: 0},
        FileManager: {list: {}},
        restoreAdditionalVideos: require('../src/VideoSlots').restoreAdditionalVideos,
        manualPowerLayerID: require('../src/PowerObjectLinks').manualPowerLayerID,
        NodeFactory: {create: jest.fn()},
        NodeMan: {exists: () => false, get: () => undefined, list: {}, recalculateAllRootFirst: jest.fn()},
        TrackManager: {applyDisplayNames() {}},
        TimelineMarkers: {deserialize() {}},
        ViewMan: {restoreFullscreenFromMods: jest.fn(), orientMobileViews: jest.fn(),
            get: id => (id === 'mainView' ? mainView : undefined)},
        showViewMessage: jest.fn(),
        t,
        setSitchEstablished: jest.fn(),
        // the end of a load asks for the link rows of tracks and objects (TrackObjectLinks.js)
        scheduleTrackObjectLinksRefresh: jest.fn(),
        setRenderOne: jest.fn(),
        updateDocumentTitle() {}, refreshLabelsAfterLoading() {}, refreshLatLonGridVisibility() {},
        refreshTimeZoneBordersVisibility() {},
        restoreRefractionTool: async () => {},
        deserializeMotionAnalysis: jest.fn(async () => {}),
        loadTimeline: jest.fn(),
        deserializeLongExposure() {}, deserializeVideoFormatEffects() {},
        deserializeVideoQPGraph: async () => {}, deserializeVideoTonalGraph: async () => {},
        deserializePointTrackFrequencyGraph: async () => {}, deserializeVideoNoisePattern: async () => {},
        applyFlightLightweightGating() {},
        // the end of a load restores the standard menu layout (ViewingMenuLayout.js)
        guiMenus: {},
        applyViewingMenuLayout: jest.fn(),
        checkAndOfferTLERefresh: async () => {},
        // The real rule for which sitch shows an intro, and a stub for the box itself.
        templateIntroText: require('../src/SitchTemplateInstructions').templateIntroText,
        showTemplateIntro: jest.fn(),
        beginTemplateSession: require('../src/TemplateOptions').beginTemplateSession,
        templateOptions: require('../src/TemplateOptions').templateOptions,
        beginInitialCameraPosition: require('../src/InitialCameraPosition').beginInitialCameraPosition,
    };
    vm.createContext(context);
    vm.runInContext(code + ';globalThis.methods = serializeMethods;', context);
    const manager = {
        ...context.methods,
        refreshLookViewTracks() {}, applyTrackLimit() {}, markChapterBaseline() {},
        syncTracksInLook: jest.fn(),
        deserializeMods: jest.fn(async () => true),
    };
    return {manager, Globals, settings, context, mainView};
}

// deserialize() starts its chain without returning it; let that chain run out.
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('the scene loader passes saved parameter tracks and the editor view to the timeline', async () => {
    const {manager, context} = harness();
    const tracks = [{menu: 'effects', path: 'Rendering Effects/Defocus', keys: [[0, 1]], muted: true}];
    await manager.finishDeserialization({globals: {}, parameterTimeline: tracks, parameterTimelineView: 'dock'}, 1);
    expect(context.loadTimeline).toHaveBeenCalledWith(tracks, 'dock');
});

describe('restoring a saved sitch\'s globals', () => {
    test('a shared sitch cannot replace Globals.settings or lifecycle state', async () => {
        const {manager, Globals, settings} = harness();
        const proto = Object.getPrototypeOf(Globals);
        const hostile = JSON.parse(`{
            "settings": {"chatModel": "costly-model", "aiEffort": "max"},
            "env": {"SITREC_SERVER": "https://evil.example/"},
            "loadGeneration": 99,
            "__proto__": {"polluted": true},
            "showLabelsMain": false
        }`);
        await manager.finishDeserialization({globals: hostile}, 1);
        expect(Globals.settings).toBe(settings);
        expect(settings).toEqual({chatModel: 'default-model', aiEffort: 'low', tileSegments: 64});
        expect(Globals.env).toBeUndefined();
        expect(Globals.restoredLoadGeneration).toBe(1);
        expect(Object.getPrototypeOf(Globals)).toBe(proto);
        // The genuine display toggle in the same block still restores.
        expect(Globals.showLabelsMain).toBe(false);
    });

    test('a value of the wrong type is ignored', async () => {
        const {manager, Globals} = harness();
        await manager.finishDeserialization({globals: {
            showLabelsMain: 'false', objectScale: 'huge', objectScaleMain: 7.5,
        }}, 1);
        expect(Globals.showLabelsMain).toBe(true);
        expect(Globals.objectScale).toBe(1);
        expect(Globals.objectScaleMain).toBe(7.5);
    });

    test('a save from before per-view Show Tracks still sets the Look gate', async () => {
        const {manager, Globals} = harness();
        await manager.finishDeserialization({globals: {showTracks: false}}, 1);
        expect(Globals.showTracks).toBe(false);
        expect(Globals.showTracksLook).toBe(false);
    });

    test('a save with the retired All Tracks in Look on turns on each track\'s own flag', async () => {
        const {manager, Globals} = harness();
        await manager.finishDeserialization({globals: {showAllTracksInLook: true}}, 1);
        expect(manager.syncTracksInLook).toHaveBeenCalledWith(true);
        expect(Globals.showAllTracksInLook).toBeUndefined();
    });

    test('a save with the retired All Tracks in Look off changes nothing', async () => {
        const {manager} = harness();
        await manager.finishDeserialization({globals: {showAllTracksInLook: false}}, 1);
        expect(manager.syncTracksInLook).not.toHaveBeenCalled();
    });

    describe('the intro of a template, at the end of the load', () => {
        const NOTES = 'Source notes\n##intro\nDrop a video here.\n##tips\nMore.';
        const withNotes = (context) => { context.NodeMan.get = id => (id === 'notesView' ? {notesText: NOTES} : undefined); };

        test('a sitch that opened from a template shows the intro section of its Notes', async () => {
            const {manager, context} = harness();
            withNotes(context);
            context.Sit.templateSource = {name: 'Video Viewer', userID: 1};

            await manager.finishDeserialization({}, 1);

            expect(context.showTemplateIntro).toHaveBeenCalledWith('Drop a video here.');
        });

        test('the same Notes in a sitch that did not open from a template show no intro', async () => {
            const {manager, context} = harness();
            withNotes(context);

            await manager.finishDeserialization({}, 1);

            // showTemplateIntro("") makes no box, and removes one that is left from before.
            expect(context.showTemplateIntro).toHaveBeenCalledWith('');
        });

        test('a load that a newer load replaced shows no intro', async () => {
            const {manager, context, Globals} = harness();
            withNotes(context);
            context.Sit.templateSource = {name: 'Video Viewer', userID: 1};
            context.restoreRefractionTool = async () => { Globals.loadGeneration = 2; };

            await manager.finishDeserialization({}, 1);

            expect(context.showTemplateIntro).not.toHaveBeenCalled();
        });
    });

    test('every global the save writes is one the load restores', () => {
        const {context} = harness();
        vm.runInContext('globalThis.restorable = RESTORABLE_GLOBALS;', context);
        const saved = source.match(/const globalsNeeded = \[([\s\S]*?)\]/)[1];
        const names = [...saved.matchAll(/^\s*"(\w+)"/gm)].map(m => m[1]);
        expect(names.length).toBeGreaterThan(10);
        expect(Object.keys(context.restorable).sort()).toEqual(names.sort());
    });
});

describe('initial look-camera placement after loading', () => {
    test.each([
        ['a new custom scene', {isCustom: true}, {}, true],
        ['a saved scene', {isCustom: true}, {mods: {}}, false],
        ['a fresh template', {isCustom: true, templateSource: {name: 'Star Tracker'}}, {mods: {}}, true],
        ['a template that keeps its location', {isCustom: true, templateSource: {name: 'Star Tracker'},
            templateOptions: {keepLocation: true}}, {mods: {}}, false],
        ['a built-in scene', {}, {}, false],
    ])('%s has the correct text-location behavior', async (_name, sitch, data, allowed) => {
        const {manager, context} = harness();
        const position = {_LLA: [34, -118, 6], agl: true};
        Object.assign(context.Sit, sitch);
        context.NodeMan.get = id => id === 'fixedCameraPosition' ? position : undefined;
        await manager.finishDeserialization(data, 1);
        if (sitch.isCustom) {
            expect(context.ViewMan.orientMobileViews).toHaveBeenCalledWith(true);
            expect(context.ViewMan.restoreFullscreenFromMods.mock.invocationCallOrder[0])
                .toBeLessThan(context.ViewMan.orientMobileViews.mock.invocationCallOrder[0]);
        } else {
            expect(context.ViewMan.orientMobileViews).not.toHaveBeenCalled();
        }
        const {canPlaceInitialCamera} = require('../src/InitialCameraPosition');
        expect(canPlaceInitialCamera(position, 'fixedCamera')).toBe(allowed);
    });
});

test('restore creates the layer for hand-linked poles before applying its saved connections', async () => {
    const {manager,context} = harness();
    const id = context.manualPowerLayerID;
    manager.deserialize({mods: {[id]: {wireEdits: {}}}});
    await settle();
    expect(context.NodeFactory.create).toHaveBeenCalledWith('PowerNetwork', {id});
    expect(context.NodeFactory.create.mock.invocationCallOrder[0]).toBeLessThan(manager.deserializeMods.mock.invocationCallOrder[0]);
});

describe('a failure late in a sitch restore', () => {
    const openCVFailure = context => context.deserializeMotionAnalysis.mockImplementation(async () => {
        throw new Error('OpenCV load timed out');
    });

    test.each([
        ['with mods', {mods: {}, motionAnalysis: {}}],
        ['without mods', {motionAnalysis: {}}],
    ])('does not leave the app stuck mid-load (%s)', async (label, sitchData) => {
        const {manager, Globals, context} = harness();
        openCVFailure(context);
        manager.deserialize(sitchData);
        await settle();
        expect(context.console.error).toHaveBeenCalledWith(
            'Deserialization did not complete cleanly:', expect.objectContaining({message: 'OpenCV load timed out'}));
        expect(Globals.deserializing).toBe(false);
        // Edits recalculate again, and the graph caught up with what did load.
        expect(Globals.dontRecalculate).toBe(false);
        expect(context.NodeMan.recalculateAllRootFirst).toHaveBeenCalled();
        expect(context.setRenderOne).toHaveBeenCalledWith(3);
    });

    test('only a sitch with mods is marked established', async () => {
        const withMods = harness();
        withMods.manager.deserialize({mods: {}});
        const without = harness();
        without.manager.deserialize({});
        await settle();
        expect(withMods.context.setSitchEstablished).toHaveBeenCalledWith(true);
        expect(without.context.setSitchEstablished).not.toHaveBeenCalled();
        // Both still finish normally.
        expect(withMods.Globals.deserializing).toBe(false);
        expect(without.Globals.deserializing).toBe(false);
    });

    test('a failure in a load that a newer one replaced leaves the new load alone', async () => {
        const {manager, Globals, context} = harness();
        context.deserializeMotionAnalysis.mockImplementation(async () => {
            // A newer sitch load starts while this one waits on OpenCV.
            Globals.loadGeneration++;
            Globals.deserializing = true;
            Globals.dontRecalculate = true;
            throw new Error('OpenCV load timed out');
        });
        manager.deserialize({mods: {}, motionAnalysis: {}});
        await settle();
        expect(context.console.error).toHaveBeenCalled();
        expect(Globals.deserializing).toBe(true);
        expect(Globals.dontRecalculate).toBe(true);
        expect(context.NodeMan.recalculateAllRootFirst).not.toHaveBeenCalled();
        // The newer sitch is the one on screen, so nothing is said about this one.
        expect(context.showViewMessage).not.toHaveBeenCalled();
    });

    // The partly restored sitch is interactive and not marked dirty, so without a notice a
    // save writes the skipped parts out of it. The notice must not block: no dialog, no click.
    test.each([
        ['finishDeserialization', context => openCVFailure(context)],
        ['deserializeMods', (context, manager) => manager.deserializeMods.mockRejectedValue(new Error('bad mod'))],
    ])('a failure in %s says once, over the main view, that the sitch did not fully load', async (_, fail) => {
        const {manager, context, mainView} = harness();
        fail(context, manager);
        manager.deserialize({mods: {}, motionAnalysis: {}});
        await settle();
        expect(context.console.error).toHaveBeenCalledWith('Deserialization did not complete cleanly:', expect.any(Error));
        expect(context.showViewMessage).toHaveBeenCalledTimes(1);
        expect(context.showViewMessage).toHaveBeenCalledWith(mainView,
            'This sitch did not fully load. Saving it now may lose parts of it.', expect.any(Object));
    });

    test('a sitch that loads completely shows no notice', async () => {
        const {manager, Globals, context} = harness();
        manager.deserialize({mods: {}, motionAnalysis: {}});
        await settle();
        expect(Globals.deserializing).toBe(false);
        expect(context.console.error).not.toHaveBeenCalled();
        expect(context.showViewMessage).not.toHaveBeenCalled();
    });
});
