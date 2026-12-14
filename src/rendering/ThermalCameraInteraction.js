import {Matrix4} from "three";

const SETTLE_MS = 160;
const LAG_MS = 250;
const navigationKeys = new Set(["w", "a", "s", "d", "PageUp", "PageDown", "-", "=", "+"]);

// The panes draw in sequence, but the browser presents them together. Keep
// one lag measurement per refresh and share the decision across thermal panes.
export class ThermalPreview {
    cameras = new Set();
    slowFrames = 0;
    timelineDrag = false;

    observe(interaction, paused, timelineDrag, drawStart) {
        if (timelineDrag !== this.timelineDrag) this.resetLag();
        this.timelineDrag = timelineDrag;
        if (interaction.active) this.cameras.add(interaction);
        // Playback can resume before a paused pose edit's settle timer fires.
        // Clear it before the first pane draws, even if it came from a later pane.
        if (!paused) {
            for (const camera of this.cameras) {
                if (!camera.inputPulse && !camera.holdingCamera()) camera.finish();
            }
        }
        if (timelineDrag || this.cameras.size) this.measureLag(drawStart);
    }

    finish(interaction) {
        this.cameras.delete(interaction);
        if (!this.cameras.size) this.resetLag();
    }

    get simplified() {
        return this.slowFrames >= 2 && (this.timelineDrag || this.cameras.size > 0);
    }

    // Time the draw through the next display refresh. Measuring until the next
    // input instead would count a motionless pointer as a slow frame. Once the
    // preview takes over, keep it until release so its fast draws don't cause
    // repeated switches back to the expensive renderer.
    measureLag(start = performance.now()) {
        if (this.simplified || this.lagRequest != null) return;
        this.lagRequest = requestAnimationFrame(() => {
            this.lagRequest = null;
            this.slowFrames = performance.now() - start > LAG_MS ? this.slowFrames + 1 : 0;
        });
    }

    resetLag() {
        if (this.lagRequest != null) cancelAnimationFrame(this.lagRequest);
        this.lagRequest = null;
        this.slowFrames = 0;
    }
}

// Sample the camera actually used to draw the image, after parent transforms, PTZ offsets,
// video pan and zoom. This also covers editors that move the camera through a track.
export class ThermalCameraInteraction {
    constructor(view, cameraMenu, requestRender, preview = new ThermalPreview()) {
        this.view = view;
        this.world = new Matrix4();
        this.projection = new Matrix4();
        this.pointers = new Map();
        this.keys = new Set();
        this.requestRender = requestRender;
        this.active = false;
        this.preview = preview;
        const win = view.canvas?.ownerDocument?.defaultView;
        if (!win) return;
        this.listeners = new win.AbortController();
        const listen = (type, callback) => win.addEventListener(type, callback,
            {capture: true, passive: true, signal: this.listeners.signal});
        const cameraTarget = target => !!target?.nodeType && (view.div?.contains(target) || cameraMenu()?.contains(target) ||
            !!target.closest?.('[data-widget-id="camera"], [data-widget-id="observer"]'));
        listen("pointerdown", e => {
            this.pointers.set(e.pointerId, {camera: cameraTarget(e.target), moved: false});
            this.released = false;
        });
        const endPointer = e => {
            if (this.pointers.delete(e.pointerId) && !this.pointers.size && !this.keys.size) this.finish();
        };
        listen("pointermove", e => {
            const pointer = this.pointers.get(e.pointerId);
            if (!pointer) return;
            // A mouse released outside the window can return with no pointerup.
            if (e.buttons) pointer.moved = true;
            else endPointer(e);
        });
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) listen(type, endPointer);
        const pulse = e => {
            if (!cameraTarget(e.target)) return;
            this.released = false;
            this.inputPulse = true;
            this.settle();
        };
        listen("wheel", pulse);
        listen("input", pulse);
        listen("keydown", e => {
            const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
            const field = e.target?.closest?.("input, textarea, select, [contenteditable=true]");
            const nav = navigationKeys.has(key) && !field && view.controls?.enabled;
            if (nav || (cameraTarget(e.target) && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key))) {
                this.released = false;
                this.keys.add(e.code || key);
            }
        });
        listen("keyup", e => {
            if (this.keys.delete(e.code || e.key) && !this.keys.size && !this.pointers.size) this.finish();
        });
        listen("blur", e => {
            if (e.target === win) {
                this.keys.clear();
                this.pointers.clear();
                this.finish();
            }
        });
    }

    observe(frame, paused, timelineDrag, drawStart) {
        const camera = this.view.camera;
        camera.updateWorldMatrix(true, false);
        const changed = camera.matrixWorld.elements.some((value, i) =>
            Math.abs(value - this.world.elements[i]) > (i >= 12 ? 1e-6 : 1e-12)) ||
            camera.projectionMatrix.elements.some((value, i) =>
                Math.abs(value - this.projection.elements[i]) > 1e-10 * Math.max(1, Math.abs(value)));
        const sameFrame = frame === this.frame;
        this.world.copy(camera.matrixWorld);
        this.projection.copy(camera.projectionMatrix);
        const ready = this.frame !== undefined && !this.timelineDrag && !timelineDrag;
        this.frame = frame;
        this.timelineDrag = timelineDrag;
        const held = this.holdingCamera();
        // A changing track during playback is expected. A changed pose at a fixed
        // playhead also catches external editors and programmatic camera adjustments.
        if (ready && changed && !this.released && (held || this.inputPulse || (paused && sameFrame))) {
            this.active = true;
            if (!held && !this.inputPulse) this.settle();
        }
        this.released = false;
        this.preview.observe(this, paused, timelineDrag, drawStart);
    }

    holdingCamera() {
        if (this.keys.size) return true;
        for (const pointer of this.pointers.values()) if (pointer.camera && pointer.moved) return true;
        return false;
    }

    settle() {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.inputPulse = false;
            if (!this.holdingCamera()) this.finish();
        }, SETTLE_MS);
    }

    finish() {
        clearTimeout(this.timer);
        this.preview.finish(this);
        this.inputPulse = false;
        this.released = true;
        if (!this.active) return;
        this.active = false;
        this.requestRender();
    }

    dispose() {
        this.listeners?.abort();
        this.preview.finish(this);
        clearTimeout(this.timer);
    }
}
