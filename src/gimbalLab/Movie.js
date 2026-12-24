import { VideoExportManager, createVideoExportFramePlan } from "../VideoExporter";
import { drawCaptureView, prepareCaptureFrame } from "../VideoCaptureFrame";
import { nextAnimationFrame } from "../ExportFrameSettler";
import { targetSpeed } from "./Flight";

const aimText = { sweep: "Cloud-derived sweep", follow: "Exact tracking", bumps: "Track + bumps" };

// Render Video owns playback, encoding, progress, download and restoration.
// Each lab layout supplies its canvas and draws one output frame at a time.
export function exportLabVideo({ canvas, frames, fps, name, draw, cancelled, progress, views = [] }) {
    const exporter = new VideoExportManager();
    exporter.videoFormat = "mp4-h264";
    exporter.backgroundLoadingMode = "off";
    function check() {
        if (cancelled()) throw new DOMException("Cancelled", "AbortError");
    }
    const plan = {
        ...createVideoExportFramePlan({ startFrame: 0, endFrame: frames - 1, sourceFps: fps }),
        layout: { width: canvas.width, height: canvas.height, scale: 1 },
        outputName: name,
        progressLabel: "Rendering Gimbal Lab…",
        onFrame: progress,
        createCapture() {
            const visible3DViewIds = views.map((view) => view.id);
            return {
                visible3DViewIds,
                async render(i, settler) {
                    check();
                    // The overhead inspection rotates around a single held frame.
                    if (views.length) await prepareCaptureFrame(i, settler, visible3DViewIds);
                    check();
                    draw(i);
                    await nextAnimationFrame();
                    check();
                },
                finish: () => canvas,
                dispose() {},
            };
        },
    };
    return exporter.exportViewportVideo({ plan, includeAudio: false });
}

export function saveMovie({ look, hud, video, bank, globe, p, cancelled, progress }) {
    const canvas = document.createElement("canvas");
    const width = (canvas.width = globe ? 1560 : 1536);
    const height = (canvas.height = globe ? 1080 : 840);
    const ctx = canvas.getContext("2d", { alpha: false });
    function square(src, x) {
        const size = Math.min(src.width, src.height);
        ctx.drawImage(src, (src.width - size) / 2, (src.height - size) / 2, size, size, x, 64, 720, 720);
    }

    return exportLabVideo({
        canvas,
        frames: 1031,
        fps: 30000 / 1001,
        name: "Gimbal-" + (globe ? "World-" : "") + p.path + "-" + p.aim,
        views: globe ? [look, globe.main] : [look],
        cancelled,
        progress,
        draw(i) {
            const data = video.videoData;
            if (globe) return drawWorldFrame({ globe, ctx, look, hud, data, i, p });
            ctx.fillStyle = "#0b1824";
            ctx.fillRect(0, 0, width, height);
            ctx.font = "600 23px system-ui";
            ctx.fillStyle = "#8fe5d9";
            ctx.fillText(bank ? "3D CLOUD FIELD" : "NAVY RECORDING", 32, 43);
            ctx.fillStyle = "#ffcb86";
            ctx.fillText("SITREC LOOK VIEW", 784, 43);
            ctx.fillStyle = "#e5edf7";
            ctx.fillText("Frame " + i, 1330, 43);
            drawCaptureView(look, i);
            square(look.canvas, 784);
            if (hud.visible) {
                drawCaptureView(hud, i);
                square(hud.canvas, 784);
            }
            if (bank) {
                bank.draw();
                square(bank.canvas, 32);
                if (bank.lines.width) square(bank.lines, 32);
            } else {
                drawCaptureView(video, i);
                const image = data.getImageNoPurge(i);
                if (!image) throw Error("Unavailable video frame " + i);
                square(image, 32);
            }

            ctx.font = "20px system-ui";
            ctx.fillStyle = "#c6d9e6";
            ctx.fillText(aimText[p.aim], 32, 819);
            ctx.fillText("Gimbal Lab  ·  " + p.path + "  ·  Modeled cloud field", 784, 819);
        },
    });
}

