import {trackMotion} from "./TrackMotion";
import {getTrackPositionBasis} from "./CameraPositionOffset";
import {getLocalUpVector} from "./SphericalMath";

// Bundled exteriors with a matching cabin layout.
const stockCabins = new Map([
    ["data/models/PA28.glb", "piper"],
    ["data/models/B737Max8.glb", "737-max-8"],
    ["data/models/A340-600.glb", "a340-600"],
]);

export function stockAircraftPreset(node) {
    return node.proceduralModel ? undefined : stockCabins.get(node.currentModel?.file);
}

export function isAircraftTrackModel(node) {
    if (node.modelOrGeometry !== "model") return false;
    const p = node.proceduralModel?.recipe?.parameters;
    return p?.vehicleType === "aircraft" || p?.droneStyle === "fixedwing" || !!stockAircraftPreset(node);
}

// The camera switch can carry a raw spline while its aircraft rides the
// smoothed version. Follow the aircraft's actual Position input. A detached
// object or a bare path must leave the camera's own filter active.
export function trackObjectForCamera(cameraTrack, manager) {
    if (!cameraTrack) return;
    const selector = cameraTrack?.inputs?.source;
    const selected = selector?.inputs?.[selector.choice] ?? cameraTrack;
    let result;
    manager?.iterate?.((id, entry) => {
        if (result || (entry.splineEditorNode !== selected && entry.trackNode !== selected)) return;
        const object = manager.objectForTrack?.(entry);
        if (!object) return;
        const controls = Object.values(object.inputs ?? {}).filter(c => c?.enabled !== false);
        const position = controls.find(c => c.inputs?.sourceTrack)?.inputs.sourceTrack;
        const source = position?.getObject?.() ?? position;
        if (source !== entry.smoothedTrackNode && source !== entry.trackNode && source !== selected) return;
        if (!source) return;
        result = object;
    });
    return result;
}

export function aircraftCarrier(cameraTrack, manager, aircraft) {
    const object = aircraft ?? trackObjectForCamera(cameraTrack, manager);
    if (!object) return {source: cameraTrack};
    const controls = Object.values(object.inputs ?? {}).filter(c => c?.enabled !== false);
    const position = controls.find(c => c.inputs?.sourceTrack)?.inputs.sourceTrack;
    const source = position?.getObject?.() ?? position ?? cameraTrack;
    const result = {source, animation: object.vehicleAnimation, tilt: controls.find(c => c.tiltType)};
    // A height on the runway can be the wheels' altitude. Match the
    // exterior's lift at its centre before moving to the seat. A marker
    // or an object fitted to a sightline is not a vertical reference.
    if (isAircraftTrackModel(object) && object.forceAboveSurface !== false && !object.forceAboveSurfaceAlongLOS) {
        result.groundClearance = object.cachedCenterToLowestPoint ?? 0.30;
    }
    return result;
}

export function aircraftBasis(track, frame, position, fps, tilt) {
    const last = (track?.frames ?? 0) - 1;
    const up = getLocalUpVector(position);
    const mode = tilt?.tiltType?.toLowerCase();
    if (mode === "fixedheading") {
        const basis = getTrackPositionBasis(null, frame, position);
        const angle = -tilt.fixedHeading * Math.PI / 180;
        basis.right.applyAxisAngle(up, angle);
        basis.forward.applyAxisAngle(up, angle);
        return basis;
    }
    if (last < 2) return getTrackPositionBasis(track, frame, position);
    const f=Math.max(0,Math.min(frame,last));
    const {velocity,acceleration,stopped}=trackMotion(track,f,position,fps);
    const wind = tilt?.in?.wind;
    if (wind && !stopped) velocity.sub(wind.getValueFrame(f, position));
    const basis = getTrackPositionBasis(track, f, position, false, velocity);
    if (!stopped && mode === "banking") {
        // The side component of acceleration is v * heading rate. Vertical
        // acceleration (including Earth curvature) must not contribute.
        const lateral = acceleration.dot(basis.right) * fps * fps;
        const bank = Math.atan2(lateral, 9.77468);
        basis.right.applyAxisAngle(basis.forward, bank);
        basis.up.applyAxisAngle(basis.forward, bank);
        const attack = tilt.in?.angleOfAttack?.v(f);
        if (attack) {
            const axis = basis.forward.clone().cross(up).normalize();
            for (const v of Object.values(basis)) v.applyAxisAngle(axis, attack * Math.PI / 180);
        }
    }
    return basis;
}
