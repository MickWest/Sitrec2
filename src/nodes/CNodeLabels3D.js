// 3D labels (and other text that exists in 3D)
// Uses the 2D canvas overlay system (CNodeDisplaySkyOverlay) for rendering

import * as LAYER from "../LayerMasks";
import {DebugArrowAB,
    DebugArrows,
    getTilesPointBelow,
    isVisible,
    propagateLayerMaskObject,
    removeDebugArrow,
    setLayerMaskRecursive,
    ARROW_HEAD_CONE,
    ARROW_HEAD_DOT,
} from "../threeExt";
import {pointOnSphereBelow} from "../SphericalMath";
import {CNodeMunge} from "./CNodeMunge";
import {Globals, guiMenus, guiShowHide, NodeMan, setRenderOne, Units} from "../Globals";
import {CNode3DGroup} from "./CNode3DGroup";
import {par} from "../par";
import {ECEFToLLAVD_radii, LLAToECEF} from "../LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {labelPixelOffset} from "../LabelOffsets";

import {assert} from "../assert";
import {V2, V3} from "../threeUtils";
import {EventManager} from "../CEventManager";
import {registerLabel3D, unregisterLabel3D} from "./CNodeDisplaySkyOverlay";
import {viewMenuKey} from "../ViewUIBarMenus";
import {t} from "../i18n";
import {BufferGeometry, Float32BufferAttribute, Vector3} from "three";
import {SceneLineLoop} from "../SceneLines";
import {SceneLineMaterial} from "../SceneLineMaterial";
import {setAlwaysVisibleOverlay} from "../AlwaysVisibleOverlay";
import {measurementCircleOffsets, measurementHeading} from "../MeasurementGeometry";
import {liftWorldPoint, unliftWorldPoint} from "../atmosphere/terrestrialRefraction";


const HIGH_ALTITUDE_LABEL_THRESHOLD_M = 100000 * 0.3048;
const HIGH_ALTITUDE_LABEL_DECIMALS = 2;

export const measurementUIVars = {
}

// global flags to show/hide all measurements, one per 3D view
let measurementUIDdone = false;
let measureArrowGroupNode = null;
let measureDistanceGroupNode = null;
let vbMeasureGroupNode = null;

let labelsGroupNode = null;
let labelsControllerMain = null;
let labelsControllerLook = null;

let featuresGroupNode = null;
let featuresControllerMain = null;
let featuresControllerLook = null;

/**
 * Which views measurements are drawn in, as a layer mask.
 *
 * MASK_HELPERS for the main view rather than MASK_MAIN, because MASK_HELPERS is what measurements
 * have always used and is exactly what "the main view, never the recreation" means here — so main
 * on / look off reproduces the old single-flag behaviour bit for bit.
 *
 * The main-view flag keeps its original name, `showMeasurements`, rather than gaining a "Main"
 * suffix to match the label. It is written into every saved sitch (see globalsNeeded in
 * CustomManagerSerialize), and renaming it would silently turn measurements back ON in every sitch
 * that was saved with them off.
 */
export function measurementLayerMask() {
    let mask = 0;
    if (Globals.showMeasurements ?? true) mask |= LAYER.MASK_HELPERS;
    if (Globals.showMeasurementsLook) mask |= LAYER.MASK_LOOK;
    return mask;
}

/**
 * Which views draw the V/B measurement. It has its own toggles, apart from the measurements
 * above: the ruler icon on each 3D view's header bar, or V/B Measure in Main / in Look under
 * Show > Measurements.
 */
export function vbMeasureLayerMask() {
    let mask = 0;
    if (Globals.showVBMeasureMain ?? true) mask |= LAYER.MASK_HELPERS;
    if (Globals.showVBMeasureLook) mask |= LAYER.MASK_LOOK;
    return mask;
}

/** Which views draw the V/B measurement's circle: its views, narrowed by the circle flags. */
export function vbCircleLayerMask() {
    let mask = 0;
    if (Globals.showVBCircleMain) mask |= LAYER.MASK_HELPERS;
    if (Globals.showVBCircleLook) mask |= LAYER.MASK_LOOK;
    return mask & vbMeasureLayerMask();
}

/**
 * Point the V/B measurement at the views its toggles name. Its node.visible is "placed"
 * (CameraControls.setMeasureArrowShown), so an unplaced measurement stays hidden.
 */
export function refreshVBMeasureVisibility() {
    if (!NodeMan.exists("globalMeasureArrow")) return;
    const node = NodeMan.get("globalMeasureArrow");
    const mask = vbMeasureLayerMask();
    node.group.visible = mask !== 0 && node.visible !== false;
    node.layerMask = mask;
    setLayerMaskRecursive(node.group, mask);
    if (node.circle) node.circle.layers.mask = vbCircleLayerMask();
}

/**
 * Point every existing measurement at the views the toggles now name.
 *
 * The group flag stays the master switch as well as the mask, because CNodeMeasureAB.update()
 * early-outs on it — a measurement hidden in both views then stops recomputing, and
 * CNodeMeasureAltitude's ground point is a terrain raycast that is not worth running for nothing.
 */