// Read the actual Sitrec canvases immediately after each render. Overlay the
// names separately because the interactive World labels live in the DOM.
export function drawWorldFrame({ globe, ctx, look, hud, data, i, p }) {
    const { main, world, flight, scene } = globe;
    const bright = "#edf6ff",
        mint = "#86dfda",
        gold = "#ffce76",
        blue = "#53e6ff",
        pink = "#ff8aba",
        muted = "#b4ccdc";
    const text = (s, x, y, size, color = bright, bold = 500) => {
        ctx.fillStyle = color;
        ctx.font = bold + " " + size + "px system-ui";
        ctx.fillText(s, x, y);
    };
    ctx.fillStyle = "#071623";
    ctx.fillRect(0, 0, 1560, 1080);
    const left = 28,
        top = 70,
        size = 945;
    const side = 1024,
        w = 452;
    const src = main.canvas;
    const image = data.getImageNoPurge(i);
    if (!image) throw Error("Unavailable video frame " + i);
    ctx.drawImage(image, side, top, w, w);
    const crop = (src, y) => {
        const m = Math.min(src.width, src.height);
        ctx.drawImage(src, (src.width - m) / 2, (src.height - m) / 2, m, m, side, y, w, w);
    };
    drawCaptureView(look, i);
    crop(look.canvas, 563);
    if (hud.visible) {
        drawCaptureView(hud, i);
        crop(hud.canvas, 563);
    }
    drawCaptureView(main, i);
    const scale = size / Math.min(src.width, src.height);
    const x0 = left + (size - src.width * scale) / 2,
        y0 = top + (size - src.height * scale) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, size, size);
    ctx.clip();
    ctx.drawImage(src, x0, y0, src.width * scale, src.height * scale);
    for (const [j, label] of world.labels.entries()) {
        if (label.style.display === "none") continue;
        const x = x0 + label.offsetLeft * (src.width / main.div.clientWidth) * scale,
            y = y0 + label.offsetTop * (src.height / main.div.clientHeight) * scale;
        if (x + 124 > left + size || y < top || y + 32 > top + size) continue;
        ctx.fillStyle = "#051722e6";
        ctx.fillRect(x, y, 124, 32);
        text(label.textContent, x + 8, y + 23, 18, [blue, pink, gold][j], 650);
    }
    if (world.route.caption) {
        ctx.fillStyle = "#051722ed";
        ctx.font = "600 20px system-ui";
        ctx.fillRect(left + 14, top + size - 56, ctx.measureText(world.route.caption).width + 24, 42);
        text(world.route.caption, left + 26, top + size - 28, 20, gold, 600);
    }
    ctx.drawImage(world.tour.charts, left + 14, top + 14, 211, 396);
    ctx.restore();
    ctx.strokeStyle = "#345063";
    ctx.lineWidth = 1;
    ctx.strokeRect(left, top, size, size);
    ctx.strokeRect(side, top, w, w);
    ctx.strokeRect(side, 563, w, w);
    const t = scene.frame[i][0],
        g = flight[i];
    const title =
        t < 1.5
            ? "At the Look camera"
            : t < 6
              ? "Following the Look rays"
              : t < 12
                ? "The 3D cloud bank"
                : t < 20
                  ? "The two flight paths"
                  : t < 31
                    ? "Across the cloud bank"
                    : "The full scene";
    text("GIMBAL   /   WORLD", left, 44, 21, mint, 700);
    text(title, 281, 46, 28, bright, 650);
    text("FRAME  " + String(i).padStart(4, "0") + "     " + t.toFixed(2) + " s", 702, 44, 20, muted, 600);
    text("NAVY RECORDING", side, 45, 21, mint, 700);
    const { tas, gs } = targetSpeed(scene, p.path, i);
    text(Math.round(tas) + " KTAS  ·  " + Math.round(gs) + " kt GS", side + 213, 551, 17, pink, 600);
    text("SITREC LOOK VIEW", side, 551, 20, gold, 700);
    text("Platform", left, 1052, 20, blue, 660);
    text("Target", 156, 1052, 20, pink, 660);
    text("0.35° frustum", 258, 1052, 20, gold, 660);
    text(
        "Heading " +
            (((((g.heading * 180) / Math.PI) % 360) + 360) % 360).toFixed(1) +
            "°   ·   Bank " +
            ((g.b * 180) / Math.PI).toFixed(1) +
            "°",
        468,
        1052,
        20,
    );
    text("Jet symbol enlarged", 784, 1052, 18, muted);
    text(aimText[p.aim], side, 1052, 19, bright);
    const route = { Level50: "50 NM · variable turn", Turn50: "50 NM · steady turn" };
    text(route[p.path] ?? p.path + " · model", 1262, 1052, 18, muted);
    ctx.fillStyle = mint;
    ctx.fillRect(0, 1076, (1560 * i) / (scene.frame.length - 1), 4);
}
