import {ukTransmission} from "./ukTransmission.js";
import {ANIMAL_FORMS, ANIMAL_PRESETS} from "./animalParameters.js";
import {PERSON_GROUPS, PERSON_PRESETS} from "./personParameters.js";

const number = (key, label, min, max, step, value) => ({key, label, min, max, step, value, type: "number"});
const color = (key, label, value) => ({key, label, value, type: "color"});
const seed = number("seed", "Shape seed", 1, 99999, 1, 47);
const height = (min, max, value) => number("height", "Height · m", min, max, .1, value);
const runLength = number("length", "Length · m", .5, 24, .1, 5.4);
const postSpacing = number("postSpacing", "Max post spacing · m", .6, 3.6, .05, 1.8);
const style = (key, value, options) => ({key, label: "Regional design", type: "select", value, options});
// X is the width (across the gable ends), Z the length (along the ridge or vault axis).
const buildingBox = (width, length, height, rise) => [
    number("width", "Width (gable end) · m", 1, 600, .1, width),
    number("length", "Length (along the ridge) · m", 1, 600, .1, length),
    number("height", "Wall height (to the eaves) · m", .5, 300, .05, height),
    number("roofRise", "Roof rise above the eaves · m", 0, 100, .05, rise),
];
const floors = (width,length,stories,storeyHeight,roofRise,max) => [
    ...buildingBox(width,length,stories*storeyHeight,roofRise).filter(f=>f.key==="width" || f.key==="length"),
    number("storeys","Stories",1,max,1,stories),
    number("storeyHeight","Story height · m",1.8,6,.05,storeyHeight),
    number("roofRise","Roof rise above the eaves · m",0,100,.05,roofRise),
];
const residentialFloors = (...args) => floors(...args).map(field =>
    field.key === "width" ? {...field,label:"Width across front · m"} :
        field.key === "length" ? {...field,label:"Depth · m"} : field);
const roofStyle = {key: "roofStyle", label: "Pitched roof", type: "select", value: "gable",
    options: {gable: "Gable · ridge along the length", hip: "Hip · sloped ends"}};
const houseRoof = {key:"houseRoof", label:"Roof", type:"select", value:"side",
    options:{side:"Side gable",front:"Front gable",hip:"Hip",mono:"Single slope"}};
const residentialWindows = [
    number("windowSpacing","Window spacing · m",1.2,6,.05,3.15),
    number("litFraction","Lit windows · fraction",0,1,.01,.18),{...seed,label:"Window seed"},
];
const residentialColors = [
    color("wallColor","Siding","#c8bca5"),color("roofColor","Roof","#504945"),color("trimColor","Trim","#f3f0e7"),
    color("doorColor","Doors and shutters","#314e53"),color("windowColor","Glass","#345566"),color("litColor","Lit glass","#ffcf82"),
];

