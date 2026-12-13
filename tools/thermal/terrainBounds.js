import {cachedTerrainInsideSea} from "./terrainSeaSupport.js";
import {refineTerrainBounds} from "./terrainSeaVisibility.js";
import {Matrix4, Vector3} from "three";

// Geometry-space enclosures belong to the emitted triangles, including the skirt.
// The quadtree's terrain samples and parent elevation data can omit extrema.
const cache = new WeakMap();
const grid = 4;
const eps = 2 ** -23;
const emptyBox = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];

function extend(box, points, i) {
    for (let j = 0; j < 3; j++) {
        box[j] = Math.min(box[j], points[i+j]);
        box[j+3] = Math.max(box[j+3], points[i+j]);
    }
}

function build(mesh, pos, index) {
    const normal = new Vector3().setFromMatrixPosition(mesh.matrixWorld);
    if (normal.length() < 1) normal.set(0, 1, 0);
    // An approximate normal is sufficient: extrema along every basis axis come
    // from the actual vertices. The matrix for a later pose transforms this box.
    normal.transformDirection(new Matrix4().copy(mesh.matrixWorld).invert());
    const east = new Vector3(Math.abs(normal.z) > .9 ? 1 : 0, 0, Math.abs(normal.z) > .9 ? 0 : 1)
        .cross(normal).normalize();
    const axes = [east, new Vector3().crossVectors(normal, east), normal];
    const count = index?.count ?? pos.count;
    if (count % 3 || !count || !pos.count || !(normal.lengthSq() > .99)) return null;
    const xyz = new Float64Array(pos.count*3), point = new Vector3(), root = emptyBox();
    const localMax = new Vector3();
    for (let i=0; i<pos.count; i++) {
        point.fromBufferAttribute(pos, i);
        if (!Number.isFinite(point.x+point.y+point.z)) return null;
        localMax.x = Math.max(localMax.x, Math.abs(point.x));
        localMax.y = Math.max(localMax.y, Math.abs(point.y));
        localMax.z = Math.max(localMax.z, Math.abs(point.z));
        for (let j=0; j<3; j++) xyz[i*3+j] = point.dot(axes[j]);
        extend(root, xyz, i*3);
    }
    return {root, axes, localMax, xyz, count, cells:null};
}

function buildCells(shape,index) {
    const {root,xyz,count}=shape;
    const cells = Array(grid*grid);
    const bin = (centroid, dim) => Math.min(grid-1, Math.max(0, Math.floor(
        (centroid-root[dim])/(root[dim+3]-root[dim] || 1)*grid)));
    for (let i=0; i<count; i+=3) {
        const a = index ? 3*index.getX(i) : 3*i, b = index ? 3*index.getX(i+1) : a+3;
        const c = index ? 3*index.getX(i+2) : a+6;
        if (!Number.isInteger(a) || !Number.isInteger(b) || !Number.isInteger(c) ||
            Math.min(a,b,c) < 0 || Math.max(a,b,c)+2 >= xyz.length) return null;
        const id = bin((xyz[a]+xyz[b]+xyz[c])/3,0) +
            grid*bin((xyz[a+1]+xyz[b+1]+xyz[c+1])/3,1);
        const box = cells[id] ??= emptyBox();
        extend(box,xyz,a); extend(box,xyz,b); extend(box,xyz,c);
    }
    shape.xyz = null;
    return cells.filter(Boolean);
}

function cached(mesh) {
    const g = mesh.geometry, p = g?.attributes?.position, index = g?.index;
    if (!p || p.itemSize !== 3 || p.isGLBufferAttribute || index?.isGLBufferAttribute ||
        mesh.isInstancedMesh || mesh.isBatchedMesh || mesh.isSkinnedMesh || mesh.morphTexture ||
        g.morphAttributes?.position?.length || g.drawRange?.start % 3 ||
        g.groups.some(group => group.start % 3)) return null;
    const source = p.data ?? p, indices = index?.data ?? index;
    const old = cache.get(g);
    if (old && old.p === p && old.source === source && old.array === source.array &&
        old.version === source.version && old.index === index && old.ia === indices?.array &&
        old.iv === indices?.version) return old.value;
    const value = build(mesh,p,index);
    cache.set(g,{p,source,array:source.array,version:source.version,index,ia:indices?.array,iv:indices?.version,value});
    return value;
}

