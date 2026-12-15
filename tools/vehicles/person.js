// A clothed articulated adult. Sections are in metres on a 1.83 m
// reference skeleton. Use the same geometry for the picker, GLB and film.
import {
    BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute, Group, Mesh,
    MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry, TubeGeometry, Vector3,
} from "three";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
import {personDefaults} from "./personParameters.js";
import {phoneDimensions, posePerson} from "./personRig.js";
import {withSRGBInputs} from "./designColors.js";

const V = (x,y,z) => new Vector3(x,y,z);
const finish = (color, roughness=.82, metalness=0) => new MeshStandardMaterial({color,roughness,metalness});

function add(parent, name, obj, x=0,y=0,z=0) {
    obj.name = name;
    obj.position.set(x,y,z);
    parent.add(obj);
    return obj;
}
const group = (parent, name, ...pos) => add(parent,name,new Group(),...pos);
const mesh = (parent,name,mat,shape,...pos) => add(parent,name,new Mesh(shape,mat),...pos);
function oval(parent,name,mat,position,size,detail=16) {
    const m = mesh(parent,name,mat,new SphereGeometry(1,detail,Math.max(8,detail/2)),...position);
    m.scale.set(...size);
    return m;
}
function trim(parent,name,mat,radius,points) {
    const curve = new CatmullRomCurve3(points.map(v=>V(...v)));
    return mesh(parent,name,mat,new TubeGeometry(curve,points.length*3,radius,7,false));
}

// Elliptical cross sections [y, half width, half depth, fore/aft offset].
// A low exponent gives the flat toe box and straight sides of the shoes.
function loft(parent, name, mat, rings, power=1, segments=24) {
    const shape = new BufferGeometry(), xyz = [], indices = [];
    const unit = u => Math.sign(u) * Math.abs(u)**power;
    for (const [j,[y,w,d,z=0]] of rings.entries()) {
        for (let i=0;i<segments;i++) {
            const angle = 2*Math.PI*i/segments;
            xyz.push(w*unit(Math.sin(angle)), y, z+d*unit(Math.cos(angle)));
            if (j===0) continue;
            const a=(j-1)*segments+i, b=(j-1)*segments+(i+1)%segments;
            indices.push(a,b,a+segments, b,b+segments,a+segments);
        }
    }
    const last = (rings.length-1)*segments;
    for (let i=1;i<segments-1;i++) indices.push(0,i+1,i,last,last+i,last+i+1);
    shape.setAttribute("position",new Float32BufferAttribute(xyz,3));
    shape.setIndex(indices);
    shape.computeVertexNormals();
    return mesh(parent,name,mat,shape);
}

function face(head, m) {
    loft(head,"Face",m.skin,[
        [-.02,.029,.036,.05],[-.009,.05,.065,.036],[.016,.064,.084,.02],
        [.048,.075,.093,.009],[.073,.081,.10,.003],[.095,.082,.096,.002],
        [.109,.082,.101,.001],[.143,.08,.095],[.168,.071,.081],[.19,.051,.05],[.201,.015,.014]
    ],.92,32);
    // Back and sides wrap the skull below the higher front hairline.
    loft(head,"Hair",m.hair,[
        [.02,.052,.047,-.052],[.05,.076,.062,-.046],[.102,.087,.079,-.029],
        [.125,.089,.086,-.019],[.14,.089,.102,-.009],[.157,.087,.105,-.003],
        [.181,.078,.094],[.202,.055,.068,.006],[.21,.025,.034,.006],[.211,.002,.002,.006]
    ],.96,30);
    oval(head,"Forelock",m.hair,[.013,.168,.064],[.073,.033,.049],22).rotation.z=.17;
    for (const side of [-1,1]) {
        oval(head,"Ear",m.skin,[side*.081,.065,-.005],[.013,.029,.017]);
        oval(head,"Pinna",m.lip,[side*.09,.067,-.004],[.005,.017,.011]);
        oval(head,"Sideburn",m.hair,[side*.076,.106,.018],[.01,.043,.015]).rotation.x=-.14;
        oval(head,"Eye socket",m.shade,[side*.033,.086,.090],[.017,.009,.006]);
        oval(head,"Eye",m.eye,[side*.033,.086,.0925],[.012,.005,.005]);
        oval(head,"Iris",m.hair,[side*.032,.086,.0965],[.0047,.0045,.002]);
        trim(head,"Brow",m.hair,.0038,[[side*.013,.101,.101],[side*.034,.105,.095],[side*.052,.101,.081]]);
    }
    loft(head,"Nose",m.skin,[[.047,.008,.009,.105],[.054,.015,.015,.106],
        [.064,.01,.015,.105],[.092,.007,.007,.096],[.104,.004,.004,.096]],1,14);
    trim(head,"Mouth",m.lip,.0021,[[-.022,.029,.100],[0,.026,.105],[.022,.029,.100]]);
    loft(head,"Chin",m.stubble,[[-.021,.031,.028,.051],[-.012,.054,.051,.049],[.002,.061,.061,.042],
        [.011,.066,.054,.047]],.95);
}

