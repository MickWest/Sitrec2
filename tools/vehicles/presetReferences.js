// Keep original units here when a conversion or a choice between sources
// matters. Metric target values live with each preset, never in a saved edit.
const aircraft = {
    "737-max-8-legacy": ["Boeing 737 MAX specifications","737-8 · 39.5 m length, 35.9 m span"],
    "a340-600-legacy": ["Airbus A340-500/-600 airport planning manual","A340-600 · 75.36 m length, 63.45 m span"],
    "legacy-ac690": ["Twin Commander 690 specifications","13.09 m length, 14.18 m span, 4.55 m height. The table lists 4.69 m tread and a 1.19 × 0.67 m entry door."],
    "legacy-bell206": ["Bell 206B JetRanger III · aviation unit monograph","12.11 m overall with rotor, 10.16 m rotor diameter. The 2.83 m parked height is approximate."],
    "legacy-fa18f": ["Boeing Super Hornet specifications","18.3 m length, 13.7 m span"],
    "legacy-f15": ["F-15 Eagle fact sheet","19.44 m length, 13 m span. Boeing’s linked family page shows the later EX."],
    "legacy-lear75": ["Bombardier Learjet 75 brochure","17.7 m length, 15.5 m span"],
    "legacy-mig29": ["Polish Air Force Museum · MiG-29, airframe 4109","17.32 m length, 11.36 m span"],
    "legacy-sr71": ["NASA Historical Data Book, vol. 8 · SR-71","32.73 m length, 16.94 m span"],
    "legacy-pa28": ["Piper Archer LX brochure","7.3 m length, 10.8 m span, 2.2 m height"],
    "legacy-x37": ["X-37B orbital test vehicle · public fact sheet","29 ft 3 in length, 14 ft 11 in span. Used the imperial values before rounding."],
};
const photos = {
    "737-max-8-legacy":["Comair 737-400 · paint only","https://commons.wikimedia.org/wiki/File:BA_(Comair)_B737-4S3_ZS-OAM_(25673486214).jpg"],
    "a340-600-legacy":["Air-Britain · F-WWCA demonstrator","https://abpic.co.uk/pictures/registration/F-WWCA"],
    "legacy-a10":["General Aviation News · airframe","https://generalaviationnews.com/2024/10/16/thunderbolts-lightning-a-warbird-rhapsody/"],
    "legacy-ac690":["AOPA · cabin and high wing","https://www.aopa.org/news-and-media/all-news/2016/november/pilot/quick-look-commander-690"],
    "legacy-bell206":["ATSB · cabin and tail boom","https://www.atsb.gov.au/sites/default/files/2024-06/AO-2022-048%20News%20item%20image.jpg"],
    "legacy-fa18f":["F/A-18F · two-seat profile","https://www.dvidshub.net/image/9954742/f-18-rhino-demo-team-practices-2026-nas-oceana-air-show"],
    "legacy-f15":["F-15C · single-seat profile","https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_F-15C_Eagle,_USA_-_Air_Force_AN0812786.jpg"],
    "legacy-lear75":["Aviation Week · airframe","https://aviationweek.com/business-aviation/aircraft-propulsion/bombardiers-penultimate-learjet-75-goes-carmax"],
    "legacy-mig29":["European Airshows · airframe","https://www.europeanairshows.co.uk/performers/polish-air-force-mig-29-solo-display"],
    "legacy-sr71":["SR-71 · outline","https://www.dvidshub.net/image/858004/sr-71-lasre"],
    "legacy-pa28":["JetPhotos · paint and wheel fairings","https://www.jetphotos.com/photo/11285767"],
    "legacy-x37":["Boeing · exterior","https://www.boeing.com/features/2025/12/how-this-reusable-spaceplane-shapes-learning-at-pace"],
};
const mq9 = [
    ["General Atomics · MQ-9A Block 5","36 ft length, 66 ft span. The sheet rounds these to 11 m and 20 m.","https://www.ga-asi.com/images/products/aircraft_systems/pdf/2509_MQ-9A-BLK-5_E.pdf#page=2"],
    ["MQ-9 Reaper fact sheet","36 ft length, 66 ft span, 12.5 ft height with gear. Metric targets use 0.3048 m per foot."],
    ["NASA · Ikhana","36 ft length, 66 ft span for the civil airframe.","https://espo.nasa.gov/success/aircraft/Ikhana"],
    ["General Atomics · Ikhana photo","Raised nose, fuselage profile and tail.","https://www.ga-asi.com/PhotoGallery/predator-b/Pred-B_Ikhana_InFlight_GrayButte_0313_Roll-A_17.jpg"],
    ["Jonn Cruz · MQ-9A photo","Gear, wingtip fences and finish.","https://www.jetphotos.com/photo/10882467"],
];
const navy = "Littoral Combat Ship Class (LCS) Info · General Characteristics";
const trimaran = [
    [navy,"Independence variant · 127.6 m length, 31.6 m beam, 4.3 m draft. Used the class table for both presets."],
    ["Austal · LCS 127 Independence","Alternate builder figures · 127.1 m length, 31.4 m beam, 4.5 m maximum hull draft.","https://usa.austal.com/sites/default/files/data-sheet/lcs-127-data-sheets_0.pdf"],
    ["USS Independence · broadside","Hull and upper works. Heights are estimated.","https://www.dvidshub.net/image/5139970/uss-independence-lcs-2-sails-eastern-pacific"],
    ["USS Independence · bow","Bridge and shoulders.","https://www.dvidshub.net/image/5139978/uss-independence-lcs-2-sails-eastern-pacific"],
    ["USS Independence · overhead","Flight deck layout.","https://www.navysite.de/lcs/lcs2_10.jpg"],
];
const thunderbolt = [
    ["A-10 Thunderbolt II fact sheet","53 ft 4 in length, 57 ft 6 in span. Converted from imperial because the printed metric equivalents differ."],
    ["Hill Aerospace Museum · A-10A","53 ft 4 in length, 57 ft 6 in span, 14 ft 8 in overall height. The gear-up preview has a smaller height.",
        "https://www.aerospaceutah.org/museum/our-collections/aircraft-collection/a-10a-thunderbolt-ii/"],
    ["Hill Aerospace Museum · photo","Nose cross-section, windscreen, nacelle and wheel fairings.",
        "https://www.aerospaceutah.org/wp-content/uploads/BM_Fairchild-Republic-A-10A-Thunderbolt-ll_8_web.jpg"],
    ["Fairchild_Republic_A-10_Thunderbolt_II_3-view.svg","Supplied drawing. Plan, side and front proportions for both presets. Paint and small details are illustrative."],
];
const sources = {
    "mil-a10":thunderbolt,
    "legacy-a10":[...thunderbolt,["Object Designer A/B","Five rendered silhouette comparisons. No measurements or materials imported."]],
    "legacy-fa18f":[
        ["User drawing · F/A-18F","Plan, side, front and underside proportions. Gear retracted."],
        ["Object Designer A/B","Rendered silhouette checks against the original in five views. External shapes and paint are approximate."],
    ],
    "legacy-ac690":[
        ["Twin Commander 690 · supplied plan","46 ft 6.64 in wingspan and 19 ft 9.30 in tailplane span (6.02742 m). Straight leading edge and constant center chord."],
        ["Twin Commander 690 · supplied elevations","42 ft 11.72 in long, 14 ft 11.35 in high and 5 ft 7 in body depth. Main wheel centers are 15 ft 5 in (4.699 m) apart. Overall dimensions follow the metric table."],
        ["Drawing estimates","Propeller diameter 2.36 m from the front circles and wheelbase 5.36 m from the side view. The 1 ft 2.24 in clearance label differs from the scaled circles."],
        ["User photograph · blue nacelles","Three-quarter view. Upper cockpit panes, cabin windows and blue paint."],
        ["User photograph · mountain backdrop","Side view. Nose profile, windscreen rake and gear placement."],
        ["Object Designer A/B","Five rendered views for comparison only. Geometry and paint are procedural."],
    ],
    "ship-burke":[["USS John Finn commissioning announcement","509 ft length, 66 ft beam, 31 ft navigational draft. Preset length is 155.29 m, approximately 0.15 m longer than the rounded announcement figure."]],
    "ship-nimitz":[["Pacific Fleet · carrier characteristics","332.85 m length, 40.84 m beam at waterline, 76.8 m flight deck width. Draft is a modeling value."]],
    "ship-freedom":[[navy,"Freedom variant · 118.1 m length, 17.6 m beam, 4.3 m draft."],
        ["USS Freedom · 2013","Hull, glazing and angular finish.","https://www.dvidshub.net/image/873944/uss-freedom"],
        ["USS Freedom · aerial","Aft deck and roof.","https://commons.wikimedia.org/wiki/File:USS-Freedom-rear-130222-N-DR144-367.jpg"],
        ["USS Freedom · forward view","Bow and bridge.","https://www.defensemedianetwork.com/stories/uss-freedoms-new-warpaint/"]],
    "ship-independence":trimaran,"legacy-lcs":trimaran,
    "mil-mq9":mq9,"legacy-mq9-clean":mq9,"legacy-mq9-loaded":[...mq9,
        ["Underwing shapes","Decorative estimates. No measurements taken from the original model."]],
};

