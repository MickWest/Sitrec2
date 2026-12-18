import {segments} from "./detail.js";
import {BufferGeometry, Float32BufferAttribute, SphereGeometry} from "three";

// Buildings for the Object Designer and for Sitrec's Add Building. A building stands on
// y = 0. X runs across the gable ends (the width) and Z along the ridge or the vault axis (the
// length). Add Building fits this box to its four corner handles: the width to the edge from
// corner 0 to corner 1, the length from that edge to the opposite edge, `height` to the roof
// edge handle and `roofRise` to the ridge handle. See src/nodes/CNodeSynthBuildingProcedural.js.

const WALL = .3;   // thickness of a plinth or a parapet, in metres

export function triangles() {
    const positions = [];
    const api = {
        tri(a, b, c) {positions.push(...a, ...b, ...c);},
        quad(a, b, c, d) {api.tri(a, b, c); api.tri(a, c, d);},
        get empty() {return positions.length === 0;},
        geometry() {
            const geometry = new BufferGeometry();
            geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
            geometry.computeVertexNormals();
            return geometry;
        },
    };
    return api;
}

// Four vertical walls of a W x L box between heights y0 and y1.
function boxWalls(parts, name, color, W, L, y0, y1) {
    if (y1 - y0 < .001) return;
    const t = triangles(), x = W / 2, z = L / 2;
    t.quad([-x, y0, -z], [x, y0, -z], [x, y1, -z], [-x, y1, -z]);
    t.quad([x, y0, -z], [x, y0, z], [x, y1, z], [x, y1, -z]);
    t.quad([x, y0, z], [-x, y0, z], [-x, y1, z], [x, y1, z]);
    t.quad([-x, y0, z], [-x, y0, -z], [-x, y1, -z], [-x, y1, z]);
    parts.add(name, color, t.geometry());
}

// A pitched roof from the eaves at `eave` to a ridge `rise` higher. A gable roof has its ridge
// along the whole length, and the gable triangles take the wall color. A hip roof slopes at the
// ends too, with 45° hips in plan.
function pitchedRoof(parts, p, W, L, eave, rise, wallName, wallColor) {
    const roof = triangles(), gable = triangles(), x = W / 2, z = L / 2, top = eave + rise;
    const hip = p.roofStyle === "hip" ? Math.min(x, z) : 0, ridge = z - hip;
    roof.quad([-x, eave, -z], [-x, eave, z], [0, top, ridge], [0, top, -ridge]);
    roof.quad([x, eave, z], [x, eave, -z], [0, top, -ridge], [0, top, ridge]);
    if (hip > 0) {
        roof.tri([-x, eave, z], [x, eave, z], [0, top, ridge]);
        roof.tri([x, eave, -z], [-x, eave, -z], [0, top, -ridge]);
    } else {
        gable.tri([-x, eave, z], [x, eave, z], [0, top, z]);
        gable.tri([x, eave, -z], [-x, eave, -z], [0, top, -z]);
    }
    parts.add("Roof", p.roofColor, roof.geometry());
    if (!gable.empty) parts.add(wallName, wallColor, gable.geometry());
}

function flatRoof(parts, p, W, L, top, parapet) {
    const roof = triangles(), x = W / 2, z = L / 2;
    const level = top - parapet, ix = Math.max(.01, x - (parapet > 0 ? WALL : 0)), iz = Math.max(.01, z - (parapet > 0 ? WALL : 0));
    roof.quad([-ix, level, -iz], [-ix, level, iz], [ix, level, iz], [ix, level, -iz]);
    parts.add("Roof", p.roofColor, roof.geometry());
    if (parapet <= 0) return;
    // The inside faces of the parapet and its coping.
    const inner = triangles();
    inner.quad([-ix, level, -iz], [ix, level, -iz], [ix, top, -iz], [-ix, top, -iz]);
    inner.quad([ix, level, -iz], [ix, level, iz], [ix, top, iz], [ix, top, -iz]);
    inner.quad([ix, level, iz], [-ix, level, iz], [-ix, top, iz], [ix, top, iz]);
    inner.quad([-ix, level, iz], [-ix, level, -iz], [-ix, top, -iz], [-ix, top, iz]);
    inner.quad([-x, top, -z], [x, top, -z], [ix, top, -iz], [-ix, top, -iz]);
    inner.quad([x, top, -z], [x, top, z], [ix, top, iz], [ix, top, -iz]);
    inner.quad([x, top, z], [-x, top, z], [-ix, top, iz], [ix, top, iz]);
    inner.quad([-x, top, z], [-x, top, -z], [-ix, top, -iz], [-ix, top, iz]);
    parts.add("Walls", p.wallColor, inner.geometry());
}

