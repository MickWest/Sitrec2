// Shared by the tests of the styled road vehicles.
import {Box3} from "three";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";

export const roadPresets = PRESETS.filter(item => ["car", "truck"].includes(item.vehicleType) && item.id.startsWith("road-"));
export const visible = root => {
    const list = [];
    root.updateMatrixWorld(true);
    root.traverse(part => {if (part.isMesh && !part.userData.thermalOnly) list.push(part);});
    return list;
};
export const boxOf = part => new Box3().setFromObject(part, true);