export function refreshMeasurementVisibility() {
    const mask = measurementLayerMask();
    const anyView = mask !== 0;
    NodeMan.iterate((key, node) => {
        if (!node.isMeasurement) return;
        // A measurement's own Show flag (node.visible) still counts: the view toggles must not
        // bring back a measurement the user hid.
        node.group.visible = anyView && node.visible !== false;
        if (node.layerMask !== undefined) node.layerMask = mask;
        // DebugArrow applies a layer mask only when it CREATES the arrow — later calls under the
        // same name leave the layers alone — so arrows already in the scene have to be re-layered
        // here. Waiting for the next update() would never fix them.
        setLayerMaskRecursive(node.group, mask);
    })
}

function altitudeMSLFromECEF(pos) {
    const lla = ECEFToLLAVD_radii(pos);
    return lla.z - meanSeaLevelOffset(lla.x, lla.y);
}


// adds a new group for measurements, and a GUI controller to toggle it.
export function setupMeasurementUI() {
    if (measurementUIDdone) return;
    measurementUIDdone = true;

    // Measurement roots are created during startup before setupFunctions()
    // initializes Globals.showMeasurements. Default to visible so the roots
    // don't get stuck hidden until the UI toggle is touched later.
    Globals.showMeasurements ??= true;
    // Off by default in the look view, matching labels and features: the look view is the
    // recreation, and measurement arrows drawn across it are exactly what "not in the recreation"
    // was protecting. This is also what makes the new toggle a no-op for every existing sitch.
    Globals.showMeasurementsLook ??= false;
    // The V/B measurement's own per-view toggles, apart from the measurements. The ruler icon's
    // first state is the line and its second adds the circle. Main starts at the line; the look
    // view starts off, like measurements.
    Globals.showVBMeasureMain ??= true;
    Globals.showVBMeasureLook ??= false;
    Globals.showVBCircleMain ??= false;
    Globals.showVBCircleLook ??= false;

    // We create a group node to hold all the measurement arrows
    measureArrowGroupNode = new CNode3DGroup({
        id: "MeasurementsGroupNode",
        layers: LAYER.MASK_MAINRENDER | LAYER.MASK_LOOKRENDER,
    });
    measureArrowGroupNode.isMeasurement = true

    // The ordinary measurement roots can be hidden or re-layered. The V/B ruler
    // needs its own parent for both Three.js geometry and the 2D text overlay.
    vbMeasureGroupNode = new CNode3DGroup({
        id: "VBMeasureGroupNode",
        layers: LAYER.MASK_HELPERS | LAYER.MASK_LOOK,
    });

    labelsGroupNode = new CNode3DGroup({id: "LabelsGroupNode"});

    featuresGroupNode = new CNode3DGroup({id: "FeaturesGroupNode"});

    measureDistanceGroupNode = new CNode3DGroup({
        id: "MeasureDistanceGroupNode",
        layers: LAYER.MASK_MAINRENDER | LAYER.MASK_LOOKRENDER,
    });
    measureDistanceGroupNode.isMeasurement = true;



//    console.warn("%%%%%%% setupMeasurementUI: Globals.showMeasurements = " + Globals.showMeasurements)

    refreshMeasurementVisibility();

    // Each of these six is a per-view toggle that happens to live in the (global) Show menu.
    // .shareAs() also surfaces it in that view's own header menu — the SAME controller,
    // so there is no second copy of the flag and no second onChange. See src/ViewUIBarMenus.js.
    // The two measurement toggles live in Show > Measurements, beside the user's own
    // measurements (see CMeasurementManager). guiShowHide is the fallback for a menu bar that
    // has no such folder.
    const measurementFolder = guiMenus.showhidemeasurements ?? guiShowHide;
    measurementUIVars.controller =  measurementFolder.add(Globals, "showMeasurements").name(t("labels3d.measurements.label")).tooltip(t("labels3d.measurements.tooltip")).listen().onChange( (value) => {
//        console.warn("%%%%%%% showMeasurements changed to " + value)
        refreshMeasurementVisibility();
        setRenderOne(true);
    })
    measurementUIVars.controller.shareAs(viewMenuKey("mainView", "measurements"))
        .asViewCheckbox("mainView", t("viewMenus.measurements"));

    measurementUIVars.controllerLook = measurementFolder.add(Globals, "showMeasurementsLook").name(t("labels3d.measurementsInLook.label")).tooltip(t("labels3d.measurementsInLook.tooltip")).listen().onChange( (value) => {
        refreshMeasurementVisibility();
        setRenderOne(true);
    })
    measurementUIVars.controllerLook.shareAs(viewMenuKey("lookView", "measurements"))
        .asViewCheckbox("lookView", t("viewMenus.measurements"));

    const vbChanged = () => {
        refreshVBMeasureVisibility();
        setRenderOne(true);
    };
    measurementUIVars.vbController = measurementFolder.add(Globals, "showVBMeasureMain").name(t("labels3d.vbMeasure.label")).tooltip(t("labels3d.vbMeasure.tooltip")).listen().onChange(vbChanged);
    measurementUIVars.vbController.shareAs(viewMenuKey("mainView", "vbMeasure"))
        .asViewCheckbox("mainView", t("viewMenus.vbMeasure"));
    measurementUIVars.vbControllerLook = measurementFolder.add(Globals, "showVBMeasureLook").name(t("labels3d.vbMeasureLook.label")).tooltip(t("labels3d.vbMeasureLook.tooltip")).listen().onChange(vbChanged);
    measurementUIVars.vbControllerLook.shareAs(viewMenuKey("lookView", "vbMeasure"))
        .asViewCheckbox("lookView", t("viewMenus.vbMeasure"));

    // The circle is read per frame by CNodeMeasureAB.updateCircle, so a change only needs a frame.
    measurementUIVars.vbCircleController = measurementFolder.add(Globals, "showVBCircleMain").name(t("labels3d.vbCircle.label")).tooltip(t("labels3d.vbCircle.tooltip")).listen().onChange(() => {
        setRenderOne(true);
    });
    measurementUIVars.vbCircleController.shareAs(viewMenuKey("mainView", "vbCircle"))
        .asViewCheckbox("mainView", t("viewMenus.vbCircle"));
    measurementUIVars.vbCircleControllerLook = measurementFolder.add(Globals, "showVBCircleLook").name(t("labels3d.vbCircleLook.label")).tooltip(t("labels3d.vbCircleLook.tooltip")).listen().onChange(() => {
        setRenderOne(true);
    });
    measurementUIVars.vbCircleControllerLook.shareAs(viewMenuKey("lookView", "vbCircle"))
        .asViewCheckbox("lookView", t("viewMenus.vbCircle"));

    Globals.showLabelsMain = true;
    Globals.showLabelsLook = false;





    labelsControllerMain = guiShowHide.add(Globals, "showLabelsMain").name(t("labels3d.labelsInMain.label")).tooltip(t("labels3d.labelsInMain.tooltip")).listen().onChange( (value) => {
       refreshLabelVisibility();
       setRenderOne(true);
    });

    labelsControllerLook = guiShowHide.add(Globals, "showLabelsLook").name(t("labels3d.labelsInLook.label")).tooltip(t("labels3d.labelsInLook.tooltip")).listen().onChange( (value) => {
        refreshLabelVisibility();
        setRenderOne(true);
    })

    labelsControllerMain.shareAs(viewMenuKey("mainView", "labels"))
        .asViewCheckbox("mainView", t("viewMenus.labels"));
    labelsControllerLook.shareAs(viewMenuKey("lookView", "labels"))
        .asViewCheckbox("lookView", t("viewMenus.labels"));

    refreshLabelVisibility();

    Globals.showFeaturesMain = true;
    Globals.showFeaturesLook = false;

    featuresControllerMain = guiShowHide.add(Globals, "showFeaturesMain").name(t("labels3d.featuresInMain.label")).tooltip(t("labels3d.featuresInMain.tooltip")).listen().onChange( (value) => {
        refreshFeatureVisibility();
        setRenderOne(true);
    });

    featuresControllerLook = guiShowHide.add(Globals, "showFeaturesLook").name(t("labels3d.featuresInLook.label")).tooltip(t("labels3d.featuresInLook.tooltip")).listen().onChange( (value) => {
        refreshFeatureVisibility();
        setRenderOne(true);
    })

    featuresControllerMain.shareAs(viewMenuKey("mainView", "features"))
        .asViewCheckbox("mainView", t("viewMenus.features"));
    featuresControllerLook.shareAs(viewMenuKey("lookView", "features"))
        .asViewCheckbox("lookView", t("viewMenus.features"));

    refreshFeatureVisibility();

}

