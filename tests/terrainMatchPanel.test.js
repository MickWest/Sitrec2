/** @jest-environment jsdom */
import {openTerrainMatchPanel} from "../src/skyline/TerrainMatchPanel";
import {generateKeyPairSync, webcrypto} from "node:crypto";
import {terrainPairingCode} from "../src/skyline/TerrainPairing";

const defaults = {
    lat: 45.5, lon: 11.5, radiusM: 100, spacingM: 50, refine: 1, rangeKm: 30, nearM: 0,
    aglM: 1.7, pitch: [-15, 10], heading: [330, 390], roll: [-8, 8], hfov: [40, 90],
    water: "auto", offline: false,
};
const row = {lat: 45.5, lon: 11.5, alt_m: 1320, heading: 5, pitch: -3, roll: 1, hfov: 54, loss: .07};
const result = {
    ranked: [row, {...row, loss: .09}], skylineOnly: row,
    warnings: ["<svg onload=alert()>"], sitesRanked: 2, sitesTested: 3,
    comparisonHtml: "<p>Viewer</p>",
};
const get = selector => document.querySelector(".terrainMatch " + selector);
const button = action => get(`[data-action="${action}"]`);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
let panel;
function open(extra = {}) {
    const params = {
        imageUrl: "data:image/jpeg;base64,AA==", width: 600, height: 400, defaults,
        search: jest.fn().mockResolvedValue(result),
        detect: jest.fn().mockResolvedValue({observations: {size: [600,400], skyline: [[0,10],[50,40]]}}),
        apply: jest.fn().mockResolvedValue(true), onClose: jest.fn(), ...extra,
    };
    panel = openTerrainMatchPanel(params);
    return params;
}

afterEach(() => { panel?.close(); });

test("pairing is local, checks the public code and can be forgotten without sending a frame", async () => {
    Object.defineProperty(window, "crypto", {value: webcrypto, configurable: true});
    const {detect, search} = open();
    const input = get('[name="pairingCode"]');
    const {publicKey} = generateKeyPairSync("ec", {namedCurve: "prime256v1"});
    const code = publicKey.export({type: "spki", format: "der"}).toString("base64");
    input.value = "not a pairing code";
    await button("pair").onclick();
    expect(terrainPairingCode()).toBe("");
    input.value = code;
    await button("pair").onclick();
    expect(terrainPairingCode()).toBe(code);
    expect(input.value).toBe("");
    await button("forget").onclick();
    expect(terrainPairingCode()).toBe("");
    expect(detect).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
});

test("opening has no side effects, comparison is isolated, and only explicit rank selection applies", async () => {
    const {detect, search, apply} = open();
    expect(detect).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
    expect(get("image").getAttribute("href")).toMatch(/^data:image\/jpeg/);
    expect(get("iframe").hasAttribute("srcdoc")).toBe(false);
    button("search").click();
    await tick();
    expect(search.mock.calls[0][0]).toEqual({options: defaults});
    expect(apply).not.toHaveBeenCalled();
    expect(get("iframe").getAttribute("sandbox")).toBe("allow-scripts");
    expect(get("iframe").srcdoc).toContain(result.comparisonHtml);
    expect(get(".results svg")).toBeNull();
    get("tr:last-child td button").click();
    await tick();
    expect(apply).toHaveBeenCalledWith(2);
    expect(get(".status").textContent).toMatch(/Applied/);
});

test("marking a letterboxed photo preserves oriented pixel coordinates, detected skyline, undo and ridge grouping", async () => {
    const {search} = open();
    button("detect").click();
    await tick();
    const svg = get("svg");
    svg.getBoundingClientRect = () => ({left: 0, top: 0, width: 300, height: 300});
    svg.setPointerCapture = jest.fn();
    function tap(x,y) {
        const e = {pointerId: 1, button: 0, clientX: x, clientY: y, type: "pointerdown"};
        svg.onpointerdown(e);
        svg.onpointerup({...e, type: "pointerup"});
    }
    get('[data-mode="ridges"]').click();
    tap(30,10); // top letterbox
    tap(40,100);
    button("search").click();
    expect(search).not.toHaveBeenCalled();
    tap(60,120);
    button("next").click();
    tap(70,150);
    tap(120,150);
    get('[data-mode="flat"]').click();
    tap(40,200);
    button("undo").click();
    button("search").click();
    await tick();
    expect(search.mock.calls[0][0].observations).toMatchObject({
        skyline: [[0,10],[50,40]], ridges: [[[80,100],[120,140]],[[140,200],[240,200]]], flat: [],
    });
});

