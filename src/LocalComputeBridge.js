import {terrainChallenge, terrainPairingCode, terrainVerificationKey, verifyTerrainBridge} from "./skyline/TerrainPairing";

const LOCAL_COMPUTE_PORT_MIN = 9780;
const LOCAL_COMPUTE_PORT_MAX = 9799;
const LOCAL_COMPUTE_CONNECT_TIMEOUT_MS = 800;
const LOCAL_COMPUTE_REQUEST_TIMEOUT_MS = 30 * 60 * 1000;
const LOCAL_COMPUTE_PORT_KEY = "sitrec.localCompute.port";
const LOCAL_COMPUTE_PROBE_PATH = "/local-compute-probe";
const LOCAL_COMPUTE_PREFERRED_PORTS = [9796];

let singleton = null;
let terrainSingleton = null;

function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export function getLocalComputeBridge() {
    if (!singleton) singleton = new LocalComputeBridge();
    return singleton;
}

// Discovery for optional terrain compute must not disconnect a motion job
// when the two workers are available on different bridge ports.
export function getTerrainComputeBridge() {
    if (!terrainSingleton) terrainSingleton = new LocalComputeBridge("terrainMatch");
    return terrainSingleton;
}

export class LocalComputeBridge {
    constructor(capability = "motionAnalysis") {
        this.capability = capability;
        this.portKey = capability === "motionAnalysis" ? LOCAL_COMPUTE_PORT_KEY : LOCAL_COMPUTE_PORT_KEY + "." + capability;
        this.ws = null;
        this.hello = null;
        this.port = null;
        this.pending = new Map();
        this.nextId = 1;
        this.connectPromise = null;
        this.lastError = null;
    }

    get connected() {
        return this.ws && this.ws.readyState === WebSocket.OPEN && this.hello;
    }

    async connect() {
        if (this.verifiedCode && this.verifiedCode !== terrainPairingCode()) this.close();
        if (this.connected) return this.hello;
        if (this.connectPromise) return this.connectPromise;

        this.connectPromise = this.scanPorts()
            .finally(() => {
                this.connectPromise = null;
            });
        return this.connectPromise;
    }

    async scanPorts() {
        this.close();
        this.lastError = null;
        const terrain = this.capability === "terrainMatch";
        const code = terrain ? terrainPairingCode() : null;
        const key = terrain ? await terrainVerificationKey(code) : null;

        for (const candidate of this.candidatePorts()) {
            const {port, probeFirst} = candidate;
            try {
                if (probeFirst && !await this.hasPortListener(port)) continue;
                const hello = await this.tryPort(port, code, key);
                if (hello?.capabilities?.[this.capability]) {
                    this.rememberPort(port);
                    return hello;
                }
                this.close();
            } catch (e) {
                this.lastError = e.message;
                this.close();
                await wait(10);
            }
        }

        if (this.capability === "terrainMatch") {
            throw new Error("No verified SitrecBridge with Terrain Match found. Check pairing and the local worker.");
        }
        throw new Error(this.lastError || "No SitrecBridge Local Compute server found");
    }

    candidatePorts() {
        const ports = [];
        const seen = new Set();
        const addPort = (port, probeFirst = true) => {
            const n = this.normalizePort(port);
            if (n == null || seen.has(n)) return;
            seen.add(n);
            ports.push({port: n, probeFirst});
        };

        addPort(this.rememberedPort(), false);
        for (const port of this.hintedPorts()) addPort(port, false);
        for (const port of LOCAL_COMPUTE_PREFERRED_PORTS) addPort(port, false);

        for (let port = LOCAL_COMPUTE_PORT_MAX; port >= LOCAL_COMPUTE_PORT_MIN; port--) {
            addPort(port, true);
        }
        return ports;
    }

    normalizePort(port) {
        const n = Number(port);
        if (!Number.isInteger(n)) return null;
        if (n < LOCAL_COMPUTE_PORT_MIN || n > LOCAL_COMPUTE_PORT_MAX) return null;
        return n;
    }

    rememberedPort() {
        try {
            return localStorage.getItem(this.portKey);
        } catch {
            return null;
        }
    }

    hintedPorts() {
        const hints = [];
        try {
            const url = new URL(window.location.href);
            hints.push(url.searchParams.get("localComputePort"));
            hints.push(url.searchParams.get("lcPort"));
        } catch {}

        const windowHints = window.__sitrecLocalComputePorts || window.__sitrecLocalComputePort;
        if (Array.isArray(windowHints)) {
            hints.push(...windowHints);
        } else {
            hints.push(windowHints);
        }
        return hints;
    }

    rememberPort(port) {
        try {
            localStorage.setItem(this.portKey, String(port));
        } catch {}
    }

