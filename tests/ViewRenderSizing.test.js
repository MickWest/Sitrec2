/** @jest-environment jsdom */

if (!window.matchMedia) {
    window.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
}

const {PerspectiveCamera} = require("three");
const {CNodeView} = require("../src/nodes/CNodeView");
const globals = require("../src/Globals");
const {par} = require("../src/par");
const {ViewMan} = require("../src/CViewManager");

test("a sky camera update preserves the pipeline's existing canvas dimensions", () => {
    const previousNodes = globals.NodeMan;
    globals.setNodeMan({exists: () => false});
    const renderer = {
        domElement: {width: 1, height: 1},
        getPixelRatio: () => 0.25,
        setSize: jest.fn(),
    };
    const view = {widthPx: 1, heightPx: 1, in: {}, renderer, camera: new PerspectiveCamera()};
    try {
        CNodeView.prototype.preRenderCameraUpdate.call(view);
        expect(view.camera.aspect).toBe(1);
        expect(renderer.setSize).not.toHaveBeenCalled();
    } finally {
        globals.setNodeMan(previousNodes);
    }
});

test("a delayed resize requests a frame without clearing the finished canvas", () => {
    const previousRenderOne = par.renderOne;
    const renderer = {setSize: jest.fn()};
    const view = {renderer, in: {canvasWidth: {v0: 1600}}, widthPx: 950, heightPx: 851};
    try {
        globals.setRenderOne(false);
        CNodeView.prototype.deferredResizeWebGL.call(view);
        expect(par.renderOne).toBe(true);
        expect(renderer.setSize).not.toHaveBeenCalled();
    } finally {
        par.renderOne = previousRenderOne;
    }
});

test("fixed-view point scaling has no hidden split-view resolution multiplier", () => {
    const split = jest.spyOn(ViewMan, "isSideBySideMode").mockReturnValue(true);
    const view = {in: {canvasWidth: {v0: 1600}}, widthPx: 950, heightPx: 851};
    try {
        expect(CNodeView.prototype.getRenderTargetHeight.call(view)).toBe(1433);
        split.mockReturnValue(false);
        expect(CNodeView.prototype.getRenderTargetHeight.call(view)).toBe(1433);
    } finally {
        split.mockRestore();
    }
});

test("an overlay uses its shared div dimensions without repeating fractional resizes", () => {
    const view = {overlayView: {width: -.5, height: .8, top: 0, left: 0},
        div: {clientWidth: 791, clientHeight: 445, offsetTop: 24, offsetLeft: 950},
        widthPx: 0, heightPx: 0, changedSize: jest.fn(), inheritSize: CNodeView.prototype.inheritSize};
    for (let i = 0; i < 5; i++) CNodeView.prototype.updateWH.call(view);
    expect(view.widthPx).toBe(791);
    expect(view.heightPx).toBe(445);
    expect(view.changedSize).toHaveBeenCalledTimes(1);
    view.div.clientWidth = 792;
    CNodeView.prototype.updateWH.call(view);
    expect(view.changedSize).toHaveBeenCalledTimes(2);
});

test("separately toggled overlays cannot render inside a hidden parent div", () => {
    const parent = {visible: false, in: {}};
    const overlay = {visible: true, separateVisibility: true, overlayView: parent, in: {}};
    const manager = {_computeEV: ViewMan._computeEV, fullscreenView: null};
    expect(manager._computeEV(overlay)).toBe(false);
    parent.visible = true;
    parent._evComputed = overlay._evComputed = false;
    expect(manager._computeEV(overlay)).toBe(true);
    overlay.visible = false;
    parent._evComputed = overlay._evComputed = false;
    expect(manager._computeEV(overlay)).toBe(false);
});

test("a relative panel stays above its host when created first or moved between equal-sized panes", () => {
    const pane = () => ({in: {}, widthPx: 640, heightPx: 480, div: document.createElement("div")});
    const first = pane(), second = pane(), panel = pane(), tool = pane();
    const shared = {overlayView: second, div: second.div};
    tool.alwaysOnTop = true;
    tool.in.relativeTo = first;
    const views = [first, panel, second, shared, tool];
    const manager = {iterate: fn => views.forEach(v => fn(v.id, v))};
    const check = (...expected) => {
        ViewMan.updateZOrder.call(manager);
        expected.forEach((v, i) => {
            expect(v.zIndex).toBe(i + 1);
            expect(v.div.style.zIndex).toBe(String(i + 1));
        });
        expect(shared.zIndex).toBe(second.zIndex);
    };
    panel.in.relativeTo = second;
    check(first, second, panel, tool);
    panel.in.relativeTo = first;
    check(first, panel, second, tool);
    first.scriptZ = 2;
    second.scriptZ = 1;
    check(second, first, panel, tool);
});

test("preview graphics stay above scene panes and their panels, below floating tools", () => {
    const pane = props => ({div: document.createElement("div"), ...props});
    const main = pane({scriptZ: 1}), video = pane({scriptZ: 2});
    const panel = pane({in: {relativeTo: video}});
    const editor = pane({alwaysOnTop: true});
    const views = [editor, panel, main, video];
    const overlay = document.createElement("canvas");
    const manager = {sceneOverlay: overlay, iterate: fn => views.forEach(v => fn(v.id, v))};
    const check = (...elements) => {
        ViewMan.updateZOrder.call(manager);
        expect(elements.map(el => Number(el.style.zIndex))).toEqual(elements.map((_, i) => i + 1));
    };
    check(main.div, video.div, panel.div, overlay, editor.div);
    main.scriptZ = 3;
    check(video.div, panel.div, main.div, overlay, editor.div);
    views.shift();
    check(video.div, panel.div, main.div, overlay);
    manager.sceneOverlay = null;
    views.push(editor);
    check(video.div, panel.div, main.div, editor.div);
});

test("showing a camera panel closes only visible members of its own group", () => {
    const group = () => {
        const panels = [true, false].map(visible => ({
            visible, setVisible: CNodeView.prototype.setVisible,
            setVisibleRaw(value) { this.visible = value; },
        }));
        for (const panel of panels) panel.exclusiveViews = panels;
        return panels;
    };
    const first = group(), second = group();
    second[1].setVisible(true);
    expect(second.map(p => p.visible)).toEqual([false, true]);
    expect(first.map(p => p.visible)).toEqual([true, false]);
    second[1].setVisible(false);
    expect(second.map(p => p.visible)).toEqual([false, false]);
});
