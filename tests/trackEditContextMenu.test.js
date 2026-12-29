/** @jest-environment jsdom */
// Control points and tracks have edit actions. Bare ground exits the active editor.
import {AlwaysDepth, BufferAttribute, Group, LessDepth, PerspectiveCamera, Vector3} from "three";

window.matchMedia ??= () => ({matches: false, addEventListener() {}, removeEventListener() {}});
jest.mock("../src/Globals", () => {
    const state = {isMobile: true};
    const custom = {showTrackEditingMenu: jest.fn(), showTrackMenu: jest.fn(), showNodeEditMenu: jest.fn(), showGroundContextMenu: jest.fn()};
    const tracks = {objectForTrack: jest.fn(() => null), iterate() {}};
    const nodes = {iterate() {}, get: () => null, exists: jest.fn(() => false)};
    const inert = new Proxy({}, {get: (_, key) => key === "then" ? undefined : inert});
    return new Proxy({}, {get: (_, key) => key === "Globals" ? state
        : key === "CustomManager" ? custom : key === "Sit" ? {isCustom: true}
        : key === "TrackManager" ? tracks
        : key === "NodeMan" ? nodes
        : () => inert});
});
jest.mock("../src/UndoManager", () => ({undoManager: {add: jest.fn()}}));
jest.mock("../src/CViewManager", () => ({ViewMan: {iterateVisibleIncludingOverlays() {}, screenOffsetX: 0}}));
jest.mock("../src/raycastGround", () => ({raycastLocalGround: jest.fn()}));

const {Globals, CustomManager, TrackManager, NodeMan} = require("../src/Globals");
const {par} = require("../src/par");
const {raycastLocalGround} = require("../src/raycastGround");
const ViewUtils = require("../src/ViewUtils");
const {menuMethods} = require("../src/CustomManagerMenus");
// The real rule for which folder an object's menu mirrors, so the fakes below cannot drift from it.
CustomManager.nodeEditFolder = require("../src/CustomManagerMirror").mirrorMethods.nodeEditFolder;
const {mouseMethods} = require("../src/nodes/CNodeView3DMouse");
const {exitTrackEditMode, hasOpenContextMenu} = require("../src/TrackEditMode");

let actions, menu, createStandaloneMenu;
beforeEach(() => {
    actions = [];
    menu = {destroy: jest.fn(), open: jest.fn(), add: (data, key) => {
        const action = {run: data[key], enabled: true}; actions.push(action);
        const controller = {name: label => { action.label = label; return controller; },
            tooltip: () => controller, disable: () => { action.enabled = false; }};
        return controller;
    }};
    createStandaloneMenu = jest.fn(() => menu);
    Globals.menuBar = {createStandaloneMenu};
});
afterEach(() => { Globals.editingTrack = null; });

function editedTrack(frames = [0, 100]) {
    const splineEditor = {enable: true, frameNumbers: frames, insertPointWithUndo: jest.fn()};
    const trackOb = {
        menuText: "synth", splineEditor, setEditMode: jest.fn(),
        splineEditorNode: {array: Array.from({length: 200}, (_, i) => ({position: new Vector3(i, 0, 0)}))},
    };
    Globals.editingTrack = trackOb;
    return trackOb;
}

const labels = () => actions.map(a => a.label);

test("with the playhead off a point, the edit menu adds a point here or on the track", () => {
    const trackOb = editedTrack();
    par.frame = 40;
    const ground = new Vector3(5, 6, 7);
    menuMethods.showTrackEditingMenu(10, 20, ground);

    expect(createStandaloneMenu.mock.calls[0].slice(3)).toEqual([true, true]);
    expect(labels()).toEqual(["Add Point Here (Frame 40)", "Add Point on Track (Frame 40)", "Show Track Menu", "Exit Edit Mode"]);
    expect(actions.every(a => a.enabled)).toBe(true);

    actions[0].run();
    expect(trackOb.splineEditor.insertPointWithUndo).toHaveBeenLastCalledWith(40, ground);
    actions[1].run();
    expect(trackOb.splineEditor.insertPointWithUndo.mock.calls[1][1].x).toBe(40);
});

