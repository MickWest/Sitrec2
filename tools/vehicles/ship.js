import {
    BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh,
    MeshStandardMaterial, RingGeometry, SphereGeometry, Quaternion, Vector3,
} from "three";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {buildLittoralShip} from "./littoralShip.js";
import {buildNavalShip} from "./navalShip.js";
import {buildCivilShip} from "./civilShip.js";
import {makeShipHull} from "./shipHull.js";
import {addThermalOutlet} from "./thermalTags.js";

export function buildShip(p) {
    const {length, beam, draft, freeboard} = p;
    const root = new Group();
    // The deck datum and the upper-works proportions vary independently by class.
    const structureHeight = freeboard * ({burke:1.5,independence:6.5/10.67}[p.shipStyle] ?? 1);
    const level = units => freeboard + units*structureHeight;
    const materials = new Map();
    function part(name, geometry, color, x = 0, y = 0, z = 0) {
        if (!materials.has(color)) materials.set(color, new MeshStandardMaterial({color, roughness: .85}));
        const mesh = new Mesh(geometry, materials.get(color));
        mesh.name = name;
        mesh.position.set(x, y, z);
        root.add(mesh);
        return mesh;
    }
    // Connect closed station outlines. Each quad is wound toward the outside.
    function loft(name, rings, color) {
        const vertices = [];
        function triangle(a, b, c) { vertices.push(...a, ...b, ...c); }
        for (let i = 1; i < rings.length; i++) {
            const rear = rings[i - 1], front = rings[i];
            for (let j = 0; j < rear.length; j++) {
                const k = (j + 1) % rear.length;
                triangle(rear[j], rear[k], front[k]);
                triangle(rear[j], front[k], front[j]);
            }
        }
        const rear = rings[0], front = rings.at(-1);
        for (let i = 1; i < rear.length - 1; i++) {
            triangle(rear[0], rear[i + 1], rear[i]);
            triangle(front[0], front[i], front[i + 1]);
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
        geometry.computeVertexNormals();
        part(name, geometry, color);
    }
    // Small fittings are batched by surface material for the scene, editor and GLB.
    const batches = new Map();
    function detail(name, geometry, color) {
        const key = name+" "+color;
        if (!batches.has(key)) batches.set(key,{name,color,parts:[]});
        const unindexed = geometry.index ? geometry.toNonIndexed() : geometry;
        unindexed.deleteAttribute("uv");
        batches.get(key).parts.push(unindexed);
        if (geometry !== unindexed) geometry.dispose();
    }
    function box(name, color, x, y, z, width, high, long) {
        detail(name,new BoxGeometry(width,high,long).translate(x,y,z),color);
    }
    function rod(name, color, a, b, radius) {
        const axis = new Vector3().subVectors(b,a);
        const geo = new CylinderGeometry(radius,radius,axis.length(),6);
        geo.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0,1,0),axis.normalize()));
        const center = a.clone().lerp(b,.5);
        detail(name,geo.translate(center.x,center.y,center.z),color);
    }
    function rail(points) {
        const high = Math.min(1.05,freeboard*.24), radius = Math.min(.044,high*.045);
        const up = new Vector3(0,high,0);
        const inner = (v,limit) => Math.sign(v)*Math.min(Math.abs(v),limit/2-radius*1.4);
        const edges = points.map(([x,y,z]) => new Vector3(inner(x,beam),y,inner(z,length)));
        for (let i=1; i<edges.length; i++) {
            const a=edges[i-1], b=edges[i], posts=Math.ceil(a.distanceTo(b)/Math.max(high*2.2, .5));
            for (const level of [.48,1]) rod("Deck rails","#86908f",a.clone().addScaledVector(up,level),b.clone().addScaledVector(up,level),radius);
            for (let j=0;j<posts;j++) {
                const foot = a.clone().lerp(b,j/posts);
                rod("Rail stanchions","#8a9291",foot,foot.clone().add(up),radius*1.3);
            }
        }
    }
    function hull(options) {return makeShipHull(p,options,loft);}
    // Local deck structures use fractions of the design dimensions. Heights are measured from the main deck.
    function house(name, x, z, width, depth, base, height, taper = .94, color = p.houseColor) {
        const y = level(base), h = structureHeight * height;
        const cx = x * beam, cz = z * length, w = width * beam / 2, d = depth * length / 2;
        const bevel = Math.min(w*.25,d*.19);
        const bottom = [[-w+bevel,-d],[-w,-d+bevel],[-w,d-bevel],[-w+bevel,d],
            [w-bevel,d],[w,d-bevel],[w,-d+bevel],[w-bevel,-d]];
        const positions = [];
        function face(a, b, c) {positions.push(...a, ...b, ...c);}
        const lower = bottom.map(([i,j]) => [cx+i,y,cz+j]);
        const upper = bottom.map(([i,j]) => [cx+i*taper,y+h,cz+j*taper]);
        for (let i = 0; i < bottom.length; i++) {
            const j = (i + 1) % bottom.length;
            face(lower[i], upper[j], upper[i]); face(lower[i], lower[j], upper[j]);
        }
        for (let i=1;i<bottom.length-1;i++) {
            face(upper[0], upper[i], upper[i+1]); face(lower[0], lower[i+1], lower[i]);
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
        geometry.computeVertexNormals();
        part(name, geometry, color);
    }
    function stack(x, z, width, depth, base, height) {
        house("Funnel", x,z,width,depth,base,height,.78);
        house("Funnel cap", x,z,width*.80,depth*.80,base+height,.12,.97,"#42494b");
        // The destroyer has its outlets as visible parts.
        if (p.shipStyle !== "burke") outlets(x, z, width*.62, depth*.62, base+height+.12);
    }
    // The ends of the exhaust pipes in the top of a funnel, for the infrared view only. The pipes are in a row along the
    // longer side of the opening. Their number and size are estimates.
    let engineIndex = 0;
    function outlets(x, z, width, depth, base) {
        const w = width*beam, d = depth*length, across = w > d, long = Math.max(w,d), short = Math.min(w,d);
        const count = Math.max(1,Math.min(4,Math.round(long/short/1.1))), radius = Math.min(short*.32,long/count*.32);
        for (let i=0; i<count; i++) {
            const along = ((i+.5)/count-.5)*long;
            addThermalOutlet(root,{position:[x*beam+(across ? along : 0),level(base)+.02,z*length+(across ? 0 : along)],axis:[0,1,0],radius,
                engineIndex:engineIndex++,zone:"ship_uptake",cavityZone:"ship_uptake"});
        }
    }
    function mast(x, z, base, height) {
        const foot = level(base), rise = structureHeight * height;
        part("Mast", new CylinderGeometry(.003*beam,.022*beam,rise,8), p.houseColor,
            x*beam,foot + rise/2,z*length);
        part("Mast yard", new BoxGeometry((p.shipStyle === "nimitz" ? .13 : .34)*beam,.032*freeboard,.035*beam), p.houseColor,
            x*beam,foot + .68*rise,z*length);
    }
    function dome(x, z, base, radius) {
        const geometry = new SphereGeometry(radius * beam, 12, 6, 0, 2*Math.PI, 0, Math.PI/2);
        part("Radome",geometry,"#c9ccca",x*beam,level(base),z*length);
    }
    function landingMark(z, diameter, height=freeboard+.025) {
        const radius = diameter * beam / 2;
        const ring = new RingGeometry(radius*.965, radius, 48);
        ring.rotateX(-Math.PI / 2);
        part("Landing circle", ring, "#c2c4b5", 0, height, z*length);
    }
    const helpers = {hull, loft, house, box, part, detail, rod, rail, mast, dome, stack, landingMark, level, outlets};
    if (p.shipStyle === "freedom" || (p.shipStyle === "independence" && p.trimaranDetails)) {
        buildLittoralShip(p,helpers);
    } else if (["burke","independence","nimitz"].includes(p.shipStyle)) {
        buildNavalShip(p,helpers);
    } else {
        const deck = hull({name:"Main hull",wlBeam:.94});
        for (const side of [0,1]) rail(deck.slice(0,-1).map(row=>[row[side][0]*.98,row[side][1],row[side][2]]));
        buildCivilShip(p,helpers);
    }
    for (const {name,color,parts} of batches.values()) {
        const merged = mergeGeometries(parts);
        part(name,merged,color);
        for (const shape of parts) shape.dispose();
    }
    return {root, propellers: [], lamps: [], stats: {}};
}
