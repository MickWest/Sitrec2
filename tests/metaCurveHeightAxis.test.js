/** @jest-environment jsdom */
import {MetaBezierCurveEditor} from "../src/MetaCurveEdit";
import {getInteractionRouter} from "../src/InteractionRouter";
import {Globals, UndoManager} from "../src/Globals";

jest.mock("../src/Globals", () => ({Globals: {}, Sit: {}, setRenderOne: jest.fn(), UndoManager: {add: jest.fn()}}));
jest.mock("../src/utils", () => ({findStep: () => 1}));
jest.mock("../src/CViewManager", () => ({ViewMan: {iterate() {}}}));
jest.mock("../src/KeyBoardHandler", () => ({isKeyHeld: () => false}));

let editor, canvas, router, started, ended, menu, actions;
beforeEach(() => {
    actions = [];
    menu = {destroy: jest.fn(), open: jest.fn(), add: (data, key) => {
        const entry = {run: data[key], enabled: true}; actions.push(entry);
        const controller = {name: label => { entry.label = label; return controller; },
            disable: () => { entry.enabled = false; }};
        return controller;
    }};
    Globals.menuBar = {createStandaloneMenu: jest.fn(() => menu)};
    UndoManager.add.mockClear();
    canvas = document.createElement("canvas"); document.body.appendChild(canvas);
    canvas.width = 380; canvas.height = 340;
    Object.defineProperties(canvas, {clientWidth: {value: 380}, clientHeight: {value: 340}});
    canvas.getBoundingClientRect = () => ({left: 0, top: 0, width: 380, height: 340});
    // Every context method is a no-op, except measureText: the editor sizes its labels with it
    canvas.getContext = () => new Proxy({measureText: text => ({width: String(text).length * 6})},
        {get: (target, key) => target[key] ?? (() => {})});
    started = jest.fn(); ended = jest.fn();
    editor = new MetaBezierCurveEditor({canvas, independentAxis: "y", minX: 0, maxX: 30, minY: 0, maxY: 1000,
        xStep: 5, yStep: 200, xLabel: "Temperature", yLabel: "Height", onChange: jest.fn(),
        onEditStart: started, onEditEnd: ended,
        points: [15, 0, 15, 100, 8, 300, 8, 200, 10, 1000, 10, 700]});
    router = getInteractionRouter(document);
    jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { editor.unregisterInteraction(); router.dispose(); canvas.remove(); jest.restoreAllMocks(); });

function pointer(target, type, value, height, extra = {}) {
    const e = new MouseEvent(type, {bubbles: true, cancelable: true, button: 0,
        buttons: type === "pointerup" ? 0 : 1, clientX: editor.D2CX(value), clientY: editor.D2CY(height), ...extra});
    Object.defineProperties(e, {pointerId: {value: 1}, pointerType: {value: "mouse"}});
    target.dispatchEvent(e);
}

test("temperature can cross adjacent values while height ordering and the selected anchor stay intact", () => {
    const anchor = editor.curve.ps[2];
    pointer(canvas, "pointerdown", 8, 300);
    pointer(document, "pointermove", 22, 300);
    expect(editor.selectedPoint).toBe(anchor);
    expect(editor.curve.ps[2]).toBe(anchor);
    expect(anchor.x).toBeCloseTo(22);
    expect(editor.curve.ps.filter((_, i) => i % 2 === 0).map(p => p.y)).toEqual([0, 300, 1000]);
    pointer(document, "pointerup", 22, 300);
    expect(started).toHaveBeenCalledTimes(1); expect(ended).toHaveBeenCalledTimes(1);
    expect(editor.selectedPoint).toBeNull();
});

test.each(["pointercancel", "blur", "Escape"])("%s ends preview mode and releases the selected point", reason => {
    pointer(canvas, "pointerdown", 8, 300); pointer(document, "pointermove", 12, 300);
    if (reason === "blur") window.dispatchEvent(new Event("blur"));
    else if (reason === "Escape") document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
    else pointer(canvas, reason, 12, 300);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(editor.selectedPoint).toBeNull();
    if (reason === "Escape") expect(editor.curve.ps[2].x).toBe(8);
});

test("adding an inversion point sorts by height, not temperature", () => {
    pointer(canvas, "pointerdown", 25, 500, {button: 2, buttons: 2});
    pointer(document, "pointerup", 25, 500, {button: 2});
    expect(editor.curve.ps).toHaveLength(6);
    expect(actions[0].label).toBe("Add Point");
    actions[0].run();
    expect(editor.curve.ps.filter((_, i) => i % 2 === 0).map(p => p.y)).toEqual([0, 300, 500, 1000]);
    expect(editor.curve.ps[4].x).toBe(25);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    UndoManager.add.mock.calls[0][0].undo(); expect(editor.curve.ps).toHaveLength(6);
    UndoManager.add.mock.calls[0][0].redo(); expect(editor.curve.ps).toHaveLength(8);
});

test("a handle in the canvas margin can be selected and dragged again", () => {
    const handle = editor.curve.ps[1];
    handle.x = -2;
    expect(editor.D2CX(handle.x)).toBeGreaterThan(0);
    expect(editor.insideGraph(editor.D2CX(handle.x), editor.D2CY(handle.y))).toBe(false);
    pointer(canvas, "pointerdown", -2, 100);
    expect(editor.selectedPoint).toBe(handle);
    pointer(document, "pointermove", -3, 120);
    expect(handle.x).toBeCloseTo(-3);
    expect(handle.y).toBeCloseTo(120);
    pointer(document, "pointerup", -3, 120);
    expect(editor.selectedPoint).toBeNull();
    expect(ended).toHaveBeenCalledTimes(1);
});

test("empty canvas margins claim input without inserting out-of-domain points", () => {
    const before = editor.getProfile().slice();
    pointer(canvas, "pointerdown", -2, 500, {button: 2, buttons: 2});
    expect(started).not.toHaveBeenCalled();
    pointer(document, "pointerup", -2, 500, {button: 2});
    expect(editor.getProfile()).toEqual(before);
    expect(ended).not.toHaveBeenCalled();
    expect(actions).toHaveLength(0);
});

test("point menu dismissal is harmless and explicit deletion removes a pair with undo", () => {
    const before = editor.getProfile().slice();
    pointer(canvas, "pointerdown", 8, 300, {button: 2, buttons: 2});
    expect(editor.getProfile()).toEqual(before);
    pointer(document, "pointerup", 8, 300, {button: 2});
    expect(actions[0].label).toBe("Delete Point");
    expect(editor.getProfile()).toEqual(before);
    menu.destroy();
    expect(UndoManager.add).not.toHaveBeenCalled();
    pointer(canvas, "pointerdown", 8, 300, {button: 2, buttons: 2});
    pointer(document, "pointerup", 8, 300, {button: 2});
    actions[1].run();
    expect(editor.curve.ps).toHaveLength(4);
    expect(started).toHaveBeenCalledTimes(1); expect(ended).toHaveBeenCalledTimes(1);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    const edit = UndoManager.add.mock.calls[0][0];
    edit.undo(); expect(editor.getProfile()).toEqual(before);
    edit.redo(); expect(editor.curve.ps).toHaveLength(4);
    pointer(canvas, "pointerdown", 15, 0, {button: 2, buttons: 2});
    pointer(document, "pointerup", 15, 0, {button: 2});
    expect(actions[2].enabled).toBe(false);
});

test("right dragging over a curve leaves its points and undo stack unchanged", () => {
    const before = editor.getProfile().slice();
    pointer(canvas, "pointerdown", 8, 300, {button: 2, buttons: 2});
    pointer(document, "pointermove", 20, 400, {button: 2, buttons: 2});
    pointer(document, "pointerup", 20, 400, {button: 2});
    expect(editor.getProfile()).toEqual(before);
    expect(actions).toHaveLength(0);
    expect(UndoManager.add).not.toHaveBeenCalled();
});
