// The head of the Person: skin tones, eyes, brows, hair, beard, glasses and hats. All of it moves with the head.
import {Color, MathUtils, Vector3} from "three";
import {cut, join, normalsOf, triangles} from "./personMesh.js";
import {dye, noise, onCloth, patch, sheet} from "./personTailor.js";

const {clamp, lerp, smoothstep, degToRad} = MathUtils;
const TAU = Math.PI*2, V = (x,y,z) => new Vector3(x,y,z);
const curve = rows => t => {
    let i=0; while (i<rows.length-2 && t>rows[i+1][0]) i++;
    return lerp(rows[i][1],rows[i+1][1],smoothstep(t,rows[i][0],rows[i+1][0]));
};
const bump = (x,y,z,at,size) => Math.exp(-((x-at.x)**2+(y-at.y)**2+(z-at.z)**2)/size**2);

/** Measures of one head: the skin as triangles, the face, and the size of the skull in each direction. */
export function measureHead(shape, rig) {
    const {skin} = shape.parts, index = triangles(skin.quads), normal = normalsOf(skin.position,index), P = skin.position, eye = rig.point("eye");
    const HEAD = shape.bones.indexOf("head"), isHead = i => {let w=0; for (let k=0;k<4;k++) if (skin.skinIndex[i*4+k]===HEAD) w += skin.skinWeight[i*4+k]; return w;};
    const own = Float32Array.from({length:skin.count},(_,i)=>isHead(i)), s = shape.scale*(eye.y/1.718);
    let nose = V(0,0,-9), low = 9, high = -9, chin = V(0,9,0);
    for (let i=0;i<skin.count;i++) {
        const x=P[i*3], y=P[i*3+1], z=P[i*3+2];
        if (own[i]<.6) continue;
        if (z>nose.z) nose = V(x,y,z);
        if (y>eye.y+.03) {low=Math.min(low,z); high=Math.max(high,z);}
        if (Math.abs(x)<.004 && z>eye.z-.03 && y<chin.y) chin = V(x,y,z);
    }
    const center = V(0,eye.y+.030,(low+high)/2), wide=48, tall=26, from=degToRad(-62), bins=Array.from({length:wide*tall},()=>[]);
    for (let i=0;i<skin.count;i++) {
        if (own[i]<.15) continue;
        const x=P[i*3], y=P[i*3+1]-center.y, z=P[i*3+2]-center.z, r=Math.hypot(x,y,z), turn=Math.atan2(x,z);
        // Leave out the ears: hair lies on the skull behind and above them.
        if (Math.abs(Math.abs(turn)-1.75)<.42 && y<.02 && y>-.07 && Math.abs(x)>.072*s) continue;
        const a=Math.round((turn/TAU+1)*wide)%wide, b=clamp(Math.round((Math.asin(y/r)-from)/(Math.PI/2-from)*(tall-1)),0,tall-1);
        bins[b*wide+a].push(r);
    }
    let R = Float32Array.from(bins,list=>list.length ? list.reduce((a,b)=>a+b,0)/list.length : 0);
    for (let round=0;round<30 && R.includes(0);round++) {
        const now=Float32Array.from(R);
        for (let b=0;b<tall;b++) for (let a=0;a<wide;a++) if (!R[b*wide+a]) {
            const near=[[a-1,b],[a+1,b],[a,b-1],[a,b+1]].filter(q=>q[1]>=0&&q[1]<tall).map(([c,d])=>R[d*wide+(c+wide)%wide]).filter(Boolean);
            if (near.length) now[b*wide+a]=near.reduce((c,d)=>c+d,0)/near.length;
        }
        R=now;
    }
    for (let round=0;round<2;round++) R = R.map((r,i)=>{const b=Math.floor(i/wide), a=i%wide; return (2*r+R[b*wide+(a+1)%wide]+R[b*wide+(a+wide-1)%wide]+R[Math.max(0,b-1)*wide+a]+R[Math.min(tall-1,b+1)*wide+a])/6;});
    const skull = way => {
        const f=(Math.atan2(way.x,way.z)/TAU+1)*wide, g=clamp((Math.asin(clamp(way.y,-1,1))-from)/(Math.PI/2-from)*(tall-1),0,tall-1.001), a=Math.floor(f), b=Math.floor(g), u=f-a, v=g-b;
        const at=(i,j)=>R[j*wide+(i%wide)];
        return lerp(lerp(at(a,b),at(a+1,b),u),lerp(at(a,b+1),at(a+1,b+1),u),v);
    };
    // The skin of the head only, for brows and glasses that lie on the face.
    const face = {position:P,normal,index:index.filter((_,i)=>{const t=i-i%3; return own[index[t]]>.5 && own[index[t+1]]>.5 && own[index[t+2]]>.5;})};
    return {shape,skin,index,normal,own,eye,nose,chin,center,skull,s,face,find:onCloth(face,1),HEAD,NECK:shape.bones.indexOf("neck"),CHEST:shape.bones.indexOf("chest")};
}

