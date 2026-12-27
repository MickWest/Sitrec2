// Four-legged animals from the tables in animalShapes.js: one smooth body, then the coat, mane, tail, ears and eyes.
import {BufferAttribute, BufferGeometry, Color, DoubleSide, Group, MathUtils, Mesh, MeshStandardMaterial, Vector3} from "three";
import {ANIMALS} from "./animalShapes.js";
import {chain, implicitSurface} from "./implicitSurface.js";
import {join, normalsOf} from "./personMesh.js";
import {noise} from "./personTailor.js";
import {tagThermalMesh, thermalSplit} from "./thermalTags.js";

const {clamp, lerp, smoothstep, degToRad} = MathUtils, TAU = Math.PI*2, V = (x,y,z) => new Vector3(x,y,z);

/** A mesh that does not move after it is built. */
function still(parent, name, surface, material) {
    const geometry = new BufferGeometry(), Index = surface.position.length/3>65535 ? Uint32Array : Uint16Array;
    geometry.setAttribute("position",new BufferAttribute(surface.position,3));
    geometry.setAttribute("normal",new BufferAttribute(surface.normal ?? normalsOf(surface.position,surface.index),3));
    geometry.setAttribute("color",new BufferAttribute(surface.color,3));
    geometry.setIndex(new BufferAttribute(Index.from(surface.index),1));
    const mesh = new Mesh(geometry,material);
    mesh.name = name; parent.add(mesh);
    return mesh;
}
const painted = (roughness, options={}) => new MeshStandardMaterial({color:"#ffffff",vertexColors:true,roughness,metalness:0,side:DoubleSide,...options});

/** Locks of hair: flat strips that taper to a point. Each has a root, a way to run, a length, a width and a color. */
export function strands(list) {
    const position=[], normal=[], color=[], index=[], roots=[];
    for (const {root,way,out,length,width,tone,rows=3,fall=0,bend=0,id=0} of list) {
        const start=position.length/3, at=root.clone(), run=way.clone().normalize(), across=V(0,0,0);
        for (let k=0;k<=rows;k++) {
            const t=k/rows, w=width*.5*Math.min(1,.55+t*1.6)*(1-.94*smoothstep(t,.35,1)), light=.86+.20*t;
            across.copy(run).cross(out).normalize();
            for (const u of [-1,0,1]) {
                const q=at.clone().addScaledVector(across,u*w).addScaledVector(out,u ? 0 : width*.16);
                position.push(q.x,q.y,q.z); const n=out.clone().addScaledVector(across,u*.45).normalize(); normal.push(n.x,n.y,n.z);
                color.push(tone[0]*light,tone[1]*light,tone[2]*light); roots.push(id);
            }
            if (k<rows) for (const j of [0,1]) {const a=start+k*3+j; index.push(a,a+1,a+3,a+1,a+4,a+3);}
            at.addScaledVector(run,length/rows); run.y-=fall/rows; run.x+=bend/rows; run.normalize();
        }
    }
    return {position:Float32Array.from(position),normal:Float32Array.from(normal),color:Float32Array.from(color),index:Uint32Array.from(index),roots};
}

// Turn part of the way around a pivot: up and down, then to the side.
function turned([x,y,z], [,py,pz], pitch, yaw) {
    const c=Math.cos(pitch), s=Math.sin(pitch), dy=y-py, dz=z-pz, z1=dz*c-dy*s, y1=dy*c+dz*s;
    return [x+Math.sin(yaw)*z1+(Math.cos(yaw)-1)*x,py+y1,pz+Math.cos(yaw)*z1-Math.sin(yaw)*x];
}

