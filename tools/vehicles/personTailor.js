// Cloth for the Person. Every garment starts as the close-fitting suit of the measured body, so it fits any body.
// Each layer has the same vertices, which makes it simple to keep one layer outside another.
import {Color, MathUtils, Vector3} from "three";
import {edgeLoops, join, neighbors, normalsOf, relax, subdivision} from "./personMesh.js";

const {clamp, lerp, smoothstep} = MathUtils;
const TAU = Math.PI*2;

// Smooth noise from -1 to 1, repeatable for each place.
const hash = (x,y,z) => {let n = Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(z,1274126177); n = Math.imul(n^n>>>13,1274126177); return ((n^n>>>16)>>>0)/2147483648-1;};
export function noise(x, y, z=0) {
    const a=Math.floor(x), b=Math.floor(y), c=Math.floor(z), ease = t => t*t*(3-2*t), u=ease(x-a), v=ease(y-b), w=ease(z-c);
    const row = (j,k) => lerp(hash(a,b+j,c+k),hash(a+1,b+j,c+k),u);
    return lerp(lerp(row(0,0),row(1,0),v),lerp(row(0,1),row(1,1),v),w);
}
// Folds: round ridges with narrow valleys, from 0 to 1.
const fold = t => 1-Math.abs(Math.sin(t*Math.PI))**.8;

/** Where a point is along a limb: 0 at the first joint, 1 at the second and 2 at the third, with the nearest point of the bone. */
export function alongLimb(x, y, z, [a,b,c]) {
    const part = (p,q,low,high) => {
        const dx=q.x-p.x, dy=q.y-p.y, dz=q.z-p.z, t = clamp(((x-p.x)*dx+(y-p.y)*dy+(z-p.z)*dz)/(dx*dx+dy*dy+dz*dz),low,high);
        const ax=p.x+dx*t, ay=p.y+dy*t, az=p.z+dz*t;
        return [t,ax,ay,az,Math.sqrt((x-ax)**2+(y-ay)**2+(z-az)**2)];
    };
    const first = part(a,b,-.6,1), second = part(b,c,0,1.6);
    if (first[4] <= second[4]) return first;
    second[0] += 1;
    return second;
}
// A smooth value from a short table of [place, value].
const table = rows => t => {
    let i = 0;
    while (i<rows.length-2 && t>rows[i+1][0]) i++;
    return lerp(rows[i][1],rows[i+1][1],smoothstep(t,rows[i][0],rows[i+1][0]));
};

let pattern;
/** Measures the body for clothes. All garments of one person come from the object that this returns. */
export function measureBody(shape, rig, quality=3) {
    const {suit} = shape.parts, levels = quality<3 ? 1 : 2;
    if (pattern?.levels !== levels) pattern = {levels, rough:neighbors(suit.quads,suit.count),
        fine:subdivision(suit.quads,suit.count,suit.skinIndex,suit.skinWeight,levels)};
    const {rough,fine} = pattern, {count,skinIndex,skinWeight,index} = fine, {firstSide,sides} = shape, hipBone = shape.bones.indexOf("hip"), collar = firstSide;
    const skin = fine.apply(suit.position), skinNormal = normalsOf(skin,index), at = (name,side) => rig.point(name,side);
    const limbs = Object.fromEntries([-1,1].map(side => [side,{arm:["shoulder","elbow","wrist"].map(n=>at(n,side)),leg:["hip","knee","ankle"].map(n=>at(n,side))}]));
    const fields = Object.fromEntries(["arm","leg","armAt","legAt","side"].map(key=>[key,new Float32Array(count)]));
    const axis = new Float32Array(count*3);
    let crotch = Infinity;
    for (let i=0;i<count;i++) {
        const x=skin[i*3], y=skin[i*3+1], z=skin[i*3+2], side = x<0 ? -1 : 1;
        for (let k=0;k<4;k++) {
            const b = skinIndex[i*4+k], w = skinWeight[i*4+k];
            if (b<firstSide) continue;
            const own = b<firstSide+sides ? b : b-sides;
            if (own>=hipBone) fields.leg[i] += w; else if (own!==collar) fields.arm[i] += w;
        }
        fields.side[i] = side;
        const isArm = fields.arm[i]>fields.leg[i], spot = alongLimb(x,y,z,limbs[side][isArm ? "arm" : "leg"]);
        fields.armAt[i] = isArm ? spot[0] : -1;
        fields.legAt[i] = isArm ? -1 : spot[0];
        axis.set(spot.slice(1,4),i*3);
        if (Math.abs(x)<.004) crotch = Math.min(crotch,y);
    }
    // Thighs that touch have no gap to find, so do not look lower than a hand's breadth below the hip joints.
    const size = shape.scale*at("neck").y/1.55;
    crotch = Math.max(crotch,at("hip").y-.115*size);
    return {shape,rig,suit,rough,fine,count,index,skin,skinNormal,limbs,axis,crotch,...fields,s:size};
}