// The height of the edge of the hair, from the eyes, by the angle from the front.
const HAIRLINE = curve([[0,.080],[.45,.078],[.80,.066],[1.12,.030],[1.30,-.012],[1.42,-.016],[1.52,.030],[1.85,.030],[2.10,-.020],[2.45,-.066],[3.15,-.080]]);
function hairField(h, p) {
    const bare = p.sex==="male" ? smoothstep(p.age,38,85) : 0, female = p.sex==="female" ? 1 : 0;
    return (x,y,z) => {
        const turn = Math.abs(Math.atan2(x,z-h.center.z)), recede = bare*(.030*Math.exp(-((turn/.9)**2))+.022*Math.exp(-(((turn-.55)/.3)**2)));
        return y-h.eye.y-(HAIRLINE(turn)+recede-(turn>1.05 && turn<1.45 ? -female*.012 : 0))*h.s;
    };
}

/** The skin that shows, with a color for each vertex. `covered` is how far each point is under the clothes. */
export function makeSkin(h, p, covered) {
    const {skin,index,normal,eye,nose,own,s} = h, P=skin.position, base=new Color(p.skinColor), hair=new Color(p.hairColor), color=new Float32Array(skin.count*3), c=new Color();
    const light = base.getHSL({}).l, inHair=hairField(h,p), cheek=side=>V(side*.040*s,nose.y+.006*s,nose.z-.040*s);
    const lipTone = new Color(base.r*lerp(.70,.86,light),base.g*lerp(.52,.46,light),base.b*lerp(.52,.44,light)), beard=beardField(h,p);
    const stubble = {none:p.sex==="male" ? .10 : 0,stubble:.42,mustache:.12,beard:.35}[p.beard];
    for (let i=0;i<skin.count;i++) {
        const v=i*3, x=P[v], y=P[v+1], z=P[v+2], open=skin.open[i], side=x<0?-1:1;
        c.copy(base);
        const tone=1+.035*noise(x*60,y*60,z*60)+.03*noise(x*22,y*22,z*22);
        c.multiplyScalar(tone);
        if (own[i]>.3) {
            const blush=.75*bump(x,y,z,cheek(side),.024*s)+.8*bump(x,y,z,nose,.015*s)+.5*smoothstep(Math.abs(x),.074*s,.088*s);
            c.g*=1-.13*blush; c.b*=1-.13*blush;
            // Eyelids and the skin round the eyes are a little darker.
            const lid=bump(x,y,z,V(side*eye.x,eye.y,eye.z+.012*s),.019*s); c.r*=1-.07*lid; c.g*=1-.12*lid; c.b*=1-.10*lid;
            const lip=smoothstep(skin.lips[i],.16,.42)*(Math.abs(y-(nose.y-.036*s))<.03*s ? 1 : 0); c.lerp(lipTone,lip*(p.sex==="female" ? .95 : .50));
            const b=beard(x,y,z); if (b>0 && lip<.3) c.lerp(hair,stubble*smoothstep(b,0,.012)*(1+.3*noise(x*190,y*190,z*190)));
            const f=inHair(x,y,z); if (f>-.004) c.lerp(hair,(p.hairStyle==="bald" ? .10 : .72)*smoothstep(f,-.004,.010));
        }
        const dark=lerp(.42,1,Math.min(1,open*1.25)**.75);
        color[v]=c.r*lerp(dark,1,.22); color[v+1]=c.g*dark; color[v+2]=c.b*dark;
    }
    // Skin runs on a little way under the cloth, and lies deeper there, so that it never shows through.
    const position=Float32Array.from(P);
    for (let i=0;i<skin.count;i++) {const down=.0045*smoothstep(covered[i],0,.012); if (down) for (let k=0;k<3;k++) position[i*3+k]-=normal[i*3+k]*down;}
    return cut({position,normal,color,index,skinIndex:skin.skinIndex,skinWeight:skin.skinWeight},i=>.026-covered[i]);
}
function beardField(h, p) {
    const {nose,eye,s,chin} = h;
    // Below a line from the sideburns to the corners of the mouth, and above the throat.
    return (x,y,z) => {
        const a=Math.abs(x), top=lerp(nose.y-.052*s,eye.y-.030*s,smoothstep(a,.022*s,.070*s)), lip=nose.y-.018*s;
        const jaw=Math.min(top-y,y-(chin.y-.018*s),z-(eye.z-.095*s),.071*s-a), upper=Math.min(lip-y,y-(nose.y-.030*s),.034*s-a,z-(nose.z-.045*s));
        return p.beard==="mustache" ? upper : Math.max(jaw,upper);
    };
}
const headBones = h => ({bones:[[h.HEAD,1]]});
/** Hair below the chin follows the neck and the shoulders, not the head alone. */
function fallBones(h, piece) {
    const count=piece.position.length/3, chin=h.chin.y;
    for (let i=0;i<count;i++) {
        const y=piece.position[i*3+1], a=1-smoothstep(y,chin-.10*h.s,chin+.05*h.s), b=1-smoothstep(y,chin-.20*h.s,chin-.05*h.s);
        piece.skinIndex.set([h.HEAD,h.NECK,h.CHEST,0],i*4); piece.skinWeight.set([1-a,a*(1-b),a*b,0],i*4);
    }
    return piece;
}

