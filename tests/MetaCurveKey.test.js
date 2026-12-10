/** @jest-environment jsdom */
// The key above a graph (editorConfig.showKey) must never leave the plot with no height.
import {MetaBezierCurveEditor} from "../src/MetaCurveEdit";
import {getInteractionRouter} from "../src/InteractionRouter";

jest.mock("../src/Globals", () => ({Globals: {}, Sit: {}, setRenderOne: jest.fn(), UndoManager: {add: jest.fn()}}));
jest.mock("../src/utils", () => ({findStep: () => 1}));
jest.mock("../src/CViewManager", () => ({ViewMan: {iterate() {}}}));
jest.mock("../src/KeyBoardHandler", () => ({isKeyHeld: () => false}));

// The six series of the gimbal speed graph
const SERIES = ["3D", "Ground", "Vertical", "Air", "Glare Angle", "Screen Angle"]
    .map(keyName => ({keyName, name: keyName, color: "black", v: () => 0}));

let editor, canvas;
function makeEditor(width, height) {
    canvas = document.createElement("canvas"); document.body.appendChild(canvas);
    canvas.width = width; canvas.height = height;
    Object.defineProperties(canvas, {clientWidth: {value: width}, clientHeight: {value: height}});
    canvas.getBoundingClientRect = () => ({left: 0, top: 0, width, height});
    canvas.getContext = () => new Proxy({measureText: text => ({width: String(text).length * 6})},
        {get: (target, key) => target[key] ?? (() => {})});
    editor = new MetaBezierCurveEditor({canvas, minX: 0, maxX: 100, minY: 0, maxY: 100,
        xStep: 10, yStep: 10, xLabel: "Frame", yLabel: "Speed", onChange: jest.fn(), showKey: true,
        points: [0, 0, 10, 10, 90, 90, 100, 100]});
    editor.compareNode = SERIES;
    editor.dirty = true;
    editor.update();
}
afterEach(() => { editor.unregisterInteraction(); getInteractionRouter(document).dispose(); canvas.remove(); });

test("a key too tall for a small graph is not shown, and the plot keeps its height", () => {
    makeEditor(128, 128);               // the minimum view size
    expect(editor.keyRows).toEqual([]);
    expect(editor.g.h).toBeGreaterThan(0);
});

test("a graph with room shows its key in rows above the plot", () => {
    makeEditor(300, 300);
    expect(editor.keyRows.length).toBeGreaterThan(1);
    expect(editor.keyRows.flatMap(row => row.entries.map(e => e.label))).toEqual(SERIES.map(s => s.keyName));
    expect(editor.g.y).toBe(30 + (editor.keyRows.length - 1) * 16);
    expect(editor.g.h).toBeGreaterThanOrEqual(40);
});
