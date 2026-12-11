import assert from "node:assert/strict";
import {BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, InterleavedBuffer,
    InterleavedBufferAttribute, Mesh, PerspectiveCamera, Vector3, Vector4, Matrix4} from "three";
import {terrainScreenBounds} from "../tools/thermal/terrainBounds.js";

const W=320,H=200,radius=6371000;
function terrain(n=16, size=3000, skirt=false) {
    const p=[], index=[];
    for(let j=0;j<=n;j++) for(let i=0;i<=n;i++) {
        const x=size*(i/n-.5),z=size*(j/n-.5);
        p.push(x,skirt ? (j===0 ? 0 : -1000) :
            -(x*x+z*z)/(2*radius) + 7*Math.sin(i*.32)*Math.sin(j*.41),z);
        const k=j*(n+1)+i;
        if(i&&j) index.push(k,k-1,k-n-1,k-1,k-n-2,k-n-1);
    }
    const g=new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(p,3));
    g.setIndex(index);
    const mesh=new Mesh(g);mesh.position.set(0,radius,0);mesh.updateMatrixWorld();
    return mesh;
}
function settings(camera,k) {
    return {k,up:new Vector3(0,1,0).transformDirection(camera.matrixWorldInverse),
        invR:1/radius,invH:1/8300,obsAlt:camera.position.y-radius,maxBendRad:.035,maxLiftM:70000};
}
function cameraAt(x,y,z, pitch=0, yaw=0, roll=0, fov=1.7) {
    const camera=new PerspectiveCamera(fov,W/H,.1,3e7);
    camera.position.set(x,radius+y,z);
    camera.rotation.order="YXZ";camera.rotation.set(pitch,yaw,roll);
    camera.updateMatrixWorld();return camera;
}