function jacket(chest,m,p) {
    const shell = group(chest,"Shell jacket");
    shell.scale.x = p.build;
    shell.scale.z = .55+.45*p.build;
    loft(shell,"Anorak",m.coat,[
        [-.044,.187,.126],[-.02,.20,.138],[.015,.207,.137],[.041,.196,.132],
        [.069,.202,.131],[.102,.191,.127,.002],[.17,.183,.125,.006],[.228,.176,.127,.011],
        [.31,.188,.13,.016],[.41,.212,.145,.014],[.487,.228,.135,.009],
        [.534,.224,.116,.006],[.558,.201,.102,.005],[.582,.134,.085],[.6,.09,.064]
    ],.87,32);
    loft(shell,"Hem",m.rib,[[-.06,.20,.14],[-.049,.206,.144],[-.017,.207,.143]],.86);
    loft(shell,"Neck",m.skin,[[.517,.078,.063],[.651,.061,.063,.005],[.69,.055,.053,.013]]);
    loft(shell,"Collar",m.rib,[[.551,.107,.096],[.607,.102,.09],[.631,.098,.087]],.91);
    loft(shell,"Hood",m.coatShade,[[.315,.097,.033,-.104],[.36,.14,.054,-.115],
        [.497,.172,.072,-.098],[.538,.165,.086,-.086],[.591,.128,.083,-.061],
        [.614,.089,.052,-.052]],.87);
    trim(shell,"Hood seam",m.coatShade,.004,[[0,.328,-.144],[0,.383,-.172],[0,.49,-.174],[0,.573,-.154],[0,.604,-.117]]);
    trim(shell,"Zip",m.rib,.0055,[[0,-.04,.131],[0,.02,.14],[0,.125,.132],[0,.32,.153],
        [0,.42,.162],[0,.529,.127],[0,.578,.098],[0,.63,.089]]);
    mesh(shell,"Zip pull",m.steel,new RoundedBoxGeometry(.011,.032,.006,2,.002),0,.542,.13);
    for (const s of [-1,1]) {
        trim(shell,"Pocket",m.coatShade,.006,[[s*.108,.06,.117],[s*.136,.147,.099],[s*.154,.208,.080]]);
        trim(shell,"Pocket zip",m.rib,.002,[[s*.108,.06,.121],[s*.136,.147,.102],[s*.154,.208,.083]]);
        trim(shell,"Raglan seam",m.coatShade,.003,[[s*.10,.58,.065],[s*.156,.534,.104],[s*.199,.49,.086]]);
        trim(shell,"Hood cord",m.rib,.003,[[s*.058,.605,.081],[s*.055,.555,.113],[s*.069,.472,.151]]);
    }
    loft(shell,"Seat",m.denim,[[-.119,.124,.076,-.028],[-.065,.184,.116,-.015],[.009,.179,.118,-.012],[.061,.16,.11]]);
}

