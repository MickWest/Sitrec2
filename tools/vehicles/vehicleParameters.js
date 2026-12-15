export * from "./vehicleSchema.js";
import {LEGACY_PRESETS} from "./legacyPresets.js";
import {FIXTURE_PRESETS} from "./fixtureParameters.js";
import {performanceForPreset} from "./performance.js";
import {normalizeParameters, vehicleKind, isMultirotor} from "./vehicleSchema.js";
import {PRESETS as AIRCRAFT_PRESETS} from "./parameters.js";
import {ROAD_PRESETS} from "./roadPresets.js";
import {HELICOPTER_PRESETS} from "./helicopterPresets.js";
import {DRONE_PRESETS, BALLOON_PRESETS} from "./aerialPresets.js";
import {KITE_PRESETS} from "./kitePresets.js";
import {BIRD_PRESETS} from "./birdPresets.js";
import {SHIP_PRESETS} from "./shipParameters.js";
import {GROUND_PRESETS} from "./groundParameters.js";
import {droneMotorLayout} from "./aerialParameters.js";

export const PRESETS = [...AIRCRAFT_PRESETS, ...HELICOPTER_PRESETS, ...ROAD_PRESETS,...DRONE_PRESETS,...BALLOON_PRESETS,...KITE_PRESETS,...BIRD_PRESETS,...GROUND_PRESETS,...SHIP_PRESETS,...FIXTURE_PRESETS,...LEGACY_PRESETS].map(p => {
    const parameters = normalizeParameters(p.role==="Drone"&&p.parameters.vehicleType!=="drone"?{...p.parameters,vehicleType:"drone",droneStyle:"fixedwing"}:p.parameters);
    let reference=p.reference;
    if(isMultirotor(parameters) && parameters.deliveryLoad === "none") {
        const motors=droneMotorLayout(parameters),extent=axis=>Math.max(...motors.map(m=>m[axis]))-Math.min(...motors.map(m=>m[axis]))+parameters.rotorDiameter;
        reference={...reference,length:extent(1),wingspan:extent(0)};
    }
    const preset = {...p, reference, parameters, vehicleType:vehicleKind(parameters)};
    return {...preset, performance:performanceForPreset(preset)};
});

const byId = new Map(PRESETS.map(p => [p.id,p]));
export function vehiclePerformance(presetId, parameters) {
    // Imported and edited ships can have a different hull from the original preset.
    if (parameters?.vehicleType === "ship") return byId.get("ship-" + parameters.shipStyle)?.performance;
    return byId.get(presetId)?.performance;
}
