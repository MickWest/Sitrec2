import {bindControllerUndo} from "./ControllerUndo";
import {registerEditorInteraction} from "./EditorInteraction";
import {getInteractiveViewAt} from "./ViewUtils";
import {CManager} from "./CManager";
import {showConfirm} from "./showError";
import {CNodeFeatureMarker} from "./nodes/CNodeLabels3D";
import {Globals, markSitchDirty, NodeMan, setRenderOne, UndoManager} from "./Globals";
import {Raycaster} from "three";
import {ViewMan} from "./CViewManager";
import {t} from "./i18n";
import {meanSeaLevelOffset} from "./EGM96Geoid";
import {ECEFToLLAVD_radii, LLAToECEF} from "./LLA-ECEF-ENU";
import {raycastLocalGround} from "./raycastGround";
import {mouseInRenderedView, setRaycasterFromView, projectWorldToView, viewToClient} from "./ViewUtils";
import {getPointBelowLL} from "./threeExt";

// Screen-space pick radius for a pin, in pixels. Pins are drawn screen-space
// invariant (a fixed-length arrow with the label on top), so both right-click
// picking and edit-mode dragging hit-test in screen space instead of raycasting
// the 3D scene.
const FEATURE_PICK_RADIUS = 30;

// A Go To pin with the same label as an existing pin, and this close to it, is the
// same place: addNavigationPin uses the existing pin.
const SAME_PLACE_PIN_METERS = 5000;

function locationPinLabel(name, lat, lon) {
    return (typeof name === "string" ? name.trim() : "") || `${lat}, ${lon}`;
}

/**
 * CFeatureManager
 * Manages geographic feature markers (labels with arrows pointing to locations)
 * Similar to TrackManager, but for static geographic features
 */
class CFeatureManager extends CManager {
    constructor() {
        super();

        // Edit mode state. A pin's "Edit:" menu IS its edit mode, matching the
        // building / clouds / overlay editing menus: while the menu is up the pin
        // can be dragged around until the menu closes.
        this.editingFeature = null;
        this.editMenu = null;
        this.editView = null;
        this.editReadout = null;
        this.isDragging = false;
        this.hoveringFeature = false;
        this.raycaster = new Raycaster();
    }

    /**
     * Add a feature marker
     * @param {Object} options - Feature marker creation options
     * @param {string} options.id - Unique identifier for the marker
     * @param {string} options.text - Label text to display
     * @param {Object} options.positionLLA - Position in lat/lon/alt
     * @param {number} options.positionLLA.lat - Latitude
     * @param {number} options.positionLLA.lon - Longitude
     * @param {number} options.positionLLA.alt - Altitude (0 = conform to ground)
     * @returns {CNodeFeatureMarker} The created feature marker node
     */
    addFeature(options) {
        const featureNode = new CNodeFeatureMarker(options);
        
        // Add to manager with the node's ID
        this.add(featureNode.id, featureNode);
        
        // Log only the id: the label and position can name a real place, and the
        // console goes into the debug-log export.
        console.log(`Added feature marker: ${featureNode.id}`);
        
        return featureNode;
    }

    // Navigation uses the same saved, editable markers as Drop Pin, without
    // opening an editor when the requested place already supplies the label.
    // Always adds a pin: Drop Pin asks for a new one each time.
    addLocationPin({lat, lon, alt = 0, name}) {
        const feature = this.addFeature({
            id: NodeMan.UniqueName(`feature_${Date.now()}`),
            text: locationPinLabel(name, lat, lon),
            positionLLA: {lat, lon, alt},
        });
        this.recordPinPresence(feature, true);
        markSitchDirty();
        setRenderOne(true);
        return feature;
    }

    // The pin for a place that the user goes to (Go To, gotoLLA, a place name in
    // chat). Going to the same place again uses the pin that is already there.
    addNavigationPin({lat, lon, alt = 0, name}) {
        return this.findPinNear(locationPinLabel(name, lat, lon), lat, lon)
            ?? this.addLocationPin({lat, lon, alt, name});
    }

    // A pin with this label (case ignored) within SAME_PLACE_PIN_METERS of lat/lon.
    // Two requests for one place do not give the same coordinates: "Rome" from the
    // geocoder and Rome from the AI model were about 1 km apart.
    findPinNear(text, lat, lon) {
        const label = text.toLowerCase();
        const target = LLAToECEF(lat, lon, 0);
        let found = null;
        this.iterate((id, pin) => {
            if (found || !pin.lla || String(pin.text ?? "").trim().toLowerCase() !== label) return;
            if (LLAToECEF(pin.lla.lat, pin.lla.lon, 0).distanceTo(target) <= SAME_PLACE_PIN_METERS) found = pin;
        });
        return found;
    }

