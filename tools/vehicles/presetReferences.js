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
    "mil-typhoon":[
        ["Eurofighter Typhoon line drawing.svg","Side, plan and front views. Every section, joint and control surface was measured at 15.96 m length. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Eurofighter_Typhoon_line_drawing.svg"],
    ],
    "mil-j10c":[
        ["Chengdu J-10.svg","Side, plan and front views. Every section, joint and control surface was measured at 16.9 m length with the nose probe. The intake bump and the refueling probe of the J-10C are estimates. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Chengdu_J-10.svg"],
    ],
    "mil-j20":[
        ["Chengdu J-20.svg","Side, plan and front views. Sections, intakes, wing, canards and tail were measured. The drawing is older than the published size, so its length and span have separate scales. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Chengdu_J-20.svg"],
    ],
    "mil-mig21":[
        ["MiG-21bisD HRZ 3 view.jpg","Side, plan and front views. The sections, wing, tail, cone and wheels were measured at 14.7 m length without the nose probe. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:MiG-21bisD_HRZ_3_view.jpg"],
        ["Mikoyan-Gurevich MiG-21PF 3-view.svg","Panel joints and control surfaces.","https://commons.wikimedia.org/wiki/File:Mikoyan-Gurevich_MiG-21PF_3-view.svg"],
    ],
    "mil-j7":[
        ["Pakistan Air Force Chengdu F-7PG inflight · photo","An export version from the side and from below: nose, canopy, spine and cranked wing. The nose and the probe give the same scale.","https://commons.wikimedia.org/wiki/File:Pakistan_Air_Force_Chengdu_F-7PG_inflight.jpg"],
        ["MiG-21bisD HRZ 3 view.jpg","The rear fuselage and the tail that both aircraft share. The paint and the markings are approximate.","https://commons.wikimedia.org/wiki/File:MiG-21bisD_HRZ_3_view.jpg"],
    ],
    "mil-ah1z":[
        ["Bell AH-1Z Viper Line Drawing.svg","Side, plan and front views. The published 17.77 m length over the turning rotors sets the scale. Stores and lamps are placed by eye. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Bell_AH-1Z_Viper_Line_Drawing.svg"],
    ],
    "mil-uh1y":[
        ["Bell 412 Line Drawing.svg","Cabin, doors, windows, boom, fin and skids of the related Bell 412. The UH-1Y has a longer cabin. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Bell_412_Line_Drawing.svg"],
        ["Bell UH-1Y 169283 · photo","Front view: rotor pylon, engine intakes, sensor turret, windshields and paint.","https://commons.wikimedia.org/wiki/File:Bell_UH-1Y_169283_of_USMC_HMLA-773_FDK_MD2.jpg"],
    ],
    "mil-ah1jiran":[
        ["Bell AH-1J SeaCobra orthographical image.svg","Side, plan and front views: hull, cockpit, engine housings, wings, tail and skids. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Bell_AH-1J_SeaCobra_orthographical_image.svg"],
        ["Cobra IRIAA Mechhed 2017 · photo","Tan paint of the Iranian army. The markings are approximate.","https://commons.wikimedia.org/wiki/File:Cobra_pilote_IRIAA_Mechhed_2017.jpg"],
    ],
    "mil-nh90":[
        ["NHIndustries NH90 orthographical image.svg","Side, plan and front views: hull, windows, engine deck, exhausts, wheels and tail. The published 19.56 m over the turning rotors sets the scale. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:NHIndustries_NH90_orthographical_image.svg"],
        ["78+31 German Army NH90 · photo","Camouflage and fin shape. The pattern is approximate.","https://commons.wikimedia.org/wiki/File:78%2B31_German_Army_NHIndustries_NH90_TTH_ILA_Berlin_2016_04.jpg"],
    ],
    "mil-c295":[
        ["EADS CASA C-295.svg","Side and plan views. Sections, windows, nacelles, propellers, wing and tail were measured at 24.46 m length. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:EADS_CASA_C-295.svg"],
        ["CASA C-295, Polish Air Force · photo","Wheels, gear fairings and nacelles. The markings are approximate.","https://commons.wikimedia.org/wiki/File:CASA_C-295,_Polish_Air_Force_(012),_Radom_Air_Show,_20230826_1453_9447.jpg"],
    ],
    "mil-su25":[
        ["Suchoi Su-25.svg","Side, plan and front views. Every section, joint and control surface was measured at 15.53 m length with the nose probes. The camouflage is approximate. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Suchoi_Su-25.svg"],
    ],
    ...Object.fromEntries(["mil-rafalec","mil-rafaleb"].map(id => [id,[
        ["Dassault Rafale 3-view line drawing.svg","Side, plan and front views of the two-seat version. Every section, joint and control surface was measured at 15.27 m length. The single-seat canopy is an estimate from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Dassault_Rafale_3-view_line_drawing.svg"],
    ]])),
    "mil-c17":[
        ["McDonnell Douglas C-17A Globemaster III 3-view line drawing.png","Side, plan and front views with printed dimensions. Every section, engine, wing and tail position was measured from it. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_C-17A_Globemaster_III_3-view_line_drawing.png"],
    ],
    "mil-an26":[
        ["Antonov An-24 3-view line drawing.svg","Side and plan views of the An-24, which has the same nose, wing, engines and fin. The rear fuselage with the ramp is an estimate from photographs of the An-26. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Antonov_An-24_3-view_line_drawing.svg"],
    ],
    ...Object.fromEntries(["mil-su24","mil-iran-su24"].map(id => [id,[
        ["Sukhoi Su-24 3-view line drawing.png","Small side, plan and front views. The published length and span set separate scales, because the drawing is 12% too wide. Cockpit, exhausts and paint come from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Sukhoi_Su-24_3-view_line_drawing.png"],
    ]])),
    "mil-mirage2000":[
        ["Dassault Mirage 2000C 3-view line drawing.gif","Side, plan and front views with the wheels: sections, intakes, wing and fin. The camouflage pattern is approximate. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Dassault_Mirage_2000C_3-view_line_drawing.gif"],
    ],
    "mil-mig23":[
        ["Mikoyan-Gurevich MiG-23MF 3-view.svg","Side, plan and front views, with one wing forward. Every section, joint and control surface was measured at 16.7 m length. The camouflage is approximate. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Mikoyan-Gurevich_MiG-23MF_3-view.svg"],
    ],
    "mil-mig31":[
        ["Mikoyan MiG-31 3-view.svg","Side, plan and front views. Every section, joint and control surface was measured at 22.69 m length, and the drawing then has the published span. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Mikoyan_MiG-31_3-view.svg"],
    ],
    "mil-su57":[
        ["Sukhoi T-50 3-view.svg","Side, plan and front views of the prototype. Sections, wing, tail and engines were measured at 20.1 m length. The camouflage is approximate. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Sukhoi_T-50_3-view.svg"],
    ],
    "mil-f22":[
        ["Lockheed Martin F-22A Raptor 3-view.png","Side, plan and front views. Sections, intakes, wing, tail and nozzles were measured at 18.9 m length. The camouflage is approximate. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Lockheed_Martin_F-22A_Raptor_3-view.png"],
    ],
    ...Object.fromEntries(["mil-f4","mil-iran-f4"].map(id => [id,[
        ["McDonnell Douglas F-4E Phantom II 3-view.svg","Side, plan and front views. Every section, joint and control surface was measured at 19.2 m length. The camouflage patterns are approximate. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_F-4E_Phantom_II_3-view.svg"],
    ]])),
    "mil-b1b":[
        ["Rockwell B-1B Lancer 3-view line drawing.png","Small side, plan and front views: outline, wing, engine housings and tail at 44.5 m length. Cockpit windows and small parts follow photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Rockwell_B-1B_Lancer_3-view_line_drawing.png"],
    ],
    "mil-b2":[
        ["Northrop B-2 3-view line drawing.png","Small top, side, front and bottom views with printed dimensions: outline, cockpit, engine humps and wheels. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Northrop_B-2_3-view_line_drawing.png"],
    ],
    "mil-b52h":[
        ["Boeing B-52 Stratofortress 3-view.svg","Side, plan and front views: fuselage, wing, pods, tail and wheels. Its widths have their own scale. Chin sensors, tanks and paint follow photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Boeing_B-52_Stratofortress_3-view.svg"],
    ],
    "mil-c5m":[
        ["Lockheed C-5 Galaxy 3-view line drawing.jpg","Side, plan and front views with the wheels: sections, wing, engines and tail at 75.3 m length. The longer engine housings of the M version follow photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Lockheed_C-5_Galaxy_3-view_line_drawing.jpg"],
    ],
    "mil-tu160":[
        ["Tupolev Tu-160 3-view graphic.svg","Side, plan and front views with the wheels. Every section, joint and control surface was measured at 54.1 m length. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Tupolev_Tu-160_3-view_graphic.svg"],
    ],
    "mil-tu95":[
        ["Tupolev Tu-95MS 3-view.svg","Side, plan and front views. Every section, nacelle, propeller and control surface was measured at 49.13 m length with the refueling probe. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Tupolev_Tu-95MS_3-view.svg"],
    ],
    "mil-an124":[
        ["Antonov An-124 3-view.svg","Side, plan and front views with the wheels: sections, wing, engines, gear and tail at 69.1 m length. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Antonov_An-124_3-view.svg"],
    ],
    "mil-aw101":[
        ["AugustaWestland AW101 3-view drawing.svg","Side, plan and front views: hull, windows, engine deck, wheels and tail. The published fuselage length sets the scale. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:AugustaWestland_AW101_3-view_drawing.svg"],
    ],
    "mil-ka27":[
        ["Kamov Ka-27 orthographical image.svg","Side, plan and front views: hull, windows, engine deck, mast, wheels and tail. The published fuselage length sets the scale. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Kamov_Ka-27_orthographical_image.svg"],
    ],
    "mil-h225m":[
        ["EC 225 Line Drawing.svg","Side, plan and front views of the civil version: hull, windows, engine deck, wheels and tail at the 16.2 m rotor diameter. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:EC_225_Line_Drawing.svg"],
    ],
    "mil-ch53k":[
        ["Sikorsky CH-53 Sea Stallion 3-view line drawing.png","Small side, plan and front views of an earlier version: hull, engine housings, windows and tail. The engines, side fairings, canted fin and rotor of the K are estimates from photographs and published sizes. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Sikorsky_CH-53_Sea_Stallion_3-view_line_drawing.png"],
    ],
    "mil-aw159":[
        ["Westland Lynx AH.1 3-view line drawing.png","Small side, plan and front views of the Lynx: cabin, engine deck, boom and rotor. The nose, fin, tailplane and wheels of the AW159 are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Westland_Lynx_AH.1_3-view_line_drawing.png"],
    ],
    "mil-z8":[
        ["Aérospatiale SA 321 Super Frelon 3-view line drawing.png","Small side, plan and front views of the Super Frelon, which the Z-8 copies: hull, windows, engine deck, floats and tail. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:A%C3%A9rospatiale_SA_321_Super_Frelon_3-view_line_drawing.png"],
    ],
    ...Object.fromEntries(["mil-yak130","iran-yak130"].map(id => [id,[
        ["Yakolev Yak-130D 3-view.svg","Side, plan and front views: hull, canopy, intakes, wing, tail and wheels. The published length starts at the radome. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Yakolev_Yak-130D_3-view.svg"],
    ]])),
    "mil-m346":[
        ["Yakolev Yak-130D 3-view.svg","The shared design of hull, wing and tail, at the published length of the M-346. The nose, the wingtips and the paint are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Yakolev_Yak-130D_3-view.svg"],
    ],
    "mil-gripenc":[
        ["Saab JAS 39 Gripen 3-view.svg","Side, plan and front views: hull, canopy, intakes, canards, wing, fin and wheels. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Saab_JAS_39_Gripen_3-view.svg"],
    ],
    "mil-gripene":[
        ["Saab JAS 39 Gripen 3-view.svg","The shape of the C, at the published length and span of the E. The wing roots, the main wheels and the search sensor are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Saab_JAS_39_Gripen_3-view.svg"],
    ],
    "mil-tornado":[
        ["Panavia Tornado IDS 3-view line drawing.svg","Side, plan and front views: hull, canopy, intakes, wing with its forward sweep, tail and exhausts. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Panavia_Tornado_IDS_3-view_line_drawing.svg"],
    ],
    "mil-harrier":[
        ["McDonnell Douglas AV-8B Harrier II 3-view line drawing.png","Small side, plan and front views of the AV-8B, which is the same design: hull, intakes, wing, tail and pods. The sensor nose is an estimate from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:McDonnell_Douglas_AV-8B_Harrier_II_3-view_line_drawing.png"],
    ],
    "mil-jaguar":[
        ["SEPECAT Jaguar 3-view line drawing.png","Small side, plan and front views: hull, canopy, intakes, wing, tail and exhausts. The laser nose is an estimate from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:SEPECAT_Jaguar_3-view_line_drawing.png"],
    ],
    "mil-hawk":[
        ["BAe Hawk 100 three-view silhouette.png","Small side and plan silhouettes of the export version with the same hull: outline of hull, canopy, wing and tail. Intakes and canopy frames are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:BAe_Hawk_100_three-view_silhouette.png"],
    ],
    "mil-h6k":[
        ["Tupolev Tu-16 3-view line drawing.png","Small side, plan and front views of the Tu-16, which the H-6 copies: hull, wing, engine housings and tail. The nose, intakes, turret and pylons of the K are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Tupolev_Tu-16_3-view_line_drawing.png"],
    ],
    "mil-a50":[
        ["Beriev A-50 3-view line drawing.png","Small side, plan and front views: hull, radar dome, wing, engine pods, gear fairings and tail. The published span sets the scale. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Beriev_A-50_3-view_line_drawing.png"],
    ],
    ...Object.fromEntries(["mil-il76","mil-il78"].map(id => [id,[
        ["Beriev A-50 3-view line drawing.png","Small side, plan and front views of the radar version of the same airframe. The glazed nose, the tail turret and the tanker pods are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Beriev_A-50_3-view_line_drawing.png"],
    ]])),
    ...Object.fromEntries(["mil-f14","iran-f14"].map(id => [id,[
        ["Grumman F-14 Tomcat.png","Small side, plan and front views: hull, canopy, intakes, wing with its forward sweep, tail and exhausts. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Grumman_F-14_Tomcat.png"],
    ]])),
    "mil-u2":[
        ["Lockheed U-2 0014.jpg","Side, plan and front views of the TR-1: hull, intakes, wing with its pods, tail and wheels. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Lockheed_U-2_0014.jpg"],
    ],
    "mil-pc7iran":[
        ["Pilatus PC-7 3 vues.gif","Small side, plan and front views: hull, canopy, wing, tail, propeller and wheels. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Pilatus_PC-7_3_vues.gif"],
    ],
    "mil-mi28":[
        ["Mil Mi-28 schema.png","Small side, plan and front views: hull, cockpit, engine nacelles, stub wings, tail and wheels. The published fuselage length sets the scale. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Mil_Mi-28_schema.png"],
    ],
    "mil-e2d":[
        ["Grumman E-2C Hawkeye 0014.svg","Side, plan and front views of the E-2C, which has the same airframe: hull, dome, wing, nacelles and tail. The propellers of the D follow photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Grumman_E-2C_Hawkeye_0014.svg"],
    ],
    "mil-kc135":[
        ["C135-FR - illustration.svg","Side view: hull, flight deck, engines, boom fairing and fin. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:C135-FR_-_illustration.svg"],
        ["Boeing 707 3-view.svg","Plan and front views of the related 707: angles of the wing and the tail. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Boeing_707_3-view.svg"],
    ],
    "mil-e3":[
        ["Boeing 707 3-view.svg","Side, plan and front views of the airliner that it comes from: hull, wing and tail at the published span. The dome, its struts and the engines are estimates from photographs and published sizes. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Boeing_707_3-view.svg"],
    ],
    "mil-v22":[
        ["Bell Boeing MV-22 Osprey line drawing.svg","Side, plan and front views in forward flight and in hover: hull, wing, pods, rotors and tail. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Bell_Boeing_MV-22_Osprey_line_drawing.svg"],
    ],
    "mil-mi26":[
        ["Mil Mi-26 Line Drawing.svg","Side, plan and front views: hull, windows, engine deck, wheels and tail. The published fuselage length sets the scale. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Mil_Mi-26_Line_Drawing.svg"],
    ],
    "mil-tiger":[
        ["Eurocopter Tigre illustration.svg","Side view: hull, canopy panes, engine housing, rotor position and fin. Widths, wings, tailplane and wheels are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Eurocopter_Tigre_illustration.svg"],
    ],
    "mil-z10":[
        ["WZ-10 helicopter.png","Side view line drawing: hull, canopy, nacelle, rotor position, wheels and fin. Widths and stub wings are estimates from photographs. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:WZ-10_helicopter.png"],
    ],
    "mil-z19":[
        ["Harbin Z-19 helicopter (cropped).jpg","Side photograph: outline of hull, canopy, engine deck, fin and wheels. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Harbin_Z-19_helicopter_(cropped).jpg"],
    ],
    "mil-ka52":[
        ["Russian Air Force Kamov Ka-52 Maksimov.jpg","Side photograph: outline of hull, canopy, nacelle, rotors, tail and wheels. Widths and wings are estimates from other photographs. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Russian_Air_Force_Kamov_Ka-52_Maksimov.jpg"],
    ],
    "mil-k8":[
        ["19334 Hongdu K-8W Karakorum Bangladesh - Air Force VGHS.jpg","Side photograph: outline of hull, canopy, intake, fin and wheels. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:19334_Hongdu_K-8W_Karakorum_Bangladesh_-_Air_Force_VGHS.jpg"],
    ],
    "mil-l15":[
        ["Hongdu L-15 Falcon.jpg","Side photograph: outline of hull, canopy, intake, fin and wheels. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Hongdu_L-15_Falcon.jpg"],
    ],
    "mil-jh7a":[
        ["Jh-7a naval yt.png","Side photograph: outline of hull, canopy, fins and wheels. Widths, intakes and wing plan are estimates from other photographs. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Jh-7a_naval_yt.png"],
    ],
    "mil-j8":[
        ["Shenyang J-8I and J-8II.png","Plan silhouette of the J-8II: hull, intakes, wing and tail. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Shenyang_J-8I_and_J-8II.png"],
        ["Shenyang J-8II ACT 1-48 scale model at COMIDAY 30 20260808124429.jpg","Side photograph of a scale model of the same airframe: hull, canopy, fin and wheels. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Shenyang_J-8II_ACT_1-48_scale_model_at_COMIDAY_30_20260808124429.jpg"],
    ],
    ...Object.fromEntries(["mil-y20","mil-yy20"].map(id => [id,[
        ["Chinese Air Force, 20041, Xian Y-20A (framed).jpg","Side photograph: outline of hull, wing fairing, gear fairing, engines and fin. Widths, wing plan and tanker pods are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Chinese_Air_Force,_20041,_Xian_Y-20A_(framed).jpg"],
    ]])),
    "mil-pc21":[
        ["RAAF Roulette (A54-034) Pilatus PC-21 landing at Canberra Airport.jpg","Side photograph: outline of hull, canopy, exhaust, propeller and wheels. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:RAAF_Roulette_(A54-034)_Pilatus_PC-21_landing_at_Canberra_Airport.jpg"],
    ],
    "mil-z20":[
        ["Z-20KA helihoisting vehicle at CCAS2023 (20230724130019).jpg","Side photograph: rotor pylon, engine housing, rear fairings and tail. The hull is that of the measured UH-60M, which it closely follows. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Z-20KA_helihoisting_vehicle_at_CCAS2023_(20230724130019).jpg"],
    ],
    "mil-an12":[
        ["Antonov An-12BK, Phoenix Avia AN0792092.jpg","Side photograph of the An-12: outline of hull, nacelles, gear fairing, windows and fin. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Antonov_An-12BK,_Phoenix_Avia_AN0792092.jpg"],
    ],
    "mil-y8":[
        ["Antonov An-12BK, Phoenix Avia AN0792092.jpg","Side photograph of the An-12: outline of hull, nacelles, gear fairing, windows and fin. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Antonov_An-12BK,_Phoenix_Avia_AN0792092.jpg"],
        ["Shaanxi Y-8 (6161610759).jpg","Photograph of the Y-8 from below: wing plan, nacelles and glazed nose. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Shaanxi_Y-8_(6161610759).jpg"],
    ],
    ...Object.fromEntries(["mil-y9","mil-kj200"].map(id => [id,[
        ["Antonov An-12BK, Phoenix Avia AN0792092.jpg","Side photograph of the An-12: outline of hull, nacelles, gear fairing, windows and fin. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Antonov_An-12BK,_Phoenix_Avia_AN0792092.jpg"],
        ["KJ-500 (cropped).jpg","Photograph of the KJ-500: radar dome, pylon, nose, side pods and tail end plates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:KJ-500_(cropped).jpg"],
    ]])),
    "mil-kj500":[
        ["Antonov An-12BK, Phoenix Avia AN0792092.jpg","Side photograph of the An-12: outline of hull, nacelles, gear fairing, windows and fin. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Antonov_An-12BK,_Phoenix_Avia_AN0792092.jpg"],
        ["KJ-500 (cropped).jpg","Photograph of the KJ-500: radar dome, pylon, nose, side pods and tail end plates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:KJ-500_(cropped).jpg"],
    ],
    ...Object.fromEntries(["mil-p3","iran-p3"].map(id => [id,[
        ["20181208 JMSDF Lockheed P-3 Orion landing Naha Air Show 2018-44.jpg","Side photograph: outline of hull, nacelle, windows, fin, boom and wheels. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:20181208_JMSDF_Lockheed_P-3_Orion_landing_Naha_Air_Show_2018-44.jpg"],
    ]])),
    "mil-atlantic2":[
        ["Dassault-Breguet Atlantique 2, France - Navy JP7415097.jpg","Side photograph: outline of hull, nacelle, windows, fin, boom and wheels. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Dassault-Breguet_Atlantique_2,_France_-_Navy_JP7415097.jpg"],
    ],
    "mil-c27j":[
        ["Takeoff of a C-27J Spartan.jpg","Side photograph of a climbing aircraft: outline of hull, nacelle, gear fairing, windows and fin. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Takeoff_of_a_C-27J_Spartan.jpg"],
    ],
    "mil-a400m":[
        ["Airbus A400M.svg","Colored side drawing: hull, windows, wing fairing, propellers, gear and fin. Widths and wing plan are estimates. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Airbus_A400M.svg"],
    ],
    "mil-tu22m3":[
        ["Tupolev Tu-22M3 at Farnborough 1992 airshow.jpg","Side photograph: outline of hull, intake, fin and wheels. Widths and wing plan are estimates from other photographs. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Tupolev_Tu-22M3_at_Farnborough_1992_airshow.jpg"],
    ],
    "mil-globaleye":[
        ["Globaleye (53063401761) (cropped).jpg","Side photograph: outline of hull, radar beam, fairings, engine and tail. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Globaleye_(53063401761)_(cropped).jpg"],
    ],
    "mil-yasin":[
        ["Unveiling of HESA Yasin (early production model, 2019) (05).jpg","Side photograph: outline of hull, canopy, engine, fin and wheels. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Unveiling_of_HESA_Yasin_(early_production_model,_2019)_(05).jpg"],
    ],
    "mil-rq4":[
        ["7th Reconnaissance Squadron RQ-4 Global Hawk.jpg","Side photograph: outline of hull, engine housing, tail and wheels. Widths and wing plan are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:7th_Reconnaissance_Squadron_RQ-4_Global_Hawk.jpg"],
    ],
    "mil-mq9":[
        ["MQ-9 Reaper in flight 2.jpg","Side photograph: outline of hull, intake, sensor, wing root and tail. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:MQ-9_Reaper_in_flight_2.jpg"],
    ],
    "mil-wingloong2":[
        ["Ударный китайский БПЛА Wing Loong II - МАКС-2017 02.jpg","Photograph: nose, sensor, wing, gear and V-tail. Dimensions are published or estimated. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:%D0%A3%D0%B4%D0%B0%D1%80%D0%BD%D1%8B%D0%B9_%D0%BA%D0%B8%D1%82%D0%B0%D0%B9%D1%81%D0%BA%D0%B8%D0%B9_%D0%91%D0%9F%D0%9B%D0%90_Wing_Loong_II_-_%D0%9C%D0%90%D0%9A%D0%A1-2017_02.jpg"],
    ],
    "mil-ch4":[
        ["CH-4B UAV Indonesian Air Force 051024 2.jpg","Photograph: side outline of hull, wing and tail. Dimensions are published or estimated. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:CH-4B_UAV_Indonesian_Air_Force_051024_2.jpg"],
    ],
    "mil-orion":[
        ["Orion UAV Army-2022 2022-08-20 2417.jpg","Side photograph: outline of hull, wing, tail and gear. Dimensions are published or estimated. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Orion_UAV_Army-2022_2022-08-20_2417.jpg"],
    ],
    "mil-shahed129":[
        ["Shahed 129 silhouette.png","Plan silhouette: hull, wing, tail and propeller. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Shahed_129_silhouette.png"],
        ["Shahed 129.jpg","Photograph: nose, sensor, stores, gear and paint. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Shahed_129.jpg"],
    ],
    "mil-mohajer6":[
        ["Mohajer-6 (2).JPG","Side photograph: outline of hull, wing, booms and tail. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Mohajer-6_(2).JPG"],
    ],
    "mil-neuron":[
        ["Exposition - Les 100 ans de l'aérospatiale - Paris - 4 Octobre 2008 (2914614108).jpg","Photograph of a full-size model: plan outline, thickness and exhaust. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Exposition_-_Les_100_ans_de_l%27a%C3%A9rospatiale_-_Paris_-_4_Octobre_2008_(2914614108).jpg"],
    ],
    ...Object.fromEntries(["mil-e7","mil-p8"].map(id => [id,[
        ["Boeing 737-800 silhouette.svg","Plan silhouette of the airliner: wing, engines and tail. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Boeing_737-800_silhouette.svg"],
    ]])),
    ...Object.fromEntries([["mil-kc46","Boeing 767"],["mil-a330mrtt","Airbus A330"]].map(([id,airliner]) => [id,[
        ["Photographs of the "+airliner+" family","The hull, engines, tail and military equipment are estimates from photographs, at the published length, span and cabin size. No photograph data is imported.","https://commons.wikimedia.org/wiki/Category:"+airliner.replace(" ","_")],
    ]])),
    "mil-s70":[
        ["Photographs of the Sukhoi S-70","The plan outline, intake, exhaust and wheels are estimates from photographs, at the published length and span. No photograph data is imported.","https://commons.wikimedia.org/wiki/Category:Sukhoi_S-70_Okhotnik-B"],
    ],
    "heli-r22":[
        ["Robinson R22 beta N2584F FDK MD1.jpg","Side photograph: cabin, open engine bay, mast fairing, tail boom, fin and skids. Widths are the published cabin width. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Robinson_R22_beta_N2584F_FDK_MD1.jpg"],
    ],
    "heli-r44":[
        ["N812BZ Robinson R44 Raven II Over Waimea Canyon (53005577667).jpg","Side photograph: cabin, mast fairing, tail boom, fin and skids. Widths are the published cabin width. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:N812BZ_Robinson_R44_Raven_II_Over_Waimea_Canyon_(53005577667).jpg"],
    ],
    "heli-r66":[
        ["Robinson R66 Turbine - (S2-AGI) - BCL Aviation LTD.jpg","Side photograph: cabin, engine deck, mast fairing, tail boom, fin and skids. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Robinson_R66_Turbine_-_(S2-AGI)_-_BCL_Aviation_LTD.jpg"],
        ["R66 at RHC.jpg","Photograph from the front: windshield and door windows. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:R66_at_RHC.jpg"],
    ],
    "heli-bell206":[
        ["Bell 206A orthographical image.svg","Three-view drawing: sections, windows, engine deck, tailplane, fin, rotor and skids. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Bell_206A_orthographical_image.svg"],
    ],
    "heli-bell407":[
        ["Bell 407 orthographical image.svg","Three-view drawing: sections, windows, engine deck, tailplane, fin, rotor and skids. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Bell_407_orthographical_image.svg"],
    ],
    "heli-bell505":[
        ["Bell 505 (N505GR).jpg","Side photograph: cabin, windshield, engine deck, tail boom and fin. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Bell_505_(N505GR).jpg"],
        ["Bell 505 Jet Ranger X.jpg","Photograph from the front quarter: windshield and nose. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Bell_505_Jet_Ranger_X.jpg"],
    ],
    "heli-h125":[
        ["Eurocopter AS350 BA Écureuil (1).jpg","Side photograph: cabin, engine cowl, tail boom, fins and skids, with a nose-up angle of 4.4 degrees removed. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Eurocopter_AS350_BA_%C3%89cureuil_(1).jpg"],
    ],
    "heli-h130":[
        ["Eurocopter EC130 (aircraft) (19).jpg","Side photograph: cabin, engine cowl, boom, tail rotor duct and skids. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Eurocopter_EC130_(aircraft)_(19).jpg"],
        ["Eurocopter EC130 (aircraft) (10).jpg","Photograph from the front: windshield panes. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Eurocopter_EC130_(aircraft)_(10).jpg"],
    ],
    "heli-h135":[
        ["Eurcopter EC135 orthographical image.svg","Three-view drawing: sections, windows, engine deck, boom, tail rotor duct, end plates and skids. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Eurcopter_EC135_orthographical_image.svg"],
    ],
    "heli-h145":[
        ["Airbus Helicopter H145 2018.jpg","Side photograph: nose, cabin, windows, engine deck, boom and tail rotor duct. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Airbus_Helicopter_H145_2018.jpg"],
    ],
    "heli-h160":[
        ["F-WHFF - KHPN - 15-9-23 (2).jpg","Side photograph: cabin, engine deck, window band, tailplanes and tail rotor duct. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:F-WHFF_-_KHPN_-_15-9-23_(2).jpg"],
        ["EASA type certificate data","13.96 m fuselage length and 13.40 m rotor diameter.","https://www.easa.europa.eu/en/downloads/116309/en"],
    ],
    "heli-aw109":[
        ["Agusta A109 3-view line drawing.png","Three-view drawing: widths, tail cone and fin. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Agusta_A109_3-view_line_drawing.png"],
        ["S2-AJP - AgustaWestland AW109SP GrandNew - Serial 22395 - VGHS.jpg","Side photograph: outline and windows of the later version. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:S2-AJP_-_AgustaWestland_AW109SP_GrandNew_-_Serial_22395_-_VGHS.jpg"],
    ],
    "heli-aw139":[
        ["Agusta-Westland AW-139, Air Engiadina JP6616574.jpg","Side photograph: cabin, engine deck, boom, fin and wheels, with a nose-up angle of 6 degrees removed. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Agusta-Westland_AW-139,_Air_Engiadina_JP6616574.jpg"],
    ],
    "heli-s76":[
        ["Sikorsky S-76D drawing.svg","Side view drawing: hull, engine deck, windows, fin and tailplane. Widths are estimates. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Sikorsky_S-76D_drawing.svg"],
        ["G-TRMP Sikorsky S-76 Helicopter Cardinal Helicopter Services Ltd (40817097082).jpg","Side photograph: wheels and engine exhausts. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:G-TRMP_Sikorsky_S-76_Helicopter_Cardinal_Helicopter_Services_Ltd_(40817097082).jpg"],
    ],
    "heli-s92":[
        ["Brunei Shell Petroleum SAR Sikorsky S-92 (2).jpg","Side photograph: hull, windows, sponson, engine deck, boom and fin. Widths are estimates. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Brunei_Shell_Petroleum_SAR_Sikorsky_S-92_(2).jpg"],
    ],
    "business":[
        ["Gulfstream G500 3-view line drawing.svg","Three-view drawing of the G500 of 2003: sections, wing, winglet, engine, fin, tailplane and windows. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Gulfstream_G500_3-view_line_drawing.svg"],
    ],
    "regional":[
        ["2018 ADRIA Airways Bombardier CRJ700 S5-AAY at ZRH 01.jpg","Side photograph: hull, windows, engine, fin and wheels. The wing plan is an estimate. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:2018_ADRIA_Airways_Bombardier_CRJ700_S5-AAY_at_ZRH_01.jpg"],
    ],
    "trijet":[
        ["Dassault Falcon 900 N618CX FDK MD1.jpg","Side photograph: hull, windows, three engines, fin and wheels. The wing plan is an estimate. No photograph data is imported.","https://commons.wikimedia.org/wiki/File:Dassault_Falcon_900_N618CX_FDK_MD1.jpg"],
    ],
    "atr":[
        ["ATR family v1.0.png","Three-view drawing: sections, wing, nacelles, sponsons, fin, tailplane and windows. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:ATR_family_v1.0.png"],
    ],
    "kingair":[
        ["Beechcraft B200 King Air 3-view line drawing.gif","Three-view drawing of the shorter B200: sections, wing, nacelles, fin and tailplane. The two fuselage plugs and the winglets of the 360 are added. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Beechcraft_B200_King_Air_3-view_line_drawing.gif"],
    ],
    "dc3":[
        ["Douglas DC-3 3-view line drawing.svg","Three-view drawing: sections, wing, engines, fin, tailplane, windows and wheels. No drawing data is imported.","https://commons.wikimedia.org/wiki/File:Douglas_DC-3_3-view_line_drawing.svg"],
    ],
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
