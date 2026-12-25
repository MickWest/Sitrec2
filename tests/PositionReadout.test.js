/** @jest-environment jsdom */
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";
import {setNodeMan, setSit, setUndoManager, setUnits} from "../src/Globals";
import {UndoManager} from "../src/UndoManager";
import {CUnits} from "../src/CUnits";
import {LLAToECEF} from "../src/LLA-ECEF-ENU";
import {par} from "../src/par";
import {addPositionReadout} from "../src/PositionReadout";
import {t} from "../src/i18n";

jest.mock("../src/EGM96Geoid", () => ({meanSeaLevelOffset: () => -30}));

let gui, selector, track, manual, button, undo;
function makePicker(manualChoice, source = "imported") {
    gui = new GUI({autoPlace: false});
    manual = {
        _LLA: [32.5, -118.428486, 5000], agl: false, allowSmallAltitudes: true,
        setLLAQuietly(...lla) { this._LLA = lla; },
        setLLA(...lla) {
            this.setLLAQuietly(...lla);
            if (manualChoice === "fixedCamera" && selector.choice !== manualChoice) selector.selectOption(manualChoice);
        },
        guiLat: gui.add({lat: "32.5"}, "lat").name(t("nodeLabels.Target [X] Lat")),
        guiLon: gui.add({lon: ""}, "lon"),
        guiAlt: gui.add({alt: ""}, "alt"),
    };
    manual.smallAltitudesController = gui.add(manual, "allowSmallAltitudes");
    selector = {gui, choice: source, selectOption(v) { this.controller.setValue(v); }};
    selector.controller = gui.add(selector, "choice", [manualChoice, "fixedTarget + Wind", source]).name("Target Track");
    track = {p: jest.fn(f => selector.choice === manualChoice
        ? LLAToECEF(manual._LLA[0], manual._LLA[1], manual._LLA[2] - 30)
        : LLAToECEF(47 + f / 100, -121.84, 70))};
    setNodeMan({iterate: () => {}});
    setSit({frames: 10});
    setUnits(new CUnits("metric"));
    par.frame = 0;
    undo = new UndoManager();
    setUndoManager(undo);
    addPositionReadout(manual, selector, {track, manualChoice});
    button = gui.controllers.find(c => c.$button);
}
afterEach(() => {
    setUndoManager(undefined);
    gui.destroy();
});

function readout() {
    manual.positionReadout.update();
    gui.updateListeners();
    return Array.from(gui.$children.querySelectorAll(".lil-display-row input"), input => input.value);
}

test("the selected track has copyable readouts above the separate manual inputs", () => {
    makePicker("fixedTarget");
    expect(readout()).toEqual(["47.000000", "-121.840000", "100.0 m"]);
    expect(Array.from(gui.$children.querySelectorAll(".name"), el => el.textContent).slice(0, 6)).toEqual([
        "Target Track", "Current Lat", "Current Lon", "Current Alt (MSL)", "Set Manual Target here", "Manual Target [X] Lat",
    ]);
    for (const row of gui.controllers.filter(c => c._displayOnly)) expect(row.$input.readOnly).toBe(true);
    par.frame = 1.8;
    expect(readout()[0]).toBe("47.020000");
    par.frame = 9.8;
    expect(readout()[0]).toBe("47.090000");
    expect(track.p).toHaveBeenCalledTimes(3);
    expect(gui.controllers[0].getValue()).toBe("32.5");
});

test("manual rows and the capture button alternate when the selected track changes", () => {
    makePicker("fixedTarget");
    for (const [choice, show] of [["imported", false], ["fixedTarget", true], ["imported", false], ["fixedTarget + Wind", true]]) {
        selector.selectOption(choice);
        readout();
        for (const control of [manual.guiLat, manual.guiLon, manual.guiAlt, manual.smallAltitudesController]) {
            expect(control._hidden).toBe(!show);
        }
        expect(button._hidden).toBe(show);
        expect(manual.allowSmallAltitudes).toBe(true);
    }
});