export function referenceRecord(preset) {
    const {id,reference:r,parameters:p} = preset;
    if (!r || p.craftStyle==="light") return null;
    const entries = [...(sources[id] ?? [])];
    if (aircraft[id]) {
        const [title,dimensions]=aircraft[id];
        if (id==="legacy-f15") entries.push([title,dimensions]);
        else entries.unshift([title,dimensions,r.source]);
    }
    if (r.wingbeatSource) entries.push([r.wingbeatSource,"Wingbeat rate"]);
    if (photos[id]) entries.push([photos[id][0],"Visual reference",photos[id][1]]);
    if (r.source && !entries.some(row=>row[2]===r.source))
        entries.unshift([r.source.startsWith("https:") ? new URL(r.source).hostname : r.source,
            aircraft[id] || id==="mil-a10" || id==="legacy-a10" ? "Family reference" : (r.quality ?? "Catalog reference"),r.source]);
    const values = [[r.lengthLabel ?? "length",r.length],[r.spanLabel ?? "span",r.wingspan]];
    if (r.height) values.push(["height",r.height]);
    if (p.vehicleType==="ship") values.push(["draft",p.draft]);
    const dimensions = values.map(([label,value])=>label+" "+Number(value.toFixed(4))+" m").join(" · ");
    return {dimensions,values,entries,quality:r.quality ?? "Catalog dimensions"};
}

export function showReferenceRecord(element,preset,base) {
    const record = preset?.reference && referenceRecord(preset);
    element.hidden = !record;
    element.replaceChildren();
    if (!record) return;
    const summary=document.createElement("summary");
    summary.textContent="Sources and dimensions";
    element.append(summary);
    const dimensions=document.createElement("p");
    dimensions.textContent=record.quality+" · "+record.dimensions;
    element.append(dimensions);
    for(const [title,note,url] of record.entries) {
        const row=document.createElement("p"), label=document.createElement(url ? "a" : "strong");
        label.textContent=title+(url ? " ↗" : "");
        if(url) {
            label.href=new URL(url,base).href;
            label.target="_blank";
            label.rel="noopener noreferrer";
        }
        row.append(label," · "+note);
        element.append(row);
    }
}
