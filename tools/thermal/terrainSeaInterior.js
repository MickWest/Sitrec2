// Conservative inscribed spheres for the renderer's piecewise apparent sea.
// Each sphere is valid only out to its stated range and within this detector.
// Refraction need not preserve a physical sphere. The apparent surface is
// bounded directly from the exact Float32 table sampled by seaDepthFragment.
const eps=2**-23;
const angleError=2e-6;
const tableCache=new WeakMap();

function sphere(table,horizon,cap,minElevation,maxDistance) {
    const data=table.data,n=table.sampleCount;
    const sinH=Math.sin(horizon)-angleError;
    // For every sea ray its tabulated distance precedes the closest point
    // on the ray to the sphere centre (-C*up). Outside the sphere at the sea
    // point then means the ray must meet the sea before it enters the sphere.
    const C=maxDistance/(-Math.sin(horizon)-angleError)*1.00001;
    const t=Math.min(cap,-C*sinH);
    let B=-t*t-2*C*t*sinH; // no entry before the horizon, even above the sea
    const G=(q,d)=>-d*d-2*C*d*(Math.sin(horizon-q*q)-angleError);
    function interval(a,b,da,db) {
        if(!(b>a)) return;
        const slope=(db-da)/(b-a),dmax=Math.max(da,db);
        // The linear-interpolation error on [a,b] is <= max|G''|*(b-a)^2/8.
        // d is affine in q, and |sin|, |cos| <= 1.
        const second=8*C*Math.abs(slope)*b+4*C*dmax+8*C*dmax*b*b+2*slope*slope;
        B=Math.max(B,Math.max(G(a,da),G(b,db))+second*(b-a)*(b-a)/8);
    }
    const qLimit=Math.sqrt(Math.max(0,horizon-minElevation))+1e-5;
    const range=r=>r*(1+8*eps)+.002; // texel mix and ray-distance arithmetic
    for(let i=0;i<n;i++) {
        const a=data[4*i],end=i+1<n?data[4*i+4]:qLimit;
        if(a>=qLimit)break;
        if(!(end>a))continue;
        const b=Math.min(end,qLimit),A=range(data[4*i+1]);
        const D=A+(range(i+1<n?data[4*i+5]:data[4*i+1])-A)*(b-a)/(end-a);
        if((A<cap)!==(D<cap)){
            const q=a+(b-a)*(cap-A)/(D-A);
            interval(a,q,Math.min(A,cap),cap);interval(q,b,cap,Math.min(D,cap));
        }else interval(a,b,Math.min(cap,A),Math.min(cap,D));
    }
    return {cap,C,B:B+1};
}

export function terrainSeaInterior(table,camera,up,depthBits=16) {
    const m=camera.projectionMatrix.elements,horizon=table?.horizonRad,n=table?.sampleCount;
    // Bound inverse-projection roundoff for ordinary, narrow, centred detectors.
    // Other camera types and unusual horizons retain the general sea-cone test.
    if(!(n>=2 && n<=4096 && table.data?.length===4*n && horizon<-.0001 && horizon>-.12 &&
        m[0]>=10 && m[5]>=10 && m[1]===0 && m[4]===0 && m[8]===0 && m[9]===0 &&
        m[12]===0 && m[13]===0 && m[11]===-1 && m[15]===0 && camera.far>100 &&
        Math.abs(up.lengthSq()-1)<1e-5)) return null;
    // If the ray is negative, dividing by its length (>=1) can only raise it.
    const minSine=Math.max(-1,Math.min(0,-up.z-1.02*Math.abs(up.x/m[0])-1.02*Math.abs(up.y/m[5])-angleError));
    const minElevation=Math.asin(minSine)-angleError;
    const cached=tableCache.get(table);
    if(cached && cached.minElevation<=minElevation && cached.horizon===horizon &&
        cached.far===camera.far && cached.depthBits===depthBits) return cached;
    let max=0,q=-1;
    for(let i=0;i<n;i++){
        const Q=table.data[4*i],r=table.data[4*i+1];
        if(!(Q>q && r>0 && Number.isFinite(r) && Number.isFinite(Q))) return null;
        max=Math.max(max,r);q=Q;
    }
    if(table.data[0]!==0)return null;
    // On z>100 m this scales a point toward the eye by more than the required
    // log-depth difference. Include interpolation and both log-depth shaders.
    const delta=4/(2**depthBits-1)+16*eps;
    const scale=1-(1-Math.exp(-delta*Math.log1p(camera.far)))*1.02;
    const caps=[.125,.25,.5,.75,1,1.25].map(f=>max*f);
    caps.push(Infinity);
    const result={minElevation,horizon,far:camera.far,depthBits,scale,
        spheres:caps.map(cap=>sphere(table,horizon,cap,minElevation,max*(1+8*eps)+.002))};
    tableCache.set(table,result);return result;
}

function saturatedLift(d,lift) {
    const bend=lift.k*d*lift.invR/2,angle=bend/Math.hypot(1,bend/lift.maxBendRad);
    const z=d*angle;return z/Math.hypot(1,z/lift.maxLiftM);
}