export function makeEyes(h, p) {
    const parts=[], {eye,s} = h, r=.0136*h.shape.scale, iris=new Color(p.eyeColor);
    const rings=[[0,"#050505"],[8.5,"#050505"],[9.5,iris.clone().multiplyScalar(.75)],[16,iris],[22,iris.clone().multiplyScalar(.7)],[25,iris.clone().multiplyScalar(.22)],[27,"#cfc6bd"],[45,"#d6cdc5"],[70,"#c9aca2"],[100,"#a5786e"]];
    for (const side of [-1,1]) {
        const n=24, rows=rings.map(([deg])=>{const a=degToRad(deg), out=1+.035*Math.max(0,1-(deg/27)**2); return Array.from({length:n},(_,i)=>V(side*eye.x+Math.sin(a)*Math.cos(i/n*TAU)*r,eye.y+Math.sin(a)*Math.sin(i/n*TAU)*r,eye.z+Math.cos(a)*r*out));});
        const piece=sheet(null,rows,"#ffffff",{closed:true,flip:true,...headBones(h)});
        rings.forEach(([,tone],j)=>{const c=new Color(tone); for (let i=0;i<n;i++) {const under=1-.45*smoothstep(Math.sin(i/n*TAU)*Math.sin(degToRad(rings[j][0])),.05,.42); piece.color.set([c.r*under,c.g*under,c.b*under],(j*n+i)*3);}});
        // The eyeball is a sphere, so its own directions are its normals.
        for (let i=0;i<piece.position.length;i+=3) {const q=V(piece.position[i]-side*eye.x,piece.position[i+1]-eye.y,piece.position[i+2]-eye.z).normalize(); piece.normal.set(q.toArray(),i);}
        parts.push(piece);
    }
    // The dark behind the lips. The inside of the mouth is not in the body data.
    const {skin,nose} = h, lips=[];
    for (let i=0;i<skin.count;i++) if (skin.lips[i]>.3 && Math.abs(skin.position[i*3])<.012*s) lips.push([skin.position[i*3+1],skin.position[i*3+2]]);
    const y=lips.reduce((n,q)=>n+q[0],0)/lips.length, z=Math.max(...lips.map(q=>q[1]));
    parts.push(sheet(null,[-1,0,1].map(v=>Array.from({length:9},(_,i)=>{const u=i/4-1; return V(u*.026*s,y+v*.007*s,z-.0085*s-.011*s*u*u);})),"#3a1512",headBones(h)));
    return join(parts);
}

