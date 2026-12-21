/** @jest-environment jsdom */
import {getLocalComputeBridge, getTerrainComputeBridge, LocalComputeBridge} from "../src/LocalComputeBridge";
import {getTerrainComputeBridge as unavailable} from "../src/secureStubs/LocalComputeBridge";
import {generateKeyPairSync, sign, webcrypto} from "node:crypto";
import {TextEncoder} from "node:util";
import {saveTerrainPairing, terrainPairingCode} from "../src/skyline/TerrainPairing";

const {publicKey, privateKey} = generateKeyPairSync("ec", {namedCurve: "prime256v1"});
const code = publicKey.export({type: "spki", format: "der"}).toString("base64");
beforeAll(() => {
    Object.defineProperty(window, "crypto", {value: webcrypto, configurable: true});
    window.TextEncoder = TextEncoder;
});
beforeEach(async () => saveTerrainPairing(code));
afterEach(() => localStorage.clear());

function proof(port, challenge) {
    const data = JSON.stringify(["sitrec-terrain-v1", window.location.origin, port, challenge]);
    return sign("sha256", Buffer.from(data), {key: privateKey, dsaEncoding: "ieee-p1363"}).toString("base64");
}

test("terrain discovery skips a motion-only server without interrupting motion", async () => {
    const motion = getLocalComputeBridge(), terrain = getTerrainComputeBridge();
    expect(terrain).not.toBe(motion);
    expect(terrain).toBe(getTerrainComputeBridge());
    const original = window.WebSocket;
    const tried = [];
    class Socket {
        static OPEN = 1;
        constructor(url) {
            this.port = Number(new URL(url).port);
            tried.push(this.port);
            this.readyState = Socket.OPEN;
            queueMicrotask(() => this.onopen());
        }
        send(message) {
            expect(JSON.parse(message).type).toBe("local-compute-client");
            const {terrainChallenge} = JSON.parse(message);
            this.onmessage({data: JSON.stringify({type: "local-compute-hello",
                terrainProof: terrainChallenge && proof(this.port, terrainChallenge),
                capabilities: {motionAnalysis: true, terrainMatch: this.port === 9795}})});
        }
        close() {
            this.readyState = 3;
            queueMicrotask(() => this.onclose());
        }
    }
    window.WebSocket = Socket;
    window.__sitrecLocalComputePorts = [9796, 9795];
    try {
        await motion.connect();
        const firstSocket = motion.ws;
        await terrain.connect();
        expect(tried).toEqual([9796, 9796, 9795]);
        expect(motion.ws).toBe(firstSocket);
        expect(firstSocket.readyState).toBe(Socket.OPEN);
        expect(motion.rememberedPort()).toBe("9796");
        expect(terrain.rememberedPort()).toBe("9795");
        await expect(unavailable().connect()).rejects.toThrow(/not available/i);
    } finally {
        motion.close();
        terrain.close();
        window.WebSocket = original;
        delete window.__sitrecLocalComputePorts;
        localStorage.clear();
    }
});

test.each(["missing", "wrong port", "old challenge", "valid"])("terrain listener proof: %s", async kind => {
    const original = window.WebSocket;
    const sent = [];
    const bridge = new LocalComputeBridge("terrainMatch");
    bridge.candidatePorts = () => [{port: 9795, probeFirst: false}];
    const params = {image: "distinctivePhoto", options: {lat: 50.112233}};
    window.WebSocket = class {
        static OPEN = 1;
        constructor() {
            this.readyState = 1;
            queueMicrotask(() => this.onopen());
        }
        send(raw) {
            const msg = JSON.parse(raw);
            sent.push(msg);
            const response = msg.type === "local-compute-client"
                ? {type: "local-compute-hello", capabilities: {terrainMatch: true},
                    terrainProof: kind === "missing" ? undefined : proof(kind === "wrong port" ? 9794 : 9795,
                        kind === "old challenge" ? "0".repeat(64) : msg.terrainChallenge)}
                : {type: "local-compute-response", id: msg.id, ok: true, result: 42};
            queueMicrotask(() => this.onmessage({data: JSON.stringify(response)}));
        }
        close() { this.readyState = 3; }
    };
    try {
        const result = bridge.request("terrain_match", params);
        if (kind === "valid") {
            await expect(result).resolves.toBe(42);
            expect(sent[1].params).toEqual(params);
            await saveTerrainPairing("");
            await expect(bridge.request("terrain_match", params)).rejects.toThrow(/Pair SitrecBridge/);
            expect(sent).toHaveLength(2);
        } else {
            await expect(result).rejects.toThrow(/verified/);
            expect(sent).toHaveLength(1);
        }
        expect(sent[0]).toEqual({type: "local-compute-client", origin: window.location.origin,
            terrainChallenge: expect.stringMatching(/^[0-9a-f]{64}$/)});
    } finally {
        bridge.close();
        window.WebSocket = original;
    }
});

test("cancellation before connection does not submit a job", async () => {
    const bridge = new LocalComputeBridge("terrainMatch");
    const ac = new AbortController();
    let connected;
    bridge.connect = () => new Promise(resolve => { connected = resolve; });
    bridge.ws = {readyState: WebSocket.OPEN, send: jest.fn()};
    const request = bridge.request("terrain_match", {}, null, ac.signal);
    ac.abort();
    await expect(request).rejects.toMatchObject({name: "AbortError"});
    connected();
    await Promise.resolve();
    expect(bridge.ws.send).not.toHaveBeenCalled();
});

test("cancellation targets only the submitted job and drops late progress", async () => {
    const bridge = new LocalComputeBridge("terrainMatch");
    const messages = [];
    bridge.connect = () => Promise.resolve();
    bridge.verifiedCode = terrainPairingCode();
    bridge.ws = {readyState: WebSocket.OPEN, send: raw => messages.push(JSON.parse(raw))};
    const ac = new AbortController();
    const progress = jest.fn();
    const request = bridge.request("terrain_match", {image: "test"}, progress, ac.signal);
    await Promise.resolve();
    const {id} = messages[0];
    const update = {data: JSON.stringify({type: "local-compute-progress", id, progress: {step: 3}})};
    bridge.handleMessage(update);
    expect(progress).toHaveBeenCalledWith({step: 3});
    ac.abort();
    await expect(request).rejects.toMatchObject({name: "AbortError"});
    expect(messages[1]).toEqual({type: "local-compute-cancel", id});
    expect(bridge.pending.size).toBe(0);
    bridge.handleMessage(update);
    expect(progress).toHaveBeenCalledTimes(1);
});