function clippedBelow(values,index) {
    const count=index?.count??values.length/5;
    for(let i=0;i+2<count;i+=3){
        const a=5*(index?index.getX(i):i),b=5*(index?index.getX(i+1):i+1),c=5*(index?index.getX(i+2):i+2);
        if(Math.max(values[a+4],values[b+4],values[c+4])<0)continue;
        let polygon=[values.subarray(a,a+5),values.subarray(b,b+5),values.subarray(c,c+5)];
        // These are upper bounds on four signed clip-plane distances and on
        // convex sphere residual F, interpolated in triangle barycentric space.
        // Clipping their upper bounds retains a superset of all visible points.
        for(let j=0;j<4&&polygon.length;j++){
            const next=[];
            for(let k=0;k<polygon.length;k++){
                const v=polygon[k],w=polygon[(k+1)%polygon.length];
                if(v[j]>=0)next.push(v);
                if((v[j]<0)!==(w[j]<0)){
                    const s=v[j]/(v[j]-w[j]);
                    next.push(v.map((p,l)=>p+(w[l]-p)*s));
                }
            }
            polygon=next;
        }
        if(polygon.some(p=>p[4]>=-1e-7))return false;
    }
    return true;
}

export function terrainInsideSea(mesh,toView,projection,lift,sea,maxRange,width,height) {
    const interior=sea.interior;
    if(!interior)return false;
    const ball=interior.spheres.find(s=>s.cap>=maxRange+1);
    const {C,B}=ball,scale=interior.scale,up=sea.up,L=lift.up??up,m=toView.elements,p=projection;
    const pos=mesh.geometry.attributes.position;
    // Only allocate the clipping storage after encountering an uncertain vertex.
    let values=null,maximum=-Infinity;
    const fill=(i,record)=>{
        const a=pos.getX(i),b=pos.getY(i),c=pos.getZ(i);
        const x=m[0]*a+m[4]*b+m[8]*c+m[12],y=m[1]*a+m[5]*b+m[9]*c+m[13],z=m[2]*a+m[6]*b+m[10]*c+m[14];
        const error=r=>.0001+8*eps*(Math.abs(m[r]*a)+Math.abs(m[4+r]*b)+Math.abs(m[8+r]*c)+Math.abs(m[12+r]));
        const ex=error(0),ey=error(1),ez=error(2),norm=Math.hypot(x,y,z);
        let offset=0,delta=0;
        if(lift.k){
            const vertical=x*L.x+y*L.y+z*L.z,d=Math.hypot(x-vertical*L.x,y-vertical*L.y,z-vertical*L.z);
            const errorD=2*(ex+ey+ez)+16*eps*(norm+1),dHi=d+errorD;
            const errUp=Math.abs(L.x)*ex+Math.abs(L.y)*ey+Math.abs(L.z)*ez+8*eps*norm;
            // This shader branch returns exactly one for density. Unknown
            // profiles use the general swept bounds and keep their draw.
            if (!(lift.obsAlt<-.001 && lift.obsAlt+vertical+errUp+dHi*dHi*lift.invR*.500002<-.001))return NaN;
            offset=saturatedLift(d,lift);
            delta=Math.max(Math.abs(offset-saturatedLift(Math.max(0,d-errorD),lift)),
                Math.abs(offset-saturatedLift(dHi,lift)))+64*eps*(1+Math.abs(offset));
        }
        const X=x+L.x*offset,Y=y+L.y*offset,Z=z+L.z*offset;
        const dx=ex+delta*Math.abs(L.x)+4*eps*(1+Math.abs(X)+Math.abs(L.x*offset));
        const dy=ey+delta*Math.abs(L.y)+4*eps*(1+Math.abs(Y)+Math.abs(L.y*offset));
        const dz=ez+delta*Math.abs(L.z)+4*eps*(1+Math.abs(Z)+Math.abs(L.z*offset));
        if(-Z-dz<=100)return NaN;
        const Xs=X*scale,Ys=Y*scale,Zs=Z*scale;
        const guard=Math.abs(up.x)*dx+Math.abs(up.y)*dy+Math.abs(up.z)*dz+
            ((Math.abs(Xs)+dx)*dx+(Math.abs(Ys)+dy)*dy+(Math.abs(Zs)+dz)*dz)/C;
        const F=Xs*up.x+Ys*up.y+Zs*up.z+(Xs*Xs+Ys*Ys+Zs*Zs+B)/(2*C)+guard;
        if(record){
            const xc=p[0]*X,yc=p[5]*Y,w=-Z,wx=1+2/width,wy=1+2/height;
            const gx=Math.abs(p[0])*dx+wx*dz+16*eps*(Math.abs(xc)+Math.abs(w)+1);
            const gy=Math.abs(p[5])*dy+wy*dz+16*eps*(Math.abs(yc)+Math.abs(w)+1);
            const j=5*i;record[j]=xc+wx*w+gx;record[j+1]=-xc+wx*w+gx;
            record[j+2]=yc+wy*w+gy;record[j+3]=-yc+wy*w+gy;record[j+4]=F;
        }
        return F;
    };
    for(let i=0;i<pos.count;i++){
        const F=fill(i,values);if(!Number.isFinite(F))return false;
        maximum=Math.max(maximum,F);
        if(F>=0 && !values){
            values=new Float64Array(pos.count*5);
            for(let j=0;j<=i;j++)fill(j,values);
        }
    }
    return maximum<0 || clippedBelow(values,mesh.geometry.index);
}
