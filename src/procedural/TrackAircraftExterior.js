import {BufferGeometry, Group, Mesh} from "three";
import {cabinExteriorPart} from "../../tools/vehicles/aircraftCabin.js";
import {stockAircraftPreset} from "../AircraftCameraMotion";

// The bundled GLBs have their origins at different stations. The cabin
// layout uses the middle of the fuselage. Align the window line and nose
// with each file in metres, before the object's Model Length adjustment.
const stockOrigins = {
    "piper": [-.03,.35,-1.39],
    "737-max-8": [0,.27,.93],
    "a340-600": [-.03,0,-4.11],
};

export function cabinOrigin(object) {
    return (object && stockOrigins[stockAircraftPreset(object)]) || [0,0,0];
}

// A few stock meshes contain both fuselage and wing parts. Keep only the
// outboard triangles of those meshes. Share the vertex data and materials
// with the track. Only the new index and geometry belong to this view.
function outboard(mesh,root,radius) {
    const {geometry}=mesh, position=geometry.attributes.position;
    const matrix=mesh.matrix.clone();
    for (let parent=mesh.parent;parent && parent!==root.parent;parent=parent.parent)
        matrix.premultiply(parent.matrix);
    const {index}=geometry, count=index?.count ?? position.count, indices=[];
    const m=matrix.elements;
    const x=i=>m[0]*position.getX(i)+m[4]*position.getY(i)+m[8]*position.getZ(i)+m[12];
    for (let i=0;i<count;i+=3) {
        const a=index ? index.getX(i) : i, b=index ? index.getX(i+1) : i+1, c=index ? index.getX(i+2) : i+2;
        if (Math.abs((x(a)+x(b)+x(c))/3)>radius) indices.push(a,b,c);
    }
    if (!indices.length) return;
    if (indices.length===count) return geometry;
    const cut=new BufferGeometry();
    for (const [key,attribute] of Object.entries(geometry.attributes)) cut.setAttribute(key,attribute);
    cut.setIndex(indices);
    return cut;
}

function stockPart(mesh,root,id) {
    const name=mesh.userData.name ?? mesh.name;
    if (id==="piper") {
        // The single wing, spinner and two blades are separate from the cowling.
        if (/^(Plane\.?0(01|14|15)|Cylinder\.?007)$/.test(name)) return mesh.geometry;
        return;
    }
    const part=Number(name.match(/\d+$/)?.[0]);
    if (id==="737-max-8") {
        if ((part>=25 && part<=39) || part===42 || part===43 ||
            (part>=52 && part<=55) || (part>=60 && part<=71)) return mesh.geometry;
        if (part===2 || part===4) return outboard(mesh,root,1.92);
    }
    if (id==="a340-600") {
        if ((part>=3 && part<=13 && part!==5) || (part>=16 && part<=23) || part===63 ||
            (part>=48 && part<=53)) return mesh.geometry;
        if ([5,57,64,65,68].includes(part)) return outboard(mesh,root,2.85);
    }
}

// A lightweight second set of transforms lets a camera hide the fuselage
// without modifying the scene aircraft or copying its meshes' buffers. Read
// the current materials and animation from the track, even after an edit.
export function trackAircraftExterior(object,cabin) {
    const root=object.model, stock=stockAircraftPreset(object);
    const pairs=[], owned=[], blades=[];
    function visit(source,keep=false) {
        const name=source.name.replaceAll("_"," ");
        if (source.isLight || /^Cooling inlet\b/.test(name)) return;
        const exterior=keep || (source!==root && !source.userData.sitrecVehicleRecipe && cabinExteriorPart(name));
        const geometry=source.isMesh && (stock ? stockPart(source,root,stock) : exterior && source.geometry);
        const node=geometry ? new Mesh(geometry,source.material) : new Group();
        for (const child of source.children) {
            const part=visit(child,exterior);
            if (part) node.add(part);
        }
        if (!geometry && !node.children.length && source!==root) return;
        if (geometry && geometry!==source.geometry) owned.push(geometry);
        if (cabin.blur.length && (/^Propeller blade/.test(name) ||
            (stock==="piper" && /^Plane\.?01[45]$/.test(name)))) blades.push(node);
        node.name=source.name;
        node.matrixAutoUpdate=false;
        pairs.push({node,source});
        return node;
    }
    const group=visit(root);
    return {
        root:group,
        update(spinning) {
            for (const {node,source} of pairs) {
                if (source.matrixAutoUpdate) source.updateMatrix();
                node.matrix.copy(source.matrix);
                node.visible=source===root || source.visible;
                if (node.isMesh) node.material=source.material;
            }
            if (spinning) for (const blade of blades) blade.visible=false;
            for (const disc of cabin.blur) disc.visible=spinning;
        },
        dispose() {
            for (const geometry of owned) {
                // WebGL releases all attributes attached at disposal time.
                // The parent aircraft still needs its shared vertex buffers.
                for (const key of Object.keys(geometry.attributes)) geometry.deleteAttribute(key);
                geometry.dispose();
            }
        },
    };
}
