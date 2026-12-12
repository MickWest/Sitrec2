import {videoForCamera} from "../CameraContext";
import {radians, tan, unitsToMeters} from "../utils";
import {LineGeometry, updateLineSegmentPositions} from "../SceneLineGeometry";
import {Line2} from "three/addons/lines/Line2.js";
import {CNode3DGroup} from "./CNode3DGroup";
import {DebugArrow, removeDebugArrow} from "../threeExt";
import {Globals, guiMenus, NodeMan, setRenderOne, Units} from "../Globals";
import {disposeMatLine, makeMatLine} from "../MatLines";
import {LineSegmentsGeometry} from "three/addons/lines/LineSegmentsGeometry.js";
import {
    BufferAttribute,
    BufferGeometry,
    CanvasTexture,
    Color,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    Ray,
    Raycaster,
    Sphere,
    SRGBColorSpace,
    Vector3
} from "three";
import {earthCenterECEF, getLocalUpVector} from "../SphericalMath";
import {ECEFToLLAVD_radii} from "../LLA-ECEF-ENU";
import {CNodeGroundOverlay} from "./CNodeGroundOverlay";
import * as LAYER from "../LayerMasks";
import {assert} from "../assert";
import {intersectSphere2} from "../threeUtils";
import {CNodeGUIValue} from "./CNodeGUIValue";
import {t} from "../i18n";
import {viewMenuKey} from "../ViewUIBarMenus";
import {getFrustumFolder} from "../LOSFrustumMenu";
import {CNodeLabel3D} from "./CNodeLabels3D";
import {CNodeGUIColor} from "./CNodeGUIColor";
import {SceneLineMaterial} from "../SceneLineMaterial";
import {currentTerrestrialLiftContext} from "../atmosphere/refractionSettings";
import {unliftCameraRelative} from "../atmosphere/terrestrialRefraction";

const WHITE = new Color(1, 1, 1);

// With terrestrial refraction on, the frustum follows the bent rays of its camera,
// and it is drawn in pieces. Each view lofts the VERTICES of a line by an amount
// that grows with the square of their range, so one long straight segment is only
// right at its two ends: a 500 km edge seen from the far end was drawn 314 m too
// high at 160 km, the whole half-height of a 0.22 degree frustum there. A 16 km
// piece is wrong by less than a metre.
const FRUSTUM_PIECE_LENGTH_M = 16000;
const FRUSTUM_MAX_PIECES = 32;

function frustumPieces(length) {
    return Math.max(1, Math.min(FRUSTUM_MAX_PIECES, Math.ceil(length / FRUSTUM_PIECE_LENGTH_M)));
}

const _apparentStart = new Vector3();
const _apparentEnd = new Vector3();
const _apparentPoint = new Vector3();
const _trueStart = new Vector3();
const _trueEnd = new Vector3();

// Segments are given in the camera's frame as the camera SEES them (straight sight
// lines). Returns the same segments where the light really goes: each one cut into
// pieces, and each point moved to the real position of what is seen there.
function refractLineSegments(points, liftContext) {
    const bent = [];
    for (let s = 0; s < points.length; s += 6) {
        _apparentStart.set(points[s], points[s + 1], points[s + 2]);
        _apparentEnd.set(points[s + 3], points[s + 4], points[s + 5]);
        const pieces = frustumPieces(_apparentStart.distanceTo(_apparentEnd));
        unliftCameraRelative(liftContext, _apparentStart, _trueStart);
        for (let piece = 1; piece <= pieces; piece++) {
            _apparentPoint.lerpVectors(_apparentStart, _apparentEnd, piece / pieces);
            unliftCameraRelative(liftContext, _apparentPoint, _trueEnd);
            bent.push(_trueStart.x, _trueStart.y, _trueStart.z, _trueEnd.x, _trueEnd.y, _trueEnd.z);
            _trueStart.copy(_trueEnd);
        }
    }
    return bent;
}

export class CNodeDisplayCameraFrustumATFLIR extends CNode3DGroup {
    constructor(v) {
        super(v);
        this.radius = v.radius ?? 100
        this.fov = v.fov

        this.color = v.color
        this.lineWeigh = v.lineWeight ?? 1;
        this.matLine = makeMatLine(this.color, this.lineWeigh)


        var s = this.radius * tan(radians(this.fov))
        var d = -(this.radius - 2)
        const line_points = [
            0, 0, 0, s, s, -d,
            0, 0, 0, s, -s, -d,
            0, 0, 0, -s, -s, -d,
            0, 0, 0, -s, s, -d,
            -s, -s, -d,
            s, -s, -d,
            s, s, -d,
            -s, s, -d,
            -s / 2, s, -d,
            0, s * 1.3, -d,
            s / 2, s, -d,
        ]


        this.FrustumGeometry = new LineGeometry();
        this.FrustumGeometry.setPositions(line_points);
        var line = new Line2(this.FrustumGeometry, this.matLine);
        line.computeLineDistances();
        line.scale.setScalar(1);
        this.group.add(line)
    }
}

