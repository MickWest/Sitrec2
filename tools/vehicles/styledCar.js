// Builds a car from design curves. A table file in cars/ holds the numbers in meters:
// x aft of the front bumper, h above the ground, w out from the centerline.
//
// top     [x, h]              the centerline from the bumper over the hood, screens and roof to the tail
// edge    [x, w, drop]        where the hood, screen or roof turns down into the side, and how far below the centerline
// belt    [x, h, inset]       the shoulder under the side windows, and how far it lies inside the widest point
// plan    [x, w, h]           the widest point, and its height
// low     [x, h, tuck]        the lower edge of the bumpers and sills, and how far it lies inside the widest point
//
// The body is one smooth skin. Windows, lamps, grilles, wheel openings and door gaps are outlines
// that cut the skin, so an edge is sharp and nothing lies on top of the paint. Outlines read as
// [x, h] from the side, and [w, h] from the front and from the rear. An outline from the front or the rear
// reaches around the corner of the body: "wrap" is its side view, and ends it there.
//
// A pickup has a "bed", which is an opening from above. A truck has a "chassis": its curves make the cab only, and
// truckBody.js adds the frame, the rear axles and the body behind the cab.
import * as T from "three";
import {curve, spread} from "./curves.js";
import {segments} from "./detail.js";
import {addTruckBody, chassisAxles, fillet} from "./truckBody.js";
import {addThermalOutlet, tagThermalMesh, thermalOnly, thermalPartition, visibleVehicleBounds} from "./thermalTags.js";

const {clamp, lerp, smoothstep} = T.MathUtils, tau = 2*Math.PI;

// -- Cutting ------------------------------------------------------------------
// A corner of a triangle is [x, w, h, normal x, normal w, normal h].
const views = {side: v => [v[0],v[2]], front: v => [v[1],v[2]], rear: v => [v[1],v[2]], top: v => [v[0],v[1]]};
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function contains(polygon,[u,v]) {
    let odd = false;
    for (let i=0,j=polygon.length-1; i<polygon.length; j=i++) {
        const a = polygon[i], b = polygon[j];
        if (a[1] > v !== b[1] > v && u < (b[0]-a[0])*(v-a[1])/(b[1]-a[1])+a[0]) odd = !odd;
    }
    return odd;
}
const crosses = (a,b,c,d) => cross(a,b,c)*cross(a,b,d) < 0 && cross(c,d,a)*cross(c,d,b) < 0;
// Split a polygon of corners along the line a-b. The left part comes first.
function split(corners,flat,a,b) {
    const left = [], right = [];
    corners.forEach((v,i) => {
        const n = corners[(i+1)%corners.length], p = cross(a,b,flat(v)), q = cross(a,b,flat(n));
        if (p >= 0) left.push(v);
        if (p <= 0) right.push(v);
        if (p*q < 0) {const t = p/(p-q), m = v.map((c,k) => lerp(c,n[k],t)); left.push(m); right.push(m);}
    });
    return [left,right];
}
const fan = corners => corners.slice(2).map((v,i) => [corners[0],corners[i+1],v]);
// Only the edges of the outline that cross a triangle split it. Each piece then lies on one side.
function carve(triangles,polygon,on,use) {
    const flat = views[on], box = [0,1].flatMap(k => [Math.min(...polygon.map(v => v[k])),Math.max(...polygon.map(v => v[k]))]);
    const edges = polygon.map((a,i) => [a,polygon[(i+1)%polygon.length]]), inside = [], outside = [];
    const meets = (corners,[a,b]) => {
        const area = corners.map(flat);
        return area.some((v,i) => crosses(a,b,v,area[(i+1)%area.length])) || contains(area,a) || contains(area,b);
    };
    const [first,second] = {side:[0,2],front:[1,2],rear:[1,2],top:[0,1]}[on];
    for (const triangle of triangles) {
        // Most triangles are far from the outline. Their limits are kept, because every outline asks for them.
        const limits = triangle.limits ??= [0,1,2].flatMap(k => [Math.min(triangle[0][k],triangle[1][k],triangle[2][k]),Math.max(triangle[0][k],triangle[1][k],triangle[2][k])]);
        if (limits[first*2+1] < box[0] || limits[first*2] > box[1] || limits[second*2+1] < box[2] || limits[second*2] > box[3] || !use(triangle)) {outside.push(triangle); continue;}
        let pieces = [triangle];
        for (const edge of edges) if (meets(triangle,edge)) pieces = pieces.flatMap(piece => meets(piece,edge) ? split(piece,flat,...edge).filter(part => part.length > 2) : [piece]);
        for (const piece of pieces) {
            const middle = piece.map(flat).reduce((sum,v) => [sum[0]+v[0]/piece.length,sum[1]+v[1]/piece.length],[0,0]);
            (contains(polygon,middle) ? inside : outside).push(...fan(piece));
        }
    }
    return [inside,outside];
}

