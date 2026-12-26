// The controls of the animals and of Bigfoot. Each kind has its own sizes, coats and poses.
const number = (key, label, min, max, step, value) => ({key, label, type: "number", min, max, step, value});
const color = (key, label, value) => ({key, label, type: "color", value});
const choice = (key, label, value, options) => ({key, label, type: "select", value, options});
const check = (key, label, value) => ({key, label, type: "checkbox", value});

const PATTERNS = {solid: "One color", pale: "Pale underside", saddle: "Dark saddle", patches: "Patches", tabby: "Tabby stripes", points: "Dark legs, mane and tail", face: "White face and belly", grizzled: "Grizzled", white: "White throat, belly and tail", mask: "Dark mask and ringed tail", muzzle: "Pale muzzle"};
const pick = keys => Object.fromEntries(keys.split(" ").map(key => [key, PATTERNS[key]]));
const SIT = {stand: "Standing", walk: "Walking", sit: "Sitting"}, WALK = {stand: "Standing", walk: "Walking"};
const KINDS = {
    //        name      shoulder height     coat  mark  patterns  pattern  coat length  ears  poses  eye shine
    dog: ["Dog", [.15, 1, .58], "#b98a52", "#2a2320", "solid pale saddle patches", "pale", .25, "droop", SIT, "#b8ff9a"],
    cat: ["Cat", [.15, .45, .25], "#8b7a66", "#2b2622", "solid pale tabby patches", "tabby", .22, "up", SIT, "#9dffb0"],
    cow: ["Cow", [.7, 1.9, 1.45], "#ece7de", "#1d1a19", "solid patches face pale", "patches", .06, "side", WALK, "#b0f4ff"],
    horse: ["Horse", [.6, 2, 1.6], "#7a4526", "#17120f", "solid points patches pale", "points", .04, "up", WALK, "#a8ecff"],
    deer: ["Deer", [.5, 1.4, .95], "#a5764a", "#efe6d6", "white solid", "white", .12, "side", WALK, "#c8fff0"],
    bear: ["Bear", [.4, 1.5, .85], "#1d1a19", "#8a6a48", "muzzle solid", "muzzle", .42, "up", WALK, "#ffd98c"],
    raccoon: ["Raccoon", [.12, .4, .25], "#8b857b", "#1f1c1b", "mask", "mask", .75, "up", WALK, "#f4ffb0"],
    cougar: ["Mountain lion", [.35, 1, .68], "#b98d5f", "#2a211c", "pale solid", "pale", .16, "up", SIT, "#c9ff9e"],
    coyote: ["Coyote", [.35, .8, .58], "#94805f", "#3a332c", "grizzled pale solid", "grizzled", .55, "up", SIT, "#d8ff9c"],
};
export const animalKinds = Object.keys(KINDS);
const shine = number("eyeShine", "Eye shine · fraction", 0, 1, .05, 0), shineColor = value => color("eyeShineColor", "Eye shine color", value);
const forms = Object.fromEntries(Object.entries(KINDS).map(([kind, [name, [min, max, height], coat, mark, patterns, pattern, fur, ears, poses, glow]]) => [kind, {name, groups: [
    {name, open: true, fields: [
        number("height", "Height at the shoulder · m", min, max, .01, height), number("build", "Build", .75, 1.4, .01, 1),
        number("legLength", "Leg length · ×", .6, 1.15, .01, 1), number("muzzle", "Muzzle length · ×", .55, 1.25, .01, 1),
        choice("earStyle", "Ears", ears, {up: "Upright", droop: "Drooping", side: "Sideways"}),
        ...(kind === "cow" ? [check("horns", "Horns", false), check("udder", "Udder", true)] : []),
        ...(kind === "deer" ? [check("antlers", "Antlers", false)] : []),
    ]},
    {name: "Coat", open: true, fields: [
        choice("pattern", "Markings", pattern, pick(patterns)), color("coatColor", "Coat", coat), color("markColor", "Markings color", mark),
        number("coatLength", "Coat length · fraction", 0, 1, .01, fur), number("markSeed", "Marking variation", 1, 999, 1, 7), color("eyeColor", "Eyes", "#3a2413"), shine, shineColor(glow),
    ]},
    {name: "Pose", open: true, fields: [
        choice("pose", "Pose", "stand", poses), number("stridePhase", "Point in the stride", 0, 1, .01, .1),
        number("headPitch", "Head up or down · °", -110, 30, 1, 0), number("headTurn", "Head turn · °", -60, 60, 1, 0),
    ]},
]}]));
forms.bigfoot = {name: "Bigfoot", groups: [
    {name: "Bigfoot", open: true, fields: [
        number("height", "Height · m", 1.6, 3.2, .01, 2.3), number("build", "Build", .6, 1.2, .01, 1), number("armLength", "Arm length · ×", .9, 1.35, .01, 1.12),
        color("coatColor", "Hair", "#3d2b1e"), color("skinColor", "Face and hands", "#3a2b24"), number("coatLength", "Hair length · fraction", 0, 1, .01, .5),
        color("eyeColor", "Eyes", "#2a170c"), shine, shineColor("#ff9a6a"),
    ]},
    {name: "Pose", open: true, fields: [
        number("stride", "Walking stride · m", 0, 1.6, .05, .95), number("headTurn", "Head turn · °", -70, 70, 1, -40), number("headPitch", "Head up or down · °", -50, 40, 1, 0),
    ]},
]};
export const ANIMAL_FORMS = forms;
export const isAnimal = kind => Object.hasOwn(forms, kind);
/** The body is at its own temperature, and the coat lies between that and the air. */
export const ANIMAL_THERMAL = {name: "Thermal", note: "Eyes, nose and thinly haired skin are near body temperature. The coat is nearer to the temperature of the air. Estimated from the heat flow of a resting animal.", fields: [
    number("thermalAmbientK", "Local ambient · K", 230, 330, .5, 283), number("thermalWind", "Wind at the animal · m/s", 0, 20, .1, 1),
    number("skinDeltaK", "Bare skin warmer or cooler · K", -15, 8, .5, 0), number("coatWarmth", "Coat insulation · ×", .2, 3, .05, 1),
    number("coatEmissivity", "Coat emissivity", .5, 1, .01, .95), number("thermalSolarK", "Solar warming · K", 0, 40, .5, 0),
]};
const preset = (id, name, kind, parameters = {}) => ({id: "ground-" + id, name, category: "Ground objects · Animals", region: "General", parameters: {vehicleType: "ground", groundKind: kind, ...parameters}});
export const ANIMAL_PRESETS = [
    preset("dog", "Dog · retriever", "dog"),
    preset("dog-shepherd", "Dog · shepherd", "dog", {height: .63, pattern: "saddle", coatColor: "#a97a48", markColor: "#1c1917", earStyle: "up", coatLength: .4}),
    preset("dog-small", "Dog · small", "dog", {height: .28, legLength: .82, muzzle: .72, build: 1.12, pattern: "patches", coatColor: "#e9e2d6", markColor: "#6b4527", coatLength: .3}),
    preset("cat", "Cat · tabby", "cat"),
    preset("cat-black", "Cat · black", "cat", {pattern: "solid", coatColor: "#1a1817"}),
    preset("cow", "Cow · black and white", "cow"),
    preset("cow-brown", "Cow · brown with white face", "cow", {height: 1.35, build: 1.1, pattern: "face", coatColor: "#7a3b22", markColor: "#ece5d8", udder: false}),
    preset("cow-grazing", "Cow · grazing", "cow", {headPitch: -102, pattern: "solid", coatColor: "#1f1b19", udder: false, build: 1.08}),
    preset("horse", "Horse · bay", "horse"),
    preset("horse-gray", "Horse · gray", "horse", {pattern: "pale", coatColor: "#b9b6b0", markColor: "#6e6b68"}),
    preset("horse-grazing", "Horse · grazing", "horse", {headPitch: -106, coatColor: "#8a5230", markColor: "#8a5230"}),
    preset("coyote", "Coyote", "coyote"),
    preset("coyote-walking", "Coyote · walking", "coyote", {pose: "walk", headPitch: -34}),
    preset("deer", "Deer · doe", "deer"),
    preset("deer-buck", "Deer · buck", "deer", {height: 1.03, build: 1.08, antlers: true}),
    preset("bear", "Black bear", "bear"),
    preset("raccoon", "Raccoon", "raccoon"),
    preset("cougar", "Mountain lion", "cougar"),
    preset("bigfoot", "Bigfoot", "bigfoot"),
];
