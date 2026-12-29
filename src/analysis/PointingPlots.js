import {nearestIndex} from "./PointingReview";

const cyan = "#66dfef";
const amber = "#ffbf69";
const green = "#a4ff81";
const finite = Number.isFinite;

export function drawTimeline(canvas, clip, x, field, reveal, scale) {
    const width = canvas.width = Math.max(100, Math.round(canvas.clientWidth * devicePixelRatio));
    const height = canvas.height = Math.round(38 * devicePixelRatio);
    const ctx = canvas.getContext("2d");
    const px = s => x(s.t) * width;
    ctx.fillStyle = "#1c2c39";
    ctx.fillRect(px(clip.samples[0]), 0, Math.max(1, (x(clip.end) - x(clip.start)) * width), height);
    ctx.strokeStyle = cyan;
    ctx.lineWidth = devicePixelRatio;
    ctx.beginPath();
    let prev;
    let connected = false;
    for (const s of clip.samples) {
        const a = px(s);
        if (prev && s.t - prev.t > clip.step * 3) {
            ctx.clearRect(px(prev), 0, a - px(prev), height);
            connected = false;
        }
        if (s.source === "missing" || (reveal && s.ref?.inside === false)) {
            ctx.fillStyle = s.source === "missing" ? "#923e55" : "#98551c";
            ctx.fillRect(a, 0, Math.max(1, (x(s.t + clip.step) - x(s.t)) * width), height);
        }
        if (finite(s[field])) {
            const b = height - 3 - (height - 6) * s[field] / (scale || 1);
            if (connected) ctx.lineTo(a, b);
            else {
                ctx.moveTo(a, b);
                ctx.lineTo(a + 1, b);
            }
        }
        connected = finite(s[field]);
        prev = s;
    }
    ctx.stroke();
    ctx.fillStyle = green;
    for (const s of clip.samples) {
        if (s.mark && !clip.ignoreMarks) ctx.fillRect(px(s) - 1, 0, 3, 9);
        else if (s.balloon) ctx.fillRect(px(s), 0, Math.max(1, (x(s.t + clip.step) - x(s.t)) * width), 2);
    }
}

export function drawPicture(canvas, clip, sample, image, reveal, overlay, zoom) {
    const w = canvas.width = image?.width || 960;
    const h = canvas.height = image?.height || 720;
    const ctx = canvas.getContext("2d");
    const size = Math.min(w, h) / 72;
    const pos = p => [(0.5 + (p.x - zoom.x) * zoom.factor) * w, (0.5 + (p.y - zoom.y) * zoom.factor) * h];
    if (image) {
        ctx.fillStyle = "#03070b";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(image, ...pos({x: -0.5, y: -0.5}), w * zoom.factor, h * zoom.factor);
    } else {
        ctx.fillStyle = "#101e2b";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#223747";
        for (let i = 1; i < 10; i++) {
            ctx.beginPath();
            ctx.moveTo(i * w / 10, 0);
            ctx.lineTo(i * w / 10, h);
            ctx.moveTo(0, i * h / 10);
            ctx.lineTo(w, i * h / 10);
            ctx.stroke();
        }
    }
    if (!sample) {
        ctx.fillStyle = "#acbdca";
        ctx.font = 4 * size + "px system-ui";
        ctx.textAlign = "center";
        ctx.fillText("No sample at this time", w / 2, h / 2);
        return;
    }
    if (!overlay) return;
    ctx.shadowColor = "#000";
    ctx.shadowBlur = size / 2;
    ctx.lineWidth = Math.max(1.5, size * 0.25);
    function symbol(point, color, shape) {
        if (!finite(point?.x)) return;
        const [x, y] = pos(point);
        ctx.strokeStyle = color;
        ctx.beginPath();
        if (shape === "ring") ctx.arc(x, y, 2 * size, 0, Math.PI * 2);
        if (shape === "box") ctx.rect(x - size, y - size, 2 * size, 2 * size);
        if (shape === "cross") {
            ctx.moveTo(x - size * 2, y);
            ctx.lineTo(x + size * 2, y);
            ctx.moveTo(x, y - size * 2);
            ctx.lineTo(x, y + size * 2);
        }
        ctx.stroke();
    }
    symbol({x: 0, y: 0}, "#fff", "cross");
    if (sample.source === "angles") symbol(sample.gap, amber, "box");
    if (reveal && finite(sample.ref?.x)) {
        ctx.beginPath();
        let next = sample;
        for (let j = nearestIndex(clip.samples, sample.t); j >= 0; j--) {
            const s = clip.samples[j];
            if (sample.t - s.t > 1e6 || next.t - s.t > 3 * clip.step || !finite(s.ref?.x)
                || s.source !== sample.source || s.kind !== sample.kind) break;
            ctx.lineTo(...pos(s.ref));
            next = s;
        }
        ctx.strokeStyle = "#66dfefaa";
        ctx.stroke();
        symbol(sample.ref, cyan, "ring");
    }
    if (sample.observation) {
        if (reveal && finite(sample.ref?.x)) {
            ctx.strokeStyle = green;
            ctx.beginPath();
            ctx.moveTo(...pos(sample.observation));
            ctx.lineTo(...pos(sample.ref));
            ctx.stroke();
        }
        if (!sample.mark && !sample.balloon) ctx.setLineDash([size * 0.6, size * 0.4]);
        symbol(sample.observation, green, "box");
    }
}
