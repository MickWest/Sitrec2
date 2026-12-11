/** @jest-environment jsdom */
// Go To drops a pin for each place it goes to. Going to the same place again uses that pin
// (addNavigationPin): in one chat, "Rome" from the AI model twice and "rome" from the
// geocoder gave three pins within about 1 km. Drop Pin always adds one (addLocationPin).
// The real FeatureManager logic runs here; addFeature is stubbed so no scene node is built.
window.matchMedia ??= () => ({matches: false, addEventListener() {}, removeEventListener() {}});
jest.mock("../src/Globals", () => {
    const inert = new Proxy({}, {get: (_, key) => key === "then" ? undefined : inert});
    let serial = 0;  // the real UniqueName makes feature_<Date.now()> unique within one millisecond
    const named = {
        Globals: {equatorRadius: 6378137, polarRadius: 6356752.314245},
        NodeMan: {UniqueName: (name) => `${name}_${++serial}`, exists: () => false},
        markSitchDirty: jest.fn(),
        setRenderOne: jest.fn(),
        UndoManager: {add: jest.fn()},
    };
    return new Proxy(named, {get: (target, key) => key in target ? target[key] : () => inert});
});

const {FeatureManager} = require("../src/CFeatureManager");
const {UndoManager} = require("../src/Globals");

const rome = {lat: 41.8933203, lon: 12.4829321};

beforeEach(() => {
    for (const id of Object.keys(FeatureManager.list)) FeatureManager.remove(id);
    jest.spyOn(FeatureManager, "addFeature").mockImplementation((options) => {
        const pin = {id: options.id, text: options.text, lla: {...options.positionLLA}};
        FeatureManager.add(pin.id, pin);
        return pin;
    });
    jest.spyOn(FeatureManager, "removeFeature").mockImplementation((id) => FeatureManager.remove(id));
    UndoManager.add.mockClear();
});

afterEach(() => jest.restoreAllMocks());

test("going to the same place name near an existing pin uses that pin", () => {
    const first = FeatureManager.addNavigationPin({...rome, name: "Rome"});
    const again = FeatureManager.addNavigationPin({lat: rome.lat + 0.008, lon: rome.lon - 0.009, name: " rome "});
    expect(again).toBe(first);
    expect(Object.keys(FeatureManager.list)).toHaveLength(1);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
});

test("another name, or the same name far away, gets its own pin", () => {
    FeatureManager.addNavigationPin({...rome, name: "Rome"});
    FeatureManager.addNavigationPin({...rome, name: "Roma"});
    FeatureManager.addNavigationPin({lat: 34.2570, lon: -85.1647, name: "Rome"});  // Rome, Georgia
    expect(Object.keys(FeatureManager.list)).toHaveLength(3);
});

// Drop Pin (right-click the ground, Add > Pin) asks for a new "New Feature" pin each time.
test("Drop Pin always adds a pin, also beside one with the same label", () => {
    const first = FeatureManager.addLocationPin({...rome, name: "New Feature"});
    const second = FeatureManager.addLocationPin({lat: rome.lat + 0.001, lon: rome.lon, name: "New Feature"});
    expect(second).not.toBe(first);
    expect(Object.keys(FeatureManager.list)).toHaveLength(2);
});

test("deletePin removes the pin as one undo step", () => {
    const pin = FeatureManager.addLocationPin({...rome, name: "Rome"});
    UndoManager.add.mockClear();
    FeatureManager.deletePin(pin);
    expect(FeatureManager.exists(pin.id)).toBe(false);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    expect(UndoManager.add.mock.calls[0][0].description).toBe("Delete pin");
});