export class CNodeDisplayCameraFrustum extends CNode3DGroup {
    constructor(v) {

        const cameraNode = NodeMan.get(v.camera ?? "lookCamera")
        if (v.id === undefined) {
            v.id = cameraNode.id+"_Frustum";
        }

        v.color ??= "white";
        v.layers ??= LAYER.MASK_HELPERS;
       // v.container = v.camera;
        super(v);
        this.radius = v.radius ?? 100
        this.input("targetTrack",true)
        this.cameraNode = cameraNode;
        this.camera = this.cameraNode.camera;

        //this.color = v.color.v();

        this.input("color")
        this.lastColor = {}
        this.lineWeigh = v.lineWeight ?? 1.5;

        this.units = v.units ?? "meters";
        this.step = v.step ?? 0;

        this.camera.visible = true;

        this.showQuad = v.showQuad ?? false;

        this.showFrustum = v.showFrustum ?? true;
        const gui = getFrustumFolder(cameraNode.cameraIndex);
        const toggle = this.showHider(t("showHiders.cameraViewFrustum.label"), undefined, t("showHiders.cameraViewFrustum.tooltip"), gui)
            .asFolderToggle();
        if (!(cameraNode.cameraIndex > 1)) toggle.shareAs(viewMenuKey("mainView", "frustum"));

        // With a target track the far end follows the target every frame (see update()),
        // so the distance slider only exists when the radius is a fixed value.
        if (this.in.targetTrack === undefined) {
            this.defaultRadius = this.radius;
            const _radiusBig = Number(Units.mToBig(this.radius, 3));
            this.frustumDistanceNode = new CNodeGUIValue({
                id: this.id + "_frustumDistance",
                value: _radiusBig,
                start: 0,
                end: _radiusBig * 2,
                step: Number(Units.mToBig(10, 5)),
                desc: t("cameraFrustum.frustumDistance.label"),
                tooltip: t("cameraFrustum.frustumDistance.tooltip"),
                unitType: "big",
                elastic: true,
                elasticMin: Number(Units.mToBig(1000, 3)),
                elasticMax: Number(Units.mToBig(10000000, 3)),
            }, gui);
        }

        this.showFrustumDistance = v.showFrustumDistance ?? false;
        gui.add(this, "showFrustumDistance")
            .name(t("cameraFrustum.showFrustumDistance.label"))
            .tooltip(t("cameraFrustum.showFrustumDistance.tooltip"))
            .listen().onChange(() => {
                this.updateDistanceLabel();
                setRenderOne(true);
            })
        this.addSimpleSerial("showFrustumDistance")
        this.distanceLabel = null;

        // The color picker edits the color input node directly, so everything that shares that
        // node follows it. A GUIColor input (the custom sitch's "frustumColor") keeps its value in
        // its own serialization; its old control elsewhere is hidden, so there is only one picker.
        // A plain constant color is serialized here instead (see modSerialize).
        const colorNode = this.in.color;
        colorNode.guiEntry?.hide();
        this.colorProxy = {
            get color() { return "#" + colorNode.v0.getHexString(); },
            set color(hex) { colorNode.value = new Color(hex); },
        };
        gui.addColor(this.colorProxy, "color")
            .name(t("cameraFrustum.frustumColor.label"))
            .tooltip(t("cameraFrustum.frustumColor.tooltip"))
            .listen().onChange(() => {
                colorNode.recalculateCascade();
                setRenderOne(true);
            })

        // Edges are the lines, sides are the shaded faces. At least one of them is always shown:
        // with the sides off, the edges are forced on and their checkbox is disabled.
        this.showFrustumEdges = v.showFrustumEdges ?? true;
        this.edgesController = gui.add(this, "showFrustumEdges")
            .name(t("cameraFrustum.showFrustumEdges.label"))
            .tooltip(t("cameraFrustum.showFrustumEdges.tooltip"))
            .listen().onChange(() => {
                this.updateEdgesSidesState();
                this.rebuild();
                setRenderOne(true);
            })
        this.addSimpleSerial("showFrustumEdges")

        this.shadedFrustum = v.shadedFrustum ?? false;
        gui.add(this, "shadedFrustum")
            .name(t("cameraFrustum.shadedFrustum.label"))
            .tooltip(t("cameraFrustum.shadedFrustum.tooltip"))
            .listen().onChange(() => {
                this.updateEdgesSidesState();
                this.rebuild();
                setRenderOne(true);
            })
        this.addSimpleSerial("shadedFrustum")
        this.updateEdgesSidesState();

        this.frustumSidesPercent = v.frustumSidesPercent ?? 5;
        gui.add(this, "frustumSidesPercent", 0, 100, 1)
            .name(t("cameraFrustum.frustumSidesPercent.label"))
            .tooltip(t("cameraFrustum.frustumSidesPercent.tooltip"))
            .listen().onChange(() => {
                if (this.sidesMaterial) this.sidesMaterial.opacity = this.frustumSidesPercent / 100;
                setRenderOne(true);
            })
        this.addSimpleSerial("frustumSidesPercent")
        this.sidesMesh = null;
        this.sidesMaterial = null;

        this.guiToggle("showQuad", t("cameraFrustum.frustumGroundQuad.label"), t("cameraFrustum.frustumGroundQuad.tooltip"), gui)

        this.showVideoInFrustum = false;
        gui.add(this, "showVideoInFrustum").name(t("cameraFrustum.videoInFrustum.label")).tooltip(t("cameraFrustum.videoInFrustum.tooltip")).listen().onChange((v) => {
            this.updateVideoQuadVisibility();
            setRenderOne(true);
        })
        this.addSimpleSerial("showVideoInFrustum")

        this.showVideoOnGround = false;
        gui.add(this, "showVideoOnGround").name(t("cameraFrustum.videoOnGround.label")).tooltip(t("cameraFrustum.videoOnGround.tooltip")).listen().onChange((v) => {
            this.updateGroundVideoQuadVisibility();
            setRenderOne(true);
        })
        this.addSimpleSerial("showVideoOnGround")

        this.showGroundVideoInLookView = false;
        this.groundVideoController = gui.add(this, "showGroundVideoInLookView").name(t("cameraFrustum.groundVideoInLookView.label")).tooltip(t("cameraFrustum.groundVideoInLookView.tooltip")).listen().onChange((v) => {
            this.updateGroundVideoLayerMask();
            setRenderOne(true);
        });
        if (!(cameraNode.cameraIndex > 1)) this.groundVideoController.shareAs(viewMenuKey("lookView", "groundVideo"));
        this.addSimpleSerial("showGroundVideoInLookView")


        const _dist = Number(Units.mToBig(2000))
        const _end = Number(Units.mToBig(10000))
        const _step = Number(Units.mToBig(100,5))

        this.videoDistanceNode = new CNodeGUIValue({
            id: this.id + "_videoDistance",
            value: _dist,
            start: 0,
            end: _end,
            step: _step,
            desc: "Video Distance",
            tooltip: t("cameraFrustum.videoDistance.tooltip"),
            unitType: "big",
        }, gui);

        this.matchVideoAspect = false;
        guiMenus.camera.add(this, "matchVideoAspect").name(t("cameraFrustum.matchVideoAspect.label"))
            .tooltip(t("cameraFrustum.matchVideoAspect.tooltip"))
            .listen().onChange(() => { setRenderOne(true); });
        this.addSimpleSerial("matchVideoAspect")

        this.videoOpacity = 1.0;
        gui.add(this, "videoOpacity", 0, 1, 0.01).name(t("cameraFrustum.videoOpacity.label")).tooltip(t("cameraFrustum.videoOpacity.tooltip")).listen().onChange(() => {
            if (this.videoQuadMaterial) {
                this.videoQuadMaterial.opacity = this.videoOpacity;
            }
            setRenderOne(true);
        })
        this.addSimpleSerial("videoOpacity")

        this.videoQuad = null;
        this.videoQuadMaterial = null;
        this.videoTexture = null;
        this.videoCanvas = null;
        this.videoCtx = null;

        this.groundVideoOverlay = null;
        this.groundVideoCanvas = null;
        this.groundVideoCtx = null;
        this.groundVideoTexture = null;

        this.rebuild()
    }