    async hasPortListener(port) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 300);
        try {
            await fetch(`http://127.0.0.1:${port}${LOCAL_COMPUTE_PROBE_PATH}`, {
                mode: "no-cors",
                cache: "no-store",
                signal: controller.signal,
            });
            return true;
        } catch {
            return false;
        } finally {
            clearTimeout(timer);
        }
    }

    tryPort(port, code, key) {
        const challenge = this.capability === "terrainMatch" ? terrainChallenge() : null;
        return new Promise((resolve, reject) => {
            let settled = false;
            let ws;
            const finish = (fn, value) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (fn === reject) {
                    try { ws?.close(); } catch {}
                }
                fn(value);
            };

            const timer = setTimeout(() => {
                finish(reject, new Error(`Local Compute timeout on port ${port}`));
            }, LOCAL_COMPUTE_CONNECT_TIMEOUT_MS);

            try {
                ws = new WebSocket(`ws://127.0.0.1:${port}`);
            } catch (e) {
                finish(reject, e);
                return;
            }

            ws.onopen = () => {
                ws.send(JSON.stringify({
                    type: "local-compute-client",
                    origin: window.location.origin,
                    ...(challenge ? {terrainChallenge: challenge} : {
                        href: window.location.href, userAgent: navigator.userAgent,
                    }),
                }));
            };

            ws.onmessage = async (event) => {
                if (settled) return;
                let msg;
                try {
                    msg = JSON.parse(event.data);
                } catch {
                    return;
                }

                if (msg.type === "local-compute-hello") {
                    if (!msg.capabilities?.[this.capability]) {
                        finish(reject, new Error(`No ${this.capability} on port ${port}`));
                        return;
                    }
                    if (challenge) {
                        ws.onmessage = null;
                        let valid = false;
                        try {
                            valid = await verifyTerrainBridge(key, port, challenge, msg.terrainProof);
                        } catch { /* Malformed proof. Never include the listener's reply in an error. */ }
                        if (settled) return;
                        if (!valid || !code || code !== terrainPairingCode() || ws.readyState !== WebSocket.OPEN) {
                            finish(reject, new Error("Terrain bridge verification failed"));
                            return;
                        }
                        this.verifiedCode = code;
                    }
                    this.ws = ws;
                    this.port = port;
                    this.hello = msg;
                    ws.onmessage = (e) => { if (this.ws === ws) this.handleMessage(e); };
                    ws.onclose = ws.onerror = () => { if (this.ws === ws) this.handleClose(); };
                    finish(resolve, msg);
                } else if (msg.type === "local-compute-error") {
                    finish(reject, new Error(msg.error || "Local Compute rejected connection"));
                }
            };

            ws.onerror = () => finish(reject, new Error(`Local Compute connection failed on port ${port}`));
            ws.onclose = () => finish(reject, new Error(`Local Compute connection closed on port ${port}`));
        });
    }

    handleMessage(event) {
        let msg;
        try {
            msg = JSON.parse(event.data);
        } catch {
            return;
        }

        if (msg.type === "local-compute-progress") {
            const pending = this.pending.get(msg.id);
            pending?.onProgress?.(msg.progress || {});
            return;
        }

        if (msg.type === "local-compute-response") {
            const pending = this.pending.get(msg.id);
            if (!pending) return;
            clearTimeout(pending.timer);
            this.pending.delete(msg.id);
            if (msg.ok) {
                pending.resolve(msg.result);
            } else {
                pending.reject(new Error(msg.error || "Local Compute request failed"));
            }
        }
    }

    handleClose() {
        this.verifiedCode = null;
        const pending = [...this.pending.values()];
        this.pending.clear();
        for (const p of pending) {
            clearTimeout(p.timer);
            p.reject(new Error("Local Compute connection closed"));
        }
        this.ws = null;
        this.hello = null;
        this.port = null;
    }

    close() {
        if (this.ws) {
            try { this.ws.close(); } catch {}
        }
        this.handleClose();
    }

    async request(action, params, onProgress = null, signal = null) {
        const prefix = this.capability === "terrainMatch" ? "terrain" : "lc";
        const id = `${prefix}-${Date.now()}-${this.nextId++}`;
        let abort, timer;
        return new Promise((resolve, reject) => {
            const stop = (error) => {
                if (this.pending.delete(id) && (signal?.aborted || action === "terrain_match")) {
                    try { this.cancel(id); } catch {}
                }
                reject(error);
            };
            abort = () => stop(new DOMException("Cancelled", "AbortError"));
            if (signal?.aborted) return abort();
            signal?.addEventListener("abort", abort, {once: true});
            this.connect().then(() => {
                // Other callers can share the same connection attempt.
                if (signal?.aborted) return;
                if (action === "terrain_match" && (!this.verifiedCode || this.verifiedCode !== terrainPairingCode())) {
                    throw new Error("Pair SitrecBridge before sending terrain data.");
                }
                timer = setTimeout(() => stop(new Error(`Local Compute ${action} timed out`)),
                    LOCAL_COMPUTE_REQUEST_TIMEOUT_MS);
                this.pending.set(id, {resolve, reject, onProgress, timer});
                this.ws.send(JSON.stringify({type: "local-compute-request", id, action, params}));
            }).catch(reject);
        }).finally(() => {
            signal?.removeEventListener("abort", abort);
            clearTimeout(timer);
            this.pending.delete(id);
        });
    }

    installOrUpdate(onProgress = null) {
        return this.request("local_compute_install", {}, onProgress);
    }

    cancel(id) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.ws.send(JSON.stringify({type: "local-compute-cancel", id}));
    }
}
