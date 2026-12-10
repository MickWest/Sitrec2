/** @jest-environment jsdom */
import {Camera, Group, Object3D} from "three";
import * as LAYER from "../src/LayerMasks";
import {CNodeDisplayNightSky} from "../src/nodes/CNodeDisplayNightSky";
import {CStarField} from "../src/nodes/CStarField";
import {setFileManager, setNodeMan, setSit, Sit} from "../src/Globals";

test("Main and Look hide both render passes per view, also when the star cloud is rebuilt", () => {
    const nodes = new Map();
    setFileManager({removeExportButton() {}});
    setNodeMan({
        add: (id, node) => nodes.set(id, node), exists: id => nodes.has(id), get: id => nodes.get(id),
        disposeRemove(node) { node.dispose(); nodes.delete(node.id); },
    });
    setSit({starScale: 1, starLimit: 6.5, physicalPointSources: false});
    const sky = Object.create(CNodeDisplayNightSky.prototype);
    sky.starsAndPlanetsGroup = new Group();
    sky.celestialDaySphere = new Group();
    const planet = new Object3D(), moon = new Object3D();
    sky.starsAndPlanetsGroup.add(planet);
    sky.celestialDaySphere.add(moon);
    const stars = new CStarField();
    Object.assign(stars, {BSC_NumStars: 2, BSC_MAG: [1, 5], BSC_RA: [0, 1], BSC_DEC: [0, 0]});
    stars.createStarCloud(sky.starsAndPlanetsGroup);
    const drawn = object => {
        for (let current = object; current; current = current.parent) if (!current.visible) return false;
        return true;
    };
    sky.showStarsMain = false;
    sky.showStarsLook = false;
    sky.updateStarPlanetVisibility();
    expect(drawn(stars.lightCloud.points)).toBe(false);
    expect(drawn(planet)).toBe(false);
    expect(drawn(moon)).toBe(false);

    stars.updateStarVisibility(4);
    expect(stars.lightCloud.count).toBe(1);
    expect(stars.lightCloud.points.parent).toBe(sky.starsAndPlanetsGroup);
    expect(drawn(stars.lightCloud.points)).toBe(false);
    Sit.physicalPointSources = true;
    stars.createStarCloud(stars.scene);
    expect(drawn(stars.lightCloud.points)).toBe(false);

    sky.showStarsMain = true;
    sky.showStarsLook = true;
    sky.updateStarPlanetVisibility();
    expect(drawn(stars.lightCloud.points)).toBe(true);
    expect(drawn(planet)).toBe(true);
    expect(drawn(moon)).toBe(true);

    // Look only: the main camera does not see the stars, the planets or the Moon; the look
    // camera does. A rebuilt cloud takes the same layers.
    const mainCamera = new Camera(), lookCamera = new Camera();
    mainCamera.layers.mask = LAYER.MASK_MAINRENDER;
    lookCamera.layers.mask = LAYER.MASK_LOOKRENDER;
    sky.showStarsMain = false;
    sky.updateStarPlanetVisibility();
    stars.createStarCloud(stars.scene);
    for (const object of [stars.lightCloud.points, planet, moon]) {
        expect(mainCamera.layers.test(object.layers)).toBe(false);
        expect(lookCamera.layers.test(object.layers)).toBe(true);
    }
    expect(sky.starsVisibleTo(mainCamera)).toBe(false);
    expect(sky.starsVisibleTo(lookCamera)).toBe(true);
    stars.dispose();
});
