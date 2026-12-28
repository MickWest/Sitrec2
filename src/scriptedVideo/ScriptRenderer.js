// The script supplies a timeline and a compositor to the regular movie exporter.
// A script second can hold, reverse or skip project time. Always sample camera
// moves, fades and captions by output index, even on repeated scene frames.
import {Globals, NodeMan} from "../Globals";
import {par} from "../par";
import {beginVideoCapture, prepareCaptureFrame} from "../VideoCaptureFrame";
import {applyTimeline} from "../timeline/MenuTimeline";
import {ScriptOutputSize} from "./ScriptOutputSize";
import {isPanoramicCamera} from "../PanoramicCamera";
import {canStylePhotoView} from "./ScriptPhotoView";

export async function parseRenderScript(sv) {
    const errors = await sv.parse();
    if (errors === null) throw new Error("The script changed. Try rendering again.");
    if (errors.length) throw new Error(errors[0]);
    if (!(sv.totalDuration > 0)) throw new Error("The active script has no timed commands.");
}

export function scriptRenderPlan(sv, options = sv) {
    const photorealistic = options.photorealistic === true;
    const fps = sv.outFps;
    const height = options.outH;
    const width = options.outW;
    const frames = Math.max(1, Math.round(sv.totalDuration * fps));
    const totalFrames = sv.renderMaxFrames > 0 ? Math.min(frames, sv.renderMaxFrames) : frames;
    return {
        fps, totalFrames, totalSourceFrames: totalFrames, playbackSpeed: 1,
        frameAt: i => sv.sitFrameAt(i / fps),
        layout: {width, height, scale: height / 1080},
        progressLabel: `Rendering scripted video (${width} × ${height}, ${fps} fps)…`,
        photorealistic,
        outputName: photorealistic ? "scripted_photorealistic" : "scripted",
        createCapture: settings => createScriptCapture(sv, options, {width, height, fps, ...settings, photorealistic}),
    };
}

