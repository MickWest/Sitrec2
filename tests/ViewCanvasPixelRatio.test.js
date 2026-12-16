/** @jest-environment jsdom */
jest.mock("../src/nodes/CNodeView", () => ({
    CNodeView: class {
        constructor(v) {
            this.div = globalThis.document.createElement("div");
            this.in = {canvasWidth: {v0: 713}, canvasHeight: {v0: 1074}};
            this.overlayView = v.overlayView;
            this.visible = true;
        }
        optionalInputs() {}
        renderCanvas() {}
    },
}));
jest.mock("../src/nodes/CNodeGUIValue", () => ({}));
jest.mock("../src/timeline/AnimationControls", () => ({}));
jest.mock("../src/ViewUIBarMenus", () => ({}));
jest.mock("../src/KeyBoardHandler", () => ({}));
jest.mock("../src/Globals", () => ({}));
jest.mock("../src/PerformancePresets", () => ({overlayPixelRatio: ratio => ratio}));

import {CNodeViewCanvas2D} from "../src/nodes/CNodeViewCanvas";

// Record the physical rectangle touched by each operation, including the current transform.
function overlay(ratio, options = {}) {
    window.devicePixelRatio = ratio;
    const stack = [];
    const ctx = {
        scaleX: 1, scaleY: 1,
        save() { stack.push([this.scaleX, this.scaleY]); },
        restore() { [this.scaleX, this.scaleY] = stack.pop(); },
        resetTransform() { this.scaleX = this.scaleY = 1; },
        scale(x, y) { this.scaleX *= x; this.scaleY *= y; },
        clearRect: jest.fn(function (x, y, w, h) { return [w * this.scaleX, h * this.scaleY]; }),
        fillRect(x, y, w, h) { this.filled = [w * this.scaleX, h * this.scaleY]; },
        fillText() {},
    };
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
    const view = new CNodeViewCanvas2D({overlayView: {}, autoClear: true, ...options});
    // Setting either canvas dimension resets the browser's transform.
    for (const key of ["width", "height"]) {
        const prop = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, key);
        Object.defineProperty(view.canvas, key, {
            get: prop.get,
            set(value) { prop.set.call(this, value); ctx.resetTransform(); },
        });
    }
    return view;
}

const initialRatio = window.devicePixelRatio;
afterEach(() => {
    window.devicePixelRatio = initialRatio;
    jest.restoreAllMocks();
});

test("moving labels clear the right and bottom edges at fractional zoom", () => {
    const view = overlay(0.8);
    view.renderCanvas(0);
    view.ctx.fillText("SL-12345", 640, 1000);
    view.renderCanvas(1);
    expect(view.ctx.clearRect).toHaveLastReturnedWith([570, 859]);
    expect(view.ctx.scaleX).toBe(0.8);
    view.renderCanvas(2);
    expect(view.ctx.clearRect).toHaveBeenCalledTimes(2); // skip the empty overlay
});

test("a live zoom change updates the scale even if the backing dimensions stay the same", () => {
    const view = overlay(1);
    view.in.canvasWidth.v0 = 800;
    view.in.canvasHeight.v0 = 400;
    view.renderCanvas(0);
    window.devicePixelRatio = 0.8;
    // The render loop can sync the new CSS dimensions via setFromDiv before adjustSize.
    view.widthPx = view.in.canvasWidth.v0 = 1000;
    view.heightPx = view.in.canvasHeight.v0 = 500;
    view.renderCanvas(1);
    expect([view.canvas.width, view.canvas.height, view.ctx.scaleX]).toEqual([800, 400, 0.8]);
    window.devicePixelRatio = 1.6;
    view.renderCanvas(2);
    expect([view.canvas.width, view.canvas.height, view.ctx.scaleX]).toEqual([1600, 800, 1.6]);
});

test("a scripted output keeps its own ratio until the display takes over again", () => {
    const view = overlay(2, {autoFill: true});
    view.renderCanvas(0);
    view.scriptPixelRatio = 0.5;
    window.devicePixelRatio = 1;
    view.renderCanvas(1);
    expect(view.ctx.filled).toEqual([357, 537]);
    expect(view.ctx.scaleX).toBe(0.5);
    delete view.scriptPixelRatio;
    view.renderCanvas(2);
    expect(view.ctx.scaleX).toBe(1);
});
