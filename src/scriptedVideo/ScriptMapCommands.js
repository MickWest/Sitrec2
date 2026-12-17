// Map, track and image cues. This module also runs in the script worker. Only
// accept plain data from scripts, and resolve named scene assets later.
import {clamp, lerp, radians, smooth, snapFrameEdge} from "./ScriptMath";

const seconds = {name:"secs", type:"number", required:true, field:"dur", role:"dur"};
const options = {name:"options", default:{}};
const name = {name:"name", type:"string", required:true};
const unit = x => Number.isFinite(x) && x >= 0 && x <= 1;
const pair = (a, valid) => Array.isArray(a) && a.length === 2 && a.every(valid);
const bounded = (lo, hi) => x => Number.isFinite(x) && x >= lo && x <= hi;

// Either a constant, two endpoints, or [time in this cue, value] keyframes.
function curve(a) {
    return unit(a) || pair(a, unit) || (Array.isArray(a) && a.length >= 2 &&
        a.every((p, i) => pair(p, Number.isFinite) && unit(p[1]) && p[0] >= 0 && (!i || p[0] > a[i - 1][0])));
}

export function sampleCurve(value, elapsed, duration) {
    if (!Array.isArray(value)) return value;
    if (!Array.isArray(value[0])) return lerp(value[0], value[1], smooth(elapsed / duration));
    if (elapsed <= value[0][0]) return value[0][1];
    for (let i = 1; i < value.length; ++i) {
        const [t, b] = value[i], [previous, a] = value[i - 1];
        if (elapsed <= t) return lerp(a, b, smooth((elapsed - previous) / (t - previous)));
    }
    return value[value.length - 1][1];
}

function withOptions(fields, validate) {
    return (e, error) => {
        if (!(e.name ?? e.target).trim()) return error("Expected a non-empty name");
        if (e.name && e.dur === 0) return error("A layer needs a positive duration");
        const o = e.options;
        if (!o || typeof o !== "object" || Array.isArray(o)) return error("Expected an options object");
        for (const [key, value] of Object.entries(o)) {
            if (!Object.hasOwn(fields, key)) return error("Unknown option: " + key);
            if (!fields[key](value)) return error("Invalid value for " + key);
        }
        if (validate) return validate(e, error);
        return e;
    };
}

// A map camera is specified in local bearing/elevation instead of interpolating
// Cartesian positions. At the pole, looking straight down, the bearing sets
// the screen's up direction. 180° places north at the top.
function mapPose(e, u, ctx) {
    const {a, b, origin, center} = e._map;
    // Distance changes geometrically. Pan in proportion to the span lost
    // or gained so a landmark stays in frame during a kilometre-to-metre
    // zoom. A linear centre interpolation runs past it and whips back.
    const distance = a.distance * Math.pow(b.distance / a.distance, u);
    const pan = Math.abs(b.distance-a.distance) < 1e-6 ? u : (distance-a.distance)/(b.distance-a.distance);
    const focus = origin.clone().lerp(center, pan);
    const up = ctx.localUp(focus), north = ctx.localNorth(focus), east = ctx.localEast(focus);
    const arc = ((b.bearing - a.bearing) % 360 + 540) % 360 - 180;
    const bearing = a.bearing + arc * u;
    const horizontal = north.multiplyScalar(Math.cos(radians(bearing))).addScaledVector(east, Math.sin(radians(bearing)));
    const elevation = lerp(a.elevation, b.elevation, u);
    const el = radians(elevation);
    const position = focus.clone().addScaledVector(horizontal, distance * Math.cos(el))
        .addScaledVector(up, distance * Math.sin(el));
    const pose = ctx.makePose(position, focus, lerp(a.fov, b.fov, u));
    pose.up = up.multiplyScalar(Math.cos(el)).addScaledVector(horizontal, -Math.sin(el));
    pose.mapView = {bearing, elevation, distance, orthographic:b.orthographic};
    return pose;
}

