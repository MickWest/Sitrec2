/** @jest-environment jsdom */

import {addWindowControls} from "../src/timeline/WindowControls";
import {CNodeGUIValue} from "../src/nodes/CNodeGUIValue";
import {CNodeEffect} from "../src/nodes/CNodeEffect";
import {CNodeWind} from "../src/nodes/CNodeWind";
import {CNodeSpotlight} from "../src/nodes/CNodeSpotlight";
import {Group} from "three";
import {allowAnimation, allowOverlayImage, applyingAnimation, applyAnimatedChange, canAnimate} from "../src/timeline/AnimationControls";
import {jest} from "@jest/globals";
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";
import {setupControlContextMenus} from "../src/lil-gui-slider-settings";
import {bigSliderIsOpen, closeBigSlider} from "../src/BigSlider";
import {Globals, guiMenus, NodeMan, setNodeMan, setSit, setUndoManager, setUnits, UndoManager, Units} from "../src/Globals";
import {FileManager, setFileManager, setSynth3DManager, Synth3DManager} from "../src/Globals";
import {SettingsSaver} from "../src/SettingsManager";
import {TimelineMarkers} from "../src/TimelineMarkers";
import {CScriptTimelineWidget} from "../src/scriptedVideo/ScriptTimelineWidget";
import {runScriptJS} from "../src/scriptedVideo/ScriptJSRunner";
import {replaceNumberSpan} from "../src/scriptedVideo/ScriptAuthoring";
import {getInteractionRouter} from "../src/InteractionRouter";
import {KeyframeRegistry} from "../src/CKeyframeRegistry";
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
    closeBigSlider();
    disposeTimeline();
    undoManager.clear();
    gui.destroy();
    delete guiMenus.effects;
    setSitchProvenance(PROVENANCE.LOCAL);
});

function rightClick(element) {
    element.dispatchEvent(new MouseEvent("mousedown",{button:2,bubbles:true,cancelable:true}));
    return popup.controllers.map(c => c._name);
}

function addFrom(element) {
    const names = rightClick(element);
    expect(names).toContain("Add to Animation timeline");
    popup.controllers.find(c => c.property === "animate").domElement.querySelector("button").click();
    return names;
}

test("hovering over a slider no longer opens the full-width control", () => {
    jest.useFakeTimers();
    try {
        const c = gui.add({gain:2},"gain",0,10,.1);
        c.$slider.dispatchEvent(new MouseEvent("mouseenter"));
        jest.advanceTimersByTime(4000);
        expect(bigSliderIsOpen()).toBe(false);
    } finally {
        closeBigSlider();
        jest.useRealTimers();
    }
});

test.each(["$name", "$slider", "$input"])("Large slider replaces the context menu from %s until an outside click", part => {
    const state = {gain:2};
    const c = allowAnimation(gui.add(state,"gain",0,10,.1)).name("Gain");
    const names = rightClick(c[part]);
    const context = new MouseEvent("contextmenu", {button:2, bubbles:true, cancelable:true});
    c[part].dispatchEvent(context);
    expect(context.defaultPrevented).toBe(true);
    expect(names).toEqual(expect.arrayContaining(["Large slider", "Add to Animation timeline", "Min", "Max", "Step"]));
    popup.controllers.find(item=>item._name === "Large slider").$button.click();
    expect(popup.domElement.isConnected).toBe(false);
    expect(c.domElement.style.backgroundColor).toBe("");
    expect(document.querySelector(".sitrec-bigslider-title").textContent).toBe("Gain");
    expect(state.gain).toBe(2);
    document.querySelector(".sitrec-bigslider-track").click();
    document.querySelector(".sitrec-bigslider-panel").dispatchEvent(new MouseEvent("mouseleave"));
    expect(bigSliderIsOpen()).toBe(true);
    document.querySelector(".sitrec-bigslider-backdrop").click();
    expect(bigSliderIsOpen()).toBe(false);
    expect(state.gain).toBe(2);
});

test("a touch hold on the label opens slider settings, a swipe does not", () => {
    const c = gui.add({gain: 2}, "gain", 0, 10, .1);
    const send = (type, clientY) => c.$name.dispatchEvent(Object.assign(
        new MouseEvent(type, {bubbles: true, clientY}), {pointerType: "touch", isPrimary: true}));
    const create = jest.spyOn(Globals.menuBar, "createStandaloneMenu");
    jest.useFakeTimers();
    try {
        send("pointerdown", 10);
        send("pointermove", 35);
        jest.advanceTimersByTime(600);
        send("pointerup", 35);
        expect(create).not.toHaveBeenCalled();
        send("pointerdown", 10);
        jest.advanceTimersByTime(600);
        send("pointerup", 10);
        expect(create).toHaveBeenCalledTimes(1);
        expect(popup.controllers.map(item => item._name)).toContain("Large slider");
        popup.destroy();
    } finally {
        jest.useRealTimers();
    }
});

test("a scrollable menu slider accepts taps and ignores vertical swipes and cancellations", () => {
    const state = {gain: 2};
    const c = gui.add(state, "gain", 0, 10, .1);
    Object.defineProperty(gui.$children, "scrollHeight", {value: 600});
    c.$slider.getBoundingClientRect = () => ({left: 0, right: 100});
    const send = (type, clientY, clientX = 80) => {
        const contact = {clientX, clientY, identifier: 1};
        c.$slider.dispatchEvent(Object.assign(new Event(type, {bubbles: true, cancelable: true}),
            {touches: [contact], changedTouches: [contact]}));
    };
    send("touchstart", 10);
    send("touchcancel", 10);
    expect(state.gain).toBe(2);
    send("touchstart", 10);
    send("touchmove", 28);
    send("touchend", 30);
    expect(state.gain).toBe(2);
    send("touchstart", 10);
    send("touchmove", 11, 82);
    send("touchend", 11, 82);
    expect(state.gain).toBe(8);
    send("touchstart", 10);
    send("touchmove", 10, 35);
    send("touchend", 10, 35);
    expect(state.gain).toBe(3.5);
});

test("an active number field keeps its native copy and paste menu", () => {
    const c = gui.add({gain:2},"gain",0,10,.1);
    c.$input.focus();
    const create = jest.spyOn(Globals.menuBar, "createStandaloneMenu");
    c.$input.dispatchEvent(new MouseEvent("mousedown", {button:2, bubbles:true, cancelable:true}));
    const context = new MouseEvent("contextmenu", {button:2, bubbles:true, cancelable:true});
    c.$input.dispatchEvent(context);
    expect(create).not.toHaveBeenCalled();
    expect(context.defaultPrevented).toBe(false);
});

test("a numeric row without a slider only offers animation", () => {
    const c = allowAnimation(gui.add({gain:2},"gain",0,10,.1)).noSlider();
    const names = rightClick(c.$name);
    expect(names).toContain("Add to Animation timeline");
    expect(names).not.toContain("Large slider");
    popup.destroy();
});