/** The limbs of an animal in its pose, in meters. */
function pose(p, T) {
    const elbow=T.front[2][1], drop=elbow*(1-p.legLength), S=p.height/(1-drop), Y=y=>y<elbow ? y*p.legLength : y-drop, wide=p.build, deep=1+.45*(p.build-1);
    const walking=p.pose==="walk", sitting=p.pose==="sit", tilt=sitting ? .80 : 0, pivot=[0,Y(.74),.30];
    const lean=([x,y,z])=>{const c=Math.cos(tilt), s=Math.sin(tilt), dy=y-pivot[1], dz=z-pivot[2]; return z<pivot[2]+.02 ? [x,pivot[1]+dy*c+dz*s,pivot[2]+dz*c-dy*s] : [x,y,z];};
    const trunk=T.trunk.map(([z,top,bottom,w])=>{const a=(top-bottom)/2*deep, q=lean([0,Y(top)-a,z]); return [...q,a,w*wide];});
    // The neck bends from its root. The head turns less than the neck, so that a grazing animal has its nose to the ground.
    const pitch=degToRad(p.headPitch), yaw=degToRad(p.headTurn), [rz,ry]=T.neck[0], root=[0,Y(ry),rz], reach=1+.38*smoothstep(-pitch,.4,1.8);
    const share=[0,.78,1,1];
    const neck=T.neck.map(([z,y,a,b],i)=>{const q=[0,root[1]+(Y(y)-root[1])*reach,rz+(z-rz)*reach]; return [...turned(q,root,pitch*share[i],yaw*share[i]*.6),a*lerp(1,wide,.5),b*lerp(1,wide,.6)];});
    const [hz,hy]=T.head[0], poll0=[0,root[1]+(Y(hy)-root[1])*reach,rz+(hz-rz)*reach], poll=turned(poll0,root,pitch,yaw*.6); const nod=pitch*.36;
    const head=([x,y,z])=>{
        // A longer or shorter muzzle starts in front of the eyes.
        const front=T.eye[0], along=z>front ? front+(z-front)*p.muzzle : z, q=turned([x,Y(y)-Y(hy),along-hz],[0,0,0],nod,yaw);
        return [poll[0]+q[0],poll[1]+q[1],poll[2]+q[2]];
    };
    const chains=[chain("trunk",trunk,.050),chain("neck",neck,.060),
        chain("head",T.head.map(([z,y,a,b])=>[...head([0,y,z]),a,b]),.045),chain("jaw",T.jaw.map(([z,y,a,b])=>[...head([0,y,z]),a,b]),.030)];
    // The four feet of a walk follow each other a quarter of a stride apart.
    const step=(row,side,lag)=>{
        const phase=((p.stridePhase+lag)%1+1)%1, down=.62, swing=phase>down ? (phase-down)/(1-down) : 0, dz=.21*(phase<down ? 1-2*phase/down : -1+2*smoothstep(swing,0,1)), lift=.10*Math.sin(Math.PI*swing);
        const top=row[0][1], length=top-row.at(-1)[1];
        return row.map(([z,y,a,b,x])=>{
            const u=clamp((top-y)/length,0,1), move=walking ? u**1.15 : 0, fold=walking ? lift*Math.sin(Math.PI*u)*1.1 : 0;
            return [side*x*lerp(1,wide,.7),Y(y)+(walking ? lift*u : 0),z+dz*move+(row===T.front ? fold : -fold*.6),a*lerp(1,wide,.4),b*lerp(1,wide,.4)];
        });
    };
    for (const side of [-1,1]) {
        const front=step(T.front,side,side>0 ? .25 : .75);
        let hind=step(T.hind,side,side>0 ? 0 : .5);
        if (sitting) {
            const hip=lean([hind[0][0],Y(T.hind[0][1]),T.hind[0][0]]), bones=[[hip[2]+.02,hip[1]+.02],[hip[2]+.15,hip[1]+.03],[hip[2]+.27,hip[1]+.05],[hip[2]+.14,.16],[hip[2]+.02,.065],[hip[2]+.14,.045],[hip[2]+.25,.040],[hip[2]+.31,.032]];
            hind=hind.map(([x,,,a,b],i)=>{const [z,y]=bones[Math.min(7,i)]; return [x*(i>1 ? 1.35 : 1.1),Math.max(y,a*.95),z,a,b];});
        }
        chains.push(chain(side>0 ? "front left" : "front right",front,.034),chain(side>0 ? "hind left" : "hind right",hind,.036));
    }
    const tail=T.tail.map(([z,y,a,b],i)=>{
        if (!sitting) return [walking ? .02*Math.sin(p.stridePhase*TAU)*i : 0,Y(y),z,a,b];
        const end=lean([0,Y(T.tail[0][1]),T.tail[0][0]]); return [.05*i,Math.max(a,end[1]*(1-i*.5)),end[2]-.09*i,a,b];
    });
    chains.push(chain("tail",tail,.030));
    if (T.udder && p.udder) chains.push(chain("udder",[[0,Y(T.udder[1]),T.udder[0]-.05,.075,.095],[0,Y(T.udder[1]-.015),T.udder[0]+.08,.060,.080]],.050));
    const scaled=chains.map(c=>({...c,blend:c.blend*S,points:c.points.map(q=>q.map(v=>v*S))}));
    return {S,Y,chains:scaled,head:q=>head(q).map(v=>v*S),trunk:trunk.map(q=>q.map(v=>v*S)),neck:neck.map(q=>q.map(v=>v*S)),tail:tail.map(q=>q.map(v=>v*S)),nod,yaw,pitch};
}

