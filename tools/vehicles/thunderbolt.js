import * as THREE from "three";
import {sectionAt} from "./aircraftSections.js";
import {airlineLettering} from "./airlineLiveries.js";

const mix = THREE.MathUtils.lerp;
// Hand-fitted stations from the supplied three-view. Width and height are
// half sections relative to the cabin, center is the vertical offset.
const nose = [[0,.004,.008,-.77],[.046,.348,.32,-.657],[.108,.59,.457,-.55],
    [.18,.759,.535,-.466],[.41,.95,.72,-.278],[.64,1,.843,-.154],[1,1,.982,-.015]];
const aft = [[0,1,.982,-.015],[.127,1,1.034,.034],[.21,1,1.003,.028],[.422,.957,.845,.045],
    [.62,.79,.672,.023],[.8,.622,.568,-.036],[.921,.549,.514,-.075],
    [.965,.478,.44,-.091],[.991,.26,.24,-.09],[1,.003,.004,-.091]];
export function thunderboltSection(u,split) {
    return u<split ? sectionAt(nose,u/split) : sectionAt(aft,(u-split)/(1-split));
}

// The windscreen meets the bubble at a sloping bow. Its sill is lower
// at the front, following the rising shoulder of the nose.
export function thunderboltCanopy(p,start,end,halfWidth,{mesh,surface,bodyPoint,material,paint,dark}) {
    const R=p.diameter/2, H=R*p.bodyHeight;
    const glass=material("Smoke glass","#677f8e",{transparent:true,opacity:.51,roughness:.2,side:THREE.DoubleSide,depthWrite:false});
    const point=(u,v) => {
        const across=Math.sin(Math.PI*v);
        const station=mix(start,end,u);
        const width=halfWidth*(.7+.29*Math.sin(Math.PI*u))*(1-.28*u);
        const angle=Math.PI/2+(2*v-1)*width;
        const xyz=bodyPoint(station,angle,R*.014);
        const height=u<.34 ? u/.34 : Math.max(0,1-((u-.34)/.66)**1.66);
        xyz[1]+=H*p.canopyHeight*height*across**.78;
        return xyz;
    };
    mesh("Cockpit canopy",surface(50,28,point),glass);
    mesh("Cockpit sill",surface(36,16,(u,v)=>bodyPoint(mix(start,end,u),
        Math.PI/2+(2*v-1)*halfWidth*(.7+.29*Math.sin(Math.PI*u))*(1-.28*u),R*.011)),dark);
    const [,y,z]=point(.55,.5);
    const seat=mesh("Seat",new THREE.BoxGeometry(R*.65,H*.365,R*.38),dark);
    seat.position.set(0,y-H*.352,z);
    seat.rotation.x=-.215;
    const rest=mesh("Headrest",new THREE.BoxGeometry(R*.37,H*.19,R*.23),dark);
    rest.position.set(0,y-H*.176,z-R*.03);
    if (p.canopyFrame!=="none") {
        const half=Math.min(.06,p.cockpitPillar/(200*(end-start)*p.length));
        mesh("Canopy bow",surface(3,32,(s,t)=>{
            const v=point(.398-.054*Math.sin(Math.PI*t)+(2*s-1)*half,t);
            v[1]+=R*.013;
            return v;
        }),paint);
        for(const side of [-1,1]) mesh("Windscreen post",surface(20,2,(s,t)=>{
            const v=point(.354*s,.5+side*(.26+.015*t));
            v[1]+=R*.009;
            return v;
        }),paint);
    }
}

const gearPod = [[0,.012,.01,-.152],[.03,.47,.31,-.155],[.115,.87,.446,-.14],
    [.22,1,.57,-.107],[.34,1,.607,-.194],[.665,.846,.401,-.01],[.88,.46,.29,-.021],[1,.012,.007,.012]];
