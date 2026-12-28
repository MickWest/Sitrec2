/** @jest-environment jsdom */
import {BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Texture, TextureLoader} from "three";
import {Globals, NodeMan} from "../src/Globals";
import {scriptRenderPlan} from "../src/scriptedVideo/ScriptRenderer";

jest.mock("../src/Globals", () => ({
    Globals: {equatorRadius: 6378137, polarRadius: 6378137},
    NodeMan: {list: {}, get(id) { return this.list[id]?.data; }, preRenderAll() {}, getPostRenderNodes: () => []},
}));
jest.mock("../src/VideoCaptureFrame", () => ({beginVideoCapture: () => () => {}, prepareCaptureFrame() {}}));
jest.mock("../src/timeline/MenuTimeline", () => ({applyTimeline() {}}));
jest.mock("../src/par", () => ({par: {}}));
jest.mock("../src/configUtils", () => ({SITREC_APP: "/local/"}));
jest.mock("../src/PanoramicCamera", () => ({isPanoramicCamera: () => false}));
jest.mock("../src/SphericalMath", () => ({getLocalUpVector: p => p.clone().normalize()}));

afterEach(() => {
    jest.restoreAllMocks();
    NodeMan.list = {};
});

test("a Look-only export can switch out of IR and discover a texture in a second camera", async () => {
    const load = jest.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(new Texture());
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({fillRect() {}, drawImage() {}});
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial({name: "Body paint"}));
    mesh.userData.parameters = {vehicleType: "car"};
    const scene = {}, owners = new Set();
    function pane(id, distance) {
        const camera = new PerspectiveCamera();
        const renderer = {renderBufferDirect: jest.fn(), debug: {}, getCurrentViewport: v => v.set(0, 0, 1280, 720),
            getPixelRatio: () => 1, setPixelRatio() {}};
        const view = {
            id, camera, renderer, isLookView: true, canvas: document.createElement("canvas"),
            setVisibleRaw(visible) { this.visible = visible; },
            updateIsIR() { this.isIR = sv._currentT === 0; },
            renderCanvas() {
                mesh.modelViewMatrix.makeTranslation(0, 0, -distance);
                const draw = () => renderer.renderBufferDirect(camera, scene, mesh.geometry, mesh.material, mesh);
                if (this.scriptPhotoPass) {
                    owners.add(this.scriptPhotoPass);
                    this.scriptPhotoPass.world(this, scene, draw);
                } else draw();
            },
        };
        NodeMan.list[id] = {data: view};
        return view;
    }
    const sv = {
        outW: 1280, outH: 720, outFps: 60, motionBlurSamples: 1, terrainDetail: 1, photorealistic: true,
        totalDuration: 2 / 60, _currentT: 0, prepare() {}, _enterScriptedMode: () => () => {},
        applySettingsForTime() {}, applyCameraForTime() {}, _drawTexts() {}, viewOpacityAt: () => 1,
        activeLayoutAt: () => ({
            lookView: {left: 0, top: 0, width: .5, height: 1},
            lookView2: {left: .5, top: 0, width: .5, height: 1},
        }),
    };
    const far = pane("lookView", 100000), near = pane("lookView2", 2);
    const capture = scriptRenderPlan(sv).createCapture({preview: true});
    try {
        await capture.render(0, null, false, 0);
        expect(owners.size).toBe(0);
        expect(load).not.toHaveBeenCalled();
        await capture.render(1, null, false, 1);
        expect(owners.size).toBe(1);
        expect(load).toHaveBeenCalledTimes(1);
        expect(load).toHaveBeenCalledWith(expect.stringContaining("clearcoat-v1.webp"));
        for (const view of [far, near]) {
            const submissions = view.renderer.renderBufferDirect.mock.calls;
            expect(submissions).toHaveLength(3); // IR, discovery and the complete re-render
            expect(submissions[0][3]).toBe(mesh.material);
            expect(submissions.at(-1)[3]).not.toBe(mesh.material);
            expect(view.scriptPhotoPass).toBeUndefined();
        }
        expect(near.renderer.renderBufferDirect.mock.calls[1][3]).toBe(mesh.material);
        expect(far.renderer.renderBufferDirect.mock.calls[1][3]).not.toBe(mesh.material);
    } finally {
        capture.dispose();
    }
    expect(Globals.scriptedVideoRendering).toBe(false);
    expect([...owners][0].closed).toBe(true);
});
