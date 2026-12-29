/** @jest-environment jsdom */
// Show > Celestial > Labels > Label Opacity: the value that the night sky node saves, and
// the canvas alpha that the sky overlay draws the celestial names with.
import {Group, Matrix4, PerspectiveCamera, Quaternion, Raycaster, Vector3} from "three";
import {CNodeDisplayNightSky} from "../src/nodes/CNodeDisplayNightSky";
import {CNodeDisplaySkyOverlay} from "../src/nodes/CNodeDisplaySkyOverlay";
import {raDec2Celestial} from "../src/CelestialMath";
import {mouseMethods} from "../src/nodes/CNodeView3DMouse";
import {Globals, NodeMan, setNodeMan, setSit} from "../src/Globals";
import {par} from "../src/par";
import en from "../src/i18n/en";
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";

// One direction holds a star, a planet, a constellation name and a satellite, and the
// camera looks at it, so every kind of name is inside the view.
const RA = 1.0, DEC = 0.5;
const DATE = new Date("2024-01-01T00:00:00Z");
const NO_EARTH = false;

// A night sky node as the constructor leaves it, without the scene and the menus.
function sky() {
    const n = Object.create(CNodeDisplayNightSky.prototype);
    n.simpleSerials = ["celestialLabelOpacity", "celestialLabelDensity"];
    n.celestialLabelOpacity = 1;
    for (const key of ["constellationsGroup", "equatorialSphereGroup", "azimuthalSphereGroup", "sunArrowGroup",
        "flareRegionGroup", "flareBandGroup", "satelliteGroup", "satelliteTrackGroup",
        "satelliteFlareTracksGroup", "satelliteGroundGroup"]) n[key] = new Group();
    n.celestialElements = {setLineWidth() {}};
    n.satellites = {filterSatellites() {}};
    n.updateStarPlanetVisibility = () => {};
    n.updateCelestialVectorVisibility = () => {};
    return n;
}

// A sky overlay with a recording canvas context. Each drawn name keeps the alpha and the
// fill color that the canvas had at that moment.
function overlayAt(opacity) {
    const position = raDec2Celestial(RA, DEC, 100);
    const camera = new PerspectiveCamera(60, 4 / 3, 1, 1000);
    camera.lookAt(position);
    camera.updateMatrixWorld(true);
    const drawn = [];
    const stack = [];
    const ctx = {
        globalAlpha: 1, fillStyle: "", strokeStyle: "", font: "", textAlign: "left",
        save() { stack.push({globalAlpha: this.globalAlpha, fillStyle: this.fillStyle}); },
        restore() { Object.assign(this, stack.pop()); },
        measureText(text) { return {width: text.length * 8}; },
        fillText(text) { drawn.push({text, alpha: this.globalAlpha, fillStyle: this.fillStyle}); },
    };
    const satellite = {name: "ISS (ZARYA)", visible: true, invalidPosition: false, ecef: position.clone()};
    const overlay = Object.assign(Object.create(CNodeDisplaySkyOverlay.prototype), {
        ctx, onlyLabelPlanets: false, _renderedRect: {x: 0, y: 0, w: 800, h: 600},
        overlayView: {id: "lookView", camera},
        nightSky: {
            celestialLabelOpacity: opacity,
            labelListPrefixes: null,
            maxLabelsDisplayed: 1000,
            celestialSphere: {matrix: new Matrix4()},
            starField: {
                commonNames: {1: "Vega"},
                getStarMagnitude: () => 0, getStarRA: () => RA, getStarDEC: () => DEC,
            },
            planets: {planetSprites: {Jupiter: {equatorial: position.clone(), color: "#FFFF80"}}},
            satellites: {renderTLEData: {satData: [satellite]}, arrowRange: 1000},
        },
    });
    overlay.constellationLabels = () => [{name: "Lyra", ra: RA, dec: DEC, pos: position.clone()}];
    const drawStarNames = (starAlpha = 1) => overlay.drawAtCelestialLabelOpacity(
        () => overlay.renderStarNames(camera, NO_EARTH, new Vector3(), DATE, starAlpha));
    const drawConstellationNames = () => overlay.drawAtCelestialLabelOpacity(
        () => overlay.renderConstellationNames(camera, NO_EARTH, new Vector3(), DATE));
    const drawSatelliteNames = (starAlpha = 1) => overlay.drawAtCelestialLabelOpacity(
        () => overlay.renderSatelliteNames(camera, NO_EARTH, starAlpha));
    return {ctx, drawn, satellite, overlay, drawStarNames, drawConstellationNames, drawSatelliteNames};
}

