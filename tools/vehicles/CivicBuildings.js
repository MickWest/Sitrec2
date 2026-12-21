import {triangles} from "./buildings.js";
import {towerLevels} from "./towerLevels.js";
import {Float32BufferAttribute} from "three";

// The top handle sets the tip of the roof feature. Batch the facade by
// finish, so adding floors or verticals does not increase the draw count.
export function ribbedTower(p, parts) {
    const {width, length, height: H, roofRise: rise, storeys} = p;
    const span = Math.min(width, length), cut = Math.min(p.chamfer, span / 4);
    const metal = triangles(), glass = triangles(), bands = triangles(), roof = triangles(), entrance = triangles();
    const detail = triangles();
    const glassUV = [], bandUV = [];
    const {levels, service, lobby, pitch:floor} = towerLevels(p);
    const spandrel = floor * (1 - p.windowHeight);
    const depth = Math.min(p.glassSetback, span * .02);
    for (let face = 0; face < 4; face++) {
        const sign = face < 2 ? 1 : -1;
        const half = (face % 2 ? length : width) / 2 - cut;
        const edge = (face % 2 ? width : length) / 2;
        const count = Math.min(240, Math.max(3, 1 + Math.round(2 * half / p.ribSpacing)));
        // A face starts and ends with a complete rib. N ribs enclose N-1 gaps.
        const bays = count - p.openingFraction, pitch = 2 * half / bays;
        const ribWidth = pitch * (1 - p.openingFraction);
        const point = (u, y, recess = 0) => face % 2 ?
            [sign * (edge - recess), y, -sign * u] : [sign * u, y, sign * (edge - recess)];
        const strip = (batch, left, right, bottom, top, inset, a, b) => {
            batch.quad(point(left, bottom, inset), point(right, bottom, inset),
                point(right, top, inset), point(left, top, inset));
            // Coordinates in bays and stories for filtering on the fitted wall.
            if (batch === glass || batch === bands) {
                const uv = batch === glass ? glassUV : bandUV;
                const n = bays;
                uv.push(0,a, n,a, n,b, 0,a, n,b, 0,b);
            }
        };
        // Divide the recessed backing at service floors. The ribs continue
        // across the screens. Overlapping planes flicker at orbit distances.
        // Restart the window pattern at the true base of each office run.
        let bottom = lobby;
        for (const index of service) {
            const y = levels[index-1];
            if (y > bottom) strip(glass, -half, half, bottom, y, depth, index-1-(y-bottom)/floor, index-1);
            const top = levels[index];
            if (top > bottom) strip(bands, -half, half, Math.max(y,bottom), top, depth, index-1, index);
            bottom = Math.max(bottom,top);
        }
        if (bottom < H) strip(glass, -half, half, bottom, H, depth, storeys-(H-bottom)/floor, storeys);
        // Close the reveal at each chamfer. Keep the tall entrance glass
        // independent of the lighter, sky-reflecting upper windows.
        if (lobby) strip(entrance, -half, half, 0, lobby, depth);
        for (const u of [-half,half])
            metal.quad(point(u,0),point(u,H),point(u,H,depth),point(u,0,depth));
        for (let i = 1; i < storeys; i++) {
            const y = levels[i];
            if (y > lobby && !service.has(i) && spandrel > 0)
                strip(detail, -half, half, y - spandrel, y, depth * .75);
            else if (i === 2 && y <= lobby)
                strip(metal, -half, half, y - .18 * floor, y, depth * .75);
        }
        for (let i = 0; i < count; i++) {
            const w = ribWidth/2, u = -half + i*pitch + w;
            strip(detail, u - w, u + w, lobby, H, 0);
            for (const x of [u - w, u + w])
                detail.quad(point(x,lobby), point(x,H), point(x,H,depth), point(x,lobby,depth));
            if (!lobby) continue;
            // Groups of three ribs converge to a common pier below the lobby head.
            const center = -half + Math.min(count - 1, 3 * Math.floor(i / 3) + 1)*pitch + w;
            const knee = lobby * .7;
            metal.quad(point(center-w,knee), point(center+w,knee), point(u+w,lobby), point(u-w,lobby));
            if (u === center) {
                strip(metal, center-w, center+w, 0, knee, 0);
                for (const x of [center-w,center+w])
                    metal.quad(point(x,0),point(x,knee),point(x,knee,depth),point(x,0,depth));
            }
        }
        strip(metal, -half, half, H - floor * .33, H, -depth*.4);
        roof.tri([0,H,0],point(-half,H),point(half,H));
        if (cut) {
            const corner = y => point(half + cut,y,cut);
            metal.quad(point(half,0),corner(0),corner(H),point(half,H));
            roof.tri([0,H,0],point(half,H),corner(H));
        }
    }
    const backing = (batch, uv) => batch.geometry().setAttribute("facadeUV", new Float32BufferAttribute(uv,2));
    if (!glass.empty) parts.add("Windows",p.windowColor,backing(glass,glassUV));
    if (!entrance.empty) parts.add("Lobby windows",p.lobbyColor,entrance.geometry());
    parts.add("Facade trim",p.wallColor,metal.geometry());
    parts.add("Facade ribs",p.wallColor,detail.geometry());
    if (!bands.empty) parts.add("Facade bands",p.bandColor,backing(bands,bandUV));
    parts.add("Roof",p.roofColor,roof.geometry());
    if (!rise) return;
    const equipment = Math.min(2.2, rise * .35);
    parts.box("Roof plant",p.bandColor,0,H+equipment/2,0,width*.51,equipment,length*.35);
    for (const side of [-1,1]) {
        for (let i = -2; i <= 2; i++)
            parts.box("Roof plant",p.bandColor,width*.13*i,H+equipment*.3,side*length*.33,width*.09,equipment*.6,length*.12);
    }
    if (p.crown === "mast") {
        const r = Math.min(span*.048,rise*.12);
        parts.lathe("Mast",p.wallColor,[[1,H],[1,H+.15*rise],[.54,H+.23*rise],[.48,H+.61*rise],
            [.28,H+.62*rise],[.25,H+.91*rise],[.12,H+.91*rise],[.11,H+rise],[0,H+rise]].map(([x,y])=>[x*r,y]));
    } else {
        // Raised promenade around the center of the roof.
        const deck = (x,z,w,l) => parts.box("Viewing deck",p.wallColor,x*width,H+rise/2,z*length,w*width,rise,l*length);
        for (const side of [-1,1]) {
            deck(0,side*.34,.76,.08);
            deck(side*.34,0,.08,.60);
        }
    }
}

