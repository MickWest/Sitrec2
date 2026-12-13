import {Color} from "three";
import {triangles} from "./buildings.js";

// All parts share the building handles' footprint. Front is +Z. The eaves
// height belongs to the tallest block. Porches and side wings fit inside it.
export function house(p, parts, random) {
    const {width: W, length: L, height: H, storeyHeight: story, roofRise: rise} = p;
    const shed = p.housePlan === "shed", estate = p.housePlan === "estate";
    const garage = p.groundKind === "garage", split = p.housePlan === "split";
    const projection = Math.min(.24, W*.035, L*.04);
    const porch = p.porch > 0 ? Math.min(L*.2, 1.85) : 0;
    const wingWidth = W*(estate ? .24 : split ? .4 : 0);
    const width = W - wingWidth*(estate ? 2 : 1), center = split ? -wingWidth/2 : 0;
    const front = L/2 - Math.max(porch, estate ? L*.14 : 0);
    const back = -L/2, depth = front-back;
    const walls = triangles(), roof = triangles(), trim = triangles(), glass = triangles(), lit = triangles();
    const doors = triangles(), panels = triangles(), hardware = triangles();
    const trimBox = (...args) => parts.box("Trim",p.trimColor,...args);

    // Planar facade details share one geometry per finish, even on long facades.
    function facade(axis, side, face) {
        return (batch, x, y, w, h, lift = 0) => {
            const point = (u,v) => axis === "x" ? [x+u*w,y+v*h,face+side*lift] : [face+side*lift,y+v*h,x+u*w];
            batch.quad(point(-.5,-.5),point(.5,-.5),point(.5,.5),point(-.5,.5));
        };
    }
    function pane(rect,x,y,w,h,shutters=false) {
        const light = random() < p.litFraction, bar = Math.min(w,h)*.035;
        const blind = h*(.03 + random()*.22);
        rect(trim,x,y,w*1.16,h*1.12,.026);
        rect(light ? lit : glass,x,y,w,h,.034);
        rect(trim,x,y+h/2-blind/2,w,blind,.039);
        rect(trim,x,y,w,bar,.043);
        rect(trim,x,y,bar,h,.045);
        if (shutters) for (const sign of [-1,1]) rect(doors,x+sign*w*.75,y,w*.28,h*1.1,.021);
    }
    function entry(rect,x,pitch) {
        const w = Math.min(shed ? 2.05 : 1.08,pitch*.68), h = Math.min(story*.74,2.32);
        rect(trim,x,h*.53,w*1.15,h*1.06,.02);
        rect(doors,x,h/2,w,h,.031);
        if (shed) {
            rect(trim,x,h/2,w*.04,h,.041);
            for (const side of [-1,1]) {
                pane(rect,x+side*w*.25,h*.73,w*.29,h*.26);
                rect(trim,x+side*w*.25,h*.45,w*.45,.07,.041);
            }
        } else {
            pane(rect,x,h*.71,w*.6,h*.34);
            rect(trim,x+w*.37,h*.43,.06,.1,.04);
        }
    }
    function overheadDoors(rect,x,w) {
        const pitch = w/(p.garageBays+.15), h = Math.min(story*.89,p.doorHeight);
        const width = Math.min(pitch*.91,5.6);
        const carriage = p.garageStyle === "carriage", slats = p.garageStyle === "slats";
        const columns = carriage ? 4 : Math.max(3,Math.min(8,Math.round(width/.68)));
        const rows = carriage ? 1 : slats ? 9 : 4;
        const panelHeight = h*(p.doorWindows ? .745 : .976)/rows;
        const panelWidth = width*.95/(slats ? 1 : columns);
        for (let i=0; i<p.garageBays; i++) {
            const c = x+(i-(p.garageBays-1)/2)*pitch;
            rect(trim,c,h*.529,width*1.065,h*1.058,.02);
            rect(hardware,c,h*.505,width*1.015,h*1.01,.024);
            rect(doors,c,h*.505,width,h*.99,.028);
            for (let j=0;j<columns;j++) {
                const u = c+((j+.5)/columns-.5)*width*.95;
                if (p.doorWindows) {
                    const paneWidth = width*.88/columns;
                    rect(hardware,u,h*.869,paneWidth,h*.185,.034);
                    rect(glass,u,h*.869,paneWidth*.935,h*.158,.038);
                    if (carriage) rect(trim,u,h*.869,paneWidth*.04,h*.16,.042);
                }
                if (slats && j) continue;
                for (let k=0;k<rows;k++) {
                    const y = .018*h + (k+.5)*panelHeight;
                    rect(panels,slats ? c : u,y,panelWidth*(slats ? 1 : .95),panelHeight*(slats ? .9 : .88),.032);
                    if (!slats) rect(doors,u,y,panelWidth*.86,panelHeight*.75,.036);
                }
            }
            if (carriage) {
                rect(trim,c,h*.5,width*.024,h,.039);
                for (const sign of [-1,1]) {
                    rect(hardware,c+sign*width*.04,h*.45,width*.014,h*.11,.042);
                    for (const y of [.14,.65]) rect(hardware,c+sign*width*.41,h*y,width*.18,h*.025,.042);
                }
            } else rect(hardware,c,h*.14,Math.min(.2,width*.09),h*.017,.042);
        }
    }

    // For a side gable the ridge runs across the front. A front gable
    // swaps the two plan axes. Hip ends shorten the ridge on both sides.
    function cap(cx,z,w,d,y,r,style) {
        const turn = style === "front", a = (turn ? d : w)/2, b = (turn ? w : d)/2;
        const pt = (u,v,h=0) => turn ? [cx+v,y+h,z+u] : [cx+u,y+h,z+v];
        const hip = style === "hip" ? Math.min(a*.86,b) : 0;
        const mono = style === "mono", top = mono ? -b : 0;
        const line = (u,v,s,t,h,k) => trim.quad(pt(u,v,h),pt(s,t,k),pt(s,t,k-.105),pt(u,v,h-.105));
        for (const sign of [-1,1]) {
            const x = sign*a;
            line(-a,sign*b,a,sign*b,mono && sign<0 ? r : 0,mono && sign<0 ? r : 0);
            if (mono && sign<0) {
                walls.quad(pt(-a,-b),pt(a,-b),pt(a,-b,r),pt(-a,-b,r));
            } else roof.quad(pt(-a,sign*b),pt(a,sign*b),pt(a-hip,top,r),pt(-a+hip,top,r));
            if (r && hip) roof.tri(pt(x,-b),pt(x,b),pt(sign*(a-hip),0,r));
            else if (r) {
                walls.tri(pt(x,-b),pt(x,b),pt(x,top,r));
                line(x,b,x,top,0,r);
                if (!mono) line(x,-b,x,0,0,r);
            } else line(x,b,x,-b,0,0);
        }
    }

    function block(cx,start,end,w,h,floors,r,style,main=false) {
        const d = end-start, cz = (start+end)/2;
        const w0 = w-2*projection, d0 = d-2*projection;
        const wallTop = h - Math.min(.04,h*.02);
        parts.box("Walls",p.wallColor,cx,wallTop/2,cz,w0,wallTop,d0);
        parts.box("Foundation","#8a8076",cx,Math.min(h*.025,.09),cz,w0+.018,Math.min(h*.05,.18),d0+.018);
        // Close the underside of the overhanging eaves.
        trim.quad([cx-w/2,h-.07,start],[cx+w/2,h-.07,start],[cx+w/2,h-.07,end],[cx-w/2,h-.07,end]);
        cap(cx,cz,w,d,h,r,style);
        for (const side of [-1,1]) for (const axis of ["x","z"]) {
            const along = axis === "x", atFront = side>0 && along;
            const span = along ? w0 : d0, mid = along ? cx : cz;
            const rect = facade(axis,side,(along ? cz : cx)+side*(along ? d0 : w0)/2);
            const count = Math.max(1,Math.min(32,Math.round(span/p.windowSpacing)));
            const n = atFront && main && !garage ? (shed ? 1 : count%2 ? count : count+1) : count;
            const pitch = span/n, floor = h/floors;
            for (let row=0;row<floors;row++) {
                if (garage && atFront && !row) {
                    overheadDoors(rect,mid,span);
                    continue;
                }
                for (let i=0;i<n;i++) {
                    const x = mid + (i-(n-1)/2)*pitch;
                    if (garage && !row) {
                        if (p.sideDoor && !along && side<0 && i===n-1) entry(rect,x,pitch);
                        else if (p.garageWindows) pane(rect,x,.65*floor,Math.min(pitch*.46,1.2),Math.min(.25*floor,.7));
                    } else if (main && atFront && !row && i===(n-1)/2) entry(rect,x,pitch);
                    else pane(rect,x,(row+.535)*floor,Math.min(pitch*.47,1.42),Math.min(floor*.49,1.67),p.shutters);
                }
            }
        }
        for (const side of [-1,1]) for (const z of [start+projection,end-projection])
            trimBox(cx+side*(w0/2-.042),wallTop/2,z,.1,wallTop,.1);
    }
    block(center,back,front,width,H,p.storeys,rise,p.houseRoof,true);
    if (wingWidth) {
        const floors = Math.max(1,p.storeys-1);
        const h = (split ? Math.max(1,p.storeys-.5) : floors)*story;
        for (const sign of (estate ? [-1,1] : [1])) {
            const x = sign*(W-wingWidth)/2;
            block(x,back+L*(estate ? .09 : 0),estate ? L/2 : front,wingWidth,h,floors,rise*.68,estate ? "hip" : "front");
            // Close the join where the eaves of the blocks meet.
            parts.box("Walls",p.wallColor,sign*(W/2-wingWidth),h*.48,back+L*.51,projection*3,h*.96,L*.45);
        }
    }

    if (porch) {
        const w = width*p.porch/100, z = (L/2+front)/2;
        const h = story*.826, count = Math.max(2,2*Math.ceil(w/7));
        parts.box("Foundation","#8a8076",center,.074,z-projection/2,w,.148,porch+projection);
        for (let i=0;i<count;i++)
            trimBox(center+(.5-i/(count-1))*w*.91,h/2,L/2-.18,Math.min(w*.08,.18),h,.18);
        trimBox(center,h-.085,z,w,.17,porch);
        cap(center,z-projection/2,w,porch+projection,h,Math.min(story*.145,rise*.34),"mono");
    }
    if (p.chimney && rise>.35) {
        const x = center+width*.285, z = front-depth*.625;
        const w = Math.min(.83,width*.12), d = Math.min(.66,depth*.13);
        parts.box("Chimney","#975942",x,H+rise*.445,z,w,rise*.97,d);
        parts.box("Foundation","#8a8076",x,H+rise*.94,z,w*1.13,rise*.065,d*1.13);
    }
    if (p.dormers && rise>.65 && ["side","hip"].includes(p.houseRoof)) {
        const pitch = width*(p.houseRoof === "hip" ? .58 : .82)/Math.max(1,p.dormers);
        const w = Math.min(pitch*.59,1.7), h = Math.min(rise*.39,1.32);
        const z = front-depth*.105, y = H+rise*.205;
        const span = (h*1.36+rise*.04)*depth/(rise*2);
        for (let i=0;i<p.dormers;i++) {
            const x = center+(i-(p.dormers-1)/2)*pitch;
            parts.box("Walls",p.wallColor,x,y+h*.49,z-span/2,w,h*1.02,span);
            cap(x,z-span/2,w*1.14,span+.14,y+h,h*.33,"front");
            pane(facade("x",1,z),x,y+h*.51,w*.6,h*.69);
        }
    }
    for (const [name,batch,color] of [["Walls",walls,p.wallColor],["Roof",roof,p.roofColor],["Trim",trim,p.trimColor],
        ["Door recesses",panels,new Color(p.doorColor).multiplyScalar(.54)],["Steel hardware",hardware,"#2a3034"],
        ["Doors",doors,p.doorColor],["Windows",glass,p.windowColor],["Lit windows",lit,p.litColor]])
        if (!batch.empty) parts.add(name,color,batch.geometry(),batch===lit ? color : undefined);
}
