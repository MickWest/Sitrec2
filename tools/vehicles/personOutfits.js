// The wardrobe of the Person: tables of garments, and the parts that make each one what it is.
// Heights are from the joints of the measured body, so a garment sits in the same place on every body.
import {MathUtils, Vector3} from "three";
import {drape, dye, edging, hemmed, noise, onCloth, outside, patch, sheet, steps, strip} from "./personTailor.js";
import {cut, edgeLoops, join} from "./personMesh.js";

const {clamp, lerp, smoothstep} = MathUtils;
const TAU = Math.PI*2;

// sleeve and leg: [place along the limb, radius in meters]. `end` is where the cloth stops: 1 is the elbow or the knee, 2 the wrist or the ankle.
export const TOPS = {
    tee: {ease:.013, drop:.10, hem:-.055, sleeve:[[0,.07],[.3,.076],[.62,.082]], end:.60, neck:[.004,-.006], band:.017},
    shirt: {ease:.012, drop:.22, tucked:true, sleeve:[[0,.07],[.3,.070],[1,.058],[1.75,.052],[1.9,.040],[2,.037]], end:1.95, neck:[.016,.004], collar:"shirt", cuff:1.74},
    checked: {ease:.015, drop:.12, hem:-.075, sleeve:[[0,.07],[.3,.072],[1,.062],[1.75,.054],[1.9,.041],[2,.038]], end:1.95, neck:[.010,.002], collar:"shirt", cuff:1.74, mark:"check"},
    hoodie: {ease:.022, drop:.10, hem:-.035, gather:.9, sleeve:[[0,.08],[.3,.082],[1,.071],[1.65,.064],[1.84,.044],[2,.036]], end:1.97, neck:[.012,.006], band:.020, cuff:1.82, hood:1, pouch:true, soften:5},
    jacket: {ease:.026, drop:.09, hem:-.055, gather:.45, sleeve:[[0,.08],[.3,.085],[1,.075],[1.7,.066],[1.88,.046],[2,.042]], end:1.96, neck:[.022,.012], cuff:1.84, hood:.85, stand:.052, zip:true, pockets:true, folds:1.05, soften:5},
    puffer: {ease:.036, drop:.05, hem:-.055, gather:.8, quilt:.0095, folds:.35, sleeve:[[0,.09],[.3,.098],[1,.088],[1.75,.076],[1.9,.05],[2,.044]], end:1.95, neck:[.024,.014], cuff:1.89, stand:.062, zip:true, pockets:true, soften:6},
    suit: {ease:.018, drop:.20, hem:-.095, sleeve:[[0,.075],[.3,.074],[1,.065],[1.7,.060],[2,.058]], end:1.86, neck:[.012,.018], lapel:true, folds:.55, soften:5},
    coat: {ease:.024, drop:.16, waist:true, sleeve:[[0,.085],[.3,.084],[1,.074],[1.7,.068],[2,.068]], end:1.9, neck:[.016,.020], lapel:true, skirt:{to:-.13,flare:.10,folds:.006,count:7}, belt:true, folds:.7, soften:6},
    vest: {ease:.028, drop:.06, hem:-.045, sleeveless:true, neck:[-.02,-.004,.090], tape:true, folds:.6, soften:6},
    coveralls: {ease:.020, drop:.16, onepiece:true, sleeve:[[0,.08],[.3,.080],[1,.070],[1.75,.060],[1.92,.043],[2,.040]], end:1.95, neck:[.016,.006], collar:"shirt", cuff:1.80, leg:[[0,.11],[.4,.101],[1,.086],[1.8,.082],[2,.080]], legEnd:1.9, chestPockets:true, zip:true},
    uniform: {ease:.024, drop:.10, hem:-.10, sleeve:[[0,.08],[.3,.082],[1,.072],[1.75,.064],[1.92,.050],[2,.046]], end:1.95, neck:[.018,.008], collar:"stand", stand:.036, cuff:1.82, chestPockets:true, placket:true, mark:"camouflage"},
    fitted: {ease:.001, gap:.0025, soften:1, folds:0, close:true, hem:-.02, end:1.94, neck:[.012,.004], band:.014},
    dress: {ease:.007, drop:.45, waist:true, sleeve:[[0,.06],[.3,.062],[.5,.068]], end:.42, neck:[-.050,-.012,.105], skirt:{to:.0,flare:.48,folds:.015,count:13}, folds:.45},
};
export const BOTTOMS = {
    jeans: {ease:.005, leg:[[0,.11],[.4,.092],[1,.073],[1.6,.070],[2,.074]], legEnd:1.93, belt:"#3a2a20", seams:1, folds:1},
    trousers: {ease:.007, leg:[[0,.115],[.4,.099],[1,.083],[1.6,.081],[2,.083]], legEnd:1.93, belt:"#1d1a1a", crease:true, folds:.45, stack:.5},
    cargo: {ease:.010, leg:[[0,.12],[.4,.106],[1,.090],[1.6,.086],[2,.080]], legEnd:1.93, belt:"#4b4a3f", cargo:true, folds:1.15},
    shorts: {ease:.010, leg:[[0,.12],[.4,.108],[.8,.112],[1,.114]], legEnd:.84, belt:"#54463a", folds:.7},
    leggings: {ease:.001, gap:.0022, soften:1, folds:0, legEnd:1.90, belt:"#1b1c20", close:true},
    skirt: {ease:.004, skirt:{to:-.02,flare:.34,folds:.010,count:11}, folds:.2},
};
/** Thickness under the foot, which is part of the height. */
export const soleOf = p => ({sneakers:.026,boots:.034,leather:.020})[p.shoes];

