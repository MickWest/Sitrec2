import fs from 'node:fs';
import path from 'node:path';
import {parse} from '@babel/parser';
import {Group, Quaternion} from 'three';
import {effectiveRenderMode} from '../src/rendering/ViewRenderMode';

// Exercise the real render lifecycle without importing the object's browser-only
// loader/worker dependencies. Duplicate methods are significant: JavaScript
// silently keeps the last one, which can discard existing rendering work.
const source = fs.readFileSync(path.join(__dirname, '../src/nodes/CNode3DObject.js'), 'utf8');
const declaration = parse(source, {sourceType: 'module'}).program.body
    .find(node => node.type === 'ExportNamedDeclaration' && node.declaration?.id?.name === 'CNode3DObject').declaration;
const selected = declaration.body.body.filter(node => ['preRender', 'rotateForDisplay', 'applyViewScale', 'postRender'].includes(node.key?.name));

test('the object render lifecycle has no silently overwritten methods', () => {
    const methods = declaration.body.body.filter(node => node.type === 'ClassMethod' && node.kind === 'method');
    const keys = methods.map(node => `${node.static}:${node.key.name}`);
    expect(new Set(keys).size).toBe(keys.length);
});

test('truth marker physical size stays fixed across Look zoom, distance and viewport changes', () => {
    const Lifecycle = new Function('Globals',
        `return class {${selected.map(node => source.slice(node.start, node.end)).join('\n')}}`)({});
    const node = Object.assign(new Lifecycle(), {baseScale: 1, _viewScale: 1, common: {geometry: 'icosahedron'},
        truthTrack: {}, props: {radius: 2, truthMarkerHeight: .05}, modelOrGeometry: 'geometry', group: new Group()});
    for (const [heightPx, metresPerPixel] of [[400, .2], [900, .1], [900, .4]]) {
        const pixelsToMeters = jest.fn((_, px) => metresPerPixel * px);
        node.applyViewScale({isLookView: true, heightPx, pixelsToMeters});
        expect(pixelsToMeters).not.toHaveBeenCalled();
        expect(node.group.scale.x).toBe(1);
    }
    node.applyViewScale({id: 'mainView'});
    expect(node.group.scale.x).toBe(1);
});

test('an overlapping truth marker yields only to the current Look and only for that render', () => {
    const manager = {truthMarkerForLook: view => view.own};
    const Lifecycle = new Function('Globals', 'effectiveRenderMode', 'TrackManager',
        `return class {${selected.map(node => source.slice(node.start, node.end)).join('\n')}}`)({}, effectiveRenderMode, manager);
    const make = () => Object.assign(new Lifecycle(), {truthTrack: {}, common: {geometry: 'icosahedron'},
        group: new Group(), object: {visible: true}, updateEnvMap() {}});
    const marker = make();
    const other = make();
    const check = (view, visible) => {
        marker.preRender(view);
        expect(marker.object.visible).toBe(visible);
        marker.postRender(view);
        expect(marker.object.visible).toBe(true);
    };
    check({own: other}, false);
    check({own: marker}, true);
    check({id: 'mainView'}, true);
    other.group.visible = false;
    check({own: other}, true);
    other.group.visible = true;
    other.group.position.x = 1;
    check({own: other}, true);
});

test.each([1, 3])('main-view scale %s preserves rotation, material updates and look-view size', exaggeration => {
    const Globals = {objectScaleMain: exaggeration};
    const Lifecycle = new Function('Globals', 'effectiveRenderMode',
        `return class {${selected.map(node => source.slice(node.start, node.end)).join('\n')}}`)(Globals, effectiveRenderMode);
    const node = Object.assign(new Lifecycle(), {baseScale: 2, _viewScale: 2,
        group: new Group(), common: {rotateZ: 90}, updateEnvMap: jest.fn()});
    node.group.scale.setScalar(2);
    const material = {userData: {sitrecPLYPointCloud: true}, uniforms: {viewportHeight: {value: 0}}};
    node.model = {traverse: callback => callback({material, userData: {}})};
    const main = {id: 'mainView', heightPx: 600};
    node.preRender(main);
    expect(node.group.scale.x).toBe(2 * exaggeration);
    expect(node.group.rotation.z).toBeCloseTo(Math.PI / 2);
    expect(material.uniforms.viewportHeight.value).toBe(600);
    expect(node.updateEnvMap).toHaveBeenLastCalledWith(main);
    node.postRender(main);
    expect(node.group.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
    const look = {id: 'lookView', heightPx: 300};
    node.preRender(look);
    expect(node.group.scale.x).toBe(2);
    expect(node.group.rotation.z).toBeCloseTo(Math.PI / 2);
    expect(material.uniforms.viewportHeight.value).toBe(300);
    expect(node.updateEnvMap).toHaveBeenLastCalledWith(look);
    node.postRender(look);
    expect(node.group.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
});

test('instance pan turns to port at -50 and composes outside the reusable design', () => {
    const methods = declaration.body.body.filter(node => selected.includes(node) ||
        ['hasInstanceRotation', 'localRotation'].includes(node.key?.name));
    const Lifecycle = new Function('Globals', 'effectiveRenderMode',
        `return class {${methods.map(node => source.slice(node.start, node.end)).join('\n')}}`)({}, effectiveRenderMode);
    const node = Object.assign(new Lifecycle(), {group: new Group(), common: {}, updateEnvMap() {},
        instanceRotation: {pan: -50, tilt: 0, roll: 0}});
    const view = {id: 'mainView'};
    node.preRender(view);
    expect(node.group.rotation.y).toBeCloseTo(50 * Math.PI / 180);
    node.postRender(view);
    expect(node.group.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
    node.common.rotateX = 90;
    Object.assign(node.instanceRotation, {tilt: 10, roll: 15});
    const expected = new Group();
    const rad = Math.PI / 180;
    expected.rotateY(50 * rad).rotateX(-10 * rad).rotateZ(15 * rad).rotateX(90 * rad);
    node.preRender(view);
    expect(node.group.quaternion.angleTo(expected.quaternion)).toBeCloseTo(0);
    node.postRender(view);
    expect(node.common).toEqual({rotateX: 90});
});