// A closed smooth outline through a few points. A point with a third value of 0 stays a sharp corner.
export function smooth(points, steps = 5) {
    const n = points.length, out = [];
    points.forEach((b,i) => {
        const c = points[(i+1)%n], a = b[2] === 0 ? b : points[(i+n-1)%n], d = c[2] === 0 ? c : points[(i+2)%n];
        for (let j=0; j<steps; j++) {
            const t = j/steps;
            out.push([0,1].map(k => .5*(2*b[k]+(c[k]-a[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(3*b[k]-a[k]-3*c[k]+d[k])*t**3)));
        }
    });
    return out;
}
// Move an outline out by a distance, for a trim strip around it.
function grow(polygon,by) {
    const area = polygon.reduce((sum,a,i) => {const b = polygon[(i+1)%polygon.length]; return sum+a[0]*b[1]-b[0]*a[1];},0), way = area > 0 ? 1 : -1;
    return polygon.map((b,i) => {
        const a = polygon[(i+polygon.length-1)%polygon.length], c = polygon[(i+1)%polygon.length];
        const u = [c[0]-a[0],c[1]-a[1]], length = Math.hypot(...u) || 1;
        return [b[0]+way*by*u[1]/length,b[1]-way*by*u[0]/length];
    });
}
// A narrow band along a path, as one quadrilateral for each step.
const band = (path,width) => path.slice(1).map((b,i) => {
    const a = path[i], u = [b[0]-a[0],b[1]-a[1]], length = Math.hypot(...u) || 1, n = [-u[1]/length*width/2,u[0]/length*width/2], e = [u[0]/length*width*.4,u[1]/length*width*.4];
    return [[a[0]-e[0]+n[0],a[1]-e[1]+n[1]],[a[0]-e[0]-n[0],a[1]-e[1]-n[1]],[b[0]+e[0]-n[0],b[1]+e[1]-n[1]],[b[0]+e[0]+n[0],b[1]+e[1]+n[1]]];
});
const open = (points,steps = 5) => {
    const mirror = (a,b) => [2*a[0]-b[0],b[1]], loop = smooth([mirror(points[0],points[1]),...points,mirror(points.at(-1),points.at(-2))],steps);
    return [...loop.slice(steps,steps*points.length),points.at(-1).slice(0,2)];
};

export function buildStyledCar(p, table) {
    const root = new T.Group(); root.name = "Procedural road vehicle";
    root.userData = {generator:"Sitrec Vehicle Designer",parameters:p,units:"metres",forward:"+Z",up:"+Y"};
    const chassis = table.chassis, end = table.top.at(-1)[0], sx = p.width/table.width, sy = p.height*(chassis ? p.cabHeight/100 : 1)/table.height;
    // A cab keeps its proportions, and the chassis takes the rest of the length.
    const sz = chassis ? Math.min(sx,p.length*.62/end) : p.length/table.length, total = chassis ? p.length/sz : table.length, middle = total/2;
    const place = (x,w,h) => [w*sx,h*sy,(middle-x)*sz];
    const surface = (name,color,roughness,extra = {}) => new T.MeshStandardMaterial({name,color,roughness,metalness:.05,...extra});
    const materials = {
        paint:surface("Body paint",p.bodyColor,p.roughness,{metalness:.18}), trim:surface("Trim",p.trimColor,.7),
        black:surface("Black plastic","#15181b",.62), gloss:surface("Gloss black","#0b0d0f",.16,{metalness:.2}), chrome:surface("Bright trim","#c4cacf",.2,{metalness:.75}),
        seam:surface("Panel gap","#0c0e10",.9), under:surface("Underbody","#1b1d1f",.95,{side:T.DoubleSide}), lining:surface("Cabin lining","#23262a",.95,{side:T.BackSide}),
        cabin:surface("Cabin trim","#26292d",.9), seat:surface("Seat fabric",table.seatColor ?? "#34383d",.95),
        glass:surface("Cabin glazing",p.glassColor,.06,{metalness:.25,transparent:true,opacity:table.glassOpacity ?? .62,depthWrite:false}),
        housing:surface("Lamp housing","#2b3136",.18,{metalness:.5}), white:surface("Headlamp lens","#f4f7ee",.18,{emissive:"#e7eacf",emissiveIntensity:.7}),
        red:surface("Tail lamp lens","#a81416",.25,{emissive:"#e62b20",emissiveIntensity:.6}), smoke:surface("Tail lamp cover","#4a0f12",.2,{metalness:.1}), amber:surface("Indicator lens","#e69a17",.35,{emissive:"#ed9616",emissiveIntensity:.5}),
        smokeGlass:surface("Tinted visor","#1d2429",.15,{metalness:.2}), sign:surface("Destination display","#2a1c08",.5,{emissive:"#ff9d1e",emissiveIntensity:.55}),
        plate:surface("Number plate","#dfe2dc",.5), rubber:surface("Tire rubber","#16191c",.92), alloy:surface("Wheel alloy",table.wheel.color ?? "#aab2b9",.3,{metalness:.65}), metal:surface("Brake metal","#7d8286",.4,{metalness:.6}),
    };
    function mesh(name,geometry,material,parent = root) {
        const node = new T.Mesh(geometry,material); node.name = name; tagThermalMesh(node,p); parent.add(node); return node;
    }

    // -- Skin -----------------------------------------------------------------
    const lines = Object.fromEntries(["top","edge","belt","plan","low"].map(key => [key,curve(table[key])]));
    const axles = chassis ? chassisAxles(p,table.wheel.front,total,sz) : table.wheel.axles ?? [table.wheel.front,table.wheel.rear];
    const wheels = axles.filter(x => x < end-.3), gap = ((table.wheel.arch ?? table.wheel.radius+.045)-table.wheel.radius)*Math.min(1,sy,sz);
    // The openings follow the wheel size control. A wheel stops growing where its opening would reach the shoulder,
    // a bumper or the doors. The opening is round in the finished car, so it is an ellipse in a stretched table.
    const room = Math.min(...wheels.map(x => ((lines.belt(x)[1]-.01)*sy-gap)/2),(Math.min(wheels[0],end-wheels.at(-1))-.12)*sz-gap,
        ...wheels.slice(1).map((x,i) => ((x-wheels[i])/2-(i ? .02 : .25))*sz-gap));
    const r = Math.min(p.wheelRadius,Math.max(1e-4,room)), radius = r/sy, archX = (r+gap)/sz, archH = (r+gap)/sy;
    const counts = [2,7,8,9,8];
    // Half a section: floor, lower side, upper side, window side, roof. The corners are then rounded.
    function section(x) {
        const [,crown] = lines.top(x), [,edgeW,drop] = lines.edge(x), [,beltH,inset] = lines.belt(x), [,wide,wideH] = lines.plan(x), [,lowH,tuck] = lines.low(x);
        const swell = Math.max(...wheels.map((c,i) => (table.flares?.[i] ?? table.flare ?? .012)*Math.exp(-(((x-c)/(archX*1.15))**4)))), wideFender = swell > .1 ? .45 : 1;
        const beltW = wide-inset, mid = clamp(wideH,lowH+.01,crown-.01), belt = clamp(beltH,mid,crown+(table.proud ?? -.004)), edgeH = Math.max(belt+.001,crown-drop), points = [];
        const bulge = h => swell*smoothstep(h,radius*.7*wideFender,radius*1.5*wideFender)*(1-smoothstep(h,archH+radius*1.02,archH+radius*1.5));
        for (let i=0; i<counts[0]; i++) points.push([(wide-tuck)*i/counts[0],lowH]);
        for (let i=0; i<counts[1]; i++) {const t = i/counts[1], h = lerp(lowH,mid,t); points.push([wide-tuck*(1-t)**2.4+bulge(h),h]);}
        for (let i=0; i<counts[2]; i++) {const t = i/counts[2], h = lerp(mid,belt,t); points.push([wide-inset*t**2.2+bulge(h),h]);}
        for (let i=0; i<counts[3]; i++) {const t = i/counts[3]; points.push([lerp(beltW,edgeW,t)+(table.tumble ?? .022)*4*t*(1-t)*smoothstep(edgeH-belt,.1,.35),lerp(belt,edgeH,t)]);}
        for (let i=0; i<=counts[4]; i++) {const w = edgeW*(1-i/counts[4]); points.push([w,crown-(crown-edgeH)*(w/edgeW)**2.3]);}
        for (let pass=0; pass<2; pass++) for (let i=points.length-2, next = points.at(-1); i>counts[0]; i--) {
            const now = points[i], before = points[i-1], out = [0,1].map(k => (before[k]+2*now[k]+next[k])/4);
            next = now; points[i] = out;
        }
        return points;
    }
    // More stations where the profile is steep.
    const step = .08*3/Math.max(1,p.meshQuality ?? 3), knots = [...new Set(Object.keys(lines).flatMap(key => table[key].map(row => row[0])))].sort((a,b) => a-b);
    // The curves have their own stations. Drop those that lie close together, but keep the round ends.
    const kept = knots.reduce((list,x) => {const near = Math.min(x,end-x); return !list.length || near === 0 || x-list.at(-1) > (near < .15 || table.sharp?.some(at => Math.abs(x-at) < .1) ? .008 : step*.45) ? [...list,x] : list;},[]);
    const stations = spread(kept,step)
        .flatMap((x,i,all) => {
            if (!i) return [x];
            const from = all[i-1], rise = Math.abs(lines.top(x)[1]-lines.top(from)[1]), n = Math.min(6,Math.ceil(Math.hypot(rise,x-from)/(step*1.1)));
            return Array.from({length:n},(_,j) => lerp(from,x,(j+1)/n));
        });
    const half = stations.map(section), columns = half[0].length;
    const sideWidth = (x,h) => {
        const ring = section(x);
        for (let i=counts[0]; i<columns-1; i++) if (ring[i][1] <= h && ring[i+1][1] >= h) return lerp(ring[i][0],ring[i+1][0],(h-ring[i][1])/Math.max(1e-6,ring[i+1][1]-ring[i][1]));
        return h < ring[counts[0]][1] ? ring[counts[0]][0] : 0;
    };
    let skin = [];
    {
        const around = columns*2-2, position = [], index = [];
        half.forEach((ring,i) => {
            for (let j=0; j<around; j++) {const [w,h] = ring[j < columns ? j : around-j]; position.push(stations[i],j < columns ? w : -w,h);}
        });
        const count = stations.length;
        for (let i=0; i<count-1; i++) for (let j=0; j<around; j++) {const a = i*around+j, b = i*around+(j+1)%around; index.push(a,b,a+around,b,b+around,a+around);}
        for (const [ring,flip] of [[0,true],[count-1,false]]) for (let j=1; j<around-1; j++) index.push(ring*around,...flip ? [ring*around+j+1,ring*around+j] : [ring*around+j,ring*around+j+1]);
        const g = new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(position,3)); g.setIndex(index); g.computeVertexNormals();
        const n = g.attributes.normal, corner = i => [position[i*3],position[i*3+1],position[i*3+2],n.getX(i),n.getY(i),n.getZ(i)];
        for (let i=0; i<index.length; i+=3) skin.push([corner(index[i]),corner(index[i+1]),corner(index[i+2])]);
        g.dispose();
    }
    const parts = new Map();
    const collect = (name,material,triangles) => {
        if (!triangles.length) return;
        if (!parts.has(name)) parts.set(name,{material,triangles:[]});
        parts.get(name).triangles.push(...triangles);
    };
    const facing = {
        side: s => t => t[0][1]*s > .12 && t[1][1]*s > .12 && t[2][1]*s > .12 && Math.abs(t[0][3]+t[1][3]+t[2][3]) < 2.9 && (t[0][5]+t[1][5]+t[2][5] > -2.3 || Math.min(t[0][1]*s,t[1][1]*s,t[2][1]*s) > .4),
        front: () => t => t[0][0] < end*(table.split ?? .52) && t[0][3]+t[1][3]+t[2][3] < -.02 && t[0][5]+t[1][5]+t[2][5] > -2.6,
        rear: () => t => t[0][0] > end*.5 && t[0][3]+t[1][3]+t[2][3] > .02 && t[0][5]+t[1][5]+t[2][5] > -2.6,
        top: () => t => t[0][5]+t[1][5]+t[2][5] > 1,
    };
    // One outline on both sides of the car, or once across the middle.
    const reach = {front:[[-1,-1],[.5,-1],[.5,5],[-1,5]],rear:[[end-.5,-1],[end+1,-1],[end+1,5],[end-.5,5]]};
    function cut({name,on,points,material,single,sides = [1,-1],numbered,wrap}) {
        const window = material === "glass" || name === "Window seal";
        for (const s of single ? [1] : sides) {
            const polygon = on === "side" ? points : on === "top" ? points.map(([x,w]) => [x,w*s]) : points.map(([w,h]) => [w*s,h]);
            let [inside,outside] = carve(skin,polygon,on,facing[on](s));
            if (reach[on] && !window) {
                const [near,far] = carve(inside,wrap ? smooth(wrap) : reach[on],"side",() => true);
                inside = near; outside.push(...far);
            }
            skin = outside;
            if (material) collect(numbered ? `${name} ${s}` : name,materials[material],inside);
        }
    }
    const opening = (x,wider = 0,n = segments(p,44)) => Array.from({length:n},(_,i) => [x+(archX+wider)*Math.cos(i/n*tau),radius+(archH+wider)*Math.sin(i/n*tau)]);
    for (const x of wheels) cut({on:"side",points:opening(x)});
    if (table.cladding) {
        for (const x of wheels) cut({name:"Wheel arch trim",on:"side",points:opening(x,table.cladding[1]),material:"black"});
        cut({name:"Sill trim",on:"side",points:[[-1,-1],[end+1,-1],[end+1,table.cladding[0]],[-1,table.cladding[0]]],material:"black"});
    }
    if (p.glazing !== false) for (const item of table.windows) {
        // A screen is given from the bottom of the centerline around to the top. The other half mirrors it.
        const points = item.on === "side" ? smooth(item.points,item.steps ?? 5) : open(item.points,item.steps ?? 5), whole = item.on === "side" ? points : [...points,...points.slice(1,-1).reverse().map(([w,h]) => [-w,h])];
        cut({...item,name:item.name ?? (item.on === "side" ? "Side window" : item.on === "front" ? "Windscreen" : "Rear screen"),points:whole,material:item.material ?? "glass",single:item.on !== "side"});
        if (item.trim !== false) cut({name:"Window seal",on:item.on,points:grow(whole,item.trim ?? .014),material:item.trimMaterial ?? "gloss",single:item.on !== "side"});
    }
    for (const item of [...table.details ?? [],...(table.face ?? []).filter(item => p.grille !== false || !/^Grille/.test(item.name))]) {
        const points = item.path ? null : item.sharp ? item.points : smooth(item.points,item.steps ?? 5);
        if (item.path) for (const quad of band(item.sharp ? item.path : open(item.path),item.width ?? .006)) cut({name:"Panel gap",material:"seam",...item,points:quad});
        else cut({...item,points});
    }
    if (p.sideStripe) {
        // Between the wheels, at the heights of the table.
        const [a,b] = chassis ? [table.stripe[0][0],end+1] : [wheels[0]+archX+.03,wheels[1]-archX-.03], heights = table.stripe.map(v => v[1]), [low,high] = [Math.min(...heights),Math.max(...heights)];
        cut({name:"Side stripe",on:"side",points:[[a,low],[b,low+.02],[b,high],[a,high-.02]],material:"trim"});
    }
    // The bed of a pickup: the skin is open from above, and the walls and the floor lie inside.
    if (table.bed) {
        const {from,to,half} = table.bed;
        cut({on:"top",single:true,points:[[from,-half],[to,-half],[to,half],[from,half]]});
    }
    collect("Underbody",materials.under,skin.filter(t => t[0][5]+t[1][5]+t[2][5] < -2.3));
    skin = skin.filter(t => t[0][5]+t[1][5]+t[2][5] >= -2.3);
    const [from,to] = table.cabin;
    collect("Cabin lining",materials.lining,skin.filter(t => t.every(v => v[0] > from && v[0] < to && v[2] > .42)));
    // The hood is a part of its own: it is warm over an engine.
    // On a long-hood truck the engine stands high between the front wheels, so the sides of the hood are warm too.
    const hood = t => t.every(v => v[0] < from+.05 && v[2] > (p.roadShape === "longHood" ? 1.05 : .6)) && (p.roadShape === "longHood" || t[0][5]+t[1][5]+t[2][5] > 1.8);
    collect("Hood",materials.paint,skin.filter(hood)); collect("Body with wheel arches",materials.paint,skin.filter(t => !hood(t)));
    for (const [name,{material,triangles}] of parts) {
        const position = [], normal = [];
        // World Z runs forward and x runs aft, so the corner order turns around.
        for (const [a,b,c] of triangles) for (const [x,w,h,nx,nw,nh] of [a,c,b]) {
            position.push(...place(x,w,h));
            const n = [nw/sx,nh/sy,-nx/sz], length = Math.hypot(...n) || 1;
            normal.push(...n.map(v => v/length));
        }
        const g = new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(position,3)); g.setAttribute("normal",new T.Float32BufferAttribute(normal,3));
        const node = mesh(name,g,material);
        // Sitrec draws the glow of a lamp at its light. The light is just outside the lens: the middle of a lens that
        // reaches around a corner lies inside the body.
        if (/^(Head|Tail )lamp -?1$/.test(name)) {
            const box = new T.Box3().setFromObject(node), spot = box.getCenter(new T.Vector3());
            spot.z = name[0] === "H" ? box.max.z+.04 : box.min.z-.04; node.userData.lampPosition = spot.toArray(); node.userData.onSkin = true;
        }
        if (material === materials.glass) node.renderOrder = 2;
        if (name === "Hood" && p.thermalProfile !== "electric" && !table.rearEngine) node.userData.thermal = {zone:"road_hood"};
        // The engine of a bus is behind the last seats, below the rear window. That of a mid-engine car is under the rear deck.
        if (name === "Body with wheel arches" && p.thermalProfile !== "electric") {
            const L = p.length, H = p.height;
            if (["cityBus","coach"].includes(p.roadShape)) {
                // The covers of the engine bay, for the infrared view: one across the rear and one on each side.
                const cover = (width,height,x,y,z,turn) => {
                    const part = thermalOnly(new T.Mesh(new T.PlaneGeometry(width,height),materials.paint),"road_hood");
                    part.name = "Engine bay cover"; part.position.set(x,y,z); part.rotation.y = turn; root.add(part);
                };
                const box = new T.Box3().setFromObject(node), half = box.max.x, back = box.min.z;
                cover(half*1.5,.27*H,0,.27*H,back-.012,Math.PI);
                for (const s of [1,-1]) cover(.09*L,.25*H,s*(half+.012),.27*H,back+.065*L,s*Math.PI/2);
            } else if (table.rearEngine) thermalPartition(node,c => c.z < -.14*L && c.y > .56*H,"road_hood");
        }
    }

    const axleCount = axles.length, dual = axle => chassis ? p.dualRear && axle >= (axleCount > 3 ? 2 : 1) : Boolean(table.wheel.dual && axle);
    // -- Small solid parts ----------------------------------------------------
    const add = (name,geometry,material,x,w,h,turn = [0,0,0],parent = root) => {
        const node = mesh(name,geometry,materials[material] ?? material,parent); node.position.set(...place(x,w,h)); node.rotation.set(...turn); return node;
    };
    // A box with round edges: [across, up, along].
    function soft([a,b,c],round = .25,detail = 3) {
        const g = new T.BoxGeometry(2,2,2,detail*2,detail*2,detail*2), v = g.attributes.position, point = new T.Vector3();
        for (let i=0; i<v.count; i++) {
            point.fromBufferAttribute(v,i);
            const inner = point.clone().clampScalar(-1+round,1-round), out = point.clone().sub(inner);
            point.copy(inner).add(out.lengthSq() ? out.normalize().multiplyScalar(round) : out);
            v.setXYZ(i,point.x*a/2*sx,point.y*b/2*sy,point.z*c/2*sz);
        }
        g.computeVertexNormals();
        return g;
    }
    const rod = (name,a,b,r,material,parent = root) => {
        const u = new T.Vector3(...place(...a)), v = new T.Vector3(...place(...b)), axis = v.clone().sub(u);
        const node = mesh(name,new T.CylinderGeometry(r,r,axis.length(),segments(p,10)),materials[material],parent);
        node.position.copy(u).lerp(v,.5); node.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize()); return node;
    };
    // Wheel openings: a lip, the liner and the inner wall.
    for (const x of wheels) for (const s of [1,-1]) {
        // The opening ends where its circle meets the lower edge of the body, at the rear and at the front of the wheel.
        const meets = way => {let a = 0; for (let i=0; i<6; i++) a = Math.asin(clamp((lines.low(x+way*archX*Math.cos(a))[1]+.002-radius)/archH,-.95,chassis ? .98 : .2)); return a;};
        const n = segments(p,30), rows = [[],[],[]], first = meets(1), last = Math.PI-meets(-1);
        for (let i=0; i<=n; i++) {
            const a = lerp(first,last,i/n), u = x+archX*Math.cos(a), h = radius+archH*Math.sin(a), w = sideWidth(u,h);
            rows[0].push(place(u,s*w,h)); rows[1].push(place(x+(archX-.012)*Math.cos(a),s*(w-.03),radius+(archH-.012)*Math.sin(a))); rows[2].push(place(u,s*.5,h));
        }
        const strip = (name,a,b,material) => {
            const g = new T.BufferGeometry(), index = [];
            g.setAttribute("position",new T.Float32BufferAttribute([...a,...b].flat(),3));
            for (let i=0; i<a.length-1; i++) index.push(i,i+1,a.length+i,i+1,a.length+i+1,a.length+i);
            g.setIndex(index); g.computeVertexNormals(); mesh(name,g,material);
        };
        const lip = (table.cladding?.[1] ? materials.black : materials.paint).clone(); lip.side = T.DoubleSide;
        strip("Wheel arch lip",rows[0],rows[1],lip); strip("Wheel well",rows[1],rows[2],materials.under);
        const wall = mesh("Wheel well inner wall",new T.CircleGeometry(r+gap,n,first,last-first),materials.under); wall.position.set(...place(x,s*.5,radius)); wall.rotation.y = Math.PI/2;
    }

    // -- Cabin ----------------------------------------------------------------
    if (p.glazing !== false) {
        const {seats = [],dash,floor = .36,driver = .36,rows} = table.interior, [dashX,dashH] = dash, width = sideWidth(dashX,dashH)-.06;
        add("Cabin floor",new T.BoxGeometry((width*2)*sx,.02,(to-from-.25)*sz),"cabin",(from+to)/2+.05,0,floor);
        add("Dashboard",soft([width*2,.2,.5],.3),"cabin",dashX,0,dashH-.1);
        add("Instrument hood",soft([.36,.09,.2],.6),"cabin",dashX+.16,driver,dashH+.02);
        const steering = add("Steering wheel",new T.TorusGeometry(.18,.016,8,segments(p,24)),"cabin",dashX+.42,driver,dashH-.02); steering.rotation.x = table.interior.wheelTilt ?? -.45;
        for (const [x,h,ws,rear] of seats) for (const w of ws) {
            const wide = rear ? .48 : .5;
            add("Seat cushion",soft([wide,.16,.52],.45),"seat",x-.2,w,h); add("Seat back",soft([wide,.6,.14],.5),"seat",x+.13,w,h+.33,[-.32,0,0]); add("Headrest",soft([.27,.17,.1],.7),"seat",x+.27,w,h+.71,[-.25,0,0]);
        }
        // The rows of a bus are one mesh with few triangles.
        if (rows) {
            const position = [], normal = [], put = (size,x,w,h,lean) => {
                const g = fillet([size[0]*sx,size[1]*sy,size[2]*sz],.04).toNonIndexed().rotateX(-lean).translate(...place(x,w,h));
                position.push(...g.attributes.position.array); normal.push(...g.attributes.normal.array); g.dispose();
            };
            for (let x=rows.from; x<=rows.to+1e-6; x+=rows.step) for (const w of rows.at) if (!rows.free?.some(([a,b,s]) => x > a && x < b && w*s > 0)) {
                put([.44,.12,.44],x-.18,w,rows.floor+.44,0); put([.44,.7,.1],x+.08,w,rows.floor+.8,-.18);
            }
            const g = new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(position,3)); g.setAttribute("normal",new T.Float32BufferAttribute(normal,3));
            mesh("Passenger seats",g,materials.seat);
        }
        if (table.interior.shelf) {const [a,b,h] = table.interior.shelf; add("Rear shelf",new T.BoxGeometry(1.24*sx,.02,(b-a)*sz),"cabin",(a+b)/2,0,h);}
    }

    // -- Wheels ---------------------------------------------------------------
    const propellers = [], rim = r*(table.wheel.rim ?? .7), tire = p.tireWidth;
    const tireShape = new T.LatheGeometry([[rim/r,-.42],[rim/r+.03,-.49],[.86,-.52],[.955,-.485],[.99,-.4],[1,-.2],[1,.2],[.99,.4],[.955,.485],[.86,.52],[rim/r+.03,.49],[rim/r,.42]].map(([a,b]) => new T.Vector2(a*r,b*tire)),segments(p,48));
    const barrel = new T.LatheGeometry([[.985,.44],[1,.47],[.965,.475],[.93,.42],[.9,.1],[.9,-.42],[1,-.47]].map(([a,b]) => new T.Vector2(a*rim,b*tire)),segments(p,48));
    const heavy = table.wheel.style === "truck", face = rimFace(table.wheel.style ?? "five",rim,tire,segments(p,36)), dish = axles.some((x,i) => dual(i)) && rimFace("truck",rim,tire,segments(p,36),.62);
    for (const [axle,x] of axles.entries()) for (const s of [1,-1]) for (const inner of dual(axle) ? [false,true] : [false]) {
        const outer = (wheels.includes(x) ? sideWidth(x,radius+archH)*sx : p.width/2)-(table.wheel.setback ?? .025)-(inner ? tire*1.08 : 0), mount = new T.Group(), twin = dual(axle);
        mount.name = `Wheel mount ${s} ${axle}${inner ? " inner" : ""}`; mount.position.set(s*(outer-tire/2),r,(middle-x)*sz); root.add(mount);
        // The second steered axle of a four-axle truck turns less than the first.
        if (!axle || chassis && axleCount > 3 && axle === 1) mount.rotation.y = p.steering*Math.PI/180*(axle ? .75 : 1);
        const spin = new T.Group(); spin.name = "Wheel"; spin.userData = {spinAxis:"x",spinSpeed:2}; mount.add(spin); propellers.push(spin);
        const turned = (name,geometry,material) => {const node = mesh(name,geometry,material,spin); node.rotation.z = -s*Math.PI/2; return node;};
        turned("Tire",tireShape,materials.rubber); if (inner) continue;
        turned("Alloy rim barrel",barrel,materials.alloy); turned("Alloy rim",twin ? dish : face,materials.alloy);
        if (heavy || twin) {
            // The hub of a front wheel stands out. The hub of a dual wheel lies deep inside the outer rim.
            const base = tire*(twin ? -.2 : .42), hub = turned("Hub cap",hubShape(rim,twin,segments(p,24)),materials.alloy); hub.position.x = s*base;
            continue;
        }
        const disk = mesh("Wheel recess",new T.CylinderGeometry(rim*.68,rim*.68,.02,segments(p,32)),materials.metal,spin); disk.rotation.z = Math.PI/2; disk.position.x = s*tire*.12;
        const back = mesh("Wheel back plate",new T.CylinderGeometry(rim*.9,rim*.9,.01,segments(p,32)),materials.under,spin); back.rotation.z = Math.PI/2; back.position.x = -s*tire*.1;
        const cap = mesh("Hub cap",new T.CylinderGeometry(rim*.13,rim*.15,.02,segments(p,20)),materials.alloy,spin); cap.rotation.z = -s*Math.PI/2; cap.position.x = s*tire*.39;
        const caliper = mesh("Brake caliper",new T.BoxGeometry(.06,rim*.34,rim*.62),materials.metal,mount); caliper.position.set(s*tire*.12,rim*.5*.6,-rim*.5*(axle ? -1 : 1)); caliper.rotation.x = axle ? -.6 : .6;
    }

    // -- Outside details ------------------------------------------------------
    if (p.mirrors !== false && table.mirror) for (const s of [1,-1]) {
        const [x,h,size = 1,tall = 1] = table.mirror, w = sideWidth(x,h), g = new T.SphereGeometry(1,segments(p,18),segments(p,12)), v = g.attributes.position;
        // The rear of the housing is flat, and it holds the glass.
        for (let i=0; i<v.count; i++) {const z = v.getZ(i); v.setXYZ(i,Math.sign(v.getX(i))*Math.abs(v.getX(i))**(tall > 1 ? .5 : .8)*.105*size,Math.sign(v.getY(i))*Math.abs(v.getY(i))**(tall > 1 ? .5 : .8)*.068*size*tall,Math.max(z,-.35)*.1*size);}
        g.computeVertexNormals();
        add("Mirror housing",g,table.mirrorMaterial ?? "paint",x,s*(w+.135*size),h+.06); add("Mirror glass",new T.CircleGeometry(1,segments(p,20)),"chrome",x+.037*size,s*(w+.135*size),h+.06,[0,Math.PI,0]).scale.set(.086*size,.05*size*tall,1);
        if (tall > 1) for (const way of [-1,1]) rod("Mirror arm",[x+.05,s*(w-.03),h+.06+way*.05*size*tall],[x-.01,s*(w+.1*size),h+.06+way*.055*size*tall],.014,"black");
        else rod("Mirror arm",[x-.01,s*(w-.02),h+.005],[x,s*(w+.09*size),h+.03],.018,"black");
    }
    for (const [x,h] of table.handles ?? []) for (const s of [1,-1]) {
        const w = sideWidth(x,h), handle = add("Door handle",new T.CapsuleGeometry(.0125,.15,4,segments(p,10)),table.handleMaterial ?? "paint",x,s*(w+.017),h,[Math.PI/2,0,0]); handle.scale.x = .8;
    }
    for (const [x,w,r2 = .035] of table.exhausts ?? []) for (const s of table.exhausts.length === 1 && table.exhaustSide ? [table.exhaustSide] : [1,-1]) if (p.thermalProfile !== "electric") {
        const h = lines.low(end-.3)[1]+.02;
        rod("Exhaust tip",[x-.2,s*w,h],[x-.01,s*w,h],r2,"chrome"); rod("Exhaust bore",[x-.03,s*w,h],[x-.008,s*w,h],r2*.82,"seam");
    }
    if (table.fin) {const [x] = table.fin, h = lines.top(x)[1]; add("Roof antenna",soft([.045,.06,.16],.8),"paint",x,0,h+.008,[-.2,0,0]);}
    if (table.wipers) for (const [x1,w1,h1,x2,w2,h2] of table.wipers) rod("Wiper",[x1,w1,h1],[x2,w2,h2],.007,"black");
    for (const item of table.boxes ?? []) for (const s of item.single ? [1] : [1,-1]) add(item.name,soft(item.size,item.round ?? .3),item.material ?? "black",item.at[0],s*item.at[1],item.at[2],item.turn ?? [0,0,0]);
    for (const item of table.rods ?? []) for (const s of item.single ? [1] : [1,-1]) rod(item.name,[item.from[0],s*item.from[1],item.from[2]],[item.to[0],s*item.to[1],item.to[2]],item.radius,item.material ?? "black");
    const [roofFrom,roofTo] = table.roof, roofAt = x => lines.top(x)[1], center = (roofFrom+roofTo)/2;
    if (p.roofRack && !(chassis && p.cargoStyle === "fire")) for (const s of [1,-1]) {
        const w = s*(lines.edge(center)[1]-.03), rail = Array.from({length:9},(_,i) => {const x = lerp(roofFrom+.1,roofTo-.12,i/8); return new T.Vector3(...place(x,w,roofAt(x)-lines.edge(x)[2]*.8+.05*Math.sin(Math.PI*clamp(i/8,.02,.98))**.3));});
        mesh("Roof rail",new T.TubeGeometry(new T.CatmullRomCurve3(rail),24,.014,8),materials.chrome);
    }
    if (p.lightbar) {
        const wide = clamp(lines.edge(center)[1]*1.6,1.1,1.75)/1.1;
        add("Lightbar base",soft([1.1*wide,.045,.26],.5),"black",center-.1,0,roofAt(center)+.03);
        const blue = surface("Blue emergency lens","#164aaa",.2,{emissive:"#206aff",emissiveIntensity:.7});
        for (const s of [-1,1]) {const lens = add("Emergency lamp",soft([.5*wide,.075,.24],.45),s > 0 ? materials.red.clone() : blue,center-.1,s*.27*wide,roofAt(center)+.085); lens.userData.onSkin = Boolean(chassis);}
    }
    if (p.roofSign) {add("Taxi sign base",soft([.4,.03,.18],.4),"black",center-.1,0,roofAt(center)+.012); add("Taxi roof sign",soft([.36,.13,.14],.45),"white",center-.1,0,roofAt(center)+.085);}
    if (p.spoiler && table.spoiler) {
        const [x,h,w,stand = .1] = table.spoiler;
        add("Rear spoiler",soft([w*2,.022,.24],.5),"paint",x,0,h+stand,[.1,0,0]);
        for (const s of [1,-1]) add("Spoiler support",soft([.03,stand+.03,.13],.4),"black",x-.02,s*w*.6,h+stand/2-.01);
    }
    if (table.bed) {
        const {from,to,half,floor} = table.bed, rail = x => lines.top(x)[1]-lines.edge(x)[2]*(half/lines.edge(x)[1])**2.3+.002, liner = materials.black, x = (from+to)/2;
        const wall = (name,a,b) => {
            // Four corners: two at the rail and two at the floor. Both sides show.
            const g = new T.BufferGeometry(), low = v => [v[0],v[1],floor]; g.setAttribute("position",new T.Float32BufferAttribute([place(...a),place(...b),place(...low(b)),place(...low(a))].flat(),3));
            g.setIndex([0,1,2,0,2,3]); g.computeVertexNormals(); const both = liner.clone(); both.side = T.DoubleSide; mesh(name,g,both);
        };
        for (const s of [1,-1]) wall("Bed side",[from,s*half,rail(from)],[to,s*half,rail(to)]);
        for (const at of [from,to]) wall("Bed end",[at,-half,rail(at)],[at,half,rail(at)]);
        add("Bed floor",new T.BoxGeometry(half*2*sx,.03,(to-from)*sz),liner,x,0,floor);
        for (let i=0; i<9; i++) add("Bed rib",new T.BoxGeometry(.05*sx,.012,(to-from-.06)*sz),liner,x,half*(i-4)/4.6,floor+.02);
        for (const s of [1,-1]) add("Bed wheel housing",soft([.24,.26,radius*2.5],.5),liner,wheels[1],s*(half-.1),floor+.12);
    }
    const truck = chassis && addTruckBody({p,table,root,mesh,materials,surface,axles:axles.map(x => x*sz),cabEnd:end*sz,cabTop:lines.top(center)[1]*sy,rise:sy,r,dual});
    const thermalAnchors = p.thermalProfile === "electric" ? [] : [addThermalOutlet(root,{position:place(total,(table.exhausts?.[0][1] ?? .5)*(table.exhaustSide ?? 1),.27),radius:.035,engineIndex:0,zone:"road_tailpipe",cavityZone:"road_tailpipe"})];

    root.updateMatrixWorld(true);
    const bounds = visibleVehicleBounds(root), size = bounds.getSize(new T.Vector3());
    let triangles = 0;
    root.traverse(o => {if (o.isMesh && !o.userData.thermalOnly) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count)/3;});
    const wheelbase = (axles.at(-1)-axles[0])*sz, belt = lines.belt(center)[1]*sy;
    return {root,propellers,bounds,thermalAnchors,
        brandArea:truck?.brandArea ?? {sidePoint:(s,z,y) => {const x = middle-z/sz; return [s*(sideWidth(x,y/sy)*sx+.012),y,z];},y:belt*.68,z:(middle-(wheels[0]+wheels.at(-1))/2)*sz,length:Math.max(.4,wheelbase-r*2.6),height:Math.max(.12,belt-lines.low(center)[1]*sy)},
        stats:{triangles,size,width:p.width,height:size.y,wheelbase}};
}