// Analytic straight density and numerical quadrature of the curved density,
// independently of the implementation's bounds. Can also project an adversarial
// range of possible endpoint lifts to exercise the swept enclosure.
function displacement(p,s,mode=0) {
    if(!s.k) return p;
    const h=p.dot(s.up),d=p.clone().addScaledVector(s.up,-h).length(),
        curv=d*d*s.invR/2,hTarget=s.obsAlt+h+curv;
    const density=(a,b,t,sag=0)=>Math.exp(-Math.max(0,a+(b-a)*t-sag*t*(1-t))*s.invH);
    let direct=0,curved=0;
    for(let j=0;j<32;j++){const t=(j+.5)/32; direct+=2*(1-t)*density(s.obsAlt,hTarget,t)/32;}
    const sag=curv*(1-s.k*direct);
    for(let j=0;j<32;j++){const t=(j+.5)/32;curved+=2*(1-t)*density(s.obsAlt,hTarget,t,sag)/32;}
    const k=s.k*(curv*s.invH/4<.005?direct:curved),bend=k*d*.5*s.invR;
    let shift=d*bend/Math.hypot(1,bend/s.maxBendRad);
    shift/=Math.hypot(1,shift/s.maxLiftM);
    if(mode && Math.abs((Math.max(0,hTarget)-Math.max(0,s.obsAlt))*s.invH)>=.1)
        shift=mode*Math.min(s.maxLiftM,d*s.maxBendRad);
    return p.addScaledVector(s.up,shift);
}
function oracle(mesh,camera,s,mode=0) {
    const geo=mesh.geometry,position=geo.attributes.position;
    const mv=new Matrix4().multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld);
    const clip=Array.from({length:position.count},(_,i)=>{
        const p=new Vector3().fromBufferAttribute(position,i).applyMatrix4(mv);
        displacement(p,s,mode);
        return new Vector4(p.x,p.y,p.z,1).applyMatrix4(camera.projectionMatrix);
    });
    const planes=[p=>p.w-1e-7,p=>p.w+p.x,p=>p.w-p.x,p=>p.w+p.y,p=>p.w-p.y];
    const rect=[Infinity,Infinity,-Infinity,-Infinity];
    const index=geo.index,n=index?.count??position.count;
    for(let i=0;i+2<n;i+=3){
        let polygon=[0,1,2].map(j=>clip[index?index.getX(i+j):i+j]);
        for(const plane of planes){
            const next=[];
            for(let j=0;j<polygon.length;j++){
                const a=polygon[j],b=polygon[(j+1)%polygon.length],da=plane(a),db=plane(b);
                if(da>=0)next.push(a);
                if((da>=0)!==(db>=0)) next.push(a.clone().lerp(b,da/(da-db)));
            }
            polygon=next;
        }
        for(const p of polygon) {
            const x=(1+p.x/p.w)*W/2,y=(1+p.y/p.w)*H/2;
            rect[0]=Math.min(rect[0],x); rect[1]=Math.min(rect[1],y);
            rect[2]=Math.max(rect[2],x); rect[3]=Math.max(rect[3],y);
        }
    }
    return rect[0]===Infinity?[]:rect;
}
function compare(mesh,camera,s,mode=0) {
    const result=terrainScreenBounds(mesh,camera,W,H,s),ref=oracle(mesh,camera,s,mode);
    assert.ok(result,JSON.stringify({m:camera.projectionMatrix.elements, t:new Matrix4().multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld).elements,s,position:camera.position}));
    if(ref.length) {
        assert.equal(result.bounds.length,4);
        for(let j=0;j<2;j++) {
            assert.ok(result.bounds[j]<=ref[j]+1e-6,JSON.stringify({result,ref}));
            assert.ok(result.bounds[j+2]>=ref[j+2]-1e-6,JSON.stringify({result,ref}));
        }
    }
    const position=mesh.geometry.attributes.position;
    const mv=new Matrix4().multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld);
    for(let i=0;i<position.count;i++) {
        const p=new Vector3().fromBufferAttribute(position,i).applyMatrix4(mv);
        assert.ok(result.range[1]>=p.length()-1e-5);
        assert.ok(result.range[0]<=Math.max(0,-p.z)+1e-5);
    }
    return {result,ref};
}
test("tilted, cached main and skirt triangulation enclose clipped triangles at changing camera poses",()=>{
    let seed=827001,numVisible=0,numRejected=0;
    const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
    for(const skirt of [false,true]) {
        const mesh=terrain(13,4500,skirt);
        for(let i=0;i<90;i++) {
            const shallow=i%3===0;
            const camera=cameraAt((noise()-.5)*(shallow?500:4500),noise()*80+.1,
                shallow?noise()*1400:noise()*20000+3100,(noise()-.5)*.15,(noise()-.5)*.9,
                (noise()-.5)*1.8,noise()*7+.25);
            if(i%2)camera.setViewOffset(W,H,42,22,W-72,H-55);
            mesh.rotation.set((noise()-.5)*.1,noise()*.4,(noise()-.5)*.05);
            mesh.scale.set(.8+noise()*.5,.7+noise()*.6,.8+noise()*.5);mesh.updateMatrixWorld();
            const s=settings(camera,[0,.17,-.25][i%3]);
            const {result,ref}=compare(mesh,camera,s);
            numVisible+=!!ref.length;numRejected+=!result.bounds.length;
        }
    }
    assert.ok(numVisible>50 && numRejected>10,JSON.stringify({numVisible,numRejected}));
});
test("positive, negative and saturated refraction at long ranges and large terrain relief",()=>{
    const mesh=terrain(10,55000);
    const p=mesh.geometry.attributes.position;
    for(let i=0;i<p.count;i++)p.setY(i,2000*Math.sin(i*.11));p.needsUpdate=true;
    for(const distance of [32000,70000,200000]) for(const k of [-.8,.2]) for(const extreme of [0,-1,1]) {
        const c=cameraAt(0,170,distance,.002,0,.35,4);
        compare(mesh,c,settings(c,k),extreme);
    }
});
test("near-eye sea-level surface proves its horizon strip; fully out-of-view tile is removed",()=>{
    const mesh=terrain(16,12000),p=mesh.geometry.attributes.position;
    for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i);p.setY(i,-(x*x+z*z)/(2*radius));}
    p.needsUpdate=true;
    const c=cameraAt(0,17,400,0,0,0,1.4);
    assert.ok(compare(mesh,c,settings(c,.14)).result.bounds[3]<H*.65);
    mesh.position.x+=100000;mesh.updateMatrixWorld();
    assert.deepEqual(compare(mesh,c,settings(c,.14)).result.bounds,[]);
});
test("position edits, replaced buffers, index-only changes and interleaved-buffer updates invalidate cached bins",()=>{
    const mesh=terrain(1,1),g=mesh.geometry,c=cameraAt(0,16,0),s=settings(c,0);
    g.setAttribute("position",new Float32BufferAttribute([100,16,-100,102,15,-100,102,17,-100,0,16,-100,.2,15.6,-100,.2,16.4,-100],3));
    g.setIndex(new Uint16BufferAttribute([0,1,2],1));assert.deepEqual(compare(mesh,c,s).result.bounds,[]);
    g.index.set([3,4,5]);g.index.needsUpdate=true;assert.equal(compare(mesh,c,s).ref.length,4);
    const pos=g.attributes.position;
    for(let i=3;i<6;i++)pos.setX(i,100+i);pos.needsUpdate=true;
    assert.deepEqual(compare(mesh,c,s).result.bounds,[]);
    const data=new InterleavedBuffer(new Float32Array([0,16,-100,0,.2,16,-100,0,.2,15.9,-100,0]),4);
    g.setAttribute("position",new InterleavedBufferAttribute(data,3,0));g.setIndex([0,1,2]);
    assert.equal(compare(mesh,c,s).ref.length,4);
    for(let i=0;i<3;i++)g.attributes.position.setX(i,101);data.needsUpdate=true;
    assert.deepEqual(compare(mesh,c,s).result.bounds,[]);
});
test("unsupported projections, deformed meshes, unreadable geometry and unknown lift fail open",()=>{
    const mesh=terrain(),c=cameraAt(0,10,160),s=settings(c,.2);
    assert.equal(terrainScreenBounds(mesh,c,W,H,null),undefined);
    assert.equal(terrainScreenBounds(mesh,c,W,H,{...s,maxLiftM:0}),undefined);
    mesh.isSkinnedMesh=true;assert.equal(terrainScreenBounds(mesh,c,W,H,s),undefined);mesh.isSkinnedMesh=false;
    c.projectionMatrix.elements[3]=.1;
    assert.equal(terrainScreenBounds(mesh,c,W,H,s),undefined);c.updateProjectionMatrix();
    mesh.geometry.attributes.position.setY(0,NaN);mesh.geometry.attributes.position.needsUpdate=true;
    assert.equal(terrainScreenBounds(mesh,c,W,H,s),undefined);
});
test("analytic sea requires both a below-horizon cone and a farther depth; ties and unmasked sky survive",()=>{
    const c=cameraAt(0,21,0),s=settings(c,.176),geometry=new BufferGeometry(),mesh=new Mesh(geometry);
    mesh.position.set(0,radius,0);mesh.updateMatrixWorld();
    const cutoff={up:new Vector3(0,1,0),sinHorizon:-.00233,depth:z=>Math.log1p(z)/Math.log1p(8e8),
        maxSeaDepth:Math.log1p(18010)/Math.log1p(8e8)+4/65535};
    const testTriangle=(range,top,bottom,sea)=>{
        geometry.setAttribute("position",new Float32BufferAttribute([
            -range*.025,top+21,-range,range*.025,top+21,-range,0,bottom+21,-range],3));
        return terrainScreenBounds(mesh,c,W,H,s,sea).bounds;
    };
    assert.ok(testTriangle(90000,-650,-1250,null).length);
    assert.deepEqual(testTriangle(90000,-650,-1250,cutoff),[]);
    assert.ok(testTriangle(7000,-45,-100,cutoff).length);
    assert.ok(testTriangle(40000,10,-250,cutoff).length);
    assert.ok(testTriangle(18010,-125,-225,cutoff).length);
});

