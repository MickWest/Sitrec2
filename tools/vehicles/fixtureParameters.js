// Standalone luminaires share one parameter list across the two designers
// and the object's live controls. The old marker recipe has no lightType.
const number = (key,label,min,max,step,value,tip) => ({type:"number", key,label,min,max,step,value,tip});
export const lightTypes = {point:"Point",spot:"Spot",area:"Rectangular area"};
export const isFixture = p => p?.craftStyle === "light" && Object.hasOwn(lightTypes, p.lightType);

export function fixtureFields(type) {
    const panel = type === "area";
    return [
        {key:"lightType", label:"Light type", type:"select", value:"point", options:lightTypes},
        {key:"lampColor", label:"Color", type:"color", value:"#fff2d9"},
        {...number("intensity",panel ? "Brightness · cd/m²" : "Brightness · cd",0,10000,.1,panel ? 180 : 60,
            panel ? "Luminance of the emitting face. A larger panel at the same brightness emits more light." :
                "Luminous intensity in candelas. At twice the distance the illuminance falls to a quarter."),log:true},
        {key:"illuminates",label:"Illuminate surfaces",type:"checkbox",value:true},
        {key:"showSource",label:"Show source",type:"checkbox",value:true,
            tip:"Show the lamp and its glow. You can hide the source and keep the light on surfaces."},
        ...panel ? [
            number("sourceWidth","Width · m",.02,12,.01,.6),
            number("sourceHeight","Height · m",.02,12,.01,.24),
        ] : [
            number("lightRange","Range · m",0,500,.1,20,"Smooth cutoff for the light. Zero keeps the inverse-square falloff without a cutoff."),
            number("sourceSize","Diameter · m",.01,2,.01,.12),
        ],
        ...type === "spot" ? [
            number("coneAngle","Beam angle · °",1,175,.5,68,"Full angle across the beam."),
            number("softness","Soft edge · %",0,100,1,45,"Percentage of the cone radius that fades to black."),
        ] : [],
        ...type !== "point" ? [
            number("lightPan","Pan · °",-180,180,.1,0,"Aim right with a positive angle relative to the object's heading."),
            number("lightTilt","Tilt · °",-90,90,.1,-90,"−90° points down, 0° points forward and 90° points up."),
            number("wallOffset","Arm length · m",0,4,.01,0,"Extend the lamp horizontally along its pan direction. The object stays at the mounting point."),
        ] : [],
        ...panel ? [number("panelRoll","Roll · °",-180,180,.1,0,"Rotate the rectangle around its emission axis.")] : [],
    ];
}

export const FIXTURE_PRESETS = [
    ["light-point","Point light","point","An exposed lamp that casts light in all directions.",{intensity:8,sourceSize:.2}],
    ["light-spot","Spotlight","spot","An aimable cone with a soft edge.",{intensity:120,lightTilt:-65,coneAngle:49}],
    ["light-area","Area light","area","A rectangular panel emitting downwards from one face.",{}],
    ["light-strip","Strip light","area","A long narrow light for a wall, doorway or canopy.",
        {sourceWidth:2.4,sourceHeight:.09,intensity:105,lampColor:"#f1f8ff"}],
].map(([id,name,lightType,description,values]) => ({
    id,name,category:"Lights",region:"civil",vehicleType:"light",military:false,
    parameters:{craftStyle:"light",vehicleType:"light",lightType,...values},
    reference:{description,quality:"Illustrative"},
}));
