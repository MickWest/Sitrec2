import { Globals, NodeMan, Sit, FileManager } from "../Globals";
import { GlobalScene } from "../LocalFrame";
import { ViewMan } from "../CViewManager";
import { par } from "../par";
import { DragDropHandler } from "../DragDropHandler";
import { sitrecAPI } from "../CSitrecAPI";
import { showConfirm } from "../showError";
import { BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, AdditiveBlending } from "three";
import { startLab } from "./CloudLab";

let opening;
const installedOn = new WeakSet();
export function openLab() {
    if (Globals.gimbalLab) return Globals.gimbalLab.show();
    opening ??= install().finally(() => {
        opening = undefined;
    });
    return opening;
}

async function fetchAsset(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load Gimbal data (HTTP ${response.status}).`);
    return response;
}

async function unpack(url) {
    const packed = await fetchAsset(url);
    return new Response(packed.body.pipeThrough(new DecompressionStream("gzip")));
}

async function readScene() {
    const [scene, payload] = await Promise.all([
        unpack(new URL("./data/Scene.bin", import.meta.url)).then((r) => r.json()),
        unpack(new URL("./data/Clouds.bin", import.meta.url)).then((r) => r.arrayBuffer()),
    ]);
    if (payload.byteLength !== 4 + 760 * 80 * 1024) throw Error("Incomplete cloud volume");
    const scale = new DataView(payload).getFloat32(0, true);
    const bytes = new Uint8Array(payload, 4);
    scene.density = new Float32Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) scene.density[i] = scale * (bytes[i] / 255) ** 2;
    return scene;
}

async function loadIDs() {
    const { loadRegions } = await import(/* webpackChunkName: "gimbal-cloud-ids" */ "./Regions");
    return loadRegions(fetchAsset);
}

async function install() {
    let generation = Globals.loadGeneration;
    const video = () => ViewMan.get("video", false)?.videoData;
    const reuse =
        installedOn.has(Sit) &&
        Sit.frames === 1031 &&
        video()?.frames === 1031 &&
        ["Observer", "Level50", "Gentle31", "Speed32", "Straight30", "Near8"].every((n) =>
            NodeMan.exists("Track_" + n),
        );
    const replace =
        !reuse &&
        (Sit.name !== "custom" ||
            Globals.sitchDirty ||
            FileManager.loadURL ||
            Object.keys(Sit.loadedFiles || {}).length ||
            video()?.frames ||
            NodeMan.exists("Track_Observer"));
    if (
        replace &&
        !(await showConfirm("Open the lab in a fresh sitch? Unsaved changes to this sitch will be lost.", {
            title: "Gimbal Lab",
            yesLabel: "Open lab",
            noLabel: "Cancel",
        }))
    )
        return;
    if (generation !== Globals.loadGeneration) return;
    // Keep the old scene until all required media are available.
    const status = document.createElement("div");
    status.setAttribute("role", "status");
    status.style.cssText =
        "position:fixed;inset:0;display:grid;place-items:center;background:#091625bf;color:white;font:16px system-ui;z-index:9999";
    document.body.append(status);
    const progress = (text) => (status.textContent = "Gimbal Lab · " + text);
    try {
        progress("Loading recording and 3D clouds…");
        const [scene, clip] = await Promise.all([
            readScene(),
            reuse ? null : fetchAsset(new URL("./data/Gimbal428.mp4", import.meta.url)).then((r) => r.blob()),
        ]);
        if (generation !== Globals.loadGeneration) return;
        if (replace) {
            if ((await window.newSitch("custom")) === false) return;
            generation = Globals.loadGeneration;
        }
        const lab = await startLab({
            S: Sit,
            nodes: NodeMan,
            views: ViewMan,
            par,
            Globals,
            GlobalScene,
            DragDropHandler,
            sitrecAPI,
            BufferGeometry,
            Float32BufferAttribute,
            Points,
            ShaderMaterial,
            AdditiveBlending,
            loadIDs,
            progress,
            generation,
            clip,
            scene,
        });
        if (generation !== Globals.loadGeneration) {
            lab.stop();
            return;
        }
        Globals.gimbalLab = lab;
        installedOn.add(Sit);
    } catch (error) {
        if (generation === Globals.loadGeneration) throw error;
    } finally {
        status.remove();
    }
}
