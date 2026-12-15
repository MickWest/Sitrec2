import {addWindowControls} from "../timeline/WindowControls";
import {registerSurfaceInteraction} from "../SurfaceInteraction";
// The compass UI displays the compass rose and the heading
// base on an input camera node

import {CNodeViewUI} from "./CNodeViewUI";
import {getAzElFromPositionAndForward, getCompassHeading} from "../SphericalMath";
import {Globals, NodeMan} from "../Globals";
import {Vector3} from "three";
import {arModeManager} from "../ARMode";

import {windSourceShortLabel} from "./WindSources";
import {t} from "../i18n";
import {getHUDColor} from "../HUDColor";
import {viewControlLabel, viewMenuKey} from "../ViewUIBarMenus";

export class   CNodeCompassUI extends CNodeViewUI {

    constructor(v) {
        super(v);
        addWindowControls(this);
        this.input("camera");  // a camera node

        // addText(key, text, x, y, size, color, align, font) {
        if(Globals.showCompassElevation === false) {
            this.text = this.addText("heading", "0°", 50, 20, 20, "hud", "center", "Arial")
        }
        else {
            this.text = this.addText("heading", "0°", 50, 20, 16, "hud", "center", "Arial")
        }

        this.cx = 50;
        this.cy = 60;
        this.doubleClickFullScreen = false;

        // State tracking for optimization
        this.lastHeading = null;
        this.lastElevation = null;
        this.lastTargetWindFrom = null;
        this.lastLocalWindFrom = null;
        this.lastARMode = false;
        this.lastWindSourceKey = null;
        
        // Enable pointer events for compass interactions (overrides parent's ignoreMouseEvents)
        this.canvas.style.pointerEvents = 'auto';
        // Say what the colored triangles are (added 2026-11-03).
        this.canvas.title = t("custom.wind.compass.tooltip");

        // The compass is a `relativeTo` child of a big view, so it already has a
        // Show ▸ Views row for its own visibility. Mirror THAT controller into the
        // host view's header menu, where a user looking for "is the compass on?"
        // expects to find it. Same controller, so no second flag and no onChange to
        // keep in step. Only the views listed in VIEW_UIBAR_MENUS ask for the slot,
        // so publishing under the host id is enough — see src/ViewUIBarMenus.js.
        const hostView = this.in.relativeTo;
        if (hostView && this.showHideController) {
            this.showHideController.name(viewControlLabel(hostView.id, t("viewMenus.compass")))
                .shareAs(viewMenuKey(hostView.id, "compass"))
                .asViewCheckbox(hostView.id, t("viewMenus.compass"));
        }
        
        this.installInteraction();
    }

    installInteraction() {
        this.unregisterCompassInteraction = registerSurfaceInteraction(this.canvas, {
            model: this, view: this, profile: "compass", cursor: "pointer", intent: {kind: "click", priority: 85},
            click: () => this.activateCompass(),
            contextMenu: e => {
                if (e.pointerType === "touch" && Globals.isMobile && this.in.relativeTo?.id === "lookView") this.toggleARMode();
            },
        });
    }

    activateCompass() {
        const view = this.in.relativeTo;
        if (view?.id === "mainView") {
            view.controls.fixUp(true);
            // The existing heading solver converges over these corrections.
            for (let i = 0; i < 4; i++) view.controls.fixHeading(0);
        } else if (view?.id === "lookView") {
            Globals.showCompassElevation = !Globals.showCompassElevation;
            NodeMan.iterate((id, node) => {
                if (node instanceof CNodeCompassUI) node.lastHeading = null;
            });
        }
    }

    async toggleARMode() {
        if (Globals.arMode) {
            arModeManager.disableARMode();
            alert('AR Mode disabled');
        } else {
            const view = this.in.relativeTo;
            if (view?.id === "lookView") {
                // If permission not yet granted, show a button that user must click
                // (iOS requires permission request in a direct user gesture, not setTimeout)
                if (!arModeManager.permissionGranted) {
                    this.showARPermissionButton();
                } else {
                    // Permission already granted, activate directly
                    const success = await arModeManager.enableARMode(this.in.camera);
                    if (success) {
                        alert('AR Mode enabled! Point your device to look around.');
                    } else {
                        alert('Failed to enable AR Mode. Please check permissions.');
                    }
                }
            }
        }
    }
    