// A pair of wrapped hands leaves the whole display and rear lenses clear.
function fingers(hand,m,side,holding) {
    if (!holding) {
        oval(hand,"Palm",m.skin,[0,.009,0],[.032,.064,.043]);
        for (let i=0;i<4;i++) {
            const z = (i-1.5)*.019;
            trim(hand,"Finger",m.skin,.009,[[0,-.021,z],[0,-.054,z],[-side*.015,-.085+Math.abs(i-1.6)*.01,z]]);
        }
        oval(hand,"Thumb",m.skin,[-side*.016,.003,.038],[.016,.041,.014]).rotation.z=-side*.39;
        return;
    }
    oval(hand,"Palm",m.skin,[side*.015,-.018,-.013],[.029,.049,.027]).rotation.z=side*.34;
    oval(hand,"Wrist",m.skin,[side*.028,-.052,-.036],[.032,.029,.033]);
    for (let i=0;i<4;i++) {
        const y=.022-i*.017, x=(i===3?.029:.04)*-side;
        trim(hand,"Finger",m.skin,.0083,[[side*.021,y-.008,-.005],[side*.009,y,.011],
            [-side*.011,y+.004,.016],[x,y+.006,.013]]);
        oval(hand,"Fingertip",m.skin,[x,y+.006,.013],[.0085,.008,.0084]);
    }
    trim(hand,"Thumb",m.skin,.012,[[side*.021,-.034,-.026],[side*.013,-.013,-.035],
        [side*.003,.009,-.027],[-side*.011,.021,-.017]]);
    oval(hand,"Thumb tip",m.skin,[-side*.011,.021,-.017],[.012,.013,.012]);
    oval(hand,"Nail",m.nail,[-side*.007,.021,-.027],[.006,.008,.0016]);
}

function limb(body,m,p,side) {
    const label = side===1 ? "Left " : "Right ";
    const joint = name => group(body,label+name);
    const thigh = joint("thigh"), shin = joint("shin"), shoe = joint("foot");
    const upper = joint("upper arm"), lower = joint("forearm"), hand = joint("hand");
    const girth = (p.build+1)/2;
    for (const section of [upper,lower,thigh,shin]) section.scale.x=section.scale.z=girth;
    // Tuck the upper leg into the seat, including when a knee bends
    // and the top of the thigh rotates back under the jacket.
    loft(thigh,"Jeans",m.denim,[[-.04,.058,.062],[.069,.078,.081],[.18,.094,.107],
        [.43,.083,.093],[.78,.066,.077],[.91,.068,.071],[1.015,.063,.069],[1.123,.047,.047]],.88);
    loft(shin,"Trouser leg",m.denim,[[-.118,.042,.048],[-.036,.066,.069],[.067,.064,.069],
        [.12,.071,.072],[.22,.064,.075],[.4,.062,.076],[.74,.055,.056],[.86,.058,.057],
        [.913,.054,.055],[.98,.061,.061],[1.035,.054,.055]],.92);
    loft(shin,"Trouser hem",m.denimShade,[[.975,.061,.062],[1.022,.062,.061],[1.04,.056,.056]],.9);
    loft(shoe,"Outsole",m.shoe,[[0,.052,.13,.049],[.014,.058,.14,.05],[.021,.058,.141,.05]],.66);
    loft(shoe,"Midsole",m.sole,[[.014,.058,.141,.05],[.031,.059,.141,.05],[.038,.058,.136,.05]],.69);
    loft(shoe,"Sneaker",m.shoe,[[.034,.057,.135,.05],[.052,.056,.133,.049],
        [.068,.055,.113,.033],[.076,.053,.085,.009],[.101,.05,.062,-.009],[.125,.043,.05,-.017]],.74);
    for (let i=0;i<4;i++) {
        const z=.049+i*.015, y=.104-i*.007;
        trim(shoe,"Lace",m.laces,.0028,[[-.03,y-.008,z],[0,y,z],[.03,y-.008,z]]);
    }
    loft(upper,"Jacket sleeve",m.coat,[[-.195,.021,.019],[-.16,.05,.046],[-.093,.073,.072],
        [.022,.083,.083],[.22,.085,.083],[.4,.077,.079],[.62,.072,.071],
        [.78,.068,.067],[.86,.073,.074],[.94,.065,.068],[1.057,.063,.065],[1.16,.038,.037]]);
    loft(lower,"Jacket forearm",m.coat,[[-.183,.035,.033],[-.12,.057,.054],[-.043,.066,.069],
        [.042,.068,.069],[.14,.073,.072],[.204,.067,.068],[.33,.066,.069],
        [.6,.057,.059],[.75,.052,.054],[.806,.056,.056],[.886,.047,.05],[.931,.045,.046]]);
    loft(lower,"Ribbed cuff",m.rib,[[.854,.052,.054],[.899,.051,.052],[1.018,.039,.039],[1.04,.036,.036]]);
    fingers(hand,m,side,p.holdingPhone);
    return {side,thigh,shin,shoe,upper,lower,hand};
}

