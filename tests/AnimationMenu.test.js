/** @jest-environment jsdom */

import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";
import {setupControlContextMenus} from "../src/lil-gui-slider-settings";
import {Globals, guiMenus, setSit} from "../src/Globals";
import {createNativeControlGroup, mirrorControl} from "../src/NativeControls";
import {par} from "../src/par";
import {undoManager} from "../src/UndoManager";
import {applyTimeline, disposeTimeline, loadTimeline, serializeTimeline, timeline} from "../src/timeline/MenuTimeline";
import {setSitchProvenance, PROVENANCE} from "../src/SitchProvenance";

let popup, gui;
beforeAll(() => {
    window.matchMedia ??= () => ({matches:false, addListener() {}});
    global.ResizeObserver ??= class { observe() {} disconnect() {} };
    global.structuredClone ??= value => JSON.parse(JSON.stringify(value));
    HTMLElement.prototype.scrollIntoView ??= () => {};
    document.body.innerHTML = '<div id="Content"></div>';
    setupControlContextMenus();
});

beforeEach(() => {
    setSit({frames:100});
    par.frame = 12;
    gui = guiMenus.effects = new GUI({container:document.body, autoPlace:false});
    gui._menuId = "effects";
    Globals.menuBar = {createStandaloneMenu() {
        popup = new GUI({container:document.body, autoPlace:false});
        return popup;
    }};
});

afterEach(() => {
    disposeTimeline();
    undoManager.clear();
    gui.destroy();
    delete guiMenus.effects;
    setSitchProvenance(PROVENANCE.LOCAL);
});

function addFrom(element) {
    element.dispatchEvent(new MouseEvent("mousedown",{button:2,bubbles:true,cancelable:true}));
    const names = popup.controllers.map(c => c._name);
    expect(names).toContain("Add to Animation timeline");
    popup.controllers.find(c => c.property === "animate").domElement.querySelector("button").click();
    return names;
}

test("slider right-click keeps settings, opens one track and supports undo, save and seek", () => {
    const state = {blur:0};
    const c = gui.add(state,"blur",0,5,.01).name("*Defocus");
    expect(addFrom(c.$slider)).toContain("Min");
    addFrom(c.$name);
    expect(timeline.get()).toHaveLength(1);
    expect(document.querySelector(".sit-timeline")).toBeTruthy();
    par.frame = 32;
    c.$input.value = "4";
    c.$input.dispatchEvent(new Event("input",{bubbles:true}));
    c.$input.dispatchEvent(new Event("blur"));
    expect(timeline.get()[0].keys).toEqual([[12,0],[32,4]]);
    undoManager.undo();
    expect(timeline.get()[0].keys).toEqual([[12,0]]);
    undoManager.redo();
    const data = serializeTimeline();
    expect(data[0]).not.toHaveProperty("kind");
    loadTimeline(data);
    par.frame = 22;
    Globals.sitchDirty = false;
    applyTimeline();
    expect(state.blur).toBe(2);
    expect(Globals.sitchDirty).toBe(false);
    expect(timeline.remove(data[0])).toBe(true);
    expect(state.blur).toBe(0);
});

test.each([false,true])("boolean menu uses held keys and doesn't flip on right click, folder switch %s", folder => {
    const state = {enabled:true};
    const c = gui.addFolder("Layer").add(state,"enabled");
    if (folder) c.asFolderToggle();
    const box = c._folderToggleBox ?? c.$input;
    expect(addFrom(box)).not.toContain("Min");
    expect(state.enabled).toBe(true);
    par.frame = 50;
    box.click();
    expect(timeline.get()[0]).toMatchObject({interpolation:"hold",keys:[[12,true],[50,false]]});
    par.frame = 49;
    applyTimeline();
    expect(state.enabled).toBe(true);
    par.frame = 50;
    applyTimeline();
    expect(state.enabled).toBe(false);
});