/** The color of the coat at a place on the body. */
function coat(p, T, body) {
    const base=new Color(p.coatColor), mark=new Color(p.markColor), pale=base.clone().lerp(new Color("#efe3cf"),.62), warm=base.clone().lerp(new Color("#b06a34"),.45), seed=p.markSeed*1.73, c=new Color(), {S}=body;
    const nose=new Color(p.groundKind==="cow" ? (p.pattern==="solid" ? "#2a2322" : "#b58a7c") : "#191514"), hoof=new Color("#2e2823"), pink=new Color("#c99a8c");
    return (x,y,z,n,part,t)=>{
        const u=x/S, v=y/S, w=z/S, leg=part.startsWith("front ") || part.startsWith("hind "), headed=part==="head" || part==="jaw", under=smoothstep(-n.y,-.10,.65);
        c.copy(base);
        if (p.pattern==="pale") c.lerp(pale,Math.max(part==="tail" ? 0 : under,leg ? .35*smoothstep(t,.3,.8) : 0,part==="jaw" ? .8 : 0));
        else if (p.pattern==="saddle") {
            const top=smoothstep(n.y+.35*noise(u*7,v*7,w*7+seed),-.30,.05); if (part==="trunk") c.lerp(mark,top); if (part==="neck") c.lerp(mark,top*.75); if (part==="tail") c.lerp(mark,.8*smoothstep(n.y,-.4,.3)+.2);
            if (part==="head") c.lerp(mark,.85*smoothstep(t,.45,.75));
        } else if (p.pattern==="patches") {
            const field=noise(u*4.1+seed,v*3.3+seed*.4,w*3.3)+.35*noise(u*9,v*9,w*9+seed); c.lerp(mark,(leg && t>.5) ? 0 : smoothstep(field,.02,.07));
            if (headed) c.lerp(mark,Math.abs(u)>.022+.01*noise(w*20,v*20,seed) ? 1 : 0);
        } else if (p.pattern==="points") {
            if (leg) c.lerp(mark,smoothstep(t,.38,.55)); if (headed) c.lerp(mark,.75*smoothstep(t,.75,1)); if (part==="tail") c.copy(mark);
        } else if (p.pattern==="face") {
            const low=part==="trunk" ? smoothstep(-n.y+.25*noise(w*6,u*6,seed),.55,.72) : 0; c.lerp(mark,Math.max(low,headed ? smoothstep(t+.06*noise(u*30,v*30,seed),.10,.18) : 0,leg ? smoothstep(t,.62,.68) : 0));
        } else if (p.pattern==="tabby") {
            const warp=.6*noise(u*6,v*6,w*6+seed), band=leg ? Math.sin(t*46+warp*3) : part==="tail" ? Math.sin(t*38) : headed ? Math.sin(u*95)*smoothstep(n.y,.1,.6) : Math.sin(w*34+warp*4+Math.abs(u)*9);
            c.lerp(pale,.55*under*(part==="tail" ? 0 : 1)); c.lerp(mark,.80*smoothstep(band,.15,.7)*(1-.8*under)); if (part==="trunk") c.lerp(mark,.6*Math.exp(-((u/.018)**2))*smoothstep(n.y,.3,.8));
        } else if (p.pattern==="grizzled") {
            c.lerp(warm,leg ? .75*smoothstep(t,.15,.5) : headed ? .45 : .12); c.lerp(pale,.85*under*(part==="tail" ? .3 : 1)+(part==="jaw" ? .5 : 0));
            c.lerp(mark,(part==="trunk" || part==="neck") ? .50*smoothstep(n.y+.7*noise(u*30,v*30,w*30),-.1,.9) : 0); if (part==="tail") c.lerp(mark,smoothstep(t,.72,.92)+.25*smoothstep(n.y,0,.8));
        }
        else if (p.pattern==="white") {
            c.lerp(mark,Math.max(part==="trunk" ? smoothstep(-n.y,.55,.85) : 0,part==="jaw" ? .9 : 0,part==="neck" ? .85*smoothstep(-n.y+.4*n.z,.45,.8)*smoothstep(t,.3,.7) : 0,part==="tail" ? smoothstep(-n.z*-1-n.y,.2,.6) : 0,leg ? .7*smoothstep(Math.abs(u)<.07*1 ? 1 : 0,0,1)*(1-smoothstep(t,.35,.6)) : 0));
            if (part==="head") c.multiplyScalar(1-.25*smoothstep(n.y,.4,.9)*(1-t));
        } else if (p.pattern==="muzzle") {if (headed) c.lerp(mark,part==="jaw" ? .75*smoothstep(t,.3,.7) : .85*smoothstep(t,.52,.70));
        } else if (p.pattern==="mask") {
            // A black band across the eyes with pale lines above and below it, and dark rings on the tail.
            const eyeAt=body.head([0,T.eye[1],T.eye[0]]), dy=(y-eyeAt[1])/S, near=headed && z>eyeAt[2]-.13*S;
            c.lerp(pale,.45*under);
            if (headed) {c.lerp(pale,near ? .85*Math.exp(-(((dy-.062)/.026)**2))+.8*smoothstep(-dy,.045,.075) : .15); c.lerp(mark,near ? Math.exp(-(((dy+.004)/.040)**4))*(.35+.65*smoothstep(Math.abs(u),.008,.03)) : 0); c.lerp(mark,.8*Math.exp(-((u/.016)**2))*smoothstep(t,.35,.6)*smoothstep(n.y,.0,.5));}
            if (part==="tail") {c.lerp(pale,.35); c.lerp(mark,.92*smoothstep(Math.sin(t*39),-.05,.35));} if (leg) c.lerp(mark,.55*smoothstep(t,.45,.8));
        }
        if (p.groundKind==="cougar" && part==="tail") c.lerp(mark,smoothstep(t,.88,.95));
        if (part==="udder") c.lerp(pink,.85);
        if (T.hooves && leg && t>.90) c.copy(hoof);
        if (T.hooves && headed && t>.93) c.lerp(nose,.9);
        c.multiplyScalar((1+.07*noise(u*40,v*40,w*40)+.06*noise(u*13,v*13,w*13))*(1-.22*under*(1-smoothstep(v,0,.5)*.4)));
        return c;
    };
}

