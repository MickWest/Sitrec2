export const VEHICLE_TYPES = Object.freeze({aircraft:"Fixed-wing aircraft",helicopter:"Helicopters & tiltrotors",
    fictional:"Fictional craft",light:"Lights",ship:"Ships",car:"Cars",truck:"Trucks, vans & buses",drone:"Drones",balloon:"Balloons & sky lanterns",kite:"Kites",bird:"Birds",ground:"Ground objects"});
export const VEHICLE_REGIONS = Object.freeze({civil:"Civil & general",US:"US",Europe:"Europe",China:"China",Iran:"Iran",Russia:"Russia"});

// The opening page of the Object Designer: the usual object of each type, in this order.
// Each entry is the key of a preset or a shape that is defined elsewhere. The gallery shows 8 columns and 4 rows.
export const COMMON_OBJECTS = Object.freeze(["737-800","a320","a340-300","777-300er","business","cessna","mil-fa18e","heli-h125","mil-mq9","drone-mavic3",
    "road-sedan","road-suv","road-pickup-crew","road-box-light","road-city-bus","ship-container","legacy-saucer",
    "balloon-party-red","balloon-foil-round","balloon-weather","balloon-hotair","balloon-lantern-white","kite-delta","bird-gull-herring","light-point","ground-person-tee-phone","ground-person-woman-phone","ground-dog","ground-oak","ground-ranch",
    "geometry:sphere","geometry:box"]);
export const isCommon = item => COMMON_OBJECTS.includes(item.key ?? item.id);

export function populateVehicleFilters(typeSelect, regionSelect) {
    for (const [select,prompt,options] of [[typeSelect,"All object types",VEHICLE_TYPES],[regionSelect,"All regions",VEHICLE_REGIONS]]) {
        select.replaceChildren(new Option(prompt,""));
        if (select === typeSelect) select.append(new Option("Common","common"),new Option("Legacy","legacy"));
        for (const [value,label] of Object.entries(options)) select.add(new Option(label,value));
    }
}

// Use stable IDs for related variants that cross catalog categories (e.g. NG and MAX).
// A category alone can also mix unrelated aircraft or structures.
const families = [
    [/^mil-(?:iran-)?(f14|f15|f35|f4(?!\d)|f5|mig29|su24|yak130|p3|ch47|c130)/, id => {
        const model = id.replace(/^mil-(?:iran-)?/, "").match(/^[a-z]+\d+/)[0];
        return model.replace(/([a-z]+)(\d+)/, (_, make, n) => `${make.toUpperCase()}-${n}`);
    }],
    [/^mil-(?:fa18|ea18)/,"F/A-18"], [/^mil-(?:uh60|mh60)/,"H-60"],
    [/^mil-rafale/,"Rafale"], [/^mil-gripen/,"Gripen"],
    [/^(cessna(?:-152)?|skylane)$/,"Cessna singles"], [/^bonanza/,"Beechcraft Bonanza"],
    [/^piper(?:-warrior)?$/,"Piper PA-28"],
    [/^heli-r\d/,"Robinson"], [/^heli-bell/,"Bell"], [/^heli-h\d/,"Airbus Helicopters"],
    [/^heli-aw/,"Leonardo"], [/^heli-s\d/,"Sikorsky"],
    [/^drone-anafi/,"Parrot"], [/^drone-skydio/,"Skydio"],
    [/^road-(?:box-|dump)/, id => id.startsWith("road-box") ? "Box trucks" : "Dump trucks"],
    [/^balloon-(?:party|foil)/, id => id.startsWith("balloon-party") ? "Party balloons" : "Foil balloons"],
    [/^kite-delta/,"Delta kites"], [/^kite-diamond/,"Diamond kites"], [/^kite-parafoil/,"Parafoils"],
    [/^kite-octopus/,"Octopus kites"],
];
const groundFamilies = {pylon:"Pylons",pole:"Utility poles",tree:"Trees",woodFence:"Wood fences",
    railing:"Railings",archedHangar:"Arched hangars",officeBlock:"Multi-storey buildings",warehouse:"Warehouses & hangars",
    ribbedTower:"Multi-storey buildings",plaza:"Plazas",
    house:"Houses & sheds",garage:"Garages",person:"People",dog:"Dogs",cat:"Cats",cow:"Cows",horse:"Horses",coyote:"Coyotes",deer:"Deer"};

export function vehicleFamily(preset) {
    const {id, category = "", vehicleType, parameters} = preset;
    if (!id || preset.savedId) return;
    if (category.startsWith("Boeing")) return `Boeing ${id.slice(0, 3)}`;
    if (category.startsWith("Airbus")) return /^a3(19|20|21)/.test(id) ? "Airbus A320" : `Airbus ${id.slice(0,4).toUpperCase()}`;
    if (vehicleType === "ground") return groundFamilies[parameters.groundKind];
    if (category === "Drones · Delivery") return "Delivery drones";
    if (category.startsWith("Drones · DJI")) return "DJI drones";
    if (category.startsWith("Drones · Autel")) return "Autel drones";
    const rule = families.find(([test]) => test.test(id));
    if (rule) return typeof rule[1] === "function" ? rule[1](id) : rule[1];
    const group = category.split(" · ")[1];
    if (vehicleType === "bird") return group;
    if (vehicleType === "car" || (vehicleType === "truck" && /pickups|vans|tractors|buses/.test(group)))
        return group?.charAt(0).toUpperCase() + group?.slice(1);
    if (vehicleType === "balloon") return group === "Hot-air" ? "Hot-air balloons" : group;
}

export function groupVehiclePresets(matches) {
    const groups = new Map();
    for (const item of matches) {
        const family = vehicleFamily(item);
        const key = family ?? item;
        if (!groups.has(key)) groups.set(key, {family, members:[]});
        groups.get(key).members.push(item);
    }
    return [...groups.values()].map(({family, members}) => ({family:members.length > 1 ? family : undefined, members}));
}

export function createVehicleFilter({query="",kind="",region=""} = {}) {
    const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g,"");
    const words = query.trim().split(/\s+/).map(normalize).filter(Boolean);
    return preset => {
        if (kind === "common" ? !isCommon(preset) : kind === "legacy" ? !preset.modelName :
            kind && preset.vehicleType !== kind) return false;
        if (region && (region === "civil" ? preset.military : preset.region !== region)) return false;
        if (!words.length) return true;
        const transmission = (preset.parameters ?? preset.recipe?.parameters)?.groundKind === "pylon";
        const family = vehicleFamily(preset) ?? "";
        const shortName = family.startsWith("Boeing ") ? "B"+preset.id+" B"+preset.name : "";
        const terms = transmission ? "transmission power poles towers pylons" : shortName;
        const kindName = VEHICLE_TYPES[preset.vehicleType] ?? "";
        const light = preset.parameters?.bodyStyle === "light" ? "small plane light aircraft" : "";
        const category = /^(Airbus|Boeing)/.test(preset.category) ? family : preset.category;
        const shipDescription = preset.vehicleType === "ship" ? preset.reference?.description ?? "" : "";
        const text = normalize(`${preset.name} ${category ?? ""} ${preset.region ?? ""} ${preset.reference?.quality ?? ""} ${family} ${terms} ${preset.id ?? ""} ${kindName} ${light} ${shipDescription}`);
        return words.every(word => text.includes(word));
    };
}