import {terrainSeaInterior, terrainInsideSea} from "../tools/thermal/terrainSeaInterior.js";

function testDepthTable(h=21,R=7680000) {
    const horizon=-Math.acos(R/(R+h));
    const qMax=Math.sqrt(horizon+.08),size=63;
    const range=q=>{
        const sin=Math.sin(horizon-q*q),k=h*(2*R+h),u=-(R+h)*sin;
        return k/(u+Math.sqrt(Math.max(0,u*u-k)));
    };
    const samples=Array.from({length:size},(_,i)=>{
        const q=qMax*(i/(size-1))**1.1;
        return [q,range(q),0,0];
    }).flat();
    return {data:Float32Array.from(samples),horizonRad:horizon,sampleCount:size};
}

test("each inscribed sea sphere begins behind the complete piecewise shader table, including capped ranges",()=>{
    const c=cameraAt(0,21,0,0,0,0,1.7),seaUp=new Vector3(0,1,.003).normalize();
    const table=testDepthTable(),shelf=terrainSeaInterior(table,c,seaUp,24);
    assert.ok(shelf);
    for(const {cap,C,B} of shelf.spheres){
        for(let j=0;j<table.sampleCount-1;j++){
            const [a,r]=table.data.subarray(4*j,4*j+2),[b,s]=table.data.subarray(4*j+4,4*j+6);
            for(let k=0;k<=30;k++){
                const t=k/30,q=a+t*(b-a),distance=(1-t)*r+t*s;
                if(table.horizonRad-q*q<shelf.minElevation)continue;
                for(const error of [-1.9e-6,0,1.9e-6]){
                    const sin=Math.sin(table.horizonRad-q*q)+error;
                    const disc=C*C*sin*sin-B;
                    if(disc>=0){
                        const enter=B/(-C*sin+Math.sqrt(disc));
                        if(enter<=cap)assert.ok(enter>=distance-.001,JSON.stringify({enter,distance,cap}));
                    }
                }
            }
        }
    }
    assert.equal(terrainSeaInterior(table,c,seaUp,24),shelf);
    const deformed=c.clone();deformed.projectionMatrix.elements[9]=.1;
    assert.equal(terrainSeaInterior(table,deformed,seaUp,24),null);
    assert.equal(terrainSeaInterior({...table,data:Float32Array.from([0,-1,0,0,.1,5,0,0]),sampleCount:2},c,seaUp),null);
});

