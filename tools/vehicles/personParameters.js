// The controls of the Person. The lists of clothes have their names here, so that this file stays small:
// the scripted video commands use it in the startup bundle.
const number = (key, label, min, max, step, value) => ({key, label, type: "number", min, max, step, value});
const color = (key, label, value) => ({key, label, type: "color", value});
const choice = (key, label, value, options) => ({key, label, type: "select", value, options});
const check = (key, label, value) => ({key, label, type: "checkbox", value});

// The same choices drive Object Designer, GLB export and scripted observers.
export const PERSON_GROUPS = [
    {name: "Body", open: true, fields: [
        choice("sex", "Body", "male", {male: "Man", female: "Woman"}),
        number("height", "Height · m", 1.4, 2.2, .01, 1.83), number("weight", "Weight · kg", 40, 180, 1, 80),
        number("muscle", "Muscle · fraction", 0, 1, .01, .5), number("age", "Age · years", 18, 90, 1, 32),
        number("face", "Face variation", 1, 99, 1, 1), color("skinColor", "Skin", "#c78360"), color("eyeColor", "Eyes", "#5b3d25"),
        choice("hairStyle", "Hair", "short", {short: "Short", crop: "Cropped", swept: "Swept back", curly: "Curly", bob: "Chin length",
            long: "Long", ponytail: "Ponytail", bun: "Bun", bald: "Bald"}),
        color("hairColor", "Hair color", "#392d29"),
        choice("beard", "Beard", "none", {none: "None", stubble: "Stubble", mustache: "Mustache", beard: "Beard"}),
        check("glasses", "Glasses", false),
    ]},
    {name: "Clothes", open: true, fields: [
        choice("top", "Top", "jacket", {tee: "T-shirt", shirt: "Shirt, tucked in", checked: "Checked shirt", hoodie: "Hooded sweatshirt",
            jacket: "Rain jacket", puffer: "Puffer jacket", suit: "Suit, shirt and tie", coat: "Belted coat", vest: "High-visibility vest",
            coveralls: "Coveralls", uniform: "Camouflage jacket", dress: "Dress", fitted: "Sports top, close fitting"}),
        color("jacketColor", "Top color", "#bd5629"), color("shirtColor", "Shirt under the top", "#dfe5ec"), color("tieColor", "Tie", "#6d1f2b"),
        choice("bottoms", "Bottoms", "jeans", {jeans: "Jeans", trousers: "Dress trousers", cargo: "Cargo trousers", shorts: "Shorts", leggings: "Leggings", skirt: "Skirt"}),
        color("trouserColor", "Bottoms color", "#28394c"),
        choice("shoes", "Shoes", "sneakers", {sneakers: "Sneakers", boots: "Boots", leather: "Leather shoes"}), color("shoeColor", "Shoe color", "#252831"),
        choice("hat", "Hat", "none", {none: "None", cap: "Baseball cap", beanie: "Knit hat", sunhat: "Sun hat", hardhat: "Hard hat"}),
        color("hatColor", "Hat color", "#2c3e57"),
    ]},
    {name: "Pose and phone", open: true, fields: [
        check("holdingPhone", "Holding a phone", true),
        choice("orientation", "Phone orientation", "portrait", {portrait: "Portrait", landscape: "Landscape"}),
        number("reach", "Phone distance · m", .32, .59, .01, .42), number("phoneTilt", "Phone elevation · °", -55, 85, 1, 18),
        number("phoneRoll", "Phone roll · °", -45, 45, 1, 0), color("phoneColor", "Phone case", "#445665"),
        choice("armPose", "Arms without a phone", "relaxed", {relaxed: "At the sides", point: "Pointing", shade: "Shading the eyes"}),
        number("gaze", "Looking up without a phone · °", -30, 80, 1, 0),
        number("headTurn", "Head turn without a phone · °", -70, 70, 1, 0),
        number("stance", "Foot spacing · m", .2, .6, .01, .3), number("stride", "Walking stride · m", 0, 1, .05, 0),
    ]},
];
/** Skin is near body temperature and clothes are near that of the air. The heat balance is in tools/thermal/signatures.js. */
export const PERSON_THERMAL = {name: "Thermal", note: "Skin is near body temperature. Clothes are near the temperature of the air: the thicker the garment and the stronger the wind, the closer. Estimated from the heat flow of a standing person.", fields: [
    number("thermalAmbientK", "Local ambient · K", 230, 330, .5, 293), number("thermalWind", "Wind at the person · m/s", 0, 20, .1, 1),
    number("skinDeltaK", "Skin warmer or cooler · K", -15, 8, .5, 0), number("skinEmissivity", "Skin emissivity", .5, 1, .01, .97),
    number("clothingWarmth", "Clothing insulation · ×", .2, 3, .05, 1), number("clothingEmissivity", "Clothing emissivity", .3, 1, .01, .88),
    number("thermalSolarK", "Solar warming · K", 0, 40, .5, 3),
]};
export const personFields = PERSON_GROUPS.flatMap(group => group.fields);
export const personDefaults = Object.fromEntries(personFields.map(f => [f.key,f.value]));

