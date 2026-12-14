// Reference metadata for future path / traverse tools. Nothing here changes a
// path or a fit. The horizontal envelope is approximate, in SI, and deliberately
// separate from indicated airspeed limits and altitude-dependent Mach limits.
const kt = 1852/3600, ft = .3048;
function range(basis, min, max, cruise = null, altitudeM = null, altitudeKind = null, extra = {}) {
    return {basis, minSpeedMps:min, maxSpeedMps:max, cruiseSpeedMps:cruise, altitudeM, altitudeKind,
        estimate:true, vSpeeds:{}, ...extra};
}
function flight([low,high,cruise,feet],extra) {
    return range("airspeed",low*kt,high*kt,cruise*kt,feet*ft,"ceiling",extra);
}

// Approximate path guides in knots and feet. Cruise is a representative
// speed, not necessarily the highest published cruise setting.
const fixedWing = {
    "cessna-152":[40,149,107,14700],"piper-warrior":[50,160,114,11000],"da40-ng":[58,172,124,16400],
    cessna:[48,163,124,14000], piper:[45,154,128,14100], bonanza:[56,196,176,18000],
    skylane:[49,175,145,18100],"bonanza-g36":[59,205,174,18500],baron:[74,223,202,20688],sr22:[60,205,183,17500],
    regional:[115,475,435,41000], business:[106,520,470,51000], trijet:[105,505,460,49000],
    atr:[94,280,260,25000], kingair:[86,325,312,35000], dc3:[66,205,155,23000],
    biplane:[56,185,150,14000], glider:[34,145,55,18000], concorde:[150,1175,1150,60000],
    "737-300":[113,480,425,37000], "737-700":[111,500,445,41000], "737-900er":[124,500,450,41000],
    "737-max-7":[114,500,450,41000], "737-max-8":[118,500,450,41000],
    "737-max-9":[124,500,450,41000], "737-max-10":[127,500,450,41000],
    "747-8":[137,535,490,43100], "777-9":[135,525,485,43100],
    "a220-100":[103,480,440,41000], "a220-300":[108,480,440,41000],
    a319ceo:[108,470,447,39000], a319neo:[108,470,447,39000], a320neo:[114,470,450,39000],
    a321ceo:[120,470,447,39000], a321neo:[121,470,450,39000],
};
const airliners = {
    "737":[117,500,447,41000], "747":[133,530,490,45100], "757":[119,500,460,42000],
    "767":[121,500,460,43100], "777":[130,510,485,43100], "787":[126,520,488,43100],
    a320:[114,470,447,39000], a330:[125,495,470,41450], a340:[127,495,470,41450],
    a350:[128,510,488,43100], a380:[130,510,488,43000],
};
const rotorcraft = {
    r22:[102,96,14000], r44:[130,109,14000], r66:[140,110,14000], bell206:[130,115,20000],
    bell407:[140,133,20000], bell505:[135,125,18610], h125:[155,136,23000], h130:[155,128,23000],
    h135:[155,136,20000], h145:[150,130,20000], h160:[175,155,20000], aw109:[168,150,19600],
    aw139:[167,155,20000], s76:[155,145,15000], s92:[165,150,15000],
};
// Published figures remain labeled with their speed convention. Never infer
// take-off or approach speeds from generic weights or a cruise speed.
function jet(vmo,mmo,source,speedUnit="KCAS",note) {
    return {vSpeeds:{VMO:vmo}, speedUnit, mmo, source, note, altitudeKind:"max operating"};
}
const boeing747 = "https://www.boeing.com/content/dam/boeing/v2/airports/7478-airport-comp/A20WE.pdf";
const airbus = "https://safetyfirst.airbus.com/control-your-speed-in-cruise/";
const classic = jet(340,.82,"https://skybrary.aero/sites/default/files/bookshelf/1956.pdf#page=2");
const max = jet(340,.82,"https://asims.cab.mlit.go.jp/fsdb/a_katashikisyoumei.nsf/0/b98da61b29ae7a89492575850030a18c/%24FILE/19756776.pdf/JCAB_TCDS_No.38_Rev.12_737Series_September_24%2C2026.pdf#page=21","KCAS","737-8 family reference.");
const a220 = jet(330,.82,"https://www.easa.europa.eu/en/downloads/20964/en#page=11","KIAS",
    "VMO shown for 10,000–27,500 ft. The sea-level value is 300 KIAS.");