test("with the playhead on a point, the edit menu moves that point, and never deletes", () => {
    const trackOb = editedTrack();
    par.frame = 100;
    const ground = new Vector3(1, 2, 3);
    menuMethods.showTrackEditingMenu(10, 20, ground);

    expect(labels()).toEqual(["Move Point 100 Here", "Show Track Menu", "Exit Edit Mode"]);
    actions[0].run();
    expect(trackOb.splineEditor.insertPointWithUndo).toHaveBeenCalledWith(100, ground);
});

test("over the sky, ground placement is disabled rather than hidden", () => {
    editedTrack();
    par.frame = 40;
    menuMethods.showTrackEditingMenu(10, 20, null);
    expect(labels()).toEqual(["Add Point Here (Frame 40)", "Add Point on Track (Frame 40)", "Show Track Menu", "Exit Edit Mode"]);
    expect(actions.map(a => a.enabled)).toEqual([false, true, true, true]);
});

test("the edit menu opens the track's menu, and its object's menu when it has one, in edit mode", () => {
    const trackOb = Object.assign(editedTrack(), {trackID: "synthTrack", guiFolder: {}});
    const object = {id: "synthObject", gui: {}};
    TrackManager.objectForTrack.mockReturnValueOnce(object);
    par.frame = 40;
    menuMethods.showTrackEditingMenu(10, 20, null);
    expect(TrackManager.objectForTrack).toHaveBeenCalledWith(trackOb);
    expect(labels()).toEqual(["Add Point Here (Frame 40)", "Add Point on Track (Frame 40)",
        "Show Track Menu", "Show Object Menu", "Exit Edit Mode"]);

    actions[2].run();
    expect(menu.destroy).toHaveBeenCalledTimes(1);
    expect(CustomManager.showTrackMenu).toHaveBeenCalledWith(
        {trackID: "synthTrack", guiFolder: trackOb.guiFolder, trackOb}, 10, 20);
    actions[3].run();
    expect(CustomManager.showNodeEditMenu).toHaveBeenCalledWith(object, 10, 20);
    expect(trackOb.setEditMode).not.toHaveBeenCalled();
});

test("a menu that is already open gets no item; the track's and the object's can be open together", () => {
    const trackOb = Object.assign(editedTrack(), {trackID: "synthTrack", guiFolder: {}});
    const object = {id: "synthObject", gui: {}};
    TrackManager.objectForTrack.mockReturnValue(object);
    par.frame = 40;
    const trackPanel = {_mirrorSource: trackOb.guiFolder, destroy: jest.fn()};
    const objectPanel = {_mirrorSource: object.gui, destroy: jest.fn()};
    const showWith = (...panels) => {
        actions = [];
        Globals.menuBar.persistentMenus = new Set(panels);
        menuMethods.showTrackEditingMenu(10, 20, null);
        return labels().slice(2, -1);   // between the point items and Exit Edit Mode
    };
    try {
        expect(showWith(trackPanel)).toEqual(["Show Object Menu"]);
        CustomManager.showNodeEditMenu.mockClear();
        actions[2].run();
        // The object's panel opens beside the track's; nothing closes it.
        expect(trackPanel.destroy).not.toHaveBeenCalled();
        expect(CustomManager.showNodeEditMenu).toHaveBeenCalledWith(object, 10, 20);

        expect(showWith(objectPanel)).toEqual(["Show Track Menu"]);
        expect(showWith(trackPanel, objectPanel)).toEqual([]);
        expect(showWith()).toEqual(["Show Track Menu", "Show Object Menu"]);
    } finally { TrackManager.objectForTrack.mockReturnValue(null); }
});

test("Exit Edit Mode goes through the track's own setter", () => {
    const trackOb = editedTrack();
    par.frame = 40;
    menuMethods.showTrackEditingMenu(10, 20, null);
    actions.at(-1).run();
    expect(trackOb.setEditMode).toHaveBeenCalledWith(false);
});

test("exitTrackEditMode clears all three pieces of state on a track without a setter", () => {
    const trackOb = {editMode: true, splineEditor: {setEnable: jest.fn()}};
    Globals.editingTrack = trackOb;
    expect(exitTrackEditMode()).toBe(true);
    expect(trackOb.editMode).toBe(false);
    expect(trackOb.splineEditor.setEnable).toHaveBeenCalledWith(false);
    expect(Globals.editingTrack).toBe(null);
    expect(exitTrackEditMode()).toBe(false);
});

