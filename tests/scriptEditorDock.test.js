/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {CScriptEditorWindow} from "../src/scriptedVideo/ScriptEditorWindow";

jest.mock("../src/Globals", () => ({setRenderOne:jest.fn()}));
jest.mock("../src/DragResizeUtils", () => ({}));
jest.mock("../src/SurfaceInteraction", () => ({
    registerSurfaceInteraction(el, actions) { el.actions = actions; }
}));
jest.mock("../src/nodes/CNodeView", () => ({CNodeView:class {
    setFromDiv() { this.width = 999; }
    updateWH() { this.updateDockedWH(); }
    updateDockedWH() { return false; }
    changedSize() {}
    containerTop() { return 26; }
    containerHeight() { return 532; }
    containerWidth() { return 1280; }
    setResizeHandlesVisible() {}
    dispose() { this.div.remove(); }
}}));

function makeEditor() {
    const el = () => document.createElement("div");
    const host = el();
    document.body.appendChild(host);
    host.style.left = "250px";
    Object.defineProperty(host, "offsetLeft", {get: () => host.style.marginLeft ? 890 : 250});
    const sv = {dockScriptEditor:true, timeline:{draw() {}}};
    const editor = new CScriptEditorWindow(sv);
    Object.assign(editor, {div:el(), floatingParent:host, visible:true, uiBar:{bar:el()},
        textarea:document.createElement("textarea"), _content:el(), _dockInput:el(), width:.42});
    host.appendChild(editor.div);
    editor._buildDivider();
    editor.syncDock();
    return editor;
}

afterEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
});

test("docking reserves only the space above the timeline and preserves the floating view", () => {
    const ed = makeEditor();
    const host = ed.floatingParent;
    expect(ed.div.parentElement).toBe(document.body);
    expect(ed.fixedLayout).toBe(true);
    expect(ed.dockFraction).toBe(1/3);
    expect([ed.div.style.left, ed.div.style.top, ed.div.style.width, ed.div.style.height])
        .toEqual(["250px", "26px", "640px", "532px"]);
    ed.setFromDiv(ed.div);
    ed.sv.dockScriptEditor = false;
    ed.syncDock();
    expect(ed.width).toBe(.42);
    expect(ed.div.parentElement).toBe(host);
    expect(host.style.marginLeft).toBe("");
    expect(host.style.maxWidth).toBe("");
    expect(ed._divider.hidden).toBe(true);
});

test("dragging resizes both panes proportionally, remembers the width and supports reset", () => {
    const ed = makeEditor();
    const grip = ed._divider;
    grip.actions.begin({clientX:886});
    grip.actions.move({clientX:1206});
    grip.actions.end();
    expect(ed.dockFraction).toBeCloseTo(.5);
    expect(grip.getAttribute("aria-valuenow")).toBe("50");
    expect(new CScriptEditorWindow({}).dockFraction).toBeCloseTo(.5);
    grip.dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowRight"}));
    expect(ed.dockFraction).toBeCloseTo(.51);
    grip.dispatchEvent(new MouseEvent("dblclick"));
    expect(ed.dockFraction).toBe(1/3);
    expect(new CScriptEditorWindow({}).dockFraction).toBe(1/3);
});

test("closing, popping out and disposing release the horizontal space", () => {
    const ed = makeEditor();
    const host = ed.floatingParent;
    for (const key of ["visible", "windowed"]) {
        ed[key] = !ed[key];
        ed.syncDock();
        expect(host.style.getPropertyValue("--script-dock-width")).toBe("");
        ed[key] = !ed[key];
        ed.syncDock();
        expect(host.style.getPropertyValue("--script-dock-width")).not.toBe("");
    }
    ed.dispose();
    expect(host.style.getPropertyValue("--script-dock-width")).toBe("");
});