export function makeBrows(h, p) {
    const {find,eye,s,shape} = h, parts=[], tone=new Color(p.hairColor).multiplyScalar(.85), hex="#"+tone.getHexString(), heavy=p.sex==="male" ? 1 : .68;
    for (const side of [-1,1]) {
        const n=15, low=[], high=[];
        for (let i=0;i<=n;i++) {
            const t=i/n, x=eye.x+lerp(-.0185,.0265,t)*s, arch=(.0186+.0062*Math.sin(Math.PI*.80*t))*s, wide=.0048*heavy*Math.sin(Math.PI*(.16+.80*t))**.7*s*(1+.16*noise(i*1.7,side,3));
            low.push([side*x,eye.y+arch-wide]); high.push([side*x,eye.y+arch+wide*.85]);
        }
        parts.push(patch(null,find,low,high,.0016,hex,{...headBones(h),shade:(j,i)=>1+.35*noise(j*1.9,i*2.3,side)}));
    }
    const {lash} = shape.parts, quads=lash.quads;
    const position=lash.position, index=triangles(quads), piece={position,index,normal:normalsOf(position,index),skinIndex:lash.skinIndex,skinWeight:lash.skinWeight};
    // The lower lashes hardly show.
    const upper=p.sex==="female" ? "#120d0b" : "#33251f", under=new Color(p.skinColor).multiplyScalar(p.sex==="female" ? .22 : .42);
    parts.push(dye(piece,upper,{pattern(color,x,y) {if (y<eye.y+.001*s) color.copy(under);}}));
    return join(parts);
}