// These are visual starting dimensions in metres. The style key is also the
// sitrec:design value accepted on a mapped transmission support.
const transmissionPresets = [
    ["woodH", "wood-h-frame", "US timber H-frame", "US", {height:23, baseWidth:7, armSpan:14, shaftDiameter:.63}],
    ["linePost", "line-post", "US braced line-post monopole", "US", {height:26, armSpan:7, shaftDiameter:1}],
    ["davit", "davit-pole", "US double-circuit davit monopole", "US", {height:42, armSpan:13, shaftDiameter:1.7}],
    ["threePole", "three-pole-angle", "US three-pole angle structure", "US", {height:24, armSpan:18, shaftDiameter:.8}],
    ["guyedV", "guyed-v", "US guyed-V lattice tower", "US", {height:42, baseWidth:5, armSpan:36}],
    ["danube", "danube-pylon", "German Danube tower (Donaumast)", "Europe", {height:48, baseWidth:9, armSpan:32}],
    ["barrel", "barrel-pylon", "German barrel tower (Tonnenmast)", "Europe", {height:52, baseWidth:9, armSpan:23}],
    ["flat", "flat-pylon", "German single-level tower (Einebenenmast)", "Europe", {height:34, baseWidth:8, armSpan:46}],
    ["tPylon", "t-pylon", "British T-pylon", "Europe", {height:35, armSpan:29, shaftDiameter:2.2, steelColor:"#cbd1d0"}],
    ["wintrack", "wintrack", "Dutch Wintrack twin poles", "Europe", {height:58, baseWidth:20, armSpan:13,
        shaftDiameter:1.8, steelColor:"#d9ddda"}],
    ...Object.entries(ukTransmission).map(([key,{series,height,baseWidth,armSpan,description}]) =>
        [key,"uk-"+key.slice(2).toLowerCase(),`UK ${series} suspension tower`,"Europe",{height,baseWidth,armSpan},
            {description, quality:"British L-series standard dimensions", length:height, lengthLabel:"high",
                wingspan:armSpan, spanLabel:"crossarm span", source:key === "ukL2" ? "https://www.pylons.org/members/field/L2.pdf" :
                    "https://telcontar.net/Power/pylons/"+(key === "ukL4" ? "L4m" : key.slice(2))}]),
];
export const tubularTower = style => ["woodH","linePost","davit","threePole","tPylon","wintrack"].includes(style);