// The front of a rim as one plate with openings between the spokes. Its middle lies deeper than its edge.
function rimFace(style,rim,tire,detail,dish = .1) {
    const plate = new T.Shape().absarc(0,0,rim*.955,0,tau);
    const opening = (middle,half,inner,outer,lean = 0) => {
        const points = [], n = 7;
        for (let i=0; i<=n; i++) {const a = middle-half+2*half*i/n; points.push([outer,a]);}
        for (let i=0; i<=n; i++) {const a = middle+half*.62-2*half*.62*i/n; points.push([inner,a-lean]);}
        plate.holes.push(new T.Path(points.map(([q,a]) => new T.Vector2(q*rim*Math.cos(a),q*rim*Math.sin(a)))));
    };
    // A hole of a steel wheel. It is small, so it needs fewer sides than the rim.
    const round = (x,y,radius,n = Math.max(6,Math.round(detail/3))) => plate.holes.push(new T.Path(Array.from({length:n},(_,i) => new T.Vector2(x+radius*Math.cos(-i/n*tau),y+radius*Math.sin(-i/n*tau)))));
    const spokes = {five:5,seven:7,ten:10,multi:15,mesh:12}[style];
    if (spokes) for (let i=0; i<spokes; i++) opening(i/spokes*tau,Math.PI/spokes*({five:.76,seven:.7,ten:.66,multi:.62,mesh:.7}[style]),{five:.3,seven:.3}[style] ?? .34,.89);
    if (style === "twin") for (let i=0; i<5; i++) {const a = i/5*tau; opening(a,Math.PI/5*.5,.36,.87); opening(a+Math.PI/5,Math.PI/5*.2,.42,.87);}
    if (style === "aero") for (let i=0; i<5; i++) {const a = i/5*tau; opening(a,.1,.3,.86,.14); opening(a+.34,.05,.52,.86,.1);}
    if (style === "steel") for (let i=0; i<8; i++) {const a = i/8*tau; round(.7*rim*Math.cos(a),.7*rim*Math.sin(a),.1*rim);}
    if (style === "truck") for (let i=0; i<10; i++) {const a = i/10*tau; round(.68*rim*Math.cos(a),.68*rim*Math.sin(a),.092*rim);}
    const g = new T.ExtrudeGeometry(plate,{depth:.012,bevelEnabled:true,bevelSize:.007,bevelThickness:.007,bevelSegments:2,curveSegments:detail});
    const v = g.attributes.position;
    for (let i=0; i<v.count; i++) {
        const q = Math.hypot(v.getX(i),v.getY(i))/rim;
        // The lathe axis of the tire is up, so the plate lies flat on top of it.
        v.setXYZ(i,v.getX(i),tire*.42-.012-(dish > .5 ? Math.min(1,(1-q*q)*2.4) : 1-q*q)*tire*dish+v.getZ(i),-v.getY(i));
    }
    g.computeVertexNormals();
    return g;
}
// The hub of a truck wheel, turned around the axle, with the ring of its nuts.
function hubShape(rim,deep,detail) {
    const long = deep ? rim*.62 : rim*.3, wide = rim*(deep ? .34 : .4);
    return new T.LatheGeometry([[0,long],[wide*.62,long],[wide*.72,long*.92],[wide*.74,long*.35],[wide,long*.28],[wide*1.12,long*.2],[wide*1.14,-.03]].reverse().map(([a,b]) => new T.Vector2(a,b)),detail);
}