const pitched = p => p.roofRise > .05;

// The height of a barrel-vault bay above its eaves, at x from the middle of the bay.
// A circular segment cannot rise more than half its span: a higher rise uses the ellipse.
export function archRise(p, span, x) {
    const rise = p.roofRise, half = span / 2;
    if (rise <= 0) return 0;
    if (p.archProfile === "ellipse" || rise > half) {
        const t = Math.min(1, Math.abs(x) / half);
        return rise * Math.sqrt(Math.max(0, 1 - t * t));
    }
    const radius = (half * half + rise * rise) / (2 * rise);
    return rise - radius + Math.sqrt(Math.max(0, radius * radius - x * x));
}

// Intersecting circular vaults whose outer arcs carry on down to end walls lower than the
// valleys: the inner span s (apex to apex) that fills the width, and the overhang d from the
// outer apex to the end wall. Null when the shape does not have that form.
export function vaultLayout(p) {
    const W = p.width, bays = p.bays, rise = p.roofRise, drop = p.height - p.endEave;
    if (!(p.endEave > 0 && drop > 0 && rise > 0) || p.archProfile === "ellipse") return null;
    const overhang = s => {
        const radius = (s * s / 4 + rise * rise) / (2 * rise), c = radius - rise - drop;
        return c > 0 ? Math.sqrt(radius * radius - c * c) : radius;
    };
    if (overhang(1e-3) * 2 > W) return null;
    let lo = 1e-3, hi = W / Math.max(1, bays - 1);
    for (let i = 0; i < 60; i++) {
        const s = (lo + hi) / 2;
        if ((bays - 1) * s + 2 * overhang(s) > W) hi = s; else lo = s;
    }
    const s = (lo + hi) / 2;
    return {span: s, overhang: overhang(s), radius: (s * s / 4 + rise * rise) / (2 * rise)};
}

// A row of barrel-vault bays side by side across the width, each vault along the length, as on
// many airfield hangars. Brick plinth below, metal cladding above.
// With an end-wall eave (endEave) lower than the wall height, the vaults are arcs of one circle
// that meet in valleys at the wall height, and the outer arcs carry on down to the end walls.
export function archedHangar(p, parts) {
    const W = p.width, L = p.length, valley = p.height, bays = p.bays, steps = segments(p,24);
    const vaults = vaultLayout(p);
    const span = vaults ? vaults.span : W / bays, eave = vaults ? p.endEave : valley;
    const plinth = Math.min(p.plinthHeight, eave);
    // Height of the roof at x: equal bays, or the nearest apex of the intersecting vaults.
    const roofAt = x => {
        if (!vaults) {
            const bay = Math.min(bays - 1, Math.floor((x + W / 2) / span));
            return valley + archRise(p, span, x + W / 2 - (bay + .5) * span);
        }
        const first = -W / 2 + vaults.overhang;
        const apex = first + Math.max(0, Math.min(bays - 1, Math.round((x - first) / span))) * span;
        const u = Math.min(Math.abs(x - apex), vaults.radius);
        return valley + p.roofRise - vaults.radius + Math.sqrt(vaults.radius * vaults.radius - u * u);
    };
    // Break points: the end walls and every valley, so each valley is a vertex of the roof.
    const breaks = [-W / 2];
    if (vaults) for (let i = 1; i < bays; i++) breaks.push(-W / 2 + vaults.overhang + (i - .5) * span);
    else for (let i = 1; i < bays; i++) breaks.push(-W / 2 + i * span);
    breaks.push(W / 2);
    const line = [];
    for (let b = 0; b < breaks.length - 1; b++) {
        const x0 = breaks[b], x1 = breaks[b + 1], n = Math.max(2, Math.round(steps * (x1 - x0) / span));
        for (let k = b === 0 ? 0 : 1; k <= n; k++) {
            const x = x0 + (x1 - x0) * k / n;
            // Sample each valley from its own side, so the intersection is exact.
            line.push([x, k === n && b < breaks.length - 2 ? valley : k === 0 && b > 0 ? valley : roofAt(x)]);
        }
    }
    if (vaults) { line[0][1] = eave; line[line.length - 1][1] = eave; }
    const roof = triangles(), ends = triangles();
    for (let i = 0; i < line.length - 1; i++) {
        const [xa, ya] = line[i], [xb, yb] = line[i + 1];
        roof.quad([xa, ya, -L / 2], [xb, yb, -L / 2], [xb, yb, L / 2], [xa, ya, L / 2]);
        for (const z of [-L / 2, L / 2]) ends.quad([xa, plinth, z], [xb, plinth, z], [xb, yb, z], [xa, ya, z]);
    }
    parts.add("Roof", p.roofColor, roof.geometry());
    parts.add("Wall cladding", p.wallColor, ends.geometry());
    const sides = triangles();
    for (const x of [-W / 2, W / 2]) sides.quad([x, plinth, -L / 2], [x, plinth, L / 2], [x, eave, L / 2], [x, eave, -L / 2]);
    if (eave > plinth) parts.add("Wall cladding", p.wallColor, sides.geometry());
    if (plinth > 0) boxWalls(parts, "Brick plinth", p.plinthColor, W, L, 0, plinth);
    // Sliding doors across each bay of the front (+Z) end.
    if (p.doorHeight > 0) for (let bay = 0; bay < bays; bay++) {
        const width = span * .86, x = vaults ? -W / 2 + vaults.overhang + bay * span : -W / 2 + (bay + .5) * span;
        const height = Math.min(p.doorHeight, Math.min(roofAt(x - width / 2), roofAt(x + width / 2)) - .2);
        parts.box("Hangar doors", p.doorColor, x, height / 2, L / 2 + .1, width, height, .2);
    }
}

