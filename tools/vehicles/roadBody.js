import * as THREE from "three";
import {segments} from "./detail.js";
import {thermalPartition} from "./thermalTags.js";

const mix = THREE.MathUtils.lerp, smooth = THREE.MathUtils.smoothstep;

// Each panel uses the same surface functions as its edges, seams and lamps.
// The axes are +Z forward, +X driver left and +Y up.
export function addRoadBody(p, layout, parts) {
    const {mesh,rod,paint,trim,rubber,metal,glass,white,red,amber} = parts;
    const {r,axles,belt,roof,cabFront,cabRear,roofFront,roofRear} = layout;
    const {length:L,width:W,clearance:bottom} = p, half = L/2, rise = roof-belt;
    const van = p.vehicleType === "truck", pickup = p.cargoStyle === "pickup";
    const size = Math.min(W/1.82,L/4.5), fine = segments(p,16);
    const slope = van ? .06 : .17;
    function panel(name,rows,cols,point,mat,flip=false) {
        const xyz=[], faces=[];
        for (let i=0;i<=rows;i++) for(let j=0;j<=cols;j++) {
            xyz.push(...point(i/rows,j/cols,i,j));
            if (!i || !j) continue;
            const c=i*(cols+1)+j, b=c-cols-1, a=b-1, d=c-1;
            if (flip) faces.push(a,b,d,d,b,c);
            else faces.push(a,d,b,b,d,c);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position",new THREE.Float32BufferAttribute(xyz,3));
        g.setIndex(faces); g.computeVertexNormals();
        return mesh(name,g,mat);
    }

    // Include the two vertical ends and the crown of each arch at all
    // quality levels. The fender clears the tire even on low sports cars.
    const arch = r*1.105;
    const stations = new Set([-half,half,cabFront,cabRear]);
    const steps = segments(p,40);
    for (let i=1;i<steps;i++) stations.add(L*(i/steps-.5));
    for (const z of axles) {
        const n = segments(p,24);
        for(let j=0;j<=n;j++) stations.add(z+Math.cos(Math.PI*j/n)*arch);
        stations.add(z-arch-.002*size); stations.add(z+arch+.002*size);
    }
    const zs = [...stations].filter(x=>x>=-half && x<=half).sort((a,b)=>a-b);
    const rows = zs.length-1;
    const axleDistance = z => Math.min(...axles.map(a=>Math.abs(a-z)));
    const low = z => {
        const dz = axleDistance(z);
        return dz<=arch+1e-9 ? Math.max(bottom,r+Math.sqrt(Math.max(0,arch*arch-dz*dz))) : bottom;
    };
    const edge = z => smooth(Math.abs(z),L*.32,half);
    const shoulder = z => {
        const nose = smooth(z,cabFront,half), rear = 1-smooth(z,-half,cabRear);
        const y = belt*(1-slope*nose-(pickup ? .012 : .044)*rear);
        return Math.max(y,low(z)+.042*size);
    };
    const sideX = (z,v) => {
        const flare = 1-smooth(axleDistance(z),r*.86,r*1.6);
        const roll = .033*Math.sin(v*Math.PI)+.026*smooth(v,.64,.83)-.041*smooth(v,.86,1);
        return W*(.453 + roll + .016*flare - .028*edge(z));
    };
    const corner = (z,x) => z-Math.sign(z)*Math.min(.18*size,L*.043)*smooth(Math.abs(z),L*.43,half)*Math.abs(x)**5;
    const sidePoint = (side,z,v,offset=0) => [side*(sideX(z,v)+offset),mix(low(z),shoulder(z),v),corner(z,1)];
    const crown = (z,x) => (.046 + .017*Math.cos(x*Math.PI*2))*size*(1-x**6);
    const top = (z,x) => [sideX(z,1)*x,shoulder(z)+crown(z,x),corner(z,x)];
    const end = (sign,x,v,lift=0) => {
        const z=sign*half;
        return [x*sideX(z,v),mix(bottom,shoulder(z)+crown(z,x),v),corner(z,x)+sign*lift];
    };
    const hood = panel("Body with wheel arches",rows,fine,(_,t,i) => top(zs[i],2*t-1),paint);
    thermalPartition(hood,point=>point.z>cabFront,"road_hood");
    panel("Chassis floor",rows,4,(_,v,i)=>{
        const z=zs[i], x=2*v-1;
        return [x*sideX(z,0),low(z),corner(z,x)];
    },rubber,true);

    const rail = Math.min(W*.47,W*p.roofWidth/200);
    // A windscreen bulges slightly in plan and blends into the arched roof.
    const sideGlass = (side,u,v) => {
        const shoulderZ = mix(cabFront,cabRear,u), roofZ = mix(roofFront,roofRear,u);
        const z = mix(shoulderZ,roofZ,v*.87+.13*v**5);
        const x = mix(sideX(z,1)*.993,rail*.94,v) + W*.018*Math.sin(Math.PI*v);
        const lower = shoulder(z)-size*.012;
        const y = mix(lower,roof-size*(.048+.071*(2*u-1)**2),v+.135*(v-v**6));
        return [side*x,y,corner(z,1)];
    };
    const windowBottom = u => .128 + (van ? .014 : .078)*(u**3);
    const windowTop = u => .92 - .12*(2*u-1)**6;
    const sidePane = (side,u,v) => sideGlass(side,u,mix(windowBottom(u),windowTop(u),v));
    function frontPane(front,x,t) {
        const sign = front ? 1 : -1;
        const [halfWidth, y, z] = sideGlass(1,front ? 0 : 1,t);
        return [x*halfWidth, y+(1-x*x)*size*.047*t,
            z+sign*(1-x*x)*Math.min((van ? .05 : .12)*size,L*.026)*Math.sin(Math.PI*t)];
    }
    panel("Roof",fine,fine,(u,v)=>{
        const x=2*v-1, [w,y,z]=sideGlass(1,u,1);
        return [w*x,y+(1-x*x)*size*.047,z];
    },paint,true);
    for (const side of [-1,1]) {
        panel("Door and fender skin",rows,12,(_,v,i)=>sidePoint(side,zs[i],v),paint,side===1);
        for (const center of axles) {
            // A dark liner behind each wheel prevents a view through to the opposite side.
            const inner = side * Math.max(.1*W,W*p.track/200 - p.tireWidth*.64);
            panel("Wheel well",segments(p,24),1,(u,v)=>[inner,mix(bottom,r+arch*Math.sin(u*Math.PI),v),
                center+arch*Math.cos(u*Math.PI)],rubber,side<0);
        }
        if (p.sideStripe) panel("Side stripe",rows,2,(_,v,i)=>sidePoint(side,zs[i],.59+v*.17,.007*size),trim,side===1);
        panel("Rocker panel",rows,2,(_,v,i)=>sidePoint(side,zs[i],v*.085,.003*size),trim,side===1);
        // Trim the glass into separate panes and pillars on the same skin.
        panel("Window sill",fine,3,(u,v)=>sideGlass(side,u,v*windowBottom(u)),paint,side<0);
        panel("Roof edge",fine,3,(u,v)=>sideGlass(side,u,mix(windowTop(u),1,v)),paint,side<0);
        const panes = p.sideWindows, gap = Math.min(.14/panes,p.pillarWidth/200/(cabFront-cabRear));
        for(let j=0;j<panes;j++) {
            const a=j/panes,b=(j+1)/panes;
            const first=a+(j===0 ? Math.min(.23/panes,Math.max(.041,gap)) : gap);
            const last=b-(j===panes-1 ? Math.min(.30/panes,Math.max(van ? .04 : .078,gap)) : gap);
            for (const [l,h,mat,name] of [[a,first,j ? trim : paint,"Pillar"],[first,last,p.glazing ? glass : paint,"Side window"],
                [last,b,j===panes-1 ? paint : trim,"Pillar"]])
                panel(name,Math.max(2,Math.ceil(fine*(h-l))),fine/2,(u,v)=>sidePane(side,mix(l,h,u),v),mat,side<0);
        }
        for(let j=0;j<p.doorsPerSide;j++) {
            const z = mix(cabFront,cabRear,(j+.68)/p.doorsPerSide);
            const pos=sidePoint(side,z,.78,.014*size);
            const handle=mesh("Door handle",new THREE.SphereGeometry(1,segments(p,12),segments(p,8)),metal);
            handle.position.set(...pos); handle.scale.set(.018*size,.017*size,.083*size);
            const seam = mix(cabFront,cabRear,(j+1)/p.doorsPerSide);
            panel("Door seam",2,10,(u,v)=>sidePoint(side,seam+(u-.5)*.005*size,.09+v*.86,.004*size),trim,side===1);
        }
        if (p.mirrors) {
            const joint = sidePane(side,.067,.13);
            const x = side*W*.54;
            rod("Mirror arm",joint,[x,joint[1]+.032*size,joint[2]],.022*size);
            const shell=mesh("Mirror housing",new THREE.SphereGeometry(1,segments(p,16),segments(p,10,2)),paint);
            shell.position.set(x,joint[1]+.055*size,joint[2]);shell.scale.set(.113*size,.061*size,.083*size);
            const lens=mesh("Mirror glass",new THREE.SphereGeometry(1,segments(p,12),segments(p,8)),glass);
            lens.position.copy(shell.position); lens.position.z-=.061*size;
            lens.scale.set(.085*size,.048*size,.012*size);
        }
    }
    for(const sign of [-1,1]) {
        const front = sign>0;
        for (const [lo,hi,mat] of [[0,.113,paint],[.113,.906,p.glazing ? glass : paint],[.906,1,paint]]) {
            for (const [a,b,surface] of [[-1,-.939,paint],[-.939,.939,mat],[.939,1,paint]])
                panel(surface===glass ? (front ? "Windscreen" : "Rear screen") : "Window frame",
                    a===-.939 ? fine : 2,fine/2,(u,v)=>frontPane(front,mix(a,b,u),mix(lo,hi,v)),surface,!front);
        }
        panel(front ? "Nose" : "Tailgate",fine*2,12,(u,v)=>end(sign,2*u-1,v),paint,!front);
        function strip(name,a,b,c,d,mat,lift=.008,sweep=0) {
            panel(name,Math.max(4,Math.ceil(fine*Math.abs(b-a))),4,(u,v) => {
                const x=mix(a,b,u);
                const taper = sweep ? Math.sin(Math.PI*u)**.35*.6+.4 : 1;
                return end(sign,x,mix(c,d,.5+(v-.5)*taper)+sweep*u,lift*size);
            },mat,!front !== (a>b));
        }
        strip("Bumper",-.986,.986,.047,.213,trim);
        strip("Number plate",-.218,.218,.264,.476,metal,.015);
        for (const side of [-1,1]) {
            strip("Lamp surround",.48*side,.978*side,.542,.857,trim,.011,.067);
            strip(front ? `Headlamp ${side}` : `Tail lamp ${side}`,.5*side,.948*side,.608,.815,front?white:red,.017,.067);
            if (front) strip(`Front indicator ${side}`,.80*side,.959*side,.58,.65,amber,.024,.026);
        }
        if (front && p.grille) {
            strip("Grille",-.45,.45,.513,.878,rubber,.009);
            for (let i=0;i<3;i++) strip("Grille slat",-.418,.418,.58+i*.10,.598+i*.10,metal,.015);
        }
        if (!front && p.thermalProfile !== "electric") {
            rod("Exhaust pipe",[W*.32,bottom+.05*size,-half+.32*size],[W*.32,bottom*.8,-half+.17*size],.035*size,metal);
            rod("Exhaust tip",[W*.32,bottom*.8,-half+.17*size],[W*.32,bottom*.8,-half],.038*size,metal);
        }
    }
    return (side,z,y) => sidePoint(side,z,THREE.MathUtils.clamp((y-low(z))/(shoulder(z)-low(z)),0,1),.015*size);
}

export function tireGeometry(p,r) {
    const profile = [[.55,-.5],[.78,-.516],[.93,-.47],[.995,-.37],[1,-.29],[.978,-.272],
        [1,-.25],[1,-.06],[.977,-.04],[1,-.02],[1,.21],[.977,.23],[1,.25],
        [1,.36],[.94,.47],[.78,.516],[.55,.5],[.55,-.5]];
    return new THREE.LatheGeometry(profile.map(([radius,x])=>new THREE.Vector2(r*radius,x*p.tireWidth)),segments(p,40));
}