test("only expanded rows show the menu path and collapsed tracks keep their controls", () => {
    gui.addFolder("Rendering Effects").add({blur:0},"blur",0,5,.01).name("Defocus");
    timeline.set({menu:"effects", path:"Rendering Effects/Defocus", keys:[[0,1]]});
    timeline.show();
    const row = () => document.querySelector(".sit-timeline .row:not(.ruler)");
    const toggle = () => row().querySelector('[title="Toggle graph"]');
    expect(row().querySelector(".path").textContent).toBe("Rendering Effects");
    toggle().click();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(row().querySelector(".name").textContent).toBe("Defocus");
    expect(row().querySelector(".path")).toBeNull();
    expect(row().querySelector(".track-enable").checked).toBe(true);
    expect(row().querySelector(".value").disabled).toBe(false);
    row().querySelector(".name").click();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(row().querySelector(".path").textContent).toBe("Rendering Effects");
});

test("Enable switches expanded and collapsed tracks independently and survives saving", () => {
    const state = {blur:0, flag:false};
    gui.add(state,"blur",0,5,.01);
    gui.add(state,"flag");
    const keys = [[0,1],[24,5]];
    timeline.set({menu:"effects", path:"blur", keys});
    timeline.set({menu:"effects", path:"flag", keys:[[0,true]]});
    timeline.show();
    const boxes = () => document.querySelectorAll(".sit-timeline .track-enable");
    const checks = () => Array.from(boxes(), box => box.checked);
    expect(checks()).toEqual([true,true]);
    expect(state).toEqual({blur:3, flag:true});

    boxes()[1].click();
    expect(state).toEqual({blur:3, flag:false});
    expect(checks()).toEqual([true,false]);
    undoManager.undo();
    expect(checks()).toEqual([true,true]);
    expect(state.flag).toBe(true);
    undoManager.redo();
    expect(checks()).toEqual([true,false]);
    boxes()[0].click();
    expect(state).toEqual({blur:0, flag:false});
    const saved = serializeTimeline();
    expect(saved[0]).toMatchObject({muted:true, keys});
    loadTimeline(saved, "dock");
    par.frame = 18;
    applyTimeline();
    expect(checks()).toEqual([false,false]);
    expect(state).toEqual({blur:0, flag:false});
    boxes()[0].click();
    expect(state).toEqual({blur:4, flag:false});
    expect(timeline.get()[0]).toMatchObject({muted:false, keys});
    boxes()[1].click();
    expect(state).toEqual({blur:4, flag:true});
    expect(timeline.get()[1].keys).toEqual([[0,true]]);
});

test("a shared menu track requires explicit Enable and undo restores the lock", () => {
    const callback = jest.fn();
    const state = {flag:true};
    gui.add(state,"flag").onChange(callback);
    setSitchProvenance(PROVENANCE.EXTERNAL);
    loadTimeline([{menu:"effects",path:"flag",keys:[[0,false]]}], "dock");
    applyTimeline();
    expect(callback).not.toHaveBeenCalled();
    expect(timeline.get()[0].locked).toBe(true);
    const enable = () => document.querySelector(".sit-timeline .track-enable");
    expect(enable().checked).toBe(false);
    enable().click();
    expect(enable().checked).toBe(true);
    expect(state.flag).toBe(false);
    undoManager.undo();
    expect(timeline.get()[0].locked).toBe(true);
    expect(enable().checked).toBe(false);
    expect(state.flag).toBe(true);
});

test("a media-only scene reopens its dock without creating an empty parameter track", () => {
    loadTimeline(undefined, "dock");
    applyTimeline();
    expect(document.querySelector(".sit-timeline .tools")).toBeTruthy();
    expect(serializeTimeline()).toBeUndefined();
    timeline.toggle();
    expect(document.querySelector(".sit-timeline").style.display).toBe("none");
    timeline.toggle();
    expect(document.querySelectorAll(".sit-timeline")).toHaveLength(1);
});

test("a native checkbox mirror keys the original control", () => {
    const group = createNativeControlGroup(document.body);
    try {
        const state = {visible:true};
        const row = mirrorControl(gui.add(state, "visible"), group);
        addFrom(row.$input);
        par.frame = 32;
        row.$input.click();
        expect(timeline.get()[0].keys).toEqual([[12,true],[32,false]]);
        par.frame = 12;
        applyTimeline();
        expect(state.visible).toBe(true);
    } finally {
        group.destroy();
    }
});
