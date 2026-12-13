import {BufferGeometry, Float32BufferAttribute, CylinderGeometry, DoubleSide} from "three";
import {segments} from "./detail.js";

export function addDeliveryDetails(p, {baseY, mesh, box, rod, ellipsoid, material, paint, accent, dark, motors}) {
    const {length:L, width:W, height:H, armThickness:T} = p;
    if (p.droneBody === "hybrid") {
        // Longitudinal boom layout in hover. The outer wing panels sweep
        // aft and curl up, while the tailplane sits on a single narrow boom.
        const wing = (name,span,chord,z,y,rise) => {
            const points = [], indices = [], rows = segments(p,36), sides = segments(p,16);
            for (let i=0;i<=rows;i++) {
                const s = i/rows*2-1, t = Math.abs(s);
                const outer = Math.max(0,(t-.63)/.37);
                for (let j=0;j<=sides;j++) {
                    const a = j/sides*2*Math.PI;
                    const depth = Math.cos(a)*.5*chord*(1-outer*.43);
                    points.push(s*span/2, y+rise*outer**5+Math.sin(a)*chord*.068*(1-t**3),
                        z+depth-chord*(rise ? .49*outer : t*t*.16));
                    if (i && j) {
                        const c = i*(sides+1)+j, b = c-sides-1;
                        indices.push(b-1,b,c,c,c-1,b-1);
                    }
                }
            }
            const g = new BufferGeometry(); g.setAttribute("position",new Float32BufferAttribute(points,3));
            g.setIndex(indices);g.computeVertexNormals();
            mesh(name,g,material("Composite wing",p.bodyColor,{side:DoubleSide}));
        };
        const y = baseY+H*.23;
        wing("Delivery wing",p.armSpan*1.56,L*.43,0,y,H*1.10);
        rod("Tail boom",[0,y,-L*.21],[0,y,-L*1.24],T,paint);
        wing("Tailplane",p.armSpan*.55,L*.235,-L*1.24,y,0);
        for (const [x,z] of motors) {
            rod("Rotor arm",[x,y,0],[x,baseY+p.armRise+Math.sign(z)*H*.10,z],T*.62,paint);
            ellipsoid("Wing fairing",[T,T,L*.17],[x,y,0],paint);
        }
    } else if (p.droneBody === "courier") {
        const outline = motors.map(([x,z]) => {
            const scale = 1+p.rotorDiameter*.7/Math.hypot(x,z);
            return [x*scale,baseY,z*scale];
        });
        for (let i=0; i<outline.length;i++) {
            const [x,z] = motors[i];
            rod("Courier frame",outline[i],outline[(i+1)%motors.length],T*.68);
            rod("Motor stay",[x,baseY,z],outline[i],T*.44,accent);
        }
    } else if (p.droneBody === "cargo") {
        for (const side of [-1,1]) {
            box("Battery pack",[W*.32,H*.65,L*.72],[side*W*.31,baseY+H*.065,0],paint);
            box("Battery latch",[W*.34,H*.07,L*.08],[side*W*.31,baseY+H*.41,0],dark);
            rod("Freight rail",[side*W*.26,baseY-H*.42,L*.42],[side*W*.26,baseY-H*.42,-L*.42],T*.35,dark);
        }
        for (const [x,z] of motors) {
            const elbow = [x*.54,baseY+p.armRise*.4,z*.61];
            rod("Arm strut",[Math.sign(x)*W*.22,baseY-H*.43,Math.sign(z)*L*.18],elbow,T*.29,accent);
            ellipsoid("Hinge",[T*.87,T*.8,T*.87],elbow,dark);
        }
    }

    if (p.deliveryLoad==="none") return;
    const {parcelWidth:w,parcelLength:d,parcelHeight:h} = p;
    const winch = p.deliveryLoad === "winch", enclosed = p.deliveryLoad === "case";
    const shell = material("Payload",p.parcelColor);
    const webbing = material("Webbing",winch ? "#d87c26" : "#4b5662");
    const y0 = baseY-H*.45, top = y0-(winch ? p.winchDrop+T*1.6 : T*.60);
    box("Load mount",[Math.min(W,w)*.88,T,Math.min(L,d)*.75],[0,y0,0],dark);
    if (winch) {
        const drum = mesh("Winch motor",new CylinderGeometry(T,T,2.8*T,segments(p,18)),dark);
        drum.rotation.z = Math.PI/2; drum.position.set(0,y0-T*.52,0);
        const hook = [0,top+p.winchDrop*.28,0];
        rod("Cable",[0,y0-T*.66,0],hook,T*.054,dark);
        ellipsoid("Hook",[T*.38,T*.6,T*.38],hook,webbing);
        for (const s of [-1,1]) for (const end of [-1,1]) rod("Sling",hook,[s*w*.41,top,end*d*.36],T*.055,webbing);
    }
    box("Payload",[w,h,d],[0,top-h*.5,0],shell);
    if (enclosed) {
        box("Case lid",[w*1.04,h*.1,d*1.03],[0,top-h*.055,0],accent);
        for (const side of [-1,1]) for (const end of [-1,1])
            box("Case latch",[w*.05,h*.21,d*.08],[w*.50*side,top-h*.15,d*.32*end],webbing);
    } else {
        for (const end of [-1,1]) box("Cargo band",[w*1.01,h*1.012,d*.05],[0,top-h*.5,d*.34*end],webbing);
        box("Parcel label",[w*1.012,h*.28,d*.26],[0,top-h*.43,0],material("Label","#edece5"));
    }
}