test("Escape waits for a context menu, but not for a persistent panel", () => {
    Globals.menuBar = {activePersistentMenu: {}, activeContextMenu: null};
    expect(hasOpenContextMenu()).toBe(false);
    Globals.menuBar.activeContextMenu = {};
    expect(hasOpenContextMenu()).toBe(true);
});

describe("right-click routing in a 3D view", () => {
    let view, inView;
    beforeEach(() => {
        CustomManager.showTrackEditingMenu.mockClear();
        inView = jest.spyOn(ViewUtils, "mouseInViewOnly").mockReturnValue(true);
        view = Object.assign(Object.create(mouseMethods), {
            mouseEnabled: true, camera: {}, raycaster: {setFromCamera: jest.fn()},
            pickContextTarget: jest.fn(() => ({track: {trackID: "other"}})), showTrackMenu: jest.fn(),
        });
    });
    afterEach(() => inView.mockRestore());

    const rightClick = () => view.onContextMenuInner({preventDefault() {}, stopPropagation() {}}, 50, 60);

    test("a click that closes a panel can switch targets without reopening Ground or the same track", () => {
        const folder = {};
        const click = {preventDefault() {}, stopPropagation() {}};
        Globals.menuBar.dismissedContextMenus = new WeakMap([[click, [{_mirrorSource: folder}]]]);
        const open = jest.spyOn(view, "openPickedMenu").mockImplementation(() => {});
        for (const pick of [{ground: true}, {track: {guiFolder: folder}}, null]) {
            view.pickContextTarget.mockReturnValue(pick);
            raycastLocalGround.mockReturnValue(null);
            view.onContextMenuInner(click, 50, 60);
        }
        expect(open).not.toHaveBeenCalled();
        const another = {track: {guiFolder: {}}};
        view.pickContextTarget.mockReturnValue(another);
        view.onContextMenuInner(click, 50, 60);
        expect(open).toHaveBeenCalledWith(another, click, 50, 60);
    });

    test.each([
        ["Main", false, false],
        ["fixed Look", true, false],
        ["Free Look", true, true],
    ])("%s opens a track panel only on a context click", (_, isLookView, freeLook) => {
        Globals.editingTrack = null;
        Object.assign(view, {id: isLookView ? "lookView" : "mainView", isLookView, cameraNode: {freeLook}});
        view.camera.updateMatrixWorld = jest.fn();
        const inside = jest.spyOn(ViewUtils, "mouseInRenderedView").mockReturnValue(true);
        try {
            view.onMouseUp({button: 0}, 50, 60);
            expect(view.showTrackMenu).not.toHaveBeenCalled();
            rightClick();
            expect(view.showTrackMenu).toHaveBeenCalledWith({trackID: "other"}, expect.anything());
        } finally {
            inside.mockRestore();
        }
    });

    test("Shift picks terrain through a track in edit mode, falling through over the sky", () => {
        editedTrack();
        Object.assign(view, {id: "lookView", visible: true, leftPx: 0, topPx: 0, widthPx: 100, heightPx: 100});
        view.camera.updateMatrixWorld = jest.fn();
        const ground = new Vector3(1, 2, 3);
        raycastLocalGround.mockReturnValueOnce({point: ground}).mockReturnValueOnce(null);
        expect(view.tryGroundContextMenu(50, 60)).toBe(true);
        expect(raycastLocalGround).toHaveBeenLastCalledWith(view.raycaster);
        expect(CustomManager.showGroundContextMenu).toHaveBeenCalledWith(50, 60, ground, "lookView", {throughObjects: true});
        expect(view.tryGroundContextMenu(50, 60)).toBe(false);
        expect(CustomManager.showGroundContextMenu).toHaveBeenCalledTimes(1);
    });

    test("in edit mode, a track under the pointer opens the edit menu, not the track panel", () => {
        editedTrack();
        const ground = new Vector3(1, 1, 1);
        raycastLocalGround.mockReturnValue({point: ground});
        rightClick();
        expect(CustomManager.showTrackEditingMenu).toHaveBeenCalledWith(50, 60, ground);
        expect(view.pickContextTarget).toHaveBeenCalled();
        expect(view.showTrackMenu).not.toHaveBeenCalled();
    });

    test.each([true, false])("bare ground dismisses panels before offering Ground (tiles ready %s)", hasTiles => {
        const track = editedTrack();
        const panels = new Set();
        const add = _panelSlot => {
            const menu = {_panelSlot, destroy: jest.fn(() => panels.delete(menu))};
            panels.add(menu);
            return menu;
        };
        const objectPanel = add("object"), trackPanel = add("track"), other = add("unrelated");
        Globals.menuBar = {persistentMenus: panels};
        const ground = new Vector3(1, 2, 3);
        view.pickContextTarget.mockReturnValue(hasTiles ? {ground: true, point: ground} : null);
        raycastLocalGround.mockReturnValue({point: ground});
        CustomManager.showGroundContextMenu.mockClear();
        rightClick();
        expect(track.setEditMode).toHaveBeenCalledWith(false);
        expect(objectPanel.destroy).toHaveBeenCalled();
        expect(trackPanel.destroy).toHaveBeenCalled();
        expect(other.destroy).not.toHaveBeenCalled();
        expect(CustomManager.showGroundContextMenu).not.toHaveBeenCalled();
        Globals.editingTrack = null;
        rightClick();
        expect(CustomManager.showGroundContextMenu).toHaveBeenCalledTimes(1);
    });

    test("in edit mode, the sky still opens the edit menu, with no ground point", () => {
        editedTrack();
        view.pickContextTarget.mockReturnValue(null);
        raycastLocalGround.mockReturnValue(null);
        rightClick();
        expect(CustomManager.showTrackEditingMenu).toHaveBeenCalledWith(50, 60, null);
    });
});