/** The size around the trunk at each height, after cloth hangs over it: bust, belly and seat carry it, and hollows are bridged. */
function hang(m, under, {drop=.12, fill=.85}) {
    const bins=72, step=.012, low=m.crotch-.02, high=m.rig.point("shoulder").y-.02, rows=Math.ceil((high-low)/step)+1;
    const R = Array.from({length:rows},()=>new Float32Array(bins)), front = new Float32Array(rows).fill(-9), back = new Float32Array(rows).fill(9);
    const each = visit => {
        for (let i=0;i<m.count;i++) {
            const y = under[i*3+1], row = Math.round((y-low)/step);
            if (row>=0 && row<rows && m.arm[i]<.35) visit(i,row,under[i*3],under[i*3+2]);
        }
    };
    each((i,row,x,z)=>{if (Math.abs(x)<.08) {front[row]=Math.max(front[row],z); back[row]=Math.min(back[row],z);}});
    const center = Float32Array.from(front,(f,row)=>f>-9 && back[row]<9 ? (f+back[row])/2 : 0);
    for (let k=0;k<3;k++) for (let row=1;row<rows-1;row++) center[row] = (center[row-1]+2*center[row]+center[row+1])/4;
    each((i,row,x,z)=>{
        const dz = z-center[row], bin = ((Math.round(Math.atan2(x,dz)/TAU*bins)%bins)+bins)%bins;
        R[row][bin] = Math.max(R[row][bin],Math.hypot(x,dz));
    });
    for (let row=0;row<rows;row++) {
        const known = [...R[row].keys()].filter(bin=>R[row][bin]>0);
        if (known.length<6) {if (row) R[row].set(R[row-1]); continue;}
        known.forEach((a,k)=>{
            const b = known[(k+1)%known.length], gap = (b-a+bins)%bins;
            for (let n=1;n<gap;n++) R[row][(a+n)%bins] = lerp(R[row][a],R[row][b],n/gap);
        });
        // Cloth does not follow a hollow. The outer hull of the section, from its farthest point each way.
        const reach = Float32Array.from({length:bins},(_,f)=>Math.max(...known.map(b=>R[row][b]*Math.cos((f-b)*TAU/bins))));
        const hull = Float32Array.from({length:bins},(_,b)=>{
            let least = Infinity;
            for (let d=-15;d<=15;d++) least = Math.min(least,reach[(b+d+bins)%bins]/Math.cos(d*TAU/bins));
            return least;
        });
        for (let bin=0;bin<bins;bin++) R[row][bin] = lerp(R[row][bin],Math.max(R[row][bin],hull[bin]),fill);
    }
    for (let row=rows-2;row>=0;row--) for (let bin=0;bin<bins;bin++) R[row][bin] = Math.max(R[row][bin],R[row+1][bin]-drop*step);
    for (let k=0;k<2;k++) for (let row=0;row<rows;row++) {
        const a=R[Math.max(0,row-1)], b=R[Math.min(rows-1,row+1)], c=Float32Array.from(R[row]);
        for (let bin=0;bin<bins;bin++) R[row][bin] = (a[bin]+b[bin]+c[(bin+1)%bins]+c[(bin+bins-1)%bins]+2*c[bin])/6;
    }
    const sample = (angle,y) => {
        const f = clamp((y-low)/step,0,rows-1.001), row=Math.floor(f), g=((angle/TAU*bins)%bins+bins)%bins, bin=Math.floor(g)%bins, next=(bin+1)%bins, u=g-Math.floor(g);
        return lerp(lerp(R[row][bin],R[row][next],u),lerp(R[row+1][bin],R[row+1][next],u),f-row);
    };
    const middle = y => {const f = clamp((y-low)/step,0,rows-1.001), row=Math.floor(f); return lerp(center[row],center[row+1],f-row);};
    return {sample,middle,low,high};
}