function ears(p, T, body, tint) {
    const parts=[], {ear}=T, [length,width]=ear.size, [z0,y0,x0]=ear.at, style=p.earStyle;
    for (const side of [-1,1]) {
        const way=style==="up" ? V(side*.28,1,-.06) : style==="droop" ? V(side*.62,-.70,.10) : V(side*1,p.groundKind==="deer" ? .62 : .04,-.22), face=style==="up" ? V(side*.45,.05,1) : style==="droop" ? V(side*1,.3,.15) : V(side*.1,p.groundKind==="deer" ? .1 : -.25,1);
        way.normalize(); const across=V(0,0,0).crossVectors(way,face).normalize(), out=V(0,0,0).crossVectors(across,way).normalize(), rows=7, wide=7, position=[], color=[], index=[];
        const shift=style==="up" ? [0,0] : style==="droop" ? [.012,-.02] : [.0,-.025];
        for (let j=0;j<=rows;j++) {
            const t=j/rows, w=width*(style==="droop" ? .85*Math.sin(Math.PI*(.22+.70*t))**.7 : Math.sin(Math.PI*(.32+.66*t))**.85), bend=style==="droop" ? .30*Math.sin(t*2.2) : 0;
            for (let i=0;i<wide;i++) {
                const u=i/(wide-1)*2-1, cup=-(1-u*u)*w*.55*(1-t*.35), q=V(side*(x0*(style==="droop" ? 1.05 : 1)+shift[0]),y0+shift[1],z0).addScaledVector(way,(t*1.08-.08)*length).addScaledVector(across,u*w).addScaledVector(out,cup+bend*length*.35);
                position.push(...body.head(q.toArray()));
                const c=tint(...position.slice(-3),V(0,1,0),"head",0).clone().multiplyScalar(.95-.25*(1-Math.abs(u))*(1-t)); color.push(c.r,c.g,c.b);
            }
        }
        for (let j=0;j<rows;j++) for (let i=0;i<wide-1;i++) {const a=j*wide+i; index.push(a,a+1,a+wide,a+1,a+wide+1,a+wide);}
        parts.push({position:Float32Array.from(position),color:Float32Array.from(color),index:Uint32Array.from(index)});
    }
    for (const piece of parts) piece.normal=normalsOf(piece.position,piece.index);
    return parts;
}
/** A ball with colors in rings around its front, for eyes, noses and horns. */
export function ball(center, radius, rings, front, squash=[1,1,1]) {
    const position=[], normal=[], color=[], index=[], n=16, z=front.clone().normalize(), x=V(0,1,0).cross(z).normalize(), y=z.clone().cross(x), c=new Color();
    rings.forEach(([deg,tone],j)=>{const a=degToRad(deg); c.set(tone); for (let i=0;i<n;i++) {
        const b=i/n*TAU, q=V(0,0,0).addScaledVector(x,Math.sin(a)*Math.cos(b)).addScaledVector(y,Math.sin(a)*Math.sin(b)).addScaledVector(z,Math.cos(a));
        position.push(center[0]+q.x*radius*squash[0],center[1]+q.y*radius*squash[1],center[2]+q.z*radius*squash[2]); normal.push(q.x,q.y,q.z); color.push(c.r,c.g,c.b);
        if (j) {const k=(j-1)*n+i, m=(j-1)*n+(i+1)%n; index.push(k,k+n,m,m,k+n,m+n);}
    }});
    return {position:Float32Array.from(position),normal:Float32Array.from(normal),color:Float32Array.from(color),index:Uint32Array.from(index)};
}
/** Light that the back of the eye returns. It is bright only toward the lamp, so it is a control and not a fixed property. */
export const eyeMaterial = p => painted(.10,{side:DoubleSide,emissive:p.eyeShineColor,emissiveIntensity:p.eyeShine*2.4});

