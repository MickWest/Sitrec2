import {Matrix4, Vector3} from "three";
import {ECEFToLLAVD_radii} from "../LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {liftWorldPoint, terrestrialLiftContext} from "../atmosphere/terrestrialRefraction";

// A small software canvas can present the next pose while the GPU finishes a physical
// frame. Keep it outside the sensor canvas so capture and detector readback stay physical.
function gray(level) {
    const v = Math.round(255 * Math.max(.03,Math.min(.97,level)));
    return `rgb(${v},${v},${v})`;
}

function hull(points) {
    points.sort((a,b) => a.x-b.x || a.y-b.y);
    const half = list => {
        const out = [];
        for (const p of list) {
            while (out.length >= 2) {
                const a=out[out.length-2], b=out[out.length-1];
                if ((b.x-a.x)*(p.y-a.y) > (b.y-a.y)*(p.x-a.x)) break;
                out.pop();
            }
            out.push(p);
        }
        out.pop();
        return out;
    };
    return half(points).concat(half(points.reverse()));
}

function visible(root) {
    for (let p=root; p; p=p.parent) if (!p.visible || p.userData.thermal === false) return false;
    return true;
}

export class ThermalScrubRenderer {
    constructor() {
        this.canvas = document.createElement("canvas");
        this.canvas.setAttribute("aria-hidden","true");
        this.ctx = this.canvas.getContext("2d",{alpha:false,willReadFrequently:true});
        this.samples = new WeakMap();
        this.modelView = new Matrix4();
        this.center = new Vector3();
        this.lift = new Vector3();
        this.point = new Vector3();
    }
    hide() { if (!this.canvas.hidden) { this.canvas.hidden=true; this.canvas.style.display="none"; } }
    dispose() { this.canvas.remove(); }

