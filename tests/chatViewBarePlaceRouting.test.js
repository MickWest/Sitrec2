/** @jest-environment jsdom */
// A bare place name typed right after a model reply goes to the model, not to the geocoder.
// In a production chat the model said "I'll set it up now: camera in Rome…", the user
// answered "Still not", and the local parser read that as a place: the camera went to a
// pond in Poland. handleMessage and the history helpers are the real methods; the NLU,
// the model call and the display are stubbed.
import {beforeEach, expect, jest, test} from "@jest/globals";

jest.mock("../src/nodes/CNodeViewText", () => ({CNodeViewText: class {}}));
jest.mock("../src/Globals", () => ({
    GlobalDateTimeNode: {timeWithTimeZone: () => "2027-02-20 23:16 UTC", dateNow: null},
    Globals: {settings: {chatModel: "openai:gpt-5-mini"}},
    guiMenus: {},
    markSitchDirty: () => {},
    withTestUser: (url) => url,
}));
jest.mock("../src/configUtils", () => ({
    SITREC_APP: "/sitrec/", SITREC_SERVER: "/sitrec/sitrecServer/", isNLULoggingUser: () => false,
}));
jest.mock("../src/CSitrecAPI", () => ({
    sitrecAPI: {getLLMDocumentation: () => ({}), getMenuSummary: () => ({})},
}));
jest.mock("../src/envUtils", () => ({getEnvBool: () => true}));
jest.mock("../src/nodes/CNode3DObject", () => ({ModelFiles: {}}));
jest.mock("../src/CClientNLU", () => ({
    clientNLU: {parse: jest.fn(), execute: jest.fn(), generateResponse: jest.fn(() => "Moved")},
}));
jest.mock("../src/i18n", () => ({t: (k) => k}));
jest.mock("../src/docsRegistry", () => ({AI_DOC_CHAR_LIMIT: 80000, getChatAvailableDocs: () => ({})}));
jest.mock("../src/linkify", () => ({linkifyToHTML: (s) => s}));
jest.mock("../src/MenuMirror", () => ({mirrorMenuItem: () => {}}));
jest.mock("../src/BYOKKeyStore", () => ({getKey: async () => null, getEndpoint: () => null}));
jest.mock("../src/CLayoutManager", () => ({LayoutMan: {}}));
jest.mock("../src/BYOKModelCatalog", () => ({
    probeEndpointResidency: async () => ({}), DEFAULT_VOICE_MODEL: "voice",
}));
jest.mock("../src/BYOKUsage", () => ({formatTurnUsage: () => "", recordUsage: () => {}}));
jest.mock("../src/CDirectLLMClient", () => ({
    buildSystemPromptParts: () => ({}),
    buildToolSet: () => ({tools: [], specialistTools: {}}),
    chat: async () => ({}),
    isBYOKProvider: () => false,
    keyProviderForBYOK: (p) => p,
}));

import {clientNLU} from "../src/CClientNLU";
import {CNodeViewChat} from "../src/nodes/CNodeVIewChat";

const barePlace = (text) => ({intent: "GO_TO", slots: {kind: "location", location: text},
    confidence: 0.6, patternName: "go_to_bare_place", originalText: text});

let view;

beforeEach(() => {
    jest.clearAllMocks();
    clientNLU.execute.mockResolvedValue({success: true, message: "Moved"});
    const chatLog = document.createElement("div");
    const promptLine = document.createElement("div");
    chatLog.appendChild(promptLine);
    view = Object.create(CNodeViewChat.prototype);
    Object.assign(view, {
        chatHistory: [], chatLog, promptLine,
        cullMessages() {}, scrollToBottom() {}, addDebugMessage() {},
        sendToLLM: jest.fn(async () => {}),
    });
});

test("a model reply is marked in the history; a local reply is not", () => {
    view.addModelMessage("I'll set it up now: camera in Rome at the time of greatest eclipse.");
    expect(view.lastBotMessageIsFromModel()).toBe(true);
    view.addSystemMessage("Pointing at moon");
    expect(view.lastBotMessageIsFromModel()).toBe(false);
    expect(view.chatHistory.map((e) => e.fromModel === true)).toEqual([true, false]);
});

test("after a model reply, a bare place name goes to the model", async () => {
    view.addModelMessage("I'll set it up now: camera in Rome at the time of greatest eclipse.");
    clientNLU.parse.mockReturnValue(barePlace("Still not"));
    await view.handleMessage("Still not");
    expect(view.sendToLLM).toHaveBeenCalledWith("Still not");
    expect(clientNLU.execute).not.toHaveBeenCalled();
});

test("after a local reply, a bare place name still goes there at once", async () => {
    view.addSystemMessage("Pointing at moon");
    clientNLU.parse.mockReturnValue(barePlace("rome"));
    await view.handleMessage("rome");
    expect(clientNLU.execute).toHaveBeenCalledTimes(1);
    expect(view.sendToLLM).not.toHaveBeenCalled();
});

test("after a model reply, an explicit go to is still local", async () => {
    view.addModelMessage("Done.");
    clientNLU.parse.mockReturnValue({...barePlace("rome"), patternName: "go_to", confidence: 0.95});
    await view.handleMessage("go to rome");
    expect(clientNLU.execute).toHaveBeenCalledTimes(1);
    expect(view.sendToLLM).not.toHaveBeenCalled();
});
