import {Box3, Vector3} from "three";
import {LineSegments2} from "three/addons/lines/LineSegments2.js";
import {LineSegmentsGeometry} from "three/addons/lines/LineSegmentsGeometry.js";
import {GlobalScene} from "../LocalFrame";
import {MASK_MAIN} from "../LayerMasks";
import {SceneLineMaterial} from "../SceneLineMaterial";
import {NodeMan, setRenderOne} from "../Globals";
import {par} from "../par";
import {getLocalUpVector} from "../SphericalMath";

function line({xyz, source}, color, width, order) {
    const first = source.findIndex(v => v > 0);
    if (first < 0) return;
    // Subtract an ECEF origin in double precision before packing for the GPU.
    const origin = new Vector3().fromArray(xyz, 3 * first);
    const positions = [];
    const start = new Vector3(), end = new Vector3();
    // Limit path geometry on long timelines. Keep both ends of each
    // contiguous interval, even when it consists of a single point.
    for (let i = first; i < source.length; i++) {
        if (source[i] <= 0) continue;
        let last = i;
        while (source[last + 1] === source[i]) last++;
        const step = Math.ceil((last - i + 1) / 4000);
        start.fromArray(xyz, i * 3).sub(origin);
        let drawn = false;
        do {
            i = Math.min(i + step, last);
            end.fromArray(xyz, i * 3).sub(origin);
            if (!start.equals(end) || (!drawn && i === last)) {
                positions.push(start.x, start.y, start.z, end.x, end.y, end.z);
                drawn = true;
                start.copy(end);
            }
        } while (i < last);
    }
    const geometry = new LineSegmentsGeometry().setPositions(positions);
    const material = new SceneLineMaterial({color, linewidth: width, depthTest: false});
    const mesh = new LineSegments2(geometry, material);
    mesh.position.copy(origin);
    mesh.layers.mask = MASK_MAIN;
    mesh.renderOrder = order;
    GlobalScene.add(mesh);
    return mesh;
}

// The round caps on a zero-length segment make a fixed pixel-size dot.
// Follow playback at scene render time, independent of the panel refresh rate.
class FrameMarker extends LineSegments2 {
    constructor(side, color, width, order) {
        super(new LineSegmentsGeometry().setPositions(new Float32Array(6)),
            new SceneLineMaterial({color, linewidth: width, depthTest: false}));
        this.track = side;
        this.layers.mask = MASK_MAIN;
        this.renderOrder = order;
        GlobalScene.add(this);
    }

    updateMatrixWorld(force) {
        const frame = Math.round(par.frame);
        this.visible = this.track.source[frame] > 0;
        if (this.visible) this.position.fromArray(this.track.xyz, frame * 3);
        super.updateMatrixWorld(force);
    }
}

// Temporary main-view highlights leave saved track colors, visibility and
// line widths alone. Draw B inside A so coincident paths remain legible.
export function highlightTracks({a, b}) {
    const lines = [
        line(a, 0x00eaff, 9, 110), line(b, 0xffab36, 3, 111),
        new FrameMarker(a, 0x00eaff, 19, 112), new FrameMarker(b, 0xffab36, 11, 113),
    ].filter(Boolean);
    setRenderOne(true);
    return () => {
        for (const mesh of lines) {
            mesh.removeFromParent();
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
        setRenderOne(true);
    };
}

export function comparisonCamera() {
    const view = NodeMan.get("mainView", false);
    const camera = view?.cameraNode?.camera;
    if (!camera?.isPerspectiveCamera) return null;
    const controls = view.controls;
    const original = {
        position: camera.position.clone(), up: camera.up.clone(), rotation: camera.quaternion.clone(),
        target: controls?.target?.clone(), terrain: controls?.targetIsTerrain,
    };
    return {
        restore() {
            camera.position.copy(original.position);
            camera.up.copy(original.up);
            camera.quaternion.copy(original.rotation);
            if (original.target) {
                controls.target.copy(original.target);
                controls.targetIsTerrain = original.terrain;
            }
            camera.updateMatrixWorld();
            setRenderOne(true);
        },
        focus({a, b, runs}, frame) {
            const box = new Box3(), tmp = new Vector3();
            const overview = frame == null;
            if (overview) {
                for (const side of [a, b]) {
                    for (let i = 0; i < side.source.length; i++) {
                        if (side.source[i] > 0) box.expandByPoint(tmp.fromArray(side.xyz, i * 3));
                    }
                }
            } else {
                for (const side of [a, b]) box.expandByPoint(tmp.fromArray(side.xyz, frame * 3));
            }
            const center = box.getCenter(new Vector3());
            const up = getLocalUpVector(center);
            const start = overview ? runs[0].start : frame;
            const end = overview ? runs.at(-1).end : frame;
            const along = new Vector3().fromArray(a.xyz, end * 3).sub(tmp.fromArray(b.xyz, start * 3));
            const side = along.clone().cross(up);
            if (side.lengthSq() < 1e-8) side.crossVectors(camera.position.clone().sub(center), up);
            if (side.lengthSq() < 1e-8) side.crossVectors(new Vector3(0, 0, 1), up);
            if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
            const direction = side.normalize().addScaledVector(up, overview ? 0.85 : 0.12).normalize();
            const tan = Math.tan(camera.getEffectiveFOV() * Math.PI / 360);
            const right = up.clone().cross(direction).normalize();
            const top = direction.clone().cross(right);
            let distance = 15;
            for (const track of [a, b]) {
                for (let i = overview ? 0 : frame; i <= (overview ? track.source.length - 1 : frame); i++) {
                    if (track.source[i] <= 0) continue;
                    tmp.fromArray(track.xyz, 3 * i).sub(center);
                    const half = Math.max(Math.abs(tmp.dot(right)) / camera.aspect, Math.abs(tmp.dot(top)));
                    distance = Math.max(distance, tmp.dot(direction) + Math.max(camera.near * 2, 1.2 * half / tan));
                }
            }
            camera.position.copy(center).addScaledVector(direction, distance);
            camera.up.copy(up);
            camera.lookAt(center);
            camera.updateMatrixWorld();
            if (controls?.target) {
                controls.target.copy(center);
                controls.targetIsTerrain = false;
            }
            setRenderOne(true);
        },
    };
}