// jsdom has no matchMedia, and a lil-gui number control asks it for the pointer type.
window.matchMedia ??= () => ({matches: false, addEventListener() {}, removeEventListener() {}});

beforeAll(() => setSit({starLimit: 6.5}));

test("the slider has a label and a tooltip", () => {
    expect(en.nightSky.celestialLabelOpacity.label).toBeTruthy();
    expect(en.nightSky.celestialLabelOpacity.tooltip).toBeTruthy();
});

test("a save with no value keeps full opacity, and a saved value is restored and written again", () => {
    const n = sky();
    n.modDeserialize({});
    expect(n.celestialLabelOpacity).toBe(1);
    n.modDeserialize({celestialLabelOpacity: 0.35});
    expect(n.celestialLabelOpacity).toBe(0.35);
    expect(n.modSerialize()).toMatchObject({celestialLabelOpacity: 0.35});
    // 0 is a value, not "no value".
    n.modDeserialize({celestialLabelOpacity: 0});
    expect(n.celestialLabelOpacity).toBe(0);
});

test("old saves default to quarter density and saved density survives a round trip, including zero", () => {
    const n = sky();
    n.modDeserialize({});
    expect(n.celestialLabelDensity).toBe(0.25);
    for (const value of [0.6, 0]) {
        n.modDeserialize({celestialLabelDensity: value});
        expect(n.modSerialize().celestialLabelDensity).toBe(value);
    }
});

test("the combined draw keeps the brighter overlapping name, its color and opacity, and reserves its bounds", () => {
    const {overlay, ctx, drawn, drawStarNames} = overlayAt(0.4);
    overlay.nightSky.planets.planetSprites.Jupiter.mag = -2;
    overlay.nightSky.celestialLabelDensity = 1;
    overlay._celestialLabelBoxes = [];
    overlay.collectCelestialLabels(() => drawStarNames(0.5));
    expect(drawn).toEqual([{text: "Jupiter", alpha: 0.4, fillStyle: "#FFFF807f"}]);
    expect(overlay._celestialLabelBoxes).toHaveLength(1);
    expect(overlay._celestialLabelCandidates).toBeNull();
    expect(ctx.globalAlpha).toBe(1);

    drawn.length = 0;
    overlay.nightSky.celestialLabelDensity = 0;
    overlay.collectCelestialLabels(() => drawStarNames());
    expect(drawn).toEqual([]);
});

test("a rejected deep-sky label also omits its marker", () => {
    const {overlay, drawStarNames, drawn} = overlayAt(1);
    overlay.nightSky.celestialLabelDensity = 1;
    const drawMarker = jest.fn();
    overlay.collectCelestialLabels(() => {
        // Same text position as Vega and Jupiter in this camera.
        overlay.drawCelestialPointLabel("faint galaxy", 405, 295, 1,
            {id: "galaxy", kind: "deepSky", magnitude: 1, drawMarker});
        drawStarNames();
    });
    expect(drawn.map(l => l.text)).toEqual(["Vega"]);
    expect(drawMarker).not.toHaveBeenCalled();
});

