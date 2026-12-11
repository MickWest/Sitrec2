/** @jest-environment jsdom */
import {Object3D, PerspectiveCamera} from "three";
import {ThermalCameraInteraction} from "../src/rendering/ThermalCameraInteraction";

let menu, view, parent, preview, redraw;
function pointer(target, type, id = 1) {
    const event = new MouseEvent(type, {bubbles: true, buttons: type === "pointerup" ? 0 : 1});
    Object.defineProperty(event, "pointerId", {value: id});
    target.dispatchEvent(event);
}
function observe(frame = 5, paused = true, timeline = false) {
    preview.observe(frame, paused, timeline);
    return preview.active;
}
beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '<section><input></section><div><canvas></canvas></div>';
    menu = document.querySelector("section");
    view = {div: document.querySelector("div"), canvas: document.querySelector("canvas"),
        camera: new PerspectiveCamera(), controls: {enabled: true}};
    parent = new Object3D();
    parent.add(view.camera);
    redraw = jest.fn();
    preview = new ThermalCameraInteraction(view, () => menu, redraw);
    observe();
});
afterEach(() => { preview.dispose(); jest.useRealTimers(); });

test.each(["FOV", "position", "heading", "roll", "pan", "zoom"])("%s at a fixed playhead previews the first change and refines at rest", kind => {
    const camera = view.camera;
    if (kind === "FOV") camera.fov -= 1;
    if (kind === "position") parent.position.x += 10;
    if (kind === "heading") camera.rotation.y += .001;
    if (kind === "roll") camera.rotation.z += .001;
    if (kind === "pan") camera.setViewOffset(800, 600, 20, 0, 800, 600);
    if (kind === "zoom") camera.zoom += .2;
    camera.updateProjectionMatrix();
    expect(observe()).toBe(true);
    jest.advanceTimersByTime(180);
    expect(observe()).toBe(false);
    expect(redraw).toHaveBeenCalledTimes(1);
});

test("playback and a completed timeline seek keep exact rendering", () => {
    view.camera.rotation.y += .01;
    expect(observe(6, false)).toBe(false);
    view.camera.rotation.y += .01;
    expect(observe(7, true, true)).toBe(false);
    view.camera.rotation.y += .01;
    expect(observe(7)).toBe(false);
});

test("dragging a camera control during playback holds the preview through a pause in motion and releases outside", () => {
    const input = menu.firstChild;
    pointer(input, "pointerdown");
    pointer(input, "pointermove");
    view.camera.rotation.y += .01;
    expect(observe(6, false)).toBe(true);
    jest.advanceTimersByTime(500);
    expect(preview.active).toBe(true);
    pointer(document.body, "pointerup");
    expect(preview.active).toBe(false);
    expect(redraw).toHaveBeenCalledTimes(1);
    view.camera.rotation.y += .01;
    expect(observe(7, false)).toBe(false);
});

test("wheel and keyboard finish when idle or released and unrelated playback input stays physical", () => {
    view.canvas.dispatchEvent(new Event("wheel", {bubbles: true}));
    view.camera.position.x++;
    expect(observe(6, false)).toBe(true);
    jest.advanceTimersByTime(180);
    expect(preview.active).toBe(false);
    view.canvas.dispatchEvent(new KeyboardEvent("keydown", {key:"w", code:"KeyW", bubbles:true}));
    view.camera.position.x++;
    expect(observe(7, false)).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keyup", {key:"w", code:"KeyW"}));
    expect(preview.active).toBe(false);
    pointer(document.body, "pointerdown");
    pointer(document.body, "pointermove");
    view.camera.position.x++;
    expect(observe(8, false)).toBe(false);
});

test.each(["pointercancel", "lostpointercapture", "blur"])("%s ends an active gesture", type => {
    pointer(view.canvas, "pointerdown");
    pointer(view.canvas, "pointermove");
    view.camera.position.z++;
    expect(observe()).toBe(true);
    if (type === "blur") window.dispatchEvent(new Event(type));
    else pointer(view.canvas, type);
    expect(preview.active).toBe(false);
});

test("a mouse returning with no button down refines, and disposal cancels a pending refinement", () => {
    pointer(view.canvas, "pointerdown");
    pointer(view.canvas, "pointermove");
    view.camera.position.z++;
    expect(observe()).toBe(true);
    const outside = new MouseEvent("pointermove", {bubbles: true, buttons: 0});
    Object.defineProperty(outside, "pointerId", {value: 1});
    document.body.dispatchEvent(outside);
    expect(preview.active).toBe(false);
    view.canvas.dispatchEvent(new Event("wheel", {bubbles: true}));
    view.camera.position.z++;
    expect(observe()).toBe(true);
    preview.dispose();
    jest.advanceTimersByTime(200);
    expect(redraw).toHaveBeenCalledTimes(1);
});
