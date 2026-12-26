// Makes every measured shape ready at once, for code that builds many models or cannot wait.
// Import this only from a part of Sitrec that loads later: tests/VehicleStartup.test.js checks that.
import {AIRFRAMES} from "./airframes/index.js";
import {CARS} from "./cars/index.js";
import {buildMeasuredAirframe} from "./measuredAirframe.js";
import {setPersonBodyData} from "./personBody.js";
import {personBodyData} from "./personBodyData.js";
import {addShapes} from "./shapes.js";
import {buildStyledCar} from "./styledCar.js";

addShapes(buildMeasuredAirframe, AIRFRAMES);
addShapes(buildStyledCar, CARS);
setPersonBodyData(personBodyData);
