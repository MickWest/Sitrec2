/** @jest-environment jsdom */
import {getLocalComputeBridge, getTerrainComputeBridge, LocalComputeBridge} from "../src/LocalComputeBridge";
import {getTerrainComputeBridge as unavailable} from "../src/secureStubs/LocalComputeBridge";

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
            this.onmessage({data: JSON.stringify({type: "local-compute-hello",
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
