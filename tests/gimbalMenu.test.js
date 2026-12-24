import {populateGimbalAnalysisMenu} from "../src/gimbalLab/GimbalMenu";
import {guiMenus, FileManager, NodeMan} from "../src/Globals";
import {showError} from "../src/showError";

jest.mock("../src/Globals", () => ({guiMenus:{}, FileManager:{}, NodeMan:{}, Sit:{}}));
jest.mock("../src/configUtils", () => ({SITREC_SHARE_APP: ""}));
jest.mock("../src/utils", () => ({getDateTimeFilename: () => "test"}));
jest.mock("../src/SitrecObjectResolver", () => ({}));
jest.mock("../src/showError", () => ({showError: jest.fn()}));
jest.mock("../src/gimbalLab/GimbalLab", () => ({openLab: () => {throw Error("private-clip-name");}}));

test("Gimbal menu keeps load details in the dialog and omits private rehost errors from logs", async () => {
    const actions = {};
    guiMenus.gimbalAnalysis = {
        add(object, key) { actions[key] = object[key]; return this; },
        name() {return this;}, tooltip() {return this;}, close() {},
    };
    const originalFetch = global.fetch;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        populateGimbalAnalysisMenu({});
        await actions.openLab();
        expect(showError).toHaveBeenCalledWith("Could not open Gimbal Lab. ", null, "private-clip-name");
        FileManager.rehostDynamicLinks = async () => {};
        const rehostFile = jest.fn(() => new Promise(() => {}));
        FileManager.rehoster = {rehostFile};
        NodeMan.exists = id => id === "video";
        NodeMan.get = () => ({staticURL: "/private-clip-name"});
        global.fetch = async () => {throw Error("private-clip-name");};
        await actions._enableGimbalAnalysis();
        expect(warn.mock.calls).toEqual([["Gimbal preset: could not verify rehosted video"]]);
        expect(error).not.toHaveBeenCalled();
        expect(rehostFile).toHaveBeenCalledTimes(1);
        expect(new TextDecoder().decode(rehostFile.mock.calls[0][1])).not.toContain("private-clip-name");
    } finally {
        global.fetch = originalFetch;
        jest.restoreAllMocks();
    }
});
