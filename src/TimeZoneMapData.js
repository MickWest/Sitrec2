// The same border data and point lookup serve Sitrec's map and the standalone flare app.
// Keep the Sitrec build path here so the shared reader needs no application configuration.
import {SITREC_APP} from "./configUtils";
import {loadTimeZoneMap as loadMap} from "../tools/shf/timeZoneMap.js";

export {decodeTimeZoneBorders, makeZoneLocator, zonesAtPoint} from "../tools/shf/timeZoneMap.js";

export function loadTimeZoneMap() {
    return loadMap(SITREC_APP);
}