function device(parent,p,m) {
    const phone = group(parent,"Phone"), dim = phoneDimensions(p.orientation);
    const {width:w,height:h,lens} = dim;
    mesh(phone,"Case",finish(p.phoneColor,.46,.3),new RoundedBoxGeometry(w,h,.010,5,.0043));
    mesh(phone,"Bezel",m.black,new RoundedBoxGeometry(w-.003,h-.003,.0022,4,.001),0,0,-.0046);
    const glass = new MeshBasicMaterial({color:"#1a283a",toneMapped:false});
    const screen = mesh(phone,"Display",glass,new PlaneGeometry(dim.screenWidth,dim.screenHeight),0,0,dim.screenZ);
    screen.rotation.y = Math.PI;
    // The aperture and screen centre are deliberately distinct anchors.
    const aperture = group(phone,"Lens",...lens.toArray());
    const portrait = p.orientation==="portrait";
    const pod = group(phone,"Camera housing",lens.x,lens.y,.005);
    if (!portrait) pod.rotation.z=Math.PI/2;
    mesh(pod,"Camera bump",m.steel,new RoundedBoxGeometry(.024,.039,.002,4,.001),0,-.008,.0004);
    for (const y of [0,-.0165]) {
        for (const [r,z,mat] of [[.0076,.0019,m.black],[.0059,.0024,m.steel],[.0052,.0027,m.optic]]) {
            mesh(pod,"Camera lens",mat,new CylinderGeometry(r,r,.0006,24),0,y,z).rotation.x=Math.PI/2;
        }
    }
    mesh(phone,"Side button",m.steel,new RoundedBoxGeometry(.0018,.02,.004,2,.0008),-w/2,.013,0);
    return {phone,screen,aperture};
}

export function buildPerson(values={}) {
    const p = {...personDefaults,...values};
    return withSRGBInputs(()=>{
        const root = new Group(), body = group(root,"Person rig");
        const tint = (color,f) => new Color(color).multiplyScalar(f);
        const m = {
            coat:finish(p.jacketColor), coatShade:finish(tint(p.jacketColor,.67)), rib:finish("#2e333b"),
            denim:finish(p.trouserColor), denimShade:finish(tint(p.trouserColor,.62)),
            shoe:finish(p.shoeColor), laces:finish("#76767c"), sole:finish("#cecabd"),
            skin:finish(p.skinColor), nail:finish(tint(p.skinColor,1.28)), hair:finish(p.hairColor),
            lip:finish(tint(p.skinColor,.57)), shade:finish(tint(p.skinColor,.7)),
            stubble:finish(new Color(p.skinColor).lerp(new Color(p.hairColor),.68)), eye:finish("#f0e6d7"),
            black:finish("#080b11",.2), steel:finish("#9ba3aa",.3,.7), optic:finish("#0a1829",.13,.46)
        };
        const chest = group(body,"Torso"), head = group(body,"Head");
        jacket(chest,m,p);
        face(head,m);
        const limbs = [-1,1].map(side=>limb(body,m,p,side));
        const rig = {params:p, body,chest,head,limbs,...device(body,p,m)};
        posePerson(rig);
        root.updateMatrixWorld(true);
        return {root, rig, propellers:[], lamps:[], stats:{height:p.height}};
    });
}
