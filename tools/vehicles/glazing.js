import {BufferGeometry, Float32BufferAttribute} from "three";

// Cut convex pane outlines from the loft's (station, turn) grid. Splitting
// existing triangles preserves the sampled skin on either side of a cut.
// The original vertex rows stay in place for later surface attachments.
const epsilon = 1e-10;
function distance(a,b,p) {
    return (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0]);
}

function split(poly,a,b) {
    const inside = [], outside = [];
    let last = poly.at(-1), prev = distance(a,b,last);
    for (const point of poly) {
        const d = distance(a,b,point);
        if ((prev > epsilon && d < -epsilon) || (prev < -epsilon && d > epsilon)) {
            const t = prev/(prev-d);
            const hit = last.map((v,i) => v+(point[i]-v)*t);
            inside.push(hit); outside.push(hit);
        }
        if (d >= -epsilon) inside.push(point);
        if (d <= epsilon) outside.push(point);
        last = point; prev = d;
    }
    return {inside,outside};
}

function emit(poly, positions, normals, indices, depth = 0) {
    const base = positions.length / 3;
    for (const [, , x,y,z,nx,ny,nz] of poly) {
        positions.push(x-depth*nx,y-depth*ny,z-depth*nz);
        normals.push(nx,ny,nz);
    }
    for (let i=2; i<poly.length; i++) indices.push(base,base+i-1,base+i);
}

function geometry(positions,normals,indices) {
    const result = new BufferGeometry();
    result.setAttribute("position",new Float32BufferAttribute(positions,3));
    result.setIndex(indices);
    if (normals) result.setAttribute("normal",new Float32BufferAttribute(normals,3));
    else result.computeVertexNormals();
    return result;
}

export function cutGlazing(body, rows, columns, panes, depth, addMesh, frameMaterial) {
    const stride = columns+1, cells = new Map();
    for (const pane of panes) {
        pane.positions=[]; pane.normals=[]; pane.indices=[];
        const uv = pane.outline;
        if (uv.reduce((area,p,i) => area+distance([0,0],p,uv[(i+1)%uv.length]),0) < 0) uv.reverse();
        // Windows can straddle the UV seam at the port side.
        for (const shift of [0,1]) {
            const points = uv.map(([u,v]) => [u,v+shift]);
            const coord = axis => points.map(p => p[axis]);
            const start = (axis,n) => Math.max(0,Math.floor(Math.min(...coord(axis))*n));
            const end = (axis,n) => Math.min(n,Math.ceil(Math.max(...coord(axis))*n));
            const edges = points.map((a,i) => [a,points[(i+1)%points.length]]);
            const uEnd = end(0,rows), vEnd = end(1,columns);
            for (let i=start(0,rows); i<uEnd; i++) for (let j=start(1,columns); j<vEnd; j++) {
                const id = i*stride+j;
                if (!cells.has(id)) cells.set(id,[]);
                cells.get(id).push({pane,edges});
            }
        }
    }
    const positions = Array.from(body.attributes.position.array), normals = Array.from(body.attributes.normal.array);
    const frame = [], frameIndex = [], indices = [], groups = body.groups.slice();
    const point = id => [Math.floor(id/stride)/rows,(id%stride)/columns,...positions.slice(id*3,id*3+3),...normals.slice(id*3,id*3+3)];
    body.clearGroups();
    for (const group of groups) {
        const start = indices.length;
        for (let k=group.start; k<group.start+group.count; k+=3) {
            const [a,b,c] = body.index.array.subarray(k,k+3);
            const id = Math.floor(Math.min(a,b,c)/stride)*stride+Math.min(a%stride,b%stride,c%stride);
            const openings = cells.get(id);
            if (!openings) {indices.push(a,b,c); continue;}
            let hull = [[point(a),point(b),point(c)]];
            for (const {pane,edges} of openings) {
                const remaining = [];
                for (let poly of hull) {
                    for (const [p,q] of edges) {
                        const {inside,outside} = split(poly,p,q);
                        if (outside.length>=3) remaining.push(outside);
                        poly = inside;
                        if (poly.length<3) break;
                    }
                    if (poly.length<3) continue;
                    emit(poly,pane.positions,pane.normals,pane.indices,depth);
                    // Only the perimeter needs a return, never an interior
                    // tessellation edge. Join it to the inset glass.
                    for (let i=0; i<poly.length; i++) {
                        const a = poly[i], b = poly[(i+1)%poly.length];
                        if (!edges.some(([p,q]) => Math.abs(distance(p,q,a))<epsilon && Math.abs(distance(p,q,b))<epsilon)) continue;
                        const j = frame.length/3;
                        for (const v of [a,b]) for (const t of [0,depth])
                            frame.push(v[2]-t*v[5],v[3]-t*v[6],v[4]-t*v[7]);
                        frameIndex.push(j,j+1,j+2,j+1,j+3,j+2);
                    }
                }
                hull = remaining;
            }
            for (const poly of hull) emit(poly,positions,normals,indices);
        }
        if (indices.length>start) body.addGroup(start,indices.length-start,group.materialIndex);
    }
    body.setAttribute("position",new Float32BufferAttribute(positions,3));
    body.setAttribute("normal",new Float32BufferAttribute(normals,3));
    body.setIndex(indices);
    for (const pane of panes) if (pane.indices.length) addMesh(pane.name,geometry(pane.positions,pane.normals,pane.indices),pane.material);
    if (frameIndex.length) addMesh("Glazing frame returns",geometry(frame,null,frameIndex),frameMaterial);
}
