export const isShip = p => p.vehicleType === "ship";

const designs = [
    {style: "burke", name: "Arleigh Burke-class destroyer · Flight IIA", navy: true,
        length: 155.29, beam: 20.1168, draft: 9.4488, freeboard: 4,
        description: "USS John Finn (DDG-113) belongs to this class. The model shows the stepped bridge, paired funnels, aft hangar and helicopter deck."},
    {style: "freedom", name: "LCS · Freedom-class monohull", navy: true,
        length: 118.1, beam: 17.6, draft: 4.3, freeboard: 6.2,
        finish: {hullNumber:1, hullColor:"#637487", houseColor:"#909fae", deckColor:"#50565c", disruptivePaint:true},
        description: "USS Freedom (LCS 1), with a single flared hull, stepped deckhouse and the angular paint scheme seen in 2013. Class dimensions, estimated heights."},
    {style: "independence", name: "LCS · Independence-class trimaran", navy: true,
        length: 127.6, beam: 31.6, draft: 4.3, freeboard: 10.67,
        finish: {hullNumber:2, trimaranDetails:true, hullColor:"#899199", houseColor:"#a1a8ac", deckColor:"#555961"},
        description: "A trimaran with slender side hulls, a faceted deckhouse and a broad stern flight deck."},
    {style: "nimitz", name: "Nimitz-class aircraft carrier", navy: true,
        length: 332.85, beam: 76.8, draft: 11.3, freeboard: 18,
        description: "An angled flight deck with an offset starboard island. The beam control sets the overall flight-deck width."},
    {style: "container", name: "Container ship", length: 230, beam: 32, draft: 9.8, freeboard: 8,
        description: "A merchant hull with a raised aft bridge and rows of stacked shipping containers."},
    {style: "ferry", name: "Passenger and vehicle ferry", length: 98, beam: 19, draft: 3.8, freeboard: 4.2,
        description: "A coastal ferry with long passenger decks and a forward wheelhouse."},
    {style: "tug", name: "Harbor tug", length: 30, beam: 11, draft: 4.3, freeboard: 2.1,
        description: "A short, broad working hull with high bridge windows, rubber fenders and an open stern."},
];

const dimension = (key, label, min, max, value) => ({key, label, min, max, value, step: .01, type: "number"});
const paint = (key, label, value) => ({key, label, value, type: "color"});

export const SHIP_GROUP = {name: "Hull and decks", open: true, fields: [
    {key: "shipStyle", label: "Ship silhouette", type: "select",
        options: Object.fromEntries(designs.map(d => [d.style, d.name])), value: "burke"},
    dimension("length", "Length overall · m", 5, 450, 155.29),
    dimension("beam", "Overall beam · m", 2, 100, 20.1168),
    dimension("draft", "Maximum modeled draft · m", .3, 25, 9.4488),
    dimension("freeboard", "Main deck above waterline · m", .3, 35, 4),
    {key:"hullNumber", label:"Hull number (0 hides)", type:"number", min:0, max:999, step:1, value:0},
    paint("hullColor", "Hull paint", "#64727b"), paint("houseColor", "Superstructure", "#a5afb3"),
    paint("deckColor", "Deck surface", "#545e60"),
]};

export const SHIP_PRESETS = designs.map(({style, name, navy, length, beam, draft, freeboard, description, finish}) => ({
    id: "ship-" + style, name, military: Boolean(navy), region: navy ? "US" : "civil",
    category: navy ? "US Navy ships" : "Civil ships",
    reference: {length, wingspan: beam, spanLabel: "overall beam", quality: navy ? "Class silhouette" : "Representative dimensions",
        description},
    parameters: {vehicleType: "ship", shipStyle: style, length, beam, draft, freeboard,
        ...(navy ? finish : {hullColor: style === "tug" ? "#263b45" : "#274d60",
            houseColor: style === "tug" ? "#dc9355" : "#e2e2db", deckColor: "#586862"})},
}));