test("a submerged triangle is removed, a coastal peak and an above-sea crossing remain visible",()=>{
    const c=cameraAt(0,21,0,0,0,0,1.7),seaUp=new Vector3(0,1,0),table=testDepthTable(),g=new BufferGeometry();
    const sea={up:seaUp,interior:terrainSeaInterior(table,c,seaUp,24)},mesh=new Mesh(g),mv=new Matrix4();
    const s={k:0},range=6500,width=140;
    const surface=-21-range*range/(7680000+Math.sqrt(7680000**2-range**2));
    function check(top,bottom,left=width){
        g.setAttribute("position",new Float32BufferAttribute([-left,top,-range,width,bottom,-range,0,bottom,-range+10],3));
        return terrainInsideSea(mesh,mv,c.projectionMatrix.elements,s,sea,Math.hypot(1.1*range,left),W,H);
    }
    assert.equal(check(surface-2,surface-2),true);
    assert.equal(check(surface+5,surface-2,20),false);
    assert.equal(check(4,surface-15,20),false);
    // A small island outside the frame cannot make this partially clipped triangle disappear if
    // the diagonal slope still has real above-sea points in the detector.
    assert.equal(check(surface+30,surface-2,1.2*width),false);
});
test("quadratic support reuse follows changing transforms, then invalidates on a raised coastal vertex",()=>{
    const g=terrain(6,600), table=testDepthTable(),pos=g.geometry.attributes.position;
    for(let i=0;i<pos.count;i++)pos.setY(i,-45+3*Math.sin(i));pos.needsUpdate=true;
    g.position.set(0,radius,-6500);g.updateMatrixWorld();
    for(let i=0;i<18;i++) {
        const c=cameraAt(i*.8,21+.1*Math.sin(i),i*.2,.00003*i,.00006*i,.00005*i,1.7);
        const u=new Vector3(0,1,0).transformDirection(c.matrixWorldInverse),s=settings(c,0);
        const sea={up:u,interior:terrainSeaInterior(table,c,u,24),sinHorizon:Math.sin(table.horizonRad),
            depth:z=>Math.log1p(z)/Math.log1p(c.far),maxSeaDepth:Math.log1p(18010)/Math.log1p(c.far)+4/65535};
        assert.equal(terrainScreenBounds(g,c,W,H,s,sea).bounds.length,0);
    }
    const c=cameraAt(0,21,0),s=settings(c,0),u=new Vector3(0,1,0);
    const sea={up:u,interior:terrainSeaInterior(table,c,u,24),sinHorizon:Math.sin(table.horizonRad),
        depth:z=>Math.log1p(z)/Math.log1p(c.far),maxSeaDepth:1};
    // A transform alone changes the upper polynomial and must restore the draw.
    g.position.y+=70;g.updateMatrixWorld();
    assert.ok(terrainScreenBounds(g,c,W,H,s,sea).bounds.length);
    g.position.y-=70;g.updateMatrixWorld();
    assert.deepEqual(terrainScreenBounds(g,c,W,H,s,sea).bounds,[]);
    pos.setY(24,45);pos.needsUpdate=true;
    assert.ok(terrainScreenBounds(g,c,W,H,s,sea).bounds.length);
});
