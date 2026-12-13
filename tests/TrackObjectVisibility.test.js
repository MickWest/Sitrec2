import {Box3, Group, PerspectiveCamera, Sphere, Vector3} from "three";
import {scopeTrackObjects} from "../src/TrackObjectVisibility";

function setup() {
    const view = {camera: new PerspectiveCamera()};
    const rootTrack = {};
    const marker = id => ({id, rootTrack, _object:new Group(), label:{group:new Group()}});
    const track = {...marker("myAircraft"), modelOrGeometry:"model", model:new Group()};
    view.camera.position.set(0,0,-70);
    return {view, rootTrack, camera:marker("cameraObject"), target:marker("traverseObject"), track};
}

test.each([true,false])("the track object wins, including its label, whatever the creation order (%s)", first => {
    const {view, camera, target, track} = setup();
    const nodes = [camera, target, track];
    target.label.group.visible=false;
    const restore = scopeTrackObjects(view, first ? nodes : nodes.reverse());
    expect(track._object.visible).toBe(true);
    expect(track.label.group.visible).toBe(true);
    expect(camera._object.visible).toBe(false);
    expect(camera.label.group.visible).toBe(false);
    expect(target._object.visible).toBe(false);
    restore();
    expect(camera._object.visible).toBe(true);
    expect(camera.label.group.visible).toBe(true);
    expect(target.label.group.visible).toBe(false);
    expect(view._renderHiddenNodeIDs).toEqual(new Set([camera.id,target.id]));
});

test.each(["loading","invisible","layer","hiddenModel","unrelated"])("a %s model leaves the camera marker visible", state => {
    const {view, camera, track} = setup();
    if (state==="loading") track.model=undefined;
    if (state==="invisible") track._object.visible=false;
    if (state==="layer") track._object.layers.set(8);
    if (state==="hiddenModel") track.model.visible=false;
    if (state==="unrelated") track.rootTrack={};
    const restore = scopeTrackObjects(view,[camera,track]);
    expect(camera._object.visible).toBe(true);
    restore();
    expect(track._object.visible).toBe(state!=="invisible");
});

test("the exterior is hidden only in its on-board view, even with a large manual adjustment", () => {
    const {view, rootTrack, camera, track} = setup();
    view.cameraNode={aircraftView:{mode:"cockpit"},aircraftTrackRoot:()=>rootTrack};
    const restore = scopeTrackObjects(view,[camera,track]);
    expect(camera._object.visible || track._object.visible).toBe(false);
    restore();
    view.cameraNode.freeLook=true;
    const restoreFree = scopeTrackObjects(view,[camera,track]);
    expect(camera._object.visible).toBe(false);
    expect(track._object.visible).toBe(true);
    restoreFree();
});

test("a close view above the wings can still see the plane", () => {
    const {view,track} = setup();
    track.cachedBoundingSphere=new Sphere(new Vector3(),22);
    track.cachedModelBox=new Box3(new Vector3(-18,-2,-12),new Vector3(18,3,12));
    track._object.position.x=7;
    track._object.scale.setScalar(2);
    track._object.updateMatrixWorld();
    view.camera.position.set(7,8,0);
    const restore = scopeTrackObjects(view,[track]);
    expect(track._object.visible).toBe(true);
    restore();
    view.camera.position.y=4;
    const inside=scopeTrackObjects(view,[track]);
    expect(track._object.visible).toBe(false);
    inside();
    expect(track._object.visible).toBe(true);
});