    updateVideoQuadVisibility() {
        if (this.videoQuad) {
            this.videoQuad.visible = this.showVideoInFrustum;
        }
    }

    updateGroundVideoQuadVisibility() {
        if (this.groundVideoOverlay) {
            this.groundVideoOverlay.group.visible = this.showVideoOnGround;
        }
    }

    updateGroundVideoLayerMask() {
        if (this.groundVideoOverlay) {
            let mask = LAYER.MASK_MAIN | LAYER.MASK_LOOK;
            if (!this.showGroundVideoInLookView) {
                mask = LAYER.MASK_MAIN;
            }
            this.groundVideoOverlay.group.layers.mask = mask;
            this.groundVideoOverlay.group.traverse((child) => {
                child.layers.mask = mask;
            });
        }
    }

    createGroundVideoOverlay() {
        if (this.groundVideoOverlay) return;

        this.groundVideoCanvas = document.createElement('canvas');
        this.groundVideoCanvas.width = 256;
        this.groundVideoCanvas.height = 256;
        this.groundVideoCtx = this.groundVideoCanvas.getContext('2d');
        this.groundVideoTexture = new CanvasTexture(this.groundVideoCanvas);
        this.groundVideoTexture.flipY = false;
        this.groundVideoTexture.colorSpace = SRGBColorSpace;

        this.groundVideoOverlay = new CNodeGroundOverlay({
            id: this.id + "_groundVideoOverlay",
            noGUI: true,
            freeTransform: true,
            corners: [
                {lat: 0, lon: 0},
                {lat: 0, lon: 0.001},
                {lat: -0.001, lon: 0.001},
                {lat: -0.001, lon: 0},
            ],
            opacity: this.videoOpacity,
            layers: this.group.layers.mask,
        });
        this.groundVideoOverlay.setTexture(this.groundVideoTexture);
        this.groundVideoOverlay.group.visible = this.showVideoOnGround;
        this.updateGroundVideoLayerMask();
    }

