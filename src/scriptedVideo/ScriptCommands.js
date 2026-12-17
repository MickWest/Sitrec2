// ScriptCommands.js — the Scripted Video command registry.
//
// Every script command is ONE entry here. The JS API function for each command
// is generated from its entry by ScriptJSRunner.js, the DSL-flavored sugar lines
// are rewritten against it by ScriptSugar.js, and the timeline/editor derive
// labels, colors and wheel-editable argument roles from it — adding a new
// command means adding one entry here, nothing else. Hooks:
//
//   args              positional argument spec, drives validation + the API:
//                     {name, type: "string"|"number", required?, default?,
//                      field?  event field to store into (default = name),
//                      role?   wheel-edit span key ("dur"|"dist"|"deg"|"fov")}
//   finish(e, error)  optional per-command validation/normalisation of the
//                     built event; return the (possibly replaced) partial
//                     event, or null after calling error(msg).
//   prepare(e, ctx)   capture per-beat params + compute the END pose (camera beats).
//                     ctx = {startPose, sfStart, sfEnd, targetPos, makePose}.
//                     Set e.invalid = true (and return startPose) if the target
//                     can't be resolved.
//   sample(e, ctx)    pose at a fraction localT through the beat (camera beats).
//                     ctx = {sp (startPose), sf, localT, targetPos, makePose}.
//   centeredTarget(e) optional target shared by camera position and aim.
//                     Smooth these moves relative to the moving target.

import {clamp, lerp, radians, smooth} from "./ScriptMath";
import {imageCommand, mapCommands} from "./ScriptMapCommands";
import {personCommands} from "./ScriptPersonCommands";

// The settled third-person follow pose for the `follow` command at frame sf:
// camera <distance> behind the target's heading and <height> up, looking just
// ahead of it. The heading is sampled over a wide frame baseline (smooth around
// corners) and falls back to the beat's overall direction when the target is
// momentarily/finally stopped — so it is NEVER vertical (which would put the
// camera underground).
function followPose(e, sf, fov, targetPos, makePose, localUp) {
    const o = targetPos(e.target, sf);
    if (!o) return null;
    const up = localUp(o);
    const BASE = 12;   // frames each side — wide enough to glide through waypoint corners
    const a = targetPos(e.target, sf + BASE), b = targetPos(e.target, sf - BASE);
    let head = (a && b) ? a.clone().sub(b) : e._follow.fallbackDir.clone();
    head.addScaledVector(up, -head.dot(up));   // flatten to the local horizontal
    if (head.lengthSq() < 1e-6) head = e._follow.fallbackDir.clone();
    head.normalize();
    const camPos = o.clone().addScaledVector(head, -e.distance).addScaledVector(up, e.height);
    // LEAD ROOM: aim a little ahead of the subject, so the shot shows where it is going
    // rather than pinning it dead centre. Measured as a fraction of the FRAME, not of the
    // follow distance — leading by 0.4 x distance is a gentle offset through a wide lens
    // and throws the subject clean out of shot through a long one (60 m behind a
    // helicopter at 12 degrees put it 1.15 frame-heights below centre, i.e. off the bottom
    // edge). Offsetting the aim point by 2*tan(fov/2)*distance*LEAD displaces the subject
    // by exactly LEAD of a frame height whatever the lens or the range.
    const LEAD = 0.15;
    const toTarget = o.clone().sub(camPos).length();
    const lead = 2 * Math.tan(radians(fov) / 2) * toTarget * LEAD;
    const lookAt = o.clone().addScaledVector(head, lead);
    return makePose(camPos, lookAt, fov);
}

// The settled ride pose for the `ride` command at frame sf: camera ON the
// moving target (height m up, back m behind its heading), looking at lookAt
// (another target / "lat,lon,alt") or, with no lookAt, ahead along the motion.
// Heading is sampled over a wide frame baseline like followPose, with the same
// stopped-target fallback, so the "ahead" aim never degenerates.
function ridePose(e, sf, fov, targetPos, makePose, localUp) {
    const o = targetPos(e.target, sf);
    if (!o) return null;
    const up = localUp(o);
    const BASE = 12;
    const a = targetPos(e.target, sf + BASE), b = targetPos(e.target, sf - BASE);
    let head = (a && b) ? a.clone().sub(b) : e._ride.fallbackDir.clone();
    head.addScaledVector(up, -head.dot(up));
    if (head.lengthSq() < 1e-6) head = e._ride.fallbackDir.clone();
    head.normalize();
    const camPos = o.clone().addScaledVector(up, e.height).addScaledVector(head, -(e.back || 0));
    const lookP = e.lookAt ? targetPos(e.lookAt, sf) : null;
    const lookAt = lookP || camPos.clone().addScaledVector(head, 500);
    return makePose(camPos, lookAt, fov);
}