test("the slider is in the celestial Labels folder, with a mirror in the satellite Labels folder", () => {
    const show = new GUI();
    const satelliteMenu = new GUI();
    const n = sky();
    n.labelsGUI = show.addFolder("Labels");
    n.satelliteLabelsGUI = satelliteMenu.addFolder("Labels");
    const slider = n.addLabelOpacityControls();
    const mirror = n.satelliteLabelsGUI.controllers.find(c => c.property === "celestialLabelOpacity");
    expect(n.labelsGUI.controllers).toContain(slider);
    for (const control of [slider, mirror]) {
        expect(control._name).toBe(en.nightSky.celestialLabelOpacity.label);
        expect([control._min, control._max, control._step]).toEqual([0, 1, 0.01]);
    }
    // The mirror writes the one value and runs the onChange of the slider, which asks for a render.
    par.renderOne = false;
    mirror.setValue(0.4);
    expect(n.celestialLabelOpacity).toBe(0.4);
    expect(par.renderOne).toBeTruthy();
    slider.setValue(0.7);
    expect(mirror.getValue()).toBe(0.7);
    show.destroy();
    satelliteMenu.destroy();
});

test.each([1, 0.5, 0.25])("constellation, star, planet and satellite names are drawn at opacity %s", opacity => {
    const {ctx, drawn, drawStarNames, drawConstellationNames, drawSatelliteNames} = overlayAt(opacity);
    drawConstellationNames();
    drawStarNames();
    drawSatelliteNames();
    // The fill colors are the ones the names had before the slider: the opacity is in the alpha.
    expect(drawn).toEqual([
        {text: "Lyra", alpha: opacity, fillStyle: "#a8a8a8"},
        {text: "Vega", alpha: opacity, fillStyle: "#ffffffff"},
        {text: "Jupiter", alpha: opacity, fillStyle: "#FFFF80ff"},
        {text: "ISS (ZARYA)", alpha: opacity, fillStyle: "#ffffffff"},
    ]);
    // What the overlay draws next (track labels, measurements) is not changed.
    expect(ctx.globalAlpha).toBe(1);
});

test("the opacity multiplies the twilight fade and an alpha that is already set", () => {
    const {ctx, drawn, drawStarNames, drawSatelliteNames} = overlayAt(0.5);
    ctx.globalAlpha = 0.8;
    drawStarNames(0.5);
    drawSatelliteNames(0.5);
    expect(drawn.map(name => name.text)).toEqual(["Vega", "Jupiter", "ISS (ZARYA)"]);
    for (const name of drawn) {
        expect(name.alpha).toBeCloseTo(0.4, 12);
        expect(name.fillStyle.slice(-2)).toBe("7f");   // the twilight fade, as before
    }
    expect(ctx.globalAlpha).toBe(0.8);
});

test("at opacity 0 the names are invisible, and the look view still records the satellites it sees", () => {
    const {ctx, drawn, satellite, drawStarNames, drawConstellationNames, drawSatelliteNames} = overlayAt(0);
    drawConstellationNames();
    drawStarNames();
    drawSatelliteNames();
    // A canvas paints nothing at alpha 0.
    expect(drawn.map(name => name.alpha)).toEqual([0, 0, 0, 0]);
    // Label Look Visible Only and the satellite arrows read this flag.
    expect(satellite.visibleInLook).toBe(true);
    expect(ctx.globalAlpha).toBe(1);
});

test("Earth hides planet names in the sky view but leaves video annotations alone", () => {
    const {overlay, drawn} = overlayAt(1);
    overlay.onlyLabelPlanets = true;
    const direction = overlay.nightSky.planets.planetSprites.Jupiter.equatorial.clone().normalize();
    const draw = (testGlobe, distance) => overlay.renderStarNames(overlay.overlayView.camera, testGlobe,
        direction.clone().multiplyScalar(distance), DATE);
    draw(true, -7e6);
    expect(drawn).toHaveLength(0);
    draw(true, 7e6);
    draw(false, -7e6);
    expect(drawn.map(label => label.text)).toEqual(["Jupiter", "Jupiter"]);
});

