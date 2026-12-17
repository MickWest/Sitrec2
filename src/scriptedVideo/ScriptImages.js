import {sampleCurve} from "./ScriptMapCommands";

// A script can only name an embedded raster. Never use a script argument
// as a URL, or send the image bytes through the script worker.
const raster = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i;

async function decode(dataURL) {
    const image = new Image();
    image.src = dataURL;
    await image.decode();
    return image;
}

export class ScriptImages {
    constructor(saved) {
        this.assets = new Map();
        for (const entry of Array.isArray(saved) ? saved : []) {
            if (typeof entry?.name !== "string" || !entry.name.trim() ||
                typeof entry.dataURL !== "string" || !raster.test(entry.dataURL)) continue;
            this.assets.set(entry.name, {dataURL:entry.dataURL});
        }
    }

    serialize() {
        return Array.from(this.assets, ([name, {dataURL}]) => ({name, dataURL}));
    }

    async importFile(file) {
        const dataURL = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error("Could not read the file"));
            reader.onload = () => resolve(reader.result);
            reader.readAsDataURL(file);
        });
        if (!raster.test(dataURL)) throw new Error("Choose a PNG, JPEG or WebP image");
        const image = await decode(dataURL);
        const base = file.name.replace(/\.[^.]+$/, "").replace(/["\\\r\n]/g, " ").trim() || "Image";
        let name = base;
        for (let n = 2; this.assets.has(name); ++n) name = base + " " + n;
        this.assets.set(name, {dataURL, ready:Promise.resolve(image)});
        return name;
    }

    // Resolve only the active script's cues. Concurrent cues and repeated
    // parses share the same decode, including while it is still pending.
    async prepare(events, errors) {
        await Promise.all(events.map(async e => {
            const asset = this.assets.get(e.name);
            if (asset) {
                asset.ready ??= decode(asset.dataURL).catch(() => null);
                e._image = await asset.ready;
                if (e._image) return;
            }
            e.invalid = true;
            errors.push(`line ${e.line}: ${asset ? "Cannot decode" : "Missing"} image "${e.name}"`);
        }));
    }
}

// Draw in output coordinates for both preview and export. Crop at the
// source for cover so no pixels spill into a neighbouring panel.
export function drawScriptImage(ctx, w, h, t, e) {
    const image = e._image, dt = t - e.start;
    if (!image || e.invalid || dt < -1e-7 || dt >= e.dur - 1e-7) return;
    const {left = 0, top = 0, width = 1-left, height = 1-top, fit = "contain",
        opacity = 1, fadeIn = 0, fadeOut = 0} = e.options;
    const alpha = sampleCurve(opacity, dt, e.dur) *
        Math.min(1, fadeIn ? dt / fadeIn : 1, fadeOut ? (e.dur - dt) / fadeOut : 1);
    if (alpha <= 0) return;
    const iw = image.naturalWidth, ih = image.naturalHeight;
    const bw = w * width, bh = h * height;
    let sw = iw, sh = ih, dw = bw, dh = bh;
    if (fit === "contain") {
        const scale = Math.min(bw / iw, bh / ih);
        dw = iw * scale;
        dh = ih * scale;
    } else if (fit === "cover") {
        const scale = Math.max(bw / iw, bh / ih);
        sw = bw / scale;
        sh = bh / scale;
    }
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(image, (iw-sw)/2, (ih-sh)/2, sw, sh,
        left*w + (bw-dw)/2, top*h + (bh-dh)/2, dw, dh);
    ctx.restore();
}
