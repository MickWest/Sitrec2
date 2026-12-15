import {Color, Group, PerspectiveCamera} from "three";
import {CNodeDisplayCameraFrustum} from "../../src/nodes/CNodeDisplayCameraFrustum";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import {NodeMan, setNodeMan, setSit} from "../../src/Globals";

function frustum() {
    setNodeMan(new CNodeManager());
    setSit({refraction:false,frames:100,fps:30});
    const node=Object.create(CNodeDisplayCameraFrustum.prototype);
    Object.assign(node,{
        id:"lookCamera2_Frustum",_object:new Group(),cameraNode:{cameraIndex:2},
        camera:new PerspectiveCamera(63,1.5,.008,1e7),
        inputs:{color:{v0:new Color(1,1,1)}}, radius:500000,step:0,
        matLine:{},lastColor:"#ffffff",visible:false,
        showFrustum:true,showFrustumEdges:true,shadedFrustum:false,
        matchVideoAspect:true,showVideoOnGround:false,showQuad:false,
    });
    node.group.visible=false;
    return node;
}

test("a hidden camera guide keeps its video aspect and pose without rebuilding the outline",()=>{
    const node=frustum();
    const video={id:"video",videoData:{videoWidth:1920,videoHeight:1080}};
    NodeMan.add("video",video);
    NodeMan.add("lookCamera2",{id:"lookCamera2",videoIndex:1});
    node.camera.position.set(1,2,3);
    node.update(0);
    expect(node.videoAspect).toBe(16/9);
    expect(node.line).toBeUndefined();
    expect(node.group.position).toEqual(node.camera.position);
    node.show(true);
    node.update(1);
    const original=node.line.geometry;
    expect(original.attributes.instanceStart.count).toBe(8);
    expect(node._lastFrustumShape.slice(0,2)).toEqual([63,16/9]);
    node.show(false);
    node.camera.fov=54;
    node.camera.position.x=2000;
    video.videoData=null;
    node.update(2);
    expect(node.videoAspect).toBeUndefined();
    expect(node._lastFrustumShape.slice(0,2)).toEqual([63,16/9]);
    node.show(true);
    node.update(3);
    expect(node.line.geometry).toBe(original);
    expect(node._lastFrustumShape.slice(0,2)).toEqual([54,1.5]);
    expect(node.group.position).toEqual(node.camera.position);
    original.dispose();
});

test("the ground video projection can update with a hidden frustum",()=>{
    const node=frustum();
    node.showVideoOnGround=true;
    node.updateGroundVideoOverlay=jest.fn();
    node.camera.position.set(6372400,0,0);
    node.camera.lookAt(0,0,0);
    node.radius=5000;
    node.update(5);
    expect(node.updateGroundVideoOverlay).toHaveBeenCalledWith(5,node.groundWorldCorners);
    expect(node.groundWorldCorners).toHaveLength(4);
    expect(node.group.visible).toBe(false);
    node.line.geometry.dispose();
});

test("restoring a lens with Look hidden discards the setup frame's stale projection", () => {
    const node = frustum();
    node.show(true);
    Object.assign(node.camera, {fov: 30, renderedBaseFOV: 30, renderedFOV: 30});
    node.update(0);
    expect(node._lastFrustumShape[0]).toBe(30);
    node.camera.fov = 22.05275671875;
    node.update(1);
    expect(node._lastFrustumShape[0]).toBe(node.camera.fov);
    // A new Look render can still widen the view to match a video.
    node.camera.renderedBaseFOV = node.camera.fov;
    node.camera.renderedFOV = 27;
    node.update(2);
    expect(node._lastFrustumShape[0]).toBe(27);
    node.line.geometry.dispose();
});