test.each([
    ["fixedTarget", "imported", "Target"],
    ["fixedCamera", "imported", "Camera"],
    ["fixedCamera", "flightSimCamera", "Camera"],
    ["fixedCamera", "orbitCamera", "Camera"],
    ["Manual Position", "imported", "Camera"],
])("%s captures the smoothed point from %s and undoes the entire edit", (choice, source, name) => {
    makePicker(choice, source);
    // Camera switches can mirror the new source's position on selection.
    if (choice === "fixedCamera" && source === "imported") {
        selector.controller.onChange(() => manual.setLLAQuietly(1, 2, 3));
    }
    manual.agl = true;
    setUnits(new CUnits("nautical"));
    readout();
    expect(button._name).toBe(`Set Manual ${name} here`);
    expect(button._hidden).toBe(false);
    const controls = [manual.guiLat, manual.guiLon, manual.guiAlt, manual.smallAltitudesController];
    expect(controls.every(c => c._hidden)).toBe(true);
    par.frame = 5;
    track.p.mockImplementationOnce(f => LLAToECEF(47.123456789 + f, -121.843210123, 70.0123));
    button.$button.click();
    expect(selector.choice).toBe(choice);
    expect(manual.agl).toBe(false);
    expect(manual._LLA[0]).toBeCloseTo(52.123456789, 8);
    expect(manual._LLA[1]).toBeCloseTo(-121.843210123, 8);
    expect(manual._LLA[2]).toBeCloseTo(100.0123, 5);
    expect(readout()).toEqual(["52.123457", "-121.843210", "328.1 ft"]);
    expect(button._hidden).toBe(true);
    expect(controls.every(c => !c._hidden)).toBe(true);
    expect(undo.undo()).toBe(true);
    expect(selector.choice).toBe(source);
    expect(manual._LLA).toEqual([32.5, -118.428486, 5000]);
    expect(manual.agl).toBe(true);
    expect(button._hidden).toBe(false);
    expect(controls.every(c => c._hidden)).toBe(true);
    par.frame = 7;
    expect(undo.redo()).toBe(true);
    expect(selector.choice).toBe(choice);
    expect(manual._LLA[0]).toBeCloseTo(52.123456789, 8);
});

test("a new target or unit at the same frame changes the readout, including MSL altitude", () => {
    makePicker("fixedTarget");
    expect(readout()[2]).toBe("100.0 m");
    selector.controller.setValue("fixedTarget");
    expect(readout()).toEqual(["32.500000", "-118.428486", "5000.0 m"]);
    setUnits(new CUnits("nautical"));
    expect(readout()[2]).toBe("16404.2 ft");
});

test("an unavailable track clears stale coordinates and recovers when ready", () => {
    makePicker("fixedTarget");
    readout();
    track.p.mockImplementationOnce(() => { throw new Error("loading"); });
    expect(readout()).toEqual(["—", "—", "—"]);
    expect(button._disabled).toBe(true);
    expect(readout()[0]).toBe("47.000000");
    expect(button._disabled).toBe(false);
    track.p.mockReturnValueOnce(undefined);
    button.$button.click();
    expect(selector.choice).toBe("imported");
    expect(undo.canUndo()).toBe(false);
});

test("a second picker reads its own switch when there is no separate smoothed track", () => {
    makePicker("fixedTarget");
    const folder = gui.addFolder("Location");
    const object = {};
    const source = {gui: folder, choice: "manual", p: () => LLAToECEF(38, -121, -10)};
    source.controller = folder.add(source, "choice", ["manual"]).name("Position");
    addPositionReadout(object, source);
    addPositionReadout(object, source);
    object.positionReadout.update();
    manual.positionReadout.update();
    gui.updateListeners();
    expect(folder.controllers.length).toBe(4);
    expect(object.positionReadout.rows.map(c => c.$input.value)).toEqual(["38.000000", "-121.000000", "20.0 m"]);
    expect(manual.positionReadout.rows[0].$input.value).toBe("47.000000");
});