/** These tops bring their own cloth for the legs. */
export const coversLegs = top => top==="coveralls" || top==="dress";

// Colors that vary over the cloth. Positions are those of the rest pose.
const MARKS = {
    check(color,x,y,z,piece,i) {
        // Broad stripes both ways, along the arm on a sleeve. Soft edges suit the size of the faces.
        const sleeve = piece.arm?.[i]>.5, u = sleeve ? z*.9 : x, v = sleeve ? piece.armAt[i]*.262 : y;
        const stripe = t => {const f=Math.abs(((t*11.5+100)%1)-.5); return 1-smoothstep(f,.17,.29);};
        color.multiplyScalar((1-.52*stripe(u))*(1-.52*stripe(v)));
    },
    camouflage(color,x,y,z) {
        const a = noise(x*9+3,y*7,z*9)+.45*noise(x*21,y*16,z*21+4), b = noise(x*8-7,y*6.5+9,z*8)+.45*noise(x*19+2,y*15,z*19);
        if (a>.22) color.multiplyScalar(.34); else if (b>.18) {color.r*=.95; color.g*=.62; color.b*=.52;} else if (b<-.30) {color.r=lerp(color.r,.42,.55); color.g=lerp(color.g,.38,.55); color.b=lerp(color.b,.24,.55);}
    },
};

// ---- Where cloth is cut.
function landmarks(m) {
    const point = m.rig.point, find = (y,front) => {
        let best = null, least = Infinity;
        for (let i=0;i<m.count;i++) {
            const z=m.skin[i*3+2], d = Math.abs(m.skin[i*3+1]-y)+Math.abs(m.skin[i*3])*1.5;
            if ((z>0)===front && m.skinNormal[i*3+2]*(front?1:-1)>-.2 && d<least) {least=d; best=new Vector3(0,m.skin[i*3+1],z);}
        }
        return best;
    };
    // The waistband sits above the hip joints.
    return {throat:lift=>find(point("clavicle").y+lift,true), nape:lift=>find(point("neck").y+lift,false), waist:point("hips").y+.060*m.s, hip:point("hip").y};
}
// Above zero below the neckline. It is a plane through the throat and the nape, inside a circle around the neck.
function neckline(m, marks, [front,back,wide=.078]) {
    const F=marks.throat(front*m.s), B=marks.nape(back*m.s), n=new Vector3(0,F.z-B.z,B.y-F.y).normalize();
    if (n.y<0) n.negate();
    const middle=(F.z+B.z)/2, deep=(F.z-B.z)/2, across=wide*m.s;
    return Object.assign((x,y,z)=>{
        const low=-((y-F.y)*n.y+(z-F.z)*n.z), out=(Math.hypot(x/across,Math.max(0,Math.abs(z-middle)-deep*.35)/(deep*1.1))-1)*across-40*Math.max(0,y-B.y+.01)**2;
        // The larger of the two, with a round corner.
        const near=clamp(.5+(low-out)/.03,0,1); return lerp(out,low,near)+.015*near*(1-near)*(y>F.y-.10 ? 1 : 0);
    },{F,B,n});
}
/** Cut a layer to its shape, give each zone its color, and turn in the edges. The first zone that fits a place wins. */
function finish(layer, shape, color, zones=[], {thick=.004,mark,keep}={}) {
    const whole = cut(layer,i=>shape(layer,i)), pieces=[];
    let rest = whole;
    for (const [field,tone,options] of zones) {
        pieces.push(dye(cut(rest,i=>field(rest,i)),tone,options));
        const before = rest;
        rest = cut(before,i=>-field(before,i));
    }
    pieces.push(dye(rest,color,{pattern:mark}));
    const colored = dye(whole,color,{pattern:mark});
    for (const [field,tone] of [...zones].reverse()) {
        const other = dye(whole,tone);
        for (let i=0;i<colored.color.length/3;i++) if (field(whole,i)>-1e-4) colored.color.set(other.color.subarray(i*3,i*3+3),i*3);
    }
    return {whole,piece:join([...pieces,...edging(colored,thick,keep)])};
}
const X=(s,i)=>s.position[i*3], H=(s,i)=>s.position[i*3+1], D=(s,i)=>s.position[i*3+2];
const sleeveCut = (s,i,end) => s.armAt[i]<-.55 ? .2 : (end-s.armAt[i])*.27;
const legCut = (s,i,end) => s.legAt[i]<-.55 ? .2 : (end-s.legAt[i])*.44;

