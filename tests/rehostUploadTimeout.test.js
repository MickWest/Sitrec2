/** @jest-environment jsdom */

// An upload request ends with exactly one of four events: load, error, timeout or abort.
// Chrome reports a network-level timeout (net::ERR_TIMED_OUT) as "timeout", not as "error",
// and it does so when xhr.timeout is 0 (see sendUpload in src/CRehoster.js for the Chromium
// code that does this). The upload must fail on each event that is not "load". When
// "timeout" had no handler, the upload stayed pending for ever, and the save that waited for
// it stayed on the SAVING screen with all input blocked.

import {afterEach, beforeEach, expect, jest, test} from "@jest/globals";

jest.mock("../src/showError", () => ({showError: jest.fn()}));
jest.mock("../src/Globals", () => ({Globals: {}, withTestUser: url => url}));
jest.mock("../src/configUtils", () => ({isAdmin: () => false, SITREC_SERVER: "/sitrecServer/"}));
jest.mock("../src/utils", () => ({initUploadProgress: jest.fn(), updateUploadProgress: jest.fn()}));

const mockEnv = {bools: {}, numbers: {}};
jest.mock("../src/envUtils", () => ({
    getEnvBool: (name) => mockEnv.bools[name] ?? false,
    getEnvNumber: (name, value, fallback) => mockEnv.numbers[name] ?? fallback,
}));

import {showError} from "../src/showError";
import {initUploadProgress} from "../src/utils";
import {CRehoster} from "../src/CRehoster";

const BYTES_TO_MB = 1 / (1024 * 1024);

// A request that does nothing until the test ends it. Like a browser, an event with no
// handler does nothing.
let sentRequests;
class FakeRequest {
    constructor() {
        this.upload = {};
        this.headers = {};
        this.status = 0;
        this.responseText = "";
    }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader(name, value) { this.headers[name] = value; }
    getResponseHeader() { return null; }
    send(body) { this.body = body; sentRequests.push(this); }
    end(event) { this["on" + event]?.(); }
}

async function firstSentRequest() {
    for (let i = 0; i < 100 && sentRequests.length === 0; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(sentRequests.length).toBeGreaterThan(0);
    return sentRequests[0];
}

// "rejected" or "resolved", or "pending" if the upload did not settle.
function outcomeOf(upload) {
    return Promise.race([
        upload.then(() => "resolved", () => "rejected"),
        new Promise(resolve => setTimeout(() => resolve("pending"), 50)),
    ]);
}

// The three ways an upload goes to the server. Each sets the environment and gives the data.
const uploadPaths = {
    "a presigned upload": () => {
        mockEnv.bools = {SAVE_TO_S3: true, USE_S3_PRESIGNED_URLS: true};
        return new ArrayBuffer(10);
    },
    "a multipart upload": () => {
        mockEnv.bools = {SAVE_TO_S3: true, USE_S3_PRESIGNED_URLS: true};
        mockEnv.numbers = {S3_MULTIPART_THRESHOLD_MB: 8 * BYTES_TO_MB, S3_CHUNK_SIZE_MB: 4 * BYTES_TO_MB};
        return new ArrayBuffer(10);
    },
    "a direct upload to the server": () => {
        mockEnv.bools = {};
        return new ArrayBuffer(10);
    },
};

let realRequest;
beforeEach(() => {
    showError.mockClear();
    initUploadProgress.mockClear();
    mockEnv.bools = {};
    mockEnv.numbers = {};
    sentRequests = [];
    realRequest = global.XMLHttpRequest;
    global.XMLHttpRequest = FakeRequest;
    global.fetch = jest.fn(async () => ({
        ok: true,
        json: async () => ({
            presignedUrl: "https://storage.example/put",
            objectRef: "sitrec://1/sitch/v1.js",
            uploadId: "upload-1",
            uploadUrls: ["https://storage.example/1", "https://storage.example/2", "https://storage.example/3"],
        }),
    }));
});
afterEach(() => {
    global.XMLHttpRequest = realRequest;
    delete global.fetch;
});

for (const [pathName, setUp] of Object.entries(uploadPaths)) {
    for (const event of ["timeout", "abort", "error"]) {
        test(`${pathName} fails, and tells the user, when the request ends with "${event}"`, async () => {
            const data = setUp();
            const upload = new CRehoster().rehostFile("sitch", data, "v1.js");

            (await firstSentRequest()).end(event);

            expect(await outcomeOf(upload)).toBe("rejected");
            expect(showError).toHaveBeenCalledTimes(1);
        });
    }
}

test("the dialog gives a timeout as the cause", async () => {
    const data = uploadPaths["a presigned upload"]();
    const upload = new CRehoster().rehostFile("sitch", data, "v1.js");

    (await firstSentRequest()).end("timeout");

    await expect(upload).rejects.toThrow();
    expect(showError.mock.calls[0][1].message).toBe("Network timeout during upload");
});

test("sitch text, which is a string, uploads with its real size in bytes", async () => {
    uploadPaths["a presigned upload"]();
    const text = "é".repeat(10); // 10 characters, 20 bytes in UTF-8
    const upload = new CRehoster().rehostFile("sitch", text, "v1.js");

    const request = await firstSentRequest();
    expect(initUploadProgress).toHaveBeenCalledWith("sitch", 20);
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).fileSize).toBe(20);
    expect(new TextDecoder().decode(request.body)).toBe(text);
    expect(request.headers["Content-Type"]).toBe("application/octet-stream");

    request.status = 200;
    request.end("load");
    await expect(upload).resolves.toBe("sitrec://1/sitch/v1.js");
});