/**
 * A layer of cloth over the body or over another layer. `cloth` has the looseness on the trunk (ease), the width of the sleeve and
 * the leg at places along them, how far to smooth out the body, and the size of the folds.
 */
export function drape(m, cloth, under=m.skin) {
    const {count,index,s,fine} = m, {ease=.01, gap=.004, sleeve, leg, soften=3, folds=1, hem, gather=0, quilt=0} = cloth;
    const soft = fine.apply(relax(m.suit.position,m.rough,soften)), softNormal = normalsOf(soft,index), out = new Float32Array(count*3);
    const body = cloth.trunk === false ? null : hang(m,under,cloth), top = m.rig.point("shoulder").y;
    const arms = sleeve && table(sleeve), legs = leg && table(leg);
    for (let i=0;i<count;i++) {
        const v=i*3, bare = m.arm[i]>.02 || m.leg[i]>.02 ? Math.max(m.arm[i],m.leg[i]) : 0;
        let x=soft[v]+softNormal[v]*(ease*.6+gap), y=soft[v+1]+softNormal[v+1]*(ease*.35+gap), z=soft[v+2]+softNormal[v+2]*(ease*.6+gap);
        const tube = m.arm[i]>m.leg[i] ? arms : legs, place = m.arm[i]>m.leg[i] ? m.armAt[i] : m.legAt[i];
        if (tube && bare) {
            const ax=m.axis[v], ay=m.axis[v+1], az=m.axis[v+2], r = Math.sqrt((x-ax)**2+(y-ay)**2+(z-az)**2)||1;
            const own = Math.sqrt((m.skin[v]-ax)**2+(m.skin[v+1]-ay)**2+(m.skin[v+2]-az)**2);
            const wide = Math.max(own+gap+.004,tube(place)*s), full = smoothstep(place,m.arm[i]>m.leg[i] ? .12 : .22,m.arm[i]>m.leg[i] ? .5 : .75)*smoothstep(bare,.4,.95);
            const k = lerp(1,Math.max(wide,own+gap)/r,full);
            x=ax+(x-ax)*k; y=ay+(y-ay)*k; z=az+(z-az)*k;
        }
        if (body) {
            const share = (1-smoothstep(m.arm[i],.02,.6))*(1-smoothstep(y,top-.15*s,top-.045*s))*(leg ? smoothstep(y,m.crotch-.03,m.crotch+.03) : smoothstep(y,m.crotch-.09,m.crotch-.05));
            if (share>0) {
                const c = body.middle(y), angle = Math.atan2(x,z-c), r = Math.hypot(x,z-c)||1;
                let want = body.sample(angle,y)+ease+gap;
                if (gather) {
                    // A band at the hem draws the cloth in, and the cloth above it hangs over a little.
                    const up = (y-hem)/s;
                    want += gather*(.55*Math.exp(-(((up-.075)/.03)**2))-1.0*(1-smoothstep(up,.035,.07)))*ease;
                }
                if (cloth.tucked) {
                    // The waistband holds the shirt against the body.
                    const held = 1-smoothstep(y,hem+.030*s,hem+.095*s);
                    want = lerp(want,Math.hypot(m.skin[v],m.skin[v+2]-c)+.0035,held);
                    x = lerp(x,m.skin[v]*(1+.0035/r),held*share); z = lerp(z,c+(m.skin[v+2]-c)*(1+.0035/r),held*share);
                }
                const k = lerp(1,Math.max(want,cloth.tucked ? 0 : r*.96)/r,share);
                x*=k; z=c+(z-c)*k;
            }
        }
        out[v]=x; out[v+1]=y; out[v+2]=z;
    }
    let position = relax(out,fine.near,2), normal = normalsOf(position,index);
    const shade = new Float32Array(count).fill(1);
    if (folds || quilt) {
        for (let i=0;i<count;i++) {
            const v=i*3, x=position[v], y=position[v+1], z=position[v+2], side=m.side[i], seed = side*17+(cloth.seed??0);
            let height=0, wide=0;
            const add = (amount,value) => {height += amount*(value-.5); wide += amount;};
            if (m.arm[i]>.25 && sleeve) {
                const t=m.armAt[i], turn = Math.atan2(z-m.axis[v+2],(x-m.axis[v])*side), share = smoothstep(m.arm[i],.25,.7), near = Math.exp(-(((t-1)/.22)**2));
                // Folds gather in the bend of the elbow and above the cuff. Between them the cloth twists around the arm.
                const inner = .5+.5*Math.cos(turn-.3), patchy = .45+.55*smoothstep(noise(t*2.6+seed,turn*1.1,9),-.35,.35);
                add(share*((.0015+.0095*near)*(.35+.65*inner)+.0045*smoothstep(t,1.55,1.95))*patchy,fold(t*5.0+.75*Math.sin(turn+.6)+.75*noise(t*2.6+seed,turn*1.2,seed)));
                add(share*.0055*patchy,fold(t*1.9+turn*.62+1.0*noise(turn*.9+seed,t*1.8,3)));
            } else if (m.leg[i]>.25 && leg) {
                const t=m.legAt[i], turn = Math.atan2(x-m.axis[v],z-m.axis[v+2])*side, share = smoothstep(m.leg[i],.25,.7), knee = Math.exp(-(((t-1.04)/.15)**2));
                const low = smoothstep(t,1.5,2.02)*(cloth.stack??1);
                add(share*(.0012+.0055*knee),fold(t*5.6+.7*Math.cos(turn)+.8*noise(t*3.4+seed,turn*1.3,seed)));
                add(share*.010*low,fold(t*8.2+.45*Math.sin(turn*1+1.1)+.6*noise(t*3.1,turn*1.5+seed,7)));
                add(share*.0035,fold(t*1.6+turn*.65+.7*noise(turn+seed,t*2,5)));
            }
            const trunk = 1-smoothstep(Math.max(m.arm[i],m.leg[i]*(leg ? 1 : .2)),.1,.6);
            if (trunk>0 && body) {
                const angle = Math.atan2(x,z), lower = smoothstep(top-y,.12*s,.5*s), waist = Math.exp(-(((y-m.rig.point("waist").y-.03)/.07)**2));
                // Loose cloth hangs in soft upright folds. It creases across the waist, and pulls a little from each arm.
                const patchy = smoothstep(noise(angle*1.5+seed,y*5,6),-.45,.45);
                add(trunk*(.0008+.0055*lower)*(.4+.6*patchy),fold(angle*1.9+.9*noise(angle*1.7,y*4,2)+y*.8));
                add(trunk*.0042*waist*patchy,fold(y*14+1.3*noise(angle*2.0,y*5,11)));
                const pull = Math.exp(-(((Math.abs(x)-.15*s)/.055)**2))*smoothstep(top-y,.05*s,.12*s)*(1-smoothstep(top-y,.20*s,.34*s));
                add(trunk*.0045*pull,fold((Math.abs(x)*1.1+y)*13+.9*noise(x*9,y*7,4+side)));
            }
            if (leg && m.leg[i]<.98) {
                // Folds run out from the crotch.
                const dx=Math.abs(x), dy=y-m.crotch, far=Math.hypot(dx,dy), close=Math.exp(-(((far-.06)/.07)**2))*(z>m.axis[v+2]-.03 ? 1 : .6);
                add(.006*close,fold(Math.atan2(dy,dx)*2.4+.4*noise(far*20,dx*14,8)));
            }
            height *= folds; wide *= folds;
            let deep = wide>1e-5 ? height/wide : 0;
            if (quilt) {
                // Horizontal tubes of filling, sewn along lines.
                const arm = m.arm[i]>.5, t = arm ? m.armAt[i]*m.rig.arms[0]/.062 : (y+.012*noise(x*4,z*4,1))/.078, tube = Math.abs(Math.sin(t*Math.PI))**.55;
                height += quilt*(tube-.6)+.3*quilt*noise(x*26,y*13,z*26); deep = tube-.65;
            }
            shade[i] = clamp(1+.34*deep*(quilt ? 1 : Math.min(1,wide/.006)),.55,1.12);
            out[v]=x+normal[v]*height; out[v+1]=y+normal[v+1]*height; out[v+2]=z+normal[v+2]*height;
        }
        position = relax(out,fine.near,1,.35);
    }
    // Stay outside the layer below, vertex by vertex.
    const underNormal = under===m.skin ? m.skinNormal : normalsOf(under,index);
    for (let round=0;round<2;round++) {
        for (let i=0;i<count;i++) {
            const v=i*3;
            // Cloth that bridges a hollow is far from the skin of its sides, so there is nothing to clear.
            if ((position[v]-under[v])**2+(position[v+1]-under[v+1])**2+(position[v+2]-under[v+2])**2>.035**2) continue;
            const inside = gap-((position[v]-under[v])*underNormal[v]+(position[v+1]-under[v+1])*underNormal[v+1]+(position[v+2]-under[v+2])*underNormal[v+2]);
            if (inside>0) for (let k=0;k<3;k++) position[v+k] += underNormal[v+k]*inside;
        }
        if (!round) position = relax(position,fine.near,1,.3);
    }
    normal = normalsOf(position,index);
    return {position,normal,index,skinIndex:fine.skinIndex,skinWeight:fine.skinWeight,arm:m.arm,leg:m.leg,armAt:m.armAt,legAt:m.legAt,side:m.side,shade};
}

