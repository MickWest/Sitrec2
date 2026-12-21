const storageKey = "sitrec.terrainBridgePublicKey";

export function terrainPairingCode() {
    try {
        return localStorage.getItem(storageKey) || "";
    } catch {
        return "";
    }
}

function decode(text) {
    return Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
}

export async function terrainVerificationKey(code) {
    if (!crypto.subtle) throw new Error("Pair SitrecBridge in a secure local browser context.");
    if (!code) throw new Error("Pair SitrecBridge in Match Terrain before using the terrain worker.");
    try {
        return await crypto.subtle.importKey("spki", decode(code),
            {name: "ECDSA", namedCurve: "P-256"}, false, ["verify"]);
    } catch {
        throw new Error("Check the pairing code from your local SitrecBridge.");
    }
}

export async function saveTerrainPairing(code) {
    code = code.trim();
    if (code) await terrainVerificationKey(code);
    if (code) localStorage.setItem(storageKey, code);
    else localStorage.removeItem(storageKey);
}

export function terrainChallenge() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)),
        n => n.toString(16).padStart(2, "0")).join("");
}

export async function verifyTerrainBridge(key, port, challenge, proof) {
    if (typeof proof !== "string" || proof.length !== 88) return false;
    const data = JSON.stringify(["sitrec-terrain-v1", window.location.origin, port, challenge]);
    return crypto.subtle.verify({name: "ECDSA", hash: "SHA-256"}, key,
        decode(proof), new TextEncoder().encode(data));
}
