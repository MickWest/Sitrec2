// Multirotors with shaped bodies: folding camera drones, one-piece shells, raised-arm camera drones,
// tube-arm work drones, ducted drones and racing frames. multirotor.js holds the older, simpler bodies,
// which saved designs keep. Both use the same controls and the same motor layout.
//
// Meters, +Y up and the camera looks along +Z. Each body is a row of sections from tail to nose, as shares
// of the body size: [z, half width, bottom, top, corner]. A corner of 1 is an ellipse and .3 is a rounded box.
import * as T from "three";
import {addDeliveryDetails} from "./delivery.js";
import {droneMotorLayout} from "./aerialParameters.js";
import {curve, spread} from "./curves.js";
import {segments} from "./detail.js";
import {tagThermalMesh} from "./thermalTags.js";

const tau = 2*Math.PI, bend = (n,e) => Math.sign(n)*Math.abs(n)**e;
const bodies = {
    folding: [[-.5,.6,-.5,.55,.5], [-.485,.7,-.72,.74,.42], [-.4,.82,-.93,.93,.36], [-.15,.92,-1,1.04,.33], [.1,.97,-.98,1.03,.33], [.23,.98,-.88,.98,.33], [.29,.94,-.42,.92,.36], [.35,.88,-.06,.86,.4], [.43,.76,.06,.76,.45], [.485,.6,.18,.62,.55], [.5,.42,.28,.5,.7]],
    phantom: [[-.5,.42,-.6,.1,.6], [-.49,.5,-.72,.24,.5], [-.42,.58,-.88,.46,.6], [-.25,.68,-1,.72,.7], [0,.74,-1.05,.86,.7], [.25,.66,-.98,.72,.75], [.4,.5,-.8,.44,.8], [.46,.36,-.6,.22,.9], [.49,.18,-.4,.0,1], [.5,.04,-.24,-.16,1]],
    inspire: [[-.5,.5,-.6,.35,.5], [-.47,.62,-.86,.55,.42], [-.2,.7,-1,.8,.4], [.05,.74,-.95,.98,.5], [.25,.7,-.75,1.04,.62], [.4,.56,-.45,.86,.75], [.48,.34,-.12,.55,.9], [.5,.14,.12,.36,1]],
    frame: [[-.5,.72,-.62,.62,.34], [-.48,.84,-.82,.82,.28], [-.3,.94,-.96,.98,.25], [.3,.94,-.96,.98,.25], [.46,.8,-.8,.82,.3], [.5,.64,-.58,.6,.38]],
    cinewhoop: [[-.5,.52,-.5,.5,.45], [-.48,.62,-.72,.7,.36], [-.2,.68,-.9,.96,.32], [.2,.66,-.88,1,.32], [.4,.6,-.74,.86,.36], [.48,.52,-.5,.66,.42], [.5,.42,-.34,.48,.5]],
};