    updateGroundVideoOverlay(f, worldCorners) {
        if (!this.showVideoOnGround) {
            if (this.groundVideoOverlay) {
                this.groundVideoOverlay.group.visible = false;
            }
            return;
        }

        if (!worldCorners || worldCorners.some(c => c === null)) {
            if (this.groundVideoOverlay) {
                this.groundVideoOverlay.group.visible = false;
            }
            return;
        }

        const videoNode = videoForCamera(this.cameraNode?.cameraIndex);
        if (!videoNode?.videoData || videoNode.outsideClip?.(f)) {
            if (this.groundVideoOverlay) {
                this.groundVideoOverlay.group.visible = false;
            }
            return;
        }

        const image = videoNode.videoData.getImage(videoNode.streamFrame?.(f) ?? f);
        if (!image || !image.width) {
            if (this.groundVideoOverlay) {
                this.groundVideoOverlay.group.visible = false;
            }
            return;
        }

        if (!this.groundVideoOverlay) {
            this.createGroundVideoOverlay();
        }

        if (this.groundVideoCanvas.width !== image.width || this.groundVideoCanvas.height !== image.height) {
            this.groundVideoCanvas.width = image.width;
            this.groundVideoCanvas.height = image.height;
        }

        this.groundVideoCtx.save();
        this.groundVideoCtx.translate(0, image.height);
        this.groundVideoCtx.scale(1, -1);
        this.groundVideoCtx.drawImage(image, 0, 0);
        this.groundVideoCtx.restore();
        this.groundVideoTexture.needsUpdate = true;

        if (this.groundVideoOverlay.overlayMaterial) {
            this.groundVideoOverlay.overlayMaterial.uniforms.opacity.value = this.videoOpacity;
        }

        const llaCorners = worldCorners.map(corner => {
            const lla = ECEFToLLAVD_radii(corner);
            return {lat: lla.x, lon: lla.y};
        });

        this.groundVideoOverlay.setFreeTransformCorners(llaCorners);
        this.updateGroundVideoLayerMask();
        this.groundVideoOverlay.group.visible = true;
    }

    createVideoQuad() {
        if (this.videoQuad) return;

        this.videoCanvas = document.createElement('canvas');
        this.videoCanvas.width = 256;
        this.videoCanvas.height = 256;
        this.videoCtx = this.videoCanvas.getContext('2d');

        this.videoTexture = new CanvasTexture(this.videoCanvas);
        this.videoTexture.colorSpace = SRGBColorSpace;

        this.videoQuadMaterial = new MeshBasicMaterial({
            map: this.videoTexture,
            side: DoubleSide,
            transparent: true,
            opacity: this.videoOpacity,
            depthWrite: false,
        });

        const geometry = new PlaneGeometry(1, 1);
        this.videoQuad = new Mesh(geometry, this.videoQuadMaterial);
        this.videoQuad.visible = this.showVideoInFrustum;
        this.videoQuad.layers.mask = this.group.layers.mask;
        this.group.add(this.videoQuad);
    }

    updateVideoQuad(f) {
        if (!this.showVideoInFrustum) return;

        const videoNode = videoForCamera(this.cameraNode?.cameraIndex);
        if (!videoNode?.videoData || videoNode.outsideClip?.(f)) {
            if (this.videoQuad) this.videoQuad.visible = false;
            return;
        }

        const image = videoNode.videoData.getImage(videoNode.streamFrame?.(f) ?? f);
        if (!image || !image.width) return;

        if (!this.videoQuad) {
            this.createVideoQuad();
        }

        if (this.videoCanvas.width !== image.width || this.videoCanvas.height !== image.height) {
            this.videoCanvas.width = image.width;
            this.videoCanvas.height = image.height;
        }

        this.videoCtx.drawImage(image, 0, 0);
        this.videoTexture.needsUpdate = true;

        const videoDistance = this.videoDistanceNode.getValueFrame(f);
        const h = videoDistance * tan(radians(this.camera.fov / 2));
        const w = h * this.camera.aspect;

        this.videoQuad.scale.set(w * 2, h * 2, 1);
        this.videoQuad.position.set(0, 0, -videoDistance);
        this.videoQuad.visible = true;
    }

    // A text label at the centre of the frustum's far rectangle, giving the frustum distance.
    // Made on first use and kept, since labels are drawn only when their own group is visible.
    updateDistanceLabel() {
        const show = this.showFrustumDistance && this.showFrustum && this.visible;
        if (!show) {
            if (this.distanceLabel) this.distanceLabel.group.visible = false;
            return;
        }
        if (!this.distanceLabel) {
            this.distanceLabel = new CNodeLabel3D({
                id: this.id + "_distanceLabel",
                groupNode: this.id,
                layers: this.group.layers.mask,
                textAlign: "center",
            });
        }
        // world position of the far rectangle's centre (see rebuild(): d = radius - 2)
        // (the real position of that centre, so that the label stays on a bent frustum)
        const farLocal = unliftCameraRelative(this.liftContext, new Vector3(0, 0, -(this.radius - 2)));
        const far = this.group.localToWorld(farLocal);
        this.distanceLabel.position.copy(far);
        this.distanceLabel.textPosition.copy(far);
        this.distanceLabel.changeText(Units.withUnits(this.radius, 2, "big"));
        this.distanceLabel.group.visible = true;
    }

    // The distance slider holds its value in the big units that were current when the graph was
    // built. A save made before the slider existed has no value for it, and loading that save
    // switches units WITHOUT converting GUI values (Units.modDeserialize), so the default would be
    // read in the wrong unit. The marker says the save has the slider; without it, restate the
    // default in the units just loaded. Units are applied before any node mods, so they are current.
    modSerialize() {
        const out = super.modSerialize();
        if (this.frustumDistanceNode) out.hasFrustumDistance = true;
        if (!(this.in.color instanceof CNodeGUIColor)) out.frustumColor = this.colorProxy.color;
        return out;
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        if (this.frustumDistanceNode && !v.hasFrustumDistance) {
            this.frustumDistanceNode.setValue(Number(Units.mToBig(this.defaultRadius, 3)), true);
        }
        if (v.frustumColor !== undefined && !(this.in.color instanceof CNodeGUIColor)) {
            this.colorProxy.color = v.frustumColor;
        }
        this.updateEdgesSidesState();
    }