test("cancel aborts the active request and ignores late progress and results", async () => {
    let finish;
    const {search} = open({search: jest.fn(() => new Promise(resolve => {finish = resolve;}))});
    button("search").click();
    const [, progress, signal] = search.mock.calls[0];
    progress({message: "Ranking", percent: 25});
    expect(get("progress").value).toBe(25);
    button("cancel").click();
    expect(signal.aborted).toBe(true);
    progress({message: "Stale"});
    finish(result);
    await tick();
    expect(get(".status").textContent).toMatch(/Cancelled/);
    expect(button("compare").disabled).toBe(true);
});

test("review, close, reopen and release the keyboard while a request is in flight", () => {
    const shortcut = jest.fn();
    document.addEventListener("keydown", shortcut);
    try {
        const {onClose} = open({initialResult: result});
        expect(get("iframe").hidden).toBe(false);
        const press = key => document.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true}));
        press("s");
        press("Escape");
        panel.close();
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(shortcut).not.toHaveBeenCalled();
        const {detect} = open({detect: jest.fn(() => new Promise(() => {}))});
        button("detect").click();
        panel.close();
        expect(detect.mock.calls[0][1].aborted).toBe(true);
        press("s");
        expect(shortcut).toHaveBeenCalledTimes(1);
    } finally {
        document.removeEventListener("keydown", shortcut);
    }
});

test("invalid limits prevent running, advanced settings reach the worker and errors leave the form usable", async () => {
    const {search} = open({search: jest.fn().mockRejectedValue(new Error("Bridge disconnected"))});
    get('[name="hfov1"]').value = 1;
    button("search").click();
    expect(search).not.toHaveBeenCalled();
    get('[name="hfov1"]').value = 60;
    get('[name="sites"]').value = "[[45,11]]";
    get('[name="landmarks"]').value = "[[20,15,45,11]]";
    get('[name="offline"]').checked = true;
    button("search").click();
    await tick();
    expect(search.mock.calls[0][0]).toMatchObject({
        sites: [[45,11]], landmarks: [[20,15,45,11]], options: {offline:true},
    });
    expect(get(".status").textContent).toContain("Bridge disconnected");
    expect(button("search").disabled).toBe(false);
});

test("reopening an automatic result retains water settings without silently disabling contrast", async () => {
    const waterGeoJSON = {type: "Polygon", coordinates: [[[0,0],[0,1],[1,0],[0,0]]]};
    const observations = {size: [600,400], skyline: [[1,10],[2,10]]};
    const {search} = open({
        initialResult: {...result, observations},
        initialParams: {waterGeoJSON, waterLevelM: 0, altM: 2000},
    });
    button("photo").click();
    expect(get("svg path")).not.toBeNull();
    button("search").click();
    await tick();
    const request = search.mock.calls[0][0];
    expect(request).toMatchObject({waterGeoJSON, waterLevelM: 0, altM: 2000});
    expect(request.observations).toBeUndefined();
});

test("changing detected marks sends edited observations without altering the cached search", async () => {
    const observations = {size: [600,400], skyline: [[1,10],[2,10]]};
    const {search} = open({initialResult: {...result, observations}});
    button("photo").click();
    const svg = get("svg");
    svg.getBoundingClientRect = () => ({left: 0, top: 0, width: 600, height: 400});
    svg.setPointerCapture = jest.fn();
    const event = {button: 0, pointerId: 2, clientX: 3, clientY: 10};
    svg.onpointerdown(event);
    svg.onpointerup({...event, type: "pointerup"});
    expect(button("compare").disabled).toBe(true);
    button("search").click();
    await tick();
    expect(search.mock.calls[0][0].observations.skyline).toEqual([[1,10],[2,10],[3,10]]);
    expect(observations.skyline).toHaveLength(2);
});

test("an unrecognized layer is reported instead of silently discarding the marks", async () => {
    open();
    const file = get(".edit input[type=file]");
    const bad = {size: [600,400], ridge: [[1,2],[2,3]]};
    Object.defineProperty(file, "files", {value: [{text: async () => JSON.stringify(bad)}]});
    await file.onchange();
    expect(get(".status").textContent).toMatch(/Unknown marks field ridge/);
});
