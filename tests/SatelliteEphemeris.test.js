import {Vector3} from "three";
import {CNodeViewEphemeris} from "../src/nodes/CNodeViewEphemeris";
import {satelliteSunlitFraction} from "../src/SatelliteBrightness";
import {setSit, setNodeMan, setGlobalDateTimeNode} from "../src/Globals";

jest.mock("../src/nodes/CNodeViewText", () => ({CNodeViewText: class {}}));

const sun = new Vector3(1, 0, 0);
const position = new Vector3(-Math.sqrt(6928137 ** 2 - 6358000 ** 2), 6358000, 0);
const eye = position.clone().normalize().multiplyScalar(6378137);
const date = new Date("2026-06-01T00:00:00Z");
beforeEach(() => setSit({lat:0, lon:0, frames:1, fps:30}));
function viewFor(illuminationModel, entries = []) {
    const settings = {equatorRadius: 6378137, polarRadius: 6356752.314245, illuminationModel};
    const satellites = {toSun: sun, TLEData: {satData: entries},
        getSatelliteIllumination: jest.fn((p, direction) => satelliteSunlitFraction(p, direction, settings))};
    return Object.assign(Object.create(CNodeViewEphemeris.prototype), {
        nightSkyNode: {satellites}, clearOutput: jest.fn(), addMessage: jest.fn(),
        formatRow: jest.fn(), predictNextEvent: jest.fn(), namePad: 24, totalPad: 80,
    });
}
test("ephemeris follows the rendering illumination model and its positive light threshold", () => {
    for (const [model, state] of [["Finite Sun", "ECL"], ["Finite Sun + atmosphere","VIS"]]) {
        const view = viewFor(model);
        expect(view.calculateVisibilityState(position, eye, date, 90, sun)).toBe(state);
        expect(view.nightSkyNode.satellites.getSatelliteIllumination).toHaveBeenCalledWith(position, sun);
        expect(view.calculateVisibilityState(position, eye, date, -1, sun)).toBe("HOR");
    }
});
test("an old ECEF position cannot keep hidden or invalid objects in the table or Sky Plot", () => {
    setNodeMan({get: () => ({camera:{position:eye}})});
    setGlobalDateTimeNode({dateNow: date});
    const entries = [{}, {invalidPosition:true}, {tleFrameHidden:true}, {visible:false},
        {ecef: new Vector3(NaN,0,0)}].map((v,i)=>({number:i+1,visible:true,ecef:position,...v}));
    const view = viewFor("Finite Sun", entries);
    view.updateEphemeris();
    expect(view.filteredSatData.map(row=>row.satObject.number)).toEqual([1]);
    expect(view.predictNextEvent).toHaveBeenCalledTimes(1);
    view.onlyVisibleCheckbox = {checked: true};
    view.updateEphemeris();
    expect(view.filteredSatData).toEqual([]);
});