    // With the sides off, the edges are the only thing drawn, so they are forced on.
    updateEdgesSidesState() {
        if (!this.shadedFrustum) this.showFrustumEdges = true;
        this.edgesController?.enable(this.shadedFrustum);
    }

    // Shade the four sides as if lit from above, in the camera's frame:
    // top lighter, left and right medium, bottom darker.
    updateSidesColors(color) {
        const top = color.clone().lerp(WHITE, 0.5);
        const side = color.clone().multiplyScalar(0.6);
        const bottom = color.clone().multiplyScalar(0.25);
        const faces = [side, bottom, side, top]; // same order as the faces in rebuild()
        const attr = this.sidesMesh.geometry.getAttribute("color");
        const verticesPerFace = attr.count / 4;  // 3, or more when the frustum is bent
        for (let face = 0; face < 4; face++) {
            for (let vertex = 0; vertex < verticesPerFace; vertex++) {
                const c = faces[face];
                attr.setXYZ(face * verticesPerFace + vertex, c.r, c.g, c.b);
            }
        }
        attr.needsUpdate = true;
    }

    show(visible = true) {
        super.show(visible);
        this.updateDistanceLabel?.();
    }

    dispose() {
        if (this.sidesMesh) {
            this.sidesMesh.geometry.dispose();
            this.sidesMaterial.dispose();
            this.sidesMesh = null;
            this.sidesMaterial = null;
        }
        this.quadMaterial?.dispose();
        this.quadMaterial = null;
        super.dispose();
    }