// For a perspective view W=-Z. Each linear support value below is the maximum
// over the whole tilted box, swept along the zenith by every possible lift. A
// side plane can therefore discard the whole box, even when it crosses the eye.
// No near/far assumptions are made; logarithmic and reversed depth are harmless.
function measure(box, frame, outRange) {
    const {axes, shift, lift, m, width, height, arithmeticPad} = frame;
    const center = shift.clone(), half = [], radius = [];
    for (let j=0;j<3;j++) {
        center.addScaledVector(axes[j], (box[j]+box[j+3])/2);
        half.push((box[j+3]-box[j])/2);
        radius.push(axes[j].length()*half[j]);
    }
    const far = center.length()+radius[0]+radius[1]+radius[2]+3*arithmeticPad;
    if (!(far < 3e7)) return undefined;
    if (outRange) {
        outRange[0] = Math.max(0,-center.z-axes.reduce((s,a,i)=>s+Math.abs(a.z)*half[i],0)-arithmeticPad);
        outRange[1] = far;
    }
    let sweep = 0;
    if (lift.k !== 0) {
        // For any density or sign, |u/sqrt(1+u²)| <= 1 at both saturations.
        // These shader caps remain valid when terrain altitude varies inside
        // the box. The small margin covers the float multiplications and rsqrt.
        let bound = Math.min(lift.maxLiftM, far*lift.maxBendRad);
        const up = lift.up, upCenter = center.dot(up);
        const upExtent = axes.reduce((s,a,j)=>s+Math.abs(a.dot(up))*half[j],0)+4*arithmeticPad;
        const curvature = far*far*lift.invR/2;
        const observerDensityHeight = Math.max(0,lift.obsAlt);
        const minB = (Math.max(0,lift.obsAlt+upCenter-upExtent)-observerDensityHeight)*lift.invH;
        const maxB = (Math.max(0,lift.obsAlt+upCenter+upExtent+curvature)-observerDensityHeight)*lift.invH;
        // On |b|<0.1 the straight-line density polynomial is positive and below
        // 1.04. The long-path shader splits height h(t) into eight segments.
        // Adjacent heights differ by at most (|target-observer|+|sag|)/8, even
        // after clamping h to zero. If |delta h|/(2H)<0.01, EACH segment uses
        // its positive midpoint polynomial; mean<=1.00002, |slope|<=mean/300.
        // Its weighted sum is positive and below 1.001. Threshold margins also
        // cover float arithmetic. Otherwise retain the unconditional shader caps.
        const deltaHeight = Math.max(Math.abs(upCenter-upExtent), Math.abs(upCenter+upExtent+curvature));
        const maxDeltaX = (deltaHeight+curvature*(1+Math.abs(lift.k)*1.05))*lift.invH/16;
        if (minB > -.08 && maxB < .08 && (curvature*lift.invH/4 < .004 || maxDeltaX < .008)) {
            bound = Math.min(bound, 1.05*Math.abs(lift.k)*curvature);
            sweep = bound*.5001;
            center.addScaledVector(up,Math.sign(lift.k)*sweep);
        } else sweep = bound*1.0002;
    }
    const pad = arithmeticPad + (far+sweep+1)*32*eps;
    const maxW=-center.z + axes.reduce((sum,a,j)=>sum+Math.abs(a.z)*half[j],0) +
        (lift.k ? Math.abs(lift.up.z)*sweep : 0) + pad;
    if (maxW<0) return [];
    // Coefficients for clip X,Y,W (one row each) of the physical box and
    // uncertainty generators, plus an axis-aligned view-space roundoff cushion.
    const rows = [0,1,3].map(row => {
        const x=m[row],y=m[row+4],z=m[row+8];
        const dot = a=>x*a.x+y*a.y+z*a.z;
        return [dot(center)+m[row+12],...axes.map((a,j)=>dot(a)*half[j]),
            lift.k ? dot(lift.up)*sweep : 0,x*pad,y*pad,z*pad];
    });
    // max(signed clip coordinate - edge * W). Valid for either sign of W.
    const support = (row,sign,edge) => {
        const c=rows[row],w=rows[2];
        let hi=sign*c[0]-edge*w[0];
        for(let n=1;n<c.length;n++) hi+=Math.abs(sign*c[n]-edge*w[n]);
        // Absolute roundoff of clip-space multiply/add, including an offset
        // projection whose intermediate terms cancel along a viewport edge.
        return hi + 16*eps*((far+sweep+pad)*(Math.abs(m[row])+Math.abs(m[row+4])+Math.abs(m[row+8])+Math.abs(edge))+
            Math.abs(m[row+12])+1);
    };
    const xPad=2/width, yPad=2/height;
    if (support(0,1,-1-xPad)<0 || support(0,-1,-1-xPad)<0 ||
        support(1,1,-1-yPad)<0 || support(1,-1,-1-yPad)<0) return [];
    function limit(row,sign,pixel) {
        let low=-1-pixel, high=1+pixel;
        // Each tightening is independently certified; a negative-W corner can
        // spoil monotonicity but cannot cause any unproven bound to be used.
        for(let i=0;i<10;i++) {
            const mid=(low+high)*.5;
            if(support(row,sign,mid)<0) high=mid;
            else low=mid;
        }
        return high;
    }
    return [(1-limit(0,-1,xPad))*width/2-1,(1-limit(1,-1,yPad))*height/2-1,
        (1+limit(0,1,xPad))*width/2+1,(1+limit(1,1,yPad))*height/2+1];
}