/** The neckline as a ring, by the angle from the front, for collars and hoods. */
function neckRing(whole) {
    const loop = edgeLoops(whole).map(list=>({list,y:list.reduce((n,i)=>n+H(whole,i),0)/list.length})).sort((a,b)=>b.y-a.y)[0].list;
    const points = loop.map(i=>new Vector3(X(whole,i),H(whole,i),D(whole,i))), middle = points.reduce((sum,p)=>sum.add(p),new Vector3()).divideScalar(points.length);
    middle.z = (Math.max(...points.map(p=>p.z))+Math.min(...points.map(p=>p.z)))/2; middle.x = 0;
    const sorted = points.map(p=>({p,angle:Math.atan2(p.x,p.z-middle.z)})).sort((a,b)=>a.angle-b.angle);
    return angle => {
        const a = Math.atan2(Math.sin(angle),Math.cos(angle));
        let j = sorted.findIndex(q=>q.angle>=a); if (j<0) j=0;
        const next=sorted[j], last=sorted[(j+sorted.length-1)%sorted.length], gap=((next.angle-last.angle)%TAU+TAU)%TAU||1, t=clamp(((a-last.angle)%TAU+TAU)%TAU/gap,0,1);
        const p=last.p.clone().lerp(next.p,t);
        return {p,out:new Vector3(p.x,0,p.z-middle.z).normalize()};
    };
}
const UP = new Vector3(0,1,0);
const raise = ({p,out},o,u) => p.clone().addScaledVector(out,o).addScaledVector(UP,u);
const ringRows = (ring, open, profile, n=56) => {
    const count = profile(0,0).length;
    return Array.from({length:count},(_,k)=>Array.from({length:n+1},(_,i)=>{
        const u=i/n, angle=open+u*(TAU-2*open), back=(1-Math.cos(angle))/2;
        const [o,h]=profile(back,u)[k];
        return raise(ring(angle),o,h);
    }));
};

function shirtCollar(m, ring, layer, color, s, open=.16) {
    // A stand, and a leaf that folds over it and runs down to a point on each side of the throat.
    const stand = ringRows(ring,open,()=>[[.002,-.010],[-.002,.008],[-.005,.024]].map(([o,h])=>[o*s,h*s]));
    const leaf = ringRows(ring,open,(back,u)=>{
        const end=Math.min(u,1-u), point=Math.exp(-((end/.060)**2)), low=-.010-.040*point;
        return [[-.006,.020],[-.004,.027],[.002,.028],[.007,.020],[lerp(.012,.018,point),lerp(.004,-.010,point)],[lerp(.014,.022,point),low],[lerp(.011,.018,point),low-.001]].map(([o,h])=>[o*s,h*s]);
    });
    // The leaf lies on the shirt.
    outside(m,layer,leaf.slice(4).flat(),.0045);
    return [sheet(m,stand,color),sheet(m,leaf,color)];
}
function standCollar(m, ring, color, inner, tall, s, open=.06) {
    const wave = back => 1+.12*back, rows = ringRows(ring,open,back=>[[.004,-.010],[.006,.1*tall],[.007,.55*tall*wave(back)],[.004,.95*tall*wave(back)],[-.001,tall*wave(back)],[-.006,.93*tall*wave(back)]].map(([o,h])=>[o*s,h*s]));
    const inside = ringRows(ring,open,back=>[[-.006,.93*tall*wave(back)],[-.007,.4*tall],[-.004,-.008]].map(([o,h])=>[o*s,h*s]));
    return [sheet(m,rows,color),sheet(m,inside,inner)];
}
function hood(m, ring, garment, color, size, s) {
    // The hood lies on the back in a roll. It is widest behind the neck, and runs out to nothing at the throat.
    const behind = onCloth(garment,-1), n=44, span=2.55, sections=[[-.006,-.004],[-.004,.022],[.006,.040],[.024,.047],[.044,.036],[.058,.012],[.060,-.030],[.048,-.085],[.030,-.128],[.012,-.150],[.004,-.120],[.002,-.06]];
    const rows = sections.map(([o,h],k)=>Array.from({length:n+1},(_,i)=>{
        const angle = Math.PI-span+2*span*i/n, back=Math.max(0,Math.cos((angle-Math.PI)*.60))**1.15, base=ring(angle), drape=1+.10*noise(i*.35,k*.5,3)*(h<0?1:.4);
        const p = raise(base,(o*(.42+.75*back)*drape)*size*s,h*(h<0 ? .16+.95*back**1.6 : .42+.62*back)*size*s);
        // Below the neckline, stay on the outside of the garment.
        if (h<0 && back>.2) {const hit=behind(p.x,p.y,Math.max(.004,o*.75*size*s)); if (hit.z<p.z || k>8) p.z=Math.min(p.z,hit.z);}
        return p;
    }));
    return [sheet(m,rows,color,{shade:(k,i)=>.86+.12*Math.sin(i*.9+k*.6)*(k>5 ? 1 : .4)-(k<2 ? .25 : 0)})];
}
const dot = (m,find,x,y,r,color,lift=.004) => sheet(m,[0,1,2].map(k=>Array.from({length:9},(_,i)=>find(x+r*[0,.8,1][k]*Math.cos(i*TAU/8),y+r*[0,.8,1][k]*Math.sin(i*TAU/8),lift*[1,.9,0][k]))),color);
const line = (y0,y1,x,n=12) => Array.from({length:n+1},(_,i)=>[typeof x==="function" ? x(lerp(y0,y1,i/n)) : x,lerp(y0,y1,i/n)]);