/** Complete values. A design from before the weight control has a build instead: 1 was an average person. */
export function completePerson(values = {}) {
    const {build, ...rest} = values, p = {...personDefaults, ...rest};
    if (rest.weight === undefined && Number.isFinite(build)) p.weight = Math.min(180, Math.max(40, Math.round(23.9 * (build * p.height) ** 2)));
    return p;
}
const person = (id, name, parameters) => ({id: "ground-person" + id, name, category: "Ground objects · People", region: "General", parameters: {vehicleType: "ground", groundKind: "person", ...parameters}});
const alone = {holdingPhone: false}, woman = {sex: "female", height: 1.66, weight: 62, hairStyle: "long"};
export const PERSON_PRESETS = [
    person("", "Person", {}),
    person("-standing", "Man · rain jacket", {...alone, face: 4}),
    person("-walking", "Man · walking", {...alone, face: 9, stride: .7, top: "hoodie", jacketColor: "#5e6670", hairStyle: "swept"}),
    person("-tee-phone", "Man · T-shirt and shorts, phone", {face: 12, top: "tee", jacketColor: "#4f7a93", bottoms: "shorts", trouserColor: "#8d7c5e", hat: "cap", phoneTilt: 35}),
    person("-tee", "Man · T-shirt and jeans", {...alone, face: 6, top: "tee", jacketColor: "#8b2f2c", weight: 92, beard: "beard", hairColor: "#5a4030", skinColor: "#d9a07c"}),
    person("-pointing", "Man · pointing at the sky", {...alone, face: 21, top: "checked", jacketColor: "#8d3a34", armPose: "point", gaze: 40, beard: "stubble", age: 48}),
    person("-suit", "Man · suit", {...alone, face: 15, top: "suit", jacketColor: "#2f3644", bottoms: "trousers", trouserColor: "#2f3644", shoes: "leather", hairStyle: "swept", age: 44}),
    person("-suit-phone", "Man · suit, phone", {face: 27, top: "suit", jacketColor: "#4a4d55", bottoms: "trousers", trouserColor: "#4a4d55", shoes: "leather", tieColor: "#27416b", skinColor: "#8a5a3c", hairColor: "#17120f", orientation: "landscape"}),
    person("-worker", "Worker · high-visibility vest", {...alone, face: 18, top: "vest", jacketColor: "#d8e021", bottoms: "cargo", trouserColor: "#3f4a5c", shoes: "boots", hat: "hardhat", hatColor: "#e8c020"}),
    person("-worker-phone", "Worker · high-visibility vest, phone", {face: 30, top: "vest", jacketColor: "#ee7a1c", bottoms: "cargo", trouserColor: "#46484a", shoes: "boots", hat: "hardhat", hatColor: "#e9ecec"}),
    person("-coveralls", "Man · coveralls", {...alone, face: 33, top: "coveralls", jacketColor: "#3d5a78", shoes: "boots", hairStyle: "crop", age: 55, hairColor: "#77706a"}),
    person("-camouflage", "Man · camouflage", {...alone, face: 24, top: "uniform", jacketColor: "#6f7350", bottoms: "cargo", trouserColor: "#5f6346", shoes: "boots", shoeColor: "#6a553c", hat: "cap", hatColor: "#6f7350", hairStyle: "crop"}),
    person("-woman-phone", "Woman · puffer jacket, phone", {...woman, face: 3, top: "puffer", jacketColor: "#2f5d50", hairStyle: "ponytail", hairColor: "#6b452a", skinColor: "#dba583", phoneTilt: 45}),
    person("-woman", "Woman · hooded sweatshirt", {...alone, ...woman, face: 8, top: "hoodie", jacketColor: "#7a4a63", hairStyle: "bob"}),
    person("-dress", "Woman · dress", {...alone, ...woman, face: 5, top: "dress", jacketColor: "#3c6a8f", shoes: "leather"}),
    person("-coat", "Woman · belted coat", {...alone, ...woman, face: 14, top: "coat", jacketColor: "#b08d62", bottoms: "trousers", trouserColor: "#2c2d33", shoes: "leather", hairStyle: "bun", glasses: true, age: 58, hairColor: "#8d8780"}),
    person("-shading", "Woman · shading her eyes", {...alone, ...woman, face: 11, top: "tee", jacketColor: "#d8c25a", bottoms: "skirt", trouserColor: "#44607a", armPose: "shade", gaze: 25, hat: "none", hairColor: "#a5793f", skinColor: "#d79c78"}),
];
