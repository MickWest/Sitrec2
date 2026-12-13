import {ViewMan} from "./CViewManager";
import {drawAttributionOnCanvas} from "./AttributionOverlay";
import {drawVideoWatermark} from "./utils";
import {getCanvasDisplayRect} from "./VideoExporter";
import {drawCaptureView, prepareCaptureFrame} from "./VideoCaptureFrame";
import {createVideoFormatExportLayer} from "./videoFilters/VideoFormatLayer";

// The dialog and encoder use the same output pixels, independent of how
// much space the settings panel leaves for displaying the preview.
export function viewportCaptureLayout({retina = false, view = null, footer = null} = {}) {
    const scale = retina ? (window.devicePixelRatio || 1) : 1;
    const viewsHeight = view?.heightPx ?? ViewMan.heightPx;
    return {
        width: Math.round((view?.widthPx ?? ViewMan.widthPx) * scale),
        height: Math.round((viewsHeight + (footer?.height ?? 0)) * scale),
        originY: ViewMan.topPx, viewsHeight, scale, footer,
    };
}

// As in SingleViewCapture, draw copies WebGL buffers synchronously. Finish
// applies effects only to the chosen frame, after any loading passes.
export async function createViewportCapture(layout, {fps, viewportVideo = true}) {
    const {width, height, originY, viewsHeight, scale, footer} = layout;
    const {getMotionAnalysisOverlays} = await import("./CMotionAnalysisUI");
    const {getPointTrackOverlays} = await import("./CObjectTracking");
    const {CNodeView3D} = await import("./nodes/CNodeView3D");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const compositeCtx = canvas.getContext("2d");
    const visible3DViewIds = [];
    const host = ViewMan.get("lookView", false);
    let formatLayer = null;
    if (host?.widthPx > 0 && host.heightPx > 0) {
        formatLayer = await createVideoFormatExportLayer(host, {
            width: Math.max(2, Math.round(host.widthPx * scale / 2) * 2),
            height: Math.max(2, Math.round(host.heightPx * scale / 2) * 2),
            fps,
        });
    }

    async function render(frame, settler = null, mayRepeat = true) {
        // The warm-up established which cameras contribute to this layout.
        await prepareCaptureFrame(frame, settler, visible3DViewIds);
        draw(frame, mayRepeat);
    }

    function draw(frame, mayRepeat = true) {
        compositeCtx.fillStyle = '#000000';
        compositeCtx.fillRect(0, 0, width, height);

        const nonOverlays = [];
        const overlays = [];

        visible3DViewIds.length = 0;
        ViewMan.updateZOrder();
        ViewMan.computeEffectiveVisibility();

        ViewMan.iterate((id, view) => {
            if (view._effectivelyVisible) {
                if (view.overlayView) {
                    // An overlay composites onto its parent's rectangle. A
                    // separateVisibility overlay (e.g. annotateOverlay) can be
                    // "visible" while its parent view is hidden — its canvas sits
                    // inside the parent's display:none div, laid out at 0x0 — so
                    // it is not on screen and must not be drawn.
                    if (view.overlayView._effectivelyVisible) {
                        overlays.push(view);
                    }
                } else {
                    nonOverlays.push(view);
                    if (view instanceof CNodeView3D) {
                        visible3DViewIds.push(id);
                    }
                }
            }
        });

        // Composite in the on-screen stacking order: updateZOrder assigns
        // zIndex per view (alwaysOnTop / scriptZ / larger-area-lower), so
        // draw bottom-up by zIndex rather than ViewMan insertion order —
        // otherwise a fullscreen view registered after its insets paints
        // over them in the export while sitting below them on screen.
        nonOverlays.sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

        const drawOverlay = (view) => {
            const alpha = view.transparency !== undefined ? view.transparency : 1;
            if (alpha <= 0) return;
            if (view.canvas && (view.canvas.style.display === "none" || view.canvas.style.visibility === "hidden")) {
                // Hidden overlay canvases can retain stale pixels if they were previously shown.
                // Skip drawing them to match on-screen presentation.
                return;
            }

            if (view.canvas) {
                const ctx = view.canvas.getContext('2d');
                ctx.clearRect(0, 0, view.canvas.width, view.canvas.height);
            }
            drawCaptureView(view, frame);
            // Skip 0-sized canvases (drawImage throws InvalidStateError on them).
            if (view.canvas && view.canvas.width > 0 && view.canvas.height > 0) {
                const parentView = view.overlayView;
                const x = parentView.leftPx * scale;
                const y = (parentView.topPx - originY) * scale;
                compositeCtx.globalAlpha = alpha;
                compositeCtx.drawImage(view.canvas, x, y, parentView.widthPx * scale, parentView.heightPx * scale);
                compositeCtx.globalAlpha = 1;
            }
        };

        for (const view of nonOverlays) {
            // Fades and widening can animate the overlays on a still scene.
            drawCaptureView(view, frame, {viewportVideo, mayRepeat});
            if (view.renderer) {
                view.renderer.getContext().finish();
            }
            // drawImage throws InvalidStateError on a 0-sized source canvas,
            // which can happen for a view that has not been laid out yet.
            if (view.canvas && view.canvas.width > 0 && view.canvas.height > 0) {
                // Here the composite is in div space, so it is the 3D canvas that has to
                // go into its letterboxed sub-rect - the mirror image of the single-view
                // export, where the composite is the canvas and the overlays move. Either
                // way the sim and the video overlay must land in the same rectangle.
                const rect = getCanvasDisplayRect(view);
                const x = (view.leftPx + rect.x) * scale;
                const y = (view.topPx + rect.y - originY) * scale;
                compositeCtx.drawImage(view.canvas, x, y, rect.width * scale, rect.height * scale);
            }
            // An overlay canvas lives inside its parent's div, so on screen it
            // stacks with the parent — draw each parent's overlays before the
            // next (higher) view, not after all views.
            for (const overlay of overlays) {
                if (overlay.overlayView === view) {
                    drawOverlay(overlay);
                }
            }
            // The Point Track overlay is a canvas in this view's div, above the
            // view's overlays. view.renderCanvas() above has just redrawn it.
            for (const pointTrack of getPointTrackOverlays()) {
                if (pointTrack.view === view && pointTrack.canvas.width > 0 && pointTrack.canvas.height > 0) {
                    compositeCtx.drawImage(pointTrack.canvas, view.leftPx * scale, (view.topPx - originY) * scale,
                        view.widthPx * scale, view.heightPx * scale);
                }
            }
        }

        formatLayer?.capture(nonOverlays.flatMap(view =>
            [view, ...overlays.filter(overlay => overlay.overlayView === view)]));
    }

    function finish(outputFrame) {
        if (formatLayer) {
            const host = formatLayer.host;
            formatLayer.draw(compositeCtx, host.leftPx * scale, (host.topPx - originY) * scale,
                host.widthPx * scale, host.heightPx * scale, outputFrame);
        }
        const motionOverlays = getMotionAnalysisOverlays();
        if (motionOverlays?.videoView) {
            const vv = motionOverlays.videoView;
            const x = vv.leftPx * scale;
            const y = (vv.topPx - originY) * scale;
            if (motionOverlays.overlay) {
                compositeCtx.drawImage(motionOverlays.overlay, x, y, vv.widthPx * scale, vv.heightPx * scale);
            }
            if (motionOverlays.graphCanvas) {
                const gw = 200 * scale;
                const gh = 80 * scale;
                const gx = x + vv.widthPx * scale - gw - 10 * scale;
                const gy = y + vv.heightPx * scale - gh - 10 * scale;
                compositeCtx.drawImage(motionOverlays.graphCanvas, gx, gy, gw, gh);
            }
        }

        drawVideoWatermark(compositeCtx, width);
        // The attribution goes at the bottom of the views, above a footer.
        drawAttributionOnCanvas(compositeCtx, width, Math.round(viewsHeight * scale));
        if (footer) {
            compositeCtx.save();
            compositeCtx.translate(0, viewsHeight * scale);
            compositeCtx.scale(scale, scale);
            footer.draw(compositeCtx, width / scale, footer.height);
            compositeCtx.restore();
        }
        return canvas;
    }

    return {
        canvas, visible3DViewIds, render, draw, finish,
        get sceneEffectsIncluded() { return !!formatLayer?.captured; },
        dispose() { formatLayer?.dispose(); },
    };
}