/** A skirt or the tail of a coat: rings from the waist down, wide enough for the legs as they stand. */
function tail(m, layer, {to,flare,folds,count}, y0, color, p, marks) {
    const s=m.s, bins=96, end = m.rig.point("knee").y+to*s, rows=26;
    // The size of the layer at the waist, then of the widest part of the seat below it.
    const band = (low,high) => {
        const near=[]; for (let i=0;i<m.count;i++) {const y=layer.position[i*3+1]; if (y>low && y<high && m.arm[i]<.3) near.push([layer.position[i*3],layer.position[i*3+2]]);}
        const z = (Math.max(...near.map(q=>q[1]))+Math.min(...near.map(q=>q[1])))/2;
        const reach = Array.from({length:bins},(_,b)=>{const a=b/bins*TAU; return Math.max(...near.map(([x,w])=>x*Math.sin(a)+(w-z)*Math.cos(a)));});
        const size = Array.from({length:bins},(_,b)=>{let least=Infinity; for (let d=-20;d<=20;d++) least=Math.min(least,reach[(b+d+bins)%bins]/Math.cos(d*TAU/bins)); return least;});
        return {z,size};
    };
    const waist=band(y0-.012,y0+.012), seat=band(marks.hip-.10*s,marks.hip+.03*s), seatY=marks.hip-.02*s;
    // Room for both legs in every direction, as they stand or stride: the left leg is in front.
    const apart = p.stance/2, ahead = (.05+.30*(p.stride ?? 0))*s, thick = (p.top==="coat" ? .125 : .095)*s, hipX = m.rig.point("hip").x;
    const legs = (a,low) => {const x=lerp(hipX,apart,low), z=ahead*low; return Math.abs(x*Math.sin(a)+z*Math.cos(a))+thick;};
    const grid = Array.from({length:rows+1},(_,j)=>{
        const y=lerp(y0,end,j/rows), down=smoothstep(y0-y,0,y0-seatY), low=clamp((seatY-y)/(seatY-end),0,1), z=lerp(waist.z,seat.z,down);
        return Array.from({length:bins},(_,b)=>{
            const a=b/bins*TAU, base=lerp(waist.size[b],Math.max(seat.size[b],waist.size[b])+.008*s,down)+.002*s;
            const wave = folds*s*Math.sin(a*count+1.4*noise(a*1.3,2.2,count)+.6*low)*smoothstep(y0-y,.02,.45*s)*(1+.4*noise(b*.21,j*.12,5));
            const r = Math.max(base*(1+flare*low),legs(a,low)*smoothstep(low,0,.25)+(1-smoothstep(low,0,.25))*base)+wave;
            return new Vector3(Math.sin(a)*r,y,z+Math.cos(a)*r);
        });
    });
    const hips=m.shape.bones.indexOf("hips"), piece=sheet(m,grid,color,{closed:true,bones:[[hips,1]],shade:(j,b)=>1+.16*Math.sin(b/bins*TAU*count+1.4*noise(b/bins*TAU*1.3,2.2,count)+.6*Math.max(0,j/rows))*smoothstep(j/rows,.1,.8)});
    return {pieces:[hemmed(piece,.004)],end};
}
/** A band around the waist, a little outside a layer. */
function belt(m, layer, y, tall, thick, color, buckle) {
    const bins=72, near=[]; for (let i=0;i<m.count;i++) if (Math.abs(layer.position[i*3+1]-y)<Math.max(.010,tall*.4) && m.arm[i]<.3) near.push([layer.position[i*3],layer.position[i*3+2]]);
    const z=(Math.max(...near.map(q=>q[1]))+Math.min(...near.map(q=>q[1])))/2;
    const reach=Array.from({length:bins},(_,b)=>{const a=b/bins*TAU; return Math.max(...near.map(([x,w])=>x*Math.sin(a)+(w-z)*Math.cos(a)));});
    const size=Array.from({length:bins},(_,b)=>{let least=Infinity; for (let d=-15;d<=15;d++) least=Math.min(least,reach[(b+d+bins)%bins]/Math.cos(d*TAU/bins)); return least;});
    const at=(b,o,h)=>{const a=b/bins*TAU, r=size[b%bins]+o; return new Vector3(Math.sin(a)*r,y+h,z+Math.cos(a)*r);};
    const rows=[[-.006,-.5],[thick,-.46],[thick,.46],[-.006,.5]].map(([o,h])=>Array.from({length:bins},(_,b)=>at(b,o,h*tall)));
    const hips=m.shape.bones.indexOf("hips"), pieces=[sheet(m,rows,color,{closed:true,bones:[[hips,1]]})], metal=[];
    if (buckle) metal.push(sheet(m,[-.62,-.5,.5,.62].map((h,k)=>Array.from({length:7},(_,i)=>at(0,thick+(k%3 && i%6 ? .004 : 0),h*tall).setX((i-3)*.0075))),buckle,{bones:[[hips,1]]}));
    return {pieces,metal};
}