const families = {
    "737":classic, "747":jet(365,.92,boeing747+"#page=12"),
    "757":jet(350,.86,"https://openairdocs.org/tcds/A2NM"),
    "767":jet(360,.86,"https://openairdocs.org/tcds/A1NM"),
    "777":jet(330,.89,"https://openairdocs.org/tcds/T00001SE","KIAS","777 family reference. Limits vary by version."),
    "787":jet(360,.90,"https://openairdocs.org/tcds/T00021SE","KIAS","Also limited to 350 KEAS."),
    a330:jet(330,.86,airbus,"KIAS"), a340:jet(330,.86,airbus,"KIAS"),
    a350:jet(340,.89,airbus,"KIAS"), a380:jet(340,.89,airbus,"KIAS"),
};
const references = {
    biplane:{vSpeeds:{VS1:56,VY:82,VNE:185},speedUnit:"KIAS",source:"https://aviataircraft.com/aviat-pitts-aircraft/"},
    skylane:{vSpeeds:{VS0:41,VY:80,VNE:175},speedUnit:"KIAS",altitudeKind:"service ceiling",
        source:"https://www.dgac.gob.cl/wp-content/uploads/portalweb/rest-portalweb/jcr/repository/collaboration/sites%20content/live/dgac/documents/CessnaC182T-CC-PNB_R_.pdf#page=1"},
    bonanza:{vSpeeds:{VS0:52,VY:96,VNE:196},speedUnit:"KIAS",
        source:"https://www.csobeech.com/files/Bonanza-V35-V35A-V35B_POH.pdf#page=33",note:"V35B through serial D-9947."},
    "bonanza-g36":{vSpeeds:{VNO:167,VNE:205},speedUnit:"KIAS",altitudeKind:"service ceiling",
        source:"https://txtav.com/-/media/textron-aviation/images/demo-downloads/bonanza/bonanza-g36-specification-and-description.pdf#page=15"},
    baron:{vSpeeds:{VNO:195,VNE:223},speedUnit:"KIAS",altitudeKind:"service ceiling",
        source:"https://txtav.com/-/media/textron-aviation/images/demo-downloads/baron/baron-g58-specification-and-description.pdf#page=14"},
    sr22:{vSpeeds:{VS0:64,VNO:176,VNE:205},speedUnit:"KIAS",altitudeKind:"max operating",
        source:"https://cfi.thomas-daniel.com/POH/pdf/SR22_G7_Touch%2B_AFM.2025-05-07.pdf#page=29"},
    "cessna-152":{vSpeeds:{VS0:35,VNO:111,VNE:149},speedUnit:"KIAS",altitudeKind:"service ceiling",
        source:"https://clemsonflyingclub.org/wp-content/uploads/2020/11/C152-Pilot-Operating-Handbook.pdf"},
    "piper-warrior":{vSpeeds:{VS0:44,VNO:126,VNE:160},speedUnit:"KIAS",altitudeKind:"service ceiling",
        source:"https://www.camarilloairport.com/downloads/N356ND_AFM-POH.pdf",note:"Warrior III, estimated cruise and ceiling."},
    "da40-ng":{vSpeeds:{VNO:130,VNE:172},speedUnit:"KIAS",altitudeKind:"max operating",
        source:"https://www.easa.europa.eu/sites/default/files/dfu/certification-type-certificates-docs-aircraft-EASA-TCDS-A.022_Diamond_DA_40-17-28082013.pdf#page=25",
        note:"Cruise at 60% power. The lower guide uses a landing-configuration stall speed of 58 KCAS."},
    cessna: {vSpeeds:{VS0:40,VY:74,VNE:163}, speedUnit:"KIAS", altitudeKind:"service ceiling",
        source:"https://onlinecfi.com/wp-content/uploads/2025/05/c172-s-maneuver-guide.pdf#page=1"},
    piper: {vSpeeds:{VS0:45,VNE:154},speedUnit:"KIAS",altitudeKind:"max approved",
        source:"https://independentaviation.training/wp-content/uploads/2025/03/Piper-PA-28-181-Archer-III-POH.pdf"},
    "747-8":jet(365,.90,boeing747+"#page=57"),
    a320:jet(350,.82,"https://www.easa.europa.eu/en/downloads/16507/en#page=172","KIAS"),
    "heli-r44":{source:"https://www.robinsonheli.com/helicopters/r44-raven-ii-clipper-ii",altitudeKind:"max operating"},
    "heli-h125":{source:"https://www.airbus.com/en/products-services/helicopters/civil-helicopters/h125/h125-technical-information"},
};

