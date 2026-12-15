// The same choices drive Object Designer, GLB export and scripted observers.
export const personFields = [
    {key:"height", label:"Height · m", type:"number", min:1.4, max:2.2, step:.01, value:1.83},
    {key:"build", label:"Build", type:"number", min:.84, max:1.24, step:.01, value:1},
    {key:"stance", label:"Foot spacing · m", type:"number", min:.2, max:.6, step:.01, value:.38},
    {key:"holdingPhone", label:"Holding a phone", type:"checkbox", value:true},
    {key:"orientation", label:"Phone orientation", type:"select", value:"portrait",
        options:{portrait:"Portrait",landscape:"Landscape"}},
    {key:"reach", label:"Phone distance · m", type:"number", min:.32, max:.59, step:.01, value:.48},
    {key:"phoneTilt", label:"Phone elevation · °", type:"number", min:-55, max:85, step:1, value:18},
    {key:"phoneRoll", label:"Phone roll · °", type:"number", min:-45, max:45, step:1, value:0},
    {key:"skinColor", label:"Skin", type:"color", value:"#c78360"},
    {key:"hairColor", label:"Hair", type:"color", value:"#392d29"},
    {key:"jacketColor", label:"Jacket", type:"color", value:"#bd5629"},
    {key:"trouserColor", label:"Trousers", type:"color", value:"#28394c"},
    {key:"shoeColor", label:"Shoes", type:"color", value:"#252831"},
    {key:"phoneColor", label:"Phone case", type:"color", value:"#445665"},
];
export const personDefaults = Object.fromEntries(personFields.map(f => [f.key,f.value]));