test.each([
    [-6, false, 6356752.314245],
    [-2, true, 6356752.314245],
    [-2, true, 6378137],
    [2, true, 6356752.314245],
])("equatorial elevation %d°, distant satellite visible %s, scene polar radius %d m", (elevation, distantVisible, radius) => {
    const {overlay, drawn, satellite} = overlayAt(1);
    const {camera} = overlay.overlayView;
    const oldNodeMan = NodeMan;
    const polar = Globals.polarRadius;
    try {
        Globals.polarRadius = radius;
        setNodeMan({get: () => overlay.nightSky});
        const angle = elevation * Math.PI / 180;
        const direction = new Vector3(Math.sin(angle), Math.cos(angle), 0);
        const eye = new Vector3(Globals.equatorRadius + 10, 0, 0);
        const view = {
            ...mouseMethods, camera, raycaster: new Raycaster(), widthPx: 800, heightPx: 600,
            div: {getBoundingClientRect: () => ({left: 0, top: 0, width: 800, height: 600})},
        };
        const pick = () => view.findClosestCelestialObject({x: 0, y: 0}, 400, 300)?.type;
        const planet = overlay.nightSky.planets.planetSprites.Jupiter;
        planet.equatorial.copy(direction).multiplyScalar(100);
        planet.sprite = {visible: true, scale: {x: 1}};
        overlay.onlyLabelPlanets = true;
        overlay.nightSky.starField = null;
        satellite.visible = false;
        camera.lookAt(direction);
        camera.updateMatrixWorld(true);
        overlay.renderStarNames(camera, true, eye, DATE);
        expect(drawn.map(d => d.text)).toEqual(elevation < 0 ? [] : ["Jupiter"]);
        camera.position.copy(eye);
        expect(pick()).toBe(elevation < 0 ? undefined : "planet");
        overlay.nightSky.starsVisibleTo = () => false;
        expect(pick()).toBeUndefined();
        expect(camera.position).toEqual(eye);

        planet.sprite.visible = false;
        satellite.visible = true;
        camera.far = 2e6;
        camera.updateProjectionMatrix();
        for (const distance of [100, 900000]) {
            // The polar sphere dips about 4.7° here. Keep the -2° candidate,
            // but hide the distant -6° one. The short segment clears both.
            const visible = distantVisible || distance === 100;
            satellite.ecef.copy(eye).addScaledVector(direction, distance);
            overlay.renderSatelliteNames(camera, true);
            expect(satellite.visibleInLook).toBe(visible);
            expect(pick()).toBe(visible ? "satellite" : undefined);
            view.isLookView = satellite.hiddenInLookView = true;
            expect(pick()).toBeUndefined();
            view.isLookView = satellite.hiddenInLookView = false;
            overlay.nightSky.satellites.showSatellites = false;
            expect(pick()).toBeUndefined();
            overlay.nightSky.satellites.showSatellites = true;
        }
    } finally {
        Globals.polarRadius = polar;
        setNodeMan(oldNodeMan);
    }
});

test("the polar limb follows the active globe for stars, constellations and catalog objects", () => {
    const {overlay, drawn} = overlayAt(1);
    const {camera} = overlay.overlayView;
    const eye = new Vector3(0, 0, Globals.equatorRadius + 10);
    const angle = 2 * Math.PI / 180;
    const direction = new Vector3(Math.cos(angle), 0, -Math.sin(angle));
    const rotation = new Quaternion().setFromUnitVectors(raDec2Celestial(RA, DEC, 1), direction);
    overlay.nightSky.celestialSphere.matrix.makeRotationFromQuaternion(rotation);
    camera.lookAt(direction);
    camera.updateMatrixWorld(true);
    const polar = Globals.polarRadius;
    try {
        // The eye is about 21 km higher over the ellipsoid than over the sphere.
        for (const b of [Globals.equatorRadius, 6356752.314245]) {
            Globals.polarRadius = b;
            const visible = b < Globals.equatorRadius;
            drawn.length = 0;
            overlay.renderStarNames(camera, true, eye, DATE);
            overlay.renderConstellationNames(camera, true, eye, DATE);
            expect(drawn.map(d => d.text)).toEqual(visible ? ["Vega", "Jupiter", "Lyra"] : []);
            expect(overlay.projectCatalogPosition(RA, DEC, camera, true, eye, DATE) !== null).toBe(visible);
        }
    } finally {
        Globals.polarRadius = polar;
    }
});