    // Delete a pin as one undo step: the pin's Delete button and the API's removePin.
    deletePin(feature) {
        this.recordPinPresence(feature, false);
        this.removeFeature(feature.id);
        markSitchDirty();
        setRenderOne(true);
    }

    recordPinPresence(feature, created) {
        const id = feature.id;
        const options = {id, text: feature.text, positionLLA: {...feature.lla},
            arrowLength: feature.arrowLength, arrowColor: feature.arrowColor, textColor: feature.textColor};
        const add = () => this.addFeature({...options, positionLLA: {...options.positionLLA}});
        const remove = () => this.removeFeature(id);
        UndoManager?.add({description: created ? "Drop pin" : "Delete pin",
            undo: created ? remove : add, redo: created ? add : remove});
    }

    /**
     * Remove a feature marker
     * @param {string} id - The feature marker ID to remove
     */
    removeFeature(id) {
        if (this.exists(id)) {
            // If this pin is the one being edited, close its edit menu.
            // stopEditing() first so the menu's destroy hook doesn't re-enter here.
            if (this.editingFeature && this.editingFeature.id === id && this.editMenu) {
                const menu = this.editMenu;
                this.stopEditing();
                menu.destroy();
            }


            // Remove from NodeMan if it's registered there
            if (NodeMan.exists(id)) {
                const node = NodeMan.get(id);

                // Unlink from downstream outputs (same as unlinkDisposeRemove)
                for (const outputNode of node.outputs) {
                    for (const key in outputNode.inputs) {
                        if (outputNode.inputs[key] === node) {
                            delete outputNode.inputs[key];
                        }
                    }
                }
                node.outputs = [];

                // Dispose with recursive input removal so auto-created
                // sub-nodes (like _color_colorInput) are cleaned up too.
                NodeMan.disposeRemove(id, true);
            }

            // Remove from this manager
            this.remove(id);

            console.log(`Removed feature marker: ${id}`);
        }
    }

    /**
     * Remove all feature markers
     */
    removeAll() {
        const ids = Object.keys(this.list);
        ids.forEach(id => {
            this.removeFeature(id);
        });
        console.log(`Removed all ${ids.length} feature markers`);
    }

    /**
     * Remove everything, e.g. when a new sitch is loaded.
     * Leaves edit mode first, so we don't keep listening for drags on a pin that
     * no longer exists.
     */
    disposeAll() {
        if (this.editMenu) {
            const menu = this.editMenu;
            this.stopEditing();
            menu.destroy();
        }
        super.disposeAll();
    }

    /**
     * Serialize all feature markers
     * This is called during the serialization process to save feature markers
     * @returns {Array} Array of feature marker data objects
     */
    serialize() {
        const features = [];
        
        this.iterate((key, featureNode) => {
            if (featureNode.lla) {
                const featureData = {
                    id: featureNode.id,
                    text: featureNode.text,
                    lat: featureNode.lla.lat,
                    lon: featureNode.lla.lon,
                    alt: featureNode.lla.alt,
                    arrowLength: featureNode.arrowLength ?? 100,
                    arrowColor: featureNode.arrowColor ?? 0xFF0000,
                    textColor: featureNode.textColor ?? 0xFFFFFF,
                };
                
                features.push(featureData);
            }
        });
        
        if (features.length > 0) {
            console.log(`Serialized ${features.length} feature marker(s)`);
        }
        
        return features;
    }

    /**
     * Deserialize feature markers
     * This is called during the deserialization process to recreate feature markers
     * @param {Array} featuresData - Array of feature marker data objects
     */
    deserialize(featuresData) {
        if (!featuresData || featuresData.length === 0) {
            console.log("No feature markers to deserialize");
            return;
        }
        
        console.log(`Deserializing ${featuresData.length} feature marker(s)`);
        
        for (const featureData of featuresData) {
            try {
                // If the feature already exists (e.g., created by KML extraction
                // during file loading), remove it first so the saved version
                // (which may have user edits) takes precedence.
                if (this.exists(featureData.id)) {
                    this.removeFeature(featureData.id);
                }

                this.addFeature({
                    id: featureData.id,
                    text: featureData.text,
                    positionLLA: {
                        lat: featureData.lat,
                        lon: featureData.lon,
                        alt: featureData.alt
                    },
                    arrowLength: featureData.arrowLength ?? 100,
                    arrowColor: featureData.arrowColor ?? 0xFF0000,
                    textColor: featureData.textColor ?? 0xFFFFFF
                });
                
                console.log(`Deserialized feature marker: ${featureData.text}`);
            } catch (error) {
                console.error(`Failed to deserialize feature marker ${featureData.id}:`, error);
            }
        }
    }