export function refreshLabelsAfterLoading() {
    measurementUIVars.controller._callOnChange(); // PATCH: call the onChange function to update the UI for the visibility of the measurements
    refreshVBMeasureVisibility();

    labelsControllerMain._callOnChange();
    labelsControllerLook._callOnChange();
    featuresControllerMain._callOnChange();
    featuresControllerLook._callOnChange();

    refreshLabelVisibility();
    refreshFeatureVisibility();
}

export function refreshLabelVisibility() {
    // we just set the layers mask to the appropriate value
    let mask = 0;
    if (Globals.showLabelsMain) {
        mask |= LAYER.MASK_MAIN;
    }
    if (Globals.showLabelsLook) {
        mask |= LAYER.MASK_LOOK;
    }
    labelsGroupNode.group.layers.mask = mask;
    propagateLayerMaskObject(labelsGroupNode.group);
}

export function refreshFeatureVisibility() {
    // we just set the layers mask to the appropriate value
    let mask = 0;
    if (Globals.showFeaturesMain) {
        mask |= LAYER.MASK_MAIN;
    }
    if (Globals.showFeaturesLook) {
        mask |= LAYER.MASK_LOOK;
    }
    featuresGroupNode.group.layers.mask = mask;
    propagateLayerMaskObject(featuresGroupNode.group);
}

