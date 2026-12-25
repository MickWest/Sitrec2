// Builds an aircraft from sections measured on a three-view drawing.
//
// A table file such as jf17.js holds the numbers as they read from the drawing,
// in meters: x aft of the nose tip, h above the nose axis, w out from the
// centerline. This file turns the tables into skins, seams and markings, so a
// new aircraft needs a new table and no new geometry code.
//
// Ring rows    [x, inner w, outer w, bottom h, top h, corner, profile share]
// Body rows    [x, half width, bottom h, widest h, top h, lower corner, upper corner]
// Canopy rows  [x, half width, sill h, top h, corner]
// Panel rows   [span station, leading x, trailing x, offset, thickness]
// A corner of 1 is an ellipse, .5 is a rounded box and 1.4 is close to a diamond.
// base is the paint color that camo, belly and under colors are mixed for.
// A belly color also paints the wings below its line, unless belly.wings is false.
// A panel with under: 1.8 has a lower surface 1.8 times as bright as its paint.
// Blade rows   [share of radius, leading edge, trailing edge] with the edges forward of the blade axis
// A propeller has the same rows as a rotor, and a spinner: [distance ahead of the blades, radius] rows
// Window rows  corners as they read from the side [x, h], front [w, h] or top [x, w]
// Lofts, rotors and outlets with tilts: true turn with a tiltrotor pod about spec.tilt.at. The table shows them in forward flight.
// A duct is a fin with a rotor in a hole: see spec.ducts. Its turning blades are an item of spec.rotors.
// Tubes bend through their points [x, w, h]. Those of gear show only with the gear.
// A ring profile is an outline traced from the front view, in fractions of its box.
import * as T from "three";
import {airlineLettering} from "./airlineLiveries.js";
import {buildWheel} from "./aircraftGear.js";
import {curve, polyline, spread} from "./curves.js";
import {segments} from "./detail.js";
import {addThermalOutlet, visibleVehicleBounds} from "./thermalTags.js";

const {clamp, lerp, degToRad} = T.MathUtils;
const tau = 2*Math.PI;
const bend = (n,e) => Math.sign(n)*Math.abs(n)**e;

// Resample a traced outline to even steps, starting at its outboard side.
function outline(points, count) {
    const loop = new T.CatmullRomCurve3(points.map(([u,v]) => new T.Vector3(2*u-1,2*v-1,0)),true,"centripetal");
    const dense = loop.getSpacedPoints(400).slice(0,-1);
    return Array.from({length:count},(_,j) => {
        const a = j/count*tau;
        const gap = v => Math.abs(Math.atan2(Math.sin(Math.atan2(v.y,v.x)-a),Math.cos(Math.atan2(v.y,v.x)-a)));
        const best = dense.reduce((m,v) => gap(v) < gap(m) ? v : m);
        return [best.x,best.y];
    });
}

// Closed rings share their first and last column, so no seam shows in shading.
function ringIndex(rows, columns, keep = () => true) {
    const index = [];
    for (let i=0; i<rows-1; i++) for (let j=0; j<columns; j++) if (keep(i,j)) {
        const a = i*columns+j, b = i*columns+(j+1)%columns, c = a+columns, d = b+columns;
        index.push(a,c,b,b,c,d);
    }
    return index;
}

// Point the faces away from the inside of the part.
function outward(geometry) {
    const p = geometry.attributes.position, index = geometry.index.array;
    const [a,b,c,center] = [0,1,2,3].map(() => new T.Vector3());
    for (let i=0; i<p.count; i++) center.add(a.fromBufferAttribute(p,i));
    center.divideScalar(p.count);
    let volume = 0;
    for (let i=0; i<index.length; i+=3) {
        a.fromBufferAttribute(p,index[i]).sub(center);
        b.fromBufferAttribute(p,index[i+1]).sub(center);
        c.fromBufferAttribute(p,index[i+2]).sub(center);
        volume += a.dot(b.cross(c));
    }
    if (volume < 0) for (let i=0; i<index.length; i+=3) [index[i],index[i+1]] = [index[i+1],index[i]];
    return geometry;
}

