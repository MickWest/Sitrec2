import {Vector4} from "three";
import {isPanoramicCamera} from "../PanoramicCamera";
import {MASK_HELPERS} from "../LayerMasks";
import {canStylePhotoView} from "./ScriptPhotoView";
import {ScriptPhotoMaterials} from "./ScriptPhotoMaterials";

// Main and Look draw sequentially. Each view owns a lease, so closing one
// Look view cannot dispose a texture or cancel a load another view still uses.
const liveScenes = new WeakMap();
export function acquireLivePhoto(scene, requestRender) {
    let owner = liveScenes.get(scene);
    if (!owner) {
        owner = {pass: new ScriptPhotoSingle({live: true, requestRender}), count: 0};
        liveScenes.set(scene, owner);
    }
    owner.count++;
    let released = false;
    return {pass: owner.pass, release() {
        if (released) return;
        released = true;
        if (--owner.count === 0) {
            liveScenes.delete(scene);
            owner.pass.dispose();
        }
    }};
}

// One owner per live scene or scripted capture. Only substitute materials on
// the actual draw, leaving the meshes and all auxiliary draws untouched.
export class ScriptPhotoSingle {
    constructor({live = false, requestRender, onError} = {}) {
        this.live = live;
        this.requestRender = requestRender;
        this.onError = onError ?? (error => console.warn("Photorealistic materials unavailable", error));
        this.materials = new ScriptPhotoMaterials();
        this.viewport = new Vector4();
        this.styledDraws = 0;
    }

    get textures() {
        return Array.from(this.materials.textures.maps.keys());
    }

    get needsTextures() {
        return this.materials.textures.missing.size > 0;
    }

    loadMissing() {
        return this.materials.textures.loadMissing();
    }

    // A live frame uses the original material for any pending map. A scripted
    // capture instead awaits loadMissing and repeats the index before encoding.
    async loadLive() {
        try {
            do {
                await this.loadMissing();
                if (this.closed) return;
                this.requestRender?.();
                // Moving the camera can reveal another map during this batch.
            } while (this.needsTextures);
        } catch (error) {
            if (!this.closed) this.disable(error);
        }
    }

    disable(error) {
        // A missing file must not cause a request on every animation frame.
        // Switching the option on again creates a new owner and retries.
        this.dispose();
        this.onError(error);
        this.requestRender?.();
    }

    renderView(view, frame, actors) {
        if (!canStylePhotoView(view, isPanoramicCamera)) return view.renderCanvas(frame);
        if (view.scriptPhotoPass) throw new Error("Another capture owns " + view.id + ".");
        this.actors = actors;
        view.scriptPhotoPass = this;
        try {
            view.renderCanvas(frame);
        } finally {
            delete view.scriptPhotoPass;
            this.actors = null;
        }
        if (view.contextLost) throw new Error(view.id + " graphics context lost.");
    }

    world(view, scene, draw, actors = this.actors, sky) {
        if (this.closed || !canStylePhotoView(view, isPanoramicCamera)) return draw();
        const {camera, renderer} = view;
        const {materials, viewport} = this;
        // Script people are helpers. Their contact shadows must disappear
        // with them when a camera does not include that layer.
        if (view.id !== "mainView" && !(camera.layers?.mask & MASK_HELPERS)) actors = undefined;
        materials.prepare(actors, view, sky);
        materials.positionFeet(actors, camera);
        const original = renderer.renderBufferDirect;
        const {debug} = renderer;
        const {checkShaderErrors, onShaderError} = debug;
        let error;
        renderer.renderBufferDirect = (cam, root, geometry, material, object, group) => {
            if (cam !== camera || root !== scene || error || !object.isMesh || object.isSitrecTile ||
                material._dayNightUniforms || material.userData?.isTerrainDayNight) {
                return original.call(renderer, cam, root, geometry, material, object, group);
            }
            try {
                renderer.getCurrentViewport(viewport);
                const surface = materials.select(material, object, geometry, cam, viewport.w);
                if (surface && (!surface.map || materials.textures.maps.has(surface.map))) {
                    material = materials.forDraw(material, object, geometry, surface);
                    this.styledDraws++;
                }
                return original.call(renderer, cam, root, geometry, material, object, group);
            } catch (e) {
                // Let Three finish unwinding its render list and material sides.
                error = e;
            }
        };
        // Also suppress the scripted figure's studio light on parts drawn
        // with native materials, including the first frame of a map load.
        const studioLights = actors?.length && actors.filter(a => a.studioLight?.value);
        try {
            if (studioLights) for (const a of studioLights) a.studioLight.value = false;
            debug.checkShaderErrors = true;
            debug.onShaderError = (...args) => {
                error = new Error("A photorealistic surface shader failed to compile.");
                onShaderError?.(...args);
            };
            draw();
        } finally {
            if (studioLights) for (const a of studioLights) a.studioLight.value = true;
            renderer.renderBufferDirect = original;
            debug.checkShaderErrors = checkShaderErrors;
            debug.onShaderError = onShaderError;
        }
        if (error) {
            if (!this.live) throw error;
            this.disable(error);
        } else if (this.live && this.needsTextures && !materials.textures.loading) {
            this.loadLive();
        }
    }

    dispose() {
        if (this.closed) return;
        this.closed = true;
        this.materials.dispose();
    }
}
