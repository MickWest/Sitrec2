// The Skyline Editor: the pointer work of correcting a skyline by hand on the video.
//
// CNodeMatchSkyline has the switch, the brush size and the drawing, and it hands the pointer
// to this while the switch is on. This is in the lazy chunk with the rest of the working half:
// the editor cannot be on before a skyline was found, and that needs the chunk.
//
//   left button    PUSH UP: in the columns under the disc, every point in the disc or below it
//                  goes to the top edge of the disc. A red (inactive) point becomes active.
//   Shift + left   PUSH DOWN: every point in the disc or above it goes to the bottom edge
//   right button   PLACE: every point in the columns under the disc, above or below, goes to
//                  the disc's centre line, and is active
//   Shift + right  ... and becomes INACTIVE (drawn red)
//   [ and ]        the size of the disc, by the rules of the mask brush
//
// A stroke is one undo step. Escape during a stroke takes the stroke back.

import {setRenderOne, UndoManager} from "../Globals";
import {mouseInViewOnly, mouseToCanvas} from "../ViewUtils";
import {nativeTarget} from "../InteractionRouter";
import {brushSizeFromKeys, maxBrushSizeFor} from "../nodes/CNodeMaskOverlay";
import {copyEdit, editedCurve, editFits, strokeEdit} from "./SkylineEdit.js";

const CURSOR_COLOR = "#00ff00";     // as the mask brush
const INACTIVE_COLOR = "#ff3030";   // as the inactive part of the line: the circle while it marks

/** Put an edit on the node and draw it. A copy is stored, so the caller's stays as it is. */
export function setEdit(node, edit) {
    node.edit = edit ? copyEdit(edit) : null;
    if (node.skyline) {
        node.skylineCurve = editedCurve(node.skyline, editFits(node.edit, node.skyline) ? node.edit : null);
    }
    setRenderOne(true);
}

/** Change the edit as one undo step. `change` gets the node's edit to change in place. */
export function undoableEdit(node, description, change) {
    const before = copyEdit(node.edit);
    change(node.edit);
    const after = copyEdit(node.edit);
    setEdit(node, after);
    UndoManager?.add({
        undo: () => setEdit(node, before),
        redo: () => setEdit(node, after),
        description,
    });
}

/** The tool of a stroke: the button that started it, and Shift now. */
function toolFor(right, shift) {
    if (right) return shift ? "deactivate" : "centre";
    return shift ? "down" : "up";
}

export function createSkylineEditor(node) {
    const view = node.overlayView;
    const doc = view.div.ownerDocument;
    let stroke = null;              // while a button is down: {tool, before, x, y, changed}
    let mouseX = 0, mouseY = 0;     // the pointer, in client pixels
    let over = false;               // is the pointer where a press would edit?
    let lastKeys = 0;

    /** Client pixels to the pixels of the skyline's picture. */
    const toPicture = (clientX, clientY) => {
        const [cx, cy] = mouseToCanvas(node, clientX, clientY);
        const [vx, vy] = view.canvasToVideoCoords(cx, cy);
        return [vx / view.videoWidth * node.skyline.width, vy / view.videoHeight * node.skyline.height];
    };

    const ready = () => !!node.skyline && editFits(node.edit, node.skyline) && view.videoWidth > 0;

    const apply = (clientX, clientY) => {
        const [x, y] = toPicture(clientX, clientY);
        // The brush is in video pixels, as the mask brush is.
        const radius = node.brush * node.skyline.width / view.videoWidth;
        const changed = strokeEdit(node.skyline, node.edit, stroke.x ?? x, stroke.y ?? y, x, y, radius, stroke.tool);
        stroke.x = x; stroke.y = y;
        if (!changed) return;
        stroke.changed = true;
        node.skylineCurve = editedCurve(node.skyline, node.edit);
    };

    const setOver = (value) => {
        if (over === value) return;
        over = value;
        setRenderOne(true);
    };
    // The router sends moves only while the pointer is over the video, so nothing would say
    // that it had left, and the circle would stay at its last place. (As the mask brush.)
    const moved = (e) => setOver(!nativeTarget(e) && mouseInViewOnly(node, e.clientX, e.clientY));
    const left = () => setOver(false);

    return {
        /** The switch goes on or off: the page's own cursor gives way to the circle. */
        start() {
            doc.addEventListener("pointermove", moved, true);
            doc.documentElement.addEventListener("pointerleave", left);
            view.div.style.cursor = "none";
            for (const handle of view.div.querySelectorAll(".resize-handle")) handle.style.pointerEvents = "none";
        },
        stop() {
            doc.removeEventListener("pointermove", moved, true);
            doc.documentElement.removeEventListener("pointerleave", left);
            view.div.style.cursor = "";
            for (const handle of view.div.querySelectorAll(".resize-handle")) handle.style.pointerEvents = "";
            stroke = null;
            over = false;
        },

        down(e, clientX, clientY) {
            if (!ready()) return false;
            // Shift is read again on each move (toolFor), so a stroke can change its tool.
            const right = e.button === 2;
            stroke = {right, tool: toolFor(right, e.shiftKey), before: copyEdit(node.edit), x: null, y: null, changed: false};
            mouseX = clientX; mouseY = clientY;
            apply(clientX, clientY);
            return true;
        },
        drag(e, clientX, clientY) {
            mouseX = clientX; mouseY = clientY;
            if (!stroke || !ready()) return;
            stroke.tool = toolFor(stroke.right, e.shiftKey);
            apply(clientX, clientY);
        },
        up() {
            const done = stroke;
            stroke = null;
            if (!done?.changed) return;
            const before = done.before, after = copyEdit(node.edit);
            UndoManager?.add({
                undo: () => setEdit(node, before),
                redo: () => setEdit(node, after),
                description: done.right ? "Place skyline" : "Push skyline",
            });
        },
        rollback() {
            if (stroke) setEdit(node, stroke.before);
            stroke = null;
        },
        hover(e, clientX, clientY) {
            mouseX = clientX; mouseY = clientY;
            over = true;
            // The page is drawn on demand, and a move with no button down asks for nothing
            // else: without this the circle stays where the last drag left it.
            setRenderOne(true);
        },

        /** Each drawn frame while the switch is on: the [ and ] keys. */
        keys() {
            const now = performance.now();
            if (now - lastKeys < 50) return;
            const size = brushSizeFromKeys(node.brush, maxBrushSizeFor(view.videoHeight));
            if (size === null) return;
            node.brushSize = size;
            lastKeys = now;
            setRenderOne(true);
        },

        /** The circle, the size of the disc on the video as it is zoomed now. */
        drawCursor(ctx) {
            if (!over && !stroke) return;
            const [cx, cy] = mouseToCanvas(node, mouseX, mouseY);
            view.getSourceAndDestCoords();
            const radius = node.brush * view.dWidth / (view.sWidth || view.videoWidth || 1);
            ctx.save();
            ctx.strokeStyle = stroke?.tool === "deactivate" ? INACTIVE_COLOR : CURSOR_COLOR;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        },
    };
}