export function buildAnimal(p) {
    const T=ANIMALS[p.groundKind], root=new Group(), body=pose(p,T), {S,chains}=body, names=chains.map(c=>c.name);
    const skin=implicitSurface(chains,S*.0125*[1.6,1.25,1,.85,.72][(p.meshQuality ?? 3)-1]), tint=coat(p,T,body), count=skin.position.length/3, P=skin.position;
    // Feet are flat where they stand.
    for (let i=1;i<P.length;i+=3) P[i]=Math.max(0,P[i]);
    skin.normal=normalsOf(P,skin.index); skin.color=new Float32Array(count*3);
    const n=V(0,0,0), hair=[], shaggy=p.coatLength, tall=S*.115*shaggy, every=Math.max(1,Math.floor(count/(shaggy>.08 ? 3800 : 1)));
    for (let i=0;i<count;i++) {
        const v=i*3, part=names[skin.part[i]], t=skin.along[i]; n.set(skin.normal[v],skin.normal[v+1],skin.normal[v+2]);
        const c=tint(P[v],P[v+1],P[v+2],n,part,t); skin.color[v]=c.r; skin.color[v+1]=c.g; skin.color[v+2]=c.b;
        if (shaggy<=.08 || i%every) continue;
        const leg=/^(front|hind)/.test(part), brush=part==="tail" ? (T.brush ? 1.5 : .9) : 1, long=tall*brush*(leg ? 1-.80*smoothstep(t,.15,.45) : part==="head" ? .16+.35*(1-smoothstep(t,.0,.35)) : part==="jaw" ? .25 : part==="neck" ? 1.15 : .85)*(1+.35*noise(i*.37,2,1));
        if (long<S*.004 || (part==="head" && t>.35)) continue;
        const from=body.tail[0], to=body.tail.at(-1), way=part==="tail" ? V(to[0]-from[0],to[1]-from[1],to[2]-from[2]).normalize() : leg ? V(0,-1,-.25) : part==="head" || part==="neck" ? V(0,-.45,-1) : V(0,-.38,-1);
        way.x+=.16*noise(i*1.1,3,3); way.y+=.16*noise(i*1.7,4,5);
        const run=way.projectOnPlane(n).normalize().addScaledVector(n,.20+.10*noise(i,1,8)).normalize();
        hair.push({root:V(P[v],P[v+1],P[v+2]).addScaledVector(n,-S*.002),way:run,out:n.clone(),length:long,width:Math.max(S*.012,long*.34),tone:[c.r*(1+.14*noise(i*2.1,6,2)),c.g*(1+.14*noise(i*2.1,6,2)),c.b*(1+.14*noise(i*2.1,6,2))],fall:.25});
    }
    const hide=still(root,"Coat",skin,painted(.82));
    // For the infrared view, the face and the lower legs are surfaces of their own.
    thermalSplit(tagThermalMesh(hide,p),(_,vertex)=>{
        const part=names[skin.part[vertex]], t=skin.along[vertex];
        const leg=/^(front|hind)/.test(part);
        if (part==="udder") return "animal_skin";
        if (part==="jaw" || (part==="head" && t>.45)) return "animal_face";
        if (leg && t>.62) return "animal_legs";
        return (leg && t>.38) || (part==="head" && t>.2) ? "animal_thin_coat" : "animal_coat";
    });
    if (hair.length) {
        const fur=strands(hair); for (let i=1;i<fur.position.length;i+=3) fur.position[i]=Math.max(0,fur.position[i]);
        still(root,"Fur",fur,painted(.88));
    }
    still(root,"Ears",join(ears(p,T,body,tint)),painted(.85));

    // A mane along the crest of the neck, and a tail of long hair.
    const long=[], dark=new Color(p.pattern==="points" ? p.markColor : p.pattern==="patches" ? p.markColor : p.pattern==="pale" && p.groundKind==="horse" ? p.markColor : p.coatColor), tone=k=>{const f=.85+.28*noise(k*1.3,5,5); return [dark.r*f,dark.g*f,dark.b*f];};
    if (T.mane) {
        const crest=[...body.neck].map(q=>V(q[0],q[1],q[2])), run=crest.at(-1).clone().sub(crest[0]).normalize(), up=V(0,-run.z,run.y); if (up.z>0) up.negate();
        const top=T.neck.map(([,,a],i)=>crest[i].clone().addScaledVector(up,a*S*.97));
        for (let k=0;k<230;k++) {
            const f=(k+.5)/230*(top.length-1), j=Math.min(top.length-2,Math.floor(f)), at=top[j].clone().lerp(top[j+1],f-j); if (f<.35) continue;
            at.x+=S*.010*noise(k*.9,1,2);
            long.push({root:at,way:V(.75,.22,-.18+.1*noise(k,2,2)),out:V(.55,.75,-.1).normalize(),length:S*(.17+.05*noise(k*.7,3,1)),width:S*.020,tone:tone(k),rows:6,fall:2.2});
        }
        // The forelock lies between the ears.
        for (let k=0;k<26;k++) {const at=V(...body.head([.02*noise(k*2.1,1,1),T.head[0][1]+T.head[0][2]*.86,T.head[0][0]+.012])), end=V(...body.head([.02*noise(k*2.1,1,1),T.eye[1]+.01,T.eye[0]+.055])); long.push({root:at,way:end.sub(at),out:V(0,.6,.8),length:S*(.11+.03*noise(k,2,2)),width:S*.016,tone:tone(k+300),rows:4});}
        for (let k=0;k<190;k++) {const a=k*2.39996, r=S*.030*Math.sqrt((k+.5)/190), end=k%3 ? 1 : 0, from=body.tail[end]; long.push({root:V(from[0]+Math.cos(a)*r*.7,from[1]-S*.01*(k%5),from[2]-Math.abs(Math.sin(a))*r*.6),way:V(Math.cos(a)*.10,-.85,-.26),out:V(Math.cos(a),.15,-Math.abs(Math.sin(a))-.2).normalize(),length:S*(.50+.09*noise(k*.8,3,3)),width:S*.026,tone:tone(k+600),rows:7,fall:3.2,bend:.05*Math.cos(a)});}
    }
    if (p.groundKind==="cow") {const end=body.tail.at(-1); for (let k=0;k<46;k++) {const a=k*2.4; long.push({root:V(end[0]+Math.cos(a)*S*.008,end[1]+S*.05*(k%4)/4,end[2]+Math.sin(a)*S*.008),way:V(Math.cos(a)*.16,-1,Math.sin(a)*.16),out:V(Math.cos(a),0,Math.sin(a)),length:S*(.15+.03*noise(k,1,1)),width:S*.018,tone:tone(k),rows:4});}}
    if (long.length) still(root,"Mane and tail",strands(long),painted(.72));

    const [ez,ey,ex,er]=T.eye, eyes=[], iris=new Color(p.eyeColor), dimmer=iris.clone().multiplyScalar(.4);
    for (const side of [-1,1]) {
        const at=body.head([side*(ex-(T.hooves ? er*.35 : er*.15)),ey,ez-(T.hooves ? 0 : er*.75)]), out=body.head([side*(ex+.1),ey+.01,ez+(T.hooves ? .035 : .13)]).map((v,k)=>v-at[k]);
        eyes.push(ball(at,er*S*1.12,[[0,"#050505"],[24,"#050505"],[27,iris],[48,iris],[56,dimmer],[62,"#1a1412"],[120,"#120e0d"]],V(...out)));
    }
    still(root,"Eyes",join(eyes),eyeMaterial(p));
    if (!T.hooves) {const at=body.head([0,T.nose[1],T.nose[0]]); still(root,"Nose",ball(at,S*(p.groundKind==="cat" ? .022 : p.groundKind==="bear" ? .036 : .029),[[0,"#1b1614"],[60,"#1b1614"],[120,"#120f0e"],[180,"#120f0e"]],V(0,.2,1),[1.15,.85,.8]),painted(.35));}
    if (p.horns) {
        const parts=[]; for (const side of [-1,1]) {const rows=9, position=[], color=[], index=[], m=10; for (let j=0;j<=rows;j++) {const t=j/rows, r=.024*(1-.86*t), at=[side*(.055+.17*Math.sin(t*1.5)),T.head[0][1]+.055+.12*t*t,T.head[0][0]+.005+.05*t]; for (let i=0;i<m;i++) {const a=i/m*TAU; position.push(...body.head([at[0],at[1]+Math.cos(a)*r,at[2]+Math.sin(a)*r])); const f=lerp(.75,.18,smoothstep(t,.55,1)); color.push(f,f*.93,f*.80); if (j<rows) {const k=j*m+i, q=j*m+(i+1)%m; index.push(k,k+m,q,q,k+m,q+m);}}} parts.push({position:Float32Array.from(position),color:Float32Array.from(color),index:Uint32Array.from(index)});}
        for (const piece of parts) piece.normal=normalsOf(piece.position,piece.index);
        still(root,"Horns",join(parts),painted(.45));
    }
    if (p.antlers) {
        // Each beam curves out and forward, with three points that rise from it.
        const parts=[], tube=(points,r0,r1)=>{
            const m=8, position=[], color=[], index=[];
            points.forEach((q,j)=>{const t=j/(points.length-1), r=lerp(r0,r1,t), run=V(...points[Math.min(points.length-1,j+1)]).sub(V(...points[Math.max(0,j-1)])).normalize(), a=V(.3,.2,1).cross(run).normalize(), b=run.clone().cross(a);
                for (let i=0;i<m;i++) {const w=i/m*TAU; position.push(...body.head(V(...q).addScaledVector(a,Math.cos(w)*r).addScaledVector(b,Math.sin(w)*r).toArray())); const f=lerp(.30,.62,t); color.push(f,f*.82,f*.60); if (j) {const k=(j-1)*m+i, n1=(j-1)*m+(i+1)%m; index.push(k,k+m,n1,n1,k+m,n1+m);}}});
            const piece={position:Float32Array.from(position),color:Float32Array.from(color),index:Uint32Array.from(index)}; piece.normal=normalsOf(piece.position,piece.index); return piece;
        };
        const y0=T.head[0][1]+.055, z0=T.head[0][0]+.035;
        for (const side of [-1,1]) {
            const beam=t=>[side*(.030+.215*Math.sin(t*1.9)**1.0),y0+.30*t**.8,z0-.085*Math.sin(t*2.2)+.20*t*t], line=Array.from({length:12},(_,i)=>beam(i/11));
            parts.push(tube(line,.0165,.0050));
            for (const [t,tall] of [[.14,.085],[.45,.165],[.72,.130]]) {const q=beam(t); parts.push(tube([0,.35,.7,1].map(k=>[q[0]-side*.018*k,q[1]+tall*k,q[2]+.030*k]),.0110,.0025));}
        }
        still(root,"Horns",join(parts),painted(.6));
    }
    let low=Infinity;
    for (const {geometry} of root.children) {geometry.computeBoundingBox(); low=Math.min(low,geometry.boundingBox.min.y);}
    for (const {geometry} of root.children) geometry.translate(0,-low,0);
    return {root,propellers:[],lamps:[],stats:{height:p.height}};
}
export {painted,still};