export function buildShapedMultirotor(p) {
    const root = new T.Group(); root.name = "Procedural multirotor";
    const propellers = [], statusLamps = [], {length:L,width:W,height:H,armThickness:A} = p, style = p.droneBody;
    const folding = style === "folding", racer = style === "racer", ducted = style === "cinewhoop", framed = style === "frame";
    const baseY = p.gearHeight+H*.55;
    const material = (name,color,extra = {}) => new T.MeshStandardMaterial({name,color,roughness:p.roughness,metalness:.08,...extra});
    const paint = material("Drone body",p.bodyColor), accent = material("Drone arms",p.accentColor);
    const dark = material("Camera and motors","#1f2427",{roughness:.55}), propPaint = material("Propellers",p.propColor,{roughness:.6});
    const metal = material("Motor bells","#a4a9ab",{roughness:.32,metalness:.6}), glass = material("Camera glass","#16222b",{metalness:.5,roughness:.08});
    const carbon = material("Carbon fiber","#24282a",{roughness:.45,metalness:.2}), tip = material("Propeller tips","#e2703a"), seam = material("Body seams","#2c3135",{roughness:.9});
    function mesh(name,geometry,mat,parent = root) {
        if (!geometry.index) geometry.setIndex(Array.from({length:geometry.attributes.position.count},(_,i) => i));
        const object = new T.Mesh(geometry,mat); object.name = name; tagThermalMesh(object,p); parent.add(object); return object;
    }
    function box(name,size,position,mat,parent = root) {
        const object = mesh(name,new T.BoxGeometry(...size),mat,parent); object.position.set(...position); return object;
    }
    function ellipsoid(name,size,position,mat,parent = root) {
        const object = mesh(name,new T.SphereGeometry(1,segments(p,20),segments(p,12)),mat,parent);
        object.scale.set(...size); object.position.set(...position); return object;
    }
    function rod(name,a,b,radius,mat = accent,parent = root,end = radius) {
        const start = new T.Vector3(...a), finish = new T.Vector3(...b), delta = finish.clone().sub(start);
        const object = mesh(name,new T.CylinderGeometry(end,radius,delta.length(),segments(p,14)),mat,parent);
        object.position.copy(start.add(finish).multiplyScalar(.5)); object.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()); return object;
    }
    const tube = (name,points,radius,mat,tension = .2) => mesh(name,new T.TubeGeometry(
        new T.CatmullRomCurve3(points.map(v => new T.Vector3(...v)),false,"catmullrom",tension),segments(p,points.length*8),radius,segments(p,10)),mat);
    // A skin through sections. Each section has a center, the half sizes a (sideways) and b (upward), and a corner.
    function loft(name,sections,mat,parent = root) {
        const sides = segments(p,32), points = [], index = [];
        for (const {center,right,up,a,b,corner} of sections) for (let j=0; j<sides; j++) {
            const t = j/sides*tau, u = bend(Math.cos(t),corner)*a, v = bend(Math.sin(t),corner)*b;
            points.push(...center.map((c,k) => c+right[k]*u+up[k]*v));
        }
        for (let i=0; i<sections.length-1; i++) for (let j=0; j<sides; j++) {
            const q = i*sides+j, r = i*sides+(j+1)%sides;
            index.push(q,r,q+sides,r,r+sides,q+sides);
        }
        for (const [row,order] of [[0,[0,1,2]],[sections.length-1,[0,2,1]]]) {
            const start = points.length/3;
            for (let j=0; j<sides; j++) points.push(...points.slice((row*sides+j)*3,(row*sides+j)*3+3));
            points.push(...sections[row].center);
            for (let j=0; j<sides; j++) {const tri = [start+sides,start+(j+1)%sides,start+j]; index.push(...order.map(k => tri[k]));}
        }
        const g = new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(points,3)); g.setIndex(index);
        // The order of the corners depends on the direction of the row. Turn the faces outward.
        const c = sections[Math.floor(sections.length/2)].center, [x,y,z] = [0,1,2].map(k => new T.Vector3(...points.slice(index[Math.floor(sections.length/2)*sides*6-6+k]*3).slice(0,3)));
        if (y.sub(x).cross(z.sub(x)).dot(x.clone().sub(new T.Vector3(...c))) < 0) for (let i=0; i<index.length; i+=3) [index[i],index[i+1]] = [index[i+1],index[i]];
        g.setIndex(index); g.computeVertexNormals();
        return mesh(name,g,mat,parent);
    }
    const X = [1,0,0], Y = [0,1,0];
    // A body part from its rows of shares. at(z) gives a row in meters.
    const shape = rows => {const f = curve(rows); return z => {const [,w,low,high,corner] = f(z/L); return {w:w*W/2,low:baseY+low*H/2,high:baseY+high*H/2,corner};};};
    const hull = (name,rows,mat) => {
        const at = shape(rows);
        return loft(name,spread(rows.map(r => r[0]*L),L/segments(p,28)).map(z => {const r = at(z); return {center:[0,(r.low+r.high)/2,z],right:X,up:Y,a:r.w,b:(r.high-r.low)/2,corner:r.corner};}),mat);
    };
    // A bar from one point to another: [share of the way, half width, half height, corner, rise].
    function bar(name,from,to,rows,mat) {
        const a = new T.Vector3(...from), b = new T.Vector3(...to), way = b.clone().sub(a);
        const right = way.clone().normalize().cross(new T.Vector3(0,1,0)); if (right.lengthSq() < 1e-6) right.set(1,0,0); right.normalize();
        const up = right.clone().cross(way).normalize();
        return loft(name,rows.map(([s,w,h,corner = .5,rise = 0]) => ({center:a.clone().addScaledVector(way,s).add(new T.Vector3(0,rise,0)).toArray(),right:right.toArray(),up:up.toArray(),a:w,b:h,corner})),mat);
    }
    const eye = (name,at,out,r) => {
        const d = new T.Vector3(...out).normalize(), p0 = new T.Vector3(...at);
        rod(name+" rim",p0.clone().addScaledVector(d,-r*.5).toArray(),p0.clone().addScaledVector(d,r*.12).toArray(),r,dark);
        rod(name,p0.clone().toArray(),p0.clone().addScaledVector(d,r*.2).toArray(),r*.62,glass);
    };

    // -- Body -----------------------------------------------------------------
    const motors = droneMotorLayout(p), at = racer ? null : shape(bodies[style]);
    let labelY;
    if (racer) {
        // Two carbon plates on standoffs, with the battery strapped on top.
        const gap = H*.62, plate = H*.09, low = baseY-H*.2, high = low+gap;
        const plan = [[-.5,.55],[-.42,.8],[.3,.8],[.5,.5]];
        for (const [name,y] of [["Lower frame plate",low],["Upper frame plate",high]]) {
            const outline = new T.Shape([...plan.map(([z,w]) => new T.Vector2(w*W/2,-z*L)),...[...plan].reverse().map(([z,w]) => new T.Vector2(-w*W/2,-z*L))]);
            const g = new T.ExtrudeGeometry(outline,{depth:plate,bevelEnabled:false}); g.rotateX(-Math.PI/2); mesh(name,g,carbon).position.y = y;
        }
        for (const s of [-1,1]) for (const z of [-.4,-.05,.3]) rod("Frame standoff",[s*W*.33,low,z*L],[s*W*.33,high,z*L],W*.05,accent);
        box("Flight controller",[W*.56,gap*.45,W*.6],[0,low+gap*.42,-L*.05],seam);
        loft("Battery cover",[-.42,-.4,.24,.26].map((z,i) => ({center:[0,high+plate+H*.3,z*L],right:X,up:Y,a:W*(i%3 ? .37 : .34),b:H*(i%3 ? .3 : .27),corner:.25})),paint);
        for (const z of [-.2,.06]) box("Battery strap",[W*.78,H*.63,L*.07],[0,high+plate+H*.3,z*L],dark);
        for (const s of [-1,1]) {box("Camera side plate",[W*.05,gap*1.5,L*.16],[s*W*.3,low+gap*.72,L*.46],accent); rod("Radio antenna",[s*W*.2,high,-L*.46],[s*W*.75,high+H*1.3,-L*.85],W*.025,dark,root,W*.018);}
        rod("Video antenna stem",[0,high,-L*.46],[0,high+H*1.5,-L*.6],W*.03,dark); ellipsoid("Video antenna",[W*.16,W*.11,W*.16],[0,high+H*1.55,-L*.605],dark);
        labelY = high+plate+H*.6;
    } else {
        hull("Center shell",bodies[style],paint);
        labelY = at(-L*.05).high;
    }
    if (folding || style === "inspire") {
        // The battery is a separate block in the top deck.
        const deck = z => at(z).high;
        loft("Battery cover",[[-.485,.36],[-.46,.46],[-.2,.56],[.08,.56],[.12,.5]].map(([z,w],i) => ({center:[0,deck(z*L)-H*.05,z*L],right:X,up:Y,a:w*W/2,b:H*(i === 0 || i === 4 ? .055 : .085),corner:.4})),style === "inspire" ? dark : paint);
        labelY = deck(-L*.05)+H*.036;
        box("Battery light",[W*.22,H*.05,L*.012],[0,baseY+H*.12,-L*.503],glass);
    }
    if (folding) {
        for (const s of [-1,1]) {
            const front = at(L*.42), rear = at(-L*.47);
            // The forward sensors look out of two bulbs on the corners of the brow.
            ellipsoid("Sensor housing",[H*.2,H*.18,H*.27],[s*front.w*.78,front.high-H*.16,L*.415],paint);
            eye("Forward sensor",[s*(front.w*.78+H*.07),front.high-H*.14,L*.415+H*.225],[s*.35,.1,1],H*.13);
            eye("Rear sensor",[s*rear.w*.72,rear.high-H*.16,-L*.478],[s*.55,.1,-1],H*.1);
            for (let i=0; i<4; i++) box("Cooling vent",[W*.03,H*.2,L*.016],[s*(at(-L*(.2+i*.04)).w-W*.008),baseY+H*.16,-L*(.2+i*.04)],seam);
            // Body nubs that hold the tail off the ground.
            rod("Rear foot",[s*W*.27,at(-L*.36).low+H*.1,-L*.36],[s*W*.25,p.gearHeight*.02,-L*.37],A*.45,accent,root,A*.3);
        }
        for (const z of [-.05,.12]) eye("Downward sensor",[0,at(z*L).low+H*.02,z*L],[0,-1,0],H*.12);
    }
    if (style === "phantom") {
        for (const s of [-1,1]) {eye("Forward sensor",[s*W*.17,baseY-H*.12,L*.485],[s*.12,0,1],H*.11); for (let i=0; i<4; i++) box("Cooling vent",[W*.02,H*.045,L*.05],[s*(at(-L*(.1+i*.07)).w-W*.004),baseY-H*.16,-L*(.1+i*.07)],seam);}
        box("Battery cover",[W*.42,H*.44,L*.03],[0,baseY-H*.1,-L*.49],paint); box("Battery light",[W*.2,H*.04,L*.012],[0,baseY+H*.02,-L*.507],glass);
    }
    if (style === "inspire") {eye("Forward sensor",[0,baseY+H*.14,L*.496],[0,-.1,1],H*.12); box("Belly battery",[W*.62,H*.5,L*.42],[0,baseY-H*.42,-L*.16],dark);}
    if (ducted) {
        for (const s of [-1,1]) {box("Light strip",[W*.05,H*.6,L*.02],[s*W*.27,baseY,L*.478],tip); for (let i=0; i<3; i++) box("Cooling vent",[W*.02,H*.26,L*.03],[s*(at(-L*(.08+i*.08)).w-W*.004),baseY+H*.05,-L*(.08+i*.08)],seam);}
        loft("Battery cover",[-.5,-.47,-.02,.02].map((z,i) => ({center:[0,at(z*L).high-H*.02,z*L],right:X,up:Y,a:W*(i%3 ? .24 : .2),b:H*(i%3 ? .09 : .06),corner:.35})),dark);
        labelY = at(L*.1).high;
    }
    if (framed) {
        // Batteries on top, a sensor face in front and side louvers.
        if (p.rotorCount === 4 && !p.cargoTank) for (const s of [-1,1]) {
            loft("Battery pack",[-.42,-.4,.18,.2].map((z,i) => ({center:[s*W*.235,baseY+H*.62,z*L],right:X,up:Y,a:W*(i%3 ? .2 : .185),b:H*(i%3 ? .32 : .29),corner:.22})),dark);
            box("Battery latch",[W*.2,H*.06,L*.03],[s*W*.235,baseY+H*.8,-L*.42],accent);
        } else {
            loft("Battery pack",[-.34,-.32,.32,.34].map((z,i) => ({center:[0,baseY+H*.62,z*L],right:X,up:Y,a:W*(i%3 ? .3 : .28),b:H*(i%3 ? .3 : .27),corner:.22})),dark);
            for (const z of [-.18,.18]) box("Battery strap",[W*.62,H*.64,L*.05],[0,baseY+H*.62,z*L],accent);
        }
        labelY = baseY+H*(p.rotorCount === 4 && !p.cargoTank ? .945 : .925);
        for (const s of [-1,1]) {eye("Forward sensor",[s*W*.24,baseY+H*.1,L*.49],[0,0,1],H*.1); for (let i=0; i<4; i++) box("Cooling vent",[W*.012,H*.3,L*.022],[s*W*.47,baseY,-L*(.05+i*.05)],seam);}
    }

    // -- Arms, motors and propellers -----------------------------------------
    const R = p.rotorDiameter/2, motorR = Math.max(A*.62,p.rotorDiameter*(racer || ducted ? .1 : .058)), motorH = Math.max(motorR*(racer ? 1.1 : 1.25),H*(framed ? .2 : .26));
    const motorY = z => racer ? baseY-H*.09+motorH/2 : baseY+p.armRise+(folding ? (z > 0 ? 1 : -1)*H*.10 : 0);
    if (style === "inspire") for (const s of [-1,1]) {
        // One cross arm on each side carries a boom with a motor at both ends.
        const x = s*p.armSpan/2, y = baseY+p.armRise, root0 = [s*W*.2,baseY+H*.05,L*.02];
        bar("Rotor arm",root0,[x,y,L*.02],[[0,A*1.0,A*.9,.8],[.12,A*.95,A*.85,.8],[.14,A*.72,A*.72,1],[.86,A*.68,A*.68,1],[.88,A*.9,A*.85,.8],[1,A*.9,A*.85,.8]],carbon);
        rod("Arm link",[s*W*.24,baseY-H*.3,L*.1],[x-s*A*.4,y-A*.9,L*.12],A*.2,carbon);
        bar("Cinema boom",[x,y,-p.armLength/2],[x,y,p.armLength/2],[[0,A*.62,A*.72,.6],[.08,A*.6,A*.7,.6],[.4,A*.5,A*.55,.7],[.5,A*.7,A*.8,.6],[.6,A*.5,A*.55,.7],[.92,A*.6,A*.7,.6],[1,A*.62,A*.72,.6]],accent);
    }
    // One blade along +x. rows: [share of radius, chord, leading edge ahead of the axis]. turn = 1 or -1 for its direction of rotation.
    const wide = racer || ducted ? 1.45 : 1, bladeRows = [[.07,.05,.025],[.14,.075,.035],[.26,.15*wide,.065*wide],[.4,.165*wide,.07*wide],[.6,.135*wide,.055*wide],[.8,.1*wide,.038*wide],[.94,.07*wide,.018*wide],[1,.03*wide,-.004]];
    function blade(from,to,turn) {
        const f = curve(bladeRows), stations = spread(bladeRows.map(r => r[0]),.05).filter(s => s > from+1e-6 && s < to-1e-6), points = [], index = [];
        for (const s of [from,...stations,to]) {
            const [,chord,lead] = f(s), pitch = T.MathUtils.degToRad(24-16*s), thick = R*.011*(1.25-s*.7);
            for (const [u,v] of [[lead,0],[lead-chord*.35,1],[lead-chord,0],[lead-chord*.4,-.6]])
                points.push(s*R,(u-lead+chord*.4)*R*Math.sin(pitch)+v*thick,-turn*u*R*Math.cos(pitch));
        }
        const rows = points.length/12;
        for (let i=0; i<rows-1; i++) for (let j=0; j<4; j++) {const a = i*4+j, b = i*4+(j+1)%4; index.push(...(turn < 0 ? [a,a+4,b,b,a+4,b+4] : [a,b,a+4,b,b+4,a+4]));}
        const end = (rows-1)*4; index.push(...(turn < 0 ? [end,end+1,end+2,end,end+2,end+3,0,2,1,0,3,2] : [end,end+2,end+1,end,end+3,end+2,0,1,2,0,2,3]));
        const g = new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(points,3)); g.setIndex(index);
        // Flat faces keep the thin edges crisp.
        const flat = g.toNonIndexed(); flat.computeVertexNormals(); flat.setIndex(Array.from({length:flat.attributes.position.count},(_,i) => i)); g.dispose();
        return flat;
    }
    const colored = folding, hinged = folding || framed || style === "inspire";
    for (const [i,[x,z]] of motors.entries()) {
        const y = motorY(z), sx = Math.sign(x) || 1, sz = Math.sign(z) || 1, d = Math.hypot(x,z);
        if (folding) {
            const hinge = z > 0 ? [sx*at(L*.22).w*.86,baseY+H*.16,L*.21] : [sx*at(-L*.33).w*.84,baseY-H*.2,-L*.33];
            rod("Arm hinge",[hinge[0],hinge[1]-H*.24,hinge[2]],[hinge[0],hinge[1]+H*.2,hinge[2]],A*.95,z > 0 ? paint : accent);
            bar(`Rotor arm ${i+1}`,hinge,[x,y-motorH*.35,z],[[0,A*.7,A*.6,.6],[.1,A*.72,A*.6,.5],[.5,A*.5,A*.46,.5],[.88,A*.46,A*.42,.55],[1,A*.55,A*.45,.7]],accent);
        } else if (style === "phantom") {
            // The arms grow out of the hub in one sweep.
            bar(`Rotor arm ${i+1}`,[0,baseY-H*.04,0],[x,y,z],[[0,W*.36,H*.44,.9],[.2,W*.34,H*.42,.9],[.38,W*.25,H*.34,.9],[.55,W*.165,H*.25,.92],[.75,W*.12,H*.19,.95],[.92,W*.112,H*.17,1],[1,W*.115,H*.165,1],[1.06,W*.09,H*.13,1],[1.09,W*.03,H*.05,1]],paint);
        } else if (framed) {
            const reach = Math.min(W/2/Math.max(Math.abs(x)/d,1e-3),L/2/Math.max(Math.abs(z)/d,1e-3))*.8, a = [x/d*reach,baseY+H*.05,z/d*reach], step = s => [x*s+a[0]*(1-s),y*s+a[1]*(1-s),z*s+a[2]*(1-s)];
            bar("Arm joint",a,step(Math.min(.3,A*3.2/d)),[[0,A*.85,A*.85,.8],[.7,A*.85,A*.85,.8],[.75,A*.72,A*.72,1],[1,A*.72,A*.72,1]],accent);
            rod(`Rotor arm ${i+1}`,a,step(1),A*.48,carbon);
            bar("Motor mount",step(1-Math.min(.25,motorR*2.2/d)),step(1),[[0,A*.62,A*.62,1],[.4,A*.7,A*.66,.8],[1,motorR*1.02,A*.6,.9]],accent);
        } else if (racer) {
            bar(`Rotor arm ${i+1}`,[x*.16,baseY-H*.2,z*.16],[x,baseY-H*.2,z],[[0,W*.18,H*.11,.2],[.7,W*.13,H*.11,.2],[.9,W*.16,H*.11,.3],[1,motorR*1.15,H*.11,1],[1.08,motorR*.9,H*.11,1]],carbon);
        } else if (ducted) bar(`Rotor arm ${i+1}`,[sx*W*.2,baseY-H*.15,sz*L*.2],[x,y-motorH*.4,z],[[0,A*.8,A*.6,.6],[1,A*.6,A*.45,.7]],accent);
        const low = y-motorH/2, high = y+motorH/2;
        if (!racer && style !== "phantom") rod("Motor base",[x,low-motorH*.12,z],[x,low+motorH*.42,z],motorR*1.08,framed || style === "inspire" ? dark : accent);
        const motor = mesh(`Motor ${i+1}`,new T.CylinderGeometry(motorR,motorR,motorH*.62,segments(p,24)),framed || style === "inspire" ? dark : metal); motor.position.set(x,high-motorH*.31,z);
        rod("Motor cap",[x,high-motorH*.01,z],[x,high+motorH*.05,z],motorR*.88,dark);
        const rotor = (level,direction) => {
            const spin = new T.Group(); spin.name = `Rotor ${i+1}${level < 0 ? " lower" : " upper"}`;
            spin.position.set(x,level > 0 ? high+motorH*.14 : low-motorH*.24,z);
            spin.userData = {spinAxis:"y",spinDirection:direction}; root.add(spin); propellers.push(spin);
            if (style === "phantom") ellipsoid("Rotor hub",[motorR*.62,motorR*.62,motorR*.62],[0,0,0],paint,spin);
            else rod("Rotor hub",[0,-motorR*.1,0],[0,motorR*.24,0],motorR*(hinged ? .42 : .3),dark,spin);
            for (let k=0; k<p.rotorBlades; k++) {
                const turn = k*tau/p.rotorBlades+i*.61+.35, cut = colored ? .945 : 1;
                mesh("Propeller blade",blade(.07,cut,direction),propPaint,spin).rotation.y = turn;
                if (colored) mesh("Propeller tip",blade(cut,1,direction),tip,spin).rotation.y = turn;
                if (hinged) {const lug = rod("Blade clamp",[R*.075,-motorR*.08,0],[R*.075,motorR*.2,0],motorR*.26,dark,spin); lug.position.applyAxisAngle(new T.Vector3(0,1,0),turn);}
            }
        };
        rotor(1,i%2 ? 1 : -1);
        if (p.coaxial) {rod("Lower motor",[x,low-motorH*.2,z],[x,low+motorH*.02,z],motorR,dark); rotor(-1,i%2 ? -1 : 1);}
        if (p.rotorGuards) {
            // A duct with a rounded lip, held by three stays.
            const inner = p.rotorDiameter*.53, wall = p.rotorDiameter*(ducted ? .085 : .03), h = p.guardHeight*(ducted ? .75 : 1), top = high+motorH*.14+h*.38;
            const profile = [[inner,-h],[inner,-h*.4],[inner+wall*.12,-h*.14],[inner+wall*.4,0],[inner+wall*.75,-h*.05],[inner+wall*.97,-h*.28],[inner+wall,-h*.5],[inner+wall*.8,-h*.85],[inner+wall*.4,-h],[inner,-h]].reverse().map(([r,v]) => new T.Vector2(r,v));
            const ring = mesh("Propeller guard rim",new T.LatheGeometry(profile,segments(p,48)),accent); ring.position.set(x,top,z);
            for (let j=0; j<3; j++) {const a = j*tau/3+Math.atan2(x,z)*0+.4*i; rod("Guard spoke",[x,low,z],[x+Math.cos(a)*(inner+wall*.3),top-h*.9,z+Math.sin(a)*(inner+wall*.3)],Math.max(.0012,wall*.28));}
        }
        // Lamps under the motors: red in front, green at the rear.
        const lamp = [x,(style === "phantom" ? y-H*.17 : low-motorH*.1)-(p.coaxial ? motorH*.3 : 0),z];
        statusLamps.push({name:`${z>0 ? "Front red" : "Rear green"} status ${i+1}`,color:z>0 ? "#ff2718" : "#15ef57",position:lamp});
        if (racer && p.droneGear !== "none") rod("Landing foot",[x,baseY-H*.29,z],[x,0,z],motorR*.42,dark,root,motorR*.34);
        if (p.droneGear === "feet" && !racer && !ducted) {
            const down = low-motorH*.1;
            // A folding drone stands on its front legs and on the two nubs under its tail.
            if (folding || framed) bar("Landing foot",[x,down,z],[x+sx*A*.2,folding && z < 0 ? Math.max(0,down-motorR*1.6) : p.gearHeight*.02,z+sz*A*.3],[[0,motorR*.75,motorR*.8,.7],[.3,motorR*.5,motorR*.62,.6],[1,A*.2,A*.3,.6]],accent);
            else if (style === "inspire") bar("Landing foot",[x,y,z],[x+sx*A*.1,p.gearHeight*.02,z],[[0,A*.5,A*.62,.5],[.3,A*.42,A*.56,.4],[.85,A*.28,A*.36,.4],[1,A*.34,A*.4,.6]],accent);
            else rod("Landing foot",[x,down,z],[x,p.gearHeight*.02,z],A*.3,dark,root,A*.24);
        }
    }

    // -- Landing gear ---------------------------------------------------------
    if (ducted && p.droneGear !== "none") for (const s of [-1,1]) for (const z of [-.3,.26]) rod("Landing pad",[s*W*.2,at(z*L).low+H*.08,z*L],[s*W*.22,0,z*L],W*.05,dark);
    if (p.droneGear === "skids") for (const s of [-1,1]) {
        const ground = A*.3;
        if (style === "phantom") {
            const x = p.armSpan*.33, z = p.armLength*.3;
            tube("Landing skid",[[s*x*.8,baseY-H*.12,z*.8],[s*x*.98,baseY-H*.55,z*.98],[s*x*1.1,ground+p.gearHeight*.35,z*1.02],[s*x*1.12,ground+A*.5,z*.98],[s*x*1.12,ground,z*.8],[s*x*1.12,ground,-z*.8],[s*x*1.12,ground+A*.5,-z*.98],[s*x*1.1,ground+p.gearHeight*.35,-z*1.02],[s*x*.98,baseY-H*.55,-z*.98],[s*x*.8,baseY-H*.12,-z*.8]],A*.3,paint,.35);
            continue;
        }
        const x = s*Math.max(W*.68,p.armSpan*.29), r = A*.3, half = L*(framed ? .55 : .62);
        rod("Landing skid",[x,ground,-half],[x,ground,half],r,carbon);
        for (const end of [-1,1]) {rod("Skid cap",[x,ground,end*half*.9],[x,ground,end*half*1.04],r*1.3,dark); rod("Gear leg",[s*W*.3,baseY-H*.36,end*L*.24],[x,ground,end*L*.3],r*.95,carbon); rod("Leg joint",[x,ground,end*L*.3-A*.6],[x,ground,end*L*.3+A*.6],r*1.45,dark);}
    }

    // -- Camera and equipment -------------------------------------------------
    if (p.camera) {
        const size = p.cameraSize, camera = new T.Group(); camera.name = "Camera gimbal";
        const place = folding ? [0,Math.max(baseY-H*.16,p.gearHeight*.1+size*.5),L*.385] : racer ? [0,baseY+H*.3,L*.47] : ducted ? [0,baseY+H*.02,L*.5]
            : [0,Math.max(baseY-H*.5-size*.72,size*.62),L*(style === "phantom" ? .12 : style === "inspire" ? .34 : .4)];
        camera.position.set(...place); root.add(camera);
        const mountY = racer || ducted || folding ? 0 : baseY-H*.44-place[1];
        if (mountY > 0) {
            // A damped plate under the body and the yaw arm of the gimbal.
            const plate = new T.Group(); plate.position.copy(camera.position); root.add(plate);
            rod("Gimbal mount",[0,mountY,0],[0,mountY-size*.12,0],size*.42,dark,plate); rod("Gimbal support",[0,mountY-size*.1,-size*.05],[0,size*.44,-size*.35],size*.13,dark,plate);
            bar("Gimbal arm",[0,place[1]+size*.44,place[2]-size*.4],[0,place[1]-size*.05,place[2]-size*.5],[[0,size*.2,size*.12,.5],[1,size*.2,size*.12,.5]],dark);
        }
        camera.rotation.set(p.cameraPitch*Math.PI/180,p.cameraYaw*Math.PI/180,0);
        const shell = style === "phantom" ? material("Camera shell","#c9cccd") : dark, inside = (name,rows,mat) => loft(name,rows.map(([z,a,b,corner]) => ({center:[0,0,z*size],right:X,up:Y,a:a*size,b:b*size,corner})),mat,camera);
        inside("Camera housing",[[-.42,.3,.28,.5],[-.36,.4,.36,.4],[.1,.42,.38,.38],[.3,.4,.36,.4],[.34,.36,.32,.45]],shell);
        if (!racer && !ducted) for (const s of [-1,1]) rod("Camera pivot",[s*size*.36,0,-size*.08],[s*size*.56,0,-size*.08],size*.2,dark,camera);
        for (let j=0; j<p.cameraLenses; j++) {
            const single = p.cameraLenses === 1, r = size*(single ? .25 : .155), a = j*tau/p.cameraLenses+(p.cameraLenses === 3 ? Math.PI/2 : 0), lx = single ? 0 : Math.cos(a)*size*.2, ly = single ? 0 : Math.sin(a)*size*.17;
            rod("Lens barrel",[lx,ly,size*.28],[lx,ly,size*(single ? .47 : .4)],r*1.18,dark,camera);
            const lens = mesh("Camera lens",new T.CylinderGeometry(r,r,size*.03,segments(p,24)),glass,camera); lens.rotation.x = Math.PI/2; lens.position.set(lx,ly,size*(single ? .465 : .395));
        }
    }
    if (p.rtk) for (const s of [-1,1]) {
        const x = s*W*.36, z = -L*.3, y = baseY+H*.45;
        rod("RTK mast",[x,y,z],[x,y+H*.75,z],W*.03,dark); rod("RTK antenna",[x,y+H*.7,z],[x,y+H*.98,z],W*.085,accent,root,W*.07);
    }
    if (p.lidar) {rod("Top sensor",[0,labelY-H*.04,L*.2],[0,labelY+H*.34,L*.2],Math.min(W*.2,H*.42),dark); rod("Top sensor window",[0,labelY+H*.1,L*.2],[0,labelY+H*.24,L*.2],Math.min(W*.2,H*.42)*1.01,glass);}
    if (p.cargoTank) {
        const h = p.gearHeight*.72, y = baseY-H*.4-h/2;
        loft("Payload tank",[-.36,-.34,-.28,.28,.34,.36].map((z,i) => ({center:[0,y,z*L],right:X,up:Y,a:W*[.34,.4,.44,.44,.4,.34][i],b:h/2*[.8,.94,1,1,.94,.8][i],corner:.35})),paint);
        rod("Tank lid",[0,y+h*.48,L*.1],[0,y+h*.56,L*.1],W*.13,dark);
        for (const s of [-1,1]) {
            rod("Spray line",[s*W*.3,y-h*.3,-L*.2],[s*p.armSpan*.42,y-h*.36,-p.armLength*.36],A*.2,dark);
            rod("Spray head",[s*p.armSpan*.42,y-h*.6,-p.armLength*.36],[s*p.armSpan*.42,y-h*.2,-p.armLength*.36],A*.45,accent); rod("Spray disc",[s*p.armSpan*.42,y-h*.62,-p.armLength*.36],[s*p.armSpan*.42,y-h*.58,-p.armLength*.36],A*1.1,dark);
        }
    }
    addDeliveryDetails(p,{baseY,mesh,box,rod,ellipsoid,material,paint,accent,dark,motors});

    root.updateMatrixWorld(true);
    const bounds = new T.Box3().setFromObject(root), size = bounds.getSize(new T.Vector3());
    // The envelope does not get smaller when a two-blade propeller turns.
    const sweepBounds = new T.Box3().setFromObject(root,true);
    for (const prop of propellers) for (const s of [-1,1]) sweepBounds.expandByPoint(prop.position.clone().add(new T.Vector3(s*R,0,s*R)));
    const h = Math.min(W*.095,L*.065);
    return {root,propellers,bounds,sweepBounds,statusLamps,stats:{size,rotors:propellers.length},branding:{sides:[1],
        word:(u,v,scale) => [(u-2.7)*h*scale,labelY+.001,-L*.13-(v-.5)*h*scale],
        globe:(u,v,scale) => [u*h*.72*scale,labelY+.001,L*.02-v*h*.72*scale]}};
}
