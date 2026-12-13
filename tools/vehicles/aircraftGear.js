import {CylinderGeometry, LatheGeometry, Vector2} from "three";
import {segments} from "./detail.js";

// Distances in metres. Section 7.2 of the 737 airport planning manuals gives
// nominal tire sizes and wheel centres. The Airbus tire sizes represent one
// of the dual-wheel options. Compression under load is not simulated.
const inch = .0254;
const nose737 = {radius:13.5*inch, width:7.75*inch, separation:.41};
export const pairedGear = {
    // Concorde, production. Nose station includes the .53 m probe. Tire
    // sizes from Heritage Concorde, main and nose landing gear articles.
    bogie: {offset:19.23, nose:{radius:15.5*inch, width:10.75*inch, separation:.43},
        main:{radius:23.5*inch, width:15.75*inch, separation:.72, axleSpacing:1.42}},
    classicPair: {offset:4.01, nose:nose737, main:{radius:20*inch, width:14.5*inch, separation:.77}},
    ngPair: {offset:4.09, nose:nose737, main:{radius:22.25*inch, width:16.5*inch, separation:.86}},
    airbusPair: {offset:5.07, nose:{radius:.38, width:.225, separation:.5},
        main:{radius:.584, width:.445, separation:.93}},
};

// Round tire shoulders and recessed rims. The axle is local X and the tread
// has a vertex exactly at the contact plane at every mesh quality.
export function buildWheel(p, mesh, name, x, y, z, radius, width, dark, metal) {
    const count = segments(p,24);
    const profile = [[.44,-.40],[.57,-.50],[.79,-.50],[.94,-.43],[1,-.28],
        [1,.28],[.94,.43],[.79,.50],[.57,.50],[.44,.40]];
    const tire = mesh(`${name} tire`,new LatheGeometry(
        profile.map(([r,h]) => new Vector2(radius*r,width*h)), count),dark);
    tire.rotation.z = Math.PI/2;
    tire.position.set(x,y,z);
    const hub = mesh(`${name} hub`,new CylinderGeometry(radius*.475,radius*.475,width*.87,count),metal);
    hub.rotation.z = Math.PI/2;
    hub.position.copy(tire.position);
}

export function addPairedGear(p, mesh, rod, metal, paint, dark, mainZ, noseZ) {
    const gear = pairedGear[p.gearStyle];
    const halfHeight = p.diameter * p.bodyHeight / 2;
    const ground = -halfHeight - p.gearHeight - gear.main.radius;
    const halfTrack = p.gearTrack / 2 || p.span * .085;
    function leg(name, x, z, isNose) {
        const {radius, width, separation, axleSpacing} = isNose ? gear.nose : gear.main;
        const y = ground + radius;
        const rootY = isNose ? -halfHeight*.69 :
            halfHeight*p.wingHeight + Math.tan(p.dihedral*Math.PI/180)*Math.abs(x);
        const top = [x, rootY, z + (isNose ? -.17 : .07)];
        const axle = [x,y,z];
        rod(`${name} leg`,top,axle,radius*.176,metal);
        const sleeve = top.map((v,i) => v + .57*(axle[i]-v));
        rod(`${name} sleeve`,top,sleeve,radius*.236,paint);
        rod(`${name} brace`,isNose ? [0,rootY,z-1.18] : [x*.56,rootY-.16,z-.13],
            sleeve,radius*.085,metal);
        if (axleSpacing) rod(`${name} beam`,[x,y,z-axleSpacing/2],[x,y,z+axleSpacing/2],radius*.24,metal);
        for (const dz of axleSpacing ? [-axleSpacing/2,axleSpacing/2] : [0]) {
            const row = dz ? name + (dz > 0 ? " front" : " rear") : name;
            rod(`${row} axle`,[x-separation/2,y,z+dz],[x+separation/2,y,z+dz],radius*.21,metal);
            for (const side of [-1,1]) {
                const wheelX = x + side*separation/2;
                const label = isNose ? (side === 1 ? "left" : "right") : (Math.sign(x) === side ? "outer" : "inner");
                buildWheel(p, mesh, `${row} ${label}`,wheelX,y,z+dz,radius,width,dark,metal);
            }
        }
    }
    leg("Port main gear", halfTrack,mainZ,false);
    leg("Starboard main gear",-halfTrack,mainZ,false);
    leg("Nose gear",0,noseZ,true);
    if (p.gearStyle === "bogie") {
        const z = -.312*p.length, y = -1.27*halfHeight;
        rod("Tail bumper leg",[0,-.45*halfHeight,z+.23],[0,y,z],.073,metal);
        for (const side of [-1,1]) buildWheel(p,mesh,"Tail bumper "+side,side*.096,y,z,.22,.14,dark,metal);
    }
}