/** Give a piece of cloth its color, with the folds a little darker. */
export function dye(piece, color, {shade=1, pattern:mark}={}) {
    const c = new Color(color), count = piece.position.length/3, out = new Float32Array(count*3), mixed = new Color();
    for (let i=0;i<count;i++) {
        mixed.copy(c);
        const v=i*3, x=piece.position[v], y=piece.position[v+1], z=piece.position[v+2];
        if (mark) mark(mixed,x,y,z,piece,i);
        const tone = 1+((piece.shade?.[i]??1)-1)*shade+.035*noise(x*31,y*31,z*31);
        out[v]=mixed.r*tone; out[v+1]=mixed.g*tone; out[v+2]=mixed.b*tone;
    }
    return {...piece,color:out};
}

/** The turned-in cut edges of a piece, so that cloth has a thickness and its inside does not show as a hole. */
export function edging(piece, thick=.004, keep=()=>true, deep=.022, tone=.62) {
    const extra = [];
    for (const loop of edgeLoops(piece)) {
        if (!keep(piece.position.subarray(loop[0]*3,loop[0]*3+3))) continue;
        const n = loop.length, position=[], normal=[], color=[], skinIndex=[], skinWeight=[], index=[];
        const at = (i,values,size=3) => Array.from(values.subarray(loop[(i+n)%n]*size,loop[(i+n)%n]*size+size));
        for (let i=0;i<n;i++) {
            const p=at(i,piece.position), a=at(i-1,piece.position), b=at(i+1,piece.position), u=at(i,piece.normal), run=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
            // Into the piece, across the edge.
            let w=[u[1]*run[2]-u[2]*run[1],u[2]*run[0]-u[0]*run[2],u[0]*run[1]-u[1]*run[0]];
            const size = Math.hypot(...w)||1; w = w.map(x=>x/size);
            const c = at(i,piece.color);
            for (const [down,inward,way,dark] of [[0,0,u,1],[.35,-.35,w.map(x=>-x),.92],[1,0,u.map(x=>-x),.75],[1.15,deep/thick,u.map(x=>-x),tone]]) {
                position.push(...p.map((x,k)=>x-u[k]*thick*down+w[k]*thick*inward)); normal.push(...way); color.push(...c.map(x=>x*dark));
                skinIndex.push(...at(i,piece.skinIndex,4)); skinWeight.push(...at(i,piece.skinWeight,4));
            }
            const m4=i*4, q4=((i+1)%n)*4;
            for (let k=0;k<3;k++) index.push(m4+k,m4+k+1,q4+k, q4+k,m4+k+1,q4+k+1);
        }
        extra.push({position:Float32Array.from(position),normal:Float32Array.from(normal),color:Float32Array.from(color),
            skinIndex:Uint8Array.from(skinIndex),skinWeight:Float32Array.from(skinWeight),index:Uint32Array.from(index)});
    }
    return extra;
}
export const hemmed = (piece, thick) => join([piece,...edging(piece,thick)]);