describe("navigation picking", () => {
    test("fixed Look offers selection while Main and Free Look also allow orbit", () => {
        Globals.editingTrack = null;
        const view = {...mouseMethods, id: "mainView"};
        expect(view.contextHintsEnabled()).toBe(true);
        Object.assign(view, {id: "lookView", isLookView: true, cameraNode: {freeLook: false}});
        expect(view.contextHintsEnabled()).toBe(true);
        expect(view.canOrbitPick()).toBe(false);
        view.cameraNode.freeLook = true;
        expect(view.canOrbitPick()).toBe(true);
        view.focusTrackName = "focus";
        NodeMan.exists.mockReturnValueOnce(true);
        expect(view.canOrbitPick()).toBe(false);
        expect(view.contextHintsEnabled()).toBe(true);
        editedTrack();
        expect(view.contextHintsEnabled()).toBe(false);
    });

    test("a displayed orthographic matrix uses a linear track pivot", () => {
        const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
        camera.projectionMatrix.makeOrthographic(-10, 10, 10, -10, 0.1, 1000);
        const view = {...mouseMethods, camera, widthPx: 200, heightPx: 200, leftPx: 0, topPx: 0};
        const points = [new Vector3(-5, 0, -10), new Vector3(5, 0, -30)];
        const hit = view.checkTrackSegments(null, 2, i => points[i], 100, 100);
        expect(hit.point.toArray()).toEqual([0, 0, -20]);
    });

    test("the highlight follows a bend and ends at the last visible point", () => {
        const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
        const view = {...mouseMethods, camera, widthPx: 200, heightPx: 200, leftPx: 0, topPx: 0};
        const points = [new Vector3(-5, 0, -10), new Vector3(0, 0, -10), new Vector3(0, 1, -10)];
        const hit = view.checkTrackSegments(null, points.length, i => points[i], 90, 101);
        expect(hit.path.map(p => [Math.round(p.x), Math.round(p.y)])).toEqual([
            [60, 100], [90, 100], [100, 100], [100, 90],
        ]);
    });

    test("an unmanaged display uses its own folder and respects visibility, layers and globe depth", () => {
        const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
        camera.position.z = 100;
        camera.updateMatrixWorld();
        const view = {...mouseMethods, camera, widthPx: 200, heightPx: 200, leftPx: 0, topPx: 0};
        const line = new Group();
        line.geometry = {attributes: {
            instanceStart: new BufferAttribute(new Float32Array([-5, 0, 0]), 3),
            instanceEnd: new BufferAttribute(new Float32Array([5, 0, 0]), 3),
        }};
        line.material = {depthTest: true, depthFunc: LessDepth};
        const display = {id: "cameraDisplayTrack", visible: true, group: new Group(),
            trackLine: line, guiFolder: {_title: "Camera Track"}};
        display.group.add(line);
        display.group.position.set(0, 1, 90);
        CustomManager._getDisplayTracks = () => [display];
        CustomManager.showTracksIn = () => true;
        Globals.equatorRadius = Globals.polarRadius = 80;
        try {
            const hit = view.findClosestTrack(100, 90);
            expect(hit.guiFolder).toBe(display.guiFolder);
            expect(hit.point.toArray()).toEqual([0, 1, 90]);
            display.group.visible = false;
            expect(view.findClosestTrack(100, 90)).toBeNull();
            display.group.visible = true;
            line.layers.set(1);
            expect(view.findClosestTrack(100, 90)).toBeNull();
            line.layers.set(0);
            display.group.position.set(0, 0, -90);
            expect(view.findClosestTrack(100, 100)).toBeNull();
            line.material.depthFunc = AlwaysDepth;
            expect(view.findClosestTrack(100, 100)?.display).toBe(display);
        } finally {
            delete CustomManager._getDisplayTracks;
            delete CustomManager.showTracksIn;
            delete Globals.equatorRadius;
            delete Globals.polarRadius;
        }
    });

    test("the pivot projects to the nearest pixel even for a receding track", () => {
        const {PerspectiveCamera} = require("three");
        const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
        const view = {...mouseMethods, camera, widthPx: 200, heightPx: 200, leftPx: 0, topPx: 0};
        const points = [new Vector3(-5, 0, -10), new Vector3(15, 0, -30)];
        const hit = view.checkTrackSegments({}, 2, i => points[i], 100, 104);
        expect(hit.point.x).toBeCloseTo(0);
        expect(hit.point.z).toBeCloseTo(-15);
        expect(hit.distance).toBeCloseTo(4);
        expect(view.checkTrackSegments({}, 2, i => points[i], 100, 111)).toBeNull();
        expect(view.checkTrackSegments({validPoint: i => i !== 1}, 2, i => points[i], 100, 104)).toBeNull();
    });
});

