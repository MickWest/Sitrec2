/** @jest-environment jsdom */
jest.mock('../src/configUtils', () => ({isAdmin: jest.fn()}));
jest.mock('../src/Globals', () => ({guiMenus: {}, Sit: {}, markSitchDirty: jest.fn(), getEffectiveUserID: () => 7}));
jest.mock('../src/SitchTemplates', () => ({
    ...jest.requireActual('../src/SitchTemplates'),
    fetchStartScreenTemplates: jest.fn(),
}));
import {isAdmin} from '../src/configUtils';
import {guiMenus, Sit, markSitchDirty} from '../src/Globals';
import {fetchStartScreenTemplates} from '../src/SitchTemplates';
import {setupTemplateOptionsMenu} from '../src/TemplateOptionsMenu';

// The global templates of the start screen, as fetchStartScreenTemplates gives them.
const START_SCREEN = [{name: 'Video', userID: 1, sortOrder: 100}, {name: 'Star Tracker', userID: 1, sortOrder: 300},
    {name: 'Mine', userID: 7, sortOrder: 250}];

function menu() {
    const m = {folders: {}, controls: [], close: () => m, open: () => m, tooltip: () => m,
        addFolder: name => (m.folders[name] = menu()),
        add: (object, property, ...range) => {
            // As src/js/lil-gui.esm.js does: a number control needs its step in add(); .step() later is too late.
            if (typeof object[property] === 'number' && range[2] === undefined) {
                throw new Error(`NumberController requires a step value (${property})`);
            }
            const c = {object, property, name: () => c, listen: () => c, tooltip: () => c};
            m.controls.push(c); return c;
        }};
    return m;
}
beforeEach(() => {
    guiMenus.file = menu();
    delete Sit.templateOptions;
    delete Sit.sitchName;
    Sit.templateSource = {name: 'Star Tracker'};
    fetchStartScreenTemplates.mockReset().mockResolvedValue(START_SCREEN);
    markSitchDirty.mockClear();
    isAdmin.mockReturnValue(true);
});

test('only an admin gets the template authoring menu', () => {
    isAdmin.mockReturnValue(false);
    setupTemplateOptionsMenu();
    expect(guiMenus.file.folders).toEqual({});
    isAdmin.mockReturnValue(true);
    setupTemplateOptionsMenu();
    expect(guiMenus.file.folders['Template Options']).toBeDefined();
});

test('an admin edit produces serializable options and cannot edit after losing permission', () => {
    setupTemplateOptionsMenu();
    const options = guiMenus.file.folders['Template Options'];
    const control = options.folders['On Media Import'].controls.find(c => c.property === 'analyzeVideos');
    control.object.analyzeVideos = false;
    // An edit keeps the other values of the preset that the name gives, and the saved satellite setting.
    expect(JSON.parse(JSON.stringify(Sit)).templateOptions).toMatchObject({analyzeImages: true, analyzeVideos: false, satellites: 'inherit'});
    expect(markSitchDirty).toHaveBeenCalledTimes(1);
    isAdmin.mockReturnValue(false);
    control.object.analyzeVideos = true;
    expect(Sit.templateOptions.analyzeVideos).toBe(false);
});

test('presets set the complete saved policy without changing the scene location or time', () => {
    setupTemplateOptionsMenu();
    const presets = guiMenus.file.folders['Template Options'].folders.Presets.controls;
    presets[2].object.apply();
    expect(Sit.templateOptions).toMatchObject({satellites: 'manual', analyzeImages: false, findNightView: false});
    presets[1].object.apply();
    expect(Sit.templateOptions).toMatchObject({satellites: 'manual', analyzeImages: true, analyzeVideos: true, findNightView: true});
    expect(Sit.startTime).toBeUndefined();
    expect(Sit.lat).toBeUndefined();
});

describe('Sort Order', () => {
    const sortOrderControl = () => guiMenus.file.folders['Template Options'].controls.find(c => c.property === 'sortOrder');
    const listRead = () => fetchStartScreenTemplates.mock.results[0].value;

    test('shows the place that Save as Template will give, after the template list is read', async () => {
        setupTemplateOptionsMenu();
        const control = sortOrderControl();
        expect(control.object.sortOrder).toBe(100);
        await listRead();
        // The sitch opened from "Star Tracker", which is at 300.
        expect(control.object.sortOrder).toBe(300);
        // A sitch that is one of the user's global templates keeps its place.
        Sit.sitchName = 'Mine';
        expect(control.object.sortOrder).toBe(250);
        // Any other sitch goes last: 100 after 300.
        delete Sit.templateSource;
        Sit.sitchName = 'Something Else';
        expect(control.object.sortOrder).toBe(400);
        // Showing the value does not change the sitch.
        expect(Sit.templateOptions).toBeUndefined();
    });

    test('a value typed in is a whole number that waits in the sitch; anything else changes nothing', async () => {
        setupTemplateOptionsMenu();
        const control = sortOrderControl();
        control.object.sortOrder = 149.6;
        // It waits for Save as Template, which publishes it to the template list.
        expect(Sit.templateOptions.pendingSortOrder).toBe(150);
        expect(control.object.sortOrder).toBe(150);
        expect(markSitchDirty).toHaveBeenCalledTimes(1);
        // Not a number, or past the limit of the server: the field goes back to the value in the sitch.
        for (const value of ['first', 2e9]) control.object.sortOrder = value;
        expect(Sit.templateOptions.pendingSortOrder).toBe(150);
        expect(control.object.sortOrder).toBe(150);
        expect(markSitchDirty).toHaveBeenCalledTimes(1);
        // A preset sets the actions, not the place.
        guiMenus.file.folders['Template Options'].folders.Presets.controls[1].object.apply();
        expect(Sit.templateOptions.pendingSortOrder).toBe(150);
    });

    test("an older template file's sort order does not show: the template list has the place", async () => {
        Sit.templateOptions = {sortOrder: 900};
        setupTemplateOptionsMenu();
        await listRead();
        // The sitch opened from "Star Tracker", which is at 300 on the list.
        expect(sortOrderControl().object.sortOrder).toBe(300);
    });

    test('with no template list, it shows the first place and the menu still works', async () => {
        fetchStartScreenTemplates.mockRejectedValue(new Error('offline'));
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        setupTemplateOptionsMenu();
        await listRead().catch(() => {});
        await Promise.resolve();
        expect(sortOrderControl().object.sortOrder).toBe(100);
        console.warn.mockRestore();
    });
});
