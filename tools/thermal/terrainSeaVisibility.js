import {terrainInsideSea} from "./terrainSeaInterior.js";
// Every rendered triangle is the convex hull of its apparent vertices. This
// certificate tests all source vertices, including loose vertices and skirts.
// It applies to a static ordinary mesh whose geometry/transform and projection
// were already checked by terrainScreenBounds. Coordinates are camera-relative.
const eps = 2 ** -23;

function vertexLift(lift,x,y,z,error,out) {
    out[0]=out[1]=0;
    if (!lift.k) return;
    const up=lift.up, vertical=x*up.x+y*up.y+z*up.z;
    const horizontal=Math.hypot(x-vertical*up.x,y-vertical*up.y,z-vertical*up.z);
    const dHi=horizontal+4*error,dLo=Math.max(0,horizontal-4*error);
    const curvature=dHi*dHi*lift.invR/2;
    const high=lift.obsAlt+vertical+4*error+curvature*(1+16*eps);
    const low=lift.obsAlt+vertical-4*error+dLo*dLo*lift.invR/2*(1-16*eps);
    const observed=Math.max(0,lift.obsAlt);
    const bLow=(Math.max(0,low)-observed)*lift.invH, bHigh=(Math.max(0,high)-observed)*lift.invH;
    const endpointHeight=Math.max(observed,high,0);
    let max=Math.min(lift.maxLiftM,dHi*lift.maxBendRad)*(1+2e-4);
    // When both apparent inputs to sightLineDensity are below the ellipsoid,
    // GLSL returns exactly 1. With positive sag, every clamped intermediate
    // altitude is in [0,max(endpoints)]; this also certifies the midpoint
    // density polynomial on long paths with two low endpoints.
    const smallB=bLow>-.08 && bHigh<.08;
    const smallStep=(Math.max(Math.abs(low-lift.obsAlt),Math.abs(high-lift.obsAlt))+
        curvature*(1+Math.abs(lift.k)*1.05))*lift.invH/16<.008;
    const knownDensity=(lift.obsAlt<-.001 && high<-.001) || smallB &&
        (curvature*lift.invH/4<.004 || smallStep || (lift.k*1.05<.99 && endpointHeight*lift.invH<.015));
    if (knownDensity) {
        max=Math.min(max,1.051*Math.abs(lift.k)*curvature);
        if(lift.k>0) out[1]=max; else out[0]=-max;
    } else {out[0]=-max;out[1]=max;}
}

// A single below-horizon vertex test is insufficient when the vertex lies in
// front of the sea. Both the horizon cone and the actual GPU depth must clear.
export function refineTerrainBounds(mesh,toView,projection,lift,sea,coarse,width,height,arithmeticPad) {
    if (!coarse.length || Math.max((coarse[2]-coarse[0])/width,(coarse[3]-coarse[1])/height)<(sea?.interior ? .125 : .5)) return coarse;
    const pos=mesh.geometry.attributes.position,m=toView.elements,p=projection,loHi=[0,0];
    const up=lift.k ? lift.up : {x:0,y:0,z:0};
    let maxAppRange=0,cone=-Infinity, minDepth=Infinity, maxDepth=-Infinity, minWPositive=true;
    let left=-Infinity,right=-Infinity,bottom=-Infinity,top=-Infinity;
    let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;
    const wx=1+2/width,wy=1+2/height;
    for(let i=0;i<pos.count;i++){
        const a=pos.getX(i),b=pos.getY(i),c=pos.getZ(i);
        const x=m[0]*a+m[4]*b+m[8]*c+m[12], y=m[1]*a+m[5]*b+m[9]*c+m[13], z=m[2]*a+m[6]*b+m[10]*c+m[14];
        const length=Math.hypot(x,y,z),error=arithmeticPad+32*eps*(length+1);
        vertexLift(lift,x,y,z,error,loHi);
        for(let end=0;end<(loHi[0]===loHi[1]?1:2);end++){
            const delta=loHi[end],X=x+up.x*delta,Y=y+up.y*delta,Z=z+up.z*delta;
            const w=-Z, pad=error+64*eps*(Math.abs(delta)+1);
            const Xclip=p[0]*X+p[4]*Y+p[8]*Z+p[12],Yclip=p[1]*X+p[5]*Y+p[9]*Z+p[13];
            const xError=pad*(1+Math.abs(p[0])+Math.abs(p[4])+Math.abs(p[8]))+
                16*eps*(Math.abs(p[12])+1);
            const yError=pad*(1+Math.abs(p[1])+Math.abs(p[5])+Math.abs(p[9]))+
                16*eps*(Math.abs(p[13])+1);
            minDepth=Math.min(minDepth,w-pad);maxDepth=Math.max(maxDepth,w+pad);
            left=Math.max(left,Xclip+wx*w+xError+wx*pad);right=Math.max(right,-Xclip+wx*w+xError+wx*pad);
            bottom=Math.max(bottom,Yclip+wy*w+yError+wy*pad);top=Math.max(top,-Yclip+wy*w+yError+wy*pad);
            if (w<=pad) minWPositive=false;
            else {
                // For W>0 a ratio is bounded by the endpoints of each swept
                // segment, so these enclose all vertex and triangle interiors.
                const sx=Xclip/w,sy=Yclip/w;
                const rx=(xError+Math.abs(sx)*pad)/(w-pad),ry=(yError+Math.abs(sy)*pad)/(w-pad);
                xmin=Math.min(xmin,sx-rx);xmax=Math.max(xmax,sx+rx);
                ymin=Math.min(ymin,sy-ry);ymax=Math.max(ymax,sy+ry);
            }
            if (sea) {
                const d=Math.hypot(X,Y,Z),v=X*sea.up.x+Y*sea.up.y+Z*sea.up.z;
                // F(P)=up·P - sin(horizon)*|P| is convex for a negative
                // horizon. Its vertex maximum bounds the entire projected
                // triangle and each vertex's nonlinear lift segment. Norm
                // and dot-product guards also protect the sea shader's angle.
                maxAppRange=Math.max(maxAppRange,d+4*pad);
                cone=Math.max(cone,v-sea.sinHorizon*d+4*pad+1+1e-5*d);
            }
        }
    }
    if (maxDepth<0 || left<0 || right<0 || bottom<0 || top<0) return [];
    if (sea && cone<0 && minDepth>1 && sea.depth(minDepth-1)>sea.maxSeaDepth) return [];
    if(sea?.interior && minDepth>100 && terrainInsideSea(mesh,toView,p,lift,sea,maxAppRange,width,height)) return [];
    if(!minWPositive) return coarse;
    return [Math.max(coarse[0],(1+xmin)*width/2-1),Math.max(coarse[1],(1+ymin)*height/2-1),
        Math.min(coarse[2],(1+xmax)*width/2+1),Math.min(coarse[3],(1+ymax)*height/2+1)];
}