test("bare surfaces clear hints and an active drag never picks for hover", () => {
    Globals.editingTrack = null;
    const view = {...mouseMethods, canvas: {isConnected: true},
        camera: {updateMatrixWorld() {}}, _hintCanvas: {remove: jest.fn()},
        pickContextTarget: jest.fn(() => ({ground: true, point: new Vector3()}))};
    const inside = jest.spyOn(ViewUtils, "mouseInRenderedView").mockReturnValue(true);
    try {
        view.showContextHint(20, 30);
        expect(view._hintCanvas).toBeNull();
        view.mouseDown = true;
        view.showContextHint(21, 31);
        expect(view.pickContextTarget).toHaveBeenCalledTimes(1);
    } finally {
        inside.mockRestore();
    }
});

test("a plain click in fixed Look still opens the highlighted object", () => {
    const inside = jest.spyOn(ViewUtils, "mouseInRenderedView").mockReturnValue(true);
    const pick = {objectID: "plane"};
    const view = {...mouseMethods, isLookView: true, mouseEnabled: true,
        cameraNode: {freeLook: false}, camera: {updateMatrixWorld() {}},
        pickContextTarget: jest.fn(() => pick), openPickedMenu: jest.fn()};
    const click = {button: 0};
    try {
        view.onMouseUp(click, 10, 20);
        expect(view.openPickedMenu).toHaveBeenCalledWith(pick, click, 10, 20);
        view.pickContextTarget.mockReturnValue({ground: true});
        view.onMouseUp(click, 10, 20);
        view.pickContextTarget.mockReturnValue(pick);
        view.onMouseUp({...click, shiftKey: true}, 10, 20);
        view.cameraNode.freeLook = true;
        view.onMouseUp(click, 10, 20);
        expect(view.openPickedMenu).toHaveBeenCalledTimes(1);
    } finally {
        inside.mockRestore();
    }
});

test("a visible track segment remains selectable when one endpoint passes behind the camera", () => {
    const {PerspectiveCamera} = require("three");
    const camera = new PerspectiveCamera(90, 1, 1, 1000);
    const view = {...mouseMethods, camera, widthPx: 200, heightPx: 200, leftPx: 0, topPx: 0};
    const points = [new Vector3(-4, 0, -10), new Vector3(4, 0, 2)];
    for (const order of [points, [...points].reverse()]) {
        const hit = view.checkTrackSegments(null, 2, i => order[i], 100, 100);
        expect(hit.point.x).toBeCloseTo(0);
        expect(hit.point.z).toBeCloseTo(-4);
    }
    expect(view.checkTrackSegments(null, 2, () => points[1], 100, 100)).toBeNull();
});