// Standard battery and propellers where a choice is given. A takeoff-site
// elevation does not describe the permitted height above the ground.
const drones = {
    flycart30:[20,6000,"max flight altitude"],flycart100:[20,6000,"max flight altitude"],
    "parcel-hex":[22,3000,"altitude guide"],"parcel-quad":[16,2400,"altitude guide"],
    mini4:[16,4000], mini3:[16,4000], air2s:[19,5000,"service ceiling"], air3s:[21,6000],
    mavic3:[21,6000], mavic3pro:[21,6000], phantom4:[20,6000,"service ceiling"],
    inspire2:[26,2500,"service ceiling"], inspire3:[94/3.6,3800,"service ceiling"],
    neo:[16,2000], avata2:[27,5000], fpv:[39,6000,"max flight altitude"],
    matrice30:[23,5000,"service ceiling"], matrice350:[23,5000,"max flight altitude"],
    matrice4:[21,6000,"max altitude"], "agras-t50":[10,4500,"max takeoff altitude"],
    "evo-nano":[15,4000],evo2:[20,7000],"evo-max":[23,4000],anafi:[15,4500],"anafi-usa":[15,4500],
    skydio2:[16,4572],"skydio-x10":[20,4572],"typhoon-h":[20,2500],"alta-x":[19,3000],
    "fpv-racer":[55,2000],"tiny-whoop":[12,300],hexacopter:[20,3000],octocopter:[18,3000],
};
const roadKmh = {
    city:150, compact:185, "electric-hatch":155,sedan:205,executive:250,"ev-sedan":225,wagon:205,taxi:180,
    police:235,coupe:245,supercar:320,muscle:255,crossover:195,suv:190,offroad:155,"large-suv":180,minivan:175,
    "pickup-single":170,"pickup-crew":170,"pickup-heavy":155,"pickup-offroad":165,"panel-van":155,"passenger-van":155,
    ambulance:160,fire:120,refuse:95,"box-light":130,"box-heavy":110,tanker:105,flatbed:110,dump:95,"dump-four":90,
    "tractor-us":120,"tractor-eu":100,"city-bus":90,coach:110,
};

// Rounded simulation guides in knots through the water, [upper speed, typical cruise].
// The tug is running free. A tow, loading and sea conditions can change these speeds.
const shipKnots = {
    burke:[30,18], independence:[40,20], freedom:[40,20], nimitz:[30,20],
    container:[22,18], ferry:[16,14], tug:[13,9],
};

const shipRanges = Object.fromEntries(Object.entries(shipKnots).map(([style,[limit,cruise]]) =>
    [style,range("water",0,limit*kt,cruise*kt)]));