    /**
     * Handle context menu for feature markers using screen-space checking
     * This is more reliable than raycasting for screen-space invariant markers
     * @param {number} mouseX - Screen X coordinate (clientX)
     * @param {number} mouseY - Screen Y coordinate (clientY)
     * @param {CNodeView3D} view - The view that was clicked
     * @returns {boolean} True if a feature was found and menu was shown, false otherwise
     */
    handleContextMenu(mouseX, mouseY, view) {
        const feature = this.pickFeature(mouseX, mouseY, view);
        if (!feature) return false;
        this.showFeatureEditMenu(feature, mouseX, mouseY, false, view);
        return true;
    }

    pickFeature(mouseX, mouseY, view) {
        if (!view.camera) return null;
        let closestFeature = null;
        let closestDistance = FEATURE_PICK_RADIUS;

        // Iterate through all features and check screen-space distance
        this.iterate((id, featureNode) => {
            const distance = this.screenDistanceToFeature(featureNode, view, mouseX, mouseY);
            if (distance < closestDistance) {
                closestDistance = distance;
                closestFeature = featureNode;
            }
        });

        return closestFeature;
    }

    /**
     * The two grab points of a pin, in absolute screen pixels: the arrow base on
     * the ground, and the label at its saved display offset.
     * @returns {Array<{x: number, y: number}>} empty if hidden or behind the camera
     */
    featureScreenPoints(featureNode, view) {
        const points = [];
        if (!view || !view.camera) return points;
        if (!featureNode.featurePosition || !featureNode.group.visible) return points;
        // Match renderLabels3D. A hidden pin must not take precedence over
        // visible targets in the other pane, even at its saved label offset.
        const mask = view.camera.layers.mask;
        if (!(featureNode.groupNode.group.layers.mask & mask) || !(featureNode.layerMask & mask)
            || !featureNode.shouldRender(mask)) return points;

        const positions = [
            featureNode.featurePosition,  // Arrow base
            featureNode.labelPosition(view)
        ];

        for (const pos3D of positions) {
            const projected = projectWorldToView(view, pos3D);
            if (!projected) continue;
            const [x, y] = viewToClient(view, ...projected);
            points.push({x, y});
        }

        return points;
    }

    /**
     * Distance in screen pixels from (mouseX, mouseY) to the nearest grab point
     * of a pin, or Infinity if the pin has no visible grab point in this view.
     */
    screenDistanceToFeature(featureNode, view, mouseX, mouseY) {
        let closest = Infinity;
        for (const point of this.featureScreenPoints(featureNode, view)) {
            const distance = Math.hypot(mouseX - point.x, mouseY - point.y);
            if (distance < closest) {
                closest = distance;
            }
        }
        return closest;
    }