/** Move points that are inside a layer, or too close to it, to a small distance outside. For collars and hoods. */
export function outside(m, layer, points, gap) {
    const {position:P, normal:N} = layer;
    let low=Infinity, high=-Infinity;
    for (const q of points) {low=Math.min(low,q.y); high=Math.max(high,q.y);}
    const near=[];
    for (let i=0;i<m.count;i++) if (P[i*3+1]>low-.03 && P[i*3+1]<high+.03) near.push(i*3);
    for (const q of points) {
        let best=-1, least=Infinity;
        for (const v of near) {const d=(P[v]-q.x)**2+(P[v+1]-q.y)**2+(P[v+2]-q.z)**2; if (d<least) {least=d; best=v;}}
        if (best<0 || least>.05**2) continue;
        const up=(q.x-P[best])*N[best]+(q.y-P[best+1])*N[best+1]+(q.z-P[best+2])*N[best+2];
        if (up<gap) {q.x+=N[best]*(gap-up); q.y+=N[best+1]*(gap-up); q.z+=N[best+2]*(gap-up);}
    }
    return points;
}

/** A grid of points as a surface. Each row runs the same way. The bones come from the nearest point of the body. */
export function sheet(m, rows, color, {closed=false, flip=false, shade, bones}={}) {
    const wide=rows[0].length, position=Float32Array.from(rows.flat().flatMap(p=>p.toArray ? p.toArray() : p)), index=[];
    for (let j=0;j<rows.length-1;j++) for (let i=0;i<wide-(closed?0:1);i++) {
        const a=j*wide+i, b=j*wide+(i+1)%wide, c=a+wide, d=b+wide;
        index.push(...(flip ? [a,c,b,b,c,d] : [a,b,c,b,d,c]));
    }
    const count=position.length/3, piece = {position,index:Uint32Array.from(index),...(bones ? sameBones(count,bones) : nearestBones(m,position))};
    if (shade) piece.shade = Float32Array.from({length:count},(_,i)=>shade(Math.floor(i/wide),i%wide));
    piece.normal = normalsOf(position,piece.index);
    return dye(piece,color);
}
function sameBones(count, pairs) {
    const skinIndex=new Uint8Array(count*4), skinWeight=new Float32Array(count*4);
    for (let i=0;i<count;i++) pairs.forEach(([bone,w],k)=>{skinIndex[i*4+k]=bone; skinWeight[i*4+k]=w;});
    return {skinIndex,skinWeight};
}
function nearestBones(m, position) {
    const {suit} = m, P=suit.position, count=position.length/3, skinIndex=new Uint8Array(count*4), skinWeight=new Float32Array(count*4);
    // Look up and down from the same height, until the height alone is farther than the best.
    const order = m.byHeight ??= Uint32Array.from({length:suit.count},(_,i)=>i).sort((a,b)=>P[a*3+1]-P[b*3+1]);
    for (let i=0;i<count;i++) {
        const x=position[i*3], y=position[i*3+1], z=position[i*3+2];
        let best=0, least=Infinity, low=0, high=order.length;
        while (low<high) {const mid=(low+high)>>1; if (P[order[mid]*3+1]<y) low=mid+1; else high=mid;}
        const test = j => {
            const v=order[j]*3, dy=P[v+1]-y;
            if (dy*dy>=least) return false;
            const d=(P[v]-x)**2+dy*dy+(P[v+2]-z)**2;
            if (d<least) {least=d; best=v/3;}
            return true;
        };
        for (let j=low;j<order.length && test(j);j++);
        for (let j=low-1;j>=0 && test(j);j--);
        for (let k=0;k<4;k++) {skinIndex[i*4+k]=suit.skinIndex[best*4+k]; skinWeight[i*4+k]=suit.skinWeight[best*4+k];}
    }
    return {skinIndex,skinWeight};
}