    showARPermissionButton() {
        // Create overlay with button
        const overlay = document.createElement('div');
        overlay.style.position = 'fixed';
        overlay.style.top = '0';
        overlay.style.left = '0';
        overlay.style.width = '100%';
        overlay.style.height = '100%';
        overlay.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
        overlay.style.display = 'flex';
        overlay.style.flexDirection = 'column';
        overlay.style.justifyContent = 'center';
        overlay.style.alignItems = 'center';
        overlay.style.zIndex = '10000';
        
        const message = document.createElement('div');
        message.textContent = 'Enable AR Mode to use device orientation';
        message.style.color = 'white';
        message.style.fontSize = '18px';
        message.style.marginBottom = '20px';
        message.style.textAlign = 'center';
        message.style.padding = '0 20px';
        
        const button = document.createElement('button');
        button.textContent = 'Allow AR Mode';
        button.style.padding = '15px 30px';
        button.style.fontSize = '18px';
        button.style.backgroundColor = '#4CAF50';
        button.style.color = 'white';
        button.style.border = 'none';
        button.style.borderRadius = '8px';
        button.style.cursor = 'pointer';
        button.style.marginBottom = '10px';
        
        const cancelButton = document.createElement('button');
        cancelButton.textContent = 'Cancel';
        cancelButton.style.padding = '10px 20px';
        cancelButton.style.fontSize = '16px';
        cancelButton.style.backgroundColor = '#666';
        cancelButton.style.color = 'white';
        cancelButton.style.border = 'none';
        cancelButton.style.borderRadius = '8px';
        cancelButton.style.cursor = 'pointer';
        
        // Button click handler - this is a direct user gesture!
        button.onclick = async () => {
            console.log("AR permission button clicked - requesting permission");
            const granted = await arModeManager.requestPermission();
            document.body.removeChild(overlay);
            
            if (granted) {
                console.log("Permission granted, enabling AR mode");
                const success = await arModeManager.enableARMode(this.in.camera);
                if (success) {
                    alert('AR Mode enabled! Point your device to look around.');
                } else {
                    alert('Failed to enable AR Mode.');
                }
            } else {
                console.log("Permission denied");
                alert('AR Mode requires device orientation permission.');
            }
        };
        
        cancelButton.onclick = () => {
            console.log("AR permission request cancelled");
            document.body.removeChild(overlay);
        };
        
        overlay.appendChild(message);
        overlay.appendChild(button);
        overlay.appendChild(cancelButton);
        document.body.appendChild(overlay);
    }