export function performanceForPreset({id,vehicleType,role,parameters:p,reference,category}) {
    if (id.startsWith("legacy-") || id.endsWith("-legacy")) {
        const equivalent = {"737-max-8-legacy":"737-max-8","legacy-pa28":"piper",
            "legacy-lear75":"business","legacy-bell206":"heli-bell206"};
        id = equivalent[id] ?? id;
        if (id==="legacy-ac690") return flight([85,360,260,31000]);
    }
    if (["ground","fictional","light"].includes(vehicleType)) return range("stationary",0,0,null,null,null,{estimate:false});
    if (vehicleType === "ship") return shipRanges[p.shipStyle];
    if (vehicleType === "car" || vehicleType === "truck") return range("road",0,(roadKmh[id.slice(5)] ?? 110)/3.6);
    if (vehicleType === "balloon" || vehicleType === "kite") {
        if (id === "balloon-blimp") return range("airspeed",0,35,15,3000,"altitude guide");
        // Wind carries a balloon. The design does not limit its ground speed.
        return range(vehicleType === "kite" ? "tethered" : "drift",0,null);
    }
    if (vehicleType === "bird") {
        const limits = /swift|swallow/.test(id) ? [7,35,13] : /goose|duck|swan|pigeon|dove/.test(id) ? [8,28,17] :
            /eagle|hawk|vulture|albatross/.test(id) ? [5,31,13] : [5,23,11];
        return range("airspeed",...limits);
    }
    if (id === "drone-wingcopter198") return range("horizontal",0,25,null,null,null,{source:reference.source,
        note:"Reference speed for wing-borne flight. Hover layout shown."});
    if (vehicleType === "drone" && p.droneStyle === "multirotor") {
        const [speed,altitude,kind="max takeoff altitude"] = drones[id.slice(6)] ?? [20,3000,"altitude guide"];
        const sourced = (category.startsWith("Drones · DJI") || id.startsWith("drone-flycart")) && !["drone-inspire2","drone-agras-t50"].includes(id);
        return range("horizontal",0,speed,null,altitude,kind,sourced ? {estimate:false,source:reference.source,
            note:"Standard configuration. Flight mode, payload and region can change these figures."} : {});
    }
    if (vehicleType === "helicopter") {
        const [limit,cruise,alt] = rotorcraft[id.slice(5)] ?? (p.rotorLayout === "tiltrotor" ? [280,240,25000] : [155,130,18000]);
        return flight([0,limit,cruise,alt],references[id]);
    }
    if (id === "mil-mq9" || id.startsWith("legacy-mq9-")) {
        // Preserve the broad speed guide already used by Sitrec's path fitter.
        // The civil reference lists an airspeed, not a maximum or a stall speed.
        return range("airspeed",28,123,171*kt,40000*ft,"reported above",{
            source:"https://airbornescience.nasa.gov/aircraft/Ikhana",note:"Ikhana reference airspeed and altitude. Range estimated."});
    }
    if (vehicleType === "drone") return flight(p.engineType === "jet" ? [90,360,280,50000] : [50,175,115,27000]);
    if (vehicleType !== "aircraft") return undefined;
    const family = Object.keys(airliners).find(prefix => id.startsWith(prefix));
    if (fixedWing[id] || family) {
        const ref = references[id] ?? (/^a3(19|20|21)/.test(id) ? references.a320 :
            id.startsWith("a220-") ? a220 : id.startsWith("737-max-") ? max : families[family]);
        return flight(fixedWing[id] ?? airliners[family],ref);
    }
    if (role?.includes("Trainer")) return flight(p.engineType === "jet" ? [90,500,325,41000] : [65,270,205,25000]);
    if (p.engineType === "prop") return flight([55,215,140,18000]);
    if (p.engineType === "turboprop") return flight([85,360,260,31000]);
    if (p.bodyStyle === "transport") return flight([115,510,450,41000]);
    return flight([115,950,455,49000]);
}