export function removeMeasurementUI() {
    if (measureArrowGroupNode) {
        measureArrowGroupNode.dispose();
        measureArrowGroupNode = null;
        measureDistanceGroupNode.dispose();
        measureDistanceGroupNode = null;
        vbMeasureGroupNode.dispose();
        vbMeasureGroupNode = null;
        labelsGroupNode.dispose();
        labelsGroupNode = null;
        featuresGroupNode.dispose();
        featuresGroupNode = null;
        measurementUIDdone = false
    }
}

export class CNodeLabel3D extends CNode3DGroup {
    constructor(v) {
        const groupNode = NodeMan.get(v.groupNode ?? "MeasurementsGroupNode");
        v.container = groupNode.group;
        super(v)
        this.groupNode = groupNode;
        this.unitType = v.unitType ?? "big";
        this.decimals = v.decimals ?? 2;
        this.size = v.size ?? 12;
        this.text = v.text ?? "";
        this.optionalInputs(["position"])
        this.position = V3();
        this.textPosition = V3();
        if (this.in.position !== undefined) {
            const pos = this.in.position.p(0);
            this.position.copy(pos)
            this.textPosition.copy(pos)
        }

        if (v.positionLLA !== undefined) {
            const lla = v.positionLLA;
            const pos = LLAToECEF(lla.lat, lla.lon, lla.alt);
            this.position.set(pos.x, pos.y, pos.z);
            this.textPosition.copy(this.position);
        }

        this.input("color",true)

        let color = '#FFFFFF';
        if (this.in.color !== undefined) {
            color = this.in.color.v(0)
            if (color.getStyle !== undefined) {
                color = color.getStyle();
            }
        }

        this.color = color;
        this.useHUDColor = v.useHUDColor ?? this.in.color === undefined;
        
        const groupNodeId = v.groupNode ?? "MeasurementsGroupNode";
        if (v.layers !== undefined) {
            this.layerMask = v.layers;
        } else if (groupNodeId === "LabelsGroupNode" || groupNodeId === "FeaturesGroupNode") {
            this.layerMask = LAYER.MASK_MAIN | LAYER.MASK_LOOK;
        } else if (groupNode.isMeasurement) {
            // Whatever the Show menu currently says. Keyed off the GROUP rather than the else
            // branch, because that branch also catches labels hung on unrelated groups — the night
            // sky's celestial arrows among them — which are not measurements and must not start
            // following the measurement toggles.
            this.layerMask = measurementLayerMask();
        } else {
            this.layerMask = LAYER.MASK_HELPERS;
        }
        
        this.isMeasurement = groupNode.isMeasurement ?? false;

        this.offset = V2(v.offsetX ?? 0, v.offsetY ?? 0);
        
        this.strokeWidth = 0;
        this.strokeColor = null;
        this.fontWeight = null;
        this.textAlign = v.textAlign ?? 'left';

        registerLabel3D(this);
    }

    update(f) {
        if (this.in.position !== undefined) {
            const pos = this.in.position.p(f);
            this.position.copy(pos);
            this.textPosition.copy(pos);
        }
    }

    dispose() {
        unregisterLabel3D(this);
        super.dispose();
    }

    changeText(text) {
        if (this.text === text) return;
        this.text = text;
    }

    shouldRender(viewLayerMask) {
        return true;
    }

}

// a text label that shows a given lat/lon at that position
// for labeling pins, etc
export class CNodeLLALabel extends CNodeLabel3D {
    constructor(v) {
        super(v);
        this.lat = v.lat;
        this.lon = v.lon;
        this.alt = v.alt;
        this.update(0);

    }

    update(f) {
        const lat = this.lat;
        const lon = this.lon;
        const text = `${lat.toFixed(4)} ${lon.toFixed(4)}`;
        this.changeText(text);

        const pos = LLAToECEF(lat, lon, this.alt);
        this.position.set(pos.x, pos.y, pos.z);
        this.textPosition.copy(this.position);
    }

    changeLLA(lat, lon, alt) {
        this.lat = lat;
        this.lon = lon;
        this.alt = alt;
        this.update(0);
    }

}

// Screen size of an end mark when the measurement does not say: a 20 px arrowhead, an 8 px dot.
const defaultHeadSize = (head) => head === ARROW_HEAD_DOT ? 8 : 20;

export class CNodeMeasureAB extends CNodeLabel3D {
    constructor(v) {
        v.position = v.A;
        v.textAlign = 'center';
        super(v);
        this.input("A");
        this.input("B");
        this.showHeading = v.showHeading ?? false;
        this.showCircle = v.showCircle ?? false;
        this.alwaysVisible = v.alwaysVisible ?? false;
        // What marks each end: a cone (an arrowhead) or a dot (threeExt's ARROW_HEAD_* names),
        // and its size on screen in pixels: an arrowhead's length, or a dot's diameter.
        this.startHead = v.startHead ?? ARROW_HEAD_CONE;
        this.endHead = v.endHead ?? ARROW_HEAD_CONE;
        this.startHeadSize = v.startHeadSize ?? defaultHeadSize(this.startHead);
        this.endHeadSize = v.endHeadSize ?? defaultHeadSize(this.endHead);
        // The V/B measurement has its own per-view toggles (vbMeasureLayerMask), apart from the
        // measurements', whose refreshMeasurementVisibility therefore skips it.
        this.isVBMeasure = v.isVBMeasure ?? false;
        if (this.isVBMeasure) {
            this.isMeasurement = false;
            this.layerMask = vbMeasureLayerMask();
        }
        this.update(0)
    }

