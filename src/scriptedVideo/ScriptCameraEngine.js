// ScriptCameraEngine.js — camera pose computation for the Scripted Video system.
//
// Generic over the command registry (ScriptCommands.js): prepareEvents() walks the
// parsed events once to capture per-beat params and start/end poses (per-camera
// continuity), and computeCamera() samples the active beat's pose at any scripted
// time t. Per-command behaviour lives in the registry's prepare/sample hooks.

import {Vector3} from "three";
import {NodeMan} from "../Globals";
import {getLocalUpVector, getLocalNorthVector, getLocalEastVector} from "../SphericalMath";
import {LLAToECEF} from "../LLA-ECEF-ENU";
import {COMMANDS, VIEW_MAP} from "./ScriptCommands";
import {phonePose} from "./ScriptPhoneFrame";

// Friendly target aliases → the node ids most sitches use. Lets a script read
// "zoom object" / "from object 180" / "flyto witness" instead of hard-coding the
// synthetic node names. Resolution still falls through to the real id, so an
// explicit "traverseObject" keeps working.
const TARGET_ALIASES = {
    object: "traverseObject",
    target: "traverseObject",
    witness: "cameraObject",
    camera: "cameraObject",
    observer: "cameraObject",
};

// The names a target may go by, friendly alias first — so "object" is also
// "traverseObject". Anything that MEASURES a target (the cinematic check's bounds lookup)
// must go through the same table targetPos does, or it measures a different node from the
// one the camera is pointed at: no node is literally called "object", so a lookup by the
// bare name falls through to a nominal size.
export function targetNames(target) {
    const alias = target && TARGET_ALIASES[target.toLowerCase()];
    return alias ? [alias, target] : [target];
}

// Resolve a target name to an ECEF Vector3 at fractional sitch-frame sf.
// <target> is a track short-name (e.g. OE-LNC, resolved to node "Track_OE-LNC"),
// a friendly alias (object/witness), a node id, or a "lat,lon,alt" triple.
// Returns null if it can't be resolved.
export function targetPos(target, sf) {
    if (!target) return null;

    // "lat,lon,alt" literal
    if (target.includes(",")) {
        const p = target.split(",").map(parseFloat);
        if (p.length >= 2 && !isNaN(p[0]) && !isNaN(p[1])) {
            return LLAToECEF(p[0], p[1], isNaN(p[2]) ? 0 : p[2]);
        }
    }

    // try a few node-id conventions (alias first, so "object" → "traverseObject")
    const alias = TARGET_ALIASES[target.toLowerCase()];
    const candidates = ["Track_" + target, target, target + "_ob"];
    if (alias) candidates.unshift(alias);
    for (const id of candidates) {
        let node = NodeMan.get(id, false);
        if (!node) continue;
        // A 3D OBJECT's p(f) returns its CURRENT rendered position, not a frame
        // sample — useless for velocity (the `follow` cam) or for sampling a frame
        // other than the current one. Find the track actually driving it and sample
        // that, which IS frame-accurate: a createWalker object carries its track id,
        // and anything else positioned by a track has a controller holding it.
        if (node._walkerTrackID) {
            const track = NodeMan.get(node._walkerTrackID, false);
            if (track) node = track;
        } else if (node.inputs) {
            for (const k in node.inputs) {
                const c = node.inputs[k];
                if (c && c.isController && c.in && c.in.sourceTrack) { node = c.in.sourceTrack; break; }
            }
        }
        try {
            if (typeof node.p === "function") {
                const v = node.p(sf);
                if (v) return v.clone ? v.clone() : v;
            }
            if (typeof node.getValueFrame === "function") {
                const v = node.getValueFrame(sf);
                if (v && v.position) return v.position.clone();
            }
        } catch (e) { /* try next */ }
    }
    return null;
}

// the live pose of a camera node, or null
export function poseFromCamNode(camId) {
    const camNode = NodeMan.get(camId, false);
    if (!camNode || !camNode.camera) return null;
    const cam = camNode.camera;
    const fwd = new Vector3();
    cam.getWorldDirection(fwd);
    return {
        position: cam.position.clone(),
        up: cam.up.clone(),
        lookTarget: cam.position.clone().addScaledVector(fwd, 1000),
        fov: cam.fov,
    };
}

// a pose at `position` looking at `lookTarget`, up = local ellipsoid normal
export function makePose(position, lookTarget, fov) {
    return {position: position.clone(), up: getLocalUpVector(position), lookTarget: lookTarget.clone(), fov};
}

// A registered overlay can be addressed directly. Its height in the local
// frame determines the vertical span of the first top-down shot.
export function mapFrame(id) {
    const node = NodeMan.get(id, false);
    if (!node?.overlayMaterial || !node.getCornerLLAs) return null;
    const altitude = (node.altitude || 0) * .3048;
    const corners = node.getCornerLLAs().map(p => LLAToECEF(p.lat, p.lon, altitude));
    const center = LLAToECEF((node.north + node.south) / 2, (node.east + node.west) / 2, altitude);
    return {center, altitude, height:corners[0].distanceTo(corners[3])};
}