    /**
     * Show the edit menu for a feature marker.
     * The menu is persistent (like the building / clouds / overlay "Edit:" menus):
     * while it is up we are in edit mode for that pin and it can be dragged around
     * the ground. A right-click elsewhere closes the menu.
     * @param {CNodeFeatureMarker} featureNode - The feature to edit
     * @param {number} clientX - Screen X coordinate for menu placement
     * @param {number} clientY - Screen Y coordinate for menu placement
     * @param {boolean} focusOnText - Whether to focus on the text field (default: false)
     * @param {CNodeView3D} [view] - The view the pin is being edited in (for dragging)
     */
    showFeatureEditMenu(featureNode, clientX, clientY, focusOnText = false, view = null) {
        console.log(`Editing feature: ${featureNode.id}`);

        // Create an edit menu for the feature
        const menuTitle = `Edit: ${featureNode.text || "(blank)"}`;
        const standaloneMenu = Globals.menuBar.createStandaloneMenu(menuTitle, clientX, clientY, false);

        // If menu creation was blocked, return early
        if (!standaloneMenu) {
            return;
        }
        standaloneMenu.dismissOnOutsideRightClick = () => standaloneMenu.destroy();

        // Add editable text field
        const editableData = {
            text: featureNode.text
        };

        const textController = standaloneMenu.add(editableData, 'text')
            .name(t("featureManager.labelText"))
            .tooltip(t("featureManager.labelTextTooltip"))
            .listen()
            .onChange((value) => {
                // Update the feature's text
                featureNode.text = value;
                // Update the menu title
                standaloneMenu.title(value ? `Edit: ${value}` : `Edit: (blank)`);
            });

        // Add location info (read-only). The stored altitude is HAE (height above the
        // WGS84 ellipsoid). Show all three forms: MSL = HAE - N, HAE, and the geoid
        // offset N = HAE - MSL (shown in parentheses on the HAE row, negative across CONUS).
        // The values live on this.editReadout so dragging the pin updates them live.
        if (featureNode.lla) {
            const readout = {lat: "", lon: "", altMSL: "", altHAE: ""};
            this.editReadout = readout;
            this.updateEditReadout(featureNode);
            standaloneMenu.add(readout, 'lat').name(t("featureManager.latitude"))
                .tooltip(t("featureManager.latitudeTooltip")).listen().disable();
            standaloneMenu.add(readout, 'lon').name(t("featureManager.longitude"))
                .tooltip(t("featureManager.longitudeTooltip")).listen().disable();
            standaloneMenu.add(readout, 'altMSL').name(t("featureManager.altitudeMSL"))
                .tooltip(t("featureManager.altitudeMSLTooltip")).listen().disable();
            standaloneMenu.add(readout, 'altHAE').name(t("featureManager.altitudeHAE"))
                .tooltip(t("featureManager.altitudeHAETooltip")).listen().disable();
        }

        // Add arrow length slider
        standaloneMenu.add(featureNode, 'arrowLength', 0, 300, 1)
            .name(t("featureManager.arrowLength"))
            .tooltip(t("featureManager.arrowLengthTooltip"))
            .listen()
            .onChange((value) => {
                // Update the offset.y to match the new arrow length
                // (offset is a Vector2, not individual properties)
                featureNode.offset.y = value;
            });
        
        // Add arrow color picker
        standaloneMenu.addColor(featureNode, 'arrowColor')
            .name(t("featureManager.arrowColor"))
            .tooltip(t("featureManager.arrowColorTooltip"))
            .listen();
        
        // Add text color picker
        standaloneMenu.addColor(featureNode, 'textColor')
            .name(t("featureManager.textColor"))
            .tooltip(t("featureManager.textColorTooltip"))
            .listen()
            .onChange((value) => {
                // Convert hex number to CSS color string for the overlay text
                const hexString = '#' + value.toString(16).padStart(6, '0');
                featureNode.color = hexString;
            });
        
        const id = featureNode.id;
        for (const control of standaloneMenu.controllers) {
            const key = control.property;
            if (!["text", "arrowLength", "arrowColor", "textColor"].includes(key)) continue;
            bindControllerUndo(control, () => featureNode[key], value => {
                const live = this.get(id);
                const row = this.editingFeature === live && this.editMenu?.controllers.find(c => c.property === key);
                if (row) row.load(value);
                else {
                    live[key] = value;
                    if (key === "arrowLength") live.offset.y = value;
                    if (key === "textColor") live.color = "#" + value.toString(16).padStart(6, "0");
                }
            });
        }

        // Add Delete button
        const deleteObj = {
            deleteFeature: async () => {
                // Confirm before deleting
                const featureName = featureNode.text || 'this feature';
                if (await showConfirm(`Delete "${featureName}"?`, {title: "Delete Pin"})) {
                    // Remove the feature - this also closes the edit menu
                    if (this.get(featureNode.id, false) !== featureNode) return;
                    this.deletePin(featureNode);
                }
            }
        };
        standaloneMenu.add(deleteObj, 'deleteFeature')
            .name('🗑️ ' + t("featureManager.deleteFeature"))
            .tooltip(t("featureManager.deleteFeatureTooltip"))
            .setLabelColor('#ff4444');

        // Done button - the explicit way out of edit mode, same as Escape or a
        // double-click on the title
        const doneObj = {
            done: () => {
                standaloneMenu.destroy();
            }
        };
        standaloneMenu.add(doneObj, 'done').name(t("featureManager.done"))
            .tooltip(t("featureManager.doneTooltip"));

        // Open the menu
        standaloneMenu.open();

        // createStandaloneMenu only measured the empty menu, so re-fit it now the
        // rows are in - otherwise Done can end up off the bottom of the screen
        Globals.menuBar.ensureMenuOnScreen(standaloneMenu._standaloneContainer);

        // Closing the menu (Done, Escape, double-click title, dragged off screen,
        // or replaced by another edit menu) is what leaves edit mode
        const originalDestroy = standaloneMenu.destroy.bind(standaloneMenu);
        standaloneMenu.destroy = (...args) => {
            if (this.editMenu === standaloneMenu) {
                this.stopEditing();
            }
            return originalDestroy(...args);
        };

        // The menu being up IS edit mode: from here the pin can be dragged
        this.startEditing(featureNode, view, standaloneMenu);

        // If focusOnText requested, focus and select the text input
        if (focusOnText) {
            // Wait for DOM to update, then focus the input
            setTimeout(() => {
                const input = textController.$input;
                if (input) {
                    input.focus();
                    input.select(); // Select all text for easy replacement
                }
            }, 0);
        }
    }