    // Store only a small, distributed set of actual vertices for each silhouette.
    sample(mesh) {
        const geometry=mesh.geometry, positions=geometry.attributes.position;
        let data=this.samples.get(geometry);
        if (data?.attribute === positions && data.version === positions.version &&
            (!data.placement || data.placement.equals(mesh.matrixWorld))) return data;
        const vertices=[], triangles=[];
        const {widthSegments:nx,heightSegments:ny}=geometry.parameters ?? {};
        if (mesh.userData.isTerrainTile && nx>0 && ny>0 && positions.count===(nx+1)*(ny+1)) {
            const nxSmall=Math.min(4,nx), nySmall=Math.min(4,ny);
            for (let j=0;j<=nySmall;j++) for(let i=0;i<=nxSmall;i++) {
                const index=Math.round(j*ny/nySmall)*(nx+1)+Math.round(i*nx/nxSmall);
                vertices.push(new Vector3().fromBufferAttribute(positions,index));
                const a=j*(nxSmall+1)+i;
                if(i<nxSmall && j<nySmall) triangles.push([a,a+1,a+nxSmall+1],[a+1,a+nxSmall+2,a+nxSmall+1]);
            }
        } else {
            const count=Math.min(64,positions.count);
            for(let i=0;i<count;i++) vertices.push(new Vector3().fromBufferAttribute(positions,Math.floor(i*positions.count/count)));
        }
        let placement;
        if (triangles.length) {
            // The terrain generator clamps the ocean floor to sea level. Omit those
            // triangles from the coarse land mesh, otherwise their edges stripe the sea.
            placement=mesh.matrixWorld.clone();
            const lla=vertices.map(v=>ECEFToLLAVD_radii(v.clone().applyMatrix4(placement)));
            const land=lla.map(v=>v.z > meanSeaLevelOffset(v.x,v.y)+1);
            for(let i=triangles.length-1;i>=0;i--) {
                if(!triangles[i].some(index=>land[index])) triangles.splice(i,1);
            }
        }
        data={attribute:positions,version:positions.version,vertices,triangles,placement};
        this.samples.set(geometry,data);
        return data;
    }
    polygon(points,color) {
        const ctx=this.ctx;
        ctx.fillStyle=color;
        ctx.beginPath();
        points.forEach((p,i)=>i ? ctx.lineTo(p.x,p.y) : ctx.moveTo(p.x,p.y));
        ctx.closePath();
        ctx.fill();
    }
    render(base, camera, geometry, settings, options, objects, ground) {
        const overlay=this.canvas;
        if (!overlay.isConnected) base.after(overlay);
        const reduction=Math.min(1,448/base.width,336/base.height);
        const width=Math.max(1,Math.round(base.width*reduction)), height=Math.max(1,Math.round(base.height*reduction));
        if (overlay.width!==width) overlay.width=width;
        if (overlay.height!==height) overlay.height=height;
        if (this.style!==base.style.cssText || overlay.hidden || !this.styleSet) {
            this.style=base.style.cssText;
            overlay.style.cssText=this.style;
            overlay.style.pointerEvents="none";
            // Match the rendered view even when its canvas is sized by a stylesheet.
            overlay.style.width=base.offsetWidth+"px";
            overlay.style.height=base.offsetHeight+"px";
            overlay.style.position="absolute";
            overlay.hidden=false;
            this.styleSet=true;
        }
        const ctx=this.ctx, p=camera.projectionMatrix.elements, up=geometry.skyUp;
        const fx=p[0]*settings.digitalZoom, fy=p[5]*settings.digitalZoom;
        const R=options.equatorRadius, h=geometry.sensorAltitudeM;
        const effectiveR=R/(1-(options.enabled ? Math.min(.95,options.k) : 0));
        const horizonDistance=Math.sqrt(h*(2*effectiveR+h));
        const dip=horizonDistance/(effectiveR+h);
        const level=hot=>gray(settings.polarity==="blackHot" ? 1-hot : hot);
        const relative=(v,t)=>v+.015*(t-settings.surfaceTemperatureK);
        // Keep a cool sky lighter than the water in black-hot mode and darker in white-hot mode.
        const sky=level(settings.skySource==="manual" ? relative(.38,settings.skyTemperatureK) : .18);
        const sea=level(.38), terrain=level(relative(.46,settings.groundTemperatureK));
        ctx.fillStyle=sky;
        ctx.fillRect(0,0,width,height);
        const side=(x,y)=>{
            const dx=(2*x/width-1+p[8])/fx, dy=(1-2*y/height+p[9])/fy;
            return up.x*dx+up.y*dy-up.z+dip*Math.hypot(dx,dy,1);
        };
        const corners=[{x:0,y:0},{x:width,y:0},{x:width,y:height},{x:0,y:height}], water=[];
        for(let i=0;i<4;i++) {
            const a=corners[i],b=corners[(i+1)%4], sa=side(a.x,a.y),sb=side(b.x,b.y);
            if(sa<0) water.push(a);
            if((sa<0)!==(sb<0)) {
                let lo=0,hi=1;
                for(let j=0;j<12;j++) {
                    const m=(lo+hi)/2;
                    if((side(a.x+m*(b.x-a.x),a.y+m*(b.y-a.y))<0)===(sa<0)) lo=m; else hi=m;
                }
                water.push({x:a.x+lo*(b.x-a.x),y:a.y+lo*(b.y-a.y)});
            }
        }
        const lift=terrestrialLiftContext(geometry.position,options), shapes=[];
        const add=(root,color,marker,land)=>{
            if(!root || !visible(root)) return;
            root.updateWorldMatrix(true,true);
            root.traverseVisible(mesh=>{
                if (!mesh.isMesh || !mesh.layers.test(camera.layers) || !visible(mesh) || mesh.userData.isTerrainSkirt ||
                    !mesh.geometry?.attributes?.position || mesh.material?.visible===false) return;
                const data=this.sample(mesh);
                if (data.placement && !data.triangles.length) return;
                const mv=this.modelView.multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld);
                this.center.setFromMatrixPosition(mesh.matrixWorld);
                // Translate each small component by the same refraction lift as its origin.
                if(lift) {
                    liftWorldPoint(lift,this.center,this.lift).applyMatrix4(camera.matrixWorldInverse);
                    mv.setPosition(this.lift);
                }
                const projected=data.vertices.map(v=>{
                    const q=this.point.copy(v).applyMatrix4(mv), z=-q.z;
                    if(z < camera.near || z>camera.far) return null;
                    return {x:width*.5*(1-p[8]+fx*q.x/z),y:height*.5*(1+p[9]-fy*q.y/z),z};
                });
                const record=points=>{
                    if(!points.length || points.some(p=>!p)) return;
                    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
                    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
                    if(right<0 || left>width || bottom<0 || top>height) return;
                    const z=points.reduce((sum,p)=>sum+p.z,0)/points.length;
                    const dot=marker && right-left<3 && bottom-top<3;
                    if(!dot && points.length<3) return;
                    shapes.push({z,color,points:dot||points.length===3 ? points : hull(points),dot,x:(left+right)/2,y:(top+bottom)/2});
                };
                if(land && data.triangles.length) {
                    for(const tri of data.triangles) record(tri.map(i=>projected[i]));
                } else record(projected.filter(Boolean));
            });
        };
        for(const node of objects) {
            const heat=node.thermal?.mode==="uniform" ? relative(.79,node.thermal.temperatureK) : .82;
            add(node.model ?? node.object,level(heat),!!node.object && !node.model,false);
        }
        for(const root of ground) add(root,terrain,false,true);
        shapes.sort((a,b)=>b.z-a.z);
        let waterDrawn=false;
        for(const shape of shapes) {
            if(!waterDrawn && shape.z<=horizonDistance) {
                if(water.length) this.polygon(water,sea);
                waterDrawn=true;
            }
            if(shape.dot) {
                ctx.fillStyle=shape.color;
                ctx.beginPath();
                ctx.arc(shape.x,shape.y,1.4,0,2*Math.PI);
                ctx.fill();
            } else this.polygon(shape.points,shape.color);
        }
        if(!waterDrawn && water.length) this.polygon(water,sea);

        // Project the active detector window into the same panned and zoomed frame as
        // the silhouettes. A wide Look pane can extend beyond the image on either axis.
        const detector=settings.detectorWindow;
        if (detector) {
            const pitch=settings.pixelPitchM/(2*settings.focalLengthM);
            const halfX=fx*detector.width*pitch, halfY=fy*detector.height*pitch;
            if (halfX>=1+Math.abs(p[8]) && halfY>=1+Math.abs(p[9])) return;
            const x=sign=>Math.round(width*.5*(1-p[8]+sign*halfX));
            const y=sign=>Math.round(height*.5*(1+p[9]+sign*halfY));
            ctx.fillStyle="black";
            ctx.beginPath();
            ctx.rect(0,0,width,height);
            ctx.rect(x(-1),y(-1),x(1)-x(-1),y(1)-y(-1));
            ctx.fill("evenodd");
        }
    }
}
