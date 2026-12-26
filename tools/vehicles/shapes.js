// The measured aircraft, the styled road vehicles and the body of the Person. Each family has its own file of measurements, which loads when
// a model first needs it: a sitch with one aircraft does not load the others. The builders are synchronous, so call
// loadShape() before one. The designer, the seat view and the tests import allShapes.js, which has every shape.
import {isMeasured, isStyledCar} from "./legacyParameters.js";
import {hasPersonBody, setPersonBodyData} from "./personBody.js";

// The file of each shape. In an aircraft file, the name of a table is its key in capitals.
export const AIRFRAME_FILES = {
    ah64: "ah64e", c130: "c130h c130h_iran c130j30", ch47: "ch47f ch47c_iran", f15: "f15c f15e f15ex", f16: "f16c", f35: "f35a f35b f35c",
    flanker: "su34 su27 su30sm su33 su35 j11b j15 j16", hornet: "f18c f18e ea18g", jf17: "jf17", mi24: "mi24v", mi8: "mi17",
    mig29: "mig29 mig29_iran", t6: "t6a", tiger: "f5e f5e_iran saeqeh kowsar t38c", uh60: "mh60r uh60m z20",
    mig21: "mig21bis j7g",
    viper: "ah1z uh1y",
    cobra: "ah1j_iran",
    typhoon: "typhoon",
    j10: "j10c",
    j20: "j20",
    nh90: "nh90",
    c295: "c295",
    su25: "su25",
    mirage: "mirage2000",
    rafale: "rafalec rafaleb",
    c17: "c17",
    an26: "an26",
    su24: "su24m su24_iran",
    mig23: "mig23",
    mig31: "mig31",
    su57: "su57",
    f22: "f22a",
    phantom: "f4e f4e_iran",
    b1: "b1b",
    b2: "b2a",
    b52: "b52h",
    c5: "c5m",
    tu160: "tu160",
    tu95: "tu95ms",
    an124: "an124",
    aw101: "aw101",
    ka27: "ka27",
    h225: "h225m",
    ch53: "ch53k",
    aw159: "aw159",
    z8: "z8",
    a10: "a10c",
    yak130: "yak130 yak130_iran m346",
    gripen: "gripenc gripene",
    tornado: "tornado",
    harrier: "harrier",
    jaguar: "jaguar",
    hawk: "hawk",
    h6: "h6k",
    il76: "il76 il78 a50",
    f14: "f14a f14a_iran",
    u2: "u2s",
    pc7: "pc7_iran",
    mi28: "mi28n",
    e2: "e2d",
    boeing707: "kc135r e3",
    v22: "v22",
    mi26: "mi26",
    tiger665: "tiger",
    z10: "z10 z19",
    ka52: "ka52",
    k8: "k8",
    l15: "l15",
    jh7: "jh7a",
    j8: "j8f",
    y20: "y20 yy20",
    pc21: "pc21",
    an12: "an12 y8 y9 kj200 kj500",
    p3: "p3c p3f_iran",
    atlantique: "atlantique2",
    c27: "c27j",
    a400m: "a400m",
    tu22: "tu22m3",
    globaleye: "globaleye",
    yasin: "yasin",
    rq4: "rq4b",
    uav: "mq9a wingloong2 ch4b orion shahed129 mohajer6",
    ucav: "neuron s70",
    twinjets: "e7a p8a kc46a a330mrtt",
    bell: "bell206 bell407 bell505",
    robinson: "r22 r44 r66",
    ecureuil: "h125 h130",
    h135: "h135 h145 h160",
    agusta: "aw109 aw139",
    sikorsky: "s76 s92",
    bizjet: "gulfstream crj700 falcon900",
    propliner: "atr72 dc3 kingair",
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
    } else if (["person", "bigfoot"].includes(p.groundKind) && !hasPersonBody()) {
        setPersonBodyData((await import("./personBodyData.js")).personBodyData);
    }
}