/** Finds the front or the back of a garment at a place, to lay a zip, a pocket or a lapel on it. */
export function onCloth(garment, facing=1) {
    const {position:P, normal:N, index, arm} = garment, cell=.025, wide=64, tall=96, x0=-.8, y0=-.2;
    // A grid of the faces that look this way, made on the first use. `chain` links the faces of one square.
    let grid = null, chain = null, faces = null;
    const make = () => {
        grid = new Int32Array(wide*tall).fill(-1); chain=[]; faces=[];
        for (let t=0;t<index.length;t+=3) {
            const a=index[t]*3, b=index[t+1]*3, c=index[t+2]*3;
            if ((N[a+2]+N[b+2]+N[c+2])*facing<=0 || arm?.[index[t]]>.75) continue;
            const left=Math.max(0,Math.floor((Math.min(P[a],P[b],P[c])-x0)/cell)), right=Math.min(wide-1,Math.floor((Math.max(P[a],P[b],P[c])-x0)/cell));
            const low=Math.max(0,Math.floor((Math.min(P[a+1],P[b+1],P[c+1])-y0)/cell)), high=Math.min(tall-1,Math.floor((Math.max(P[a+1],P[b+1],P[c+1])-y0)/cell));
            for (let j=low;j<=high;j++) for (let i=left;i<=right;i++) {chain.push(grid[j*wide+i]); grid[j*wide+i]=faces.length; faces.push(t);}
        }
    };
    const find = (x,y) => {
        if (!grid) make();
        const i=Math.floor((x-x0)/cell), j=Math.floor((y-y0)/cell);
        if (i<0 || j<0 || i>=wide || j>=tall) return null;
        let best=null, most=-Infinity;
        for (let f=grid[j*wide+i];f>=0;f=chain[f]) {
            const t=faces[f], a=index[t]*3, b=index[t+1]*3, c=index[t+2]*3, d=(P[b+1]-P[c+1])*(P[a]-P[c])+(P[c]-P[b])*(P[a+1]-P[c+1]);
            if (Math.abs(d)<1e-12) continue;
            const u=((P[b+1]-P[c+1])*(x-P[c])+(P[c]-P[b])*(y-P[c+1]))/d, v=((P[c+1]-P[a+1])*(x-P[c])+(P[a]-P[c])*(y-P[c+1]))/d, w=1-u-v;
            if (u<-1e-4 || v<-1e-4 || w<-1e-4) continue;
            const z=u*P[a+2]+v*P[b+2]+w*P[c+2];
            if (z*facing>most) {most=z*facing; best=[z,a,b,c,u,v,w];}
        }
        if (!best) return null;
        const [z,a,b,c,u,v,w]=best;
        return {z,normal:new Vector3(u*N[a]+v*N[b]+w*N[c],u*N[a+1]+v*N[b+1]+w*N[c+1],u*N[a+2]+v*N[b+2]+w*N[c+2]).normalize()};
    };
    let last = {z:0,normal:new Vector3(0,0,facing)};
    return (x,y,lift=0) => {
        // Beside the garment, use the nearest place toward the middle that is on it.
        for (let k=0;k<12;k++) {const hit=find(x*(1-k*.02),y); if (hit) {last=hit; break;}}
        return new Vector3(x,y,last.z).addScaledVector(last.normal,lift);
    };
}