test("a standalone slider opens the full-width control without nested range settings", () => {
    gui._standaloneContainer = gui.domElement;
    const c = gui.add({gain:2},"gain",0,10,.1);
    const names = rightClick(c.$name);
    expect(names).not.toContain("Min");
    popup.controllers.find(item => item._name === "Large slider").$button.click();
    expect(bigSliderIsOpen()).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape"}));
    expect(bigSliderIsOpen()).toBe(false);
});

test("slider right-click keeps settings, opens one track and supports undo, save and seek", () => {
    const state = {blur:0};
    const c = allowAnimation(gui.add(state,"blur",0,5,.01)).name("*Defocus");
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
    const c = allowAnimation(gui.addFolder("Layer").add(state,"enabled"));
    if (folder) c.asFolderToggle();
    const box = c._folderToggleBox ?? c.$input;
    const names = addFrom(box);
    expect(names).not.toContain("Min");
    expect(names).not.toContain("Large slider");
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

test("timeline warnings keep saved paths and callback details out of the debug log", () => {
    const detail = "Could not update a private object";
    allowAnimation(gui.addFolder("Personal name").add({gain:0}, "gain", 0, 10, 1)).onChange(() => {
        throw new Error(detail);
    });
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        loadTimeline([
            {menu:"effects", path:"Removed object/gain", keys:[[0,1]]},
            {menu:"effects", path:"Personal name/gain", keys:[[0,1]]},
        ]);
        applyTimeline();
        expect(timeline.get()).toMatchObject([{path:"Personal name/gain", error:detail}]);
        expect(warn.mock.calls).toEqual([
            ["Timeline: could not restore a track."],
            ["Timeline: could not update a control."],
        ]);
    } finally {
        warn.mockRestore();
    }
});

test("only expanded rows show the menu path and collapsed tracks keep their controls", () => {
    allowAnimation(gui.addFolder("Rendering Effects").add({blur:0},"blur",0,5,.01)).name("Defocus");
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
    allowAnimation(gui.add(state,"blur",0,5,.01));
    allowAnimation(gui.add(state,"flag"));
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
    allowAnimation(gui.add(state,"flag")).onChange(callback);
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

test.each([[PROVENANCE.LOCAL, false], [PROVENANCE.EXTERNAL, true]])(
    "a saved Image URL track respects %s provenance and applies only the current key", (source, locked) => {
        const first = "https://example.invalid/map-a.jpg";
        const next = "https://example.invalid/map-b.jpg?layer=cloud";
        const original = "map.jpg";
        const state = {imageURL:original};
        const load = jest.fn();
        allowOverlayImage(gui.add(state,"imageURL")).name("Image URL").onChange(load);
        setSitchProvenance(source);
        const saved = [{menu:"effects", path:"Image URL", keys:[[0,first],[30,next]]}];
        loadTimeline(saved, "dock");
        applyTimeline();
        const toggle = () => document.querySelector('[aria-label="Enable Image URL"]');
        expect(timeline.get()[0].locked).toBe(locked);
        expect(toggle().checked).toBe(!locked);
        if (locked) {
            expect(state.imageURL).toBe(original);
            expect(load).not.toHaveBeenCalled();
            toggle().click();
        }
        expect(state.imageURL).toBe(first);
        par.frame = 29;
        applyTimeline();
        expect(load).toHaveBeenCalledTimes(1);
        par.frame = 30;
        applyTimeline();
        expect(load.mock.calls.map(([value]) => value)).toEqual([first,next]);
        if (locked) {
            undoManager.undo();
            expect(state.imageURL).toBe(original);
            expect(toggle().checked).toBe(false);
            par.frame = 10;
            applyTimeline();
            expect(state.imageURL).toBe(original);
        }
    }
);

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

test("collapsed and expanded rows share a dedicated editor with the same keys and undo", () => {
    const state = {gain:1};
    allowAnimation(gui.add(state,"gain",0,10,.1));
    timeline.set({menu:"effects", path:"gain", keys:[[0,1],[80,5]]});
    timeline.show();
    const open = () => document.querySelector('[aria-label="Editor for gain"]').click();
    const panel = () => document.querySelector(".track-editor");
    open();
    document.querySelector('.sit-timeline:not(.track-editor) [title="Toggle graph"]').click();
    expect(document.querySelector(".collapsed .open-editor")).toBeTruthy();
    open();
    expect(document.querySelectorAll(".track-editor")).toHaveLength(1);
    timeline.hide();
    const range = () => panel().querySelector(".graph-range input[type=number]");
    range().value = "2";
    range().dispatchEvent(new Event("change"));
    const field = panel().querySelector(".value");
    field.value = "4";
    field.dispatchEvent(new Event("change"));
    expect(timeline.get()[0].keys).toEqual([[0,1],[12,4],[80,5]]);
    expect(state.gain).toBe(4);
    undoManager.undo();
    expect(timeline.get()[0].keys).toEqual([[0,1],[80,5]]);
    expect(range().valueAsNumber).toBe(2);
    undoManager.redo();
    expect(serializeTimeline()[0].keys).toEqual([[0,1],[12,4],[80,5]]);
    panel().querySelector(".track-enable").click();
    expect(state.gain).toBe(1);
    expect(timeline.get()[0].muted).toBe(true);
    panel().querySelector('[title="Remove track and restore original value"]').click();
    expect(panel()).toBeNull();
    expect(timeline.get()).toEqual([]);
});

test("Window and Float move the same live graph between documents, including on window close", () => {
    allowAnimation(gui.add({enabled:true},"enabled"));
    timeline.set({menu:"effects", path:"enabled", keys:[[0,true]]});
    timeline.show();
    document.querySelector(".open-editor").click();
    const panel = document.querySelector(".track-editor");
    const windows = [];
    const open = jest.spyOn(window,"open").mockImplementation(() => {
        const win = Object.assign(new EventTarget(), {
            document:document.implementation.createHTMLDocument(""), closed:false,
            close() { this.closed = true; }
        });
        windows.push(win);
        return win;
    });
    try {
        const detach = () => panel.querySelector('[title="Open this graph in a separate window"]').click();
        detach();
        expect(panel.ownerDocument).toBe(windows[0].document);
        expect(windows[0].document.title).toContain("enabled");
        const field = panel.querySelector(".value");
        field.checked = false;
        field.dispatchEvent(new Event("change"));
        expect(timeline.get()[0].keys).toEqual([[0,true],[12,false]]);
        panel.querySelector('[title="Return this graph to the main window"]').click();
        expect(panel.ownerDocument).toBe(document);
        expect(windows[0].closed).toBe(true);
        detach();
        windows[1].dispatchEvent(new Event("pagehide"));
        expect(panel.ownerDocument).toBe(document);
        detach();
        disposeTimeline();
        expect(windows[2].closed).toBe(true);
        expect(panel.isConnected).toBe(false);
    } finally {
        open.mockRestore();
    }
});

test("Pan and Tilt open one two-axis graph, with solo controls and independent ranges", () => {
    const old = NodeMan;
    const channels = {pan:{enabled:true,points:[{x:4,y:1}]},tilt:{enabled:true,points:[{x:4,y:2}]}};
    const heading = {useEditor:true,editorView:{channels}};
    setNodeMan({get: id => id === "headingEditor" ? heading : undefined});
    try {
        timeline.show();
        document.querySelector(".group-title").click();
        const open = axis => document.querySelector('[aria-label="Editor for Camera 1/' + axis + '"]').click();
        open("Pan");
        const panel = document.querySelector(".track-editor");
        const ranges = () => [...panel.querySelectorAll(".graph-range input[type=number]")];
        expect(ranges()).toHaveLength(2);
        expect(panel.querySelectorAll(".expanded canvas")).toHaveLength(1);
        ranges()[0].value = ".25";
        ranges()[0].dispatchEvent(new Event("change"));
        open("Tilt");
        expect(document.querySelectorAll(".track-editor")).toHaveLength(1);
        expect(panel.querySelector(".ruler button.on").textContent).toBe("Tilt");
        expect(ranges()[0].valueAsNumber).toBe(.25);
        expect(ranges()[1].valueAsNumber).not.toBe(.25);
        panel.querySelector('[title="Overlay the two axes"]').click();
        expect(ranges()).toHaveLength(1);
        expect(panel.querySelector(".name").textContent).toContain("Tilt");
        open("Roll");
        expect(document.querySelectorAll(".track-editor")).toHaveLength(2);
        expect(timeline.get()).toEqual([]);
    } finally {
        setNodeMan(old);
    }
});

test("the timeline edits native camera curves without adding menu tracks or duplicate saved keys", () => {
    const old = NodeMan;
    const view = {
        points:[{x:4,y:1},{x:20,y:3}], onChange:jest.fn(),
        captureState() { return this.points.map(p => ({...p})); },
        restoreState(points) { this.points = points.map(p => ({...p})); this.onChange(); },
    };
    const fov = {editorView:view, useEditor:true};
    setNodeMan({get: id => id === "fovEditor" ? fov : undefined});
    try {
        timeline.show("dock");
        const row = () => document.querySelector(".sit-timeline .camera-axis");
        expect(row()).toBeNull();
        document.querySelector(".group-title").click();
        row().querySelector(".name").click();
        expect(row().classList.contains("expanded")).toBe(true);
        const slider = row().querySelector(".camera-range input[type=range]");
        slider.value = "-1";
        slider.dispatchEvent(new Event("input"));
        expect(view.points).toEqual([{x:4,y:1},{x:20,y:3}]);
        expect(view.onChange).not.toHaveBeenCalled();
        row().querySelector(".name").click();
        expect(row().querySelector(".camera-range")).toBeNull();
        row().querySelector(".name").click();
        const range = row().querySelector(".camera-range input[type=number]");
        expect(range.valueAsNumber).toBe(.1);
        expect(KeyframeRegistry.getAllFrames()).toEqual([4,20]);
        const field = row().querySelector(".value");
        field.value = "-1.125";
        field.dispatchEvent(new Event("change"));
        expect(view.points[1]).toEqual({x:12,y:-1.125});
        expect(view.onChange).toHaveBeenCalledTimes(1);
        expect(serializeTimeline()).toBeUndefined();
        expect(timeline.get()).toEqual([]);
        undoManager.undo();
        applyTimeline();
        expect(KeyframeRegistry.getAllFrames()).toEqual([4,20]);
        row().querySelector(".track-enable").click();
        expect(fov.useEditor).toBe(false);
        expect(view.points).toHaveLength(2);
        undoManager.undo();
        applyTimeline();
        expect(row().querySelector(".track-enable").checked).toBe(true);
        timeline.hide();
        expect(KeyframeRegistry.getAllFrames()).toEqual([]);
    } finally {
        setNodeMan(old);
    }
});

test("media checkboxes show locked video and image panes independently of placement and follow undo and external edits", () => {
    const old = NodeMan;
    const make = (id, isStill) => ({
        id, visible: true, videoData: {frames: 90, isStill}, startOffsetSeconds: 1,
        timelineClip: {locked: true, duration: 10},
        setVisible(value) { this.visible = value; },
        showHideController: {updateDisplay: jest.fn()}, recalculate: jest.fn(),
    });
    const video = make("video", false), video2 = make("video2", true);
    setNodeMan({get: id => ({video, video2})[id]});
    setSit({frames: 100, fps: 10});
    const toggles = () => document.querySelectorAll(".sit-timeline .media-show");
    try {
        timeline.show("dock");
        expect(toggles()).toHaveLength(2);
        expect(toggles()[0].getAttribute("aria-label")).toMatch(/^Show V1/);
        expect(toggles()[1].getAttribute("aria-label")).toMatch(/^Show I2/);
        toggles()[1].click();
        expect(video.visible).toBe(true);
        expect(video2.visible).toBe(false);
        expect(video2.showHideController.updateDisplay).toHaveBeenCalled();
        expect(video2.timelineClip).toEqual({locked: true, duration: 10});
        expect(video2.startOffsetSeconds).toBe(1);
        undoManager.undo();
        expect(toggles()[1].checked).toBe(true);
        expect(video2.recalculate).toHaveBeenCalled();
        undoManager.redo();
        expect(toggles()[1].checked).toBe(false);
        video2.setVisible(true);
        applyTimeline();
        expect(toggles()[1].checked).toBe(true);
    } finally {
        setNodeMan(old);
    }
});

test("switching videos reveals the referenced camera's matching graphs and preserves a manual comparison", () => {
    const old = NodeMan;
    const axis = (x, y) => ({points:[{x,y}], enabled:true});
    const heading = x => ({useEditor:true,editorView:{channels:{
        pan:axis(x,2), tilt:axis(x,3), roll:axis(x,4)
    }}});
    const nodes = {
        lookView:{lookSystem:{cameras:[{cameraIndex:1},{cameraIndex:2,videoIndex:2}]}},
        video:{id:"video",videoData:{frames:30}},
        video2:{id:"video2",startOffsetSeconds:6,videoData:{frames:40}},
        fovEditor:{useEditor:true,editorView:axis(0,1)},
        fovEditor2:{useEditor:true,editorView:axis(60,5)},
        headingEditor:heading(0), headingEditor2:heading(60)
    };
    setNodeMan({get:id=>nodes[id]});
    setSit({frames:100,fps:10});
    par.frame = 81;
    const all = selector => [...document.querySelectorAll(".sit-timeline " + selector)];
    const curves = () => all(".camera-axis.expanded .track-enable").map(c=>c.getAttribute("aria-label"));
    const before = JSON.stringify(nodes);
    try {
        timeline.show("dock");
        expect(all(".inspector strong")[0].textContent).toBe("V2");
        expect(all(".axis-links button")).toHaveLength(8);
        all(".group-title")[0].click();
        for (const i of [0,1,2]) all(".camera-axis .name")[i].click();
        const clip = all(".media canvas")[1];
        all(".media-name")[1].click();
        expect(curves()).toEqual(["Enable Camera 2/FOV","Enable Camera 2/Pan","Enable Camera 2/Tilt"]);
        expect(all(".media canvas")[1]).toBe(clip);
        expect(KeyframeRegistry.getAllFrames()).toEqual([60]);
        expect(all(".camera-axis")).toHaveLength(4);
        expect(all(".inspector strong")[0].textContent).toBe("V2");
        expect(par.frame).toBe(81);
        all(".axis-links button")[3].click();
        expect(all(".camera-axis")).toHaveLength(8);
        expect(curves()).toContain("Enable Camera 1/Roll");
        all(".camera .label button").find(b=>b.textContent==="Fit V2").click();
        expect(all(".camera-axis")).toHaveLength(8);
        expect(all(".inspector strong")[0].textContent).toBe("V2");
        expect(undoManager.undoStack).toHaveLength(0);
        expect(JSON.stringify(nodes)).toBe(before);
    } finally {
        setNodeMan(old);
    }
});

test("marker controls edit the shared store and provider rows navigate live keys independently", () => {
    const old = UndoManager;
    setUndoManager(undoManager);
    let keys = [5, 34, 5, 73, 110];
    KeyframeRegistry.register("tool", {name:"Test tool", getFrames:() => keys});
    try {
        timeline.show("dock");
        const root = document.querySelector(".sit-timeline");
        const mark = [...root.querySelectorAll("button")].find(b => b.textContent === "+ Marker");
        mark.click();
        const field = root.querySelector(".marker-name");
        field.value = "First";
        field.dispatchEvent(new Event("change"));
        expect(TimelineMarkers.list()).toEqual([{frame:12,label:"First"}]);
        undoManager.undo();
        expect(TimelineMarkers.get(12).label).toBe("");
        undoManager.redo();
        applyTimeline();
        const next = () => root.querySelectorAll(".tool-keys button")[1].click();
        next();
        expect(par.frame).toBe(34);
        root.querySelector('button[title="Previous Markers"]').click();
        expect(par.frame).toBe(12);
        keys = [5, 41, 73];
        applyTimeline();
        next();
        expect(par.frame).toBe(41);
        keys = [];
        applyTimeline();
        expect(root.querySelector(".tool-keys")).toBeNull();
        expect(TimelineMarkers.get(12).label).toBe("First");
        expect(timeline.get()).toHaveLength(0);
    } finally {
        KeyframeRegistry.unregister("tool");
        TimelineMarkers.clear();
        setUndoManager(old);
    }
});

test("Scene and Script share the dock height, including a resize made in Script", () => {
    const previous = Globals.scriptedVideo;
    const widget = {attach() {}, draw() {}, hideBottomStrip() {}};
    Globals.scriptedVideo = {
        timeline:widget, activeTab:0, tabs:[{name:"Test"}], _currentT:0, totalDuration:2,
        sitFrameAt:()=>0, selectedEvent:()=>undefined, stopAll() {}, ensureEditor() {}, doParse() {}
    };
    try {
        timeline.show("dock");
        const {editor, scene, script} = widget.panel;
        const {root, content, grip} = editor;
        const height = () => parseFloat(content.style.getPropertyValue("--timeline-height"));
        const start = height();
        editor.footer = {offsetHeight:24};
        editor.layout();
        Object.defineProperty(root, "offsetHeight", {get:() => parseFloat(root.style.height)});
        script.click();
        expect(height()).toBe(start);
        // The scene area is inset by the script editor inside the two sidebars.
        // The timeline still spans both the editor and the scene.
        const bounds = jest.spyOn(content, "getBoundingClientRect").mockReturnValue({
            left:890, bottom:558, width:1280
        });
        content.style.marginLeft = "640px";
        editor.layout();
        expect([root.style.left, root.style.width, root.style.top]).toEqual(["250px", "1920px", "558px"]);
        bounds.mockRestore();
        content.style.marginLeft = "";
        grip.setPointerCapture = jest.fn();
        grip.onpointerdown({pointerId:1, clientY:300});
        grip.onpointermove({clientY:260});
        grip.onlostpointercapture();
        expect(height()).toBe(start + 40);
        scene.click();
        expect(height()).toBe(start + 40);
        script.click();
        expect(height()).toBe(start + 40);
    } finally {
        Globals.scriptedVideo = previous;
    }
});

test.each(["dock", "float"])("the %s script timeline scrubs and wheel-zooms over editable blocks without changing them", mode => {
    const previous = Globals.scriptedVideo;
    const sv = Globals.scriptedVideo = {
        activeTab:0, tabs:[{name:"Test"}], _currentT:110.4, totalDuration:150,
        events:[{type:"wait", line:1, start:0, dur:150, spans:{dur:{start:5,end:8}}}],
        editor:{captureEdit:() => ({text:"wait 150"}), _renderBackdrop() {}, adjustNumberTokenWheel:jest.fn()},
        getScriptText:() => "wait 150", _durTokenForEvent:() => null, _scrubTo:jest.fn(),
        sitFrameAt:() => 802, selectedEvent:() => undefined, stopAll() {}, ensureEditor() {}, doParse() {}
    };
    const widget = sv.timeline = new CScriptTimelineWidget(sv);
    const camera = jest.fn();
    const unregister = getInteractionRouter(document).register({
        id:"camera:lookView", navigation:true, hitTest:() => ({kind:"drag", zIndex:15}),
        hitSurface:() => ({zIndex:15}), begin:camera, wheel:camera
    });
    try {
        timeline.show(mode);
        timeline.showScript();
        const {canvas} = widget.panel;
        Object.defineProperties(canvas, {clientWidth:{value:1918}, clientHeight:{value:287}});
        canvas.getBoundingClientRect = () => ({left:1, top:599, width:1918, height:287});
        widget.draw = jest.fn();
        const pointer = (type, clientX) => canvas.dispatchEvent(new MouseEvent(type, {
            bubbles:true, cancelable:true, clientX, clientY:603, buttons:type === "pointerup" ? 0 : 1
        }));
        pointer("pointerdown", 1416);
        expect(widget._tlDragging).toBe(true);
        pointer("pointermove", 1430);
        pointer("pointerup", 1430);
        expect(widget._tlDragging).toBe(false);
        expect(sv._scrubTo.mock.calls.at(-1)[0]).toBeCloseTo(1429 / 1918 * sv.totalDuration);
        const wheel = options => {
            const event = new WheelEvent("wheel", {bubbles:true, cancelable:true, clientX:480, clientY:710, ...options});
            canvas.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
        };
        const anchor = widget._timeAtX(canvas, 480);
        wheel({deltaY:-100});
        expect(widget.tlZoom).toBeCloseTo(1.5);
        expect(widget._timeAtX(canvas, 480)).toBeCloseTo(anchor);
        expect(canvas.style.cursor).toBe("pointer");
        wheel({deltaY:100, clientY:603}); // ruler
        expect(widget.tlZoom).toBeCloseTo(1);
        wheel({deltaY:-100, ctrlKey:true});
        const offset = widget.tlOffset;
        wheel({deltaX:50});
        expect(widget.tlOffset).toBeGreaterThan(offset);
        wheel({deltaY:-50, shiftKey:true});
        expect(widget.tlOffset).toBeCloseTo(offset);
        expect(widget.tlZoom).toBeCloseTo(1.5);
        expect(sv.editor.adjustNumberTokenWheel).not.toHaveBeenCalled();
        expect(camera).not.toHaveBeenCalled();
    } finally {
        unregister();
        timeline.hide();
        Globals.scriptedVideo = previous;
    }
});

test("hover previews the exact caption even when a helper generated both boxes on one line", () => {
    const previous = Globals.scriptedVideo;
    const events = [
        {line:63, type:"text", start:0, dur:2, text:"First caption"},
        {line:63, type:"text", start:2, dur:2, text:"Second <i>caption</i> & more"},
        {line:64, type:"wait", start:4, dur:2}
    ];
    const sv = Globals.scriptedVideo = {
        activeTab:0, tabs:[{name:"Test"}], events, totalDuration:6, _currentT:1,
        selectedEvent:() => events[0], getScriptText:() => "", sitFrameAt:() => 0,
        editor:{_renderBackdrop() {}}, _durTokenForEvent:() => null,
        stopAll() {}, ensureEditor() {}, doParse() {}
    };
    const widget = sv.timeline = new CScriptTimelineWidget(sv);
    try {
        timeline.showScript();
        const {canvas, detail, caption, line} = widget.panel;
        const selected = detail.textContent;
        Object.defineProperties(canvas, {clientWidth:{value:600}, clientHeight:{value:150}});
        canvas.getBoundingClientRect = () => ({left:0, top:0, width:600, height:150});
        sv.timeMap = () => ({segments:[]});
        const outlines = [];
        const ctx = {
            clearRect() { outlines.length = 0; },
            strokeRect(x) { if (this.strokeStyle === "#ffd24a") outlines.push(x); },
            fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
            save() {}, rect() {}, clip() {}, restore() {}, closePath() {}, fill() {}
        };
        canvas.getContext = () => ctx;
        const hover = clientX => canvas.dispatchEvent(new MouseEvent("pointermove", {
            bubbles:true, clientX, clientY:85
        }));
        hover(100);
        expect(caption.textContent).toBe(events[0].text);
        hover(300);
        expect(caption.textContent).toBe(events[1].text);
        expect(outlines).toEqual([201]);
        expect(caption.children).toHaveLength(0);
        expect(detail.textContent).toBe(selected);
        expect(line.hidden).toBe(false);
        expect(sv._currentT).toBe(1);
        hover(500);
        expect(caption.textContent).toBe("");
        hover(100);
        canvas.dispatchEvent(new MouseEvent("pointerleave"));
        expect(caption.textContent).toBe("");
    } finally {
        timeline.hide();
        Globals.scriptedVideo = previous;
    }
});

test("an editor click outlines a continuous camera move even at sub-pixel beat widths", () => {
    const beats = Array.from({length:100}, (_, i) => ({
        type:"ride", line:15, start:1 + i / 100, dur:.01, _lane:0
    }));
    const sv = {
        _currentT:1, totalDuration:10, _selectedFromEditor:true, selectedEvent:() => beats[0],
        cameraBeats:beats, events:[...beats, {...beats[0], start:2, line:16}, {...beats[0], start:3}]
    };
    const widget = new CScriptTimelineWidget(sv);
    const outlines = [];
    const ctx = {
        strokeRect(x, y, width) { if (this.strokeStyle === "#ffffff") outlines.push([x, width]); },
        clearRect() {}, fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {},
        stroke() {}, closePath() {}, fill() {}
    };
    const canvas = {clientWidth:500, clientHeight:40, getContext:() => ctx};
    widget._drawTimelineTo(canvas);
    expect(outlines).toEqual([[51.5, 47]]);
    sv._selectedFromEditor = false;
    widget._drawTimelineTo(canvas);
    expect(outlines.at(-1)).toEqual([51.5, 3]);
});

test("clicks reveal script blocks, while duration edits, offset drags and scrubbing stay in the timeline", () => {
    const previous = Globals.scriptedVideo;
    const events = [
        {type:"wait", line:1, start:0, dur:2},
        {type:"text", line:2, start:2, dur:2, spans:{dur:{start:13, end:14}}}
    ];
    const text = 'wait 2\n& text "cap" 2';
    const editor = {
        selectLine:jest.fn(), captureEdit:() => ({text}), _renderBackdrop() {},
        ensureOffsetToken:jest.fn(() => ({start:1, end:1})), setNumberToken:jest.fn()
    };
    const sv = Globals.scriptedVideo = {
        editor, events, activeTab:0, tabs:[{name:"Test"}], totalDuration:6, _currentT:0,
        sitFrameAt:() => 0, getScriptText:() => text, selectedEvent:() => null, selectEvent:jest.fn(),
        _scrubTo:jest.fn(), _durTokenForEvent:() => null, stopAll() {}, ensureEditor() {}, doParse() {}
    };
    const widget = sv.timeline = new CScriptTimelineWidget(sv);
    widget._drawTimelineTo = jest.fn();
    try {
        timeline.showScript();
        const {canvas} = widget.panel;
        Object.defineProperties(canvas, {clientWidth:{value:600}, clientHeight:{value:150}});
        canvas.getBoundingClientRect = () => ({left:0, top:0, width:600, height:150});
        const gesture = (x, dx = 0, y = 85) => {
            for (const type of ["pointerdown", "pointermove", "pointerup"]) {
                canvas.dispatchEvent(new MouseEvent(type, {bubbles:true, cancelable:true,
                    clientX:type === "pointerdown" ? x : x + dx, clientY:y, buttons:type === "pointerup" ? 0 : 1}));
            }
        };
        gesture(100);
        expect(sv.selectEvent).toHaveBeenCalledWith(events[0]);
        expect(editor.selectLine).toHaveBeenLastCalledWith(1);
        gesture(300, 2);
        expect(editor.selectLine).toHaveBeenLastCalledWith(2);
        expect(sv._scrubTo).toHaveBeenLastCalledWith(2);
        gesture(398);
        expect(editor.selectLine).toHaveBeenCalledTimes(3);
        expect(editor.ensureOffsetToken).not.toHaveBeenCalled();
        expect(editor.setNumberToken).not.toHaveBeenCalled();
        gesture(398, 50);
        expect(editor.setNumberToken).toHaveBeenCalledWith(1, events[1].spans.dur, expect.closeTo(2.5), .1);
        gesture(300, 10);
        expect(editor.ensureOffsetToken).toHaveBeenCalledTimes(1);
        gesture(280, 0, 4);
        gesture(0, 100);
        expect(editor.selectLine).toHaveBeenCalledTimes(3);
    } finally {
        timeline.hide();
        Globals.scriptedVideo = previous;
    }
});

test("a shared JS duration shows all linked edges and commits a single undoable edit at the playhead", async () => {
    const previous = Globals.scriptedVideo;
    const previousUndo = UndoManager;
    const source = 'function shot(d) { text("Shared", d); return wait(d); }\nat(3, () => text("Fixed", .5));\nawait shot(2); text("Separate", 2);';
    let text = source, selected;
    const editor = {
        captureEdit:() => ({text}), _renderBackdrop() {},
        restoreEdit:async state => { text = state.text; },
        setNumberToken:jest.fn((row, span, value) => { text = replaceNumberSpan(text, row, span, value).text; })
    };
    const model = await runScriptJS(text);
    const sv = Globals.scriptedVideo = {
        ...model, editor, activeTab:0, tabs:[{name:"Test"}], _currentT:2, _numLanes:model.numLanes,
        _parsedScript:source, getScriptText:() => text, sitFrameAt:() => 0, timeMap:() => ({segments:[]}),
        async previewTimeline(script) {
            const r = await runScriptJS(script);
            return {...this, ...r, _numLanes:r.numLanes};
        },
        selectedEvent:() => selected, selectEvent:e => { selected = e; },
        _scrubTo:jest.fn(), _durTokenForEvent:() => null, stopAll() {}, ensureEditor() {}, doParse() {}
    };
    const widget = sv.timeline = new CScriptTimelineWidget(sv);
    setUndoManager(undoManager);
    try {
        timeline.showScript();
        const {canvas, linked, duration} = widget.panel;
        Object.defineProperties(canvas, {clientWidth:{value:600}, clientHeight:{value:160}});
        canvas.getBoundingClientRect = () => ({left:0, top:0, width:600, height:160});
        const outlines = [], labels = [], positions = new Map();
        const ctx = {
            clearRect() { outlines.length = labels.length = 0; positions.clear(); },
            strokeRect(x, y, w) { if (this.strokeStyle === "#65f5ff") outlines.push([x,y,w]); },
            fillText(label, x) { labels.push(label); positions.set(label.split("  ·")[0], x); },
            measureText:() => ({width:108}),
            fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
            save() {}, rect() {}, clip() {}, restore() {}, closePath() {}, fill() {}
        };
        canvas.getContext = () => ctx;
        const {padTop, laneH, gap} = widget._timelineGeom(canvas);
        const pointer = (type, clientX, buttons = 1) => canvas.dispatchEvent(new MouseEvent(type, {
            bubbles:true, cancelable:true, clientX, clientY:padTop + 10, buttons
        }));
        pointer("pointermove", 301, 0);
        expect(labels).toContain("2s · 2 linked blocks");
        expect(outlines).toEqual([[1,padTop+1,298], [1,padTop+laneH+gap+1,298]]);
        pointer("pointerdown", 301);
        pointer("pointermove", 330);
        pointer("pointermove", 376);
        await widget._durationDrag.pending;
        expect(widget._timelineGeom(canvas)).toMatchObject({total:4.5, span:4});
        expect(positions.get('"Separate"')).toBe(380);
        expect(positions.get('"Fixed"')).toBe(455);
        expect(sv.totalDuration).toBe(4);
        expect(duration.value).toBe("2.5");
        expect(linked.hidden).toBe(false);
        expect(linked.textContent).toBe("2 linked blocks");
        expect(labels).toContain("2.5s · 2 linked blocks");
        expect(outlines.map(o => o[2])).toEqual([373,373]);
        expect(text).toBe(source);
        pointer("pointerup", 376, 0);
        expect(sv._scrubTo).not.toHaveBeenCalled();
        expect(editor.setNumberToken).toHaveBeenCalledTimes(1);
        expect(text).toBe(source.replace("shot(2)", "shot(2.5)"));
        expect(undoManager.undoStack).toHaveLength(1);
        undoManager.undo();
        expect(text).toBe(source);
        undoManager.redo();
        expect(text).toBe(source.replace("shot(2)", "shot(2.5)"));
    } finally {
        setUndoManager(previousUndo);
        timeline.hide();
        Globals.scriptedVideo = previous;
    }
});

test("a zoomed final block can grow past the canvas, shrink to 0.1s or be cancelled", () => {
    const seg = {type:"wait", line:1, start:8, dur:2, spans:{dur:{start:5,end:6}}};
    const setNumberToken = jest.fn();
    const sv = {totalDuration:10, events:[seg], editor:{setNumberToken}};
    const widget = new CScriptTimelineWidget(sv);
    widget.tlZoom = 2;
    widget.tlOffset = 5;
    const canvas = {clientWidth:500, clientHeight:120, style:{}};
    const drag = (x, reason) => {
        widget._beginDurationDrag(canvas, {clientX:499, preventDefault() {}}, seg);
        widget._gestureMove({clientX:x});
        widget._gestureEnd(null, reason);
    };
    drag(650, "rollback");
    expect(setNumberToken).not.toHaveBeenCalled();
    drag(599, "released");
    expect(setNumberToken).toHaveBeenLastCalledWith(0, seg.spans.dur, 3, .1);
    drag(100, "released");
    expect(setNumberToken).toHaveBeenLastCalledWith(0, seg.spans.dur, .1, .1);
    sv._parsedScript = "wait 2";
    sv.getScriptText = () => "// stale\nwait 2";
    drag(650, "released");
    expect(setNumberToken).toHaveBeenCalledTimes(2);
});

test("switching to output seconds keeps script editing separate from scene seek and animation", () => {
    const previous = Globals.scriptedVideo;
    const widget = {attach:jest.fn(), draw:jest.fn(), hideBottomStrip:jest.fn()};
    let text = "wait 2";
    const sv = Globals.scriptedVideo = {
        timeline:widget, editor:{
            captureEdit:() => ({text}), restoreEdit:e => { text = e.text; },
            setNumberToken:(_line, _span, value) => { text = "wait " + value; }
        },
        activeTab:0, tabs:[{name:"Test"}], _currentT:1, totalDuration:2,
        sitFrameAt:t => 90 - t * 10, selectedEvent:() => ({type:"wait", start:0, line:1, dur:2, spans:{dur:[5,6]}}),
        stopAll:jest.fn(), _scrubTo:jest.fn(), ensureEditor:jest.fn(), doParse:jest.fn()
    };
    try {
        timeline.showScript();
        const p = widget.panel;
        expect(p.clock.textContent).toContain("Scene f80");
        expect(p.editor.root.classList.contains("script-mode")).toBe(true);
        p.time.value = "1.75";
        p.time.dispatchEvent(new Event("change"));
        expect(sv._scrubTo).toHaveBeenCalledWith(1.75);
        expect(par.frame).toBe(12);
        p.duration.value = "4";
        p.duration.dispatchEvent(new Event("change"));
        expect(text).toBe("wait 4");
        undoManager.undo();
        expect(text).toBe("wait 2");
        p.scene.click();
        expect(sv.stopAll).toHaveBeenCalled();
        expect(p.editor.root.classList.contains("script-mode")).toBe(false);
        expect(timeline.get()).toHaveLength(0);
        timeline.hide();
        expect(widget.panel).toBeNull();
    } finally {
        Globals.scriptedVideo = previous;
    }
});

test("the mapped frame strip scrubs in output time and shares geometry with the event handles", () => {
    const event = {type:"wait", line:1, start:4, dur:6};
    const w = new CScriptTimelineWidget({totalDuration:16, events:[event], _numLanes:2});
    const canvas = {clientWidth:1280, clientHeight:160, getBoundingClientRect:() => ({left:100, top:200})};
    w.panel = {canvas};
    w.tlZoom = 2;
    w.tlOffset = 3;
    const g = w._timelineGeom(canvas);
    expect(g.padTop).toBeGreaterThan(g.rulerH);
    expect(w._timeAtX(canvas, 100 + g.x(6))).toBeCloseTo(6);
    const right = 100 + g.x(10) - 2;
    expect(w._hitAtTimeline(canvas, right, 200 + g.rulerH + 3)).toBeNull();
    expect(w._hitAtTimeline(canvas, right, 200 + g.padTop + 3)).toMatchObject({seg:event, part:"right"});
});

test("a focused native range can open Large slider for the source controller", () => {
    const group = createNativeControlGroup(document.body);
    try {
        const source = gui.add({gain:2}, "gain", 0, 10, .1).name("Gain");
        const row = mirrorControl(source, group);
        row.$slider.focus();
        expect(rightClick(row.$slider)).toContain("Large slider");
        popup.controllers.find(c => c.property === "largeSlider").$button.click();
        expect(document.querySelector(".sitrec-bigslider-title").textContent).toBe("Gain");
    } finally {
        group.destroy();
    }
});

test("a native checkbox mirror keys the original control", () => {
    const group = createNativeControlGroup(document.body);
    try {
        const state = {visible:true};
        const row = mirrorControl(allowAnimation(gui.add(state, "visible")), group);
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

test("a new slider stays manual even when its label, node and saved fields claim it is animated", () => {
    const prior = NodeMan;
    const state = {id:"focus", value:0, animatable:true};
    setNodeMan({get:id => id === state.id ? state : undefined});
    const callback = jest.fn();
    const c = gui.addFolder("Rendering Effects").add(state, "value", 0, 5, .01).name("Defocus").onChange(callback);
    c.animatable = true;
    const spec = {menu:"effects",path:"Rendering Effects/Defocus",node:"focus",property:"value",
        kind:"number",animatable:true,keys:[[0,2]]};
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        expect(timeline.targets("Defocus")).toEqual([]);
        expect(rightClick(c.$name)).not.toContain("Add to Animation timeline");
        expect(() => timeline.set(spec)).toThrow("Missing control");
        expect(() => timeline.key(spec, 12, 3)).toThrow("Missing control");
        for (const source of [PROVENANCE.LOCAL, PROVENANCE.EXTERNAL]) {
            setSitchProvenance(source);
            loadTimeline([spec]);
            applyTimeline();
            expect(timeline.get()).toEqual([]);
        }
        expect(callback).not.toHaveBeenCalled();
        expect(state.value).toBe(0);
    } finally {
        warn.mockRestore();
        setNodeMan(prior);
    }
});

test("timeline animation cannot change application preferences, even from a saved file", () => {
    const prefs = {betaProgram:false, fpsLimit:60};
    const callback = jest.fn();
    const app = guiMenus.main = new GUI({container:document.body, autoPlace:false});
    app._menuId = "main";
    const folder = app.addFolder("Settings");
    const toggle = folder.add(prefs,"betaProgram").name("Use Beta updates").onChange(callback);
    folder.add(prefs,"fpsLimit",1,144,1).onChange(callback);
    const spec = {menu:"main",path:"Settings/Use Beta updates",keys:[[0,true]]};
    const warn = jest.spyOn(console,"warn").mockImplementation(() => {});
    try {
        expect(timeline.targets("Beta updates")).toHaveLength(0);
        expect(() => timeline.set(spec)).toThrow("Missing control");
        loadTimeline([spec, {menu:"main",path:"Settings/fpsLimit",keys:[[0,20]]}]);
        applyTimeline();
        expect(callback).not.toHaveBeenCalled();
        expect(prefs).toEqual({betaProgram:false, fpsLimit:60});
        toggle.setValue(true);
        expect(callback).toHaveBeenCalledWith(true);
    } finally {
        warn.mockRestore();
        app.destroy();
        delete guiMenus.main;
    }
});

test("spotlight cone keys survive a local restore and change only the cone display", () => {
    const prior = {nodes:NodeMan, synth:Synth3DManager, files:FileManager, objects:guiMenus.objects, dirty:Globals.sitchDirty};
    const nodes = new Map();
    const ground = jest.spyOn(CNodeSpotlight.prototype, "groundAltitude").mockReturnValue(0);
    let light;
    try {
        setSit({fps:10, frames:100});
        setNodeMan({get:id=>nodes.get(id), add:(id,n)=>nodes.set(id,n)});
        setFileManager({removeExportButton() {}});
        setSynth3DManager({spotlights:{projectors:new Map(), rebuild() {}}, iterateClouds() {}});
        guiMenus.objects = gui.addFolder("Objects");
        light = new CNodeSpotlight({id:"spotlight_1", lat:0, lon:0, container:new Group()});
        const targets = timeline.targets(light.id);
        expect(targets.map(t => t.property)).toEqual(["showCones"]);
        const initial = light.serialize();
        timeline.set({...targets[0], keys:[[0,false],[30,true],[80,false]]});
        function check(frame, visible) {
            par.frame = frame;
            applyTimeline();
            expect(light.beams.every(b => b.cone.visible === visible)).toBe(true);
            expect(light.serialize()).toEqual({...initial, showCones:visible});
        }
        Globals.sitchDirty = false;
        check(29, false);
        check(30, true);
        const saved = light.serialize();
        const tracks = serializeTimeline();
        disposeTimeline();
        light.dispose();
        light = new CNodeSpotlight({...saved, container:new Group()});
        loadTimeline(tracks);
        check(80, false);
        check(79, true);
        check(0, false);
        expect(Globals.sitchDirty).toBe(false);
        check(50, true);
        timeline.remove(targets[0]);
        expect(light.showCones).toBe(false);
    } finally {
        disposeTimeline();
        light?.dispose();
        ground.mockRestore();
        setNodeMan(prior.nodes);
        setFileManager(prior.files);
        setSynth3DManager(prior.synth);
        guiMenus.objects = prior.objects;
        Globals.sitchDirty = prior.dirty;
    }
});

test("scene keys can change visibility without scheduling a preference save", () => {
    const saver = new SettingsSaver(5000);
    saver.lastSaveTime = Date.now();
    const box = {visible:false};
    const control = allowAnimation(gui.add(box,"visible")).onFinishChange(() => saver.save());
    try {
        timeline.set({menu:"effects", path:"visible", keys:[[0,true],[20,false]]});
        expect(box.visible).toBe(true);
        par.frame = 20;
        applyTimeline();
        expect(box.visible).toBe(false);
        expect(saver.saveTimer).toBeFalsy();
        control.setValue(true);
        control._callOnFinishChange();
        expect(saver.saveTimer).toBeTruthy();
        const pending = saver.saveTimer;
        par.frame = 0;
        applyTimeline();
        par.frame = 20;
        applyTimeline();
        expect(saver.saveTimer).toBe(pending);
    } finally {
        clearTimeout(saver.saveTimer);
    }
});


test("source choice stays manual while wind speed and direction remain animatable", () => {
    const prior = NodeMan;
    const wind = {id:"windField",source:"manual",sourceLocal:"manual",sourceSeparate:false};
    const manual = {from:0,speedInUnit:10};
    const changed = jest.fn();
    setNodeMan({get:id=>id === wind.id ? wind : undefined});
    const warn = jest.spyOn(console,"warn").mockImplementation(() => {});
    try {
        const source = gui.add(wind,"source",["manual","gfs"]).onChange(changed);
        gui.add(wind,"sourceLocal",["manual","gfs"]).onChange(changed);
        gui.add(wind,"sourceSeparate").onChange(changed);
        allowAnimation(gui.add(manual,"from",0,359,1));
        allowAnimation(gui.add(manual,"speedInUnit",0,100,1));
        const saved = ["source","sourceLocal","sourceSeparate"].map(property =>
            ({menu:"effects",path:property,node:"windField",property,keys:[[0,property === "sourceSeparate" ? true : "gfs"]]}));
        expect(timeline.targets("source").filter(t => t.node === wind.id)).toHaveLength(0);
        expect(() => timeline.set(saved[0])).toThrow("Missing control");
        loadTimeline([...saved,{menu:"effects",path:"from",keys:[[0,183]]},{menu:"effects",path:"speedInUnit",keys:[[0,32]]}]);
        applyTimeline();
        expect(changed).not.toHaveBeenCalled();
        expect(manual).toEqual({from:183,speedInUnit:32});
        source.setValue("gfs");
        expect(changed).toHaveBeenCalledWith("gfs");
    } finally {
        warn.mockRestore();
        setNodeMan(prior);
    }
});

test("free scene windows move and resize in fractions and keep a linked video aspect ratio", () => {
    const prior = NodeMan;
    const v = {id:"video", showHideName:"Video", visible:true, left:.5, top:.25, width:-1.8, height:.5};
    setNodeMan({get:id => id === v.id ? v : undefined});
    guiMenus.windowLayout = gui.addFolder("Window Layout");
    v.showHideController = gui.add(v,"visible");
    try {
        addWindowControls(v);
        expect(timeline.targets("Window Layout/Video").map(t => t.property)).toEqual(["left","top","height"]);
        const motions = [
            ["left", .1, .7], ["top", .2, .4], ["height", .6, .8], ["visible", false, true]
        ];
        for (const [property,a,b] of motions) {
            timeline.set({node:"video", property, keys:[[0,a],[40,b]]});
        }
        const saved = serializeTimeline();
        loadTimeline(saved);
        par.frame = 20;
        applyTimeline();
        expect(v.left).toBeCloseTo(.4);
        expect(v.top).toBeCloseTo(.3);
        expect(v.height).toBeCloseTo(.7);
        expect(v.visible).toBe(false);
        expect(v.width).toBe(-1.8);
        par.frame = 40;
        applyTimeline();
        expect(v.visible).toBe(true);
        for (const item of saved) timeline.remove(item);
        expect(v).toMatchObject({left:.5,top:.25,width:-1.8,height:.5,visible:true});
        const overlay = {overlayView:v,showHideController:v.showHideController};
        addWindowControls(overlay);
        expect(overlay.windowControls).toBeUndefined();
    } finally {
        delete guiMenus.windowLayout;
        setNodeMan(prior);
    }
});

test("registration is tied to the live binding and never opens plain text or preferences", () => {
    const c = allowAnimation(gui.add({value:3},"value"));
    expect(canAnimate(c)).toBe(true);
    c.disable();
    expect(canAnimate(c)).toBe(false);
    c.enable();
    c.object = {value:3};
    expect(canAnimate(c)).toBe(false);
    expect(canAnimate(allowAnimation(gui.add({caption:"text"},"caption")))).toBe(false);
    const settings = Globals.settings;
    try {
        Globals.settings = {fpsLimit:60};
        allowAnimation(gui.add(Globals.settings, "fpsLimit")).name("Amount");
        expect(timeline.targets("Amount")).toEqual([]);
        expect(() => timeline.set({menu:"effects",path:"Amount",keys:[[0,30]]})).toThrow();
        expect(Globals.settings.fpsLimit).toBe(60);
    } finally {
        Globals.settings = settings;
    }
});

test("nested and failed animation callbacks release the save guard", () => {
    expect(() => applyAnimatedChange(() => {
        applyAnimatedChange(() => expect(applyingAnimation).toBe(true));
        expect(applyingAnimation).toBe(true);
        throw new Error("failed change");
    })).toThrow("failed change");
    expect(applyingAnimation).toBe(false);
});

test("actual render passes register their direct controls and leave unrelated inputs and wind sources manual", () => {
    const prior = {nodes:NodeMan, units:Units, effects:guiMenus.renderingEffects, gui:Globals.defaultGui};
    const nodes = new Map();
    try {
        setUnits({units:"imperial", speed:{toM:.44704, abbrev:"mph"}});
        setNodeMan({get:id=>nodes.get(id), exists:id=>nodes.has(id), add:(id,n)=>nodes.set(id,n), list:{}});
        const folder = guiMenus.renderingEffects = gui.addFolder("Rendering Effects");
        const input = (id, desc, extra={}) => {
            const n = new CNodeGUIValue({id,desc,value:1,start:0,end:10,step:.01,...extra}, folder);
            n.recalculateCascade = jest.fn();
            return n;
        };
        const focus = input("focus", "Defocus");
        const gamma = input("gamma", "TV Gamma");
        const linked = input("linked", "Linked");
        linked.link = focus;
        const callback = input("callback", "Callback", {onChange:jest.fn()});
        const other = input("other", "Unrecognized");
        expect(canAnimate(focus.guiEntry)).toBe(false);
        new CNodeEffect({id:"lookView_hBlur", effectName:"hBlur", inputs:{h:focus}});
        new CNodeEffect({id:"lookView_Levels", effectName:"Levels",
            inputs:{gamma, inputBlack:linked, inputWhite:callback, other}});
        expect([focus,gamma,linked,callback,other].map(n=>canAnimate(n.guiEntry))).toEqual([true,true,false,false,false]);
        for (const name of ["Defocus", "TV Gamma"]) {
            const [target] = timeline.targets("Rendering Effects/"+name);
            timeline.set({...target, keys:[[0,1],[24,4]]});
        }
        expect(focus.value).toBe(2.5);
        expect(gamma.value).toBe(2.5);
        expect(callback.onChange).not.toHaveBeenCalled();
        const wind = new CNodeWind({id:"targetWind", name:"Target", from:212, knots:16}, gui);
        expect(canAnimate(wind.guiFrom)).toBe(true);
        expect(canAnimate(wind.guiKnots)).toBe(true);
        expect(canAnimate(wind.guiOverride)).toBe(false);
        for (const track of timeline.get()) expect(timeline.remove(track)).toBe(true);
        expect(focus.value).toBe(1);
        expect(gamma.value).toBe(1);
    } finally {
        setNodeMan(prior.nodes);
        setUnits(prior.units);
        guiMenus.renderingEffects = prior.effects;
        Globals.defaultGui = prior.gui;
    }
});
