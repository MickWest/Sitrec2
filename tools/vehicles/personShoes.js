// Shoes from the shape of the foot, on a sole that follows its outline.
import {MathUtils, Vector3} from "three";
import {cut, join} from "./personMesh.js";
import {drape, dye, hemmed, onCloth, sheet} from "./personTailor.js";
import {soleOf} from "./personOutfits.js";

const {lerp, smoothstep} = MathUtils, TAU = Math.PI*2;
const LOOK = {
    sneakers: {top:-.012, tilt:.20, box:.40, sole:"#cfcbc0", laces:5, lace:"#d8d6d0"},
    boots: {top:.120, tilt:.05, box:.50, sole:"#2a2622", laces:8, lace:"#2b2723"},
    leather: {top:-.020, tilt:.16, box:.25, sole:"#1d1815", laces:3, lace:"#17130f", slim:true},
};
export function makeShoes(m, p) {
    const look=LOOK[p.shoes], s=m.s, sole=soleOf(p), ankle=m.rig.point("ankle"), ball=m.rig.point("ball"), parts=[], soles=[];
    const layer=drape(m,{trunk:false,ease:.004,gap:.0045,soften:3,folds:p.shoes==="boots" ? .5 : 0}), P=layer.position;
    const line=z=>ankle.y+look.top*s+look.tilt*(z-ankle.z);
    // Room above the toes, and a smooth front.
    let toe=-9, heel=9;
    for (let i=0;i<m.count;i++) if (P[i*3+1]<ankle.y) {toe=Math.max(toe,P[i*3+2]); heel=Math.min(heel,P[i*3+2]);}
    for (let i=0;i<m.count;i++) {
        const y=P[i*3+1], z=P[i*3+2];
        if (y<ankle.y+.02) P[i*3+1]=sole-.004+Math.max(0,y-sole+.004)*(1+look.box*smoothstep(z,ball.z-.05,toe-.02));
    }
    const upper=cut(layer,i=>line(P[i*3+2])-P[i*3+1]);
    parts.push(hemmed(dye(upper,p.shoeColor),.0045));
    if (p.shoes==="sneakers") {
        // A pale cap over the toes.
        const cap=cut(upper,i=>Math.min(upper.position[i*3+2]-(toe-.040*s),.030*s+sole-upper.position[i*3+1]));
        for (let i=0;i<cap.position.length;i++) cap.position[i]+=cap.normal[i]*.0016;
        if (cap.index.length) parts.push(dye(cap,look.sole));
    }
    const turned={position:new Float32Array(upper.position.length),normal:new Float32Array(upper.normal.length),index:upper.index};
    for (let i=0;i<upper.position.length;i+=3) for (const key of ["position","normal"]) {turned[key][i]=upper[key][i]; turned[key][i+1]=upper[key][i+2]; turned[key][i+2]=upper[key][i+1];}
    const above=onCloth(turned,1), place=(x,z,lift)=>{const q=above(x,z,lift); return new Vector3(q.x,q.z,q.y);}, bone=m.shape.bones.indexOf("ankle");
    for (const side of [-1,1]) {
        const bones=[[side>0 ? bone : bone+m.shape.sides,1]], near=[];
        for (let i=0;i<m.count;i++) if (P[i*3]*side>0 && P[i*3+1]<sole+.034) near.push([P[i*3],P[i*3+2]]);
        const cx=near.reduce((n,q)=>n+q[0],0)/near.length, cz=(toe+heel)/2, bins=72;
        const reach=Array.from({length:bins},(_,b)=>{const a=b/bins*TAU; return Math.max(...near.map(([x,z])=>(x-cx)*Math.sin(a)+(z-cz)*Math.cos(a)));});
        const size=Array.from({length:bins},(_,b)=>{let least=Infinity; for (let d=-17;d<=17;d++) least=Math.min(least,reach[(b+d+bins)%bins]/Math.cos(d*TAU/bins)); return least;});
        const ring=(o,y,spring=1)=>Array.from({length:bins},(_,b)=>{
            const a=b/bins*TAU, arch=Math.atan2(Math.sin(a*side+1.75),Math.cos(a*side+1.75)), r=size[b]+(o-.006*Math.exp(-arch*arch/.20))*s, z=cz+Math.cos(a)*r;
            return new Vector3(cx+Math.sin(a)*r,y+spring*.007*smoothstep(z,ball.z+.01,toe),z);
        });
        const lip=look.slim ? .003 : .0055, rows=[ring(-size[0]*.5/s,0),ring(-.005,0),ring(lip-.002,.003),ring(lip,sole*.55),ring(lip-.001,sole+.006),ring(-.004,sole+.008)];
        rows[0]=rows[0].map((_,b)=>new Vector3(cx+Math.sin(b/bins*TAU)*.004,0,cz+Math.cos(b/bins*TAU)*.05));
        const piece=sheet(m,rows,look.sole,{closed:true,bones});
        // Tread and edge are darker below a pale midsole.
        if (p.shoes==="sneakers") for (let i=0;i<bins*3;i++) for (let k=0;k<3;k++) piece.color[i*3+k]*=.28;
        soles.push(piece);
        const middle=z=>lerp(ankle.x,ball.x+.018*s,smoothstep(z,ankle.z,ball.z))*side;
        for (let k=0;k<look.laces;k++) {
            const z=lerp(ball.z-.020*s,ankle.z+(p.shoes==="boots" ? .030 : .050)*s,k/Math.max(1,look.laces-1)), w=lerp(.017,.021,k/look.laces)*s;
            if (k>4 && p.shoes==="boots") break;
            const run=[-1,-.6,-.2,.2,.6,1].map(t=>[middle(z)+t*w,z+t*.004*(k%2?1:-1)]);
            parts.push(sheet(m,run.map(([x,q])=>[[-.0030,0],[-.0018,.0040],[.0018,.0040],[.0030,0]].map(([o,lift])=>place(x,q+o,lift))),look.lace,{bones}));
        }
    }
    return {upper:join(parts),sole:join(soles),line};
}
