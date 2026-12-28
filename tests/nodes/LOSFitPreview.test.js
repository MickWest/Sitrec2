jest.mock("json-stringify-pretty-compact", () => ({__esModule: true, default: JSON.stringify}));

import {Vector3} from "three";
import {guiMenus, setNodeMan, setSit} from "../../src/Globals";
import {CNode} from "../../src/nodes/CNode";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import {CNodeLOSFitCA} from "../../src/nodes/CNodeLOSFitCA";
import {CNodeLOSFitWindTracer} from "../../src/nodes/CNodeLOSFitWindTracer";

class BearingTrack extends CNode {
    getValueFrame(f) {
        return {
            position: new Vector3(6378137, 100 * f, 0),
            heading: new Vector3(-1000 + 15 * f, -2000 + 20 * f + .5 * f * f, 5000).normalize(),
        };
    }
}

function preview(Node, frames) {
    setSit({frames, fps: 1, simSpeed: 1, lat: 0, lon: 0});
    setNodeMan(new CNodeManager());
    const LOS = new BearingTrack({id: "bearingTrack", frames});
    const fit = new Node({id: "fit", LOS});
    fit.visible = true;
    fit.recalculate();
    expect(fit.array).toHaveLength(frames);
    for (let i = 0; i < frames; i++) {
        expect(fit.v(i).position.distanceTo(LOS.v(i).position)).toBeCloseTo(5000, 5);
        expect(fit.v(i).bad).toBe(true);
    }
    return fit;
}

test("a free CA scale gives an unresolved warning and only a flagged preview", () => {
    const rows = {};
    const folder = {
        tooltip() { return this; }, name() { return this; }, disable() { return this; },
        open: jest.fn(), addFolder() { return this; },
        add(obj, key) { rows[key] = obj[key]; return this; },
    };
    guiMenus.traverse = folder;
    try {
        const fit = preview(CNodeLOSFitCA, 101);
        expect(fit._fitDiagAssessment.effectiveRank).toBe(8);
        expect(rows._cond).toContain("UNRESOLVED");
        expect(rows._loc).toContain("NO FIT");
        expect(folder.open).toHaveBeenCalled();
    } finally {
        delete guiMenus.traverse;
    }
});

test("a Wind Tracer preview without enough observations is flagged too", () => {
    expect(preview(CNodeLOSFitWindTracer, 7).solvedParams).toBeNull();
});
