// Short-cabin maritime Cougar. Dimensions in metres, +Z forward, +X port.
// The 15.60 m and 3.05 m rotors give an 18.70 m swept envelope.
// The shell, fairings and optical head are visual approximations.
import * as T from "three";
import {airlineLettering} from "./airlineLiveries.js";
import {segments} from "./detail.js";
import {addThermalOutlet} from "./thermalTags.js";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";

const pi = Math.PI, tau = 2*pi, mix = T.MathUtils.lerp;
const vec = a => new T.Vector3(...a);
const power = (n,k) => Math.sign(n)*Math.abs(n)**k;

export function buildCougar(p) {
    const root = new T.Group(), propellers = [], thermalAnchors = [];
    const mat = (name,color,roughness=p.roughness,metalness=.12) =>
        new T.MeshStandardMaterial({name,color,roughness,metalness,side:T.DoubleSide});
    const paint=mat("Airframe",p.bodyColor), trim=mat("Upper fairings",p.accentColor);
    const seam=mat("Panel lines","#394551"), rubber=mat("Seals","#111821",.75);
    const alloy=mat("Machined metal","#a7b5c3",.34,.48), steel=mat("Shafts","#65717a",.3,.6);
    const glass=mat("Cockpit glazing","#153444",.13), roof=mat("Sun panes","#133239",.19);
    const tip=mat("Rotor markings","#f7c050"), white=mat("White markings","#f0efdf"), red=mat("Red markings","#c63e35");
    const blue=mat("Blue field","#1b407b"), blade=mat("Rotor blades","#2c333c");
    const rings=segments(p,32);
    function add(name,node,pos,parent=root) {
        node.name=name;
        node.position.set(...pos);
        parent.add(node);
        return node;
    }
    const group=(name,pos,parent)=>add(name,new T.Group(),pos,parent);
    const mesh=(name,geo,m,pos=[0,0,0],parent)=>add(name,new T.Mesh(geo,m),pos,parent);
    const box=(name,pos,size,m,parent,r=0)=>mesh(name,r?new RoundedBoxGeometry(...size,2,r):new T.BoxGeometry(...size),m,pos,parent);
    function oval(name,pos,size,m,parent) {
        const count = Math.max(...size)<.025 ? 8 : rings;
        const obj=mesh(name,new T.SphereGeometry(1,count,count/2),m,pos,parent);
        obj.scale.set(...size);
        return obj;
    }
    function rod(name,a,b,r,m,parent,r2=r,n=12) {
        const axis=vec(b).sub(vec(a));
        const part=mesh(name,new T.CylinderGeometry(r2,r,axis.length(),n),m,vec(a).lerp(vec(b),.5).toArray(),parent);
        part.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());
        return part;
    }
    function grid(name,m,rows,cols,point,parent) {
        const xyz=[],faces=[];
        for(let i=0;i<=rows;i++) for(let j=0;j<=cols;j++) {
            xyz.push(...point(i/rows,j/cols));
            if(i<rows && j<cols) {
                const a=i*(cols+1)+j,b=a+cols+1;
                faces.push(a,b,a+1,b,b+1,a+1);
            }
        }
        const g=new T.BufferGeometry();
        g.setAttribute("position",new T.Float32BufferAttribute(xyz,3));
        g.setIndex(faces); g.computeVertexNormals();
        return mesh(name,g,m,[0,0,0],parent);
    }
    // From nose to boom. Each row holds station, half width, floor, roof and cross-section exponent.
    const stations=[
        [7.05,.01,-.37,-.35,1],[6.98,.31,-.59,-.16,1],[6.81,.55,-.73,-.05,.95],
        [6.47,.76,-.87,.055,.9],[6.1,.87,-.935,.16,.89],[5.84,.934,-1.01,.44,.83],
        [5.48,1,-1.06,.86,.76],[5.24,1.04,-1.07,1.01,.71],[4.86,1.075,-1.08,1.1,.67],
        [4.16,1.1,-1.08,1.11,.65],[2.2,1.12,-1.08,1.11,.64],[.45,1.1,-1.07,1.09,.67],
        [-.12,1.06,-.97,1.06,.71],[-.7,.93,-.62,.99,.81],[-1.34,.68,-.22,.94,.91],
        [-1.88,.43,.13,.91,1],[-2.3,.36,.22,.91,1],[-4.8,.246,.54,1,1],
        [-5.78,.20,.67,1.06,1],[-6.32,.15,.81,1.11,1],[-6.48,.01,.96,.98,1]
    ];
    function section(z) {
        let i=1;
        while(i<stations.length-1 && z<stations[i][0])i++;
        const a=stations[i-1],b=stations[i],t=T.MathUtils.clamp((z-a[0])/(b[0]-a[0]),0,1);
        return a.map((v,j)=>mix(v,b[j],t));
    }
    const body=group("Cabin and boom",[0,0,0]);
    body.scale.set(p.diameter/2.24,p.diameter*p.bodyHeight/2.19,p.length/14.1);
    function skin(z,angle,s=1,extra=0) {
        const [,w,lo,hi,e]=section(z);
        return [s*(w+extra)*power(Math.cos(angle),e),(lo+hi)/2+((hi-lo)/2+extra)*power(Math.sin(angle),e),z];
    }
    const at=t=>{const f=t*(stations.length-1),i=Math.min(stations.length-2,Math.floor(f));return mix(stations[i][0],stations[i+1][0],f-i)};
    grid("Fuselage",paint,stations.length-1,rings*2,(u,v)=>skin(at(u),v*tau),body);
    function tube(name,points,r,m,parent=body) {
        const curve=new T.CatmullRomCurve3(points.map(vec));
        return mesh(name,new T.TubeGeometry(curve,Math.max(10,points.length+4),r,6),m,[0,0,0],parent);
    }
    function border(name,fn,r,m) {
        tube(name,Array.from({length:21},(_,j)=>fn(j/20)),r,m);
    }
    for(const z of [6.37,4.04,3.62,.31,-.35,-1.47,-2.15,-3.46,-4.85,-5.74])
        border("Skin joint",t=>skin(z,t*tau,1,.004),.008,seam);
    // Project glazing onto the same curved shell as the cabin. Use a separate gasket around each pane.
    function pane(name,m,fn) {
        grid(name,m,12,12,fn,body);
        for(const h of [0,1]) {
            border("Window seal",t=>fn(t,h),.021,rubber);
            border("Window seal",t=>fn(h,t),.021,rubber);
        }
    }
    for(const s of [-1,1]) {
        if(p.cockpit) {
            pane("Forward windshield",glass,(u,v)=>skin(mix(6.07,5.345,u)-.065*v,mix(.36+u*.24,1.558,v),s,.021));
            pane("Pilot side pane",glass,(u,v)=>skin(mix(5.85-.55*v,4.86,u),mix(-.12,.39,v),s,.02));
            pane("Pilot door glass",glass,(u,v)=>skin(mix(4.79,4.095,u),mix(-.115,.46,v),s,.02));
            pane("Chin window",glass,(u,v)=>skin(mix(6.04-.14*v,5.55,u),mix(-.75,-.215,v),s,.018));
            pane("Roof light",roof,(u,v)=>skin(mix(5.14,4.28,u),mix(.71,1.25,v),s,.02));
            rod("Wiper",skin(6.045,.92,s,.06),skin(5.56,.64,s,.065),.014,rubber,body);
        }
        for(const z of [5.36,4.045,3.5,1.50])border("Door joint",t=>skin(z,mix(-.8,.62,t),s,.009),.01,seam);
        if(p.windows)for(let j=0;j<p.windowCount;j++) {
            const z=mix(3.135,.23,j/Math.max(1,p.windowCount-1)),half=p.windowWidth*.5;
            const window=(u,v)=>skin(z+u*half,.125+v*p.windowHeight*.34,s,.022);
            const rim=t=>window(power(Math.cos(t*tau),.49),power(Math.sin(t*tau),.49));
            grid("Cabin window",glass,4,rings,(u,v)=>window(u*power(Math.cos(v*tau),.49),u*power(Math.sin(v*tau),.49)),body);
            border("Cabin glazing gasket",rim,.032,rubber);
        }
        for(const a of [-.66,.517])border("Sliding door rail",t=>skin(.22+3.36*t,a,s,.024),.022,steel);
        for(const z of [4.32,3.24])box("Recessed handle",skin(z,-.18,s,.025),[.045,.04,.195],rubber,body,.014);
        // Main gear fairings and flotation housings, wheels retracted in flight.
        oval("Sponson",[s*1.13,-.7,1.02],[.435,.407,1.52],paint,body);
        box("Float pack",[s*1.317,-.545,1.21],[.43,.39,2.11],trim,body,.157);
        for(const z of [.6,1.76])box("Float band",[s*1.335,-.545,z],[.44,.395,.071],seam,body,.021);
        oval("Wheel well",[s*1.2,-1.045,.94],[.232,.095,.46],rubber,body);
        if(p.gear)for(const z of [1.05,5.09]){
            const x=s*(z>4?.119:1.23),r=z>4?.206:.28;
            rod("Oleo",[x,-.96,z],[x,-1.59+r,z],.057,alloy,body);
            rod("Wheel",[x-.081,-1.6+r,z],[x+.081,-1.6+r,z],r,rubber,body,r,24);
            rod("Hub",[x-.085,-1.6+r,z],[x+.085,-1.6+r,z],r*.55,steel,body);
        }
        rod("Cabin step",[s*1.14,-.98,2.32],[s*1.14,-.98,3.47],.032,alloy,body);
        for(const z of [2.32,3.47])rod("Step stay",[s*.82,-.81,z],[s*1.14,-.98,z],.018,trim,body);
        // Surface lettering follows the taper to the rear of the sliding door.
        if(p.brandLivery !== "sitrec") {
            const paths=airlineLettering("ARMADA DE CHILE",.326,-.34,.124,14.1,s,1.16);
            for(const path of paths)for(let i=1;i<path.length;i++){
                const end=([u,y])=>skin(7.05-14.1*u,y,s,.015);
                rod("Cabin lettering",end(path[i-1]),end(path[i]),.012,rubber,body,.012,6);
            }
        }
        // Twin turboshaft housings, intake screen and rearward exhaust.
        const x=.653*s;
        oval("Engine fairing",[x,1.105,2.56],[.503,.513,1.87],trim,body);
        box("Engine cover",[x,1.156,2.52],[.909,.746,2.56],trim,body,.27);
        rod("Intake lip",[x,1.253,3.63],[x,1.253,4.05],.411,paint,body,.327,32);
        rod("Intake grille",[x,1.253,4.04],[x,1.253,4.067],.282,rubber,body,.282,32);
        for(let j=-3;j<=3;j++){
            const h=Math.sqrt(.277**2-(j*.071)**2);
            rod("Intake bar",[x+j*.071,1.253-h,4.071],[x+j*.071,1.253+h,4.071],.01,steel,body);
        }
        for(let j=0;j<11;j++)box("Cooling slot",[s*1.11,1.18,2.91-.056*j],[.015,.213,.023],rubber,body);
        const end=[s*.9,1.271,.548];
        rod("Tailpipe",[x,1.186,1.62],end,.34,steel,body,.27,32);
        const cavity=rod("Exhaust",end,[s*.905,1.273,.529],.237,rubber,body,.237,32);
        thermalAnchors.push(addThermalOutlet(body,{position:end,axis:[.21*s,.08,-1],radius:.22,engineIndex:thermalAnchors.length,cavity}));
        for(let i=0;i<14;i++)oval("Panel fastener",skin(4.025,-.67+.089*i,s,.014),[.012,.012,.012],alloy,body);
    }
    oval("Gearbox cowling",[0,1.239,2.65],[.65,.56,1.63],paint,body);
    // Swept, tapered tail pylon with a rounded leading edge.
    grid("Tail pylon",paint,10,rings,(u,v)=>[.164*Math.sin(tau*v)*(1-.39*u),.79+u*1.62,
        -5.85-.79*u+(.66-.25*u)*Math.cos(tau*v)],body);
    box("Fin cap",[0,2.39,-6.64],[.21,.063,.82],trim,body,.03);
    for(const s of [-1,1]) {
        const flag=(name,mat,a,b,c,d)=>grid(name,mat,4,8,(u,v)=>{
            const h=mix(a,b,u),z=mix(c,d,v);
            return [s*(.164*(1-.39*h)*Math.sqrt(1-z*z)+.01),.79+h*1.62,-5.85-.79*h+(.66-.25*h)*z];
        },body);
        flag("Ensign",red,.595,.72,-.69,.69);flag("Ensign",white,.72,.85,-.69,.69);flag("Canton",blue,.72,.85,.22,.69);
    }
    const stab=box("Stabilizer",[-.995,.95,-5.64],[2.31,.109,.72],paint,body,.05);
    stab.rotation.y=-.067;
    rod("Tail skid",[0,.73,-5.53],[0,.14,-6.801],.033,seam,body);
    rod("Tail stay",[0,.78,-6.03],[0,.14,-6.801],.025,seam,body);
    const mastZ=p.length*(.5-p.rotorPosition/100);
    const hubY=1.65+p.rotorHeight;
    rod("Rotor mast",[0,1.43*body.scale.y,mastZ],[0,hubY,mastZ],.112,alloy,root,.106,24);
    rod("Swashplate",[0,hubY-.29,mastZ],[0,hubY-.217,mastZ],.36,steel,root,.314,32);
    function rotor(name,center,diameter,count,tail){
        const mount=group(name+" mount",center);
        if(tail)mount.rotation.z=-pi/2;
        const hub=group(name,[0,0,0],mount);
        hub.userData={spinAxis:"y",spinSpeed:tail?134:27.7,spinDirection:tail?-1:1};
        propellers.push(hub);
        const k=diameter/15.6;hub.scale.setScalar(k);
        oval("Hub",[0,0,0],[.421,.203,.421],steel,hub);
        for(let j=0;j<count;j++){
            const a=group("Blade assembly",[0,0,0],hub);
            a.rotation.y=tau*j/count+pi*.175;
            rod("Grip",[.16,0,0],[.93,0,0],.139,alloy,a,.085);
            rod("Pitch link",[.32,-.241,-.09],[.64,.036,-.093],.024,steel,a);
            box("Blade root",[.865,0,0],[.41,.10,.255],seam,a,.033);
            const chord=tail?.66:.436;
            const wing=box("Rotor blade",[4.28,.105,0],[6.7,.057,chord],blade,a,.026);
            wing.rotation.z=.031;
            wing.rotation.x=.068;
            box("Painted blade tip",[7.714,.212,0],[.172,.055,chord],tip,a,.02);
        }
    }
    if(p.rotorLayout!=="none"){
        rotor("Main rotor",[0,hubY,mastZ],p.rotorDiameter,p.rotorBlades,false);
        rod("Tail rotor axle",[0,1.984,-6.554],[.393,1.984,-6.554],.089,steel,body);
        if(p.tailRotorStyle!=="none")rotor("Tail rotor",[.397,1.984*body.scale.y,-6.554*body.scale.z],p.rotorDiameter*p.tailRotorRatio/100,5,true);
    }
    if(p.sensorTurret) {
        // The yaw bearing carries the fork. Its horizontal axle carries the optical ball.
        const mount=group("Camera pedestal",[0,-.931*body.scale.y,6.032*body.scale.z]);
        box("Mount fairing",[0,.079,0],[.543,.266,.689],trim,mount,.103);
        rod("Azimuth bearing",[0,-.043,0],[0,-.14,0],.202,alloy,mount,.188,40);
        rod("Bearing seal",[0,-.14,0],[0,-.153,0],.187,rubber,mount,.187,40);
        const yaw=group("Camera azimuth",[0,-.148,0],mount);
        const tilt=group("Camera elevation",[0,-.23,0],yaw);
        yaw.userData.followLookCamera=!!p.cameraFollowsLook;
        for(const s of [-1,1]){
            box("Gimbal fork",[s*.196,-.111,-.019],[.051,.272,.151],paint,yaw,.021);
            rod("Trunnion",[s*.16,-.23,0],[s*.231,-.23,0],.082,trim,yaw,.078,24);
            rod("Axle cover",[s*.231,-.23,0],[s*.237,-.23,0],.055,alloy,yaw,.055,24);
        }
        // Terminate the spherical shell behind the flat lens plate.
        const head=oval("Optical head",[0,0,0],[.19,.192,.19],paint,tilt);
        const pos=head.geometry.getAttribute("position");
        for(let i=0;i<pos.count;i++)pos.setZ(i,Math.min(.65,pos.getZ(i)));
        head.geometry.computeVertexNormals();
        rod("Bezel",[0,0,.091],[0,0,.139],.166,seam,tilt,.15,48);
        rod("Face seal",[0,0,.139],[0,0,.143],.145,rubber,tilt,.145,48);
        const optics=[mat("IR window","#704d3a",.12,.35),mat("Optical window","#3081a4",.11,.44)];
        for(const [x,y,r,i] of [[-.053,.022,.074,0],[.075,.034,.048,1],[.056,-.06,.035,1],[-.02,-.088,.021,1]]){
            rod("Lens barrel",[x,y,.14],[x,y,.153],r,steel,tilt,r,32);
            rod("Lens ring",[x,y,.153],[x,y,.157],r*.925,rubber,tilt,r*.925,32);
            oval("Lens",[x,y,.157],[r*.823,.823*r,.007],optics[i],tilt);
            oval("Optical pupil",[x,y,.164],[r*.455,.455*r,.002],glass,tilt);
            oval("Coating reflection",[x-r*.294,y+r*.33,.167],[r*.16,.088*r,.002],alloy,tilt);
        }
        for(let i=0;i<12;i++)oval("Face screw",[.14*Math.cos(tau*i/12),.14*Math.sin(tau*i/12),.144],[.004,.004,.004],alloy,tilt);
    }
    root.updateMatrixWorld(true);
    const bounds=new T.Box3().setFromObject(root),size=bounds.getSize(new T.Vector3());
    const lightAnchors={cabinLeft:[1.54,-.55,1.53],cabinRight:[-1.54,-.55,1.53],wingLamps:{},
        tail:[0,2.36,-7.04],upper:[0,2.456,-6.63],nose:[0,-.976,6.5],gear:[0,-1.16,5.0]};
    for(const k of Object.keys(lightAnchors))if(Array.isArray(lightAnchors[k]))
        lightAnchors[k]=vec(lightAnchors[k]).multiply(body.scale).toArray();
    return {root,propellers,bounds,thermalAnchors,lightAnchors,stats:{size,wingspan:p.rotorDiameter,area:0,aspectRatio:0},
        brandSurface:(u,y,s)=>vec(skin(7.05-14.1*u,y*.86,s,.035)).multiply(body.scale).toArray()};
}
