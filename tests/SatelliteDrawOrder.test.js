/** @jest-environment jsdom */
import {Group, Mesh, Vector3} from "three";
import {setAlwaysVisibleOverlay} from "../src/AlwaysVisibleOverlay";
import {NodeMan, setNodeMan} from "../src/Globals";
import {CSatellite} from "../src/nodes/CSatellite";
import {DebugArrowAB, removeDebugArrow} from "../src/threeExt";

test("Main satellite markers draw after flare rays but before overlays and respect opaque depth", () => {
    const previous = NodeMan;
    setNodeMan({add: jest.fn()});
    try {
        const scene = new Group();
        const satellites = new CSatellite();
        satellites.TLEData = {satData: [{name: "TEST"}]};
        satellites.addSatellites(scene);
        const {mainViewPoints, points} = satellites.lightCloud;
        const ray = DebugArrowAB("flareRay", new Vector3(), new Vector3(0, 100, 0), "#ff0000", true, scene, 10);
        const overlay = setAlwaysVisibleOverlay(new Mesh());

        // Equal orders let the cloud's cached bounding sphere decide which draws first.
        expect(mainViewPoints.renderOrder).toBeGreaterThan(ray.line.renderOrder);
        expect(mainViewPoints.renderOrder).toBeLessThan(overlay.renderOrder);
        expect(mainViewPoints.material).toMatchObject({transparent: true, depthTest: true, depthWrite: false});
        expect(points.renderOrder).toBe(0);
    } finally {
        removeDebugArrow("flareRay");
        setNodeMan(previous);
    }
});