export function thunderboltWing(p,side,y,z,{mesh,surface,wingPaint,lowerPaint,dark,metal,rod}) {
    const span=p.span/2,c=p.rootChord,x=side*span*.298;
    if(p.wheelBulges) {
        mesh("Wing root fillet",surface(12,24,(s,t)=>{
            const a=t*2*Math.PI;
            return [x*s,y+c*(.083*Math.sin(a)-.058),z+c*(.443*Math.cos(a)-.235)];
        },side<0),wingPaint);
        mesh("Gear sponson",surface(36,28,(u,v)=>{
            const s=sectionAt(gearPod,u),a=v*2*Math.PI;
            const rounded=n=>Math.sign(n)*Math.abs(n)**.72;
            return [x+c*.106*s.width*rounded(Math.cos(a)),y+c*(s.center+s.height*rounded(Math.sin(a)))*.278-c*.034,
                z+c*(.592-1.23*u)];
        }),wingPaint);
        if (!p.gear) {
            const wheel=mesh("Tucked wheel",new THREE.CylinderGeometry(c*.157,c*.157,c*.131,32),dark);
            wheel.rotation.z=Math.PI/2;
            const axle=y-c*.13;
            wheel.position.set(x,axle,z+c*.295);
            rod("Wheel hub",[x-c*.067,axle,z+c*.295],[x+c*.067,axle,z+c*.295],c*.076,metal);
        }
    }
    // Slender fairings give the underside its broken outline.
    for(const s of [.071,.119,.192,.417,.548,.677]) {
        const lift=span*Math.max(0,s-.333)*Math.tan(p.dihedral*Math.PI/180);
        const front=z+c*.25-span*Math.max(0,s-.333)*Math.tan(p.sweep*Math.PI/180);
        const at=side*s*span;
        mesh("Wing fairing",surface(6,16,(u,v)=>[at+.017*c*Math.sin(v*2*Math.PI),
            y+lift-u*c*(s>.6 ? .19 : .201),front-c*(.24+.037*u+(.311-.038*u)*Math.cos(v*2*Math.PI))]),lowerPaint);
        if (s>.6) for (const offset of [-1,1]) {
            const xx=at+offset*c*.061, yy=y+lift-.19*c;
            rod("Fairing trim",[xx,yy,front-c*.604],[xx,yy,front+c*.266],c*.015,metal);
            rod("Fairing crossbar",[at,yy,front-c*.28],[xx,yy,front-c*.28],c*.016,lowerPaint);
        }
    }
}

export function thunderboltRoundel(project,{mesh,surface,marking}) {
    const graphite=marking("#374553"), white=marking("#d9dfe0");
    const disk=surface(36,3,(s,t)=>project(t*Math.cos(s*2*Math.PI),t*Math.sin(s*2*Math.PI),2));
    mesh("Roundel",disk,graphite);
    for(const side of [-1,1]) {
        mesh("Roundel bar",surface(6,3,(a,b)=>project(side*(.87+a*.825),.348*(2*b-1),1)),graphite);
        mesh("Roundel stripe",surface(6,3,(a,b)=>project(side*(1.034+a*.56),.171*(2*b-1),2)),white);
    }
    const corner=i=>{
        const theta=i*Math.PI/5,r=i%2 ? .338 : .885;
        return [Math.sin(theta)*r,Math.cos(theta)*r];
    };
    mesh("Roundel star",surface(10,3,(s,t)=>{
        const [x,y]=corner(Math.round(s*10));
        return project(t*x,t*y,3);
    }),white);
}

export function thunderboltTrim(p,{mesh,surface,bodyPoint,sidePoint,marking,paint,rod,skinStrokes}) {
    const R=p.diameter/2,H=R*p.bodyHeight,L=p.length;
    const seam=marking("#6a747d");
    const bay=mesh("Nose bay fairing",new THREE.BoxGeometry(R*.515,H*.52,L*.046),paint);
    bay.position.set(-R*.199,-H*1.008,L*.319);
    mesh("Nose glare panel",surface(32,16,(s,t)=>bodyPoint(.026+.08*s,
        Math.PI/2+(t*2-1)*(.23+.506*s),.009*R)),marking("#55636c"));
    for(const u of [.035,.137,.26,.31,.566,.708,.81,.938]) {
        mesh("Panel seam",surface(1,56,(s,t)=>bodyPoint(u+s*.00085,2*Math.PI*t,.006*R)),seam);
    }
    for(const side of [-1,1]) {
        const project=(u,h)=>sidePoint(u,h*H,side,.011*R);
        thunderboltRoundel((x,y,lift)=>sidePoint(.342+x*R*.425/L,H*(.36+y*.331),side,R*.009*lift),
            {mesh,surface,marking});
        skinStrokes("Nose lettering",airlineLettering("03",.097,-H*.505,H*.321,L,side),.035*R,side,marking("#374553"));
        for(const u of [.174,.226,.325,.398]) {
            mesh("Access panel",surface(8,16,(s,t)=>project(u+.018*s,-.523+.254*t)),marking("#939fa8"));
        }
        mesh("Tail stripe",surface(64,2,(s,t)=>project(.465+.42*s,-.064+.022*t),seam));
        for (const [at,tilt,h] of [[.766,.003,.55],[.789,.018,.382],[.806,.015,.51]]) {
            const blade=mesh("Ventral vane",new THREE.BoxGeometry(.043*R,h*H,L*.012),paint);
            blade.position.set(side*.153*R,-H*(.548+h*.41),L*(.5-at));
            blade.rotation.x=Math.atan(tilt*L/(h*H));
        }
    }
    const crown=bodyPoint(.39,Math.PI/2);
    const blade=mesh("Dorsal blade",new THREE.BoxGeometry(R*.042,H*.305,L*.014),paint);
    blade.position.set(0,crown[1]+.11*H,crown[2]);
    blade.rotation.x=.146;
}
