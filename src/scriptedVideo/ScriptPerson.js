// A scripted person is a temporary, Main-only instance of the editable
// Person design. The actor follows the Look camera, never the reverse.
import {
    CanvasTexture, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from "three";
import {GlobalScene} from "../LocalFrame";
import {MASK_HELPERS} from "../LayerMasks";
import {NodeMan, setRenderOne} from "../Globals";
import {getVisiblePointBelow} from "../threeExt";
import {getLocalNorthVector} from "../SphericalMath";
import {adultHeight, footOffset, posePerson} from "../../tools/vehicles/personRig.js";
import {phoneFrame, phoneNode} from "./ScriptPhoneFrame";
import {decodedImage, findVideo} from "./ScriptMedia";
import {drawLocationLabel} from "./ScriptMapPaths";
import {smooth} from "./ScriptMath";

const active = (e,t) => t>=e.start-1e-9 && t<e.start+e.dur-1e-9;
const Y = new Vector3(0,1,0);
let buildPerson = null, loading = null;
const loadPerson = () => loading ??= import(/* webpackChunkName: "person-generator" */ "../procedural/PersonGenerator").then(module => {
    buildPerson = module.buildPerson;
    setRenderOne?.(true);
});

// During small pans, pivot above stationary feet. For a larger turn,
// replant the two shoes in succession about the lens. Purely angle based
// so seeking backwards gives the same stance as playing forwards.
export function plantedFeet(frame,p) {
    const {lens,up,heading,left,body} = frame;
    const north = getLocalNorthVector(lens);
    const angle = Math.atan2(north.dot(left),north.dot(heading));
    const step = Math.PI/9;
    const centre = Math.floor(angle/step)*step;
    const fraction = (angle-centre)/step;
    // The eyes are in front of the point between the feet.
    const s = p.height/adultHeight, offset = new Vector3(.021*s,0,p.reach+.125*s);
    const origin = lens.clone().sub(offset.clone().applyQuaternion(body));
    const ground = getVisiblePointBelow(origin);
    const height = origin.clone().sub(ground).dot(up);
    // Retain the exact horizontal offset even on sloping ground.
    origin.addScaledVector(up,-height);
    const pivot = [], feet = [], footprints = [];
    for (const side of [-1,1]) {
        const phase = side>0 ? .5 : 0;
        const yaw = angle-centre-step*smooth((fraction-phase)*2);
        const foot = footOffset(p,side).sub(offset).applyAxisAngle(Y,yaw).add(offset);
        const world = foot.clone().applyQuaternion(body).add(origin);
        const floor = getVisiblePointBelow(world);
        feet.push(floor.clone().sub(world).dot(up));
        footprints.push(foot);
        pivot.push(yaw);
    }
    return {origin,lens:offset.setY(height),pivot,footprints,feet,orientation:frame.relative};
}

function texture(w,h) {
    const canvas = document.createElement("canvas");
    canvas.width=w; canvas.height=h;
    const tex = new CanvasTexture(canvas);
    tex.colorSpace=SRGBColorSpace;
    tex.minFilter=LinearFilter;
    tex.generateMipmaps=false;
    return tex;
}

function contactShadows(rig) {
    const tex=texture(96,96);
    const ctx=tex.image.getContext("2d");
    const gradient=ctx.createRadialGradient(48,48,0,48,48,48);
    gradient.addColorStop(0,"rgba(0,0,0,.68)");
    gradient.addColorStop(.48,"rgba(0,0,0,.32)");
    gradient.addColorStop(1,"rgba(0,0,0,0)");
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,96,96);
    const shadow=new MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
    for (const limb of rig.limbs) {
        const contact=new Mesh(new PlaneGeometry(.41,.58),shadow);
        contact.name="Foot contact";
        // The ground can be a transparent photo drape. Draw after its
        // colour pass, keeping depth testing for the shoes themselves.
        contact.renderOrder=1;
        contact.position.set(0,.009,.047);
        contact.rotation.x=-Math.PI/2;
        limb.shoe.add(contact);
    }
}