    /**
     * Enter edit mode for a pin: while its menu is up, the pin can be dragged
     * around in the view it was opened from. Mirrors CNodeSynthBuilding's edit
     * mode - document-level pointer listeners, gated on there being a pin to edit.
     * @param {CNodeFeatureMarker} featureNode - the pin being edited
     * @param {CNodeView3D} view - the view to drag it in
     * @param {GUI} menu - the pin's edit menu (closing it exits edit mode)
     */
    startEditing(featureNode, view, menu) {
        // Only one pin is edited at a time
        this.stopEditing();

        this.editingFeature = featureNode;
        this.editView = view ?? ViewMan.get("mainView", false);
        this.editMenu = menu;

        this.unregisterInteraction = registerEditorInteraction(this, {
            id: "feature-marker", enabled: () => !!this.editingFeature,
            pick: (e, view) => this.screenDistanceToFeature(this.editingFeature, view, e.clientX, e.clientY)
                <= FEATURE_PICK_RADIUS ? {priority: 70} : null,
            leave: () => this.setHoverCursor(false),
            rollback: e => {
                if (this.dragStartLLA) this.setFeatureLLA(this.editingFeature.id, this.dragStartLLA);
                this.endDrag();
            },
        });
    }

    /**
     * Leave edit mode, undoing everything startEditing set up.
     * Safe to call when not editing.
     */
    stopEditing() {
        if (!this.editingFeature) return;

        this.unregisterInteraction?.();
        this.unregisterInteraction = null;
        this.endDrag();

        this.setHoverCursor(false);

        this.editingFeature = null;
        this.editMenu = null;
        this.editView = null;
        this.editReadout = null;
    }

    /**
     * Fill the menu's read-only location rows from the pin's current position.
     * Called on every drag move so the numbers track the pin.
     */
    updateEditReadout(featureNode = this.editingFeature) {
        const readout = this.editReadout;
        if (!readout || !featureNode || !featureNode.lla) return;

        const altHAE = featureNode.lla.alt;
        const geoidOffset = meanSeaLevelOffset(featureNode.lla.lat, featureNode.lla.lon);

        readout.lat = featureNode.lla.lat.toFixed(6);
        readout.lon = featureNode.lla.lon.toFixed(6);
        readout.altMSL = (altHAE - geoidOffset).toFixed(2);
        readout.altHAE = `${altHAE.toFixed(2)} (${geoidOffset.toFixed(2)})`;
    }

    /**
     * Move a pin to a new LLA (used by the drag undo/redo actions, which have to
     * look the pin up by id in case it was recreated in between)
     */
    setFeatureLLA(id, lla) {
        const featureNode = this.get(id, false);
        if (!featureNode || !featureNode.lla) return;

        featureNode.lla.lat = lla.lat;
        featureNode.lla.lon = lla.lon;
        featureNode.lla.alt = lla.alt;
        featureNode.recalculate(0);

        if (this.editingFeature === featureNode) {
            this.updateEditReadout();
        }

        setRenderOne(true);
    }

    // Show the "move" cursor while the pin under the mouse can be grabbed
    setHoverCursor(hovering) {
        if (hovering === this.hoveringFeature) return;
        this.hoveringFeature = hovering;
        document.body.style.cursor = hovering ? 'move' : 'default';
    }