function skin(rings, {caps = [true,true], columns = rings[0].length, colors} = {}) {
    const points = rings.flat(), index = ringIndex(rings.length,columns);
    // A cap has its own edge vertices. The rim then stays crisp.
    for (const end of [0,1]) if (caps[end]) {
        const ring = end ? rings.at(-1) : rings[0], start = points.length;
        points.push(...ring,[0,1,2].map(k => ring.reduce((sum,v) => sum+v[k],0)/ring.length));
        for (let j=0; j<columns; j++) {
            const a = start+j, b = start+(j+1)%columns;
            index.push(start+columns,...end ? [b,a] : [a,b]);
        }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position",new T.Float32BufferAttribute(points.flat(),3));
    if (colors) g.setAttribute("color",new T.Float32BufferAttribute(points.map((_,i) => colors[i] ?? colors.at(-1)).flat(),3));
    g.setIndex(index);
    outward(g).computeVertexNormals();
    return g;
}

// Small shapes for national markings. All radii are fractions of the marking size.
const emblem = {
    circle: (r,x=0,y=0) => new T.Shape().absarc(x,y,r,0,tau),
    rect: (x0,y0,x1,y1) => new T.Shape([[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(v => new T.Vector2(...v))),
    polygon: (...points) => new T.Shape(points.map(v => new T.Vector2(...v))),
    star(r,x=0,y=0,turn=0) {
        return new T.Shape(Array.from({length:10},(_,i) => {
            const a = degToRad(turn+90+36*i), s = i%2 ? r*.382 : r;
            return new T.Vector2(x+s*Math.cos(a),y+s*Math.sin(a));
        }));
    },
    crescent(r,inner,offset,x=0,y=0,turn=0) {
        const cross = (offset*offset+r*r-inner*inner)/(2*offset), rise = Math.sqrt(r*r-cross*cross);
        const a = Math.atan2(rise,cross), b = Math.atan2(rise,cross-offset);
        const arc = (cx,radius,from,to) => Array.from({length:25},(_,i) => {
            const t = lerp(from,to,i/24);
            return new T.Vector2(cx+radius*Math.cos(t),radius*Math.sin(t));
        });
        return new T.Shape([...arc(0,r,a,tau-a),...arc(offset,inner,tau-b,b).slice(1,-1)]
            .map(v => v.rotateAround(new T.Vector2(),degToRad(turn)).add(new T.Vector2(x,y))));
    },
};

// Cut each inner shape out of the shape below it. Stacked layers a few
// millimeters apart flicker from a distance; pieces side by side do not.
function flatten(layers) {
    const inside = (v,ring) => {
        let odd = false;
        for (let i=0,j=ring.length-1; i<ring.length; j=i++) {
            const a = ring[i], b = ring[j];
            if (a.y > v.y !== b.y > v.y && v.x < (b.x-a.x)*(v.y-a.y)/(b.y-a.y)+a.x) odd = !odd;
        }
        return odd;
    };
    const rings = layers.map(([,kind,...args]) => emblem[kind]?.(...args).getPoints(24));
    const shapes = rings.map(ring => ring && new T.Shape(ring));
    rings.forEach((ring,i) => {
        if (!ring) return;
        for (let j=i-1; j>=0; j--) if (rings[j] && ring.every(v => inside(v,rings[j]))) {
            shapes[j].holes.push(new T.Path(ring));
            break;
        }
    });
    return shapes;
}

// Cut large triangles, so a marking follows a curved skin.
function cut(triangle, size, out) {
    const [a,b,c] = triangle, sides = [[a,b,c],[b,c,a],[c,a,b]];
    const [p,q,r] = sides.reduce((m,s) => s[0].distanceTo(s[1]) > m[0].distanceTo(m[1]) ? s : m);
    if (p.distanceTo(q) <= size) return out.push(triangle);
    const m = p.clone().lerp(q,.5);
    cut([p,m,r],size,out);
    cut([m,q,r],size,out);
}

export function buildMeasuredAirframe(p, spec) {
    const root = new T.Group();
    root.name = "Procedural aircraft";
    root.userData = {generator:"Sitrec Aircraft Designer",parameters:p,units:"metres",forward:"+Z",up:"+Y"};
    // A helicopter keeps its proportions. Its rotor diameter is a separate control.
    const sz = p.length/spec.length, sx = spec.rotors ? sz : p.span/spec.span, middle = spec.length/2;
    const place = (x,w,h) => [w*sx,h*sz,(middle-x)*sz];
    const vec = (x,w,h) => new T.Vector3(...place(x,w,h));

    const paint = (name,color,options={}) => new T.MeshStandardMaterial({name,color,roughness:p.roughness,metalness:.08,...options});
    const materials = {
        body:paint("Airframe paint",p.bodyColor,{vertexColors:true}), wing:paint("Wing paint",p.wingColor,{vertexColors:true}),
        radome:paint("Radome and antenna covers",p.accentColor),
        metal:paint("Heat-stained metal","#ffffff",{roughness:.42,metalness:.25,vertexColors:true}),
        petals:paint("Exhaust petals","#ffffff",{roughness:.5,metalness:.25,vertexColors:true}),
        duct:paint("Intake duct","#ffffff",{roughness:.9,metalness:0,vertexColors:true,side:T.DoubleSide}),
        seam:paint("Panel lines",spec.seamColor ?? "#626a6d",{roughness:.95,metalness:0}),
        dark:paint("Cockpit interior","#23282b",{roughness:.9,metalness:0,side:T.DoubleSide}),
        seat:paint("Ejection seat","#3b4037",{roughness:.95,metalness:0}),
        suit:paint("Flight suit","#58604b",{roughness:1,metalness:0}),
        helmet:paint("Helmet","#b9bcb6",{roughness:.5,metalness:0}),
        visor:paint("Visor","#101517",{roughness:.12,metalness:.2}),
        glass:paint("Canopy glass",spec.glassColor ?? "#6f8b93",{roughness:.06,metalness:.1,transparent:true,opacity:spec.glassOpacity ?? .3,depthWrite:false,side:T.DoubleSide}),
        strut:paint("Gear metal","#a9b1b4",{roughness:.38,metalness:.4}),
        rubber:paint("Rubber","#17191a",{roughness:.95,metalness:0}),
        window:paint("Cabin glazing","#1a2329",{roughness:.1,metalness:.15}),
        hub:paint("Rotor head","#53585a",{roughness:.55,metalness:.3}),
        blade:paint("Rotor blade paint",spec.bladeColor ?? p.accentColor,{roughness:.8}),
        exhaust:paint("Engine exhaust",p.engineColor,{roughness:.7,metalness:.3}),
        missile:paint("Missile body","#c9cdca",{roughness:.6}),
    };
    const swatch = new Map();
    const color = hex => {
        if (!swatch.has(hex)) swatch.set(hex,paint("Marking "+hex,hex,{roughness:.75,metalness:0}));
        return swatch.get(hex);
    };
    // Sprayed bands have soft edges, so vertex colors are enough. Slow noise breaks up flat paint.
    const bands = spec.bands ?? [];
    // Camouflage colors are stored as factors on spec.base, so the paint controls still move all of them.
    const factor = (hex,base = spec.base) => {
        const from = new T.Color(base).toArray(), to = new T.Color(hex).toArray();
        return to.map((v,k) => v/Math.max(.004,from[k]));
    };
    const patches = (spec.camo ?? []).map(({color:hex,size = 3,seed = 0,level = 0,soft = .12}) => ({tint:factor(hex),k:tau/size,seed,level,soft}));
    const belly = spec.belly && {tint:factor(spec.belly.color),height:polyline(spec.belly.line),soft:spec.belly.soft ?? .06};
    function weather(geometry,hull = true) {
        const v = geometry.attributes.position, tones = [];
        for (let i=0; i<v.count; i++) {
            const x = middle-v.getZ(i)/sz, h = v.getY(i)/sz, w = Math.abs(v.getX(i))/sx;
            let tone = 1+.012*(Math.sin(3.1*x+1.7*w+4*h)+Math.sin(5.3*x-4.1*w+2.2*h)*.7);
            for (const {front,rear,lean,soft=.1,shade} of bands) {
                const edge = ([a,ha],[b,hb]) => a+(b-a)*(h-ha)/(hb-ha)+lean*w;
                tone *= lerp(1,shade,T.MathUtils.smoothstep(x-edge(...front),-soft,soft)*(1-T.MathUtils.smoothstep(x-edge(...rear),-soft,soft)));
            }
            const rgb = [tone,tone,tone], shade = (tint,share) => {for (let k=0; k<3; k++) rgb[k] *= lerp(1,tint[k],share);};
            const y = v.getX(i)/sx;
            for (const {tint,k,seed,level,soft} of patches) {
                // Three crossing waves make blobs with no visible repeat over one airframe.
                const a = k*x, b = k*(y+h*.8), field = Math.sin(a*.83+b*.57+seed)+Math.sin(b*1.13-a*.41+seed*2.3)+Math.sin(a*.37-b*.9+seed*3.7+Math.sin(a*.6+seed));
                const blur = soft*(hull ? 1 : 2); // a wing has fewer points than a hull
                shade(tint,T.MathUtils.smoothstep(field-level,-blur,blur));
            }
            if (belly && (hull || spec.belly.wings !== false)) shade(belly.tint.map((n,k) => n*tone/rgb[k]),1-T.MathUtils.smoothstep(h-belly.height(x)[1],-belly.soft,belly.soft));
            tones.push(...rgb);
        }
        geometry.setAttribute("color",new T.Float32BufferAttribute(tones,3));
    }
    // Bare metal changes color along its length: [x, color] rows, for the rings of one skin.
    function heat(geometry,shades,xs,columns) {
        const at = polyline(shades.map(([x,hex]) => [x,...new T.Color(hex).toArray()]));
        const tint = xs.flatMap(x => Array(columns).fill(at(x).slice(1)));
        while (tint.length < geometry.attributes.position.count) tint.push(tint.at(-1));
        geometry.setAttribute("color",new T.Float32BufferAttribute(tint.flat(),3));
    }
    function mesh(name,geometry,material,parent=root) {
        if (material.vertexColors && !geometry.attributes.color) weather(geometry,material !== materials.wing);
        const node = new T.Mesh(geometry,material);
        node.name = name;
        parent.add(node);
        return node;
    }
    // The parts of a tiltrotor pod turn about spec.tilt.at. The table shows them in forward flight.
    const pods = new Map();
    const tiltPod = s => {
        if (!pods.has(s)) {
            const pod = new T.Group(), [x,w,h] = spec.tilt.at;
            pod.name = `Tilt nacelle ${s}`; pod.position.set(...place(x,s*w,h)); pod.rotation.x = degToRad(p.rotorTilt-90);
            root.add(pod); pods.set(s,pod);
        }
        return pods.get(s);
    };
    // Build something on the airframe, then move the new parts to the pod.
    const onPod = (s,build) => {
        const pod = tiltPod(s), before = new Set(root.children), made = build();
        for (const node of [...root.children]) if (!before.has(node)) {pod.add(node); node.position.sub(pod.position);}
        return made;
    };
    const box = (name,x,w,h,size,material,tilt=0) => {
        const node = mesh(name,new T.BoxGeometry(size[0]*sx,size[1]*sz,size[2]*sz),material);
        node.position.set(...place(x,w,h));
        node.rotation.x = tilt;
        return node;
    };
    const ball = (name,x,w,h,size,material) => {
        const count = segments(p,20), node = mesh(name,new T.SphereGeometry(1,count,count/2),material);
        node.position.set(...place(x,w,h));
        node.scale.set(size[0]*sx,size[1]*sz,size[2]*sz);
        return node;
    };
    function rod(name,from,to,radius,material,end=radius) {
        const a = vec(...from), b = vec(...to), axis = b.clone().sub(a);
        const node = mesh(name,new T.CylinderGeometry(end*sz,radius*sz,axis.length(),segments(p,12)),material);
        node.position.copy(a).lerp(b,.5);
        node.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());
        return node;
    }

    // Outer skins answer two questions for paint: how far out at (x,h), and how high at (x,w).
    const skins = [];
    const outermost = (x,h) => Math.max(...skins.map(s => s.out(x,h) ?? -1));
    // The first station from the nose where the skin is wide enough at this height.
    function foremost(w,h) {
        const first = spec.body.rings[0][0], step = .04;
        let x = first;
        while (outermost(x,h) < w) if ((x += step) > first+spec.length*.45) return null;
        let near = Math.max(first,x-step);
        for (let i=0; i<14; i++) {
            const half = (near+x)/2;
            if (outermost(half,h) < w) near = half; else x = half;
        }
        return x;
    }
    const highest = (x,w,face) => face*Math.max(...skins.map(s => s.over(x,w,face) ?? -99));

    // -- Body -----------------------------------------------------------------
    // An attack helicopter can have two canopies, one behind the other.
    const {body} = spec, bodyTable = curve(body.rings);
    const canopies = [spec.canopy ?? []].flat().map(item => ({...item,glazing:curve(item.rings),start:item.rings[0][0],end:item.rings.at(-1)[0]}));
    const covering = x => canopies.find(({start,end}) => x >= start-1e-6 && x <= end+1e-6);
    function section(x) {
        const [,w,bottom,mid,top,lower,upper] = bodyTable(x), cover = covering(x);
        const [,rim,sill] = (cover ?? canopies[0])?.glazing(x) ?? [0,w*.5,0];
        const edge = Math.acos(Math.min(.97,rim/w)**(1/upper));
        // Under the glass the skin stops at the measured sill.
        return {w,bottom,mid,lower,upper,edge,top:cover ? mid+(sill-mid)/Math.sin(edge)**upper : top};
    }
    const around = (x,a,s=section(x)) => {
        const e = a < 0 ? s.lower : s.upper;
        return [s.w*bend(Math.cos(a),e),s.mid+(a < 0 ? s.mid-s.bottom : s.top-s.mid)*bend(Math.sin(a),e)];
    };
    const count = segments(p,48,12), low = count/4, crown = count/12, side = low-crown;
    // Sections stand closer together on a small aircraft, so that a large one does not get many more triangles.
    const grain = Math.max(1,spec.length/22);
    const splits = body.splits ?? [], bodyX = spread([...new Set([...body.rings.map(r => r[0]),
        ...splits.map(s => s.at), ...canopies.flatMap(({start,end}) => [start,end])])].sort((a,b) => a-b),.12*grain);
    const bodyRings = bodyX.map(x => {
        const s = section(x), half = [];
        for (let j=0; j<=low; j++) half.push(Math.PI/2*(j/low-1));
        for (let j=1; j<=side; j++) half.push(s.edge*j/side);
        for (let j=1; j<=crown; j++) half.push(lerp(s.edge,Math.PI/2,j/crown));
        const right = half.map(a => around(x,a,s));
        return [...right.map(([w,h]) => place(x,w,h)),...right.slice(1,-1).reverse().map(([w,h]) => place(x,-w,h))];
    });
    {
        // Paint breaks share one set of vertices, so the shading runs through them.
        const whole = skin(bodyRings), all = whole.index.array, opening = low+side, faces = count*6;
        const parts = [{to:splits[0]?.at ?? Infinity,name:splits[0]?.before?.[0] ?? "Fuselage",material:splits[0]?.before?.[1] ?? "body"}];
        splits.forEach((s,i) => parts.push({to:splits[i+1]?.at ?? Infinity,name:s.name ?? "Fuselage",material:s.material ?? "body",shades:s.shades}));
        let from = 0;
        parts.forEach((part,k) => {
            const index = [];
            for (let i=0; i<bodyX.length-1; i++) {
                const x = (bodyX[i]+bodyX[i+1])/2;
                if (x < from || x > part.to) continue;
                for (let j=0; j<count; j++) {
                    if (canopies.some(({start,end}) => x > start && x < end) && j >= opening && j < opening+2*crown) continue;
                    index.push(...all.slice((i*count+j)*6,(i*count+j)*6+6));
                }
            }
            if (k === 0) index.push(...all.slice((bodyX.length-1)*faces,(bodyX.length-1)*faces+count*3));
            if (k === parts.length-1 && !body.open) index.push(...all.slice((bodyX.length-1)*faces+count*3));
            const g = new T.BufferGeometry();
            for (const key of ["position","normal"]) g.setAttribute(key,whole.attributes[key]);
            if (part.shades) heat(g,part.shades,bodyX,count);
            g.setIndex(index);
            mesh(part.name,g,materials[part.material]);
            from = part.to;
        });
        const first = body.rings[0][0], final = body.rings.at(-1)[0];
        skins.push({
            out(x,h) {
                if (x < first || x > final) return null;
                const s = section(x), below = h < s.mid;
                const rise = Math.abs(h-s.mid)/Math.max(1e-6,below ? s.mid-s.bottom : s.top-s.mid);
                const e = below ? s.lower : s.upper;
                return rise > 1 ? null : s.w*(1-rise**(2/e))**(e/2);
            },
            over(x,w,face) {
                if (x < first || x > final) return null;
                const s = section(x), e = face < 0 ? s.lower : s.upper, run = Math.abs(w)/s.w;
                return run > 1 ? null : face*s.mid + (face < 0 ? s.mid-s.bottom : s.top-s.mid)*(1-run**(2/e))**(e/2);
            },
        });
    }

    // -- Lofted parts: spine, intake cheeks, pods, rails and fairings ---------
    const lofts = {};
    for (const item of spec.lofts ?? []) {
        const at = (item.straight ? polyline : curve)(item.rings), columns = segments(p,item.sides ?? 24);
        const traced = item.profile && outline(item.profile,columns*4);
        const point = (x,a,s) => {
            const [,inner,outer,bottom,top,e,share=0] = at(x);
            let u = bend(Math.cos(a),e), v = bend(Math.sin(a),e);
            if (traced) {
                const k = ((a/tau*traced.length)%traced.length+traced.length)%traced.length, i = Math.floor(k);
                const from = traced[i], to = traced[(i+1)%traced.length];
                u = lerp(u,lerp(from[0],to[0],k-i),share);
                v = lerp(v,lerp(from[1],to[1],k-i),share);
            }
            // Rake moves the upper lip aft. Sweep moves the inboard lip aft.
            const fade = clamp(1-(x-item.rings[0][0])/(item.fade ?? .6),0,1);
            const aft = ((item.rake ?? 0)*v+(item.sweep ?? 0)*(1-u)/2)*fade;
            return place(x+aft,s*((inner+outer)/2+(outer-inner)/2*u),(bottom+top)/2+(top-bottom)/2*v);
        };
        const xs = spread(item.rings.map(r => r[0]),item.step ?? .2*grain);
        const ring = (x,s) => Array.from({length:columns},(_,j) => point(x,j/columns*tau,s));
        lofts[item.name] = {point,item};
        for (const s of item.mirror ? [1,-1] : [1]) {
            const name = item.mirror ? `${item.name} ${s}` : item.name;
            const g = skin(xs.map(x => ring(x,s)),{caps:[!item.mouth,true]});
            if (item.shades) heat(g,item.shades,xs,columns);
            const build = () => {
                mesh(name,g,materials[item.material ?? "body"]);
                if (item.mouth) buildMouth(name,item,at,columns,point,s);
            };
            if (item.tilts) onPod(s,build); else build();
        }
        if (item.painted) {
            // Paint follows the ring as it is built, so read the answer from the ring.
            const first = item.rings[0][0], final = item.rings.at(-1)[0], cache = new Map();
            const rim = x => {
                const key = Math.round(x*500);
                if (!cache.has(key)) cache.set(key,Array.from({length:97},(_,j) => {
                    const v = point(key/500,j/96*tau,1);
                    return [v[0]/sx,v[1]/sz];
                }));
                return cache.get(key);
            };
            const crossing = (x,value,from,to,sign) => {
                if (x < first || x > final) return null;
                let best = null;
                const ring = rim(x);
                for (let j=0; j<96; j++) {
                    const p = ring[j], q = ring[j+1];
                    if (p[from] > value === q[from] > value) continue;
                    const n = sign*lerp(p[to],q[to],(value-p[from])/(q[from]-p[from]));
                    if (best === null || n > best) best = n;
                }
                return best;
            };
            skins.push({out:(x,h) => crossing(x,h,1,0,1),over:(x,w,face) => crossing(x,item.mirror ? Math.abs(w) : w,0,1,face)});
        }
    }
    // An open duct: a thin rounded lip, then walls that darken toward the fan.
    function buildMouth(name,item,at,columns,point,s) {
        const {depth, lip = .025} = item.mouth, start = item.rings[0][0];
        const ring = (x,inset) => Array.from({length:columns},(_,j) => {
            const a = j/columns*tau, [,inner,outer,bottom,top] = at(start);
            // The duct keeps the shape of the lip and does not follow the outer skin.
            const v = point(start,a,s), center = place(start,s*(inner+outer)/2,(bottom+top)/2);
            const shrink = [1-2*inset/(outer-inner),1-2*inset/(top-bottom)];
            return [center[0]+(v[0]-center[0])*shrink[0],center[1]+(v[1]-center[1])*shrink[1],v[2]-(x-start)*sz];
        });
        const outerRing = ring(start,0), rows = [outerRing];
        for (const t of [.25,.5,.75]) rows.push(ring(start,lip*t).map(v => [v[0],v[1],v[2]+lip*sz*.8*Math.sin(Math.PI*t)]));
        rows.push(ring(start,lip));
        mesh("Intake rim "+name,skin(rows,{caps:[false,false]}),materials.body);
        const stops = [0,.12,.3,.6,1], walls = stops.map(t => ring(start+depth*t,lip+t*.06));
        // The walls start in the airframe color, whether that is light or dark. An intake in a painted belly has its own wall color.
        const wall = new T.Color(item.mouth.wall ?? p.bodyColor).toArray();
        const tones = [.95,.42,.17,.06,.015].flatMap(n => Array(columns).fill(wall.map(tone => tone*n)));
        mesh("Intake duct "+name,skin(walls,{caps:[false,true],colors:tones}),materials.duct);
    }
    for (const {name,at:[x,w,h],radius} of spec.turrets ?? []) {
        ball(name,x,w,h,[radius,radius,radius],materials.body);
        for (const [i,side,rise,r] of [[1,.38,.1,.36],[2,-.36,.14,.24],[3,-.3,-.3,.18]])
            ball(`${name} camera lens ${i}`,x-radius*.72,w+radius*side,h+radius*rise,[radius*r,radius*r,radius*.35],materials.visor);
    }
    for (const {name,from,to,radius,tip,material="strut",mirror=true} of spec.probes ?? []) for (const s of mirror ? [1,-1] : [1])
        rod(mirror ? `${name} ${s}` : name,[from[0],s*from[1],from[2]],[to[0],s*to[1],to[2]],radius,materials[material],tip ?? radius);

    // Bent tubes: landing skids, tail skids and refueling probes. The points are [x, w, h].
    function tubes(list) {
        for (const {name,points,radius,mirror=true,material="strut"} of list ?? []) for (const s of mirror ? [1,-1] : [1]) {
            const path = new T.CatmullRomCurve3(points.map(([x,w,h]) => vec(x,s*w,h)),false,"catmullrom",.25);
            mesh(mirror ? `${name} ${s}` : name,new T.TubeGeometry(path,points.length*segments(p,8),radius*sz,segments(p,10)),materials[material]);
        }
    }
    tubes(spec.tubes);

    // -- Wings, tails and fins ------------------------------------------------
    const panels = {};
    for (const item of spec.panels) {
        // Camouflage is in the vertex colors, so its edges need more points than flat paint.
        const at = polyline(item.rows), upright = item.plane === "side", half = segments(p,item.columns ?? (patches.length ? 34 : 14),2);
        const camber = item.sharp ? c => 1-(2*c-1)**2 :
            c => (.2969*Math.sqrt(c)-.126*c-.3516*c*c+.2843*c**3-.1036*c**4)*10;
        const surface = (s,x,face,flank=1) => {
            const [,front,rear,offset,thick] = at(s), c = clamp((x-front)/(rear-front),0,1);
            const off = offset+face*thick/2*camber(c);
            return upright ? place(x,flank*off,s) : place(x,flank*s,off);
        };
        panels[item.name] = {surface,at,item,upright};
        const stations = spread(item.rows.map(r => r[0]),item.step ?? (patches.length ? Math.max(.17,(spec.span ?? 0)/80) : .5));
        for (const s of item.mirror ? [1,-1] : [1]) {
            const rings = stations.map(station => Array.from({length:half*2},(_,j) => {
                const [,front,rear] = at(station), c = (1+Math.cos(j/half*Math.PI))/2;
                return surface(station,front+c*(rear-front),j < half ? 1 : -1,s);
            }));
            const plate = skin(rings);
            if (item.under) {
                // Lighter or darker paint below: a factor on the paint color.
                weather(plate,false);
                const tones = plate.attributes.color.array;
                const tint = typeof item.under === "string" ? factor(item.under) : null;
                for (let i=0; i<rings.length; i++) for (let j=half; j<half*2; j++) for (let k=0; k<3; k++) {
                    const n = (i*half*2+j)*3+k;
                    tones[n] = tint ? tint[k] : tones[n]*item.under;
                }
            }
            mesh(item.mirror ? `${item.name} ${s}` : item.name,plate,materials[item.material ?? "wing"]);
        }
    }

    // -- Seams and markings ---------------------------------------------------
    // Each strip collects quads for one draw call. A strip follows the skin that
    // its projection returns, with the skin normal for shading.
    const strips = new Map();
    function strip(name,material) {
        if (!strips.has(name)) strips.set(name,{material,points:[],normals:[],index:[]});
        return strips.get(name);
    }
    // project(a,b) gives a point. The normal comes from two small steps on it.
    function touch(project,a,b,facing) {
        const e = .004, at = (u,v) => {const r = project(u,v); return r && new T.Vector3(...r);};
        const point = at(a,b), du = at(a+e,b) ?? at(a-e,b), dv = at(a,b+e) ?? at(a,b-e);
        if (!point || !du || !dv) return null;
        const normal = du.sub(point).cross(dv.sub(point)).normalize();
        if (!normal.lengthSq()) return null;
        return {point,normal:normal.dot(facing(point)) < 0 ? normal.negate() : normal};
    }
    function ribbon(sink,path,width,lift) {
        let joined = false;
        for (let i=0; i<path.length; i++) {
            const now = path[i], a = path[Math.max(0,i-1)], b = path[Math.min(path.length-1,i+1)];
            // After a gap the line starts again. It must not join the points before the gap.
            if (!now || !a || !b) {joined = false; continue;}
            const across = b.point.clone().sub(a.point).cross(now.normal).normalize().multiplyScalar(width/2);
            const start = sink.points.length/3, base = now.point.clone().addScaledVector(now.normal,lift);
            sink.points.push(...base.clone().add(across).toArray(),...base.sub(across).toArray());
            sink.normals.push(...now.normal.toArray(),...now.normal.toArray());
            // Points of a line are 7 cm apart. A larger step is a jump from one part to another.
            if (joined && now.point.distanceTo(path[i-1].point) < .3*sz) sink.index.push(start-2,start,start-1,start,start+1,start-1);
            joined = true;
        }
    }
    function trace(points,step=.07*grain) {
        const out = [points[0]];
        for (let i=1; i<points.length; i++) {
            const [a,b] = points[i-1], [c,d] = points[i], n = Math.max(1,Math.ceil(Math.hypot(c-a,d-b)/step));
            for (let j=1; j<=n; j++) out.push([lerp(a,c,j/n),lerp(b,d,j/n)]);
        }
        return out;
    }
    const sideways = s => () => new T.Vector3(s,0,0), vertical = f => () => new T.Vector3(0,f,0);
    // Where paint can go: "body" from the side, "top" and "belly" from above and below, or a panel by name.
    function canvas(on,s,face) {
        if (on === "body") return {project:(x,h) => {const w = outermost(x,h); return w > 0 ? place(x,s*w,h) : null;},facing:sideways(s)};
        if (on === "front") return {project:(w,h) => {const x = foremost(Math.abs(w),h); return x === null ? null : place(x,s*w,h);},facing:() => new T.Vector3(0,0,1)};
        if (on === "top" || on === "belly") {
            const f = on === "top" ? 1 : -1;
            return {project:(x,w) => {const h = highest(x,w,f); return Math.abs(h) < 90 ? place(x,s*w,h) : null;},facing:vertical(f)};
        }
        const panel = panels[on];
        if (!panel) throw new Error(`No surface with the name "${on}": use body, top, belly, front or a panel`);
        return {project:(x,w) => panel.surface(w,x,face,s),facing:panel.upright ? sideways(face*s) : vertical(face)};
    }
    const seams = strip("Panel lines",materials.seam);
    for (const line of spec.lines ?? []) {
        const upright = panels[line.on]?.upright, single = upright && !panels[line.on].item.mirror;
        const faces = line.on in panels ? line.faces ?? [1,-1] : [1];
        // A line with a color is a painted or taped band.
        const sink = line.color ? strip("Marking "+line.color,color(line.color)) : seams;
        for (const s of single || line.single ? [1] : [1,-1]) for (const face of faces) {
            const {project,facing} = canvas(line.on,s,face);
            for (const path of line.paths) ribbon(sink,trace(path).map(([a,b]) => touch(project,a,b,facing)),(line.width ?? .009)*sz,.005*sz);
        }
    }
    for (const [x,from=-90,to=90] of body.frames ?? []) for (const s of [1,-1]) {
        const project = (x,a) => {const [w,h] = around(x,degToRad(a)); return place(x,s*w,h);};
        const axis = new T.Vector3(...place(x,0,section(x).mid));
        ribbon(seams,trace([[x,from],[x,to]],5).map(([a,b]) => touch((u,v) => project(u,clamp(v,-90,90)),a,clamp(b,-89.9,89.9),v => v.clone().sub(axis))),.009*sz,.005*sz);
    }
    for (const {name,at:x,from=0,to=360} of spec.rings ?? []) for (const s of lofts[name].item.mirror ? [1,-1] : [1]) {
        const loft = lofts[name], center = new T.Vector3();
        for (let k=0; k<8; k++) center.add(new T.Vector3(...loft.point(x,k/8*tau,s)));
        center.divideScalar(8);
        ribbon(seams,trace([[x,from],[x,to]],8).map(([a,b]) => touch((u,v) => loft.point(u,degToRad(v),s),a,b,v => v.clone().sub(center))),.009*sz,.005*sz);
    }
    // Lay a flat shape on a skin. map turns shape coordinates into canvas coordinates.
    function patch(shape,sink,map,project,facing,lift,step=.16) {
        const g = new T.ShapeGeometry(shape), v = g.attributes.position, triangles = [];
        for (let i=0; i<g.index.count; i+=3) cut([0,1,2].map(k => map(v.getX(g.index.getX(i+k)),v.getY(g.index.getX(i+k)))),step,triangles);
        g.dispose();
        for (const triangle of triangles) {
            const hit = triangle.map(q => touch(project,q.x,q.y,facing));
            if (hit.some(q => !q)) continue;
            const normal = hit[1].point.clone().sub(hit[0].point).cross(hit[2].point.clone().sub(hit[0].point));
            const start = sink.points.length/3, order = normal.dot(hit[0].normal) < 0 ? [0,2,1] : [0,1,2];
            for (const q of hit) {
                sink.points.push(...q.point.addScaledVector(q.normal,lift).toArray());
                sink.normals.push(...q.normal.toArray());
            }
            sink.index.push(...order.map(n => start+n));
        }
    }
    for (const {on = "body",points,single,material = "window",lift = .012} of spec.windows ?? []) for (const s of single ? [single] : [1,-1]) {
        const center = panels[on]?.upright && !panels[on].item.mirror;
        const {project,facing} = center ? canvas(on,1,s) : canvas(on,s), sink = strip(material === "window" ? "Cabin window glazing" : "Panel "+material,materials[material]);
        patch(new T.Shape(points.map(v => new T.Vector2(...v))),sink,(u,v) => new T.Vector2(u,v),project,facing,lift*sz,Math.max(.09,spec.length/(material === "window" ? 300 : 130)));
    }
    function decal(item) {
        const [x0,b0] = item.at, size = item.size ?? 1, flat = !["body"].includes(item.on) && !panels[item.on]?.upright;
        const fin = panels[item.on]?.upright && !panels[item.on].item.mirror, shapes = flatten(item.shapes);
        for (const s of item.sides ?? [1,-1]) for (const face of flat && item.on in panels ? item.faces ?? [1] : [1]) {
            const sheet = fin ? canvas(item.on,1,s) : canvas(item.on,s,face), turn = degToRad(item.turn ?? 0);
            const under = item.on === "belly" || flat && face < 0;
            const project = (u,v) => {
                [u,v] = [u*Math.cos(turn)-v*Math.sin(turn),u*Math.sin(turn)+v*Math.cos(turn)];
                // Text reads correctly from outside. A flag keeps its hoist forward on both sides.
                if (flat) return sheet.project(x0-v,b0+(under ? 1 : -1)*s*u);
                return sheet.project(x0+(item.hoist ? 1 : s)*u,b0+v);
            };
            const facing = sheet.facing;
            for (const [layer,[hex,kind,...args]] of item.shapes.entries()) {
                const sink = strip("Marking "+hex,color(hex)), lift = .01*sz;
                if (kind === "text" || kind === "line") {
                    const squeeze = kind === "text" ? args[2] ?? 1 : 1;
                    const paths = kind === "text" ? airlineLettering(args[0],0,0,1,1,1) : [args[1]];
                    for (const path of paths) ribbon(sink,trace(path.map(([u,v]) => [u*size*squeeze,v*size]),.05).map(([a,b]) => touch(project,a,b,facing)),args[kind === "text" ? 1 : 0]*size*sz,lift);
                    continue;
                }
                patch(shapes[layer],sink,(u,v) => new T.Vector2(u*size,v*size),project,facing,lift);
            }
        }
    }
    for (const item of spec.stencils ?? []) decal(item);
    if (p.nationalMarkings !== false && p.brandLivery !== "sitrec") for (const item of spec.markings ?? []) decal(item);
    for (const [name,{material,points,normals,index}] of strips) if (index.length) {
        const g = new T.BufferGeometry();
        g.setAttribute("position",new T.Float32BufferAttribute(points,3));
        g.setAttribute("normal",new T.Float32BufferAttribute(normals,3));
        g.setIndex(index);
        material.side = T.DoubleSide;
        mesh(name,g,material);
    }

    // -- Cockpit --------------------------------------------------------------
    canopies.forEach((canopy,index) => {
        const {glazing,start:canopyStart,end:canopyEnd} = canopy, part = index ? ` ${index+1}` : "";
        const dome = (x,a,lift=0) => {
            const [,w,sill,top,e] = glazing(x);
            return [(w+lift)*bend(Math.cos(a),e),sill+(top-sill+lift)*bend(Math.sin(a),e)];
        };
        const sheet = (name,rows,material) => {
            const columns = rows[0].length, index = [];
            for (let i=0; i<rows.length-1; i++) for (let j=0; j<columns-1; j++) {
                const a = i*columns+j, b = a+columns;
                index.push(a,b,a+1,a+1,b,b+1);
            }
            const g = new T.BufferGeometry();
            g.setAttribute("position",new T.Float32BufferAttribute(rows.flat(2),3));
            g.setIndex(index);
            outward(g).computeVertexNormals();
            return mesh(name,g,material);
        };
        const xs = spread(canopy.rings.map(r => r[0]),.09), n = segments(p,28);
        const arch = (x,lift) => Array.from({length:n+1},(_,j) => {
            const [w,h] = dome(x,Math.PI*j/n,lift);
            return place(x,w,h);
        });
        const {floor, seats = [], coaming, deck} = canopy;
        sheet("Cockpit tub"+part,xs.map(x => {
            const [,w,sill] = glazing(x), foot = Math.min(sill-.02,floor);
            return [[w,sill],[w*.96,foot],[0,foot],[-w*.96,foot],[-w,sill]].map(([a,h]) => place(x,a,h));
        }),materials.dark);
        const rear = arch(canopyEnd-.02,-.012);
        sheet("Cockpit rear bulkhead"+part,[rear,rear.map(v => [v[0],floor*sz,v[2]])],materials.dark);
        const cover = (name,rings,material) => {
            const f = curve(rings);
            mesh(name,skin(spread(rings.map(r => r[0]),.1).map(x => {
                const [,w,bottom,top,e] = f(x);
                return Array.from({length:20},(_,j) => {
                    const a = j/20*tau;
                    return place(x,w*bend(Math.cos(a),e),(bottom+top)/2+(top-bottom)/2*bend(Math.sin(a),e));
                });
            })),material);
        };
        if (coaming) cover("Instrument coaming"+part,coaming,materials.dark);
        if (deck) cover("Rear cockpit deck"+part,deck,materials.dark);
        seats.forEach(([x,h,crew=true],i) => {
            const tag = seats.length > 1 ? ` ${i+1}` : part, lean = degToRad(-17);
            box("Ejection seat back"+tag,x+.13,0,h+.36,[.42,.86,.13],materials.seat,lean);
            box("Ejection seat headrest"+tag,x+.24,0,h+.80,[.3,.24,.16],materials.dark,lean);
            box("Ejection seat pan"+tag,x-.16,0,h-.02,[.42,.14,.46],materials.seat);
            if (!crew) return;
            ball("Pilot torso"+tag,x-.02,0,h+.31,[.205,.30,.15],materials.suit);
            for (const s of [1,-1]) {
                rod(`Pilot upper arm${tag} ${s}`,[x-.01,s*.19,h+.45],[x-.09,s*.25,h+.2],.055,materials.suit);
                rod(`Pilot forearm${tag} ${s}`,[x-.09,s*.25,h+.2],[x-.36,s*.2,h+.2],.045,materials.suit);
                rod(`Pilot leg${tag} ${s}`,[x-.08,s*.1,h+.08],[x-.5,s*.12,h+.12],.075,materials.suit);
            }
            ball("Pilot helmet"+tag,x,0,h+.72,[.125,.148,.145],materials.helmet);
            ball("Pilot visor"+tag,x-.045,0,h+.725,[.108,.075,.115],materials.visor);
            box("Pilot mask"+tag,x-.125,0,h+.645,[.085,.085,.08],materials.dark);
        });
        if (canopy.hud) {
            const [x,h] = canopy.hud;
            box("Head-up display combiner glazing",x,0,h+.1,[.17,.2,.012],materials.glass,degToRad(-32));
            box("Head-up display base",x-.03,0,h,[.16,.06,.16],materials.dark);
        }
        const glass = sheet("Canopy glazing"+part,xs.map(x => arch(x,0)),materials.glass);
        glass.renderOrder = 2;
        const frames = {points:[],normals:[],index:[]};
        const hoop = (base,top,width) => {
            const path = Array.from({length:n+1},(_,j) => {
                const a = clamp(Math.PI*j/n,.0001,Math.PI-.0001);
                return touch((u,v) => {
                    const x = u+lerp(base,top,Math.sin(clamp(v,0,Math.PI)));
                    const [w,h] = dome(x,clamp(v,0,Math.PI));
                    return place(x,w,h);
                },0,a,v => v.clone().sub(new T.Vector3(0,floor*sz,v.z)));
            });
            ribbon(frames,path,width*sz,.007*sz);
        };
        for (const {base,top,width} of canopy.bows ?? []) hoop(base,top,width);
        for (const s of [1,-1]) ribbon(frames,trace([[canopyStart+.02,0],[canopyEnd-.01,0]]).map(([x]) => touch((u,v) => {
            const [w,h] = dome(u,Math.max(0,v)*.6+.05);
            return place(u,s*w,h);
        },x,0,() => new T.Vector3(s,.4,0))),(canopy.railWidth ?? .05)*sz,.007*sz);
        // Lengthwise frames of a cockpit with flat panes: [degrees up from the sill, width].
        for (const [degrees,width] of canopy.beams ?? []) for (const s of degrees === 90 ? [1] : [1,-1])
            ribbon(frames,trace([[canopyStart+.02,degrees],[canopyEnd-.01,degrees]],.1).map(([x,a]) => touch((u,v) => {
                const [w,h] = dome(clamp(u,canopyStart,canopyEnd),degToRad(v*10));
                return place(u,s*w,h);
            },x,a/10,() => new T.Vector3(s*.4,1,0))),width*sz,.007*sz);
        const g = new T.BufferGeometry();
        g.setAttribute("position",new T.Float32BufferAttribute(frames.points,3));
        g.setAttribute("normal",new T.Float32BufferAttribute(frames.normals,3));
        g.setIndex(frames.index);
        const trim = materials.body.clone();
        Object.assign(trim,{name:"Canopy frame paint",side:T.DoubleSide});
        mesh("Canopy frame"+part,g,trim);
    });

    // -- Exhausts -------------------------------------------------------------
    const thermalAnchors = [];
    (spec.nozzles ?? []).flatMap(item => item.mirror ? [item,{...item,w:-item.w}] : [item]).forEach((item,engineIndex) => {
        const {w = 0,h,rings,inner,petals = 16} = item, at = curve(rings), columns = petals*6;
        const start = rings[0][0], end = rings.at(-1)[0], tone = new T.Color(p.engineColor);
        const xs = spread(rings.map(r => r[0]),.08*grain), colors = [];
        const outer = xs.map(x => Array.from({length:columns},(_,j) => {
            const gap = Math.abs(Math.cos(Math.PI*j/6))**10, t = (x-start)/(end-start), r = at(x)[1]-.02*gap*Math.min(1,t*4);
            const shade = (1-.62*gap)*lerp(1.15,.8,t), warm = 1+.12*(1-t);
            colors.push([tone.r*shade*warm,tone.g*shade,tone.b*shade*(2-warm)]);
            const a = j/columns*tau;
            return place(x,w+r*Math.cos(a),h+r*Math.sin(a));
        }));
        mesh("Integrated exhaust petals "+(engineIndex+1),skin(outer,{caps:[false,false],colors}),materials.petals);
        const throat = curve([...inner].reverse()), bore = spread([...inner].reverse().map(r => r[0]),.12*grain), tones = [];
        const walls = [...bore].reverse().map(x => Array.from({length:columns},(_,j) => {
            const a = j/columns*tau, gap = Math.abs(Math.cos(Math.PI*j/6))**10, r = throat(x)[1]-.008*gap;
            const n = lerp(.002,.03,clamp((x-inner.at(-1)[0])/(end-inner.at(-1)[0]),0,1)**2)*(1-.5*gap);
            tones.push([n*1.1,n,n*.92]);
            return place(x,w+r*Math.cos(a),h+r*Math.sin(a));
        }));
        // The lip joins both walls.
        mesh("Exhaust rim "+(engineIndex+1),skin([outer.at(-1),walls[0]],{caps:[false,false],colors:Array(columns*2).fill([.09,.085,.08])}),materials.petals);
        const lining = skin(walls,{caps:[false,false],colors:tones}), flip = lining.index.array;
        for (let i=0; i<flip.length; i+=3) [flip[i],flip[i+1]] = [flip[i+1],flip[i]];
        lining.computeVertexNormals();
        mesh("Integrated exhaust lining "+(engineIndex+1),lining,materials.duct);
        const [deep,radius] = inner.at(-1);
        const cavity = mesh("Exhaust opening "+(engineIndex+1),new T.CircleGeometry(radius*sz,segments(p,32)),paint("Exhaust interior","#0c0b0a",{roughness:1,metalness:0}));
        cavity.position.set(...place(deep,w,h));
        cavity.rotation.y = Math.PI;
        for (const share of [.38,.72]) {
            const ring = mesh("Integrated exhaust flame holder",new T.TorusGeometry(radius*share*sz,.014*sz,6,segments(p,32)),materials.strut);
            ring.position.set(...place(deep+.1,w,h));
        }
        const opening = inner[0][1]*sz;
        root.getObjectByName("Integrated exhaust petals "+(engineIndex+1)).userData.thermalEngineIndex = engineIndex;
        cavity.userData.thermalEngineIndex = engineIndex;
        thermalAnchors.push({parent:root,position:place(end,w,h),axis:[0,0,-1],radius:opening,engineIndex,cavity});
    });

    // Engine outlets that are not round jet nozzles, for the infrared view and heat haze.
    for (const {at,axis,radius,mirror,tilts} of spec.outlets ?? []) for (const s of mirror ? [1,-1] : [1])
        thermalAnchors.push(addThermalOutlet(tilts ? tiltPod(s) : root,{position:place(at[0],s*at[1],at[2]).map((v,k) => tilts ? v-tiltPod(s).position.getComponent(k) : v),
            axis:[s*axis[1],axis[2],-axis[0]],radius:radius*sz,engineIndex:thermalAnchors.length}));

    // -- Ducted tail rotors ---------------------------------------------------
    // The fin is a plate with a real hole: outline = its corners from the side [x, h], hole = [x, h, radius], width = its thickness at the duct.
    for (const {name,w=0,width,outline:corners,hole:[holeX,holeH,radius],round:bevel=.08,stators=8,hub=.28} of spec.ducts ?? []) {
        // The plate is one ring around the hole, so it needs no triangulation of an outline with a hole. Every ray from the center meets the outline one time.
        const edge = Math.min(bevel,width*.45)*sz, half = width/2*sz, bore = radius*sz, cross = (a,b) => a.x*b.y-a.y*b.x;
        const rim = new T.CatmullRomCurve3(corners.map(([x,h]) => new T.Vector3((holeX-x)*sz,(h-holeH)*sz,0)),true,"catmullrom",.12).getPoints(corners.length*8).slice(0,-1)
            .map(v => ({x:v.x,y:v.y,a:Math.atan2(v.y,v.x)})).sort((a,b) => a.a-b.a);
        const sweep = segments(p,48), angles = [...rim.map(v => v.a),...Array.from({length:sweep},(_,i) => (i+.5)/sweep*tau-Math.PI)].sort((a,b) => a-b).filter((a,i,list) => !i || a-list[i-1] > 1e-3);
        const reach = a => {
            const next = rim.findIndex(v => v.a >= a), to = rim[next < 0 ? 0 : next], from = rim[(next < 0 ? 0 : next)-1] ?? rim.at(-1);
            return a === to.a ? Math.hypot(to.x,to.y) : cross(from,to)/cross({x:Math.cos(a),y:Math.sin(a)},{x:to.x-from.x,y:to.y-from.y});
        };
        const quarter = Array.from({length:5},(_,i) => [Math.sin(i/8*Math.PI),Math.cos(i/8*Math.PI)]);
        const rings = angles.map(a => {
            const d = reach(a), side = [...quarter.map(([q,c]) => [bore+edge-edge*c,half-edge+edge*q]),...quarter.map(([q,c]) => [d-edge+edge*q,half-edge+edge*c])];
            return [...side,...side.map(([r,t]) => [r,-t]).reverse()].map(([r,t]) => [w*sx+t,holeH*sz+Math.sin(a)*r,(middle-holeX)*sz+Math.cos(a)*r]);
        });
        const plate = new T.BufferGeometry(), wide = rings[0].length;
        plate.setAttribute("position",new T.Float32BufferAttribute(rings.flat(2),3));
        plate.setIndex(rings.flatMap((_,i) => Array.from({length:wide},(_,j) => {
            const next = (i+1)%rings.length*wide, k = (j+1)%wide;
            return [i*wide+j,next+j,i*wide+k,i*wide+k,next+j,next+k];
        }).flat()));
        outward(plate).computeVertexNormals();
        mesh(name,plate,materials.body);
        // The motor in the middle, and the arms that hold it.
        const motor = mesh(`${name} motor`,new T.CylinderGeometry(radius*hub*sz,radius*hub*.8*sz,width*.5*sz,segments(p,24)),materials.body);
        motor.rotation.z = Math.PI/2; motor.position.set((w-width*.18)*sx,holeH*sz,(middle-holeX)*sz);
        for (let i=0; i<stators; i++) {
            const arm = mesh(`${name} stator ${i+1}`,new T.BoxGeometry(width*.16*sx,radius*1.02*sz,.035*sz),materials.body), turn = (i+.5)/stators*tau;
            arm.position.set((w-width*.24)*sx,holeH*sz+Math.cos(turn)*radius*.5*sz,(middle-holeX)*sz+Math.sin(turn)*radius*.5*sz); arm.rotation.x = turn;
        }
    }

    // -- Rotors and propellers ------------------------------------------------
    // The mount leans with the mast. Its child turns, so the motion code needs one axis only.
    const propellers = [], reach = spec.rotors ? p.rotorDiameter/spec.rotors[0].diameter : 1;
    // A propeller is a small rotor that faces forward.
    const turning = [...(spec.rotors ?? []).flatMap((item,i) => (item.mirror ? [1,-1] : [1]).map(s =>
        ({...item,scale:i === 0 || item.main ? reach : sz,at:[item.at[0],s*item.at[1],item.at[2]],direction:s*(item.direction ?? 1),pod:item.tilts && s}))),
        ...(spec.propellers ?? []).flatMap(item => (item.mirror ? [1,-1] : [1]).map(s =>
            ({pitch:28,twist:-45,thickness:.07,...item,scale:sz,axis:[-1,0,0],at:[item.at[0],s*item.at[1],item.at[2]]})))];
    for (const item of turning) {
        const {name,at,axis = [0,0,1],diameter,blades,rows,direction = 1,turn = 0,cone = 0,pitch = 8,twist = -10,thickness = .1,hub,mast,spinner:nose} = item;
        const big = item.scale, radius = diameter/2*big, up = new T.Vector3(axis[1],axis[2],-axis[0]).normalize();
        const mount = new T.Group(), spinner = new T.Group();
        mount.name = name+" mount"; mount.position.set(...place(...at));
        mount.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),up);
        spinner.name = name;
        Object.assign(spinner.userData,{spinAxis:"y",spinDirection:direction});
        if (item.pod) {const pod = tiltPod(item.pod); pod.add(mount); mount.position.sub(pod.position);} else root.add(mount);
        mount.add(spinner); propellers.push(spinner);
        const at2 = polyline(rows), stations = spread(rows.map(r => r[0]),.1);
        const blade = skin(stations.map(share => {
            const [,lead,trail] = at2(share), lean = degToRad(pitch+twist*(share-.75)), r = share*radius;
            return Array.from({length:12},(_,j) => {
                const c = (1+Math.cos(j/6*Math.PI))/2, run = lerp(lead,trail,c)*big;
                const half = (j < 6 ? 1 : -1)*thickness*(lead-trail)*big*(.2969*Math.sqrt(c)-.126*c-.3516*c*c+.2843*c**3-.1036*c**4)*5;
                return [r,cone*r+run*Math.sin(lean)+half,-direction*run*Math.cos(lean)];
            });
        }));
        const spoke = (label,from,to,wide,high,rise,parent) => {
            const node = mesh(label,new T.BoxGeometry((to-from)*radius,high*big,wide*big),materials.hub,parent);
            node.position.set((from+to)/2*radius,rise*big,0);
        };
        for (let k=0; k<blades; k++) {
            const arm = new T.Group();
            arm.name = `Rotor arm group ${k+1}`; arm.rotation.y = degToRad(turn+(item.angles?.[k] ?? k*360/blades));
            spinner.add(arm);
            mesh("Rotor blade",blade,materials.blade,arm);
            spoke("Rotor cuff",0,rows[0][0]+.02,hub.cuff,hub.cuff*.7,0,arm);
            if (hub.weights) {
                spoke("Rotor vibration absorber",0,hub.weights/(diameter/2),.16,.05,hub.height*.75,arm);
                const weight = mesh("Rotor vibration weight",new T.CylinderGeometry(.13*big,.13*big,.1*big,segments(p,14)),materials.hub,arm);
                weight.position.set(hub.weights*big,hub.height*.75*big,0);
            }
            if (mast) {
                const link = mesh("Rotor pitch link",new T.CylinderGeometry(.025*big,.025*big,mast.length*.55*sz,segments(p,8)),materials.hub,arm);
                link.position.set(hub.radius*1.15*big,-mast.length*.3*sz,.12*big);
            }
        }
        mesh("Rotor hub",new T.CylinderGeometry(hub.radius*big,hub.radius*big,hub.height*big,segments(p,24)),materials.hub,spinner);
        if (nose) {
            // Rows of [distance ahead of the blades, radius], from the back plate to the tip.
            const cone = curve(nose), profile = spread(nose.map(r => r[0]),.05).map(y => new T.Vector2(Math.max(.001,cone(y)[1])*big,y*big));
            mesh("Propeller spinner",new T.LatheGeometry(profile,segments(p,28)),materials[item.nosePaint ?? "body"],spinner);
        }
        if (mast) {
            const shaft = mesh("Rotor mast",new T.CylinderGeometry(mast.radius*sz,mast.radius*1.15*sz,mast.length*sz,segments(p,20)),materials.hub,mount);
            shaft.position.y = -mast.length/2*sz;
            const plate = mesh("Rotor mast swashplate",new T.CylinderGeometry(hub.radius*1.25*big,hub.radius*1.25*big,.09*big,segments(p,24)),materials.hub,mount);
            plate.position.y = -mast.length*.6*sz;
        }
    }

    // -- Stores and gear ------------------------------------------------------
    function missile({name,x,w,h,length,radius,fins}) {
        const rings = [[0,.004],[.05,.024],[.14,radius],[length-.02,radius],[length,radius*.8]], at = curve(rings);
        for (const s of [1,-1]) {
            const rows = spread(rings.map(r => r[0]),.4).map(d => Array.from({length:16},(_,j) => {
                const a = j/16*tau, r = at(d)[1];
                return place(x+d,s*w+r*Math.cos(a),h+r*Math.sin(a));
            }));
            mesh(`${name} ${s}`,skin(rows),materials.missile);
            for (const [front,rootChord,tipChord,reach] of fins) for (let k=0; k<4; k++) {
                const a = Math.PI/4+k*Math.PI/2, c = Math.cos(a), q = Math.sin(a), t = .004;
                const rings = [[radius*.8,front,rootChord],[reach,front+rootChord-tipChord,tipChord]].map(([r,f,chord]) =>
                    [[f,0],[f+chord*.3,t],[f+chord,t*.4],[f+chord,-t*.4],[f+chord*.3,-t]].map(([d,o]) => place(x+d,s*w+r*c-o*q,h+r*q+o*c)));
                mesh(`${name} fin ${s}`,skin(rings),materials.missile);
            }
        }
    }
    if (p.tipMissiles && spec.tipMissile) missile(spec.tipMissile);
    const {gear} = spec;
    let lamps;
    if (p.gear && gear) {
        for (const leg of gear.legs) for (const s of leg.mirror ? [1,-1] : [1]) {
            const name = leg.mirror ? `${s > 0 ? "Port" : "Starboard"} ${leg.name}` : leg.name, flank = ([x,w,h]) => [x,s*w,h];
            const {top,knee,axle,radius,width,strut = .055} = leg;
            rod(name+" sleeve",flank(top),flank(knee),strut*1.35,materials.strut);
            rod(name+" leg",flank(knee),flank([axle[0],leg.stub ?? axle[1],axle[2]]),strut*.85,materials.strut);
            if (leg.stub !== undefined) rod(name+" axle",flank([axle[0],leg.stub,axle[2]]),flank(axle),strut*.7,materials.strut);
            for (const [from,to] of leg.braces ?? []) rod(name+" brace",flank(from),flank(to),strut*.6,materials.strut);
            buildWheel(p,mesh,name,...place(axle[0],s*axle[1],axle[2]),radius*sz,width*sz,materials.rubber,materials.strut);
            for (const door of leg.doors ?? []) {
                const [a,b,c,d] = door.map(v => place(...flank(v))), t = .012;
                const inner = [a,b,c,d].map(v => [v[0]-t*s,v[1],v[2]]);
                mesh(name+" door",skin([[a,b,c,d],inner]),materials.body);
            }
        }
        tubes(gear.tubes);
        const front = gear.legs.at(-1);
        if (front) lamps = [front.knee[0]-.09,0,front.knee[2]];
    }

    // -- Lamps, livery and sizes ----------------------------------------------
    const {lights, brand} = spec, lamp = v => place(...v);
    if (p.navLights) for (const s of [1,-1]) {
        const [x,w,h] = lights.wing;
        ball(`Navigation lens ${s}`,x,s*w,h,[.02,.025,.07],paint(s > 0 ? "Port lens" : "Starboard lens",s > 0 ? "#b3201c" : "#1f9a57",{roughness:.2})).userData.onSkin = Boolean(spec.rotors);
    }
    const mirrored = ([x,w,h]) => [lamp([x,w,h]),lamp([x,-w,h])];
    // The side lamps of a helicopter are on the hull. Their lights stay at the lens, because Sitrec draws the glow there.
    const [wingX,wingW,wingH] = lights.wing, away = spec.rotors ? .04 : 0;
    const [leftWing,rightWing] = mirrored([wingX,wingW+away,wingH]), [leftLanding,rightLanding] = mirrored(lights.landing);
    const [leftLens,rightLens] = mirrored([wingX,wingW+.02,wingH]);
    const lightAnchors = {leftWing,rightWing,leftLanding,rightLanding,cabinLeft:leftWing,cabinRight:rightWing,wingLamps:away ? {1:leftLens,[-1]:rightLens} : {},tipLandings:{},wingAft:{},
        tail:lamp(lights.tail),upper:lamp(lights.upper),lower:lamp(lights.lower),nose:lamp(lights.nose),
        gear:lamp(lamps ?? lights.nose)};
    const branding = {sides:[1,-1],
        word:(u,v,scale,s) => {
            const [x,w,unit] = brand.word;
            return new T.Vector3(...panels[brand.on].surface(clamp(w-s*(u-2.75)*unit*scale,brand.limits[0],brand.limits[1]),x-(v-.5)*unit*1.35*scale,1,s)).add(new T.Vector3(0,.012*sz,0)).toArray();
        },
        globe:(u,v,scale,s) => {
            const [x,w,radius] = brand.globe;
            return new T.Vector3(...panels[brand.on].surface(w-s*u*radius*scale,x-v*radius*scale,1,s)).add(new T.Vector3(0,.012*sz,0)).toArray();
        }};
    root.updateMatrixWorld(true);
    const bounds = visibleVehicleBounds(root), size = bounds.getSize(new T.Vector3());
    let triangles = 0;
    root.traverse(o => {if (o.isMesh) triangles += o.geometry.index.count/3;});
    const area = (spec.area ?? 0)*sx*sz;
    return {root,propellers,bounds,thermalAnchors,lightAnchors,branding,
        brandSurface:(u,level,s) => {
            const x = clamp(u,.02,.98)*spec.length, {mid} = section(x);
            return place(x,s*Math.max(.05,outermost(x,mid+level/sz)),mid+level/sz);
        },
        stats:{triangles,size,wingspan:p.span,area,aspectRatio:area && p.span**2/area}};
}
