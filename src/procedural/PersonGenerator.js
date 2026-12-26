// The body data is large, so the scripted video loads this when a script first shows a person.
import {setPersonBodyData} from "../../tools/vehicles/personBody.js";
import {personBodyData} from "../../tools/vehicles/personBodyData.js";
export {buildPerson} from "../../tools/vehicles/person.js";

setPersonBodyData(personBodyData);