// ---- Hair.
const STYLES = {
    short: {top:.017, side:.0075, nape:.0045, locks:900, long:.046, sideLong:.026, wide:.0072, sweep:[.35,.75], rough:.22},
    swept: {top:.018, side:.009, nape:.007, locks:760, long:.075, sideLong:.050, wide:.0080, back:true, rough:.16},
    crop: {top:.0045, side:.003, nape:.0015, locks:0, rough:.2},
    curly: {top:.026, side:.016, nape:.010, locks:900, long:.030, sideLong:.026, wide:.0095, curl:1, rough:1},
    bob: {top:.016, side:.012, nape:.012, locks:760, long:.17, sideLong:.15, wide:.0100, fall:.215, part:.35, rough:.2},
    long: {top:.016, side:.012, nape:.014, locks:760, long:.40, sideLong:.38, wide:.0115, fall:.44, part:.35, rough:.25},
    ponytail: {top:.010, side:.007, nape:.007, locks:700, long:.10, sideLong:.08, wide:.0080, tied:[-.02,-.108], rough:.12},
    bun: {top:.010, side:.007, nape:.007, locks:700, long:.10, sideLong:.08, wide:.0080, tied:[.055,-.105], rough:.12},
};
export function makeHair(h, p, outer, hat) {
    const style=STYLES[p.hairStyle], parts=[], {center,skull,s,eye} = h, field=hairField(h,p), tone="#"+new Color(p.hairColor).getHexString();
    const brim = hat ? eye.y+.052*s : 9;
    const thin = p.sex==="male" ? 1-.55*smoothstep(p.age,40,85) : 1-.2*smoothstep(p.age,50,90);
    if (style) {
        const thick=(way,f)=>{const up=smoothstep(way.y,-.25,.75), rear=smoothstep(-way.z,-.2,.8); return lerp(lerp(style.side,style.nape,rear*(1-up)),style.top*thin,up)*s*smoothstep(f,-.002,.020*s)*(hat ? .55 : 1);};
        // First a solid cap, a little darker, so that no skin shows between the locks.
        const wide=96, tall=36, rows=Array.from({length:tall+1},(_,j)=>Array.from({length:wide},(_,i)=>{
            const el=lerp(degToRad(-58),Math.PI/2-.0001,(j/tall)**.9), a=i/wide*TAU, way=V(Math.sin(a)*Math.cos(el),Math.sin(el),Math.cos(a)*Math.cos(el)), r=skull(way), at=way.clone().multiplyScalar(r).add(center), f=field(at.x,at.y,at.z);
            const grain=style.rough*.0022*s*noise(i*.8,j*.24,1)+(style.curl ? .006*s*noise(i*.55,j*.9,2) : 0);
            return Object.assign(at.addScaledVector(way,thick(way,f)*.80+grain*smoothstep(f,0,.02)-.0012*(1-smoothstep(f,-.001,.004))),{f});
        }));
        const flat=Float32Array.from(rows.flat().map(q=>q.f)), cap=sheet(null,rows,tone,{closed:true,...headBones(h),shade:(j,i)=>(p.hairStyle==="crop" ? .95 : .84)+.18*noise(i*1.3,j*.35,4)});
        parts.push(cut({...cap,f:flat},i=>Math.min(flat[i],brim-cap.position[i*3+1])));
        parts.push(...locks(h,style,{field,thick,outer,brim,tone,p}));
        if (p.hairStyle==="ponytail" || p.hairStyle==="bun") parts.push(...tied(h,style,p,outer,tone));
    }
    if (p.beard==="beard" || p.beard==="mustache") {
        const beard=beardField(h,p), {position,skinIndex,skinWeight} = h.skin, full=p.beard==="beard", bare=h.skin.lips;
        const flat=Float32Array.from({length:h.skin.count},(_,i)=>h.own[i]>.3 ? beard(position[i*3],position[i*3+1],position[i*3+2])-(bare[i]>.35 && Math.abs(position[i*3+1]-(h.nose.y-.036*s))<.020*s ? .02 : 0) : -.1);
        const raised=Float32Array.from(position); for (let i=0;i<h.skin.count;i++) if (flat[i]>-.02) {const q=i*3, up=(full ? .0075 : .0050)*s*smoothstep(flat[i],0,.014)*(1+.45*noise(position[q]*130,position[q+1]*60,position[q+2]*130))+(flat[i]>0 ? .0006 : -.002); for (let k=0;k<3;k++) raised[q+k]+=h.normal[q+k]*up; raised[q+1]-=up*.5;}
        const piece=cut({position:raised,index:h.index,skinIndex,skinWeight,flat},i=>flat[i]); piece.normal=normalsOf(piece.position,piece.index); piece.shade=Float32Array.from({length:piece.position.length/3},(_,i)=>.92+.4*noise(piece.position[i*3]*240,piece.position[i*3+1]*70,piece.position[i*3+2]*240));
        parts.push(dye(piece,tone));
    }
    return parts.length ? join(parts) : null;
}
/** Locks: flat tapered strands that lie on the cap and run the way the hair is combed. */
function locks(h, style, {field,thick,outer,brim,tone}) {
    const {center,skull,s,chin,eye} = h, base=new Color(tone), position=[], color=[], index=[], soft=[], whorl=V(.16,.92,-.36).normalize(), tie=style.tied && V(0,center.y+style.tied[0]*s,center.z+style.tied[1]*s);
    for (let n=0;n<style.locks;n++) {
        // Even places on the sphere, moved a little.
        const y=1-(n+.5)/style.locks*1.62, turn=n*2.39996+.35*noise(n*.7,2,1), r0=Math.sqrt(Math.max(0,1-y*y)), way=V(Math.sin(turn)*r0,y,Math.cos(turn)*r0), first=way.clone().multiplyScalar(skull(way)).add(center);
        const f0=field(first.x,first.y,first.z);
        if (f0<.001 || first.y>brim-.004) continue;
        const top=smoothstep(way.y,.05,.75), length=lerp(style.sideLong,style.long,top)*s*(1+.35*noise(n*1.31,5,2)), rows=style.fall ? 9 : 5, size=length/rows, jitter=noise(n*.93,8,3), away=noise(n*1.7,1,6), points=[], normals=[];
        const at=way.clone(), lay=V(0,0,0); let spot=first.clone(), free=false;
        for (let k=0;k<=rows;k++) {
            const t=k/rows;
            if (!free) {
                if (k && !style.fall && field(spot.x,spot.y,spot.z)<-.003*s) {points.push(points.at(-1).clone()); normals.push(normals.at(-1)); continue;}
                const r=skull(at); spot=at.clone().multiplyScalar(r).add(center);
                const f=field(spot.x,spot.y,spot.z), rise=thick(at,Math.max(f,.012*s))*(.70+.42*Math.sin(Math.PI*Math.min(1,t*1.15))+.18*jitter)+.0012;
                points.push(spot.clone().addScaledVector(at,rise)); normals.push(at.clone());
                // The way the hair runs here, along the head.
                if (tie) {if (at.z>-.30) lay.set(at.x*.12,at.z>.2 ? .5 : -.05,-1); else lay.copy(tie).sub(spot);}
                else {
                    lay.copy(at).sub(whorl);
                    if (style.back) lay.set(at.x*.35,-.10-.5*(1-top),-1);
                    else if (style.part!==undefined) lay.set((at.x>style.part*.12 ? 1 : -1)*(.55+.45*top),-1.15+.35*top,-.32*(1-top)-.12);
                    else if (style.sweep) lay.addScaledVector(V(1,0,0),style.sweep[1]*top).addScaledVector(V(0,0,1),style.sweep[0]*top*smoothstep(at.z,-.5,.4));
                    if (style.curl) lay.set(noise(n*3.1,k*.9,1),noise(n*2.3,k*.9,7),noise(n*1.9,k*.9,4));
                }
                // Hair at the edge of the face runs back, not over the eyes.
                const turn=Math.abs(Math.atan2(spot.x-center.x,spot.z-center.z));
                if (k && (style.fall ? turn<1.45 : f<.004*s && turn<1.0)) lay.z-=style.fall ? 1.5*smoothstep(1.55-turn,0,.7)*(1-top*.4) : 0;
                lay.addScaledVector(V(jitter,away,-jitter),.05+style.rough*.40).projectOnPlane(at).normalize();
                at.addScaledVector(lay,size/r).normalize();
                if (tie && spot.distanceTo(tie)<.03*s) {points.push(...Array.from({length:rows-k},()=>tie.clone())); normals.push(...Array.from({length:rows-k},()=>at.clone())); break;}
                // Long hair leaves the head below the widest part of the skull.
                if (style.fall && at.y<-.02 && turn>1.25) free=true;
            } else {
                const last=points.at(-1), side=last.x<0 ? -1 : 1, down=last.clone(); down.y-=size;
                const low=smoothstep(eye.y-down.y,.0,.16*s);
                down.x+=(.006*jitter-side*.0035*low)*s; down.z+=(.003*away-.004*low)*s;
                // Behind the shoulders, and outside the clothes.
                if (down.y<chin.y+.035*s && style.fall>.3) {
                    down.x*=.972;
                    const back=outer(clamp(down.x,-.15,.15),down.y,.010+.010*(1+away)); down.z=Math.max(last.z-.026*s,Math.min(down.z-.010*s,back.z));
                }
                if (down.y<eye.y-(style.fall+.03*jitter)*s) {down.copy(last); down.y-=.0015;}
                const n1=V(down.x-center.x,0,down.z-center.z).normalize(); points.push(down); normals.push(n1);
            }
        }
        const start=position.length/3, light=1+.16*noise(n*2.7,3,9), wide=style.wide*s*(1+.3*away);
        for (let k=0;k<=rows;k++) {
            const t=k/rows, run=points[Math.min(rows,k+1)].clone().sub(points[Math.max(0,k-1)]), across=run.cross(normals[k]).normalize(), w=wide*.5*Math.min(1,.55+t*2.2)*(1-.92*smoothstep(t,style.fall ? .80 : .35,1));
            for (const [u,lift] of [[-1,-.0022],[0,.0016],[1,-.0022]]) {
                const q=points[k].clone().addScaledVector(across,u*w).addScaledVector(normals[k],lift*s); position.push(...q.toArray());
                const shade=light*(u ? .90 : 1.05)*(.88+.16*Math.sin(Math.PI*Math.min(1,t+.2))); color.push(base.r*shade,base.g*shade,base.b*shade); soft.push(...normals[k].toArray());
            }
            if (k<rows) for (const j of [0,1]) {const a=start+k*3+j; index.push(a,a+1,a+3,a+1,a+4,a+3);}
        }
    }
    if (!index.length) return [];
    const count=position.length/3, piece={position:Float32Array.from(position),color:Float32Array.from(color),index:Uint32Array.from(index),skinIndex:new Uint8Array(count*4),skinWeight:new Float32Array(count*4)};
    piece.normal=normalsOf(piece.position,piece.index);
    for (let i=0;i<count;i++) {piece.skinIndex[i*4]=h.HEAD; piece.skinWeight[i*4]=1;}
    // Point the normals away from the head, whichever way a lock turns.
    for (let i=0;i<count*3;i+=3) {const out=(piece.position[i]-center.x)*piece.normal[i]+(piece.position[i+1]-center.y+.04)*piece.normal[i+1]+(piece.position[i+2]-center.z)*piece.normal[i+2]; const flip=out<0 ? -1 : 1, q=V(...[0,1,2].map(k=>piece.normal[i+k]*flip*.40+soft[i+k]*.60)).normalize(); piece.normal.set(q.toArray(),i);}
    return [style.fall ? fallBones(h,piece) : piece];
}
function tied(h, style, p, outer, tone) {
    const {center,s,chin} = h, root=V(0,center.y+style.tied[0]*s,center.z+(style.tied[1]-.004)*s), out=[];
    if (p.hairStyle==="bun") {
        const rows=Array.from({length:10},(_,j)=>{const a=-Math.PI/2+Math.PI*j/9; return Array.from({length:20},(_,i)=>{const b=i/20*TAU, r=(.036+.003*Math.sin(b*3+a*4))*s; return V(Math.cos(a)*Math.cos(b)*r,Math.cos(a)*Math.sin(b)*r,-Math.sin(a)*r*.75).add(root).add(V(0,0,-.018*s));});});
        return [sheet(null,rows,tone,{closed:true,...headBones(h),shade:(j,i)=>.95+.25*Math.sin(i*2.2+j*1.7)})];
    }
    const path=Array.from({length:12},(_,k)=>{const t=k/11, y=root.y+(.018*Math.sin(Math.PI*Math.min(1,t*3))-.27*t**1.25)*s, q=V(.006*Math.sin(t*5)*s,y,root.z-(.045*Math.sin(Math.PI*Math.min(1,t*1.6+.1))+.01)*s); if (y<chin.y+.03*s) q.z=Math.min(q.z,outer(0,y,.030*s).z); return {q,r:(.013+.019*Math.sin(Math.PI*Math.min(1,.12+t*.72))*(1-.75*smoothstep(t,.75,1)))*s};});
    const rows=path.map(({q,r},k)=>Array.from({length:18},(_,i)=>{const b=i/18*TAU, u=r*(1+.13*Math.sin(b*5+k*.5)+.07*Math.sin(b*9-k)); return V(q.x+Math.cos(b)*u,q.y+Math.sin(b)*u*(k<3 ? 1 : .35),q.z-Math.sin(b)*u*(k<3 ? .4 : 1));}));
    out.push(fallBones(h,sheet(null,rows,tone,{closed:true,...headBones(h),shade:(k,i)=>.92+.28*Math.sin(i*1.9+k*.4)})));
    return out;
}