// An optional continuous ribbon on edge 0–1 (-Z). Fit the runs to this
// edge by count, independent of the opposite edge on a trapezoidal site.
// Reserve one bay of stone either side of each detached end group.
function ribbonFacade(parts, p, random, W, L, base, rows, storey, lit) {
    const ends = p.ribbonEnds, count = p.ribbonCount;
    const pitch = W / (count + 2*(ends+2)), half = count*pitch/2;
    const height = Math.min(p.ribbonHeight, storey*.95);
    const frame = Math.min(p.ribbonFrame, pitch*.4, height*.4);
    const glass = triangles(), metal = triangles(), stone = triangles(), trim = triangles();
    // Tile one plane rather than overlaying coplanar panes and frames.
    const z = -L/2 - .035;
    function panel(batch, left, right, low, high) {
        batch.quad([left,low,z],[right,low,z],[right,high,z],[left,high,z]);
    }
    function section(left, n, y, backing) {
        const right = left + n*pitch;
        const bottom = y + .4*(storey-height), top = bottom + height;
        panel(backing,left,right,y,bottom);
        panel(backing,left,right,top,y+storey);
        panel(metal,left,right,bottom,bottom+frame);
        panel(metal,left,right,top-frame,top);
        const a = bottom+frame, b = top-frame;
        panel(metal,left,left+frame/2,a,b);
        for (let i=0; i<n; i++) {
            const x = left + (i+1)*pitch;
            panel(random() < p.litFraction ? lit : glass, x-pitch+frame/2,x-frame/2,a,b);
            panel(metal, x-frame/2,Math.min(right,x+frame/2),a,b);
        }
    }
    for (const left of [-W/2,half]) {
        const right = left+(ends+2)*pitch, top = base+rows*storey;
        panel(trim,left,left+pitch,base,top);
        panel(trim,right-pitch,right,base,top);
    }
    for (let row=0;row<rows;row++) {
        const y = base + row*storey;
        section(-half,count,y,stone);
        if (ends) {
            section(-W/2+pitch,ends,y,trim);
            section(half+pitch,ends,y,trim);
        }
    }
    if (!glass.empty) parts.add("Ribbon windows",p.windowColor,glass.geometry());
    parts.add("Ribbon frames",p.ribbonMetal,metal.geometry());
    parts.add("Ribbon spandrels",p.wallColor,stone.geometry());
    parts.add("End panels",p.ribbonTrim,trim.geometry());
}

// Window panes on the four facades: `rows` storeys from `base`, each `storey` high.
function facadeWindows(parts, p, random, W, L, base, rows, storey) {
    const paneHeight = storey * p.windowHeight, sill = base + (storey - paneHeight) * .55;
    // One pair of triangles per pane keeps tall blocks inexpensive to edit.
    const windows = triangles(), lit = triangles();
    for (const [length, axis, side] of [[W, "x", -1], [W, "x", 1], [L, "z", -1], [L, "z", 1]]) {
        if (axis === "x" && side === -1 && p.ribbonCount > 0) {
            ribbonFacade(parts,p,random,W,L,base,rows,storey,lit);
            continue;
        }
        const count = Math.max(1, Math.floor((length - 1) / p.windowSpacing));
        const pitch = length / count, width = Math.min(pitch - .2, p.windowSpacing * p.windowWidth);
        const out = side*((axis === "x" ? L : W) / 2 + .035);
        const point = (u,y) => axis === "x" ? [u,y,out] : [out,y,u];
        for (let row = 0; row < rows; row++) for (let i = 0; i < count; i++) {
            const x = -length / 2 + (i + .5) * pitch, y = sill + row * storey;
            const batch = random() < p.litFraction ? lit : windows;
            batch.quad(point(x-width/2,y),point(x+width/2,y),point(x+width/2,y+paneHeight),point(x-width/2,y+paneHeight));
        }
    }
    if (!windows.empty) parts.add("Windows",p.windowColor,windows.geometry());
    if (!lit.empty) parts.add("Lit windows",p.litColor,lit.geometry(),p.litColor);
}