const forms = {
    person: {groups: PERSON_GROUPS}, ...ANIMAL_FORMS,
    brickWall: {name: "Brick wall", fields: [
        runLength, height(.3, 4, 1.6), number("thickness", "Thickness · m", .09, .6, .01, .22),
        color("brickColor", "Brick", "#ab5541"), color("mortarColor", "Mortar", "#c3b6a3"),
    ]},
    chainLink: {name: "Chain-link fence", fields: [
        runLength, height(.5, 4, 1.8), postSpacing, number("meshOpening", "Diamond width · m", .05, .2, .005, .085),
        color("wireColor", "Wire", "#919c9f"), color("frameColor", "Posts and rails", "#9ea8aa"),
    ]},
    woodFence: {name: "Wood fence", fields: [
        runLength, height(.4, 3, 1.1), postSpacing,
        {key: "boardStyle", label: "Board style", type: "select", value: "pointed",
            options: {pointed: "Pointed pickets", dogEar: "Dog-ear pickets", shadowbox: "Good-neighbor · alternating boards"}},
        number("boardWidth", "Board width · m", .06, .23, .005, .095),
        color("boardColor", "Boards", "#f1efe4"), color("frameColor", "Posts and rails", "#e5e1d4"),
    ]},
    railing: {name: "Metal railings", fields: [
        runLength, height(.4, 2.5, 1.05), postSpacing,
        {key: "railStyle", label: "Rail style", type: "select", value: "balusters",
            options: {balusters: "Vertical balusters", pipe: "Horizontal pipe rails"}},
        color("metalColor", "Metal", "#383d40"),
    ]},
    radioTower: {name: "Radio tower", fields: [
        height(12, 200, 60), number("baseWidth", "Foot spacing · m", 2, 20, .1, 8),
        number("bays", "Braced sections", 6, 28, 1, 14),
        color("shaftColor", "Tower paint", "#c84a31"), color("bandColor", "Contrasting bands", "#eeeae1"),
        {key: "lightsEnabled", label: "Obstruction lights", type: "checkbox", value: true},
        number("lightGain", "Light brightness multiplier", .1, 5, .1, 1),
        number("flashPeriod", "Beacon flash interval · s", .5, 5, .05, 2),
        number("flashDuration", "Beacon flash duration · s", .05, 1, .05, .5),
    ]},
    pylon: {name: "Transmission pole or tower", fields: [
        style("towerStyle", "us", {us: "North American · stacked crossarms", horizontal: "US · horizontal single circuit",
            british: "British · three-tier lattice", ...Object.fromEntries(transmissionPresets.map(([key,,name]) => [key,name]))}),
        height(10, 90, 36), number("baseWidth", "Foot spacing · m", 2, 22, .1, 7),
        number("armSpan", "Crossarm span · m", 5, 65, .1, 17),
        number("shaftDiameter", "Pole base diameter · m", .3, 4, .05, 1.2),
        number("armLevels", "Crossarm levels", 1, 3, 1, 3),
        number("bays", "Braced sections", 4, 14, 1, 8), color("steelColor", "Steel", "#788287"),
        color("woodColor", "Timber", "#866544"),
    ]},
    pole: {name: "Telegraph pole", fields: [
        style("poleStyle", "crossarm", {crossarm: "North American · timber crossarms",
            british: "British · timber with steel crossarm", vaulted: "French · concrete with vaulted crossarm"}),
        height(4, 22, 10), number("poleDiameter", "Butt diameter · m", .15, .8, .01, .34),
        number("armSpan", "Crossarm span · m", 1.5, 5, .1, 3.2),
        number("armLevels", "Crossarm levels", 1, 3, 1, 2), number("pins", "Insulators per side", 1, 5, 1, 3),
        color("woodColor", "Timber", "#795d45"), color("concreteColor", "Concrete", "#a39e94"),
    ]},
    chimney: {name: "Industrial chimney", fields: [
        height(5, 180, 44), number("baseDiameter", "Base diameter · m", 1, 18, .1, 4.2),
        number("topRatio", "Top / base diameter", .35, .95, .01, .64),
        number("bands", "Contrasting bands", 0, 6, 1, 3),
        color("shaftColor", "Shaft", "#aa5842"), color("bandColor", "Bands", "#e6dfce"),
    ]},
    cooling: {name: "Natural-draft cooling tower", fields: [
        height(15, 200, 82), number("baseDiameter", "Base diameter · m", 12, 160, .5, 62),
        number("throatRatio", "Throat / base diameter", .42, .80, .01, .57),
        number("throatLevel", "Throat height · %", 60, 85, 1, 75), color("shellColor", "Concrete", "#b4b1a5"),
    ]},
    tree: {name: "Tree", fields: [
        {key: "treeForm", label: "Growth habit", type: "select", value: "oak",
            options: {oak: "Spreading oak", pine: "Conifer", palm: "Feather palm"}},
        height(2, 45, 12), number("crownWidth", "Crown width · m", 1, 28, .1, 13),
        number("density", "Crown density", 1, 5, 1, 3), seed,
        color("woodColor", "Bark", "#645044"), color("leafColor", "Foliage", "#587340"),
    ]},
    // Buildings. The four shape keys width, length, height and roofRise are the ones that Add
    // Building sets from its handles (src/nodes/CNodeSynthBuildingProcedural.js).
    archedHangar: {name: "Arched hangar", fields: [
        ...buildingBox(120, 60, 7, 9),
        number("bays", "Arched bays", 1, 16, 1, 4),
        {key: "archProfile", label: "Arch profile", type: "select", value: "segment",
            options: {segment: "Circular segment", ellipse: "Half ellipse"}},
        number("endEave", "End-wall eave · m (0 = the wall height; lower: the outer vaults carry on down)", 0, 300, .05, 0),
        number("plinthHeight", "Brick plinth · m", 0, 10, .05, 2.6),
        number("doorHeight", "Doors on the front end · m (0 = none)", 0, 40, .1, 0),
        color("wallColor", "Wall cladding", "#d3d1c4"), color("plinthColor", "Plinth", "#86503f"),
        color("roofColor", "Roof", "#a2a39c"), color("doorColor", "Doors", "#7d8284"),
    ]},
    ribbedTower: {name: "Ribbed high-rise", fields: [
        ...floors(48,48,50,3.8,12,160).map(f => f.key === "roofRise" ?
            {...f, max:250, label:"Roof feature height · m"} : f),
        {key:"crown",label:"Roof feature",type:"select",value:"deck",options:{deck:"Viewing deck",mast:"Antenna mast"}},
        number("chamfer","Corner cutback · m",0,12,.05,1.5),
        number("ribSpacing","Rib spacing · m",.5,6,.01,1.2),
        number("openingFraction","Opening width · fraction of bay",.2,.85,.001,.5),
        number("typicalStoreyHeight","Office story · m (0 = uniform)",0,8,.001,0),
        number("servicePairHeight","Service pair · m (0 = two stories)",0,24,.001,0),
        number("windowHeight","Window height · fraction of story",.1,1,.01,.82),
        number("glassSetback","Glass setback · m",.05,1,.001,.28),
        number("windowFrame","Glass border in Sitrec · m",0,.2,.001,0),
        number("glassReflection","Sky and ground tint in Sitrec",0,1,.01,0),
        number("firstBand","First service floor",1,160,1,7),
        number("bandInterval","Service floor interval",4,160,1,30),
        color("wallColor","Ribs","#c6c5bd"), color("windowColor","Glass","#435669"),
        color("lobbyColor","Entrance glass","#344454"),
        color("bandColor","Service floors","#545c65"), color("roofColor","Roof","#737a80"),
    ]},
    plaza: {name:"Fountain plaza", fields:[
        ...buildingBox(80,80,1,6),
        number("basinRadius","Basin radius · m",1,50,.1,9),
        color("wallColor","Stone","#9c9487"), color("roofColor","Paving","#c6beb3"),
        color("waterColor","Pool","#495b62"), color("metalColor","Sculpture","#b58448"),
    ]},
    officeBlock: {name: "Office block", fields: [
        ...floors(30,12,3,3.5,0,160),
        {...roofStyle, options:{...roofStyle.options, truncated:"Truncated pyramid", dome:"Dome", stepped:"Stepped pyramid"}},
        number("clearance","Open base below walls · m",0,50,.1,0),
        number("parapet", "Parapet (flat roof) · m", 0, 3, .05, .6),
        number("windowSpacing", "Window spacing · m", .8, 12, .05, 2.7),
        number("windowWidth", "Window width · fraction of spacing", .1, 1, .01, .6),
        number("windowHeight", "Window height · fraction of story", .1, .95, .01, .5),
        number("ribbonCount", "First edge · center windows (0 = standard)", 0, 160, 1, 0),
        number("ribbonEnds", "First edge · windows at each end", 0, 20, 1, 2),
        number("ribbonHeight", "First edge · framed height · m", .2, 6, .01, 2),
        number("ribbonFrame", "First edge · frame width · m", .01, .4, .001, .08),
        color("ribbonTrim", "First edge · end panels", "#c1b59f"),
        color("ribbonMetal", "First edge · frames", "#35383a"),
        number("litFraction", "Lit windows · fraction", 0, 1, .01, .15), seed,
        color("wallColor", "Walls", "#e4e0d6"), color("bandColor", "Bands between window rows", "#e4e0d6"),
        color("windowColor", "Glass", "#262c31"), color("litColor", "Lit glass", "#ffd8a0"),
        color("roofColor", "Roof", "#55585a"),
    ]},
    house: {name:"Residential building",note:"Wall height is the number of stories times the height of one story. Set the roof rise to zero for a flat roof.",fields:[
        ...residentialFloors(13,10,2,2.9,2.5,6),
        {key:"housePlan",label:"Plan",type:"select",value:"single",options:{
            single:"Single block",shed:"Garden shed",split:"Split level",estate:"Center and two wings"}},
        houseRoof,
        number("porch","Porch width · %",0,100,1,40),
        number("dormers","Front dormers",0,6,1,0),
        {key:"chimney",label:"Brick chimney",type:"checkbox",value:true},
        {key:"shutters",label:"Shutters",type:"checkbox",value:true},
        ...residentialWindows,...residentialColors,
    ]},
    garage: {name:"Detached garage",note:"Set the width across the doors. Additional stories sit above the garage.",fields:[
        ...residentialFloors(6.8,7,1,2.8,1.65,3),
        {...houseRoof,value:"front"},
        number("garageBays","Garage doors",1,4,1,2),
        number("doorHeight","Door height · m",1.5,5,.05,2.15),
        {key:"garageStyle",label:"Door style",type:"select",value:"panel",options:{
            panel:"Raised panels",slats:"Horizontal slats",carriage:"Carriage doors"}},
        {key:"doorWindows",label:"Door windows",type:"checkbox",value:true},
        {key:"sideDoor",label:"Side entry",type:"checkbox",value:true},
        {key:"garageWindows",label:"Ground floor windows",type:"checkbox",value:true},
        ...residentialWindows,...residentialColors.map(field=>field.key==="doorColor" ?
            {...field,label:"Doors",value:"#e1dfd3"} : field),
    ]},
    warehouse: {name: "Warehouse or shed", fields: [
        ...buildingBox(30, 50, 7, 3),
        roofStyle, number("plinthHeight", "Plinth · m", 0, 10, .05, 1),
        number("doorCount", "Doors on the front end", 0, 12, 1, 2),
        number("doorWidth", "Door width · m", .8, 300, .1, 5),
        number("doorHeight", "Door height · m", 1, 60, .1, 5),
        color("wallColor", "Wall cladding", "#b9bcb8"), color("plinthColor", "Plinth", "#8c8c86"),
        color("roofColor", "Roof", "#6d7275"), color("doorColor", "Doors", "#5b6266"),
    ]},
    boulder: {name: "Boulder", fields: [
        height(.3, 15, 2), number("width", "Width · m", .3, 24, .1, 3.4),
        number("depth", "Depth · m", .3, 24, .1, 2.6),
        number("irregularity", "Surface irregularity", 0, 1, .01, .65), seed,
        color("stoneColor", "Stone", "#8e877a"),
    ]},
};