    rebuild() {

        // TODO: This is rather messy in the way it handles colors and line materials
        // a CNodeGUIColor is returning a hex string, as that's what lil-gui uses
        // but would a CNodeConstant do the same?
        // generally color handling is a bit of a mess, and needs to be cleaned up
        // specifically the converting between various format. Can we settle on just one type for colors?
        // what about HDR later?

        // rebuild the matLine if the color or lineWeight has changed
        // (only color for now, but if lightWeight becomes a node, add that here)
        const color = this.in.color.v0;
        // we assume that the color is a THREE.Color
        // but we need a hex string for lil-gui
        // so we convert it to a hex string
        const hexColor = "#"+color.getHexString();

        if (this.matLine === undefined || hexColor !== this.lastColor) {
            disposeMatLine(this.matLine);
            this.matLine = makeMatLine(hexColor, this.lineWeigh);
            this.lastColor = hexColor;
        }


        const fov = this.camera.renderedFOV || this.camera.fov;
        var h = this.radius * tan(radians(fov/2))
        assert(!isNaN(h), "h is NaN, fov="+fov+" radius="+this.radius+" aspect="+this.camera.aspect+" units="+this.units+" step="+this.step);
        // When matchVideoAspect is on, use the ground footprint aspect for the frustum.
        // This comes from MISB hFOV/vFOV (computed from ground dimensions, not pixel dimensions)
        // to ensure square-pixel rendering without distortion.
        let effectiveAspect = this.camera.aspect;
        this.videoAspect = undefined;
        if (this.matchVideoAspect) {
            const videoNode = videoForCamera(this.cameraNode?.cameraIndex);
            if (videoNode && videoNode.videoData && videoNode.videoData.videoWidth && videoNode.videoData.videoHeight) {
                this.videoAspect = videoNode.videoData.videoWidth / videoNode.videoData.videoHeight;
                effectiveAspect = this.videoAspect;
            }
        }
        // Terrestrial refraction for THIS camera, with the zenith turned into the camera's
        // frame, because the frustum is built in that frame. Null when refraction is off,
        // and then everything below is the plain straight frustum.
        let liftContext = currentTerrestrialLiftContext(this.camera.position, this.camera);
        if (liftContext) {
            const toCameraFrame = this.camera.quaternion.clone().invert();
            liftContext = {...liftContext, zenith: liftContext.zenith.clone().applyQuaternion(toCameraFrame)};
        }
        this.liftContext = liftContext;
        const shape = [fov, effectiveAspect, this.radius, this.step, this.units, this.showFrustum, this.shadedFrustum, this.showFrustumEdges,
            // The bent frustum also changes with the camera's height and attitude.
            liftContext?.k ?? 0, liftContext?.obsAlt ?? 0, liftContext?.R ?? 0,
            liftContext?.zenith.x ?? 0, liftContext?.zenith.y ?? 0, liftContext?.zenith.z ?? 0,
            liftContext?.rayTable];
        if (!this.showQuad && !this.showVideoOnGround && this._lastFrustumShape
            && shape.every((value, i) => value === this._lastFrustumShape[i])) {
            if (this.line) this.line.material = this.matLine;
            if (this.sidesMesh) this.updateSidesColors(color);
            return;
        }
        // Ground footprints still recompute as streamed terrain arrives. The
        // ordinary camera-local frustum changes only with its shape, not pose.
        this._lastFrustumShape = this.showQuad || this.showVideoOnGround ? null : shape;
        var w = h * effectiveAspect;
        var d = (this.radius - 2)
//        console.log("REBUILDING FRUSTUM h="+h+" w="+w+" d="+d);
        const line_points = [
            0, 0, 0, w, h, -d,
            0, 0, 0, w, -h, -d,
            0, 0, 0, -w, -h, -d,
            0, 0, 0, -w, h, -d,
            -w, -h, -d, w, -h, -d,
            w, -h, -d,  w, h, -d,
            w, h, -d, -w, h, -d,
            -w, h, -d, -w, -h, -d,
            // -w / 2, h, -d,
            // 0, h * 1.3, -d,
            // w / 2, h, -d,
        ]

        if (this.step > 0) {

            const step = unitsToMeters(this.units,this.step);

            for (let r = step; r < this.radius; r += step) {
                h = r * tan(radians(fov / 2))
                w = h * effectiveAspect;
                d = r;
                line_points.push(
                    -w, -h, -d, w, -h, -d,
                    w, -h, -d, w, h, -d,
                    w, h, -d, -w, h, -d,
                    -w, h, -d, -w, -h, -d,
                )
            }

        }


// WORK IN PROGRESS.  calculating the ground quadrilateral intersecting the frustum with the ground

        // The ground quad is its own line, so it is drawn even when the frustum edges are hidden.
        const quad_points = [];
        this.groundWorldCorners = null;
        if (this.showQuad || this.showVideoOnGround) {
            this.camera.updateMatrixWorld();
            let frustumH = this.radius * tan(radians(fov / 2));
            let frustumW = frustumH * effectiveAspect;
            const frustumD = this.radius - 2;

            if (this.showVideoOnGround && !this.matchVideoAspect) {
                const videoNode = videoForCamera(this.cameraNode?.cameraIndex);
                if (videoNode && videoNode.videoData) {
                    const videoWidth = videoNode.videoData.videoWidth;
                    const videoHeight = videoNode.videoData.videoHeight;
                    if (videoWidth && videoHeight) {
                        const videoAspect = videoWidth / videoHeight;
                        const cameraAspect = this.camera.aspect;
                        if (videoAspect > cameraAspect) {
                            frustumH *= cameraAspect / videoAspect;
                        } else {
                            frustumW *= videoAspect / cameraAspect;
                        }
                    }
                }
            }

            let corner = new Array(4)

            if (NodeMan.exists("TerrainModel")) {
                let terrainNode = NodeMan.get("TerrainModel")
                corner[0] = terrainCollideCameraRelative(terrainNode, this.camera, new Vector3(-frustumW, -frustumH, -frustumD))
                corner[1] = terrainCollideCameraRelative(terrainNode, this.camera, new Vector3(frustumW, -frustumH, -frustumD))
                corner[2] = terrainCollideCameraRelative(terrainNode, this.camera, new Vector3(frustumW, frustumH, -frustumD))
                corner[3] = terrainCollideCameraRelative(terrainNode, this.camera, new Vector3(-frustumW, frustumH, -frustumD))
            } else {
                corner[0] = null;
                corner[1] = null;
                corner[2] = null;
                corner[3] = null;
            }

            // if any corner is null, then we don't have a complete quadrilateral
            // so we try the collisions again, but this time against a globe, a sphere
            // if all corners are nell then radius of the globle is wgs84.radius
            // otherwise it's the average.
            // note the results are in world space
            const sphereCenter = earthCenterECEF();
            // first calculate the radius of the sphere
            let sphereRadius = Globals.equatorRadius;
            // let n = 0;
            // let rSum = 0;
            // for (let i = 0; i < 4; i++) {
            //     if (corner[i] !== null) {
            //         n++;
            //         rSum += corner[i].clone().sub(sphereCenter).length();
            //     }
            // }
            // if (n > 0) {
            //     sphereRadius = rSum / n;
            // }

            // now make a sphere with that radius
            const globe = new Sphere(sphereCenter, sphereRadius);

            // now we can try the sphere collisions for any that missed the terrain
            if (corner[0] === null) {
                corner[0] = sphereCollideCameraRelative(globe, this.camera, new Vector3(-frustumW, -frustumH, -frustumD))
            }
            if (corner[1] === null) {
                corner[1] = sphereCollideCameraRelative(globe, this.camera, new Vector3(frustumW, -frustumH, -frustumD))
            }
            if (corner[2] === null) {
                corner[2] = sphereCollideCameraRelative(globe, this.camera, new Vector3(frustumW, frustumH, -frustumD))
            }
            if (corner[3] === null) {
                corner[3] = sphereCollideCameraRelative(globe, this.camera, new Vector3(-frustumW, frustumH, -frustumD))
            }

            // if we have all 4 corners, then we can draw the quadrilateral
            // Construct the quadrilateral from the corners
            // converting them back to local space, as they are attached to the camera
            if (corner[0] !== null && corner[1] !== null && corner[2] !== null && corner[3] !== null) {
                const localUp = getLocalUpVector(corner[0])
                this.groundWorldCorners = [
                    corner[0].clone(),
                    corner[1].clone(),
                    corner[2].clone(),
                    corner[3].clone(),
                ];
                corner[0] = this.camera.worldToLocal(corner[0]).add(localUp);
                corner[1] = this.camera.worldToLocal(corner[1]).add(localUp);
                corner[2] = this.camera.worldToLocal(corner[2]).add(localUp);
                corner[3] = this.camera.worldToLocal(corner[3]).add(localUp);
                if (this.showQuad) {
                    quad_points.push(
                        corner[0].x, corner[0].y, corner[0].z,
                        corner[1].x, corner[1].y, corner[1].z,
                        corner[1].x, corner[1].y, corner[1].z,
                        corner[2].x, corner[2].y, corner[2].z,
                        corner[2].x, corner[2].y, corner[2].z,
                        corner[3].x, corner[3].y, corner[3].z,
                        corner[3].x, corner[3].y, corner[3].z,
                        corner[0].x, corner[0].y, corner[0].z,
                    )
                }
            }

        }

        if (this.showFrustum && this.showFrustumEdges) {
            this.FrustumGeometry ??= new LineSegmentsGeometry();
            const drawn_points = liftContext ? refractLineSegments(line_points, liftContext) : line_points;
            const changed = updateLineSegmentPositions(this.FrustumGeometry, drawn_points);
            if (!this.line) {
                this.line = new Line2(this.FrustumGeometry, this.matLine);
                // Initializing a freshly-created helper must not request the
                // NEXT frame from inside the current frame's node update.
                this.line.layers.mask = this.group.layers.mask;
                this.group.add(this.line);
                Globals.flatEarthPrepareObject?.(this.line);
            }
            this.line.material = this.matLine;
            this.line.visible = true;
            if (changed) this.line.computeLineDistances();
        } else if (this.line) {
            this.line.visible = false;
        }

        if (this.showFrustum && quad_points.length > 0) {
            this.quadGeometry ??= new LineSegmentsGeometry();
            const changed = updateLineSegmentPositions(this.quadGeometry, quad_points);
            if (!this.quadLine) {
                // Its own material, not the pooled matLine, so it can skip the depth test and
                // stay visible through terrain. Drawn late, after the ground it sits over.
                this.quadMaterial = new SceneLineMaterial({color, linewidth: this.lineWeigh, depthTest: false});
                this.quadLine = new Line2(this.quadGeometry, this.quadMaterial);
                this.quadLine.renderOrder = 1000;
                this.quadLine.layers.mask = this.group.layers.mask;
                this.group.add(this.quadLine);
                Globals.flatEarthPrepareObject?.(this.quadLine);
            }
            this.quadMaterial.color.copy(color);
            this.quadLine.visible = true;
            if (changed) this.quadLine.computeLineDistances();
        } else if (this.quadLine) {
            this.quadLine.visible = false;
        }

        // The shaded sides: four triangles from the camera to the edges of the far rectangle,
        // the same far rectangle the first four lines above run to.
        // Faces are in the order right, bottom, left, top (see updateSidesColors()).
        if (this.showFrustum && this.shadedFrustum) {
            const fw = line_points[3], fh = line_points[4], fd = line_points[5];
            // Each side runs between two neighboring corner edges. A straight frustum is
            // one triangle a side. A bent one is a strip of the same pieces as its edges,
            // so that the sides stay on the lines.
            const cornerXY = [[fw, fh], [fw, -fh], [-fw, -fh], [-fw, fh]];
            const pieces = liftContext ? frustumPieces(Math.hypot(fw, fh, fd)) : 1;
            const edges = cornerXY.map(([cornerX, cornerY]) => {
                const edge = [];
                for (let piece = 0; piece <= pieces; piece++) {
                    const along = piece / pieces;
                    const point = new Vector3(cornerX * along, cornerY * along, fd * along);
                    edge.push(liftContext ? unliftCameraRelative(liftContext, point, point.clone()) : point);
                }
                return edge;
            });
            const sides = new Float32Array(4 * (3 + 6 * (pieces - 1)) * 3);
            let offset = 0;
            const put = (point) => {
                sides[offset++] = point.x; sides[offset++] = point.y; sides[offset++] = point.z;
            };
            for (let face = 0; face < 4; face++) {
                const a = edges[face], b = edges[(face + 1) % 4];
                put(a[0]); put(a[1]); put(b[1]);
                for (let piece = 1; piece < pieces; piece++) {
                    put(a[piece]); put(a[piece + 1]); put(b[piece + 1]);
                    put(a[piece]); put(b[piece + 1]); put(b[piece]);
                }
            }
            if (this.sidesMesh && this.sidesMesh.geometry.getAttribute("position").array.length !== sides.length) {
                // The number of pieces changed, so the buffers must be made again.
                const geometry = this.sidesMesh.geometry;
                geometry.dispose();
                geometry.setAttribute("position", new BufferAttribute(sides, 3));
                geometry.setAttribute("color", new BufferAttribute(new Float32Array(sides.length), 3));
                geometry.computeBoundingSphere();
            } else if (!this.sidesMesh) {
                const geometry = new BufferGeometry();
                geometry.setAttribute("position", new BufferAttribute(sides, 3));
                geometry.setAttribute("color", new BufferAttribute(new Float32Array(sides.length), 3));
                this.sidesMaterial = new MeshBasicMaterial({
                    vertexColors: true,
                    side: DoubleSide,
                    transparent: true,
                    opacity: this.frustumSidesPercent / 100,
                    depthWrite: false,
                });
                this.sidesMesh = new Mesh(geometry, this.sidesMaterial);
                this.sidesMesh.layers.mask = this.group.layers.mask;
                this.group.add(this.sidesMesh);
                Globals.flatEarthPrepareObject?.(this.sidesMesh);
            } else {
                const position = this.sidesMesh.geometry.getAttribute("position");
                position.array.set(sides);
                position.needsUpdate = true;
                this.sidesMesh.geometry.computeBoundingSphere();
            }
            this.updateSidesColors(color);
            this.sidesMaterial.opacity = this.frustumSidesPercent / 100;
            this.sidesMesh.visible = true;
        } else if (this.sidesMesh) {
            this.sidesMesh.visible = false;
        }
        this.propagateLayerMask();
        this.lastFOV = this.camera.fov;



    }

