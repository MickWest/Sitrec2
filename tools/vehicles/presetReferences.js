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
    "mil-f16c":[
        ["Lockheed F-16A Fighting Falcon 3-view line drawing.svg","Side, front and plan views with panel joints. Every section, joint and wheel position was measured. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Lockheed_F-16A_Fighting_Falcon_3-view_line_drawing.svg"],
    ],
    "mil-mi8":[
        ["Mil Mi-17 (\"Hip\") helicopter - side view.svg","Side view. Body, housing, tail and wheel positions were measured. Widths come from published sizes. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Mil_Mi-17_(%22Hip%22)_helicopter_-_side_view.svg"],
    ],
    ...Object.fromEntries(["su30","su27","su33","su35","j11b","j15","j16"].map(id => [`mil-${id}`,[
        ["Sukhoi Su-30 3-view line drawing.svg","Side, plan and front views. The body, wing, intakes, tail and wheels of the whole Su-27 family come from it. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Sukhoi_Su-30_3-view_line_drawing.svg"],
        ["Sukhoi Su-27 3-view line drawing.svg","Shape of the single-seat canopy and the spine behind it. Canard, sensor and fin differences between versions are estimates from photographs.",
            "https://commons.wikimedia.org/wiki/File:Sukhoi_Su-27_3-view_line_drawing.svg"],
    ]])),
    "mil-su34":[
        ["Sukhoi Su-34 3-view line drawing.gif","Side, plan and front views. The nose, cockpit, spine, canards and tail boom come from it. Wing, engines and fins come from the Su-30 drawing. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Sukhoi_Su-34_3-view_line_drawing.gif"],
        ["Sukhoi Su-30 3-view line drawing.svg","The wing, intakes, engines, fins and tailplanes that the Su-34 shares with the Flanker family.",
            "https://commons.wikimedia.org/wiki/File:Sukhoi_Su-30_3-view_line_drawing.svg"],
    ],
    "mil-ah64":[
        ["McDonnell Douglas AH-64 Apache 3-view line drawing.png","Side, bottom and front views. The hull, cockpit, engine housings, wings and tail were measured with the 14.63 m rotor as the scale. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_AH-64_Apache_3-view_line_drawing.png"],
        ["AH-64E Apache Guardian (53916024226) · photo","Sight turrets, mast radar, engine inlets, lamps and paint. Stores and landing gear struts are placed by eye.",
            "https://commons.wikimedia.org/wiki/File:AH-64E_Apache_Guardian_(53916024226).jpg"],
    ],
    ...Object.fromEntries(["ch47","iran-ch47"].map(id => [`mil-${id}`,[
        ["Boeing Vertol CH-47 Chinook 3-view line drawing.png","Side, bottom and front views. The hull, pylons, fuel tanks and rotor positions were measured at 15.54 m fuselage length. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Boeing_Vertol_CH-47_Chinook_3-view_line_drawing.png"],
        id === "ch47" ? ["U.S. Army Boeing CH-47F Chinook 11-08097 · photo","Window outlines, engine intake screens, wheels and paint.",
            "https://commons.wikimedia.org/wiki/File:U.S._Army_Boeing_CH-47F_Chinook_11-08097_FDK_MD1.jpg"] :
            ["CH-47 Iran Air Force Esfahan March 2011 · photo","Camouflage colors, roundel and flag. The pattern is approximate.",
            "https://commons.wikimedia.org/wiki/File:CH-47_Iran_Air_Force_Esfahan_March_2011.png"],
    ]])),
    ...Object.fromEntries(["f15c","f15e","f15ex"].map(id => [`mil-${id}`,[
        ["McDonnell Douglas F-15 Eagle 3-view.svg","Side, bottom and front views of the two-seat version. Every section, joint and control surface was measured at 19.43 m length. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_F-15_Eagle_3-view.svg"],
        id === "f15c" ? ["McDonnell Douglas F-15C Eagle JP6632874 · photo","Single-seat canopy, two-tone gray and tail markings.",
            "https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_F-15C_Eagle,_United_States_-_US_Air_Force_(USAF)_JP6632874.jpg"] :
            ["F-15E Strike Eagle 98-0134 · photo","Dark gray finish and conformal fuel tanks. The tank sections are estimates.",
            "https://commons.wikimedia.org/wiki/File:EGUL_-_McDonnell_Douglas_F-15E_Strike_Eagle_-_United_States_Air_Force_-_98-0134_LN_(39697054513).jpg"],
    ]])),
    ...Object.fromEntries(["f5e","iran-f5e","kowsar"].map(id => [`mil-${id}`,[
        ["Northrop F-5E Tiger II 3-view.svg","Side, plan and front views. Every section, joint and control surface was measured at 14.45 m length. The span across the bare launchers is 8.13 m. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Northrop_F-5E_Tiger_II_3-view.svg"],
        ...id === "kowsar" ? [["Kowsar fighter jet · photo","Side view: the place and height of the two canopies, the intake and the wheels, with the paint. The length is that of the F-5F, 51 ft 7 in in the US Navy fact file.",
            "https://commons.wikimedia.org/wiki/File:Delivery_of_three_Kowsar_fighter_jets_to_Iranian_Air_Force_(17).jpg"]] : [],
    ]])),
    "mil-saeqeh":[
        ["HESA Saeqeh 3-view.svg","Side, plan and front views at the scale of the F-5E: box intakes, canted fins, tailplane and shorter exhausts. The other sections are those of the F-5E. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:HESA_Saeqeh_3-view.svg"],
        ["A HESA Saeqeh of IRIAF · photo","Paint and markings.","https://commons.wikimedia.org/wiki/File:A_HESA_Saeqeh_of_IRIAF.jpg"],
    ],
    ...Object.fromEntries(["mig29","iran-mig29"].map(id => [`mil-${id}`,[
        ["Mikoyan MiG-29 3-view.svg","Side, plan and front views with the wheels. Every section, joint and control surface was measured at 17.32 m length, and the span of the drawing is then 11.34 m, against 11.36 m published. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Mikoyan_MiG-29_3-view.svg"],
        id === "mig29" ? ["Soviet MiG-29 over Alaska 1989 · photo","Gray and green camouflage, stars and exhausts. The pattern is approximate.","https://commons.wikimedia.org/wiki/File:Soviet_MiG-29_over_Alaska_1989.JPEG"] :
            ["Air parade of Islamic Republic of Iran Army Day 2013 (25) · photo","Light blue, sand and green camouflage with dark fin caps. The pattern and the markings are approximate.",
            "https://commons.wikimedia.org/wiki/File:Air_parade_of_Islamic_Republic_of_Iran_Army_Day_2013_(25).jpg"],
    ]])),
    "mil-t6":[
        ["T-6A outline drawing · Federation of American Scientists","Small side, plan and front views by the manufacturer, measured at 10.16 m length. The front view gives 10.19 m of span, as published. The widths of the plan view have their own scale. No drawing data is imported.",
            "https://man.fas.org/dod-101/sys/ac/t-6.htm"],
        ["Iraq Air Force T-6A · photo","Side view: canopy frames, seats, exhaust stacks and ventral fin.","https://commons.wikimedia.org/wiki/File:Iraq_Air_Force_T-6A.jpg"],
        ["455FTS T-6A Texan II · photo","White, navy and red paint, chin intake, spinner and propeller.","https://commons.wikimedia.org/wiki/File:455FTS_T-6A_Texan_II.jpg"],
    ],
    "mil-t38":[
        ["Northrop T-38A Talon 3-view graphic.gif","NASA side, plan and front views with the wheels, measured at 14.14 m length. The drawing gives a span of 7.69 m, against 7.70 m published. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Northrop_T-38A_Talon_3-view_graphic.gif"],
        ["T-38C at Whiteman Air Force Base · photo","Paint, bare metal tail, black exhausts and markings.","https://commons.wikimedia.org/wiki/File:509bw-T-38C-whiteman-AFB.jpg"],
    ],
    "mil-fa18c":[
        ["McDonnell Douglas F-18A Hornet 3-view.gif","NASA side, plan and front views with the wheels. Every section, joint and control surface was measured at 17.07 m length and 11.43 m span. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_F-18A_Hornet_3-view.gif"],
        ["F/A-18C Hornet of VMFA-212 · photo","Paint, markings, dark strip on the root extension and fin antennas.",
            "https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_FA-18C_Hornet_of_VMFA-212_in_flight_over_the_South_China_Sea_on_8_October_2003_(6638451).jpg"],
    ],
    ...Object.fromEntries(["fa18e","ea18g"].map(id => [`mil-${id}`,[
        id === "fa18e" ? ["VFA105 AC.png","Side profile, measured at 18.31 m length, with its panel joints. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:VFA105_AC.png"] :
            ["VAQ139 NA.png","Side profile, measured at 18.31 m length: two-seat canopy, antennas and markings. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:VAQ139_NA.png"],
        ["Northrop YF-17 McDonnell Douglas FA-18 Boeing FA-18EF Super Hornet.png","Plan view. The published 13.62 m span includes wingtip missiles. The span across bare launchers, 13.05 m, is read from this drawing.",
            "https://commons.wikimedia.org/wiki/File:Northrop_YF-17_McDonnell_Douglas_FA-18_Boeing_FA-18EF_Super_Hornet.png"],
        id === "fa18e" ? ["Four Super Hornets · photo","Front view: slanted intakes, fin angle and wing droop. The wheel positions are estimates.","https://commons.wikimedia.org/wiki/File:Four_Super_Hornets.jpg"] :
            ["EA-18G Growler of VAQ-209 · photo","Wingtip receiver pods, underside and wing joints. The pod sections and the wheel positions are estimates.",
                "https://commons.wikimedia.org/wiki/File:Boeing_EA-18G_Growler_of_VAQ-209_in_flight_near_NAS_Point_Mugu,_California_(USA),_19_September_2023_(230919-N-NO326-1104).JPG"],
    ]])),
    "mil-mi24":[
        ["Mil Mi-24 HIND.svg","Side, bottom and front views. The side view was measured at 17.5 m fuselage length. The other two are 30% too wide, so their widths are scaled to the published 6.54 m wing. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Mil_Mi-24_HIND.svg"],
        ["Mil Mi-24V Hind 7353 (9309108925) · photo","Side-on photograph. Its wheelbase gives the published 4.39 m, and it confirms the heights, the windows and the wheel positions.",
            "https://commons.wikimedia.org/wiki/File:Mil_Mi-24V_Hind_7353_(9309108925).jpg"],
    ],
    "mil-f35b":[
        ["F-35B three-view.PNG","Shaded side, plan and front views, laid over the measured F-35A. The canopy, the lift-fan hump and the doors come from it. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:F-35B_three-view.PNG"],
    ],
    "mil-f35c":[
        ["F-35C three-view.PNG","Shaded side, plan and front views, laid over the measured F-35A. The wing, tailplane and fins were measured at 13.1 m span. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:F-35C_three-view.PNG"],
    ],
    ...Object.fromEntries(["c130h","c130j30","iran-c130h"].map(id => [`mil-${id}`,[
        ["Lockheed C-130J Hercules 3-view drawing.svg","Side, plan and front views with panel joints. Every section, window, joint and engine position was measured at 29.79 m length. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Lockheed_C-130J_Hercules_3-view_drawing.svg"],
        ["Lockheed C-130 Hercules 3-view.png","Four-blade propellers and wing tanks of the earlier versions. The two fuselage plugs of the J-30 are 2.54 m and 2.03 m.",
            "https://commons.wikimedia.org/wiki/File:Lockheed_C-130_Hercules_3-view.png"],
    ]])),
    "mil-uh60":[
        ["Sikorsky UH-60 Black Hawk orthographical image.svg","Side, front and plan views. Sections, windows, tail and rotor positions were measured. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Sikorsky_UH-60_Black_Hawk_orthographical_image.svg"],
        ["Sikorsky UH-60A Black Hawk 3-view line drawing.png","Public-domain drawing used to check the body taper behind the cabin.",
            "https://commons.wikimedia.org/wiki/File:Sikorsky_UH-60A_Black_Hawk_3-view_line_drawing.png"],
    ],
    "mil-mh60r":[
        ["Sikorsky UH-60 Black Hawk orthographical image.svg","The Seahawk shares the body and dynamic parts. The sensor nose, radar, launcher and tail wheel are placed by eye.",
            "https://commons.wikimedia.org/wiki/File:Sikorsky_UH-60_Black_Hawk_orthographical_image.svg"],
    ],
    "mil-f35a":[
        ["Lockheed Martin F-35A Lightning II 3-view drawing.png","Shaded side, plan and front views. Stations, sections, intake outline and panel lines were measured at 15.67 m length. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:Lockheed_Martin_F-35A_Lightning_II_3-view_drawing.png"],
        ["F-35 Lightning II · specifications","51.4 ft length, 35 ft span, 14.4 ft height, 460 ft² wing area and 22.5 ft tailplane span for the A variant.",
            "https://en.wikipedia.org/wiki/Lockheed_Martin_F-35_Lightning_II"],
    ],
    "mil-jf17":[
        ["JF-17 Thunder Blueprint (Updated).png","Five-view drawing. Stations, sections, intake outline and panel lines were measured at 14.33 m length. No drawing data is imported.",
            "https://commons.wikimedia.org/wiki/File:JF-17_Thunder_Blueprint_(Updated).png"],
        ["JF-17 Thunder · specifications","14.33 m length, 9.44 m span with wingtip missiles, 24.43 m² wing area. The 8.84 m span across bare rails is from the drawing.",
            "https://en.wikipedia.org/wiki/JF-17_Thunder"],
        ["JF-17 09-112 · photo","Gray finish, low-visibility markings, intake bump and exhaust.",
            "https://commons.wikimedia.org/wiki/File:Pakistan_Air_Force_Pakistan_JF-17_Thunder_Bidini-1.jpg"],
    ],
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
