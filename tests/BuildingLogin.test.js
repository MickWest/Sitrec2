/** @jest-environment jsdom */
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";
import {Globals, setNodeMan} from "../src/Globals";
import {makeDefaultTreeFlattenParams} from "../src/TilesTreeFlatten";
import {CNodeBuildings3DTiles} from "../src/nodes/CNodeBuildings3DTiles";

// Exercise the real menu and toggle, but never launch a tile request.
jest.mock("../src/nodes/CNodeBuildings3DTiles", () => ({
    CNodeBuildings3DTiles: jest.fn(() => ({setShowEdges: jest.fn()})),
}));
jest.mock("../src/ViewTerrain", () => ({}));
window.matchMedia ??= () => ({matches: false, addEventListener() {}, addListener() {}, removeListener() {}});
const {CNodeTerrainUI} = require("../src/nodes/CNodeTerrainUI");
const {CCustomManager} = require("../src/CustomSupport");

const guest = {userID: 0, userGroups: [], canUse3DBuildings: false};
const member = {userID: 42, userGroups: [2], canUse3DBuildings: true,
    GOOGLE_MAPS_API_KEY: "test-google", CESIUM_ION_TOKEN: "test-cesium"};

let manager, ui;
const disposeRemove = jest.fn();
const controls = folder => folder.controllers.map(c => c.property);
const geometry = () => ui.gui.folders.filter(f => f._title === "Remove Geometry");
function login(data) {
    Globals.userData = data;
    Globals.userID = data.userID;
    window.dispatchEvent(new Event("sitrec-login-change"));
}

beforeAll(() => {
    manager = new CCustomManager();
    setNodeMan({get: id => id === "terrainUI" ? ui : undefined, disposeRemove});
});

beforeEach(() => {
    jest.clearAllMocks();
    Globals.settings = {startupBuildings: true};
    Globals.userData = guest;
    Globals.userID = 0;
    const gui = new GUI();
    ui = Object.assign(Object.create(CNodeTerrainUI.prototype), {
        gui, terrainTweaks: gui.addFolder("Terrain Tweaks"), showBuildings: false,
        buildingsSource: "google-photorealistic", showBuildingEdges: true, showTileEdges: false,
        buildingsMaterialMode: "photo", buildingsFlatColor: 0xc0b8a8, buildingErrorTarget: 20,
        treeFlattenParams: makeDefaultTreeFlattenParams(),
        forceEllipsoidForBuildings: jest.fn(), forceDynamicForBuildings: jest.fn(),
        updateTerrainAndOceanVisibility: jest.fn(), updateAttribution: jest.fn(),
    });
    gui.add({unrelated: true}, "unrelated");
    ui.refreshBuildingControls();
    manager._settingsMenuAdded = true;
    manager._startupFolder = new GUI();
    manager._startupBuildings = null;
});

afterEach(() => {
    ui.gui.destroy();
    manager._startupFolder.destroy();
});

test("popup login adds Terrain and Startup controls once without starting 3D", () => {
    expect(controls(ui.gui)).toEqual(["unrelated"]);
    login(member);
    expect(ui.canUse3DBuildings).toBe(true);
    expect(controls(ui.gui)).toEqual(["unrelated", "showBuildings", "buildingsSource"]);
    expect(controls(ui.terrainTweaks)).toEqual(["showBuildingEdges", "showTileEdges", "buildingsMaterialMode", "buildingsFlatColor"]);
    expect(geometry()).toHaveLength(1);
    expect(controls(manager._startupFolder)).toEqual(["startupBuildings"]);
    expect(ui.showBuildings).toBe(false);
    expect(CNodeBuildings3DTiles).not.toHaveBeenCalled();

    const toggle = ui.gui.controllers.find(c => c.property === "showBuildings");
    toggle.setValue(true);
    const layer = ui.buildingsNode;
    expect(CNodeBuildings3DTiles).toHaveBeenCalledWith(expect.objectContaining({
        googleApiKey: member.GOOGLE_MAPS_API_KEY, cesiumIonToken: member.CESIUM_ION_TOKEN,
    }));
    login({...member});
    expect(ui.gui.controllers.find(c => c.property === "showBuildings")).toBe(toggle);
    expect(ui.buildingsNode).toBe(layer);
    expect(CNodeBuildings3DTiles).toHaveBeenCalledTimes(1);
    expect(disposeRemove).not.toHaveBeenCalled();
    expect(geometry()).toHaveLength(1);
    expect(controls(manager._startupFolder)).toEqual(["startupBuildings"]);

    login(guest);
    expect(disposeRemove).toHaveBeenCalledWith(layer);
    expect(ui.buildingsNode).toBeNull();
    expect(ui.showBuildings).toBe(false);
    expect(controls(ui.gui)).toEqual(["unrelated"]);
    expect(controls(ui.terrainTweaks)).toEqual([]);
    expect(geometry()).toHaveLength(0);
    expect(controls(manager._startupFolder)).toEqual([]);
    expect(Globals.settings.startupBuildings).toBe(true);
});

test("changing accounts discards the old session even with identical provider access", () => {
    login(member);
    ui.gui.controllers.find(c => c.property === "showBuildings").setValue(true);
    const layer = ui.buildingsNode;
    login({...member, userID: 43});
    expect(disposeRemove).toHaveBeenCalledWith(layer);
    expect(CNodeBuildings3DTiles).toHaveBeenCalledTimes(1);
    expect(ui.showBuildings).toBe(false);
    expect(controls(ui.gui)).toEqual(["unrelated", "showBuildings", "buildingsSource"]);
});

test("login during a scene switch updates new terrain before the settings menu exists", () => {
    manager._settingsMenuAdded = false;
    login(member);
    expect(controls(ui.gui)).toContain("showBuildings");
    expect(controls(manager._startupFolder)).toEqual([]);
    login(guest);
    expect(controls(ui.gui)).toEqual(["unrelated"]);
});

test("permission, available providers and admin status determine the controls", () => {
    login({...member, canUse3DBuildings: false});
    expect(controls(ui.gui)).toEqual(["unrelated"]);
    login({...member, GOOGLE_MAPS_API_KEY: null, CESIUM_ION_TOKEN: null});
    expect(controls(ui.gui)).toEqual(["unrelated"]);
    login({...member, GOOGLE_MAPS_API_KEY: null});
    expect(controls(ui.gui)).toEqual(["unrelated", "showBuildings"]);
    expect(ui.buildingsSource).toBe("cesium-osm");
    expect(geometry()).toHaveLength(0);
    login({...member, CESIUM_ION_TOKEN: null, userGroups: [3]});
    expect(controls(ui.gui)).toEqual(["unrelated", "showBuildings"]);
    expect(ui.buildingsSource).toBe("google-photorealistic");
    expect(geometry()).toHaveLength(1);
    expect(controls(ui.terrainTweaks)).toContain("buildingErrorTarget");
    ui.buildingErrorTarget = 8;
    login(member);
    expect(controls(ui.terrainTweaks)).not.toContain("buildingErrorTarget");
    expect(ui.buildingErrorTarget).toBe(20);
});