// map a friendly view name to {viewId, camId}
// "video" is the witness-video panel (a 2D view, no scripted camera) — camera
// beats that elapse while it's active still advance the unseen main camera so
// the pose is continuous when the script cuts back.
export const VIEW_MAP = {
    main: {viewId: "mainView", camId: "mainCamera"},
    mainview: {viewId: "mainView", camId: "mainCamera"},
    look: {viewId: "lookView", camId: "lookCamera"},
    lookview: {viewId: "lookView", camId: "lookCamera"},
    video: {viewId: "video", camId: "mainCamera"},
    video2: {viewId: "video2", camId: "mainCamera"},
};

// Normalize the `view` command's argument. Accepts:
//   a single view name   view("main")              → {view: "main"}
//   a view-preset name   view("ThreeWide")         → {preset: "ThreeWide"}  (from CustomManager.viewPresets)
//   an explicit layout   view({main: [0,0,.5,1], video: [.5,0,.5,1]})
//                                                  → {layoutSpec: {mainView: {left,top,width,height}, ...}}
// rects are [left, top, width, height] as fractions of the output frame.
function finishViewCommand(e, error, ctx) {
    const presets = (ctx && ctx.viewPresets) || {};
    const dur = e.dur || 0;
    const v = e.name;
    if (typeof v === "string") {
        const name = v.toLowerCase();
        if (VIEW_MAP[name]) return {view: name, dur};
        const presetKey = Object.keys(presets).find((k) => k.toLowerCase() === name);
        if (presetKey) return {view: presetKey, preset: presetKey, dur};
        return error(`unknown view or preset "${v}"`);
    }
    if (v && typeof v === "object" && !Array.isArray(v)) {
        const layout = {};
        for (const [key, rect] of Object.entries(v)) {
            const id = VIEW_MAP[key.toLowerCase()] ? VIEW_MAP[key.toLowerCase()].viewId : key;
            if (!Array.isArray(rect) || rect.length !== 4 || rect.some((n) => typeof n !== "number" || !isFinite(n))) {
                return error(`view layout "${key}" needs [left, top, width, height] (fractions of the frame)`);
            }
            layout[id] = {left: rect[0], top: rect[1], width: rect[2], height: rect[3]};
        }
        if (!Object.keys(layout).length) return error("view layout object is empty");
        return {view: null, layoutSpec: layout, dur};
    }
    return error(`"view" takes a view name, a preset name, or a {view: [l,t,w,h]} object`);
}

// Resolve a `view` event to a concrete layout {viewId: {left,top,width,height}}
// (fractions of the output frame), or null if it can't be resolved (e.g. the
// preset no longer exists). `presets` = CustomManager.viewPresets (or undefined).
// Only preset entries explicitly visible:true place a view — rect-only entries
// (which the preset system uses to position without showing) are skipped.
export function layoutForViewEvent(e, presets) {
    if (!e) return null;
    if (e.layoutSpec) return e.layoutSpec;
    if (e.preset) {
        const p = (presets || {})[e.preset];
        if (!p) return null;
        const layout = {};
        for (const [vid, r] of Object.entries(p)) {
            if (vid === "keypress") continue;
            if (r && r.visible === true && r.left !== undefined) {
                layout[vid] = {left: r.left, top: r.top, width: r.width, height: r.height};
            }
        }
        return layout;
    }
    if (e.view && VIEW_MAP[e.view]) {
        return {[VIEW_MAP[e.view].viewId]: {left: 0, top: 0, width: 1, height: 1}};
    }
    return null;
}

