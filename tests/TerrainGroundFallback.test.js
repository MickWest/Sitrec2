import fs from "node:fs";
import path from "node:path";
import {parse} from "@babel/parser";
import {EventDispatcher} from "three";

// Exercise the terrain lifecycle without loading the browser-only tiles renderer.
function methods(name, keys, scope) {
    const source = fs.readFileSync(path.join(__dirname, "../src/nodes", name + ".js"), "utf8");
    const node = parse(source, {sourceType: "module"}).program.body.map(n => n.declaration ?? n)
        .find(n => n.id?.name === name);
    const body = node.body.body.filter(n => keys.includes(n.key?.name))
        .map(n => source.slice(n.start, n.end)).join("\n");
    return new Function(...Object.keys(scope), `return class {${body}}`)(...Object.values(scope));
}

const Renderers = methods("CNodeBuildings3DTiles", ["addViewRenderer", "disposeTilesRenderers"], {
    PerViewTiles: class {
        renderer = new EventDispatcher();
        dispose() {}
    },
    LAYER: {MASK_MAIN: 1, MASK_LOOK: 2}, tileCacheBudgetForView: () => 0,
    getSharedGooglePhotorealisticState: () => ({}), markShadowCastersDirty: jest.fn(),
});

class Layer extends Renderers {
    constructor({source, onGroundLoadError}) {
        super();
        this._activeSource = source;
        this.onGroundLoadError = onGroundLoadError;
        this._perView = {};
        for (const id of ["mainView", "lookView", "lookView2", "lookView3"]) this.addViewRenderer(id);
    }
    _effectiveOpacity() { return 1; }
    setShowEdges() {}
}

const Globals = {};
const showViewMessage = jest.fn();
const Menu = methods("CNodeTerrainUI", [
    "toggleBuildings", "restoreMapAfterGroundError", "isGooglePhotorealisticActive",
    "suppressMapImagery", "updateTerrainAndOceanVisibility", "setTerrainVisible",
], {
    CNodeBuildings3DTiles: Layer, Globals, showViewMessage, setRenderOne: jest.fn(), t: key => key,
    providerCredential: () => ({value: "test"}),
    NodeMan: {get: id => id, disposeRemove: node => node.disposeTilesRenderers()},
    EventManager: {dispatchEvent: jest.fn()},
});

function setup(source = "google-photorealistic") {
    Globals.disposing = false;
    showViewMessage.mockClear();
    const ui = Object.assign(new Menu(), {
        canUse3DBuildings: true, showBuildings: true, buildingsSource: source,
        mapType: "ESRI", terrainNode: {
            group: {visible: true}, elevationMap: {}, maps: {ESRI: {map: {}}},
            reloadMap: jest.fn(), updateGreySphereVisibility: jest.fn(),
        },
        gui: {controllers: [{property: "showBuildings", updateDisplay: jest.fn()}]},
        forceEllipsoidForBuildings: jest.fn(), forceDynamicForBuildings: jest.fn(),
        setOceanSurfaceVisible: jest.fn(), requestSubdivisionPass: jest.fn(), updateAttribution: jest.fn(),
    });
    ui.toggleBuildings(true);
    return ui;
}

const failRoot = pv => pv.renderer.dispatchEvent({type: "load-error", tile: null});

test("a failed shared root restores imagery in a stationary scene once and lets the user retry", () => {
    const ui = setup();
    const {mainView, lookView3} = ui.buildingsNode._perView;
    expect(ui.terrainNode.group.visible).toBe(false);
    expect(ui.suppressMapImagery()).toBe(true);
    failRoot(lookView3);
    failRoot(mainView);
    expect(mainView.renderer.hasEventListener("load-error", mainView.onLoadError)).toBe(false);
    expect(ui.showBuildings).toBe(false);
    expect(ui.buildingsNode).toBeNull();
    expect(ui.suppressMapImagery()).toBe(false);
    expect(ui.terrainNode.group.visible).toBe(true);
    expect(ui.terrainNode.reloadMap).toHaveBeenCalledTimes(1);
    expect(ui.terrainNode.reloadMap).toHaveBeenCalledWith("ESRI");
    expect(ui.requestSubdivisionPass).toHaveBeenCalledTimes(1);
    expect(ui.gui.controllers[0].updateDisplay).toHaveBeenCalledTimes(1);
    expect(showViewMessage).toHaveBeenCalledTimes(1);
    expect(showViewMessage.mock.calls[0][0]).toBe("lookView3");

    ui.showBuildings = true;
    ui.toggleBuildings(true);
    failRoot(lookView3);
    expect(ui.isGooglePhotorealisticActive()).toBe(true);
    expect(ui.terrainNode.group.visible).toBe(false);
});

test("a missing child, a stale renderer or a closing sitch cannot disable a working layer", () => {
    const ui = setup();
    const node = ui.buildingsNode;
    const oldView = node._perView.lookView;
    oldView.renderer.dispatchEvent({type: "load-error", tile: {}});
    node.disposeTilesRenderers();
    node.addViewRenderer("lookView");
    oldView.onLoadError({tile: null});
    Globals.disposing = true;
    failRoot(node._perView.lookView);
    expect(ui.buildingsNode).toBe(node);
    expect(ui.terrainNode.reloadMap).not.toHaveBeenCalled();
    expect(showViewMessage).not.toHaveBeenCalled();
});

test("failure of a buildings-only layer leaves its underlying map alone", () => {
    const ui = setup("cesium-osm");
    failRoot(ui.buildingsNode._perView.lookView2);
    expect(ui.terrainNode.group.visible).toBe(true);
    expect(ui.suppressMapImagery()).toBe(false);
    expect(ui.terrainNode.reloadMap).not.toHaveBeenCalled();
    expect(showViewMessage).not.toHaveBeenCalled();
});