/** Glasses: two rims, a bridge and arms to the ears. */
export function makeGlasses(h) {
    const {eye,s,find} = h, z=Math.max(find(0,eye.y+.004*s).z,eye.z+.018*s)+.004*s, parts=[], tone="#1b1b1e";
    const tube=(points,r,closed)=>{
        const rows=points.map((q,i)=>{const n=points.length, a=points[closed ? (i+n-1)%n : Math.max(0,i-1)], b=points[closed ? (i+1)%n : Math.min(n-1,i+1)], run=b.clone().sub(a).normalize(), u=V(0,0,1).cross(run).normalize(), v=run.clone().cross(u); if (u.lengthSq()<.5) {u.set(1,0,0); v.set(0,1,0);} return Array.from({length:7},(_,k)=>q.clone().addScaledVector(u,Math.cos(k/6*TAU)*r).addScaledVector(v,Math.sin(k/6*TAU)*r));});
        if (closed) rows.push(rows[0]);
        parts.push(sheet(null,rows,tone,headBones(h)));
    };
    for (const side of [-1,1]) {
        tube(Array.from({length:28},(_,i)=>{const a=i/28*TAU, c=Math.cos(a), d=Math.sin(a), k=1/(Math.abs(c)**2.8+Math.abs(d)**2.8)**(1/2.8); return V(side*(eye.x+.002*s)+c*k*.0245*s,eye.y-.002*s+d*k*.0195*s,z-.10*Math.abs(c*k*.0245*s+side*eye.x)*.9);}),.0014*s,true);
        tube([V(side*.0565*s,eye.y+.008*s,z-.006*s),V(side*.070*s,eye.y+.008*s,z-.018*s),V(side*.079*s,eye.y+.007*s,eye.z-.040*s),V(side*.082*s,eye.y+.004*s,eye.z-.090*s)],.0017*s,false);
    }
    tube([V(-.0085*s,eye.y+.004*s,z),V(0,eye.y+.007*s,z+.002*s),V(.0085*s,eye.y+.004*s,z)],.0014*s,false);
    return join(parts);
}