export const COMMANDS = {
    ...mapCommands,
    image:imageCommand,
    ...personCommands,

    view: {
        cameraBeat: false,
        color: "#888888",
        label: (e) => "view " + (e.preset || e.view || "custom"),
        // no arg type on `name`: the value may be a name string OR a layout
        // object — finishViewCommand does all the validation. An optional
        // <secs> makes the cut an animated layout transition (rects tween from
        // the previous layout; the event occupies that time on the spine).
        args: [
            {name: "name", required: true},
            {name: "secs", type: "number", default: 0, field: "dur", role: "dur"},
        ],
        finish: finishViewCommand,
    },

    // Declare which slice of WORLD time a shot covers. Attach it to a shot with `&`:
    //
    //     track UFO 4
    //     & world 23:04:39..23:04:49        # 10 s of world in 4 s of screen
    //     & world 23:04:44                  # ...or freeze on one instant
    //
    // Screen duration (the shot's own secs) and world window are independent, which is
    // what gives dwell, slow motion, freeze and replay. Endpoints may be seconds into the
    // sitch, "f<frame>", a wall clock, or an absolute instant — see parseSourceTime.
    // Every shot needs one: there is deliberately no implicit default, so nothing about
    // one shot's timing can be derived from, and silently perturbed by, another's.
    world: {
        cameraBeat: false,
        color: "#3d9970",
        label: (e) => (e.from === e.to) ? `hold ${e.from}` : `world ${e.from}..${e.to}`,
        args: [
            {name: "range", type: "string", required: true, field: "from"},
            {name: "to", type: "string", field: "to"},
        ],
        finish(e, error) {
            // one-token form: "A..B" (the tokenizer keeps it whole, dots and colons and all)
            if ((e.to === null || e.to === undefined) && typeof e.from === "string"
                && e.from.includes("..")) {
                const parts = e.from.split("..");
                if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
                    return error(`world — bad range "${e.from}", expected from..to`);
                }
                e.from = parts[0].trim();
                e.to = parts[1].trim();
            }
            // `world A` with no end freezes the world at A for the shot's duration
            if (e.to === null || e.to === undefined) e.to = e.from;
            e.dur = 0;              // a marker on the shot, it consumes no time itself
            return e;
        },
        overflowHint: "use `world from..to`, `world from to`, or `world at` to freeze",
    },

    // An explicit CUT: the next shot starts on its own pose instead of easing out of the
    // previous one.
    //
    //     zoom Huey 4 150       # establish the aircraft from outside...
    //     cut
    //     ride Huey 6 UFO 2 6   # ...then cut to the crew's view
    //
    // `ride` and `follow` ease out of the pose they inherit, which is what makes a
    // continuous move glide; across an edit there is nothing to ease from, so the camera
    // swings round hunting its subject (measured at ~100 deg/s here) and the shot opens on
    // a smear. `from X 0` already implies a cut because it snaps somewhere new, but a POV
    // shot has no `from` to write — its pose belongs to the ride. This is how to say it.
    //
    // It occupies no time and moves nothing itself: the next beat supplies the new pose.
    cut: {
        cameraBeat: true,
        color: "#666666",
        label: () => "cut",
        args: [],
        finish(e) { e.dur = 0; return e; },     // occupies no time on the spine
        prepare(e, {startPose}) { return startPose; },
        sample(e, {sp}) { return sp; },
    },

    // Declare what a shot is FOR, so the cinematic check knows what to hold it to.
    // Attach it to a shot with `&`, the same way `world` attaches:
    //
    //     zoom UFO 3
    //     & intent feature                  # we have come to LOOK at it: 30-50% of frame
    //     orbit site 8
    //     & intent establish                # showing where we are: small is fine
    //
    // Without one the intent is inferred from the move, which cannot tell a push-in from
    // a subject flying towards a locked-off camera. Saying so is always better.
    intent: {
        cameraBeat: false,
        color: "#8c7ae6",
        label: (e) => "intent " + e.intent,
        args: [{name: "intent", type: "string", required: true}],
        finish(e, error) {
            const v = String(e.intent || "").toLowerCase();
            if (v !== "establish" && v !== "feature") {
                return error(`intent — "${e.intent}" is not one of establish, feature`);
            }
            e.intent = v;
            e.dur = 0;              // a marker on the shot, it consumes no time itself
            return e;
        },
    },

    text: {
        cameraBeat: false,
        color: "#d05a8c",
        label: (e) => '"' + (e.text || "") + '"',
        args: [
            {name: "caption", type: "string", default: "", field: "text"},
            {name: "secs", type: "number", default: 3, field: "dur", role: "dur"},
        ],
        overflowHint: "multi-word captions need quotes",
    },

    zoom: {
        cameraBeat: true,
        centeredTarget: e => e.target,
        color: "#3a7bd5",
        args: [
            {name: "target", type: "string", required: true, assumeLast: true},
            {name: "secs", type: "number", default: 5, field: "dur", role: "dur"},
            {name: "dist", type: "number", default: null, field: "endDist", role: "dist"},
        ],
        prepare(e, {startPose, sfStart, sfEnd, targetPos, makePose}) {
            const objStart = targetPos(e.target, sfStart);
            if (!objStart) { e.invalid = true; return startPose; }
            const offset = startPose.position.clone().sub(objStart);
            const d0 = offset.length() || 1;
            const dir0 = offset.clone().multiplyScalar(1 / d0);
            const dEnd = (e.endDist != null && e.endDist > 0)
                ? e.endDist : clamp(d0 * 0.05, 150, 700);
            e._zoom = {dir0, d0, dEnd};
            const objEnd = targetPos(e.target, sfEnd) || objStart;
            return makePose(objEnd.clone().addScaledVector(dir0, dEnd), objEnd, startPose.fov);
        },
        sample(e, {sp, sf, localT, targetPos, makePose}) {
            const obj = targetPos(e.target, sf) || sp.lookTarget;
            // Close the distance GEOMETRICALLY, not linearly. Apparent size goes as 1/d, so
            // a linear approach accelerates the framing wildly as it arrives: closing
            // 7.7 km to 200 m linearly spends most of the shot barely changing the picture
            // and then blows the subject up at 6.6x a second in the last half-second —
            // measurably a snap zoom, and it looks like one. Interpolating the LOG of the
            // distance makes the subject grow at a constant proportional rate, which is
            // what a zoom lens does and what the eye reads as an even push-in.
            const {d0, dEnd} = e._zoom;
            const d = d0 * Math.pow(dEnd / d0, smooth(localT));
            return makePose(obj.clone().addScaledVector(e._zoom.dir0, d), obj, sp.fov);
        },
    },

    orbit: {
        cameraBeat: true,
        centeredTarget: e => e.target,
        color: "#5db04a",
        // An optional <rise> climbs the camera by that many metres (local vertical)
        // over the course of the orbit — a helical "fly up and around" in one beat
        // (so you never need a concurrent rise, which would fight for the camera).
        args: [
            {name: "target", type: "string", required: true, assumeLast: true},
            {name: "secs", type: "number", default: 8, field: "dur", role: "dur"},
            {name: "degrees", type: "number", default: 90, role: "deg"},
            {name: "rise", type: "number", default: 0, role: "dist"},
        ],
        prepare(e, {startPose, sfStart, sfEnd, targetPos, makePose, localUp}) {
            const objStart = targetPos(e.target, sfStart);
            if (!objStart) { e.invalid = true; return startPose; }
            const offset0 = startPose.position.clone().sub(objStart);
            const axis = localUp(objStart);
            e._orbit = {offset0, axis};
            const objEnd = targetPos(e.target, sfEnd) || objStart;
            const offEnd = offset0.clone().applyAxisAngle(axis, radians(e.degrees))
                .addScaledVector(axis, e.rise || 0);
            return makePose(objEnd.clone().add(offEnd), objEnd, startPose.fov);
        },
        sample(e, {sp, sf, localT, targetPos, makePose}) {
            const obj = targetPos(e.target, sf) || sp.lookTarget;
            const off = e._orbit.offset0.clone().applyAxisAngle(e._orbit.axis, radians(e.degrees) * localT)
                .addScaledVector(e._orbit.axis, (e.rise || 0) * localT);
            return makePose(obj.clone().add(off), obj, sp.fov);
        },
    },

    // Third-person FOLLOW cam: trail a MOVING target, staying <distance> m behind
    // it along its direction of motion and <height> m up, looking just ahead of it.
    // The camera swings around as the target rounds a corner — "see what they see".
    // It eases out of the previous beat's pose into the follow (no snap-in), and
    // the heading is sampled over many frames + falls back to the beat's overall
    // direction (never vertical) so the camera stays above ground even at the end
    // where the target has stopped. Global path smoothing (the manager) removes
    // any residual jitter, for a drone-like glide.
    follow: {
        cameraBeat: true,
        color: "#2aa0c0",
        args: [
            {name: "target", type: "string", required: true, assumeLast: true},
            {name: "secs", type: "number", default: 6, field: "dur", role: "dur"},
            {name: "distance", type: "number", default: 18, role: "dist"},
            {name: "height", type: "number", default: 6},
        ],
        prepare(e, {startPose, sfStart, sfEnd, targetPos, makePose, localUp, localNorth}) {
            const o0 = targetPos(e.target, sfStart);
            if (!o0) { e.invalid = true; return startPose; }
            const oE = targetPos(e.target, sfEnd) || o0;
            const up = localUp(o0);
            // deterministic fallback heading = the target's overall motion this beat
            // (flattened); last resort = away from the start camera, else local north.
            let fb = oE.clone().sub(o0); fb.addScaledVector(up, -fb.dot(up));
            if (fb.lengthSq() < 1e-6) { fb = o0.clone().sub(startPose.position); fb.addScaledVector(up, -fb.dot(up)); }
            if (fb.lengthSq() < 1e-6) fb = localNorth(o0);
            e._follow = {fallbackDir: fb.normalize()};
            // end pose (the next beat continues from it) = the fully-settled follow pose
            return followPose(e, sfEnd, startPose.fov, targetPos, makePose, localUp);
        },
        sample(e, {sp, sf, localT, targetPos, makePose, localUp}) {
            const ideal = followPose(e, sf, sp.fov, targetPos, makePose, localUp);
            // ease OUT of the previous beat's pose into the follow over the first 35% —
            // but not across a cut, where the previous pose belongs to a different shot
            // and easing from it reads as the camera hunting for its subject
            const blend = e.afterCut ? 1 : smooth(clamp(localT / 0.35, 0, 1));
            return makePose(
                sp.position.clone().lerp(ideal.position, blend),
                sp.lookTarget.clone().lerp(ideal.lookTarget, blend),
                sp.fov);
        },
    },

    // RIDE cam: sit ON a moving target (a car, a walker) <height> m up and
    // <back> m behind its heading, looking at <lookAt> — another target or a
    // "lat,lon,alt" — or straight ahead along the motion when lookAt is omitted.
    // This is the driver-POV shot follow can't do: follow always looks at its
    // own target; ride moves WITH one target while framing a different one
    // (e.g. `ride car 4 sphere3` — drive south, stare west at the objects).
    ride: {
        cameraBeat: true,
        centeredTarget: e => e.lookAt === e.target ? e.target : null,
        color: "#4a90d0",
        label: (e) => "ride " + e.target + (e.lookAt ? " @" + e.lookAt : ""),
        args: [
            {name: "target", type: "string", required: true, assumeLast: true},
            {name: "secs", type: "number", default: 5, field: "dur", role: "dur"},
            {name: "lookAt", type: "string", default: null},
            {name: "height", type: "number", default: 1.6},
            {name: "back", type: "number", default: 0, role: "dist"},
        ],
        prepare(e, {startPose, sfStart, sfEnd, targetPos, makePose, localUp, localNorth}) {
            const o0 = targetPos(e.target, sfStart);
            if (!o0) { e.invalid = true; return startPose; }
            // a SUPPLIED lookAt that doesn't resolve is a typo, not a request to
            // look ahead — mark the beat invalid so the mistake is visible, and
            // say WHICH name failed (the warning would otherwise blame the valid
            // ride target). sample()'s null fallback still covers transient misses.
            if (e.lookAt && !targetPos(e.lookAt, sfStart)) {
                e.invalid = true;
                e.invalidReason = `lookAt "${e.lookAt}" did not resolve`;
                return startPose;
            }
            const oE = targetPos(e.target, sfEnd) || o0;
            const up = localUp(o0);
            // deterministic fallback heading, same recipe as follow's
            let fb = oE.clone().sub(o0); fb.addScaledVector(up, -fb.dot(up));
            if (fb.lengthSq() < 1e-6) { fb = startPose.lookTarget.clone().sub(startPose.position); fb.addScaledVector(up, -fb.dot(up)); }
            if (fb.lengthSq() < 1e-6) fb = localNorth(o0);
            e._ride = {fallbackDir: fb.normalize()};
            return ridePose(e, sfEnd, startPose.fov, targetPos, makePose, localUp);
        },
        sample(e, {sp, sf, localT, targetPos, makePose, localUp}) {
            const ideal = ridePose(e, sf, sp.fov, targetPos, makePose, localUp);
            if (!ideal) return sp;
            // ease OUT of the previous beat's pose over the first 25% — but not across a
            // cut, where the previous pose belongs to a different shot and easing from it
            // reads as the camera hunting for its subject
            const blend = e.afterCut ? 1 : smooth(clamp(localT / 0.25, 0, 1));
            return makePose(
                sp.position.clone().lerp(ideal.position, blend),
                sp.lookTarget.clone().lerp(ideal.lookTarget, blend),
                sp.fov);
        },
    },

    track: {
        cameraBeat: true,
        color: "#c79a30",
        args: [
            {name: "target", type: "string", required: true, assumeLast: true},
            {name: "secs", type: "number", default: 5, field: "dur", role: "dur"},
        ],
        prepare(e, {startPose, sfEnd, targetPos, makePose}) {
            const objEnd = targetPos(e.target, sfEnd);
            if (!objEnd) { e.invalid = true; return startPose; }
            return makePose(startPose.position, objEnd, startPose.fov);
        },
        sample(e, {sp, sf, targetPos, makePose}) {
            const obj = targetPos(e.target, sf) || sp.lookTarget;
            return makePose(sp.position, obj, sp.fov);
        },
    },

    fov: {
        cameraBeat: true,
        color: "#9b59b6",
        label: (e) => "fov " + e.fov,
        args: [
            {name: "degrees", type: "number", required: true, field: "fov", role: "fov"},
            {name: "secs", type: "number", default: 1, field: "dur", role: "dur"},
        ],
        finish(e) {
            e.fov = clamp(e.fov, 1, 120);
            return e;
        },
        // fov keeps the camera's CURRENT up/lookTarget rather than recomputing the
        // up from the position (which a makePose would do) — it's a pure lens change.
        prepare(e, {startPose}) {
            e._fov = {fov0: startPose.fov, fovEnd: e.fov};
            return {position: startPose.position.clone(), up: startPose.up.clone(),
                lookTarget: startPose.lookTarget.clone(), fov: e.fov};
        },
        sample(e, {sp, localT}) {
            return {position: sp.position.clone(), up: sp.up.clone(), lookTarget: sp.lookTarget.clone(),
                fov: lerp(e._fov.fov0, e._fov.fovEnd, smooth(localT))};
        },
    },

    wait: {
        cameraBeat: true,
        color: "#555a66",
        label: () => "wait",
        args: [{name: "secs", type: "number", default: 1, role: "dur", field: "dur"}],
        prepare(e, {startPose}) { return startPose; },
        sample(e, {sp}) { return sp; },
    },

    // Fly the scripted (main) camera to another camera's live pose — the only
    // target so far is "look" (the witness camera). flyto look 0 snaps (use it
    // right after cutting view look → main for a seamless takeover); flyto
    // look 3 swoops back to the witness pose over 3 s. The pose is captured at
    // prepare time (preview/render start).
    flyto: {
        cameraBeat: true,
        color: "#7f5ac0",
        label: (e) => "flyto " + e.target,
        args: [
            {name: "target", type: "string", default: "look"},
            {name: "secs", type: "number", default: 0, field: "dur", role: "dur"},
        ],
        finish(e, error) {
            if (String(e.target).toLowerCase() !== "look") {
                return error(`"flyto" currently supports only the "look" target`);
            }
            e.target = "look";
            return e;
        },
        prepare(e, {startPose, livePose}) {
            const lp = livePose("lookCamera");
            if (!lp) { e.invalid = true; return startPose; }
            e._fly = {to: lp};
            return lp;
        },
        sample(e, {sp, localT, makePose}) {
            const f = smooth(localT);
            const to = e._fly.to;
            return makePose(
                sp.position.clone().lerp(to.position, f),
                sp.lookTarget.clone().lerp(to.lookTarget, f),
                lerp(sp.fov, to.fov, f));
        },
    },

    // Climb straight up (local vertical) by <meters> while turning to look at
    // the target — the "pull up to a wide shot" move.
    rise: {
        cameraBeat: true,
        color: "#3aa0a8",
        args: [
            {name: "target", type: "string", required: true, assumeLast: true},
            {name: "secs", type: "number", default: 4, field: "dur", role: "dur"},
            {name: "meters", type: "number", default: 500, role: "dist"},
        ],
        prepare(e, {startPose, sfEnd, targetPos, makePose, localUp}) {
            const up = localUp(startPose.position);
            e._rise = {endPos: startPose.position.clone().addScaledVector(up, e.meters)};
            const look = targetPos(e.target, sfEnd) || startPose.lookTarget;
            return makePose(e._rise.endPos, look, startPose.fov);
        },
        sample(e, {sp, sf, localT, targetPos, makePose}) {
            const pos = sp.position.clone().lerp(e._rise.endPos, smooth(localT));
            const look = targetPos(e.target, sf) || sp.lookTarget;
            return makePose(pos, look, sp.fov);
        },
    },

    // Place the camera at an ABSOLUTE vantage around the target and look at it:
    // <bearing> compass degrees the camera sits on (0 = N, 90 = E, 180 = S, 270 = W),
    // <elevation> degrees above the horizon, <distance> metres out. The camera
    // flies there from its current pose over <secs> (0 = snap). This is the only
    // command that sets an absolute position — every other move is relative to the
    // live start pose — so it's how you establish an opening / cutaway shot, e.g.
    //   from object 0 180 11000 24      # high wide overview from the south
    from: {
        cameraBeat: true,
        color: "#c0573a",
        label: (e) => "from " + e.target,
        args: [
            {name: "target", type: "string", required: true, assumeLast: true},
            {name: "secs", type: "number", default: 3, field: "dur", role: "dur"},
            {name: "bearing", type: "number", default: 180, role: "deg"},
            {name: "distance", type: "number", default: 3000, role: "dist"},
            {name: "elevation", type: "number", default: 20, role: "deg"},
        ],
        prepare(e, {startPose, sfEnd, targetPos, makePose, localUp, localNorth, localEast}) {
            const obj = targetPos(e.target, sfEnd);
            if (!obj) { e.invalid = true; return startPose; }
            const up = localUp(obj), north = localNorth(obj), east = localEast(obj);
            const br = radians(e.bearing), el = radians(clamp(e.elevation, -89, 89));
            // unit offset from the target toward where the camera should sit
            const horiz = north.clone().multiplyScalar(Math.cos(br)).addScaledVector(east, Math.sin(br));
            const dir = horiz.multiplyScalar(Math.cos(el)).addScaledVector(up, Math.sin(el));
            const camPos = obj.clone().addScaledVector(dir, Math.max(1, e.distance));
            e._from = {camPos};
            return makePose(camPos, obj, startPose.fov);
        },
        sample(e, {sp, sf, localT, targetPos, makePose}) {
            const obj = targetPos(e.target, sf) || sp.lookTarget;
            const pos = sp.position.clone().lerp(e._from.camPos, smooth(localT));
            return makePose(pos, obj, sp.fov);
        },
    },

    // Move the camera to an ABSOLUTE position over <secs>, looking at <lookAt>.
    // <pos> and <lookAt> are each a target (object/witness/a node id) or a
    // "lat,lon,alt" literal. Unlike `from` (positioned RELATIVE to a target),
    // moveto places the camera at an exact point — e.g. a known observer GPS or a
    // rooftop: `moveto 38.72,-104.78,1850 4 object`.
    moveto: {
        cameraBeat: true,
        color: "#6a8cc0",
        label: (e) => "moveto " + e.pos,
        args: [
            {name: "pos", type: "string", required: true},
            {name: "secs", type: "number", default: 4, field: "dur", role: "dur"},
            {name: "lookAt", type: "string", default: null},
        ],
        prepare(e, {startPose, sfEnd, targetPos, makePose}) {
            const p = targetPos(e.pos, sfEnd);
            if (!p) { e.invalid = true; return startPose; }
            const look = (e.lookAt && targetPos(e.lookAt, sfEnd)) || startPose.lookTarget;
            e._moveto = {p};
            return makePose(p, look, startPose.fov);
        },
        sample(e, {sp, sf, localT, targetPos, makePose}) {
            const look = (e.lookAt && targetPos(e.lookAt, sf)) || sp.lookTarget;
            const pos = sp.position.clone().lerp(e._moveto.p, smooth(localT));
            return makePose(pos, look, sp.fov);
        },
    },

    // Fade a view's opacity to <to> (default 0) over <secs>. Preview drives the
    // view's DOM opacity; the renderer composites with the same alpha.
    fade: {
        cameraBeat: false,
        color: "#b3673a",
        label: (e) => "fade " + (e.viewName || ""),
        args: [
            {name: "view", type: "string", required: true},
            {name: "secs", type: "number", default: 1, field: "dur", role: "dur"},
            {name: "to", type: "number", default: 0},
        ],
        finish(e, error) {
            const name = String(e.view).toLowerCase();
            if (!VIEW_MAP[name]) return error(`unknown view "${e.view}"`);
            return {viewId: VIEW_MAP[name].viewId, viewName: name, to: clamp(e.to, 0, 1), dur: e.dur};
        },
    },

    // Change any GUI menu setting at this point in the script. Two forms:
    //   set("Constellation Lines", false)            scan all menus, first match
    //   set("showhide", "Constellation Lines", false) target a specific menu
    // The manager snapshots every touched setting on preview/render enter and
    // restores it on exit, and resolves "value at time t" so scrubbing
    // backwards works — a scripted set never permanently mutates the sitch.
    set: {
        cameraBeat: false,
        setting: true,
        color: "#2aa198",
        label: (e) => `set ${e.path} ${e.value}`,
        args: [
            {name: "menuOrControl", required: true},
            {name: "controlOrValue", required: true},
            {name: "value"},
        ],
        finish(e, error) {
            const twoArg = e.value === null || e.value === undefined;
            const menu = twoArg ? null : e.menuOrControl;
            const path = twoArg ? e.menuOrControl : e.controlOrValue;
            const value = twoArg ? e.controlOrValue : e.value;
            if (typeof path !== "string" || !path) {
                return error(`"set" takes ("control", value) or ("menu", "control", value)`);
            }
            if (!["boolean", "number", "string"].includes(typeof value)) {
                return error(`set "${path}" — value must be true/false, a number, or an option string`);
            }
            // menu is the only event field not already coerced to a primitive by
            // buildEvent/finish. A script (incl. a prompt-injected one) could pass a
            // function/object here — which would be non-structured-cloneable and throw
            // DataCloneError when the parsed model is posted back from the runner Worker.
            // Force it to string|null so the returned event is always cloneable.
            if (menu !== null && typeof menu !== "string") {
                return error(`"set" menu must be a string (or omitted for a plain control)`);
            }
            return {menu, path, value, dur: 0};
        },
    },

    // show "Constellation Lines" / hide "Constellation Lines" — sugar over
    // set(control, true/false). "on" and "off" are aliases.
    show: {
        cameraBeat: false,
        setting: true,
        color: "#2aa198",
        label: (e) => (e.value ? "show " : "hide ") + e.path,
        args: [{name: "control", type: "string", required: true}],
        finish(e) { return {menu: null, path: e.control, value: true, dur: 0}; },
    },

    hide: {
        cameraBeat: false,
        setting: true,
        color: "#2aa198",
        label: (e) => (e.value ? "show " : "hide ") + e.path,
        args: [{name: "control", type: "string", required: true}],
        finish(e) { return {menu: null, path: e.control, value: false, dur: 0}; },
    },

    // include "Scene 1" — inline another script TAB at the current clock, so a
    // master tab can be just a list of scene tabs run in order. Registered here
    // so the sugar rewriter recognizes the word; the runner (runScriptJS)
    // handles it specially via runnerSpecial — it compiles the named tab
    // against the same record-only API, so the scene's events land on the
    // master's timeline and the clock advances through it. Sequential only:
    // don't attach `&` lines to an include (they'd anchor at t=0) — put
    // concurrent captions inside the scene tab instead.
    include: {
        cameraBeat: false,
        runnerSpecial: "include",
        color: "#b58900",
        label: (e) => "include " + e.tab,
        args: [{name: "tab", type: "string", required: true}],
        finish(e, error) {
            if (typeof e.tab !== "string" || !e.tab) return error(`include("tab name") — needs a script tab name`);
            return {tab: e.tab, dur: 0};
        },
    },
};

