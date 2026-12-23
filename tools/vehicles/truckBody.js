// Everything behind the cab of a styled truck: the frame, the running gear and the body for the cargo.
// Unlike the tables in cars/, this file works in real meters: d aft of the front bumper, w out to port, h up.
import * as T from "three";
import {segments} from "./detail.js";

const {clamp, lerp} = T.MathUtils;

// A box with round edges of the same radius on all sides: [across, up, along].
export function fillet([a,b,c],radius) {
    if (radius < .004) return new T.BoxGeometry(a,b,c); // a line or a thin plate
    const half = [a/2,b/2,c/2], q = Math.min(radius,...half), g = new T.BoxGeometry(2,2,2,4,4,4), v = g.attributes.position, n = g.attributes.normal, out = new T.Vector3();
    for (let i=0; i<v.count; i++) {
        // The subdivisions lie at the ends of the flat faces.
        const at = [v.getX(i),v.getY(i),v.getZ(i)].map((t,k) => Math.abs(t) > .9 ? Math.sign(t)*half[k] : Math.abs(t) > .1 ? Math.sign(t)*(half[k]-q) : 0);
        const flat = at.map((t,k) => clamp(t,q-half[k],half[k]-q));
        out.set(at[0]-flat[0],at[1]-flat[1],at[2]-flat[2]).normalize();
        v.setXYZ(i,flat[0]+out.x*q,flat[1]+out.y*q,flat[2]+out.z*q); n.setXYZ(i,out.x,out.y,out.z);
    }
    return g;
}

// The axles of a truck, in the length unit of its cab. The rear axles stand close together, and a truck with four axles steers with two.
export function chassisAxles(p, front, total, sz) {
    const d = 2*p.wheelRadius/sz, steered = p.axles > 3 ? 2 : 1, driven = p.axles-steered, second = front+d*1.9, pair = d*1.36;
    const last = steered > 1 ? second : front, rear = Math.max(last+d*1.2,Math.min(front+p.wheelbase/100*total,total-d*.62-(driven-1)*pair));
    return [front,...steered > 1 ? [second] : [],...Array.from({length:driven},(_,i) => rear+i*pair)];
}