/** Hats sit on the skull and the hair under them. */
export function makeHat(h, p) {
    if (p.hat==="none") return null;
    const {center,skull,s,eye} = h, tone=p.hatColor, parts=[], hair=p.hairStyle==="bald" || p.hairStyle==="crop" ? .004 : .009, bones=headBones(h);
    const dark="#"+new Color(tone).multiplyScalar(.55).getHexString();
    const base=eye.y+.050*s, wide=64;
    // A crown from the band up. `form` gives the distance outside the skull, by height from 0 to 1.
    const crown=(form,{tilt=.10,rows=20,shade}={})=>sheet(null,Array.from({length:rows+1},(_,j)=>Array.from({length:wide},(_,i)=>{
        const a=i/wide*TAU, t=j/rows, dir=V(Math.sin(a),0,Math.cos(a)), y0=base+tilt*Math.cos(a)*.10*s-.004*s, low=Math.asin(clamp((y0-center.y)/(.10*s),-.9,.9)), el=lerp(low,Math.PI/2,t), way=V(dir.x*Math.cos(el),Math.sin(el),dir.z*Math.cos(el));
        return way.multiplyScalar(skull(way)+(hair+form(t,a))*s).add(center);
    })),tone,{closed:true,...bones,shade});
    const edge=(piece,row=0)=>Array.from({length:wide},(_,i)=>V(...piece.position.subarray((row*wide+i)*3,(row*wide+i)*3+3)));
    const brim=(at,reach,{from=0,to=TAU,droop,thick=.0025*s,color=tone})=>{
        const n=Math.round((to-from)/TAU*wide), around=Array.from({length:n+1},(_,i)=>from+(to-from)*i/n), ring=[0,.35,.7,1], pick=a=>at[Math.round(((a/TAU)%1+1)%1*wide)%wide];
        const top=ring.map(t=>around.map(a=>{const q=pick(a), out=V(Math.sin(a),0,Math.cos(a)); return q.clone().addScaledVector(out,reach(a)*t).add(V(0,droop(a,t),0));}));
        const low=[...top].reverse().map(r=>r.map(q=>q.clone().add(V(0,-thick,0))));
        parts.push(sheet(null,[...top,...low],color,bones));
    };
    if (p.hat==="cap") {
        const c=crown((t,a)=>.006+.010*Math.sin(Math.PI*Math.min(1,t*1.4))*(.6+.4*Math.cos(a)),{tilt:.05,shade:(j,i)=>1-.14*Math.exp(-(((((i/wide*6)%1)-.5)/.05)**2))});
        parts.push(c); const at=edge(c);
        brim(at,a=>.076*s*Math.max(0,Math.cos(a*1.02))**.55,{from:-1.25,to:1.25,droop:(a,t)=>-(.012*t+.020*t*Math.sin(a)**2)*s,color:tone});
        parts.push(sheet(null,[0,.5,1].map(k=>Array.from({length:9},(_,i)=>{const top=center.y+skull(V(0,1,0))+(hair+.007)*s; return V(Math.cos(i/8*TAU)*.007*s*(1-k*.99),top+.004*s*Math.sin(k*1.4),center.z+Math.sin(i/8*TAU)*.007*s*(1-k*.99));})),dark,bones));
    } else if (p.hat==="beanie") {
        const c=crown((t,a)=>.007+.016*Math.sin(Math.PI*Math.min(1,.2+t*.9))**.8+.012*smoothstep(t,.75,1)+.0011*Math.sin(a*46),{tilt:-.15,shade:(j,i)=>1+.13*Math.sin(i/wide*TAU*46)});
        parts.push(c); const at=edge(c);
        parts.push(sheet(null,[[-.022,.001],[-.024,.006],[-.010,.011],[.014,.011],[.026,.006],[.024,.001]].map(([y,o])=>at.map((q,i)=>{const a=i/wide*TAU; return q.clone().add(V(Math.sin(a)*(o+.0012*Math.sin(a*46))*s,y*s,Math.cos(a)*(o+.0012*Math.sin(a*46))*s));})),tone,{closed:true,...bones,shade:(j,i)=>.93+.15*Math.sin(i/wide*TAU*46)}));
    } else if (p.hat==="sunhat") {
        const c=crown(t=>.008+.014*smoothstep(t,.3,.8),{tilt:.04}); parts.push(c); const at=edge(c);
        brim(at,()=>.080*s,{droop:(a,t)=>(-.020*t+.006*Math.sin(a*3+.8)*t)*s});
        parts.push(sheet(null,[[-.002,.0005],[.000,.003],[.020,.003],[.022,.0005]].map(([y,o])=>at.map((q,i)=>{const a=i/wide*TAU; return q.clone().add(V(Math.sin(a)*(o-.12*Math.max(0,y))*s,y*s,Math.cos(a)*(o-.12*Math.max(0,y))*s));})),dark,{closed:true,...bones}));
    } else {
        const c=crown((t,a)=>.020+.008*Math.sin(Math.PI*t)+.0055*Math.max(0,1-Math.abs(Math.sin(a))*(1.3+6*Math.cos(t*Math.PI/2)))*smoothstep(t,.15,.5),{tilt:.05}); parts.push(c); const at=edge(c);
        brim(at,a=>(.010+.034*Math.max(0,Math.cos(a))**1.5)*s,{droop:(a,t)=>-.010*t*s,thick:.004*s});
    }
    return join(parts);
}
