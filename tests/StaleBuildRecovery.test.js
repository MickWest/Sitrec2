/** @jest-environment jsdom */
// Exercise the installed hooks together. Webpack supplies the loader and the
// running build at bundle time, and the browser supplies the worker events.
jest.mock("../src/Globals", () => ({Globals: {sitchDirty: true}, Sit: {isCustom: true}, FileManager: {}}));
jest.mock("../src/par", () => ({par: {paused: true}}));
jest.mock("../src/i18n", () => ({t: key => key}));
jest.mock("../src/release/channelHandoff", () => ({}));
jest.mock("../src/diagnostics/DiagnosticEvents", () => ({recordChunkFailure: jest.fn()}));
jest.mock("../src/release/assetURL", () => ({
    ...jest.requireActual("../src/release/assetURL"), readBuildFile: jest.fn(),
}));

const running = {id: "build-old", channel: "shipped", version: "1.0.0", builtAt: "2026-10-01T00:00:00Z"};
const server = {...running, id: "build-new"};
const base = "http://localhost/sitrec/builds/build-old/";
const script = new URL("ScriptRunnerWorker.aaa.bundle.js", base);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const button = name => [...document.querySelectorAll("button")].find(b => b.textContent.startsWith(`staleBuild.${name}.label`));
const fail = worker => worker.dispatchEvent(new Event("error"));

class TestWorker extends EventTarget {
    constructor(url, options) {
        super();
        this.url = url;
        this.options = options;
    }
}

let readBuildFile, load;
beforeEach(() => {
    jest.resetModules();
    jest.replaceProperty(process, "env", {...process.env, SITREC_BUILD_INFO: running});
    window.__SITREC_ASSET_BASE__ = base;
    window.Worker = TestWorker;
    window.webpackChunksitrec_build_old = [];
    global.__webpack_chunk_load__ = load = jest.fn();
    global.__webpack_get_script_filename__ = () => "old.bundle.js";
    global.__webpack_require__ = {};
    readBuildFile = require("../src/release/assetURL").readBuildFile;
    readBuildFile.mockResolvedValue({status: 200, value: server});
    require("../src/StaleBuildRecovery").installStaleBuildRecovery();
});

afterEach(async () => {
    button("cancel")?.click();
    await tick();
    jest.restoreAllMocks();
    delete window.__SITREC_ASSET_BASE__;
    delete window.Worker;
    delete window.webpackChunksitrec_build_old;
    delete window.webpackChunksitrec_build_new;
    delete global.__webpack_chunk_load__;
    delete global.__webpack_get_script_filename__;
    delete global.__webpack_require__;
});

test("a missing worker opens the usual dialog and shares it with a pool and a failed import", async () => {
    const options = {type: "module"};
    const worker = new Worker(script, options);
    expect(worker).toBeInstanceOf(TestWorker);
    expect(worker).toBeInstanceOf(Worker);
    expect(worker.url).toBe(script);
    expect(worker.options).toBe(options);
    const caller = jest.fn();
    worker.addEventListener("error", caller);
    expect(readBuildFile).not.toHaveBeenCalled();
    fail(worker);
    expect(caller).toHaveBeenCalledTimes(1);
    fail(new Worker(script));
    await tick();
    expect(button("save")).toBeDefined();
    expect(button("temporary").disabled).toBe(false);
    expect(button("continue")).toBeDefined();
    expect(document.body.textContent).toContain("staleBuild.unsavedChanges");

    const failure = new Error("chunk missing");
    load.mockRejectedValue(failure);
    const pending = global.__webpack_chunk_load__("designer");
    await tick();
    expect(document.querySelectorAll('[aria-label="staleBuild.title"]')).toHaveLength(1);
    expect(readBuildFile).toHaveBeenCalledTimes(1);
    button("cancel").click();
    await expect(pending).rejects.toBe(failure);
});

test("a loose worker in a removed build offers reload without trying to adopt chunks", async () => {
    readBuildFile.mockResolvedValue({status: 410});
    const worker = new Worker(base + "src/workers/PixelFilterWorker.js?=v1");
    worker.dispatchEvent(new ErrorEvent("error", {message: "Failed to load worker script"}));
    await tick();
    expect(button("save")).toBeDefined();
    expect(button("temporary")).toBeDefined();
    expect(button("continue")).toBeUndefined();
});

test("continue updates worker names for the next start without replaying the failed job", async () => {
    const next = "ScriptRunnerWorker.bbb.bundle.js";
    readBuildFile.mockResolvedValueOnce({status: 200, value: server}).mockResolvedValueOnce({status: 200, value: {
        build: server, chunkLoadingGlobal: "webpackChunksitrec_build_new", chunks: {runner: next},
    }});
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
    const worker = new Worker(script);
    worker.dispatchEvent(new ErrorEvent("error", {message: "Failed to execute 'importScripts'", lineno: 2}));
    await tick();
    button("continue").click();
    await tick();
    expect(readBuildFile).toHaveBeenLastCalledWith("app-chunks.json");
    expect(global.__webpack_get_script_filename__("runner")).toBe(next);
    expect(load).not.toHaveBeenCalled();
    fail(new Worker(new URL(next, base)));
    await tick();
    expect(button("save")).toBeUndefined();
    warning.mockRestore();
});

test.each([{status: 200, value: running}, {status: 0}, {status: 503}])(
    "no prompt when the server has the same build or is unreachable (%j)", async response => {
        readBuildFile.mockResolvedValue(response);
        fail(new Worker(script));
        await tick();
        expect(readBuildFile).toHaveBeenCalledWith("build-info.json");
        expect(button("save")).toBeUndefined();
    });

test("inline workers, unrelated files and errors in running code do not check the build", () => {
    fail(new Worker("blob:http://localhost/example"));
    fail(new Worker("data:text/javascript,void%200"));
    fail(new Worker("http://localhost/sitrec/builds/other/task.js"));
    const worker = new Worker(script);
    worker.dispatchEvent(new MessageEvent("message"));
    fail(worker);
    new Worker(script).dispatchEvent(new ErrorEvent("error", {message: "Uncaught TypeError", lineno: 17}));
    expect(readBuildFile).not.toHaveBeenCalled();
});