    renderCanvas(frame) {
        if (this.overlayView && !this.overlayView.visible) return;


        // get the three.js camera from the camera node
        const camera = this.in.camera.camera;
        // get the camera's forward vector, the negative z basis from its matrix
        const forward = new Vector3();
        camera.getWorldDirection(forward);

        // get the heading of the camera, in radians
        const heading = getCompassHeading(camera.position, forward, camera);
        // AZELISSUE: CORRECT - using camera.getWorldDirection() which auto-negates camera's -Z to forward
        const azel =  getAzElFromPositionAndForward(camera.position, forward);
        const elevationRound = Math.round(azel[1] * 10) / 10;

        // convert to 0..360 degrees for display
        const headingDeg = heading * 180 / Math.PI;
        // make sure it's positive
        const headingPos = (headingDeg + 360) % 360;
        // Wrap after rounding too: a heading just west of north rounds to 360.
        // Tiny camera-direction roundoff near north must not flicker between 0 and 360.
        const headingRound = (Math.round(headingPos * 10) % 3600) / 10;

        // Get current wind states for change detection
        const targetWind = NodeMan.get("targetWind", false);
        const localWind = NodeMan.get("localWind", false);
        const windField = NodeMan.get("windField", false);
        const currentTargetWindFrom = targetWind?.from;
        const currentLocalWindFrom = localWind?.from;
        // The source name, as the menus show it ("Track: <name>", not the
        // internal key). With Separate Wind Sources, both.
        const currentWindSourceKey = windField?.source
            ? windSourceShortLabel(windField.source)
                + (windField.sourceSeparate && windField.sourceLocal !== windField.source
                    ? " / " + windSourceShortLabel(windField.sourceLocal) : "")
            : null;
        const hudColor = getHUDColor();

        // Update canvas dimensions FIRST so we can detect resize
        this.adjustSize();

        // Check if anything has changed (including AR mode status)
        // Also redraw if canvas size changed (resize event)
        if (this.lastHeading === headingRound && this.lastElevation === elevationRound &&
            this.lastTargetWindFrom === currentTargetWindFrom &&
            this.lastLocalWindFrom === currentLocalWindFrom &&
            this.lastWindSourceKey === currentWindSourceKey &&
            this.lastARMode === Globals.arMode &&
            this.lastHUDColor === hudColor &&
            this.lastCanvasWidth === this.widthPx && this.lastCanvasHeight === this.heightPx) {
            return; // Nothing changed, early out
        }
        
        // Store canvas dimensions to detect resize
        this.lastCanvasWidth = this.widthPx;
        this.lastCanvasHeight = this.heightPx;

        // set the text to the rounded heading
        let headingText = "";
        if(Globals.showCompassElevation === false) {
            headingText = headingRound + "°";
        }
        else {
            headingText = headingRound + "° / " + elevationRound + "°";
        }
        
        // Add AR mode indicator if active
        const view = this.in.relativeTo;
        if (Globals.arMode && view?.id === "lookView") {
            headingText = "🎯 " + headingText + " AR";
        }
        
        this.removeText("heading");
        this.text = this.addText("heading", headingText, 50, 20,
            Globals.showCompassElevation ? 16 : 20, "hud", "center", "Arial");

        // Wind source label (small, attribution-style, under the compass rose)
        this.removeText("windSource");
        if (windField && currentWindSourceKey) {
            this.addText("windSource", "Wind: " + currentWindSourceKey, 50, 97, 7, "#aaaaaa", "center", "Arial");
        }

        // after updating the text, render the text (handles autoFill and context scaling)
        // The parent class renderCanvas will call adjustSize() and applyPendingResize()
        super.renderCanvas(frame);

        // Update state. lastElevation must be tracked unconditionally — if it is
        // only updated when elevation is displayed, the change-guard above keeps
        // failing every frame (lastElevation stuck at its init value), redrawing
        // the compass and calling removeText()->setRenderOne(true) every frame,
        // which re-armed the render loop and pegged CPU.
        this.lastHeading = headingRound;
        this.lastElevation = elevationRound;
        this.lastTargetWindFrom = currentTargetWindFrom;
        this.lastLocalWindFrom = currentLocalWindFrom;
        this.lastWindSourceKey = currentWindSourceKey;
        this.lastARMode = Globals.arMode;
        this.lastHUDColor = hudColor;

        // now draw a centered arrow rotated by the heading

        // make a 2D point at 50,0 (north)
        // rotate it around 50,50 by the heading
        // draw a line from 50,50 to the rotated point


        const c = this.ctx;


        // draw the letter N in the center
        c.fillStyle = hudColor;
        c.font = this.px(17)+'px Arial';
        c.textAlign = 'center';
        c.fillText('N', this.px(this.cx), this.py(this.cy+7));


        let length = 35;

        let arrowScale = 0.25;

        if (targetWind) {
            const fromDegrees = targetWind.from;
            const fromRadians = heading + 2*Math.PI - fromDegrees * Math.PI / 180;

            const c = this.ctx;
            c.strokeStyle = '#FFFF40';
            c.lineWidth = 2.5;
            c.beginPath();
            const gap = 10;
            const segment = (length ) / 2
            // rLine draws lines rotated about cx,cy

            this.rLine(this.cx-3,this.cy-length,this.cx,this.cy-length*(1-arrowScale),fromRadians);
            this.rLine(this.cx+3,this.cy-length,this.cx,this.cy-length*(1-arrowScale),fromRadians);
            this.rLine(this.cx+3,this.cy-length,this.cx-3,this.cy-length,fromRadians);
            c.stroke();

        }

        if (localWind) {
            const fromDegrees = localWind.from;
            const fromRadians = heading + 2*Math.PI - fromDegrees * Math.PI / 180;

            const c = this.ctx;
            c.strokeStyle = '#40FF40';
            c.lineWidth = 2.5;
            c.beginPath();
            const gap = 10;
            const segment = (length ) / 2
            // rLine draws lines rotated about cx,cy

            this.rLine(this.cx-3,this.cy-length,this.cx,this.cy-length*(1-arrowScale),fromRadians);
            this.rLine(this.cx+3,this.cy-length,this.cx,this.cy-length*(1-arrowScale),fromRadians);
            this.rLine(this.cx+3,this.cy-length,this.cx-3,this.cy-length,fromRadians);
            c.stroke();

        }


        // finally the compass line (so it's on top of the wind markers)
        c.strokeStyle = hudColor;
        c.lineWidth = 2.5;
        c.beginPath();
        length = 30;
        const gap = 10;
        const segment = (length ) / 2
        // rLine draws lines rotated about cx,cy
        //this.rLine(this.cx,this.cy+length,this.cx,this.cy-length,heading);

        this.rLine(this.cx,this.cy+length,this.cx,this.cy+gap,heading);
        this.rLine(this.cx,this.cy-length,this.cx,this.cy-gap,heading);


        this.rLine(this.cx,this.cy-length,this.cx-3,this.cy-length*0.5,heading);
        this.rLine(this.cx,this.cy-length,this.cx+3,this.cy-length*0.5,heading);
        c.stroke();

    }
    
    dispose() {
        // The surface interaction from installInteraction() is the compass's only
        // listener; touch and long press are handled by the interaction router.
        this.unregisterCompassInteraction?.();
        super.dispose();
    }



}