export function terrainScreenBounds(mesh,camera,width,height,lift,sea=null) {
    if (!lift || !Number.isFinite(lift.k) || !camera.isPerspectiveCamera ||
        !Number.isFinite(width) || !Number.isFinite(height) || width<1 || height<1) return undefined;
    if (lift.k && (!(lift.maxBendRad>0 && lift.maxBendRad<=2 && lift.maxLiftM>0 && lift.maxLiftM<=1e7 &&
        lift.invR>0 && lift.invR<.001 && lift.invH>0 && lift.invH<1 && Math.abs(lift.k)<100 &&
        Math.abs(lift.obsAlt)<1e7 && Math.abs(lift.up?.lengthSq()-1)<1e-5))) return undefined;
    const m = camera.projectionMatrix.elements;
    if (m[3] !== 0 || m[7] !== 0 || m[11] !== -1 || m[15] !== 0 || !m.every(Number.isFinite)) return undefined;
    const shape = cached(mesh);
    if (!shape) return undefined;
    const toView = new Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld), v=toView.elements;
    if (v[3] || v[7] || v[11] || Math.fround(v[15])!==1 || !v.every(Number.isFinite)) return undefined;
    const axes = shape.axes.map(a=>new Vector3(v[0]*a.x+v[4]*a.y+v[8]*a.z,
        v[1]*a.x+v[5]*a.y+v[9]*a.z,v[2]*a.x+v[6]*a.y+v[10]*a.z));
    const {x,y,z} = shape.localMax;
    const maxSum = Math.max(...[0,1,2].map(r=>Math.abs(v[12+r])+Math.abs(v[r])*x+Math.abs(v[r+4])*y+Math.abs(v[r+8])*z));
    const frame={axes,shift:new Vector3().setFromMatrixPosition(toView),lift,m,width,height,arithmeticPad:.002+32*eps*maxSum};
    const range=[],root=measure(shape.root,frame,range);
    if (root?.length && cachedTerrainInsideSea(mesh,shape,toView,lift,sea,range)) return {bounds:[],range};
    if (!root || !root.length ||
        Math.max(root[2]-root[0],root[3]-root[1])<8) return root && {bounds:root,range};
    shape.cells ??= buildCells(shape,mesh.geometry.index);
    if (!shape.cells) return undefined;
    const union=[Infinity,Infinity,-Infinity,-Infinity];
    for (const cell of shape.cells) {
        const rect=measure(cell,frame);
        if(!rect) return {bounds:root,range};
        if(!rect.length) continue;
        for(let i=0;i<2;i++) {
            union[i]=Math.min(union[i],rect[i]);union[i+2]=Math.max(union[i+2],rect[i+2]);
        }
    }
    const bounds=union[0]===Infinity ? [] : union;
    return {bounds:refineTerrainBounds(mesh,toView,m,lift,sea,bounds,width,height,frame.arithmeticPad),range};
}