export function applyPoseToCam(camNode, pose) {
    const cam = camNode.camera;
    cam.position.copy(pose.position);
    cam.up.copy(pose.up);
    cam.lookAt(pose.lookTarget);
    if (pose.fov) { cam.fov = pose.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrix();
    cam.updateMatrixWorld(true);
}

// Walk the beats once, in script order, computing each beat's captured params and
// start/end poses (per-camera continuity). Must be called after parse and before
// preview/render so the cameras' "current" pose is the start point.
// sitFrameAt maps scripted seconds → fractional sitch frame.
export function prepareEvents(events, defaultView, sitFrameAt) {
    const camPose = {};   // camId -> running pose
    let activeView = defaultView;
    const lastBeat = {};  // camId -> the beat immediately before, for cut detection

    for (const e of events) {
        if (e.type === "view") { activeView = e.view; continue; }
        const def = COMMANDS[e.type];
        if (!def || !def.cameraBeat) continue;

        // preset / custom-layout views have no scripted camera of their own —
        // beats elapsing there keep advancing the main camera for continuity
        const camId = (VIEW_MAP[activeView] && VIEW_MAP[activeView].camId) || "mainCamera";
        // the pane it is drawn into, so a measurement can know the frame's real aspect
        e.viewId = (VIEW_MAP[activeView] && VIEW_MAP[activeView].viewId) || "mainView";
        // Does this beat follow a CUT? A zero-duration beat is a snap to a new pose, and
        // the first beat has nothing before it. Commands that normally EASE OUT of the
        // previous pose (ride, follow) must not do so across a cut: there is nothing to
        // ease from, so they swing the camera round hunting their subject — measured at
        // 88-117 deg/s at the start of shots whose motion is otherwise calm.
        // Tracked PER CAMERA, since each camera has its own pose continuity: a snap on
        // the look camera says nothing about whether the main camera just cut.
        const prev = lastBeat[camId];
        e.afterCut = (prev === undefined) || !(prev.dur > 0);
        lastBeat[camId] = e;  // the IMMEDIATELY preceding beat, snaps included — tracking
                              // only time-consuming ones hides the snap that marks the cut
        if (!camPose[camId]) camPose[camId] = poseFromCamNode(camId);
        const startPose = camPose[camId] || makePose(new Vector3(0, 0, 1), new Vector3(), 30);
        e.camId = camId;
        e.startPose = startPose;
        if (e.type === "phoneCamera") {
            e._person = events.find(p => p.type === "person" && p.target === e.target &&
                p.start <= e.start + 1e-8 && p.start + p.dur >= e.start + e.dur - 1e-8);
        }

        const endPose = def.prepare(e, {
            startPose,
            sfStart: sitFrameAt(e.start),
            sfEnd: sitFrameAt(e.start + e.dur),
            targetPos, makePose,
            localUp: getLocalUpVector,
            localNorth: getLocalNorthVector,
            localEast: getLocalEastVector,
            mapFrame,
            phonePose:(event,u) => phonePose(event,u,e.start+e.dur),
            livePose: poseFromCamNode,   // live pose of another camera (flyto look)
        });

        e.endPose = {position: endPose.position.clone(), up: endPose.up.clone(),
            lookTarget: endPose.lookTarget.clone(), fov: endPose.fov};
        if (endPose.mapView) e.endPose.mapView = endPose.mapView;
        if (endPose.phoneView) e.endPose.phoneView = endPose.phoneView;
        camPose[camId] = e.endPose;
    }
}

// Compute {camId, pose} at scripted time t. Returns null if no camera beats.
export function computeCamera(beats, t, sitFrameAt) {
    if (beats.length === 0) return null;

    if (t < beats[0].start) return {camId: beats[0].camId, pose: beats[0].startPose};

    // among camera beats active at t, the latest-starting one takes control
    // (so a concurrent "&" camera move overrides the one it overlaps)
    let beat = null;
    for (const b of beats) {
        if (t >= b.start && t < b.start + b.dur) {
            if (!beat || b.start >= beat.start) beat = b;
        }
    }
    if (!beat) {
        // between/after beats: hold the most recent beat that has started
        let last = beats[0];
        for (const b of beats) if (b.start <= t && b.start >= last.start) last = b;
        return {camId: last.camId, pose: last.endPose};
    }

    if (beat.invalid) return {camId: beat.camId, pose: beat.startPose};

    const command = COMMANDS[beat.type];
    const pose = command.sample(beat, {
        sp: beat.startPose,
        sf: sitFrameAt(t),
        localT: beat.dur > 0 ? (t - beat.start) / beat.dur : 1,
        targetPos, makePose,
        localUp: getLocalUpVector,
        localNorth: getLocalNorthVector, localEast: getLocalEastVector,
        phonePose:(event,u) => phonePose(event,u,t),
    });
    return {camId: beat.camId, pose, centeredTarget: command.centeredTarget?.(beat)};
}
