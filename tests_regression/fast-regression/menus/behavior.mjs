// Runs in the page on a fresh custom scene. Check the consumers of each
// setting so a working input with a disconnected callback fails the test.
export async function behavior(h) {
    const {NodeMan, Sit, Globals, CustomManager} = window;
    const node = id => NodeMan.get(id);
    const time = name => h.get('time', name);
    const light = name => h.get('lighting', name);
    const wind = name => h.get('physics', 'Wind', name);
    const near = (actual, expected, what, epsilon = 1e-6) =>
        h.assert(Math.abs(actual - expected) <= epsilon, what + ': expected ' + expected + ', got ' + actual);

    await h.test('time-seek-both-ways', async () => {
        const frame = time('Frame in Video'), seconds = time('Time (sec)');
        const start = frame.getValue(), clock = node('dateTimeStart');
        const stamp = clock.dateStart.getTime();
        const restored = clock.frameToMS(start);
        try {
            h.set(frame, 47);
            near(seconds.getValue(), 47 / Sit.fps, 'Video time after seeking by frame');
            await h.until(() => clock.dateNow.getTime() === stamp + Math.round(47000 * (Sit.simSpeed ?? 1) / Sit.fps),
                'Rendered clock did not seek to frame 47');
            h.set(seconds, 3);
            h.assert(frame.getValue() === Math.round(3 * Sit.fps), 'Seeking by time chose the wrong frame');
            h.assert(time('Paused').getValue(), 'Seeking must pause playback');
            await h.until(() => clock.dateNow.getTime() === clock.frameToMS(Math.round(3 * Sit.fps)),
                'Rendered clock did not follow the time seek');
        } finally {
            h.set(frame, start);
            // Two animation callbacks can both precede the next Sitrec render.
            await h.until(() => clock.dateNow.getTime() === restored && Date.parse(Sit.nowTime) === restored,
                'Clock did not return to the initial frame');
            near(clock.dateStart.getTime(), stamp, 'Seek changed frame zero');
        }
    });

    await h.test('time-zone-preserves-instant', async () => {
        const zone = time('Time Zone'), use = time('Use Time Zone in UI');
        const oldZone = zone.getValue(), wasLocal = use.getValue();
        const instant = node('dateTimeStart').dateNow.getTime();
        try {
            h.set(use, true);
            for (const [name, hours] of [['HST UTC-10', -10], ['NT UTC-11', -11]]) {
                h.set(zone, name);
                const local = new Date(instant + hours * 3600000);
                near(time('Hour').getValue(), local.getUTCHours(), 'Local hour');
                near(time('Day').getValue(), local.getUTCDate(), 'Local date');
                near(Date.parse(Sit.nowTime), instant, 'Zone changed the saved instant');
            }
            h.set(use, false);
            near(time('Hour').getValue(), new Date(instant).getUTCHours(), 'UTC hour');
        } finally {
            h.set(zone, oldZone);
            h.set(use, wasLocal);
        }
    });

    await h.test('time-clock-fields', async () => {
        const clock = node('dateTimeStart');
        for (const [name, scale, modulus] of [['Minute', 60000, 60], ['Second', 1000, 60], ['ms', 1, 1000]]) {
            const field = time(name), old = field.getValue(), next = (old + 7) % modulus;
            const start = clock.dateStart.getTime(), now = clock.dateNow.getTime();
            try {
                h.set(field, next);
                near(Date.parse(Sit.nowTime), now + (next - old) * scale, name + ' playhead');
                near(clock.frameToMS(0), start + (next - old) * scale, name + ' frame zero');
            } finally {
                h.set(field, old);
            }
            near(clock.dateStart.getTime(), start, name + ' restore');
        }
    });

    await h.test('time-speed-and-wind', async () => {
        const control = time('Simulation Speed'), old = control.getValue();
        const clock = node('dateTimeStart'), cameraWind = node('localWind');
        const instant = clock.dateNow.getTime(), speed = old * 2;
        const delta = cameraWind.getValue(0).length();
        h.assert(delta > 0, 'Fixture requires nonzero camera wind');
        try {
            h.set(control, speed);
            near(clock.frameToMS(60) - clock.frameToMS(0), Math.round(60000 * speed / Sit.fps), 'Elapsed simulated time');
            near(clock.dateNow.getTime(), instant, 'Simulation speed moved the playhead clock');
            near(cameraWind.getValue(0).length(), delta * 2, 'Wind displacement per frame');
        } finally {
            h.set(control, old);
        }
    });

    await h.test('time-frame-count', async () => {
        const frames = time('Sitch Frames'), out = time('Out Frame [O]');
        const old = frames.getValue(), duration = time('Sitch Duration').getValue();
        h.assert(out.getValue() === old - 1, 'Fixture should end at its last frame');
        // The endpoints update during typing. The seek control is recreated only
        // when a focused input loses focus. Let the menu finish opening first.
        const input = h.reveal(frames);
        input.scrollIntoView({block: 'nearest'});
        await h.frames();
        input.focus({preventScroll: true});
        h.assert(document.activeElement === input, 'Sitch Frames could not receive focus');
        try {
            h.set(frames, old + 60);
            h.assert(document.activeElement !== input && !frames._changed, 'Frame count edit never committed on blur');
            near(out.getValue(), old + 59, 'Out point should follow a longer timeline');
            h.assert(time('Sitch Duration').getValue() !== duration, 'Duration did not follow the frame count');
            near(time('Frame in Video')._max, old + 59, 'Seek range still uses old length');
        } finally {
            h.set(frames, old);
        }
        near(out.getValue(), old - 1, 'Out point after restoring length');
        near(time('Frame in Video')._max, old - 1, 'Seek range after restoring length');
        h.assert(time('Sitch Duration').getValue() === duration, 'Original duration was lost');
    });

    await h.test('physics-flight-turn', async () => {
        const rate = h.get('physics', 'Simple Flight Sim', 'Turn Rate');
        const turn = h.get('physics', 'Simple Flight Sim', 'Total Turn');
        const old = rate.getValue(), duration = (Sit.frames - 1) * (Sit.simSpeed ?? 1) / Sit.fps;
        try {
            h.set(rate, 2);
            near(turn.getValue(), duration * 2, 'Integrated heading change');
            h.set(turn, -45);
            near(rate.getValue(), -45 / duration, 'Turn rate from total left turn');
        } finally {
            h.set(rate, old);
        }
    });

    await h.test('physics-units-and-wind', async () => {
        const units = h.get('physics', 'Units'), old = units.object.units;
        const knots = wind('Wind in Knots'), initialKnots = knots.getValue();
        const camera = node('localWind'), physical = camera.knots;
        const speed = h.find('physics', c => c.object === camera && c.property === 'speedInUnit');
        try {
            h.set(knots, false);
            for (const [key, metres, label, factor] of [
                ['metric', 1000, 'km/h', 1.852], ['imperial', 1609.344, 'mph', 1852 / 1609.344],
                ['feet', 0.3048, 'kt', 1], ['nautical', 1852, 'kt', 1],
            ]) {
                h.set(units, key);
                near(units.object.big2M, metres, key + ' distance factor');
                near(speed.getValue(), physical * factor, key + ' wind speed');
                h.assert(speed._name.endsWith('(' + label + ')'), key + ' wind label is ' + speed._name);
                near(camera.knots, physical, 'Changing display units altered physical speed');
            }
            h.set(units, 'metric');
            h.set(knots, true);
            near(speed.getValue(), physical, 'Wind unit override');
            h.assert(speed._name.endsWith('(kt)'), 'Camera wind did not switch to knots');
            near(units.object.small2M, 1, 'Wind override changed altitude units');
        } finally {
            h.set(knots, initialKnots);
            h.set(units, old);
        }
    });

    await h.test('physics-link-winds', async () => {
        const link = wind('Link Target Wind to Camera');
        const local = node('localWind'), target = node('targetWind');
        const position = node('mainCamera').camera.position.clone();
        const original = target.getValueFrame(0, position);
        const camera = local.getValueFrame(0, position);
        h.assert(!link.getValue() && original.distanceTo(camera) > 0, 'Fixture requires distinct, unlinked winds');
        try {
            h.click(link);
            near(target.getValueFrame(0, position).distanceTo(camera), 0, 'Target did not follow camera wind');
        } finally {
            h.set(link, false);
        }
        near(target.getValueFrame(0, position).distanceTo(original), 0, 'Unlink lost the target wind');
    });

    await h.test('lighting-ambient-only', async () => {
        const ambient = light('Ambient Only'), sun = node('theSun');
        const intensity = light('Sun Intensity').getValue();
        h.assert(!ambient.getValue() && intensity > 0, 'Fixture requires direct light');
        try {
            h.click(ambient);
            near(sun.sunIntensity, 0, 'Sun still receives direct intensity');
            h.assert(sun.ambientOnly, 'Sun node missed ambient-only mode');
            near(light('Sun Intensity').getValue(), intensity, 'Ambient-only erased the sun setting');
        } finally {
            h.set(ambient, false);
        }
        near(sun.sunIntensity, intensity, 'Direct light after restoring ambient-only');
    });

    await h.test('lighting-adjustments', async () => {
        const preset = light('Lighting Preset'), sun = node('theSun');
        h.assert(preset.getValue() === 'Default', 'Expected fresh scene lighting');
        try {
            for (const [name, value, read] of [
                ['Ambient Intensity', 0.21, () => sun.ambientIntensity],
                ['IR Ambient Intensity', 0.37, () => Globals.IRAmbientLight.intensity / Math.PI],
                ['Sun Intensity', 1.23, () => sun.sunIntensity],
                ['Sun Scattering', 0.43, () => sun.sunScattering],
                ['Sun Boost (HDR)', 3, () => sun.sunBoost],
            ]) {
                h.set(light(name), value);
                near(read(), value, name + ' at light source');
                h.assert(preset.getValue() === 'Custom', name + ' left a misleading preset');
            }
        } finally {
            h.set(preset, 'Default');
        }
        near(sun.sunIntensity, light('Sun Intensity').initialValue, 'Preset did not restore direct light');
    });

    await h.test('lighting-daylight-sky', async () => {
        const sky = light('Daylight Sky'), before = sky.getValue();
        try {
            h.click(sky);
            h.assert(node('theSun').atmosphere === !before, 'Atmosphere flag did not reach sunlight');
        } finally {
            h.set(sky, before);
        }
    });

    for (const [name, id] of [['Main', 'mainCamera'], ['Look', 'lookCamera']]) {
        await h.test('projection-' + id, async () => {
            const ortho = h.get('camera', 'Camera Tweaks', name + ' View Orthographic');
            const matrix = () => node(id).camera.projectionMatrix.elements;
            near(matrix()[11], -1, name + ' camera should start in perspective');
            try {
                h.click(ortho);
                near(matrix()[11], 0, 'Parallel rays');
                near(matrix()[15], 1, 'Orthographic homogeneous coordinate');
            } finally {
                h.set(ortho, false);
            }
            near(matrix()[11], -1, 'Perspective after switching back');
        });
    }

    await h.test('camera-main-near-plane', async () => {
        const nearPlane = h.get('camera', 'Camera Tweaks', 'Main Near Plane (m)');
        const camera = node('mainCamera').camera, old = camera.near;
        const next = old === 17 ? 7 : 17;
        try {
            h.set(nearPlane, next);
            near(camera.near, next, 'Camera near plane');
            const e = camera.projectionMatrix.elements;
            near((-next * e[10] + e[14]) / next, -1, 'Near-plane clip depth');
        } finally {
            h.set(nearPlane, old);
        }
    });

    await h.test('effects-look-shader-inputs', async () => {
        const effect = name => h.get('effects', 'Rendering Effects', name);
        const master = effect('Rendering Effects'), enabled = master.getValue();
        const view = node('lookView');
        const levels = view.effectPasses.find(p => p.effectName === 'Levels');
        const fields = [
            ['TV In Black', 'inputBlack', 0.12], ['TV In White', 'inputWhite', 0.86],
            ['TV Gamma', 'gamma', 1.4], ['Tv Out Black', 'outputBlack', 0.08], ['Tv Out White', 'outputWhite', 0.93],
        ].map(([name, key, next]) => ({control: effect(name), key, next, old: effect(name).getValue()}));
        const uniform = key => levels.pass.material.uniforms[key].value;
        try {
            h.set(master, true);
            for (const {control, next} of fields) h.set(control, next);
            await h.until(() => Math.abs(uniform('gamma') - 1.4) < 1e-6, 'Look renderer did not consume TV Gamma');
            for (const {key, next} of fields) near(uniform(key), next, 'Levels shader ' + key);
        } finally {
            for (const {control, old} of fields) h.set(control, old);
            h.set(master, enabled);
        }
    });

    await h.test('settings-theme', async () => {
        const theme = h.get('main', 'Settings', 'Display Settings', 'Theme');
        const original = theme.getValue(), saver = CustomManager.settingsSaver;
        const views = [];
        NodeMan.iterate((id, view) => { if (view.themeable) views.push(view); });
        // Stop only at the persistence boundary, keeping the settings callbacks live.
        const save = saver.save;
        let lastSaved;
        saver.save = async immediate => { if (immediate) lastSaved = Globals.settings.theme; };
        try {
            for (const choice of ['light', 'dark', '']) {
                h.set(theme, choice);
                h.assert(document.documentElement.dataset.theme === (choice || 'dark'), 'Menu theme did not change');
                h.assert(views.length && views.every(v => v.dark === (choice ? choice === 'dark' : v.nativeDark)),
                    'Themed views disagree with the menu choice');
                h.assert(lastSaved === choice, 'Theme change did not request saving the selected preference');
            }
        } finally {
            try { h.set(theme, original); } finally { saver.save = save; }
        }
    });

    await h.test('help-keyboard-overlay', async () => {
        const shortcuts = h.get('help', '[K]eyboard Shortcuts');
        const overlay = document.getElementById('infoDiv');
        h.assert(overlay && !shortcuts.getValue(), 'Expected shortcuts off at startup');
        try {
            h.click(shortcuts);
            await h.until(() => overlay.textContent.includes('Play/Pause'), 'Missing playback shortcut');
            h.assert(getComputedStyle(overlay).display !== 'none', 'Shortcut overlay still hidden');
        } finally {
            h.set(shortcuts, false);
        }
        h.assert(getComputedStyle(overlay).display === 'none', 'Shortcut overlay remained visible');
    });

    await h.test('help-gesture-dialog', async () => {
        const title = 'Mouse, touch and pen controls';
        h.click(h.get('help', title));
        const dialog = document.querySelector('dialog[open][aria-label="' + title + '"]');
        h.assert(dialog, 'Gesture help did not open');
        try {
            const camera = [...dialog.querySelectorAll('summary')].find(el => el.textContent === '3D camera');
            h.assert(camera, 'No camera help');
            camera.click();
            const section = camera.closest('details');
            h.assert(section.open && [...section.querySelectorAll('tr')].some(row =>
                row.querySelector('th').textContent === 'Shift-wheel' && /field of view/i.test(row.textContent)),
            'Field of view gesture missing');
            dialog.querySelector('button').click();
            await h.until(() => !dialog.isConnected, 'Close did not remove the gesture dialog');
        } finally {
            if (dialog.open) dialog.close();
        }
    });

    await h.test('help-tool-search', async () => {
        const {help, lighting} = window.guiMenus;
        help.open();
        const input = help.domElement.querySelector('[role=combobox][aria-controls="sitrec-tool-results"]');
        h.assert(input, 'Help search is missing');
        const results = document.getElementById(input.getAttribute('aria-controls'));
        const type = value => {
            input.value = value;
            input.dispatchEvent(new Event('input', {bubbles: true}));
        };
        const key = key => input.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
        try {
            input.focus();
            type('Ambient Only');
            const first = results.querySelector('[role=option]');
            h.assert(first?.textContent.includes('Ambient Only'), 'Missing exact tool result');
            key('ArrowDown');
            h.assert(input.getAttribute('aria-activedescendant') === first.id, 'Selection did not follow Down');
            key('Enter');
            h.assert(!lighting._closed && help._closed, 'Tool search did not open Lighting');
            help.open();
            h.assert(input.value === 'Ambient Only' && first.isConnected, 'Search result lost on return');
            type('');
            h.assert(!results.children.length && input.getAttribute('aria-expanded') === 'false', 'Results did not clear');
        } finally {
            input.blur();
            help.close();
            lighting.close();
        }
    });

    await h.test('help-doc-search', async () => {
        const search = h.get('help', 'Documentation', 'Search Documentation');
        // Supply a tiny deterministic index. Exercise the real search, result
        // highlighting and link builder without opening a page or fetching docs.
        const index = {
            version: 1,
            documents: [{file: 'docs/FrequencyAnalysis', title: 'Frequency Analysis'}],
            sections: [{document: 0, heading: 'Small objects', anchor: 'small-objects', text: 'Wings flapping'}],
            postings: {frequency: [0], wings: [0], flapping: [0]},
        };
        const original = window.fetch;
        let requested;
        window.fetch = async url => {
            requested = new URL(url, location.href).pathname;
            return Response.json(index);
        };
        try { h.click(search); } finally { window.fetch = original; }
        const dialog = document.querySelector('dialog.documentation-search[open]');
        h.assert(dialog, 'No documentation search dialog');
        try {
            h.assert(requested?.endsWith('/docs/search-index.json'), 'Unexpected index URL');
            const input = dialog.querySelector('input');
            h.assert(document.activeElement === input, 'Search did not take keyboard focus');
            input.value = 'wings';
            input.dispatchEvent(new Event('input', {bubbles: true}));
            const link = await h.until(() => dialog.querySelector('li a'), 'No matching section');
            h.assert(/\/docs\/FrequencyAnalysis\.(html|md)#small-objects$/.test(link.href), 'Wrong section URL');
            h.assert(dialog.querySelector('li p mark')?.textContent === 'Wings', 'No match highlight');
            dialog.querySelector('button').click();
            await h.until(() => !dialog.isConnected, 'Search dialog remained open');
        } finally {
            if (dialog.open) dialog.close();
        }
    });

    // Exercise the actual button callbacks. Keep the expected mappings independent
    // of the app's registry. A swapped destination must fail even when both exist.
    const links = {
        "Start Here": {
            "Getting Started": "docs/CustomSitchTool",
            "What's New": "docs/WhatsNew",
            "About Sitrec": "README",
            "User Interface Basics": "docs/UserInterface",
            "Time, Frames and Syncing": "docs/TimeAndSync",
            "The AI Assistant": "docs/AIAssistant",
            "Keyboard Shortcuts": "docs/KeyboardShortcuts",
            "Glossary": "docs/Glossary"
        },
        "Data and Tracks": {
            "Tracks and Data Sources": "docs/Tracks",
            "Where to Get Flight Data": "docs/KMLDataSources",
            "Recorded Fireballs": "docs/RecordedFireballs",
            "Sitch Chapters": "docs/SitchChapters",
            "Saving and Loading Sitches": "docs/SavingAndLoading",
            "Objects and 3D Models (Planes)": "docs/CustomModels",
            "Moving Objects": "docs/MovingObjects",
            "Reference Objects": "docs/ObjectReferences",
            "Adding Objects and Tracks": "docs/SceneObjects",
            "Spotlights": "docs/Spotlights"
        },
        "The World": {
            "Camera and Target Menus": "docs/CameraAndTarget",
            "Cockpit and Passenger Views": "docs/AircraftViews",
            "GIS, Geodesy and Altitude": "docs/GIS",
            "Terrain and Elevation": "docs/Terrain",
            "Atmospheric Refraction": "docs/Refraction",
            "Wind": "docs/Wind",
            "Historic Skies": "docs/HistoricSkies",
            "Lighting Menu": "docs/Lighting",
            "Celestial Display": "docs/Celestial",
            "Lunar Eclipses": "docs/LunarEclipse",
            "Haze and Aerial Perspective": "docs/AtmosphericAerialPerspective",
            "Clouds (Volumetric Layers)": "docs/Clouds"
        },
        "Video Tools": {
            "Loading and Adjusting Video": "docs/LoadingVideo",
            "Rendering and Exporting Video": "docs/Video",
            "Masking Out Part of the Video": "docs/Masking",
            "Star Tracker": "docs/StarTracker",
            "Point Tracking and Stabilization": "docs/PointTrack",
            "Frequency Analysis": "docs/FrequencyAnalysis",
            "Motion Analysis": "docs/MotionAnalysis",
            "Long Exposure/Stacking": "docs/LongExposure",
            "Video Tonal Range Graph": "docs/VideoTonalRange",
            "Video QP Graph": "docs/VideoQPGraph",
            "Video Noise Pattern Detection": "docs/VideoNoisePattern",
            "MQ9 Tracking Simulation": "docs/MQ9TrackingSimulation",
            "Lens Ghosts and Reflections": "docs/LensGhost"
        },
        "Analysis": {
            "Traverse Analysis: the Ideas First": "docs/TraverseConcepts",
            "Ground Track (Points on the Ground)": "docs/GroundTrack",
            "Traverse Methods": "docs/TraverseMethods",
            "How the Balloon Algorithms Work": "docs/BalloonAlgorithms",
            "Traverse Analysis and the Verdict": "docs/TraverseAnalysis",
            "LOS Error Analysis": "docs/LOSErrorAnalysis",
            "BOTBench — Bearings-Only Traversal Bulk Analysis": "docs/BOTBench",
            "BOTBench Scenario Files — where they come from": "docs/BOTBenchScenarios",
            "Building the Mundane, Extreme and Anomalies Datasets": "docs/BuildingMotionDatasets",
            "BOTBench Result Charts": "docs/BOTBenchCharts",
            "Camera Modes (Normal & Satellite)": "docs/satcam",
            "Fisheye (Allsky) Projection": "docs/Fisheye",
            "Panoramic Camera": "docs/PanoramicCamera",
            "Satellites Menu": "docs/Satellites",
            "How to Investigate Starlink Flares": "docs/Starlink",
            "Starlink Flare Reports from the Ground": "docs/StarlinkGroundReports",
            "Starlink Flare Reports from Flight Crews": "docs/StarlinkFlightReports"
        },
        "Advanced": {
            "URL Parameters": "docs/URLParameters",
            "Your API Keys: Storage & Security": "docs/APIKeys",
            "Control Sitrec with ChatGPT": "docs/WebMCP",
            "Recreate a video with MCP": "docs/VideoReconstruction",
            "Control Sitrec from an AI Assistant (MCP Bridge)": "docs/MCPBridge",
            "Local Custom Sitches (JSON)": "docs/LocalCustomSitches",
            "Scripted Camera Moves": "docs/ScriptedVideo",
            "Diffraction Glare": "docs/DiffractionGlare",
            "What's New (Details)": "docs/WhatsNew-Details"
        }
    };
    const github = window.guiMenus.help.controllers.some(c => h.label(c._name) === 'Getting Started (GitHub)');
    const prefix = github ? 'https://github.com/MickWest/Sitrec2/blob/main/' : './';
    const suffix = github ? ' (GitHub)' : '';
    const checkLink = (control, expected) => {
        const open = window.open, calls = [];
        window.open = (url, target) => {
            calls.push({url, target});
            return null;
        };
        try { h.click(control); } finally { window.open = open; }
        h.assert(calls.length === 1 && calls[0].target === '_blank', h.key(control) + ' should open one new tab');
        h.assert(calls[0].url === expected, h.key(control) + ' should open ' + expected + ', got ' + calls[0].url);
    };
    const checkDoc = (folder, name, file) => checkLink(h.get('help', ...folder, name + suffix),
        prefix + file + (github ? '.md' : '.html'));
    await h.test('help-links-top', async () => {
        for (const name of ['Getting Started', "What's New"]) checkDoc([], name, links['Start Here'][name]);
        checkLink(h.get('help', 'Documentation', 'Third-Party Notices' + suffix), prefix + 'ThirdPartyNotices.txt');
    });
    for (const [section, documents] of Object.entries(links)) {
        await h.test('help-links-' + section.toLowerCase().replaceAll(' ', '-'), async () => {
            for (const [name, file] of Object.entries(documents)) checkDoc(['Documentation', section], name, file);
        });
    }
    // The bridge download exists only on builds that include the archive.
    if (window.guiMenus.help.controllersRecursive().some(c => h.label(c._name) === 'Download MCP Bridge')) {
        await h.test('help-link-bridge', async () => {
            checkLink(h.get('help', 'Documentation', 'Download MCP Bridge'), './tools/SitrecBridge/dist/SitrecBridge.zip');
        });
    }
}
