// For every physical vertex P=A*v+t, b·P + a|P|² is a quadratic polynomial
// in the original local vertex v. The maximum for new coefficients is bounded
// by its last measured maximum plus the support of the coefficient differences.
// Camera attitude may change without any geometric change to that polynomial.
const eps=2**-23;
const axes=["x","y","z"];
const value=(w,x,y,z)=>w[0]*x+w[1]*y+w[2]*z+w[3]*x*x+w[4]*y*y+w[5]*z*z+w[6]*x*y+w[7]*x*z+w[8]*y*z;

function below(shape,pos,key,m,bx,by,bz,a,bias) {
    const tx=m[12],ty=m[13],tz=m[14],cx=bx+2*a*tx,cy=by+2*a*ty,cz=bz+2*a*tz;
    const dot=(i,j)=>m[i]*m[j]+m[i+1]*m[j+1]+m[i+2]*m[j+2];
    const project=i=>cx*m[i]+cy*m[i+1]+cz*m[i+2];
    const w=[project(0),project(4),project(8),a*dot(0,0),a*dot(4,4),a*dot(8,8),
        2*a*dot(0,4),2*a*dot(0,8),2*a*dot(4,8)];
    const limits=shape.quadraticLimits;
    let constant=bias+bx*tx+by*ty+bz*tz+a*(tx*tx+ty*ty+tz*tz);
    // Bound double roundoff in forming and evaluating the expanded polynomial,
    // including nearly cancelling rotated dot products.
    const {x,y,z}=shape.localMax;
    const norm=1+Math.abs(tx)+Math.abs(ty)+Math.abs(tz)+
        [0,1,2].reduce((sum,r)=>sum+Math.abs(m[r])*x+Math.abs(m[r+4])*y+Math.abs(m[r+8])*z,0);
    constant+=1e-8+128*Number.EPSILON*(Math.abs(bias)+norm*(Math.abs(bx)+Math.abs(by)+Math.abs(bz)+Math.abs(a)*norm));
    const old=shape[key];
    if(old){
        let upper=constant+old.max;
        for(let i=0;i<9;i++)upper+=Math.abs(w[i]-old.w[i])*limits[i];
        if(upper<0)return true;
        const i=old.vertex;
        if(value(w,pos.getX(i),pos.getY(i),pos.getZ(i))+constant>=0)return false;
    }
    let max=-Infinity,vertex=0;
    for(let i=0;i<pos.count;i++){
        const v=value(w,pos.getX(i),pos.getY(i),pos.getZ(i));
        if(v>max){max=v;vertex=i;}
    }
    shape[key]={w,max,vertex};
    return max+constant<0;
}

export function cachedTerrainInsideSea(mesh,shape,toView,lift,sea,range) {
    if(!sea?.interior || range[0]<100 || range[1]>1.2e6 || (lift.k && lift.obsAlt>=-.001))return false;
    const m=toView.elements,up=sea.up,L=lift.up??up,s=sea.interior.scale;
    const {x,y,z}=shape.localMax;
    shape.quadraticLimits??=[x,y,z,x*x,y*y,z*z,x*y,x*z,y*z];
    const mag=[0,1,2].map(r=>Math.abs(m[12+r])+Math.abs(m[r])*x+Math.abs(m[r+4])*y+Math.abs(m[r+8])*z);
    const e=mag.map(t=>.0001+12*eps*(1+t));
    const radialError=mag.reduce((sum,v,i)=>sum+(2*v+e[i])*e[i],0);
    const dotError=axis=>axes.reduce((sum,key,i)=>sum+Math.abs(axis[key])*e[i],0);
    const maxUp=mag.reduce((sum,v,i)=>sum+(v+e[i])*Math.abs(L[axes[i]]),0);
    const a=Math.abs(lift.k)*(lift.invR??0)*.5*(1+128*eps);
    const far=range[1]+e[0]+e[1]+e[2],maxLift=a*far*far;
    if(range[0]-Math.abs(L.z)*maxLift-e[2]<100)return false;
    const pos=mesh.geometry.attributes.position;
    if(lift.k){
        // d²<=|P|². If BOTH endpoints are below the shader's height datum the
        // density is exactly one, irrespective of the height scale or LUT.
        const atmosphereError=dotError(L)+16*eps*(1+Math.abs(lift.obsAlt)+maxUp+far*far*lift.invR*.5);
        if(!below(shape,pos,"seaDensityAnchor",m,L.x,L.y,L.z,lift.invR*.5,
            lift.obsAlt+atmosphereError+radialError*lift.invR*.5))return false;
    }
    const ball=sea.interior.spheres.find(b=>b.cap>=far+maxLift+1);
    const C=ball.C,B=ball.B,alignment=Math.abs(up.x*L.x+up.y*L.y+up.z*L.z);
    // For |l|<=a|P|² bound the zenith shift, cross term and square term of
    // F(s(P+lL)) = up·s(P+lL)+(|s(P+lL)|²+B)/(2C).
    const alpha=s*s/(2*C)+a*(s*alignment+s*s*(maxUp+maxLift/2)/C);
    const shaderRound=8*eps*(1+maxLift+mag.reduce((sum,v,i)=>sum+v*Math.abs(up[axes[i]]),0))+
        16*eps*far*far/C;
    const bias=B/(2*C)+s*dotError(up)+alpha*radialError+shaderRound;
    return below(shape,pos,"seaInteriorAnchor",m,s*up.x,s*up.y,s*up.z,alpha,bias);
}
