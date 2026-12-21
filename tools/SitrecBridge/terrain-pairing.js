import {createPrivateKey, createPublicKey, generateKeyPairSync, sign} from "node:crypto";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";

const directory = join(homedir(), ".sitrec");
const path = join(directory, "terrain-bridge.pem");

function signingKey() {
    return createPrivateKey(readFileSync(path));
}

// Only an explicit Terminal command can create the key. Only the public
// half is copied to the page, independently of the listener being checked.
export function terrainPairingCode() {
    let key;
    try {
        key = signingKey();
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        mkdirSync(directory, {recursive: true, mode: 0o700});
        key = generateKeyPairSync("ec", {namedCurve: "prime256v1"}).privateKey;
        writeFileSync(path, key.export({type: "pkcs8", format: "pem"}), {flag: "wx", mode: 0o600});
    }
    return createPublicKey(key).export({type: "spki", format: "der"}).toString("base64");
}

export function terrainProof(challenge, origin, port) {
    if (typeof challenge !== "string" || !/^[a-f0-9]{64}$/.test(challenge)) return;
    // Bind the proof to the actual listening port to prevent forwarding
    // a challenge from another port to this bridge.
    const data = JSON.stringify(["sitrec-terrain-v1", origin, port, challenge]);
    try {
        return sign("sha256", Buffer.from(data), {
            key: signingKey(), dsaEncoding: "ieee-p1363",
        }).toString("base64");
    } catch {
        return undefined;
    }
}