// command-name aliases → canonical registry key
export const COMMAND_ALIASES = {title: "text", on: "show", off: "hide", linger: "wait"};

// is this event a menu-setting change (set/show/hide)?
export function isSettingEvent(e) {
    return !!(e && COMMANDS[e.type] && COMMANDS[e.type].setting);
}

// resolve a (lowercased) command word to {type, def}, or null if unknown
export function resolveCommand(cmd) {
    const type = COMMANDS[cmd] ? cmd : COMMAND_ALIASES[cmd];
    return type ? {type, def: COMMANDS[type]} : null;
}

// human/agent-readable call signature, e.g. "zoom(target, secs, dist?)"
export function commandSignature(type) {
    const def = COMMANDS[type];
    return type + "(" + def.args.map((a) => (a.required ? a.name : a.name + "?")).join(", ") + ")";
}

// Build a partial event ({dur, ...fields}) from positional call arguments using
// the command's args spec, then run its finish hook. On any problem, calls
// error(msg) and returns null. Number-ish strings are coerced (sugar emits real
// numbers; hand-written JS might pass "6"). ctx carries app-provided context
// (e.g. the available view presets) through to the finish hooks.
export function buildEvent(type, def, argv, error, ctx) {
    // A number where a string-typed first argument belongs means it was
    // omitted — shift right so its default fills in: flyto(3) → flyto("look", 3),
    // text(4) → text("", 4). (The runner pre-fills assume-last targets the
    // same way before calling here.)
    const a0 = def.args[0];
    if (a0 && a0.type === "string" && a0.default !== undefined
        && argv.length && typeof argv[0] === "number") {
        argv = [undefined, ...argv];
    }
    if (argv.length > def.args.length) {
        const hint = def.overflowHint ? ` — ${def.overflowHint}` : "";
        return error(`"${type}" takes ${commandSignature(type)}${hint}`);
    }
    const e = {};
    for (let i = 0; i < def.args.length; i++) {
        const a = def.args[i];
        let v = argv[i];
        if (v === undefined || v === null) {
            if (a.required) {
                const why = a.assumeLast ? " (none earlier in the script to assume)" : "";
                return error(`${commandSignature(type)} — missing <${a.name}>${why}`);
            }
            v = a.default !== undefined ? a.default : null;
        } else if (a.type === "number") {
            if (typeof v === "string" && v !== "" && isFinite(+v)) v = +v;
            if (typeof v !== "number" || !isFinite(v)) return error(`${commandSignature(type)} — <${a.name}> must be a number`);
        } else if (a.type === "string" && typeof v !== "string") {
            v = String(v);
        }
        e[a.field || a.name] = v;
    }
    return def.finish ? def.finish(e, error, ctx) : e;
}

// timeline block colour for an event type
export function commandColor(type) {
    return COMMANDS[type]?.color || "#3a7bd5";
}

// timeline block label for an event
export function eventLabel(e) {
    const custom = COMMANDS[e.type]?.label;
    return custom ? custom(e) : e.type + (e.target ? " " + e.target : "");
}