    update(f) {

        // no need to update if it's parent group is not visible
        if (!this.group.visible)
            return;


        this.A = this.in.A.p(f);
        this.B = this.in.B.p(f);
        const midPoint = this.A.clone().add(this.B).multiplyScalar(0.5);
        this.position.copy(midPoint);
        this.textPosition.copy(midPoint);

        // get a point that's 90% of the way from A to midPoint
        this.C = this.A.clone().lerp(midPoint, 0.9);
        // and the same for B
        this.D = this.B.clone().lerp(midPoint, 0.9);

        let color = 0x00FF00;
        if (this.in.color !== undefined) {
            color = this.in.color.v(f)
        }

        // add an arrow from A to C and B to D
        // Use this.group instead of this.groupNode.group so arrows are children of this measurement
        // and will be hidden/shown along with the text label
        const startArrow = DebugArrowAB(this.id + "start", this.C, this.A, color, true, this.group, this.startHeadSize, this.layerMask, this.startHead);
        const endArrow = DebugArrowAB(this.id + "end", this.D, this.B, color, true, this.group, this.endHeadSize, this.layerMask, this.endHead);
        if (this.alwaysVisible) {
            setAlwaysVisibleOverlay(startArrow);
            setAlwaysVisibleOverlay(endArrow);
        }
        if (this.showCircle) this.updateCircle(color);

        let length

        if (this.altitude) {
            // User-facing altitude labels should be MSL, so convert from geodetic
            // ellipsoid height (HAE) to MSL at each endpoint before differencing.
            const altA = altitudeMSLFromECEF(this.A);
            const altB = altitudeMSLFromECEF(this.B);
            length = altA - altB;
        } else {
            length = this.A.distanceTo(this.B);
        }



        let text;
        if (this.altitude) {
            const alt = altitudeMSLFromECEF(this.A);
            if (alt >= HIGH_ALTITUDE_LABEL_THRESHOLD_M) {
                text = Units.withUnits(alt, HIGH_ALTITUDE_LABEL_DECIMALS, "big") + " msl";
                this.changeText(text);
                return;
            }
            if (Math.abs(alt-length) < 1) {
                // if the altitude is within 1 meter of the length, then just show the length
                // as that means we are over the ocean (zero altitude msl))
                text = Units.withUnits(length, this.decimals, this.unitType) + " msl\n ";
            } else {
                text = Units.withUnits(length, this.decimals, this.unitType) + " agl";
                text += "\n " + Units.withUnits(alt, this.decimals, this.unitType) + " msl";
            }
            //text += "\n "+Units.withUnits(alt, this.decimals, this.unitType)+ " msl";
        } else {
            text = Units.withUnits(length, this.decimals, this.unitType);
            if (this.showHeading) {
                const heading = measurementHeading(this.A, this.B);
                // Round before wrapping, so a bearing near north reads 0.0°, never 360.0°.
                text += heading === null ? "\n—° true" : `\n${((Math.round(heading * 10) / 10) % 360).toFixed(1)}° true`;
            }
        }
        this.changeText(text);

    }

    updateCircle(color) {
        if (!this.circle) {
            this.circle = setAlwaysVisibleOverlay(new SceneLineLoop(new BufferGeometry(),
                new SceneLineMaterial({color, linewidth: 1.5, toneMapped: false})));
            this.circle.name = this.id + "Circle";
            this.group.add(this.circle);
            this.circleA = new Vector3(NaN, NaN, NaN);
            this.circleB = new Vector3(NaN, NaN, NaN);
        }
        this.circle.layers.mask = this.isVBMeasure ? vbCircleLayerMask() : this.layerMask;
        this.circle.material.color.set(color);
        if (this.circleA.equals(this.A) && this.circleB.equals(this.B)
            && this.circleEquatorRadius === Globals.equatorRadius && this.circlePolarRadius === Globals.polarRadius) return;
        this.circleA.copy(this.A);
        this.circleB.copy(this.B);
        this.circleEquatorRadius = Globals.equatorRadius;
        this.circlePolarRadius = Globals.polarRadius;
        const points = measurementCircleOffsets(this.A, this.B);
        this.circle.visible = points.length > 0;
        this.circle.position.copy(this.A);
        const geometry = this.circle.sourceGeometry;
        let position = geometry.getAttribute("position");
        if (!position || position.count < points.length) {
            position = new Float32BufferAttribute(new Float32Array(points.length * 3), 3);
            geometry.setAttribute("position", position);
        }
        points.forEach((point, i) => position.setXYZ(i, point.x, point.y, point.z));
        geometry.setDrawRange(0, points.length);
        this.circle.syncGeometry();
    }

    dispose() {
        if (this.circle) {
            this.circle.removeFromParent();
            this.circle.sourceGeometry.dispose();
            this.circle.geometry.dispose();
            this.circle.material.dispose();
        }
        removeDebugArrow(this.id+"start");
        removeDebugArrow(this.id+"end");
        super.dispose();
    }
}