// ---- The clothes. Each returns its cloth and metal parts, and how far it covers the skin.
export function makeBottoms(m, p) {
    const marks = landmarks(m), s=m.s;
    if (coversLegs(p.top)) return {marks,cloth:[],metal:[],layer:null,legEnd:p.top==="dress" ? 0 : 2};
    const style = BOTTOMS[p.bottoms], color=p.trouserColor, waist=marks.waist;
    const layer = drape(m,{...style,trunk:false,seed:5});
    const cloth=[], metal=[];
    if (style.skirt) {
        // Under a loose top, start just above its hem.
        const top = TOPS[p.top], loose = !top.tucked && !top.lapel && !top.skirt, from = loose ? marks.hip+(top.hem ?? 0)*s+.012*s : waist;
        const {pieces,end} = tail(m,layer,style.skirt,from,color,p,marks);
        const band = loose ? {pieces:[]} : belt(m,layer,waist-.004,.034*s,.008,color);
        return {marks,layer,cloth:[...pieces,...band.pieces],metal,skirtEnd:end,waist};
    }
    // A top that hangs outside hides the waistband and the pockets, so leave them out.
    const top=TOPS[p.top], hidden=!top.tucked && !top.lapel, long=style.legEnd>1.5 && !style.close, coat=!!top.skirt;
    // The tail of a coat hides the legs down to its hem.
    const high=coat ? m.rig.point("knee").y+(top.skirt.to+.08)*s : hidden ? marks.hip+.035*s : waist;
    const {whole,piece} = finish(layer,(l,i)=>Math.min(high-H(l,i),legCut(l,i,style.legEnd)),color,[],{thick:.004,keep:q=>!long || q[1]>m.rig.point("knee").y});
    cloth.push(piece);
    if (long) cloth.push(...cuffs(m,whole,color,style,s));
    const front=onCloth(layer,1), back=onCloth(layer,-1), dark=shadeOf(color,.68), hipX=m.rig.point("hip").x;
    if (!hidden && !coat) {
        cloth.push(strip(m,front,steps([[0,waist-.01],[0,waist-.10*s],[.004,m.crotch+.055*s]]),.0045,.0012,dark));
        for (const side of [-1,1]) {
            cloth.push(strip(m,front,steps([[side*hipX*.78,waist-.012],[side*hipX*.92,waist-.05*s],[side*hipX*1.22,waist-.085*s]]),.0045,.0012,dark));
            // Back pockets.
            const cx=side*hipX*.72, y=marks.hip+.005*s;
            const rows=[[.066,.052],[.064,.02],[.062,-.045],[.045,-.066],[.004,-.078]];
            if (style.seams || style.cargo) cloth.push(patch(m,back,rows.map(([w,h])=>[cx-w*s,y+h*s]),rows.map(([w,h])=>[cx+w*s,y+h*s]),.0028,shadeOf(color,.93)));
            else cloth.push(strip(m,back,steps([[cx-.055*s,y+.04*s],[cx+.055*s,y+.04*s]]),.006,.0015,dark));
        }
    }
    if (style.cargo) for (const side of [-1,1]) cloth.push(...sidePocket(m,layer,side,color,s));
    if (!hidden && !coat) {
        const band = belt(m,layer,waist-.016*s,.036*s,.005,style.belt,"#a9a79c");
        cloth.push(...band.pieces); metal.push(...band.metal);
    }
    return {marks,layer,whole,cloth,metal,legEnd:style.legEnd+(long ? .5 : 0),waist};
}
function shadeOf(color, by) {
    const n=parseInt(color.slice(1),16);
    return "#"+[n>>16,n>>8&255,n&255].map(c=>Math.round(clamp(c*by,0,255)).toString(16).padStart(2,"0")).join("");
}
// The end of a trouser leg: it runs on past the ankle and breaks over the shoe.
function cuffs(m, whole, color, style, s) {
    const out=[], ankleBone=m.shape.bones.indexOf("knee");
    for (const loop of edgeLoops(whole)) {
        const points=loop.map(i=>new Vector3(X(whole,i),H(whole,i),D(whole,i))), middle=points.reduce((sum,q)=>sum.add(q),new Vector3()).divideScalar(points.length);
        if (middle.y>m.rig.point("ankle").y+.10*s) continue;
        const side=middle.x<0 ? -1 : 1, low=.036, drop=middle.y-low, bone=side>0 ? ankleBone : ankleBone+m.shape.sides, n=10;
        const rows=Array.from({length:n+1},(_,j)=>points.map(q=>{
            const t=j/n, dx=q.x-middle.x, dz=q.z-middle.z, a=Math.atan2(dx*side,dz), front=Math.max(0,Math.cos(a));
            const wave=.0065*(style.stack??1)*Math.sin(t*9.5+.9*Math.sin(a+.7)+side)*Math.sin(Math.PI*Math.min(1,t*1.15));
            const r=1+.05*t+(wave+.012*t*front)/Math.hypot(dx,dz);
            return new Vector3(middle.x+dx*r,lerp(q.y,low+.030*front*s-.004,t),middle.z+dz*r+.010*t);
        }));
        const piece=sheet(m,rows,color,{closed:true,bones:[[bone,1]],shade:(j)=>1-.10*Math.abs(Math.sin(j/n*9.5+side))});
        // Move with the edge that it continues, so that no gap opens as the foot turns.
        for (let j=0;j<=n;j++) loop.forEach((v,i)=>{for (let k=0;k<4;k++) for (const key of ["skinIndex","skinWeight"]) piece[key][(j*loop.length+i)*4+k]=whole[key][v*4+k];});
        // Only the lower edge needs a hem.
        out.push(piece,...edging(piece,.0045,q=>q[1]<middle.y-.03));
    }
    return out;
}
function sidePocket(m, layer, side, color, s) {
    // On the outside of the thigh. Turn the leg so that its side faces the front, and use the same patch as elsewhere.
    const turned={...layer,position:new Float32Array(layer.position.length),normal:new Float32Array(layer.normal.length)};
    for (let i=0;i<layer.position.length;i+=3) for (const key of ["position","normal"]) {
        turned[key][i]=-side*layer[key][i+2]; turned[key][i+1]=layer[key][i+1]; turned[key][i+2]=side*layer[key][i];
    }
    turned.arm=Float32Array.from(layer.side,(way,i)=>way===side && layer.leg[i]>.3 ? 0 : 1);
    const find=onCloth(turned,1), hip=m.rig.point("hip"), knee=m.rig.point("knee"), y=lerp(hip.y,knee.y,.62), place=(x,h,lift)=>{const q=find(x,h,lift); return new Vector3(side*q.z,q.y,-side*q.x);};
    const box=(w,top,low)=>[[[-w,top],[-w,(top+low)/2],[-w,low]],[[w,top],[w,(top+low)/2],[w,low]]].map(e=>e.map(([x,h])=>[x*s-.004*side,y+h*s]));
    return [patch(m,place,...box(.064,.075,-.095),.013,shadeOf(color,.95),{puff:.5}),patch(m,place,...box(.067,.092,.045),.017,color)];
}

