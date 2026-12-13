/** @jest-environment jsdom */

window.matchMedia ??= () => ({matches:false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}});
const {default: GUI} = require("../src/js/lil-gui.esm");
require("../src/lil-gui-extras");
const {mirrorMethods} = require("../src/CustomManagerMirror");
const {CNode3DObject} = require("../src/nodes/CNode3DObject");
const {readObjectDesign, installObjectDesign} = require("../src/ObjectDesign");

test("an open object panel edits the new shape even if both controls say Radius", () => {
    const gui = new GUI({container:document.body});
    const panel = new GUI({container:document.body});
    const browse = gui.add({browse() {}}, "browse").name("Object Designer…");
    const node = Object.assign(Object.create(CNode3DObject.prototype), {
        id:"object", gui, vehicleControls:{browse}, rebuild:jest.fn(),
    });
    panel._mirrorSource = gui;
    const changeShape = (geometry, radius) => {
        installObjectDesign(node, readObjectDesign({geometry, radius}));
        node.syncDimensionControls();
        mirrorMethods.updateMirror(panel);
    };
    try {
        changeShape("sphere", 4);
        const sphere = node.geometryParams;
        const radiusControl = () => panel.controllers.find(c => c.property === "radius");
        expect(radiusControl().getValue()).toBe(4);

        changeShape("circle", 8);
        expect(radiusControl().getValue()).toBe(8);
        radiusControl().setValue(12);
        expect(node.geometryParams.radius).toBe(12);
        expect(sphere.radius).toBe(4);
        expect(node.rebuild).toHaveBeenCalledTimes(1);
    } finally {
        panel.destroy();
        gui.destroy();
    }
});