const camera = {
    cameraBeat:true, color:"#327c9e",
    label:e => "Map camera · " + e.target,
    args:[{...name, name:"target"}, seconds, options],
    finish:withOptions({
        bearing:Number.isFinite, elevation:bounded(-89,90), fov:bounded(1,165),
        distance:bounded(.1, 1e9), height:bounded(.1, 1e9), orthographic:x => typeof x === "boolean"
    }, (e, error) => e.options.distance && e.options.height ? error("Choose height or distance") : e),
    prepare(e, ctx) {
        const {startPose:sp, sfEnd} = ctx;
        const frame = ctx.mapFrame?.(e.target);
        const center = frame?.center ?? ctx.targetPos(e.target, sfEnd);
        if (!center) { e.invalid = true; return sp; }
        const o = e.options, prev = sp.mapView;
        const fov = o.fov ?? sp.fov ?? 40;
        const height = o.height ?? (!prev && !o.distance ? frame?.height : null);
        const distance = height ? height / (2 * Math.tan(radians(fov) / 2))
            : o.distance ?? prev?.distance ?? 3000;
        const b = {bearing:o.bearing ?? prev?.bearing ?? 180, elevation:o.elevation ?? prev?.elevation ?? 90,
            distance, fov, orthographic:o.orthographic ?? prev?.orthographic ?? false};
        const a = prev ? {...prev, fov:sp.fov} : b;
        e._map = {a, b, origin:prev ? sp.lookTarget : center, center};
        return mapPose(e, 1, ctx);
    },
    sample(e, ctx) { return mapPose(e, smooth(ctx.localT), ctx); }
};

const frameNumber = x => Number.isSafeInteger(x) && x >= 0;
const layer = {
    cameraBeat:false, args:[name, seconds, options],
};

export const imageCommand = {
    ...layer, color:"#8862b1", label:e => "Image · " + e.name,
    finish:withOptions({
        left:unit, top:unit, width:unit, height:unit,
        fit:x => ["contain", "cover", "stretch"].includes(x),
        opacity:curve, fadeIn:bounded(0,Infinity), fadeOut:bounded(0,Infinity)
    }, (e, error) => {
        const {left = 0, top = 0, width = 1-left, height = 1-top} = e.options;
        if (!width || !height || left + width > 1 || top + height > 1) {
            return error("Image rectangle must fit inside the screen");
        }
        return e;
    })
};

export const mapCommands = {
    mapCamera:camera,
    mapOverlay:{
        ...layer, color:"#2f8883", label:e => "Overlay · " + e.name,
        finish:withOptions({
            opacity:curve, video:x => typeof x === "string" && x.length > 0,
            frames:a => pair(a, frameNumber), fps:bounded(.001,1000)
        }, (e, error) => {
            if ((e.options.frames || e.options.fps) && !e.options.video) return error("frames and fps require a video");
            return e;
        })
    },
    trackPath:{
        ...layer, color:"#648bca", label:e => "Path · " + e.name,
        finish:withOptions({
            raw:x => typeof x === "boolean", color:x => typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x),
            width:bounded(.25,32), lift:curve, curtain:curve, opacity:curve, reveal:curve,
            dots:x => typeof x === "boolean", label:x => typeof x === "string",
            labelAt:unit, offset:a => pair(a, Number.isFinite),
            frames:a => pair(a, frameNumber) && a[1] > a[0]
        })
    }
};

// A screen recording plays independently of the world time. Clamp at its
// last requested image so the map can tilt while the recording holds still.
export function mapVideoFrame(event, t, source) {
    const o = event.options, last = Math.max(0, source.frames - 1);
    const [first, end] = o.frames ?? [0, last];
    const step = Math.floor(snapFrameEdge(Math.max(0, t - event.start) * (o.fps || source.fps || 30)));
    return clamp(first + Math.sign(end - first) * Math.min(step, Math.abs(end - first)), 0, last);
}