export class CNodeLabeledArrow extends CNodeLabel3D {
    constructor(v) {
        super(v);
        this.input("start");
        this.input("direction")
        this.input("length");
        this.input("color")

        this.label = v.label ?? "";
        this.addSimpleSerial("label");

        // Set by updateDirection(), and preferred over the "direction" input from
        // then on. See calculateVectors.
        this.directionOverride = undefined;

        // "My direction is pushed in by code, the input is only a placeholder."
        // Such an arrow is not drawn at all until it has been pointed once --
        // the night sky's celestial arrows are enabled by the GUI toggle or by
        // deserializing a sitch, both of which make the arrow visible several
        // rendered frames before the next CNodeDisplayNightSky.update() points
        // it, and the placeholder it would show meanwhile is ECEF (0,0,1), the
        // north celestial pole.
        this.directionFromCode = v.directionFromCode ?? false;

        this.recalculate(0);
        
        // // For negative lengths, initialize textPosition to start (preRender will fix to end)
        // if (this.length < 0) {
        //     this.textPosition.copy(this.start);
        // }
    }

    recalculate(f) {

        this.calculateVectors(f)

        const color = this.in.color.v(f)
        // add an arrow from A to C and B to D
        DebugArrowAB(this.id+"arrow", this.start, this.end, color, this.pointed, this.group, 20, this.layerMask);


        this.changeText(this.label);

    }

    // Whether the arrow's direction is meaningful yet, and so whether it should
    // be drawn at all. Always true unless the direction comes from code.
    get pointed() {
        return !this.directionFromCode || this.directionOverride !== undefined;
    }

    calculateVectors(f) {
        this.start = this.in.start.p(f);
        this.length = this.in.length.v(f);
        // A direction pushed in from outside (updateDirection) has to survive a
        // recalculate. The "direction" INPUT is only the placeholder the node was
        // constructed with -- ECEF (0,0,1), the north celestial pole, for the night
        // sky's celestial arrows -- so re-reading it on every cascade swung those
        // arrows ~80 degrees off the body they name until the next night-sky
        // update() re-pointed them. lookCamera is their "start" input, so every
        // camera-driven cascade (startup, terrain/tile loads, navigation) did it.
        this.direction = this.directionOverride !== undefined
            ? this.directionOverride.clone()
            : this.in.direction.p(f);

        // normalize the direction
        this.direction.normalize();

        // Always compute end (even if wrong magnitude for negative length)
        // so DebugArrowAB can use it. preRender will fix it for negative lengths.
        this.end = this.start.clone().add(this.direction.clone().multiplyScalar(this.length));
        this.position.copy(this.end);
        
        // Only set textPosition for positive lengths
        // For negative length (pixel-based), textPosition is set in preRender
      //  if (this.length >= 0) {
      //      this.textPosition.copy(this.end);
      //  }
    }

    // update the arrow with a new direction
    // which will override the "direction" input from now on
    updateDirection(dir) {
        if (this.directionOverride === undefined) this.directionOverride = V3();
        this.directionOverride.copy(dir);
        // Set the override BEFORE recomputing, so start/end/position are built from
        // the new direction rather than from the placeholder input.
        this.calculateVectors(par.frame);
        this.update(0);
    }



    preRender(view) {
        if (this.length < 0) {
            const lengthPixels = -this.length;
            const lengthMeters = view.pixelsToMeters(this.start, lengthPixels);
            const color = this.in.color.v(0)
            this.end = this.start.clone().add(this.direction.clone().multiplyScalar(lengthMeters));
            DebugArrowAB(this.id+"arrow", this.start, this.end, color, this.pointed, this.group, 20, this.layerMask);
        }
        this.position.copy(this.end);
        this.textPosition.copy(this.end);
    }

    shouldRender(viewLayerMask) {
        const arrow = DebugArrows[this.id + "arrow"];
        if (!arrow) return false;
        if (!isVisible(arrow)) return false;
        if (!(arrow.layers.mask & viewLayerMask)) return false;
        return true;
    }

    dispose() {
        removeDebugArrow(this.id+"arrow");
        super.dispose();
    }
}


// MeasureAltitude will create a munge node B that has A as an input
// and updates itself to be below A (on terrain if any, or MSL if none)
export class CNodeMeasureAltitude extends CNodeMeasureAB {
    constructor(v) {

        assert(v.id !== undefined, "CNodeMeasureAltitude id is undefined")
        v.A = v.position; // we are going to add an AB measure, so we need A
// we are going to munge the position to get the altitude
        const B = new CNodeMunge({
            id: v.id + "_Below",
            inputs: {source: v.A},
            // The munge below raycasts the loaded Google-photorealistic 3D tiles
            // (~2.5ms per call). The label only ever reads the CURRENT frame, so
            // eagerly baking all Sit.frames in recalculate() took ~15s per cascade —
            // and dragging a spline-editor control point cascades on every
            // pointermove, freezing the browser. lazyCache computes per frame on
            // demand instead.
            lazyCache: true,
            munge: (f) => {
                let B;
                const posNode = NodeMan.get(v.A); // cant use this.in.A as super hasnt been called yet
                const A = posNode.p(f);
                // Ride the same 3D-tile surface the AGL camera sits on, so the AGL
                // readout matches the camera's actual ground (otherwise the label
                // measured the smooth elevation map while the camera rode the tiles,
                // so it read e.g. "17 ft agl" with buildings on but "0 ft agl" off).
                B = getTilesPointBelow(A);
                if (B == null) {
                    if (NodeMan.exists("TerrainModel")) {
                        B = NodeMan.get("TerrainModel").getPointBelow(A);
                    } else {
                        B = pointOnSphereBelow(A);
                    }
                }
                return B;
            }
        })
        v.B = B;

        v.unitType ??= "small";
        v.decimals ??= 0;

        super(v);

        this.altitude = true;
    }
}