    /**
     * Start dragging the pin, if the press is on it.
     */
    onPointerDown(event) {
        if (!this.editingFeature) return;
        if (event.button !== 0) return; // Only left mouse button

        // Clicks on a GUI element belong to the menu, not the pin
        let target = event.target;
        while (target) {
            if (target.classList && target.classList.contains('lil-gui')) {
                return;
            }
            target = target.parentElement;
        }

        const view = this.isDragging ? this.activeView : getInteractiveViewAt(event.clientX, event.clientY);
        if (!view || !view.camera || !mouseInRenderedView(view, event.clientX, event.clientY)) return;

        this.activeView = view;
        const featureNode = this.editingFeature;
        if (this.screenDistanceToFeature(featureNode, view, event.clientX, event.clientY) > FEATURE_PICK_RADIUS) {
            return;
        }

        // Grab offset from the arrow base, so grabbing the label (which floats
        // above the base) doesn't snap the pin to the cursor
        const points = this.featureScreenPoints(featureNode, view);
        if (points.length === 0) return;
        this.dragGrabOffset = {
            x: event.clientX - points[0].x,
            y: event.clientY - points[0].y,
        };

        this.dragStartLLA = {...featureNode.lla};
        this.isDragging = true;

        this.setHoverCursor(true);

        event.stopPropagation();
        event.preventDefault();


    }

    /**
     * Drag the pin over the ground, or just update the hover cursor.
     */
    onPointerMove(event) {
        if (!this.editingFeature) return;

        const view = this.isDragging ? this.activeView : getInteractiveViewAt(event.clientX, event.clientY);
        if (!view || !view.camera) return;

        if (!this.isDragging) {
            // Hover feedback: "move" cursor when the pin can be grabbed
            const overFeature = mouseInRenderedView(view, event.clientX, event.clientY)
                && this.screenDistanceToFeature(this.editingFeature, view, event.clientX, event.clientY) <= FEATURE_PICK_RADIUS;
            this.setHoverCursor(overFeature);
            return;
        }

        // The button was released somewhere we never heard about (the same guard
        // CameraControls uses) - stop dragging rather than following the bare cursor
        if (event.buttons === 0) {
            this.onPointerUp(event);
            return;
        }

        const featureNode = this.editingFeature;

        // Cast at where the pin's BASE should end up, not at the cursor itself
        const baseX = event.clientX - this.dragGrabOffset.x;
        const baseY = event.clientY - this.dragGrabOffset.y;
        setRaycasterFromView(this.raycaster, view, baseX, baseY);

        const ground = raycastLocalGround(this.raycaster, view.camera);
        if (ground && ground.point) {
            const lla = ECEFToLLAVD_radii(ground.point);
            featureNode.lla.lat = lla.x;
            featureNode.lla.lon = lla.y;
            // The pin lands ON the surface under the cursor, exactly as if it had been
            // dropped there. alt 0 is the "conform to the ground" sentinel, so leave
            // it alone. isTerrain means a real rendered surface was hit (terrain mesh
            // OR a Google 3D-tile roof), so its own height puts the pin under the
            // cursor; when it is false the hit is raycastLocalGround's ellipsoid-sphere
            // fallback, which sits hundreds of metres off the drawn ground, so take the
            // height from the elevation map instead.
            if (featureNode.lla.alt !== 0) {
                featureNode.lla.alt = ground.isTerrain
                    ? lla.z
                    : ECEFToLLAVD_radii(getPointBelowLL(lla.x, lla.y)).z;
            }

            featureNode.recalculate(0);
            this.updateEditReadout();
            setRenderOne(true);
        }

        event.stopPropagation();
        event.preventDefault();
    }

    /**
     * Finish the drag, and record it for undo
     */
    onPointerUp(event) {
        if (!this.isDragging) return;

        // The press was ours, so the release is too - see startEditing
        event.stopPropagation();
        event.preventDefault();

        const featureNode = this.editingFeature;
        const before = this.dragStartLLA;
        const after = featureNode ? {...featureNode.lla} : null;

        this.endDrag();

        if (featureNode && before && after && UndoManager
            && (before.lat !== after.lat || before.lon !== after.lon || before.alt !== after.alt)) {
            const id = featureNode.id;
            UndoManager.add({
                undo: () => {
                    this.setFeatureLLA(id, before);
                },
                redo: () => {
                    this.setFeatureLLA(id, after);
                },
                description: `Move pin "${featureNode.text || id}"`
            });
        }
    }

    // Stop any in-progress drag and give the camera back its controls
    endDrag() {
        if (!this.isDragging) return;

        this.isDragging = false;
        this.dragStartLLA = null;

        this.activeView = null;
    }
}

// Export a global singleton instance
export const FeatureManager = new CFeatureManager();
