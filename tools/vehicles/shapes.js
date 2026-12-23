// The measured aircraft and the styled road vehicles. Each family has its own file of measurements, which loads when
// a model first needs it: a sitch with one aircraft does not load the others. The builders are synchronous, so call
// loadShape() before one. The designer, the seat view and the tests import allShapes.js, which has every shape.
import {isMeasured, isStyledCar} from "./legacyParameters.js";

// The file of each shape. In an aircraft file, the name of a table is its key in capitals.
export const AIRFRAME_FILES = {
    ah64: "ah64e", c130: "c130h c130h_iran c130j30", ch47: "ch47f ch47c_iran", f15: "f15c f15e f15ex", f16: "f16c", f35: "f35a f35b f35c",
    flanker: "su34 su27 su30sm su33 su35 j11b j15 j16", hornet: "f18c f18e ea18g", jf17: "jf17", mi24: "mi24v", mi8: "mi17",
    mig29: "mig29 mig29_iran", t6: "t6a", tiger: "f5e f5e_iran saeqeh kowsar t38c", uh60: "uh60m mh60r",
};
export const CAR_FILES = {
    buses: "cityBus coach", low: "city hatch electricHatch sedan executive fastback wagon",
    pickups: "pickup pickupSingle pickupHeavy pickupOffroad panelVan minibus vanCab", sports: "coupe supercar muscle",
    tall: "crossover suv largeSuv offroad minivan", trucks: "cabover sleeper crewCab longHood",
};

const ready = new Map(), fileOf = (files, key) => Object.keys(files).find(file => files[file].split(" ").includes(key));
export function addShapes(build, tables) {
    for (const [key, table] of Object.entries(tables)) ready.set(key, p => build(p, table));
}
export function buildShape(key, p) {
    if (!ready.has(key)) throw new Error(`The shape "${key}" is not loaded: call loadShape() first, or import allShapes.js.`);
    return ready.get(key)(p);
}

/** Load the measurements that these parameters need. Nothing loads for an adjustable shape, or a second time. */
export async function loadShape(p) {
    if (isMeasured(p) && !ready.has(p.airframe)) {
        const [{buildMeasuredAirframe}, tables] = await Promise.all([import("./measuredAirframe.js"),
            import(/* webpackExclude: /(index|names|stations|markings)\.js$/ */ `./airframes/${fileOf(AIRFRAME_FILES, p.airframe)}.js`)]);
        addShapes(buildMeasuredAirframe, {[p.airframe]: tables[p.airframe.toUpperCase()]});
    } else if (isStyledCar(p) && !ready.has(p.roadShape)) {
        const [{buildStyledCar}, tables] = await Promise.all([import("./styledCar.js"),
            import(/* webpackExclude: /(index|names|parts)\.js$/ */ `./cars/${fileOf(CAR_FILES, p.roadShape)}.js`)]);
        addShapes(buildStyledCar, {[p.roadShape]: tables[p.roadShape]});
    }
}