function fit(ctx,image,x,y,w,h) {
    const scale=Math.min(w/image.width,h/image.height);
    ctx.fillStyle="black";
    ctx.fillRect(x,y,w,h);
    const dw=image.width*scale, dh=image.height*scale;
    ctx.drawImage(image,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
}

// Keep the original studio lighting in ordinary renders. Enhanced draws
// switch it off for the entire actor, including unstyled eyes and hardware.
function lightOperator(root, studioLight) {
    const up = {value:root.position.clone()};
    const key = {value:root.position.clone()};
    const materials = new Set();
    root.traverse(part => {
        const mat = part.material;
        if (!mat?.isMeshStandardMaterial || materials.has(mat)) return;
        materials.add(mat);
        mat.customProgramCacheKey = () => "scripted-person-v2";
        mat.onBeforeCompile = shader => {
            Object.assign(shader.uniforms,{personUp:up,personKey:key,personStudio:studioLight});
            shader.fragmentShader = "uniform vec3 personUp, personKey;\nuniform bool personStudio;\n" +
                shader.fragmentShader.replace("#include <opaque_fragment>", `
                if (personStudio) {
                    vec3 keyDir = mat3(viewMatrix) * personKey;
                    vec3 upDir = mat3(viewMatrix) * personUp;
                    float sky = dot(normal,upDir) * 0.5 + 0.5;
                    float sun = max(0.0, 0.80*dot(normal,keyDir)+0.20);
                    float rim = pow(1.0 - max(0.0, dot(normal,normalize(vViewPosition))), 3.0);
                    vec3 light = mix(vec3(.14,.13,.14),vec3(.50,.59,.72),sky);
                    outgoingLight *= light + vec3(1.02,.93,.76) * sun;
                    outgoingLight += vec3(.14,.19,.25) * rim * sky;
                }
                #include <opaque_fragment>`);
        };
        mat.needsUpdate = true;
    });
    return frame => {
        up.value.copy(frame.up);
        key.value.copy(frame.left).multiplyScalar(.62).addScaledVector(frame.up,.84)
            .addScaledVector(frame.heading,.55).normalize();
    };
}

class Operator {
    constructor(event,camera,source) {
        Object.assign(this,{event,camera,source});
    }

    build() {
        const {root,rig} = buildPerson(this.event.options);
        this.root=root;
        this.rig=rig;
        this.studioLight={value:true};
        this.light=lightOperator(root,this.studioLight);
        contactShadows(rig);
        root.name="Scripted person";
        root.traverse(part=>{
            part.layers.mask=MASK_HELPERS;
            part.userData.ignoreContextMenu=true;
            part.userData.thermal=false;
        });
        if (this.source) {
            const portrait = rig.params.orientation==="portrait";
            const screen = rig.screen.material;
            screen.map=texture(portrait?544:1088,portrait?1088:544);
            screen.color.setRGB(1,1,1);
            screen.needsUpdate=true;
        }
        GlobalScene.add(root);
    }

    picture(sf) {
        if (!this.source) return;
        const f=Math.floor(sf+1e-9);
        if (f===this.lastFrame) return;
        const image=decodedImage(this.source,f);
        if (!image) return;
        const map=this.rig.screen.material.map, c=map.image;
        this.event._screenAspect=image.width/image.height;
        fit(c.getContext("2d"),image,0,0,c.width,c.height);
        map.needsUpdate=true;
        this.lastFrame=f;
    }

    update(t,sf) {
        const show=active(this.event,t);
        if (this.root) this.root.visible=show;
        if (!show) return;
        if (!this.root) {
            // The first frames of a preview can come before the model. An export waits in prepareFrame().
            if (!buildPerson) return;
            this.build();
        }
        const frame=phoneFrame(this.camera,this.event.options,t-this.event.start);
        this.light(frame);
        const pose=plantedFeet(frame,this.rig.params);
        this.root.position.copy(pose.origin);
        this.root.quaternion.copy(frame.body);
        posePerson(this.rig,pose);
        this.root.updateMatrixWorld(true);
        this.picture(sf);
    }

    draw(ctx,w,h,rect,cover) {
        if (!cover || this.lastFrame===undefined || !rect) return;
        const canvas=this.rig.screen.material.map.image;
        const x=rect.left*w, y=rect.top*h, pw=rect.width*w, ph=rect.height*h;
        // Remove just the physical bezel's letterboxing from the screen
        // texture. The underlying picture keeps its own aspect ratio.
        const aspect=this.event._screenAspect;
        const sw=Math.min(canvas.width,canvas.height*aspect), sh=sw/aspect;
        const dw=Math.min(pw,ph*aspect), dh=dw/aspect;
        ctx.save();
        ctx.globalAlpha=cover;
        ctx.fillStyle="black";
        ctx.fillRect(x,y,pw,ph);
        ctx.drawImage(canvas,(canvas.width-sw)/2,(canvas.height-sh)/2,sw,sh,x+(pw-dw)/2,y+(ph-dh)/2,dw,dh);
        ctx.restore();
    }

    locate(ctx,w,h,rect,t) {
        const camera=NodeMan.get("mainView",false)?.camera;
        if (!camera || !rect || !this.event.options.label) return;
        const point=this.camera.position.clone();
        const distance=point.distanceTo(camera.position);
        // The label identifies a sub-pixel subject, then dissolves as
        // the person becomes large enough to see directly.
        const strength=smooth((distance-9)/22)*smooth((t-this.event.start)/.45)*smooth((this.event.start+this.event.dur-t)/.35);
        point.project(camera);
        if (!strength || Math.abs(point.x)>1 || Math.abs(point.y)>1 || Math.abs(point.z)>1) return;
        ctx.save();
        const width=rect.width*w, height=rect.height*h;
        ctx.translate(rect.left*w,rect.top*h);
        ctx.beginPath();
        ctx.rect(0,0,width,height);
        ctx.clip();
        const pt={x:(1+point.x)*width/2,y:(1-point.y)*height/2};
        drawLocationLabel(ctx,pt,{label:this.event.options.label,offset:[68,-72]},"#ffd279",
            strength,Math.min(w/1920,h/1080),width,height);
        ctx.restore();
    }

    dispose() {
        if (!this.root) return;
        this.root.removeFromParent();
        const owned=new Set();
        this.root.traverse(part=>{
            if (part.geometry) owned.add(part.geometry);
            if (part.material) owned.add(part.material);
            if (part.material?.map) owned.add(part.material.map);
        });
        for (const resource of owned) resource.dispose();
        this.root=null;
    }
}

export class ScriptPeople {
    constructor(events) {
        this.warnings=[];
        this.actors=[];
        for (const e of events) {
            if (e.type!=="person") continue;
            const camera=phoneNode(e.target);
            const source=findVideo(e.options.video ?? "video");
            if (!camera) this.warnings.push("line "+e.line+": Witness camera not found: "+e.target);
            else {
                if (e.options.video && !source) this.warnings.push("line "+e.line+": Video not found: "+e.options.video);
                this.actors.push(new Operator(e,camera,source));
            }
        }
        this.ready=this.actors.length ? loadPerson() : Promise.resolve();
    }

    // Prevent the scene's camera locator sphere from hiding the hands.
    // Touch only its render group, preserving the user's menu setting.
    setMarker(hidden) {
        if (hidden && !this.marker) {
            const group=NodeMan.get("cameraObject",false)?.group;
            if (group) this.marker={group,visible:group.visible};
        }
        if (this.marker) {
            this.marker.group.visible=hidden ? false : this.marker.visible;
            if (!hidden) this.marker=null;
        }
    }

    async prepareFrame(t,sf) {
        await this.ready;
        for (const a of this.actors) {
            if (!a.source || !active(a.event,t) || a.lastFrame===Math.floor(sf)) continue;
            if (await a.source.waitForFrame?.(Math.floor(sf))===false) throw Error("Phone video frame unavailable: "+sf);
        }
    }

    update(t,sf) {
        this.setMarker(this.actors.some(a=>active(a.event,t)));
        for (const a of this.actors) a.update(t,sf);
    }

    draw(ctx,w,h,t,rect,view) {
        for (const a of this.actors) if (active(a.event,t)) a.locate(ctx,w,h,rect,t);
        if (view?.cover) this.actors.find(a=>a.event.target===view.target && active(a.event,t))?.draw(ctx,w,h,rect,view.cover);
    }

    activeAt(t) {
        return this.actors.some(a => active(a.event,t));
    }

    dispose() {
        this.setMarker(false);
        for (const a of this.actors) a.dispose();
    }
}