function compositeView(ctx, view, dx, dy, dw, dh, alpha) {
    const cw = view.canvas.width, ch = view.canvas.height;
    if (cw <= 0 || ch <= 0) return;
    const s = Math.min(dw / cw, dh / ch);
    const w = cw * s, h = ch * s;
    ctx.globalAlpha = alpha;
    ctx.drawImage(view.canvas, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
    ctx.globalAlpha = 1;
}

function createScriptCapture(sv, options, {width, height, fps, preview, loading, photorealistic}) {
    let materials, disposed = false;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    const panes = new ScriptOutputSize(height, options.superSample);
    const samples = Math.max(1, options.motionBlurSamples);
    const visible3DViewIds = [];
    const savedViews = new Map();
    const savedTiles = new Map();
    const main = NodeMan.get("mainCamera", false)?.camera;
    const savedMain = main?.clone(false);
    const terrain = NodeMan.get("terrainUI", false);
    const savedTerrain = terrain && {
        disableDynamicSubdivision: terrain.disableDynamicSubdivision,
        textureDetail: terrain.textureDetail, elevationDetail: terrain.elevationDetail,
    };
    const savedT = sv._currentT;
    // The export loop owns capture during encoding. A dialog sample also
    // needs exclusive access while the temporary pane sizes are installed.
    const release = preview ? beginVideoCapture() : null;
    let restore, cover, lastIndex;
    try {
        Globals.scriptedVideoRendering = true;
        sv.prepare();
        restore = sv._enterScriptedMode();
        if (!preview) {
            cover = document.createElement("div");
            cover.style.cssText = "position:fixed;inset:0;background:#000;z-index:2147483646";
            document.body.appendChild(cover);
        }
        if (terrain) {
            terrain.disableDynamicSubdivision = false;
            for (const key of ["textureDetail", "elevationDetail"]) {
                if (savedTerrain[key] !== undefined) terrain[key] = savedTerrain[key] * options.terrainDetail;
            }
        }
    } catch (error) {
        dispose();
        throw error;
    }

    // Keep cuts crisp, and advance a moving shot's fades once per output
    // frame regardless of how many tile traversals the shared settler needs.
    function prepareTiles(index, t) {
        const tiles = NodeMan.get("buildings3DTiles", false);
        if (!tiles?._perView) return;
        const moving = loading !== "full" && sv.classifyRenderFrame(index, t, 1 / fps) === "continuous";
        for (const [id, pv] of Object.entries(tiles._perView)) {
            if (!pv.renderer) continue;
            if (!savedTiles.has(pv)) savedTiles.set(pv, {
                error: pv.renderer.errorTarget, duration: pv.fadePlugin?.fadeDuration,
            });
            if (id === "mainView" && sv.renderTilesError) pv.renderer.errorTarget = sv.renderTilesError;
            if (pv.fadePlugin && !preview) {
                pv.fadePlugin.fadeDuration = moving ? savedTiles.get(pv).duration : 0;
                pv.scriptFadeStep = index === lastIndex ? 0 : 1000 / fps;
            }
        }
        lastIndex = index;
    }

    async function renderFrame(frame, settler, index) {
        const t = index / fps;
        sv._currentT = t;
        sv.applySettingsForTime(t);
        const layers = [];
        visible3DViewIds.length = 0;
        for (const [id, rect] of Object.entries(sv.activeLayoutAt(t))) {
            const {left, top, width: w, height: h} = rect;
            // During slides a pane can be entirely outside the output. It
            // should neither compete for downloads nor delay a settled frame.
            if (left >= 1 || top >= 1 || left + w <= 0 || top + h <= 0 || w <= 0 || h <= 0) continue;
            const view = NodeMan.get(id, false);
            const opacity = sv.viewOpacityAt(id, t);
            if (!view?.canvas || opacity <= 0.004) continue;
            const pw = Math.max(2, Math.round(w * width)), ph = Math.max(2, Math.round(h * height));
            panes.set(view, pw, ph);
            layers.push({view, x: left * width, y: top * height, pw, ph, opacity});
            if (view.camera) visible3DViewIds.push(id);
        }
        for (const {data: view} of Object.values(NodeMan.list)) {
            if (!view.renderer || !view.setVisibleRaw || !view.camera) continue;
            if (!savedViews.has(view)) savedViews.set(view, panes.saved.get(view)?.visible ?? view.visible);
            view.setVisibleRaw(visible3DViewIds.includes(view.id));
        }
        prepareTiles(index, t);

        async function prepare(sf, time) {
            sv._currentT = time;
            par.frame = sf;
            applyTimeline();
            // Terrain selects its tiles during the scene update. Give it the
            // new camera even on the first draw after a seek or a cut.
            sv.applyCameraForTime(time);
            await prepareCaptureFrame(sf);
            if (visible3DViewIds.includes("mainView")) {
                await sv._mapLayers?.prepareFrame(time);
                await sv._people?.prepareFrame(time, sf);
            }
            sv.applyCameraForTime(time);
            for (const {view} of layers) {
                if (!view.camera) continue;
                if (view.id !== "mainView") view.prepareCameraForFrame?.(sf);
                view.updateIsIR?.();
                view.camera.updateMatrix();
                view.camera.updateMatrixWorld(true);
            }
            if (photorealistic && !materials && layers.some(({view}) => canStylePhotoView(view, isPanoramicCamera))) {
                const {ScriptPhotoSingle} = await import("./ScriptPhotoSingle");
                if (disposed) throw new Error("Script capture closed.");
                materials = new ScriptPhotoSingle();
            }
        }

        await prepare(frame, t);
        // Cameras have their final scripted pose already. Passing undefined
        // prevents the normal lock-track controller moving the main camera.
        if (settler && visible3DViewIds.length && await settler.prepareTiles(undefined, visible3DViewIds)) {
            await prepare(frame, t);
        }
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, width, height);
        for (let k = 0; k < samples; k++) {
            const time = t + k / (samples * fps);
            const sf = k ? sv.sitFrameAt(time) : frame;
            if (k) await prepare(sf, time);
            for (const {view, x, y, pw, ph, opacity} of layers) {
                if (view.camera) NodeMan.preRenderAll(view);
                if (materials) materials.renderView(view, sf, sv._people?.actors);
                else view.renderCanvas(sf);
                if (view.camera) for (const node of NodeMan.getPostRenderNodes()) node.postRender(view);
                if (materials?.needsTextures) return;
                compositeView(ctx, view, x, y, pw, ph, opacity / (k + 1));
            }
        }
        sv._currentT = t;
        if (samples > 1) {
            par.frame = frame;
            sv.applyCameraForTime(t);
        }
        sv._drawTexts(ctx, width, height, t);
    }

    async function render(frame, settler, mayRepeat, index = 0) {
        try {
            await renderFrame(frame, settler, index);
            // Each retry resolves at least one more file from a finite
            // library. Repeat the complete index so mixed layouts and all
            // earlier motion samples are rebuilt from clean canvases.
            while (materials?.needsTextures) {
                await materials.loadMissing();
                await renderFrame(frame, null, index);
            }
        } catch (error) {
            if (photorealistic && error instanceof Error && !error.message.startsWith("Script frame ")) {
                error.message = "Script frame " + index + " (" + (index / fps).toFixed(3) + " s). " + error.message;
            }
            throw error;
        }
    }

    function dispose() {
        disposed = true;
        try {
            cover?.remove();
            if (terrain) Object.assign(terrain, savedTerrain);
            for (const [pv, saved] of savedTiles) {
                if (pv.renderer) pv.renderer.errorTarget = saved.error;
                if (pv.fadePlugin) pv.fadePlugin.fadeDuration = saved.duration;
                delete pv.scriptFadeStep;
            }
            panes.restore();
            for (const [view, visible] of savedViews) view.setVisibleRaw(visible);
            restore?.();
            if (main) main.copy(savedMain, false);
            sv._currentT = savedT;
        } finally {
            materials?.dispose();
            Globals.scriptedVideoRendering = false;
            release?.();
            applyTimeline();
        }
    }

    return {render, finish: () => canvas, visible3DViewIds, dispose,
        get styledDraws() { return materials?.styledDraws ?? 0; }};
}
