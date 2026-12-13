import {CustomManager, NodeMan, TrackManager} from "./Globals";
import {findRootTrack} from "./FindRootTrack";
import {isTrackMarker} from "./TrackObjectVisibility";
import {stockAircraftPreset, trackObjectForCamera} from "./AircraftCameraMotion";
import {hasCockpit, hasPassengerSeats} from "../tools/vehicles/cabinSupport.js";

// Find the carrier independently of the requested seat. Otherwise requesting
// a passenger seat on a two-seater could silently select a different aircraft.
// Hiding a plane from the Main view does not detach it from its flight.
export function aircraftOnTrack(camera) {
    const track=camera.getPositionTrack();
    const assigned=trackObjectForCamera(track,TrackManager);
    if (assigned?.modelOrGeometry==="model") return assigned;
    const root=findRootTrack(track);
    if (!root) return;
    let model, marker;
    const consider=node=>{
        if (node.modelOrGeometry!=="model" || node.rootTrack!==root || node._vehicleDisposed) return;
        if (isTrackMarker(node)) {
            if (node.visible!==false && (!marker || marker.id==="cameraObject")) marker=node;
        } else if (!model || (model.visible===false && node.visible!==false)) model=node;
    };
    const objects=CustomManager?._getCNode3DObjects?.();
    if (objects) {
        for (const node of objects) consider(node);
    } else NodeMan.iterate((id,node)=>consider(node));
    return model ?? marker;
}

export function trackAircraftName(object) {
    return object.proceduralModel?.recipe.name || object.selectModel || object.currentModel?.file || object.displayName || object.id;
}

export function supportsTrackSeat(object,mode) {
    if (!object || stockAircraftPreset(object)) return true;
    const params=object.proceduralModel?.recipe.parameters;
    return mode==="passenger" ? !!hasPassengerSeats(params) : !!hasCockpit(params);
}
