import {AIRFRAME_NAMES} from "./airframes/names.js";
import {CAR_NAMES} from "./cars/names.js";
import {fixtureFields,isFixture} from "./fixtureParameters.js";

// Optional details on conventional aircraft. Older designs keep the original
// defaults and carry no extra fields in their serialized recipes.
const number = (key,label,min,max,step,value) => ({key,label,min,max,step,value,type:"number"});
const color = (key,label,value) => ({key,label,value,type:"color"});
const check = (key,label) => ({type:"checkbox",key,label,value:false});
// Shapes built from measured sections. The value names a table for measuredAirframe.js.
const airframeNames = {adjustable:"Adjustable shape", ...AIRFRAME_NAMES};
// Other vehicle types have no airframe value: they are not measured.
export const isMeasured = p => p.airframe !== undefined && Object.hasOwn(AIRFRAME_NAMES,p.airframe);
// Cars built from design curves. The value names a table for styledCar.js.
export const isStyledCar = p => (p.vehicleType === "car" || p.vehicleType === "truck") && Object.hasOwn(CAR_NAMES,p.roadShape);
// Drone bodies from droneShell.js. The older ones are in multirotor.js, and saved designs keep them.
const shapedDrones = ["folding","phantom","inspire","frame","cinewhoop","racer"];
export const isShapedDrone = p => p.vehicleType === "drone" && shapedDrones.includes(p.droneBody);
const details = [
    {type:"select",key:"airframe",label:"Shape",value:"adjustable",options:airframeNames},
    {...check("nationalMarkings","National markings"),measuredOnly:true},
    {...check("tipMissiles","Wingtip missiles"),measuredOnly:true},
    check("cougarCabin","Cougar cabin and rotor head"),
    check("cameraFollowsLook","Aim optical head along Look camera"),
    check("trent500","Trent 500 nacelles"),
    number("intakeStation","Inner intake aft of nose · m",0,80,.01,27.32),
    number("intakeStagger","Outer intake setback · m",0,24,.01,6.63),
    number("outboardRise","Outer engine rise · m",-3,6,.01,1.04),
    check("rangerCabin","Raised boom and engine cover"),
    check("pusherDetails","Raised forebody and pusher details"),
    number("stabilizerPosition","Horizontal stabilizer · % from nose",55,95,.1,71),
    check("commanderAirframe","690 wing, nacelles, tail and gear"),
    check("commanderCabin","Commander nose and windscreen"),
    check("asymmetricPanes","Enlarged aft cabin window"),
    check("demoBands","Airbus demonstration markings"),
    check("pinstripes","Gold pinstripes"),
    number("paintContrast","Upper paint contrast",0,1,.01,.3),
    check("thunderboltDetails","Thunderbolt contours and trim"),
    check("hornetDetails","Super Hornet contours and trim"),
    check("displayTanks","External tanks"),
    check("blendedRoots","Blended wing shoulders"),
    number("inletHeight","Intake level · body radii",-1,.6,.01,0),
    number("forebody","Contrasting nose · % length",0,25,.5,0),
    number("finCap","Fin band · % height",0,70,1,0),
    number("tireScale","Tire size · %",60,180,1,100),
    number("finBase","Fin base · body radii",-.5,1,.01,.38),
    number("wingShoes","Wing fairings per side",0,4,1,0),
    {type:"checkbox",key:"wheelBulges",label:"Wing gear fairings",value:false},
    number("intakeCorners","Intake squareness",0,1,.01,0),
    number("finSpacing","Fin separation · % tail span",10,100,1,76),
    number("finTaper","Fin tip / root chord",.1,1,.01,.3),
    number("rearEngineRise","Rear nacelle lift · m",0,3,.01,0),
    number("podPairs","Underwing pod pairs",0,3,1,0),
    number("tipStripe","Painted tips · % semispan",0,25,.5,0),
];
export const hasAirframeDetails = p => details.some(f => Object.hasOwn(p,f.key));
export function detailGroups(p) {
    const fields = details.filter(f => Object.hasOwn(p,f.key));
    return fields.length ? [{name:"Airframe details",open:true,fields}] : [];
}

export const craftTypes = {saucer:"fictional",triangle:"fictional",light:"light",chine:"aircraft",orbiter:"aircraft",delta:"drone"};
const lamps = [color("lampColor","Light color","#ffffff"), number("intensity","Light intensity · cd",0,10000,.1,900)];
const features = {
    saucer:[number("dome","Dome radius · % disc",15,60,1,36)],
    triangle:[number("lens","Lamp diameter · % width",2,13,.1,7), check("centerLamp","Center light"), ...lamps],
    chine:[number("spacing","Nacelle separation · % span",40,74,1,56),
        number("cant","Inward fin cant · °",0,28,.5,15)],
    orbiter:[number("cant","Outward fin cant · °",0,45,.5,30), number("shield","Dark belly · % height",12,50,1,30)],
    delta:[number("tipHeight","Tip fin height · % height",20,100,1,94)],
};
export function legacyGroups(p) {
    const style = p.craftStyle;
    if (isFixture(p)) return [{name:"Light",open:true,fields:fixtureFields(p.lightType)}];
    if (style === "light") return [{name:"Point light",open:true,fields:lamps}];
    const disc = style === "saucer";
    return [{name:"Dimensions",open:true,fields:[
        number("span",disc ? "Diameter · m" : "Width · m",.1,200,.01,5),
        ...disc ? [] : [number("length","Length · m",.1,200,.01,10)],
        number("height","Height · m",.05,50,.01,1),
    ]},{name:"Shape & finish",open:true,fields:[
        color("bodyColor","Body paint","#cccccc"),
        ...["triangle","delta"].includes(style) ? [] : [color("accentColor","Trim","#303338")],
        ...features[style],number("roughness","Paint roughness",.1,1,.01,.48),
    ]}];
}