// Unit choices a measurement can use in place of the sitch units. "default" means the sitch
// units: small units for an altitude, big units for a distance, as the old labels did.
export const MEASUREMENT_UNITS = {
    m:  {toM: 1,        abbrev: "m",  decimals: 0},
    km: {toM: 1000,     abbrev: "km", decimals: 2},
    ft: {toM: 0.3048,   abbrev: "ft", decimals: 0},
    mi: {toM: 1609.344, abbrev: "mi", decimals: 2},
    nm: {toM: 1852,     abbrev: "NM", decimals: 2},
};

// How long a ground point below an altitude measurement is reused while the measured point
// does not move. The ground point is a 3D-tile raycast (~2.5 ms). A paused view that is
// orbited re-runs update() on every render, and without this every render would pay for it.
const GROUND_POINT_REUSE_MS = 500;

/**
 * A user measurement, owned by CMeasurementManager: the altitude of one point, or the
 * distance between two.
 *
 * The end points are NOT node inputs. A point can be a pin or a building, which are not
 * position nodes, so each end is a {kind, id} reference that the manager resolves every frame
 * (v.resolvePosition). A reference whose target was deleted resolves to null, and then the
 * measurement draws nothing until the target is back.
 *
 * node.visible is the measurement's own Show flag. The view toggles in Show > Measurements
 * still apply on top of it (refreshMeasurementVisibility).
 */
export class CNodeMeasurement extends CNodeLabel3D {
    constructor(v) {
        v.textAlign = 'center';
        super(v);
        this.resolvePosition = v.resolvePosition;
        this.isUserMeasurement = true;
        this.A = V3();
        this.B = V3();
        this.groundCache = {A: V3(), B: V3(), time: -Infinity, valid: false};
        this.setConfig(v.config);
    }

    // config: {type, from, to, show, color, lineWidth, units, label}
    setConfig(config) {
        this.config = {...config};
        this.color = this.config.color;
        this.useHUDColor = false;
        this.groundCache.valid = false;
        // Arrows are re-made from scratch, so a changed line width or color takes effect even
        // for an arrow that already exists.
        this.removeArrows();
        this.show(this.config.show !== false);
    }

    show(visible = true) {
        this.visible = visible;
        this.config.show = visible;
        this.group.visible = visible && measurementLayerMask() !== 0;
        setRenderOne(true);
    }

    // Show is saved in the config (the sitch's measurements block), so the generic
    // visibility mod is neither written nor read: it would save a live-preview Show that the
    // dialog later cancels, and on load it would override the config.
    modSerialize() {
        const out = super.modSerialize();
        delete out.visible;
        return out;
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        this.show(this.config.show !== false);
    }

    groundBelow(A) {
        const cache = this.groundCache;
        const now = performance.now();
        if (cache.valid && cache.A.equals(A) && now - cache.time < GROUND_POINT_REUSE_MS) {
            return cache.B;
        }
        // The same surface CNodeMeasureAltitude uses: 3D tiles, then terrain, then the sphere.
        let B = getTilesPointBelow(A);
        if (B == null) {
            B = NodeMan.exists("TerrainModel")
                ? NodeMan.get("TerrainModel").getPointBelow(A)
                : pointOnSphereBelow(A);
        }
        cache.A.copy(A);
        cache.B.copy(B);
        cache.time = now;
        cache.valid = true;
        return cache.B;
    }

    formatLength(m, unitType, decimals) {
        const unit = MEASUREMENT_UNITS[this.config.units];
        if (unit) return (m / unit.toM).toFixed(unit.decimals) + " " + unit.abbrev;
        return Units.withUnits(m, decimals, unitType);
    }