    get updateOnCameraInput() {
        // The projected video is a separate scene object and can stay visible
        // even when the frustum's own group is hidden.
        return this.visible || this.showVideoOnGround;
    }

    update(f) {

        const fov = this.camera.fov

        assert(fov !== undefined,"FOV is undefined for camera controlled by "+this.id)
        assert(!isNaN(fov),"FOV is NaN for "+this.id)

        // if we have a target track, then we can use that to set the radius (distance to the end of the frustum)
        if (this.in.targetTrack !== undefined) {
            const targetPos = this.in.targetTrack.p(f)
            this.radius = targetPos.clone().sub(this.camera.position).length()
        } else if (this.frustumDistanceNode) {
            // keep it clear of zero: rebuild() draws the far rectangle at radius - 2
            this.radius = Math.max(3, this.frustumDistanceNode.getValueFrame(f));
        }

      //  this.label.changePosition(this.camera.position)

        // const A = this.camera.position;
        // let B;
        // if (NodeMan.exists("TerrainModel")) {
        //     let terrainNode = NodeMan.get("TerrainModel")
        //     B = terrainNode.getPointBelow(A)
        // } else {
        //     B = pointOnSphereBelow(A);
        // }
     //   this.measureAltitude.changeAB(A,B)

        this.group.position.copy(this.camera.position)
        this.group.quaternion.copy(this.camera.quaternion)
        this.group.updateMatrix();
        this.group.updateMatrixWorld();
    //    if (this.lastFOV !== this.camera.fov || this.lastAspect !== this.camera.aspect || (this.in.targetTrack !== undefined)) {
            this.lastAspect = this.camera.aspect;
            this.lastFOV = this.camera.fov;
            this.rebuild();
    //    }
        this.updateDistanceLabel();

        this.updateVideoQuad(f);
        this.updateGroundVideoOverlay(f, this.groundWorldCorners);
    }
}