export const isGroundObject = p => p.vehicleType === "ground";
export const groundKind = p => Object.hasOwn(forms, p.groundKind) ? p.groundKind : "pylon";
export const groundShapeGroup = p => ({...forms[groundKind(p)], open: true});
export const groundShapeGroups = p => forms[groundKind(p)].groups ?? [groundShapeGroup(p)];

function preset(id, name, kind, group, parameters = {}, region = kind === "pylon" ? "US" : "General") {
    return {id: "ground-" + id, name, category: "Ground objects · " + group,
        region, parameters: {vehicleType: "ground", groundKind: kind, ...parameters}};
}
function home(id,name,width,length,storeys,storeyHeight,roofRise,options) {
    return preset(id,name,"house","Buildings",{width,length,storeys,storeyHeight,roofRise,...options});
}
function garage(id,name,width,length,garageBays,roofRise,options) {
    return preset("garage-"+id,name,"garage","Garages",{width,length,garageBays,storeys:1,storeyHeight:2.8,roofRise,
        litFraction:0,thermalPower:0,...options});
}

export const GROUND_PRESETS = [
    ...PERSON_PRESETS,
    ...ANIMAL_PRESETS,
    preset("pylon", "US high-voltage transmission pylon", "pylon", "Utilities"),
    preset("telegraph-pole", "Wooden telegraph pole", "pole", "Utilities"),
    preset("horizontal-pylon", "US single-circuit horizontal pylon", "pylon", "Utilities",
        {towerStyle:"horizontal", height:48, baseWidth:12, armSpan:40}),
    preset("british-pylon", "British double-circuit lattice pylon", "pylon", "Utilities",
        {towerStyle:"british", height:45, baseWidth:9, armSpan:21}, "Europe"),
    ...transmissionPresets.map(([towerStyle,id,name,region,dimensions,reference]) =>
        ({...preset(id,name,"pylon","Utilities",{towerStyle,...dimensions},region),reference})),
    preset("british-pole", "British timber distribution pole", "pole", "Utilities",
        {poleStyle:"british", height:11, armSpan:2.9, armLevels:1}, "Europe"),
    preset("french-pole", "French concrete distribution pole", "pole", "Utilities",
        {poleStyle:"vaulted", height:12, armSpan:4.5, armLevels:1}, "Europe"),
    preset("radio-tower", "Radio tower with lights", "radioTower", "Communications"),
    preset("brick-wall", "Brick wall", "brickWall", "Walls and fences"),
    preset("chain-link-fence", "Chain-link fence", "chainLink", "Walls and fences", {postSpacing: 2.7}),
    preset("white-picket-fence", "White picket fence", "woodFence", "Walls and fences"),
    preset("brown-picket-fence", "Brown picket fence", "woodFence", "Walls and fences",
        {boardStyle: "dogEar", boardColor: "#976741", frameColor: "#795237", height: 1.2}),
    preset("good-neighbor-fence", "Good-neighbor wood fence", "woodFence", "Walls and fences",
        {boardStyle: "shadowbox", boardWidth: .145, boardColor: "#ad825a", frameColor: "#8c674a", height: 1.8}),
    preset("metal-railings", "Black metal railings", "railing", "Walls and fences"),
    preset("pipe-railings", "Galvanized metal pipe railings", "railing", "Walls and fences",
        {railStyle: "pipe", metalColor: "#9aa4a7"}),
    preset("chimney", "Industrial chimney", "chimney", "Industry"),
    preset("cooling-tower", "Natural-draft cooling tower", "cooling", "Industry"),
    preset("oak", "Spreading oak tree", "tree", "Trees"),
    preset("pine", "Pine tree", "tree", "Trees", {treeForm: "pine", height: 18, crownWidth: 7.5, leafColor: "#395e46"}),
    preset("palm", "Feather palm tree", "tree", "Trees", {treeForm: "palm", height: 11, crownWidth: 8, woodColor: "#887a64", leafColor: "#567d3f"}),
    preset("boulder", "Weathered boulder", "boulder", "Rocks"),
    preset("arched-hangar", "Arched hangar · four barrel-vault bays", "archedHangar", "Buildings"),
    preset("arched-hangar-single", "Arched hangar · one bay", "archedHangar", "Buildings",
        {width: 40, length: 50, height: 4, roofRise: 12, bays: 1, archProfile: "ellipse", plinthHeight: 1.2, doorHeight: 9}),
    home("garden-shed","Garden shed",3.4,4.6,1,2.15,1.05,{housePlan:"shed",houseRoof:"front",porch:0,chimney:false,
        shutters:false,wallColor:"#97543b",doorColor:"#89523e",roofColor:"#454942"}),
    home("tool-shed","Lean-to shed",4.5,3.1,1,2.2,.65,{housePlan:"shed",houseRoof:"mono",porch:0,chimney:false,
        shutters:false,wallColor:"#82938a",doorColor:"#56665e",roofColor:"#475355"}),
    home("cottage","Garden cottage",8.4,7.5,1,2.65,2.8,{dormers:2,porch:34,wallColor:"#ead5ad",doorColor:"#6e3936"}),
    home("bungalow","Craftsman bungalow",11.8,12.3,1,3,2.7,{houseRoof:"front",porch:84,shutters:false,wallColor:"#859787",doorColor:"#74452e"}),
    home("ranch","Ranch house",14.4,10.6,1,2.76,1.9,{porch:22,wallColor:"#cdbca4",roofColor:"#756457"}),
    home("cape-cod","Cape Cod house",13.4,10.2,1,3.1,3.55,{dormers:3,porch:0,wallColor:"#a3afb5",doorColor:"#334357"}),
    home("split-level","Split-level home",17,11.5,2,2.8,2.4,{housePlan:"split",porch:24,wallColor:"#c6c9c3",roofColor:"#535761",doorColor:"#884c40"}),
    home("suburban","Two-story suburban home",11.6,12.5,2,2.9,2.8,{houseRoof:"hip",porch:59,
        wallColor:"#dbcdb6",roofColor:"#53453c",doorColor:"#355361"}),
    home("colonial","Colonial house",15.6,11.4,2,3.05,3.3,{porch:24,dormers:3,wallColor:"#e3e2d8",roofColor:"#45494c",doorColor:"#263d4c"}),
    home("townhouse","Three-story townhouse",6.8,12,3,2.9,1.6,{houseRoof:"front",porch:36,wallColor:"#9b6653",shutters:false}),
    home("modern-house","Contemporary house",12.5,13,2,3.25,0,{porch:100,chimney:false,shutters:false,
        wallColor:"#ebe9df",trimColor:"#3b4144",doorColor:"#935938",windowSpacing:2.4}),
    home("villa","Stucco villa",21,15,2,3.2,2.7,{housePlan:"estate",houseRoof:"hip",porch:85,shutters:false,
        wallColor:"#ecdabb",roofColor:"#a45438",doorColor:"#56443a"}),
    home("mansion","Country mansion",32,19,3,3.4,4.3,{housePlan:"estate",houseRoof:"hip",porch:56,dormers:4,
        wallColor:"#d9cebb",roofColor:"#404955",doorColor:"#2a363a",windowSpacing:3.45}),
    garage("single","Single-car garage",3.9,6.4,1,1.3,{wallColor:"#a5b0ab",doorColor:"#475c62"}),
    garage("double","Two-car garage · wide door",6.5,6.7,1,1.55,{houseRoof:"hip",wallColor:"#ad856e",roofColor:"#53463c"}),
    garage("twin","Two-car garage · twin doors",6.9,7,2,1.85,{wallColor:"#dfd7c3",doorColor:"#52635d"}),
    garage("triple","Three-car garage",10.3,7.3,3,2.25,{houseRoof:"side",wallColor:"#a29683",roofColor:"#524b49"}),
    garage("modern","Modern flat-roof garage",6.4,6.8,1,0,{garageStyle:"slats",doorWindows:false,garageWindows:false,
        wallColor:"#ebe9df",trimColor:"#3b4144",doorColor:"#925639",storeyHeight:3}),
    garage("loft","Carriage garage with loft",7.6,7.8,2,2.65,{garageStyle:"carriage",houseRoof:"side",
        storeys:2,storeyHeight:2.7,wallColor:"#994f3a",doorColor:"#69503b",roofColor:"#413e3a",litFraction:.25,thermalPower:.2}),
    preset("office-block", "Flat-roof office block", "officeBlock", "Buildings"),
    preset("ribbed-tower", "Ribbed high-rise", "ribbedTower", "Buildings"),
    preset("fountain-plaza", "Fountain plaza", "plaza", "Buildings"),
    preset("banded-office", "Banded office building · low hip roof", "officeBlock", "Buildings",
        {width: 36, length: 13, storeyHeight: 3.5, roofRise: 1.6, roofStyle: "hip", storeys: 2, windowSpacing: 3.2,
            windowWidth: .55, bandColor: "#a49c90", wallColor: "#ddd7c9", roofColor: "#4c4f51"}),
    preset("apartment-block", "Apartment block", "officeBlock", "Buildings",
        {width: 40, length: 14, storeyHeight: 3, storeys: 8, windowSpacing: 3.4, windowHeight: .45, litFraction: .35,
            wallColor: "#cfc2ae", bandColor: "#cfc2ae"}),
    preset("warehouse", "Gabled warehouse", "warehouse", "Buildings"),
    preset("aircraft-hangar", "Aircraft hangar · gabled, one wide door", "warehouse", "Buildings",
        {width: 70, length: 60, height: 16, roofRise: 4, doorCount: 1, doorWidth: 62, doorHeight: 15, plinthHeight: 1.5}),
];