    update(f) {
        // no need to update if it, or its parent group, is not visible
        if (!this.group.visible || !this.groupNode.group.visible) return;

        const isAltitude = this.config.type === "altitude";
        const A = this.resolvePosition(this.config.from, f);
        const B = isAltitude
            ? (A ? this.groundBelow(A) : null)
            : this.resolvePosition(this.config.to, f);

        if (!A || !B) {
            // An end is missing (deleted object, track not loaded yet): draw nothing.
            this.removeArrows();
            this.changeText("");
            return;
        }
        this.A.copy(A);
        this.B.copy(B);

        const midPoint = this.A.clone().add(this.B).multiplyScalar(0.5);
        this.position.copy(midPoint);
        this.textPosition.copy(midPoint);

        // Two arrows from 90% of the way to the middle, out to each end, as CNodeMeasureAB draws.
        const C = this.A.clone().lerp(midPoint, 0.9);
        const D = this.B.clone().lerp(midPoint, 0.9);
        const color = this.config.color;
        DebugArrowAB(this.id + "start", C, this.A, color, true, this.group, 20, this.layerMask);
        DebugArrowAB(this.id + "end", D, this.B, color, true, this.group, 20, this.layerMask);
        for (const suffix of ["start", "end"]) {
            const material = DebugArrows[this.id + suffix]?.line?.material;
            if (material) material.linewidth = this.config.lineWidth ?? 1;
        }

        let text;
        if (isAltitude) {
            // MSL, not the ellipsoid height, as CNodeMeasureAB does for altitudes.
            const alt = altitudeMSLFromECEF(this.A);
            const agl = alt - altitudeMSLFromECEF(this.B);
            if (alt >= HIGH_ALTITUDE_LABEL_THRESHOLD_M && !MEASUREMENT_UNITS[this.config.units]) {
                text = Units.withUnits(alt, HIGH_ALTITUDE_LABEL_DECIMALS, "big") + " msl";
            } else if (Math.abs(alt - agl) < 1) {
                // The ground is at sea level (over the ocean), so AGL and MSL are the same.
                text = this.formatLength(agl, "small", 0) + " msl";
            } else {
                text = this.formatLength(agl, "small", 0) + " agl\n"
                    + this.formatLength(alt, "small", 0) + " msl";
            }
        } else {
            text = this.formatLength(this.A.distanceTo(this.B), "big", 2);
        }
        if (this.config.label) text = this.config.label + "\n" + text;
        this.changeText(text);
    }

    removeArrows() {
        removeDebugArrow(this.id + "start");
        removeDebugArrow(this.id + "end");
    }

    dispose() {
        this.removeArrows();
        super.dispose();
    }
}

// A feature marker with a label and an arrow pointing down from 100 pixels above the feature
export class CNodeFeatureMarker extends CNodeLabel3D {
    constructor(v) {
        v.groupNode = v.groupNode ?? "FeaturesGroupNode";
        
        const arrowLength = v.arrowLength ?? 100;
        
        v.offsetY = v.offsetY ?? arrowLength;
        v.textAlign = 'center';
        
        const textColor = v.textColor ?? v.color ?? 0xFFFFFF;
        v.color = textColor;
        
        super(v);

        this.arrowLength = arrowLength;
        this.arrowColor = v.arrowColor ?? 0xFF0000;
        this.textColor = textColor;
        this.text = v.text ?? "";
        
        const hexString = '#' + textColor.toString(16).padStart(6, '0');
        this.color = hexString;
        
        this.strokeWidth = 1;
        this.strokeColor = 'black';
        this.fontWeight = 'bold';
        
        this.lla = null;
        if (v.positionLLA !== undefined) {
            this.lla = {
                lat: v.positionLLA.lat,
                lon: v.positionLLA.lon,
                alt: v.positionLLA.alt
            };
        }
        
        this.featurePosition = V3();
        
        this.recalculate(0);
        
        EventManager.addEventListener("elevationChanged", () => {
            this.recalculate(0);
        });
    }
    
    recalculate(f) {
        if (!this.lla) return;
        
        if (this.lla.alt === 0) {
            const basePos = LLAToECEF(this.lla.lat, this.lla.lon, 0);
            
            if (NodeMan.exists("TerrainModel")) {
                const terrainNode = NodeMan.get("TerrainModel");
                this.featurePosition.copy(terrainNode.getPointBelow(basePos));
            } else {
                this.featurePosition.copy(pointOnSphereBelow(basePos));
            }
        } else {
            const pos = LLAToECEF(this.lla.lat, this.lla.lon, this.lla.alt);
            this.featurePosition.copy(pos);
        }
        
        this.position.copy(this.featurePosition);
        this.textPosition.copy(this.featurePosition);
    }
    
    labelPosition(view) {
        const offset = labelPixelOffset(this);
        const ctx = view.camera?._rayGeometryPass?.geometryContext();
        if (ctx) {
            const apparent = liftWorldPoint(ctx, this.featurePosition);
            return unliftWorldPoint(ctx, view.offsetScreenPixels(apparent, offset.x, offset.y));
        }
        return view.offsetScreenPixels(this.featurePosition, offset.x, offset.y);
    }

    preRender(view) {
        const topPosition = this.labelPosition(view);
        DebugArrowAB(this.id + "_arrow", topPosition, this.featurePosition, this.arrowColor, true, this.group, 20, this.groupNode.group.layers.mask);
    }
    
    dispose() {
        removeDebugArrow(this.id + "_arrow");
        super.dispose();
    }
}


export function doLabel3D(id, pos, text, size, layers) {
    let node = NodeMan.get(id, false);
    if (node === undefined) {
        node = new CNodeLabel3D({id, position: pos, text, size, layers});
        NodeMan.add(id, node);
    }
    return node;

}