export function addTruckBody({p,table,root,mesh,materials,surface,axles,cabEnd,cabTop,rise,r,dual}) {
    const L = p.length, W = p.width, half = W/2, frame = r*2+.02, deck = frame+.12, style = p.cargoStyle;
    const cargo = surface("Cargo paint",p.cargoColor,p.roughness,{metalness:.12}), tank = surface("Tank metal",p.cargoColor,.22,{metalness:.55}), steel = surface("Frame steel","#2a2d30",.75,{metalness:.2});
    const zinc = surface("Bright metal","#a9b0b5",.38,{metalness:.6}), wood = surface("Deck boards","#7d6a52",.9), reflector = surface("Reflective tape","#d8423a",.4);
    const first = axles.findIndex((x,i) => i >= (axles.length > 3 ? 2 : 1)), rearAxles = axles.slice(first), top = Math.max(deck+.35,p.height*p.cargoLevel/100);
    const from = cabEnd+Math.min(.12,L*.03), to = L-.06, length = Math.max(.1,to-from);

    // Small parts with one name and one material become one mesh.
    const parts = new Map();
    const put = (name,geometry,material,matrix,parent = root) => {
        const key = `${name}|${material.name}|${parent.uuid}`;
        if (!parts.has(key)) parts.set(key,{name,material,parent,list:[]});
        parts.get(key).list.push((geometry.index ? geometry.toNonIndexed() : geometry).applyMatrix4(matrix));
        geometry.dispose();
    };
    const spot = (d,w,h) => new T.Vector3(w,h,L/2-d), one = new T.Vector3(1,1,1);
    const block = (name,size,at,material = steel,{radius = .012,turn = [0,0,0],parent} = {}) => put(name,fillet(size,radius),material,
        new T.Matrix4().compose(parent ? new T.Vector3(...at) : spot(...at),new T.Quaternion().setFromEuler(new T.Euler(...turn)),one),parent);
    const pole = (name,a,b,radius,material = steel,parent,ends = radius) => {
        const u = parent ? new T.Vector3(...a) : spot(...a), v = parent ? new T.Vector3(...b) : spot(...b), axis = v.clone().sub(u);
        put(name,new T.CylinderGeometry(ends,radius,axis.length(),segments(p,14)),material,new T.Matrix4().compose(u.clone().lerp(v,.5),new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize()),one),parent);
    };
    const both = fn => {for (const s of [1,-1]) fn(s);};
    // A side view [d, h], pulled across the truck.
    const profile = (name,outline,width,material) => {
        const shape = new T.Shape(outline.map(([d,h]) => new T.Vector2(d,h))), bevel = .02;
        const g = new T.ExtrudeGeometry(shape,{depth:width-2*bevel,bevelEnabled:true,bevelSize:bevel,bevelOffset:-bevel,bevelThickness:bevel,bevelSegments:2,curveSegments:16});
        // The shape lies in x (aft) and y (up). It turns so that aft is -Z and the depth runs across.
        put(name,g,material,new T.Matrix4().makeTranslation(-width/2+bevel,0,L/2).multiply(new T.Matrix4().makeRotationY(Math.PI/2)));
    };
    // A strip bent around a wheel: a mudguard.
    const guard = (d,w,width,radius,a0,a1,material) => {
        const n = segments(p,14), position = [], index = [];
        for (let i=0; i<=n; i++) for (const s of [-.5,.5]) {const a = lerp(a0,a1,i/n); position.push(...spot(d-radius*Math.cos(a),w+s*width,r+radius*Math.sin(a)).toArray());}
        for (let i=0; i<n; i++) {const a = i*2; index.push(a,a+1,a+2,a+1,a+3,a+2,a,a+2,a+1,a+1,a+2,a+3);}
        const g = new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(position,3)); g.setIndex(index);
        const flat = g.toNonIndexed(); flat.computeVertexNormals();
        g.dispose(); put("Mudguard",flat,material,new T.Matrix4());
    };

    // -- Frame and running gear -----------------------------------------------
    const start = Math.min(.9,cabEnd*.5), beam = Math.min(.26,r*.5);
    both(s => block("Chassis rail",[.08,beam,L-start-.12],[(start+L-.12)/2,s*W*.17,frame-beam/2]));
    for (let d=cabEnd+.2; d<L-.2; d+=1.1) block("Frame crossmember",[W*.34,beam*.6,.08],[d,0,frame-beam/2]);
    axles.forEach((d,i) => {
        pole(`Axle ${i}`,[d,-half+.15,r],[d,half-.15,r],r*.15);
        if (i >= first) put("Axle drive",new T.SphereGeometry(r*.42,segments(p,16),segments(p,12)),steel,new T.Matrix4().compose(spot(d,0,r),new T.Quaternion(),one));
        both(s => block("Leaf spring",[.08,.05,r*2.3],[d,s*W*.17,r+r*.32]));
    });
    pole("Drive shaft",[start+.6,0,frame-.2],[axles.at(-1),0,r+.05],.055);
    const wide = dual(axles.length-1) ? p.tireWidth*2.1 : p.tireWidth*1.1;
    // The space between the front and rear wheels holds the tank, the batteries and the side guards.
    const gapFrom = Math.max(cabEnd,axles[first-1]+r+.12)+.05, gapTo = rearAxles[0]-r-.18, space = gapTo-gapFrom, low = Math.max(.32,r*.8), high = frame-.02;
    const full = ["fire","ambulance"].includes(style), tractor = style === "fifthwheel", longTank = Math.min(1.5,space*(tractor ? .9 : .42));
    if (space > .45 && !full && !table.chassis.fairing) {
        const radius = (high-low)/2;
        block("Fuel tank",[Math.min(.62,W*.26),radius*2,longTank],[gapFrom+longTank/2,half-.36,low+radius],zinc,{radius:radius*.55});
        for (const t of [.22,.78]) block("Tank strap",[Math.min(.64,W*.266),radius*2+.014,.045],[gapFrom+longTank*t,half-.36,low+radius],steel,{radius:radius*.55});
        block("Battery box",[.5,(high-low)*.8,Math.min(.75,longTank)],[gapFrom+Math.min(.75,longTank)/2,-half+.32,low+(high-low)*.55],steel,{radius:.03});
        for (const h of [.35,.75]) if (longTank > 1) pole("Air tank",[gapFrom+.85,-half+.3,low+(high-low)*h],[gapFrom+longTank+.1,-half+.3,low+(high-low)*h],.11,steel);
    }
    if (space > 1.6 && !full && !tractor) both(s => {
        for (const h of [.18,.62]) block("Side guard",[.03,.1,gapTo-gapFrom-longTank-.12],[(gapFrom+longTank+.1+gapTo)/2,s*(half-.06),lerp(low,high,h)],zinc);
        for (const t of [.12,.88]) block("Side guard post",[.04,high-low+.1,.06],[lerp(gapFrom+longTank+.1,gapTo,t),s*(half-.1),(low+high)/2],steel);
    });
    if (!full) rearAxles.forEach((d,i) => both(s => {
        const inward = s*(half-.03-wide/2), last = i === rearAxles.length-1;
        guard(d,inward,wide+.03,r+.07,i ? .95 : .15,last ? Math.PI-.15 : Math.PI-.95,materials.black);
        if (last) block("Mudflap",[wide,r*.95,.015],[d+r+.09,inward,r*.98],materials.black);
    }));

    // -- Rear end: bumper, lamps, plate ---------------------------------------
    const tail = L-.05, bar = Math.max(.42,r*.95);
    function rearLamps(d,h,w,upright = false) {
        const size = upright ? [.13,.42] : [.44,.14];
        both(s => {
            block("Lamp housing",[size[0]+.03,size[1]+.03,.06],[d-.02,s*w,h],materials.black);
            // Sitrec draws the glow of the lamp at its light, just behind the lens.
            const lens = mesh(`Tail lamp ${s}`,fillet(upright ? [.11,.15,.03] : [.16,.11,.03],.012),materials.red);
            lens.position.copy(spot(d+.014,s*(upright ? w : w+.12),upright ? h+.11 : h));
            lens.userData.lampPosition = lens.position.clone().setZ(lens.position.z-.06).toArray(); lens.userData.onSkin = true;
            block("Rear indicator",upright ? [.11,.11,.03] : [.12,.11,.03],[d+.014,s*(upright ? w : w-.03),upright ? h-.04 : h],materials.amber);
            block("Reversing light",upright ? [.11,.09,.03] : [.1,.11,.03],[d+.014,s*(upright ? w : w-.15),upright ? h-.15 : h],materials.plate);
        });
    }
    if (!full) {
        block("Rear bumper",[W*.92,.12,.08],[tail-.04,0,bar],style === "box" ? zinc : steel);
        both(s => block("Rear bumper bracket",[.06,frame-bar,.06],[tail-.1,s*W*.17,(frame+bar)/2]));
        rearLamps(tail-.02,bar+.17,half-.32);
        block("Number plate",[.5,.11,.012],[tail-.01,0,bar+.17],materials.plate);
    }

    // -- Cargo ----------------------------------------------------------------
    const side = {h:(deck+top)/2,d:(from+to)/2,w:half,length:length*.86,height:Math.max(.12,(top-deck)*.7)};
    // Panels and lines for bodies with doors. A line stands 3 mm out of the paint.
    const line = (d0,h0,d1,h1,s,w = half) => block("Panel gap",[.006,Math.max(.012,Math.abs(h1-h0)),Math.max(.012,Math.abs(d1-d0))],[(d0+d1)/2,s*w,(h0+h1)/2],materials.seam,{radius:.001});
    const doorFrame = (d0,h0,d1,h1,s,w = half) => {line(d0,h0,d1,h0,s,w); line(d0,h1,d1,h1,s,w); line(d0,h0,d0,h1,s,w); line(d1,h0,d1,h1,s,w);};
    const rearLine = (w0,h0,w1,h1,d = to) => block("Panel gap",[Math.max(.012,Math.abs(w1-w0)),Math.max(.012,Math.abs(h1-h0)),.006],[d,(w0+w1)/2,(h0+h1)/2],materials.seam,{radius:.001});
    const arch = (d,radius,way = 1) => Array.from({length:19},(_,i) => {const a = Math.PI*i/18; return [d-way*radius*Math.cos(a),r+radius*Math.sin(a)];});
    // The wind deflector on the cab roof in front of a tall body.
    const step = top-cabTop;
    if (style === "box" && table.chassis.deflector !== false && step > .3) {
        const [a,b] = [cabEnd*.42,cabEnd-.05];
        profile("Roof deflector",[[a,cabTop-.05],[a+.02,cabTop+.02],[lerp(a,b,.35),cabTop+step*.55],[lerp(a,b,.7),cabTop+step*.86],[b,top-.08],[b,cabTop-.05]],W*.74,materials.paint);
    }
    if (style === "box") {
        block("Cargo box",[W-.02,top-deck,length],[(from+to)/2,0,(top+deck)/2],cargo,{radius:.035});
        both(s => {
            for (const h of [deck+.06,top-.045]) block("Cargo rail",[.03,h > deck+.1 ? .09 : .13,length+.004],[(from+to)/2,s*(half-.008),h],zinc,{radius:.008});
            for (const d of [from+.04,to-.04]) block("Corner post",[.035,top-deck,.09],[d,s*(half-.01),(top+deck)/2],zinc,{radius:.008});
            for (let d=from+1.2; d<to-.5; d+=1.2) line(d,deck+.14,d,top-.1,s,half-.012);
            // Rear doors with locking bars.
            block("Rear cargo door",[W/2-.09,top-deck-.2,.03],[to+.005,s*(W/4-.025),(top+deck)/2-.01],cargo,{radius:.008});
            for (const w of [.18,.72]) {pole("Lock bar",[to+.04,s*W*.5*w,deck+.06],[to+.04,s*W*.5*w,top-.08],.013,zinc); block("Lock handle",[.2,.03,.02],[to+.055,s*W*.5*w-s*.08,deck+.42],zinc,{radius:.006});}
            for (const t of [.12,.38,.62,.88]) block("Door hinge",[.12,.06,.02],[to+.024,s*(half-.1),lerp(deck,top,t)],zinc,{radius:.006});
            block("Marker lens",[.1,.04,.02],[to+.012,s*(half-.16),top-.045],reflector,{radius:.006}); block("Marker lens front",[.1,.04,.02],[from-.012,s*(half-.16),top-.045],materials.amber,{radius:.006});
            for (let d=from+.35; d<to-.2; d+=.6) block("Reflective strip",[.004,.05,.3],[d,s*(half+.0085),deck+.06],reflector,{radius:.001});
        });
        rearLine(-.006,deck+.1,.006,top-.1,to+.021);
    }
    // An open bed is a flatbed with sides that fold down.
    if (style === "flatbed" || style === "pickup") {
        block("Cargo bed deck",[W-.08,.05,length],[(from+to)/2,0,deck+.03],wood,{radius:.005});
        for (let i=1; i<12; i++) block("Deck board gap",[.008,.004,length-.02],[(from+to)/2,(i/12-.5)*(W-.08),deck+.0565],materials.seam,{radius:.001});
        both(s => {
            block("Cargo rail",[.06,.14,length],[(from+to)/2,s*(half-.03),deck],cargo,{radius:.01});
            for (let d=from+.4; d<to-.2; d+=.75) block("Stake pocket",[.025,.13,.1],[d,s*(half+.006),deck],steel,{radius:.004});
        });
        for (let d=from+.3; d<to; d+=.6) block("Deck crossmember",[W-.12,.09,.05],[d,0,deck-.04]);
        block("Cargo rail",[W,.14,.06],[to-.03,0,deck],cargo,{radius:.01});
        // Headboard.
        const board = Math.min(1.25,cabTop-deck);
        block("Headboard",[W-.06,.09,.07],[from+.05,0,deck+board],cargo); block("Headboard",[W-.06,.09,.07],[from+.05,0,deck+board*.5],cargo);
        for (const w of [-.48,-.32,-.16,0,.16,.32,.48]) block("Headboard",[Math.abs(w) > .4 ? .1 : .05,board,.06],[from+.05,w*(W-.1),deck+board/2],cargo);
        block("Headboard panel",[W-.12,board*.5,.02],[from+.05,0,deck+board*.25],cargo);
        if (style === "pickup") {
            const wall = Math.min(.55,board*.45), h = deck+.08+wall/2, n = Math.max(1,Math.round(length/2.2)), panel = (length-.12)/n;
            both(s => {
                for (let i=0; i<n; i++) {
                    const d = from+.1+(i+.5)*panel;
                    block("Bed side",[.035,wall,panel-.07],[d,s*(half-.02),h],cargo);
                    for (const t of [.25,.5,.75]) block("Bed side rib",[.018,.025,panel-.12],[d,s*(half+.003),deck+.08+wall*t],cargo,{radius:.005});
                    for (const t of [.12,.88]) block("Bed side latch",[.03,.09,.05],[d+(t-.5)*(panel-.07),s*(half+.008),h+wall*.3],zinc,{radius:.006});
                }
                for (let i=0; i<=n; i++) block("Bed post",[.06,wall+.06,.06],[from+.1+i*panel,s*(half-.02),h],steel);
            });
            block("Bed end",[W-.1,wall,.035],[to-.02,0,h],cargo);
            for (const t of [.25,.5,.75]) block("Bed side rib",[W-.2,.025,.018],[to+.003,0,deck+.08+wall*t],cargo,{radius:.005});
        }
        Object.assign(side,{h:style === "pickup" ? deck+.3 : deck,height:style === "pickup" ? .3 : .12});
    }
    if (style === "dump") {
        // The body turns around a hinge at the rear end of the frame. Its own frame of reference: z forward of the hinge, y above it.
        const bed = new T.Group(), hinge = L-.45; bed.name = "Cargo bed"; bed.position.copy(spot(hinge,0,deck-.02)); bed.rotation.x = -p.dumpTilt*Math.PI/180; root.add(bed);
        const long = Math.max(.2,hinge-from), over = L-.1-hinge, tall = Math.max(.35,top-deck), wall = .05, bend = Math.min(.42,tall*.4), wideAt = half-.03, foot = half-.16;
        // A tub: flat floor, round lower corners, sides that lean out.
        const outline = inset => {
            const list = [], n = 7;
            for (let i=0; i<=n; i++) {const a = Math.PI/2*i/n; list.push([foot-bend+(bend-inset)*Math.sin(a),bend-(bend-inset)*Math.cos(a)]);}
            list.push([wideAt-inset,tall]); return list;
        };
        const right = outline(0), rightIn = outline(wall), ring = [...right,...rightIn.slice().reverse(),...rightIn.map(([w,h]) => [-w,h]),...right.slice().reverse().map(([w,h]) => [-w,h])];
        const solid = [...right,...right.slice().reverse().map(([w,h]) => [-w,h])], shape = list => new T.Shape(list.map(([w,h]) => new T.Vector2(w,h)));
        const slab = (name,list,depth,z,material,lean = 0) => put(name,new T.ExtrudeGeometry(shape(list),{depth,bevelEnabled:false}),material,new T.Matrix4().makeTranslation(0,.06,z).multiply(new T.Matrix4().makeRotationX(lean)),bed);
        slab("Tipper tub",ring,long+over-.05,-over+.05,cargo); slab("Tipper front",solid,.06,long-.06,cargo); slab("Tailgate",solid.map(([w,h]) => [w*.985,Math.max(.02,h-.04)]),.06,-over,cargo,.05);
        const part = {parent:bed};
        for (const s of [1,-1]) {
            block("Tipper top rail",[.13,.11,long+over],[s*(wideAt-.02),tall+.05,(long-over)/2],cargo,part);
            for (let z=.1; z<long-.1; z+=Math.max(.75,(long-.3)/5)) {
                const slope = Math.atan2(wideAt-foot,tall-bend);
                block("Tipper rib",[.06,tall-bend+.02,.11],[s*((wideAt+foot)/2+.025),.06+(tall+bend)/2,z],cargo,{...part,turn:[0,0,-s*slope]});
            }
            block("Tipper longitudinal",[.1,.16,long+over*.6],[s*W*.17,-.02,(long-over*.6)/2],steel,part);
            block("Tailgate hinge",[.05,.16,.18],[s*(wideAt-.12),tall+.1,-over+.04],steel,part);
            block("Tailgate rib",[.09,tall-.16,.05],[s*W*.2,.06+tall/2,-over-.03],cargo,part);
        }
        block("Tailgate rib",[W*.8,.1,.05],[0,tall*.96,-over-.03],cargo,part);
        // The shield over the cab.
        const shield = Math.min(1.1,cabEnd*.5);
        block("Cab shield",[W-.12,.05,shield],[0,tall+.1,long+shield/2-.03],cargo,part);
        both(s => block("Cab shield",[.05,.14,shield],[s*(W/2-.08),tall+.08,long+shield/2-.03],cargo,part));
        // The hoist between the frame and the front of the tub.
        const a = p.dumpTilt*Math.PI/180, eye = [tall*.62,long+.07], end = [0,deck-.02+eye[0]*Math.cos(a)+eye[1]*Math.sin(a),L/2-hinge+eye[1]*Math.cos(a)-eye[0]*Math.sin(a)], base = [0,frame-.1,L/2-from-.02];
        const between = t => base.map((v,i) => lerp(v,end[i],t));
        for (const [t0,t1,radius] of [[0,.42,.1],[.3,.7,.08],[.6,1,.06]]) {
            const node = mesh("Hoist cylinder",new T.CylinderGeometry(radius,radius,1,segments(p,14)),zinc), u = new T.Vector3(...between(t0)), v = new T.Vector3(...between(t1));
            node.position.copy(u).lerp(v,.5); node.scale.y = u.distanceTo(v); node.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.sub(u).normalize());
        }
        Object.assign(side,{w:half,h:deck+tall*.6,height:tall*.5});
    }
    if (style === "tanker") {
        const tall = top-deck-.25, a = half-.06, b = tall/2, mid = deck+.12+b, dome = Math.min(.32,length*.12), n = 6, rows = [];
        for (let i=0; i<=n; i++) {const t = Math.PI/2*i/n; rows.push([Math.max(1e-4,Math.sin(t)**.75),-length/2+dome*(1-Math.cos(t))]);}
        const oval = (list,name,material) => put(name,new T.LatheGeometry(list.map(([q,z]) => new T.Vector2(q,z)),segments(p,48)),material,
            new T.Matrix4().compose(spot((from+to)/2,0,mid),new T.Quaternion().setFromEuler(new T.Euler(Math.PI/2,0,0)),new T.Vector3(1,1,1)).multiply(new T.Matrix4().makeScale(a,1,b)));
        oval([...rows,...rows.slice().reverse().map(([q,z]) => [q,-z])],"Cargo tank",tank);
        for (let i=0; i<5; i++) {const z = lerp(-length/2+dome,length/2-dome,i/4); oval([[.99,z-.04],[1.012,z-.035],[1.012,z+.035],[.99,z+.04]],"Tank band",zinc);}
        // Cradle, walkway with a rail, hatches, ladder and valve cabinet.
        both(s => block("Tank cradle",[.12,.22,length-dome*2],[(from+to)/2,s*W*.2,deck+.06]));
        block("Walkway",[.55,.03,length-dome*3],[(from+to)/2,0,mid+b+.045],zinc);
        for (let i=0; i<4; i++) {const d = lerp(from+dome*2.2,to-dome*2.2,i/3); pole("Tank hatch",[d,0,mid+b-.02],[d,0,mid+b+.14],.24,zinc); pole("Tank hatch lid",[d,0,mid+b+.14],[d,0,mid+b+.17],.2,steel);}
        both(s => {for (let i=0; i<5; i++) {const d = lerp(from+dome*1.6,to-dome*1.6,i/4); pole("Tank handrail",[d,s*.42,mid+b*.95],[d,s*.42,mid+b+.3],.014,zinc);} pole("Tank handrail",[from+dome*1.6,s*.42,mid+b+.3],[to-dome*1.6,s*.42,mid+b+.3],.014,zinc);});
        for (const w of [.3,.72]) pole("Ladder",[to+.03,w,bar+.25],[to-.02,w,mid+b+.2],.016,zinc);
        for (let h=bar+.4; h<mid+b; h+=.28) pole("Ladder",[to+.03-(h-bar)*.012,.3,h],[to+.03-(h-bar)*.012,.72,h],.012,zinc);
        both(s => pole("Hose tube",[gapFrom+.1,s*(half-.16),deck+.02],[to-.25,s*(half-.16),deck+.02],.085,zinc));
        if (space > 1.6) {block("Valve cabinet",[.34,.5,.95],[gapTo-.55,half-.19,frame-.12],zinc,{radius:.02}); block("Valve cabinet",[.34,.5,.95],[gapTo-.55,-half+.19,frame-.12],zinc,{radius:.02});}
        both(s => block("Hazard panel",[.012,.3,.4],[gapTo-.55,s*(half-.012),frame-.1],surface("Orange panel","#e57a1f",.6),{radius:.003}));
        Object.assign(side,{h:mid,w:a+.01,height:tall*.4});
    }
    if (tractor) {
        const middle = (rearAxles[0]+rearAxles.at(-1))/2-.12, plate = [], n = 10;
        // The coupling plate has a slot that opens to the rear.
        for (let i=0; i<=n; i++) {const a = Math.PI*i/n; plate.push([.46*Math.cos(a),.1+.36*Math.sin(a)]);}
        plate.push([-.46,-.35],[-.3,-.5],[-.09,-.12],[-.05,0],[.05,0],[.09,-.12],[.3,-.5],[.46,-.35]);
        const g = new T.ExtrudeGeometry(new T.Shape(plate.map(([x,y]) => new T.Vector2(x,y))),{depth:.05,bevelEnabled:true,bevelSize:.01,bevelThickness:.01,bevelSegments:1});
        put("Fifth wheel",g,steel,new T.Matrix4().compose(spot(middle,0,frame+.24),new T.Quaternion().setFromEuler(new T.Euler(Math.PI/2+.08,0,0)),one));
        both(s => {block("Fifth wheel mount",[.1,.2,.4],[middle,s*.36,frame+.1]); block("Fifth wheel slide",[.07,.04,1.1],[middle,s*.42,frame+.015]);});
        const walk = Math.min(.95,rearAxles[0]-r-from-.05);
        if (walk > .2) block("Catwalk",[.86,.03,walk],[from+walk/2,0,frame+.02],zinc);
        ["#b42a24","#2a55a8","#c9a227"].forEach((color,i) => {
            const points = Array.from({length:40},(_,k) => {const t = k/39; return spot(cabEnd+.12+.5*t+.045*Math.cos(k*1.5),(i-1)*.16+.045*Math.sin(k*1.5),frame+1.2-.95*t**1.5);});
            put("Air line",new T.TubeGeometry(new T.CatmullRomCurve3(points),80,.011,5),surface(`Air line ${i}`,color,.6),new T.Matrix4());
        });
        if (table.chassis.stacks) both(s => {
            pole("Exhaust stack",[cabEnd+.16,s*(half-.3),frame+.1],[cabEnd+.16,s*(half-.3),cabTop*.62],.1,materials.chrome); pole("Exhaust stack",[cabEnd+.16,s*(half-.3),cabTop*.62],[cabEnd+.16,s*(half-.3),cabTop*.98],.065,materials.chrome);
            pole("Exhaust bore",[cabEnd+.16,s*(half-.3),cabTop*.98-.01],[cabEnd+.16,s*(half-.3),cabTop*.98+.004],.058,materials.seam);
        });
        Object.assign(side,{d:cabEnd*.7,length:Math.max(.4,cabEnd*.4),h:cabTop*.45,height:.4});
    }
    if (style === "compactor") {
        // A curved body, and behind it the hopper that lifts and presses the refuse.
        const hopper = Math.min(1.75,length*.3), a = to-hopper, shape = [], n = 6, w0 = half-.03;
        for (const [cw,ch,q0] of [[w0-.12,deck+.12,-Math.PI/2],[w0-.28,top-.28,0]]) for (let i=0; i<=n; i++) {const q = q0+Math.PI/2*i/n, k = q0 ? .12 : .28; shape.push([cw+k*Math.cos(q),ch+k*Math.sin(q)]);}
        const section = [...shape,...shape.slice().reverse().map(([w,h]) => [-w,h])], extrude = (name,depth,d,grow,material) => put(name,new T.ExtrudeGeometry(new T.Shape(section.map(([w,h]) => new T.Vector2(w*grow,deck+(h-deck)*(1+(grow-1)*.6)))),{depth,bevelEnabled:false}),material,new T.Matrix4().makeTranslation(0,0,L/2-d));
        extrude("Cargo box",a-from,a,1,cargo);
        for (let d=from+.12; d<a; d+=Math.max(.7,(a-from-.24)/5)) extrude("Body rib",.09,d+.09,1.022,cargo);
        const lip = deck-.18;
        profile("Hopper",[[a,top+.02],[a+hopper*.42,top+.05],[a+hopper*.62,top-.25],[a+hopper*.72,lerp(lip,top,.52)],[to,lip+.42],[to,lip],[a+hopper*.75,lip-.28],[a+.12,lip-.02],[a,deck+.02]],W-.06,cargo);
        block("Hopper opening",[W-.5,.02,.03],[to-.1,0,lip+.5],materials.black);
        const slope = Math.atan2(lerp(lip,top,.52)-lip-.42,hopper*.28);
        block("Hopper opening",[W-.44,(lerp(lip,top,.52)-lip-.42)*.98/Math.sin(slope),.02],[a+hopper*.86+.006,0,(lerp(lip,top,.52)+lip+.42)/2+.006],materials.black,{turn:[Math.PI/2-slope,0,0]});
        both(s => {
            pole("Lift cylinder",[a+.12,s*half,top-.3],[a+hopper*.38,s*half,lerp(lip,top,.42)],.055); pole("Lift rod",[a+hopper*.38,s*half,lerp(lip,top,.42)],[a+hopper*.56,s*half,lip+.12],.032,zinc);
            block("Beacon lens",[.16,.12,.16],[a+hopper*.3,s*(half-.3),top+.1],materials.amber,{radius:.05});
        });
        block("Bin lift",[W-.35,.1,.12],[to+.03,0,lip+.38],steel); block("Bin lift",[W-.35,.45,.05],[to+.04,0,lip+.1],zinc);
        for (let i=0; i<14; i++) block("Bin lift tooth",[.05,.09,.03],[to+.07,(i/13-.5)*(W-.5),lip+.42],zinc,{radius:.004});
        both(s => block("Crew step",[.5,.04,.35],[to-.02,s*(half-.4),bar-.02],zinc));
        Object.assign(side,{d:(from+a)/2,length:(a-from)*.8,w:half-.02});
    }
    if (full) {
        // The body reaches down between the wheels, with an opening over the rear axle.
        const floor = style === "fire" ? .42 : .4, d = rearAxles[0], q = r+.1, front = cabEnd+(style === "fire" ? .06 : .02), outline = [[front,floor],[front,top],[to,top],[to,floor+.08]];
        const wheels = rearAxles.slice().reverse().flatMap(at => arch(at,q,-1).map(([x,h]) => [x,Math.max(floor+.04,h)]));
        profile(style === "fire" ? "Fire body" : "Ambulance body",[...outline,...wheels],W-.01,cargo);
        both(s => rearAxles.forEach(at => guard(at,s*(half-.02),.07,q+.005,.05,Math.PI-.05,style === "fire" ? zinc : materials.black)));
        rearLamps(to+.03,floor+.62,half-.14,true);
        block("Number plate",[.5,.11,.012],[to+.012,-.5,floor+.3],materials.plate); block("Rear bumper",[W*.94,.16,.3],[to+.1,0,floor+.02],style === "fire" ? zinc : materials.black,{radius:.03});
        const sill = floor+.14, over = r+q+.12;
        if (style === "fire") {
            const shutter = (d0,d1,h0,h1,s) => {
                block("Roller shutter",[.02,h1-h0,d1-d0],[(d0+d1)/2,s*(half-.002),(h0+h1)/2],zinc,{radius:.006});
                for (let h=h0+.06; h<h1-.12; h+=.075) block("Shutter slat gap",[.004,.008,d1-d0-.03],[(d0+d1)/2,s*(half+.0088),h],steel,{radius:.001});
                block("Shutter handle",[.03,.05,d1-d0-.08],[(d0+d1)/2,s*(half+.006),h0+.03],materials.black,{radius:.01});
            };
            const upper = top-.42, a = d-q-.08, b = d+q+.08;
            both(s => {
                const width = (a-front-.12), n = width > 1.5 ? 2 : 1;
                for (let i=0; i<n; i++) if (width > .4) shutter(front+.08+i*width/n,front+.08+(i+1)*width/n-.07,sill,upper,s);
                shutter(a+.03,b-.03,over,upper,s); if (to-b > .45) shutter(b+.04,to-.1,sill,upper,s);
                block("Grab rail",[.03,.03,length*.8],[(front+to)/2,s*(half+.03),top-.1],zinc,{radius:.012});
                block("Rear shutter post",[.06,top-floor-.7,.04],[to+.01,s*.62,(top+floor)/2+.2],zinc); pole("Grab rail",[to+.07,s*(half-.28),floor+.9],[to+.07,s*(half-.28),top-.3],.016,zinc);
                block("Scene light",[.03,.1,.3],[(front+to)/2+.6,s*(half+.008),top-.24],materials.plate);
                block("Blue rear lens",[.2,.1,.08],[to-.1,s*(half-.2),top+.05],surface("Blue lens","#1d4fb8",.25),{radius:.03});
            });
            block("Rear shutter",[1.2,top-floor-.75,.02],[to+.008,0,(top+floor)/2+.2],zinc,{radius:.006});
            for (let h=floor+.75; h<top-.25; h+=.075) block("Rear slat gap",[1.17,.008,.004],[to+.0195,0,h],steel,{radius:.001});
            // Lockers and a ladder on the roof.
            block("Roof locker",[.55,.28,length*.42],[from+length*.3,-half+.4,top+.13],zinc,{radius:.02});
            if (p.roofRack) {
                const h = top+.3, a = from-.05, b = to-.1, w = .38;
                for (const x of [w-.22,w+.22]) for (const up of [0,.09]) block("Ladder",[.035,.055,b-a],[(a+b)/2,x,h+up],zinc,{radius:.008});
                for (let x=a+.15; x<b; x+=.3) pole("Ladder",[x,w-.22,h+.045],[x,w+.22,h+.045],.014,zinc);
                for (const x of [a+.7,b-.5]) block("Ladder gantry",[.62,.3,.06],[x,w,top+.13],steel);
            }
        } else {
            const upper = top-.16;
            both(s => {
                // Locker doors, and on the right a door for the crew.
                doorFrame(front+.1,sill,front+.62,upper,s); if (to-d-q > .5) doorFrame(d+q+.12,sill,to-.12,upper,s); if (d-q-.1-front-.72 > .4) doorFrame(front+.72,s > 0 ? over : sill-.05,Math.min(front+1.6,d-q-.12),upper,s);
                doorFrame(d-q*.8,over+.06,d+q*.8,upper,s);
                for (const at of [front+.2,front+.82,d+q+.24]) if (at < to-.2) block("Door handle",[.03,.05,.12],[at,s*(half+.008),lerp(sill,upper,.45)],materials.black);
                block("Side window",[.012,.42,.5],[Math.min(front+1.16,d-q-.5),s*(half+.002),upper-.42],materials.glass,{radius:.004});
                for (const t of [.06,.36,.64,.94]) block("Warning lens",[.03,.13,.2],[lerp(front,to,t),s*(half+.004),top-.09],t === .36 ? materials.plate : reflector,{radius:.012});
                block("Rear window",[.42,.5,.012],[to+.002,s*.4,upper-.45],materials.glass,{radius:.004}); block("Warning lens rear",[.2,.13,.03],[to+.004,s*(half-.2),top-.09],reflector,{radius:.012}); block("Warning lens front",[.2,.13,.03],[front-.004,s*(half-.2),top-.09],reflector,{radius:.012});
                rearLine(s*.86-.006,sill,s*.86+.006,upper,to+.001); block("Door handle",[.03,.2,.03],[to+.015,s*.08,lerp(sill,upper,.42)],materials.black);
            });
            rearLine(-.006,sill,.006,upper,to+.001); rearLine(-.86,upper,.86,upper,to+.001); rearLine(-.86,sill,.86,sill,to+.001);
            block("Warning lens front",[.2,.13,.03],[front-.004,0,top-.09],materials.plate,{radius:.012}); block("Roof vent",[.6,.14,.6],[to-.9,0,top+.05],materials.plate,{radius:.05});
        }
        Object.assign(side,{h:Math.min(top-.2,over+.5),d:(front+to)/2,length:(to-front)*.8,height:.3,w:half});
    }
    if (p.sideStripe && !["none","fifthwheel","flatbed","pickup"].includes(style)) {
        const list = table.stripe.map(v => v[1]*rise), [a,b] = [Math.min(...list),Math.max(...list)];
        both(s => block("Side stripe",[.012,b-a,to-from+.05],[(from+to)/2,s*(half+(style === "fire" ? .0085 : -.001)),(a+b)/2],materials.trim,{radius:.002}));
    }

    for (const {name,material,parent,list} of parts.values()) {
        const count = list.reduce((sum,g) => sum+g.attributes.position.count,0), position = new Float32Array(count*3), normal = new Float32Array(count*3);
        let at = 0;
        for (const g of list) {position.set(g.attributes.position.array,at*3); normal.set(g.attributes.normal.array,at*3); at += g.attributes.position.count; g.dispose();}
        const g = new T.BufferGeometry(); g.setAttribute("position",new T.BufferAttribute(position,3)); g.setAttribute("normal",new T.BufferAttribute(normal,3));
        mesh(name,g,material,parent);
    }
    return {brandArea:{sidePoint:(s,z,y) => [s*(side.w+.012),y,z],y:side.h,z:L/2-side.d,length:side.length,height:side.height}};
}