// A rectangular plinth with radial paving, an annular pool and a bronze finial.
export function plaza(p, parts) {
    const {width, length, height: H, roofRise: rise} = p;
    const r = Math.min(p.basinRadius, Math.min(width,length)*.26);
    const plinth = H - .012;
    parts.box("Plinth",p.wallColor,0,plinth/2,0,width,plinth,length);
    const paving = triangles(), planters = triangles();
    const radial = (a,d,h=0) => [Math.cos(a)*d,H+h,Math.sin(a)*d];
    const limit = a => .5*Math.min(width/Math.abs(Math.cos(a)),length/Math.abs(Math.sin(a)));
    const step = Math.max(r*.38,Math.max(width,length)/80);
    for (let i=0; i<64; i++) {
        const a = i*Math.PI/32+.002, b = (i+1)*Math.PI/32-.002;
        for (let d=rise ? r : 0; d<Math.max(limit(a),limit(b)); d+=step) {
            const end = d+step*.98;
            const at = (t,x) => radial(t,Math.min(x,limit(t)));
            paving.quad(at(a,d),at(b,d),at(b,end),at(a,end));
        }
        if (rise && i%8!==0) {
            const h = Math.min(.72,rise*.1);
            const bed = (t,d) => radial(t,r*d,h);
            planters.quad(bed(a,1.53),bed(b,1.53),bed(b,1.72),bed(a,1.72));
            for (const d of [1.53,1.72])
                planters.quad(radial(a,r*d,0),radial(b,r*d,0),bed(b,d),bed(a,d));
        }
    }
    parts.add("Paving",p.roofColor,paving.geometry());
    if (!rise) return;
    parts.add("Planting", "#556640", planters.geometry());
    const y = f => H+f*rise;
    parts.lathe("Basin",p.waterColor,[[r,H],[r,y(.08)],[0,y(.08)]]);
    parts.lathe("Rim",p.wallColor,[[r*1.05,H],[r*1.05,y(.1)],[r,y(.1)],[r,y(.08)]]);
    parts.lathe("Stone surround","#eae5d9",[[r*1.05,y(.025)],[r*1.55,y(.025)]]);
    const radius = Math.min(.36*rise,.65*r);
    const profile = [[.75,y(.08)],[.75,y(.13)],[.23,y(.18)],[.23,y(.32)]];
    for (let i=1; i<=18; i++) {
        const a = Math.PI*i/18;
        profile.push([Math.sin(a),y(.64-.36*Math.cos(a))]);
    }
    parts.lathe("Sculpture",p.metalColor,profile.map(([x,h])=>[radius*x,h]));
}