export function makeTop(m, p, below) {
    const style=TOPS[p.top], s=m.s, {marks}=below, color=p.jacketColor, cloth=[], metal=[], mark=MARKS[style.mark];
    // What the top goes over: the trousers up to the waist, and the skin above.
    let under=m.skin;
    if (below.layer && !style.tucked) {
        under=Float32Array.from(m.skin);
        for (let i=0;i<m.count;i++) {
            const share=1-smoothstep(below.layer.position[i*3+1],below.waist-.004,below.waist+.03);
            for (let k=0;k<3;k++) under[i*3+k]=lerp(under[i*3+k],below.layer.position[i*3+k],share);
        }
    }
    let covers={neck:null,armEnd:style.end};
    // A shirt below a suit, a coat or a vest.
    if (style.lapel || style.sleeveless) {
        const shirt={...TOPS.shirt,...(style.sleeveless ? {tucked:false} : {}),folds:.5}, neck=neckline(m,marks,shirt.neck), layer=drape(m,{...shirt,hem:marks.waist-.006*s},m.skin);
        const low=style.sleeveless ? marks.waist-.03*s : marks.waist-.006*s, end=style.sleeveless ? shirt.end : shirt.end+.02;
        const {whole,piece}=finish(layer,(l,i)=>Math.min(neck(X(l,i),H(l,i),D(l,i)),H(l,i)-low,sleeveCut(l,i,end)),p.shirtColor);
        const ring=neckRing(whole), front=onCloth(layer,1);
        cloth.push(piece,...shirtCollar(m,ring,layer,p.shirtColor,s,style.sleeveless ? .22 : .10));
        if (!style.sleeveless) cloth.push(...tie(m,front,neck,marks,p.tieColor,s));
        const y=marks.waist-.01;
        for (let i=0;i<m.count;i++) if (layer.position[i*3+1]>y) for (let k=0;k<3;k++) under[i*3+k]=layer.position[i*3+k];
        covers={neck,armEnd:end};
    }
    const neck=neckline(m,marks,style.neck), hem=style.waist ? marks.waist+.030*s : style.tucked ? marks.waist-.006*s : Math.max(m.crotch+.006*s,marks.hip+style.hem*s);
    const layer=drape(m,{...style,hem,seed:1,leg:style.leg,trunk:!style.close},under);
    const button=marks.waist+.055*s, bottomZone=(l,i)=>style.onepiece ? legCut(l,i,style.legEnd) : H(l,i)-hem-(style.waist ? 0 : .012*s*Math.cos(Math.min(1,Math.abs(X(l,i))/(.17*s))*Math.PI)*(style.lapel || style.gather ? 0 : -1));
    const shape=(l,i)=>{
        const x=X(l,i), y=H(l,i), z=D(l,i);
        let v=Math.min(neck(x,y,z),bottomZone(l,i));
        if (style.sleeveless) v=Math.min(v,.42-l.arm[i]); else v=Math.min(v,sleeveCut(l,i,style.end));
        if (z>0 && style.lapel) {
            // The opening shows the shirt, and the fronts of a suit part again below its last button.
            v=Math.min(v,Math.abs(x)-(y-button)*.27+(y<button ? .2 : 0));
            if (!style.waist) v=Math.min(v,Math.abs(x)-(button-.085*s-y)*.24+(y>button-.085*s ? .2 : 0));
        }
        if (z>0 && style.sleeveless) v=Math.min(v,Math.abs(x)-Math.max(.006,(y-button-.10*s)*.30));
        return v;
    };
    const rib=style.gather ? shadeOf(color,.82) : shadeOf(color,.93), zones=[];
    if (style.band) zones.push([(l,i)=>style.band*s-neck(X(l,i),H(l,i),D(l,i)),rib]);
    if (style.cuff) zones.push([(l,i)=>l.armAt[i]<0 ? -.2 : (l.armAt[i]-style.cuff)*.27,rib]);
    if (style.gather) zones.push([(l,i)=>hem+.052*s-H(l,i),rib]);
    if (style.tape) {
        const [low,high]=[marks.waist+.015*s,marks.waist+.135*s], half=.026*s;
        for (const y of [low,high]) zones.push([(l,i)=>half-Math.abs(H(l,i)-y),"#c9cdd0",{shade:.5}]);
        zones.push([(l,i)=>Math.min(half-Math.abs(Math.abs(X(l,i))-.098*s),H(l,i)-high),"#c9cdd0",{shade:.5}]);
    }
    const {whole,piece}=finish(layer,shape,color,zones,{thick:style.quilt ? .012 : style.ease>.02 ? .006 : .004,mark,keep:q=>!style.onepiece || q[1]>m.rig.point("knee").y});
    cloth.push(piece);
    if (style.onepiece) cloth.push(...cuffs(m,whole,color,{stack:1},s));
    const front=onCloth(layer,1), dark=shadeOf(color,.5), throat=neck.F.y;
    const ring=style.lapel || style.sleeveless ? null : neckRing(whole);
    if (style.collar==="shirt") cloth.push(...shirtCollar(m,ring,layer,color,s,style.zip ? .24 : .13));
    if (style.stand) cloth.push(...standCollar(m,ring,color,shadeOf(color,.6),style.stand,s,style.collar==="stand" ? .22 : .045));
    if (style.hood) cloth.push(...hood(m,ring,layer,color,style.hood,s));
    const last=style.onepiece ? m.crotch+.07*s : hem+.006;
    if (style.zip) {
        cloth.push(strip(m,front,steps([[0,throat-.004],[0,last]]),.030,.0035,shadeOf(color,.9)),strip(m,front,steps([[0,throat-.004],[0,last]]),.009,.0060,"#23262b"));
        metal.push(patch(m,front,[[-.004,throat-.012],[-.004,throat-.040]],[[.004,throat-.012],[.004,throat-.040]],.010,"#b9bdc0"));
    }
    if (["shirt","checked","uniform"].includes(p.top)) {
        cloth.push(strip(m,front,steps([[0,throat-.002],[0,style.tucked ? marks.waist-.004 : last]]),.034*s,.0030,shadeOf(color,mark ? .9 : .97),{}));
        const tone=p.top==="shirt" ? "#e8e4da" : shadeOf(color,.45);
        for (let y=throat-.055*s;y>marks.waist+.02;y-=.088*s) cloth.push(dot(m,front,0,y,.0055,tone,.0065));
    }
    const chest=lerp(m.rig.point("chest").y,m.rig.point("shoulder").y,.55);
    const pocket=(x,y,w,h,flap)=>[patch(m,front,[[x-w,y],[x-w,y-h*.8],[x-w*.8,y-h]].map(q=>[q[0]*1,q[1]]),[[x+w,y],[x+w,y-h*.8],[x+w*.8,y-h]],flap ? .008 : .0035,shadeOf(color,.95),{puff:flap ? .4 : 0}),
        ...(flap ? [patch(m,front,[[x-w*1.05,y+.012*s],[x-w*1.05,y-.034*s]],[[x+w*1.05,y+.012*s],[x+w*1.05,y-.034*s]],.0115,shadeOf(color,1.02))] : [])];
    if (p.top==="shirt") cloth.push(...pocket(.080*s,chest,.050*s,.115*s,false));
    if (p.top==="checked") for (const side of [-1,1]) cloth.push(...pocket(side*.082*s,chest,.050*s,.115*s,true));
    if (style.chestPockets) for (const side of [-1,1]) cloth.push(...pocket(side*.088*s,chest,.056*s,.125*s,true));
    if (style.pockets) for (const side of [-1,1]) cloth.push(strip(m,front,steps([[side*.118*s,hem+.085*s],[side*.142*s,hem+.215*s]]),.011,.0035,dark),strip(m,front,steps([[side*.118*s,hem+.085*s],[side*.142*s,hem+.215*s]]),.004,.0055,"#1d2024"));
    if (style.pouch) {
        const y=hem+.055*s, rows=[[.082,.175],[.092,.150],[.128,.075],[.134,.045],[.134,0]];
        cloth.push(patch(m,front,rows.map(([w,h])=>[-w*s,y+h*s]),rows.map(([w,h])=>[w*s,y+h*s]),.009,shadeOf(color,.97),{puff:.5}));
        for (const side of [-1,1]) cloth.push(strip(m,front,steps([[side*.030*s,throat+.002],[side*.037*s,throat-.08*s],[side*.034*s,throat-.19*s]]),.006,.007,"#d9d5cb"));
    }
    let skirtEnd;
    if (style.skirt) {
        const made=tail(m,layer,style.skirt,hem+.012,color,p,marks);
        cloth.push(...made.pieces); skirtEnd=made.end;
        const band=belt(m,layer,hem+.010*s,(style.belt ? .046 : .018)*s,style.belt ? .012 : .0045,style.belt ? shadeOf(color,.78) : shadeOf(color,.9),style.belt ? "#8d8266" : null);
        cloth.push(...band.pieces); metal.push(...band.metal);
    }
    if (style.lapel) cloth.push(...lapels(m,layer,front,neckRing(whole),neck,button,color,style,s));
    if (!covers.neck) covers.neck=neck;
    return {layer,cloth,metal,...covers,hem,skirtEnd,legEnd:style.onepiece ? 2.4 : undefined,under};
}
function tie(m, front, neck, marks, color, s) {
    const y=neck.F.y-.004, low=marks.waist+.045*s, body=[[.013,-.030],[.018,-.10],[.028,-.24]].map(([w,h])=>[w*s,y+h*s]);
    body.push([.036*s,low+.03*s],[.004*s,low]);
    return [patch(m,front,body.map(([w,h])=>[-w,h]),body.map(([w,h])=>[w,h]),.006,color),patch(m,front,[[-.019*s,y+.012*s],[-.012*s,y-.034*s]],[[.019*s,y+.012*s],[.012*s,y-.034*s]],.015,shadeOf(color,.92),{puff:.3})];
}
function lapels(m, layer, front, ring, neck, button, color, style, s) {
    const out=[], top=neck.F.y+.060*s, wide=style.belt ? 1.3 : 1, tall=top-button, inner=h=>Math.max(.004,(h-button)*.27);
    for (const side of [-1,1]) {
        // The roll line follows the opening. The outer edge runs up to a point, with a notch below the collar.
        const edge=[[0,.004],[.18,.032],[.38,.052],[.56,.068],[.66,.076],[.70,.054]], rows=edge.map(([t,w])=>{const y=button+tall*t, x=inner(y); return [[side*(x-.004),y],[side*(x+w*wide*s),y+.012*s*t]];});
        out.push(patch(m,front,rows.map(r=>r[0]),rows.map(r=>r[1]),.0050,shadeOf(color,1.06)));
        const collar=[[.72,.044],[.79,.052],[.89,.040],[1.0,.022]].map(([t,w])=>{const y=button+tall*t, x=inner(y); return [[side*(x-.004),y],[side*(x+w*wide*s),y+.004]];});
        out.push(patch(m,front,collar.map(r=>r[0]),collar.map(r=>r[1]),.0060,shadeOf(color,1.03)));
        if (!style.belt) {
            const y=button-.075*s; out.push(patch(m,front,[[side*.072*s,y+.016*s],[side*.072*s,y-.026*s]],[[side*.150*s,y+.024*s],[side*.152*s,y-.018*s]],.0075,shadeOf(color,1.02)));
        }
    }
    // Behind the neck the collar is a band that folds over.
    const rows=[[.001,-.006],[.003,.020],[.007,.027],[.012,.024],[.019,.002],[.024,-.020],[.021,-.022]].map(([o,h])=>Array.from({length:33},(_,i)=>raise(ring(Math.PI+(i/16-1)*1.42),o*s,h*s)));
    outside(m,layer,rows.slice(4).flat(),.0055);
    out.push(sheet(m,rows,shadeOf(color,1.03)));
    for (const y of style.belt ? [button] : [button,button-.09*s]) out.push(dot(m,front,style.belt ? .03*s : .012*s,y-.004,.010,shadeOf(color,.45),.0075));
    return out;
}