/** A flat strip along a line on the garment: a zip, a seam, a placket or an edge. */
export function strip(m, find, line, width, lift, color, options={}) {
    const points = line.map(([x,y])=>new Vector3(x,y,0)), rows=[];
    points.forEach((p,i)=>{
        const run = points[Math.min(points.length-1,i+1)].clone().sub(points[Math.max(0,i-1)]).normalize(), across=new Vector3(-run.y,run.x,0);
        rows.push([[-1,.0],[-.86,1],[0,1.12],[.86,1],[1,.0]].map(([u,h])=>find(p.x+across.x*u*width/2,p.y+across.y*u*width/2,h*lift)));
    });
    return sheet(m,rows,color,{flip:options.back,...options});
}
/** A line with even steps, short enough to follow the cloth. */
export function steps(corners, size=.012) {
    const out=[corners[0]];
    for (let i=1;i<corners.length;i++) {
        const [a,b]=[corners[i-1],corners[i]], n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/size));
        for (let k=1;k<=n;k++) out.push([lerp(a[0],b[0],k/n),lerp(a[1],b[1],k/n)]);
    }
    return out;
}
/** A patch between a left and a right edge, laid on the garment: a pocket, a lapel or a tie. */
export function patch(m, find, left, right, lift, color, options={}) {
    // Enough rows to follow the cloth between the given ones.
    const place = [0];
    for (let j=1;j<left.length;j++) {
        const far = Math.max(...[left,right].map(e=>Math.hypot(e[j][0]-e[j-1][0],e[j][1]-e[j-1][1]))), n=Math.max(1,Math.ceil(far/.012));
        for (let k=1;k<=n;k++) place.push(j-1+k/n);
    }
    [left,right] = [left,right].map(e=>place.map(t=>{const j=Math.min(e.length-2,Math.floor(t)), u=t-j; return [lerp(e[j][0],e[j+1][0],u),lerp(e[j][1],e[j+1][1],u)];}));
    const rows = left.map((a,j)=>{
        const b=right[j], n=Math.max(4,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.014));
        return {a,b,n};
    }), wide = Math.max(...rows.map(r=>r.n))+3;
    return sheet(m,rows.map(({a,b},j)=>Array.from({length:wide},(_,i)=>{
        const edge = i===0 || i===wide-1 || j===0 || j===rows.length-1, t = clamp((i-1)/(wide-3),0,1);
        return find(lerp(a[0],b[0],t),lerp(a[1],b[1],t),edge ? 0 : lift*(options.puff ? 1+options.puff*Math.sin(Math.PI*t)*Math.sin(Math.PI*j/(rows.length-1)) : 1));
    })),color,options);
}