export class CNodeDisplayGroundMovement extends CNode3DGroup {
    constructor(v) {
        const cameraNode = NodeMan.get(v.camera ?? "lookCamera")
        if (v.id === undefined) {
            v.id = cameraNode.id+"_Frustum";
        }

        v.color ??= "white";
        v.layers ??= LAYER.MASK_LOOKRENDER;

        super(v);
        this.cameraNode = cameraNode;
        this.camera = this.cameraNode.camera;

        this.p1 = new Vector3(0, 0, 0);
        this.p2 = new Vector3(0, 0, 0);

        this.rebuild();



    }

    update(f) {
        this.rebuild();

    }


    rebuild() {

        this.p1.copy(this.p2);
        let center = null
        if (NodeMan.exists("TerrainModel")) {
            let terrainNode = NodeMan.get("TerrainModel")
            center = terrainCollideCameraRelative(terrainNode, this.camera, new Vector3(0, 0, -1000));
        }
        if (center === null) {
            // if we don't have a terrain model, then we can use the globe
            center = sphereCollideCameraRelative(new Sphere(earthCenterECEF(), Globals.equatorRadius), this.camera, new Vector3(0, 0, -1000));
        }
        if (center === null) {
//            console.warn("CNodeDisplayGroundMovement: No ground found for camera at "+this.camera.position);
            removeDebugArrow(this.id+"_Arrow");
            return;
        }
        const localUp = getLocalUpVector(center);
        center.add(localUp); // add a little bit to the center to avoid z-fighting with the ground


        this.p2.copy(center);

        let dir = this.p2.clone().sub(this.p1);
        const length = this.p1.distanceTo(this.p2) * 30;

        if (length >0.1) {
            // export function DebugArrow(name, direction, origin, _length = 100, color="#FFFFFF", visible=true, parent, _headLength=20, layerMask=LAYER.MASK_HELPERS) {
            DebugArrow(this.id + "_Arrow", dir, this.p2, length, '#FFFF00', true, this.container, 10, LAYER.MASK_LOOKRENDER);
        }

    }
}



function terrainCollideCameraRelative(terrain, camera, localPos) {
    const pos = camera.localToWorld(localPos);
    const rayCaster = new Raycaster(camera.position, pos.sub(camera.position).normalize());
    rayCaster.layers.mask  |= LAYER.MASK_MAIN | LAYER.MASK_LOOK;
    const ground = terrain.getClosestIntersect(rayCaster);
    if (ground !== null) {
        return ground.point;
    }
    return null;
}

function sphereCollideCameraRelative(sphere, camera, localPos) {
    const pos = camera.localToWorld(localPos);
    const ray = new Ray(camera.position, pos.sub(camera.position).normalize());
    const sphereCollision = new Vector3();
    if (intersectSphere2(ray, sphere, sphereCollision))
        return sphereCollision;
    return null;

}