function officeRoof(parts, p, W, L, H) {
    if (p.roofStyle === "dome") {
        flatRoof(parts,p,W,L,H,0);
        const dome = new SphereGeometry(1,segments(p,32),8,0,2*Math.PI,0,Math.PI/2);
        dome.scale(.46*W,p.roofRise,.46*L).translate(0,H,0);
        parts.add("Roof",p.roofColor,dome);
    } else if (p.roofStyle === "truncated" || p.roofStyle === "stepped") {
        // Connect successive rings rather than stacking intersecting boxes.
        const roof = triangles();
        const ring = (scale,y) => [[-1,-1],[-1,1],[1,1],[1,-1]].map(([x,z])=>
            [scale*x*W/2,H+y*p.roofRise,scale*z*L/2]);
        let lower = ring(1,0);
        function join(upper) {
            for (let i=0;i<4;i++) {
                const next = (i+1)%4;
                roof.quad(lower[i],lower[next],upper[next],upper[i]);
            }
            lower = upper;
        }
        if (p.roofStyle === "truncated") join(ring(.45,1));
        else for (let i=0;i<4;i++) {
            join(ring(1-.18*i,(i+1)/4));
            join(ring(1-.18*(i+1),(i+1)/4));
        }
        roof.quad(...lower);
        parts.add("Roof",p.roofColor,roof.geometry());
    } else {
        pitchedRoof(parts,p,W,L,H,p.roofRise,"Walls",p.wallColor);
    }
}

// A block of offices or flats with optional contrasting bands and an open base.
export function officeBlock(p, parts, random) {
    const W = p.width, L = p.length, H = p.height, storeys = p.storeys;
    const base = Math.min(p.clearance ?? 0, H * .9);
    const parapet = pitched(p) ? 0 : Math.min(p.parapet, (H-base) * .3), storey = (H - base - parapet) / storeys;
    if (base > 0) {
        const post = Math.min(.75, W / 8, L / 8);
        for (const x of [-.4,.4]) for (const z of [-.4,.4])
            parts.box("Columns", p.wallColor, W*x, base/2, L*z, post, base, post);
        const thickness = Math.min(.25, storey*.1);
        parts.box("Soffit", p.wallColor, 0, base + thickness/2, 0, W-.01, thickness, L-.01);
    }
    boxWalls(parts, "Walls", p.wallColor, W, L, base, H);
    if (p.bandColor.toLowerCase() !== p.wallColor.toLowerCase()) {
        // A band from each floor to the sills above it, and one from the top windows to the roof.
        const paneHeight = storey * p.windowHeight, band = (storey - paneHeight) * .55;
        for (let row = 0; row < storeys; row++)
            parts.box("Facade bands", p.bandColor, 0, base + row * storey + band / 2, 0, W + .03, band, L + .03);
        const top = base + (storeys - 1) * storey + band + paneHeight;
        if (H - top > .05) parts.box("Facade bands", p.bandColor, 0, (top + H) / 2, 0, W + .03, H - top, L + .03);
    }
    facadeWindows(parts, p, random, W, L, base, storeys, storey);
    if (pitched(p)) officeRoof(parts, p, W, L, H);
    else flatRoof(parts, p, W, L, H, parapet);
}

// A warehouse, workshop or hangar with a pitched roof, a plinth and roller or hangar doors on
// the front (+Z) end.
export function warehouse(p, parts) {
    const W = p.width, L = p.length, eave = p.height, plinth = Math.min(p.plinthHeight, eave);
    if (plinth > 0) boxWalls(parts, "Plinth", p.plinthColor, W, L, 0, plinth);
    boxWalls(parts, "Wall cladding", p.wallColor, W, L, plinth, eave);
    if (pitched(p)) pitchedRoof(parts, p, W, L, eave, p.roofRise, "Wall cladding", p.wallColor);
    else flatRoof(parts, p, W, L, eave, 0);
    const count = p.doorCount, width = Math.min(p.doorWidth, W / Math.max(1, count) - .4), height = Math.min(p.doorHeight, eave - .2);
    for (let i = 0; i < count; i++)
        parts.box("Doors", p.doorColor, -W / 2 + (i + .5) * W / count, height / 2, L / 2 + .06, width, height, .12);
}
