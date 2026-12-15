// Project real world positions with the same camera as the terrain.
// Draw in the caption pass so path weights and text stay constant across
// preview sizes and supersampled renders. The ground edge stays fixed.
import {sampleCurve} from "./ScriptMapCommands";
import {clamp, smooth} from "./ScriptMath";

function projectPath({points, event}, t, camera, w, h) {
    const o = event.options;
    const value = (x, fallback) => sampleCurve(x ?? fallback, t - event.start, event.dur);
    const opacity = value(o.opacity, 1), lift = value(o.lift, 1), reveal = value(o.reveal, 1);
    if (!opacity || !reveal || points.length < 2) return null;
    const top = [], floor = [];
    const project = p => {
        const v = p.project(camera);
        if (!(v.z >= -1 && v.z <= 1)) return null;
        return {x:(v.x + 1) * w / 2, y:(1 - v.y) * h / 2};
    };
    const last = reveal * (points.length - 1);
    for (let i = 0; i <= Math.ceil(last); ++i) {
        const g = points[i].ground.clone(), p = points[i].p.clone();
        if (i > last) {
            g.lerp(points[i-1].ground, i - last);
            p.lerp(points[i-1].p, i - last);
        }
        top.push(project(p.lerp(g, 1 - lift)));
        floor.push(project(g));
    }
    return {o, top, floor, opacity, reveal, count:points.length, color:o.color || "#76edff", curtain:value(o.curtain, 0)};
}

function stroke(ctx, points, color, width) {
    ctx.beginPath();
    let started = false;
    for (const p of points) {
        if (!p) { started = false; continue; }
        if (started) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
        started = true;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
}

function wall(ctx, path, scale) {
    const {top, floor, color, opacity, curtain} = path;
    if (!curtain) return;
    ctx.globalAlpha = opacity * curtain;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 1; i < top.length; ++i) {
        const a = top[i - 1], b = top[i], c = floor[i], d = floor[i - 1];
        if (!a || !b || !c || !d) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
        ctx.closePath();
    }
    ctx.fill();
    ctx.globalAlpha = opacity * Math.min(.75, 2 * curtain);
    stroke(ctx, floor, color, 1.2 * scale);
    const step = Math.max(1, Math.ceil((top.length - 1) / 16));
    for (let i = top.length - 1; i >= 0; i -= step) {
        if (top[i] && floor[i]) stroke(ctx, [top[i], floor[i]], color, scale);
    }
}

function line(ctx, {o, top, color, opacity}, scale) {
    const width = (o.width || 3) * scale;
    ctx.globalAlpha = opacity;
    stroke(ctx, top, "rgba(4,10,19,.78)", width + 2.6 * scale);
    stroke(ctx, top, color, width);
    if (o.dots) {
        for (const p of top) {
            if (!p) continue;
            ctx.beginPath();
            ctx.arc(p.x, p.y, width * .5 + 2.4 * scale, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.lineWidth = 1.6 * scale;
            ctx.strokeStyle = "#0d141b";
            ctx.stroke();
        }
    }
}

function label(ctx, path, scale, w, h) {
    const {o, top, color, opacity, reveal} = path;
    if (!o.label) return;
    const at = o.labelAt ?? .5;
    if (at > reveal) return;
    // Anchor to a fixed sample on the *complete* line while revealing
    // fractional segments. Rounding against the growing prefix made a
    // stationary label bounce back and forth between adjacent fixes.
    const p = top[Math.round((path.count - 1) * at)];
    if (!p || p.x < 0 || p.x > w || p.y < 0 || p.y > h) return;
    const arrival = reveal === 1 ? 1 : smooth((reveal - at) / Math.min(.09, 1 - at));
    drawLocationLabel(ctx,p,o,color,opacity*arrival,scale,w,h);
}

export function drawLocationLabel(ctx,p,o,color,opacity,scale,w,h) {
    const [dx, dy] = o.offset ?? [44, -56];
    ctx.font = "600 " + 25 * scale + "px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const bw = ctx.measureText(o.label).width + 36 * scale, bh = 44 * scale;
    const x = clamp(p.x + dx * scale - (dx < 0 ? bw : 0), 12 * scale, w - bw - 12 * scale);
    const y = clamp(p.y + dy * scale - bh / 2, 12 * scale, h - bh - 12 * scale);
    const edge = Math.min(p.x, w - p.x, p.y, h - p.y);
    ctx.globalAlpha = opacity * smooth(edge / (28 * scale));
    const joint = {x:clamp(p.x, x, x + bw), y:clamp(p.y, y, y + bh)};
    stroke(ctx, [p, joint], "rgba(0,0,0,.6)", 3 * scale);
    stroke(ctx, [p, joint], color, 1.5 * scale);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5 * scale, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = "rgba(6,15,25,.9)";
    ctx.beginPath();
    ctx.roundRect(x, y, bw, bh, 7 * scale);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(o.label, x + 18 * scale, y + bh / 2);
}

export function drawMapPaths(ctx, width, height, t, rect, camera, paths) {
    const w = width * rect.width, h = height * rect.height;
    const projected = paths.map(p => projectPath(p, t, camera, w, h)).filter(Boolean);
    const scale = Math.min(width / 1920, height / 1080);
    ctx.save();
    try {
        ctx.translate(rect.left * width, rect.top * height);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        ctx.lineJoin = ctx.lineCap = "round";
        for (const p of projected) wall(ctx, p, scale);
        for (const p of projected) line(ctx, p, scale);
        for (const p of projected) label(ctx, p, scale, w, h);
    } finally {
        ctx.restore();
    }
}
