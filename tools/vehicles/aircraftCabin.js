import {BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, Group, Mesh,
    MeshBasicMaterial, RingGeometry, LinearFilter, LinearMipMapLinearFilter, RGBAFormat, SRGBColorSpace} from "three";
import {withSRGBInputs} from "./designColors.js";

// Frozen glTF node names use underscores in place of spaces.
export function cabinExteriorPart(name) {
    const part = name.replaceAll("_"," ");
    return /^(Wing|Upper wing|Lower wing|Blended winglet|Raked tip|Flap track|Engine |Contra propeller|Propeller|Spinner|Canard|Navigation lens)/i.test(part)
        && !/heated section|remaining skin/.test(part);
}

// Only the window view substitutes the interior for the exterior skin. Keep
// the actual wings, engines, struts and propellers in their model positions.
// Restoration must also preserve hidden IR parts and the designer's light state.
export function showCabinExterior(root, cabin) {
    const hidden = [];
    const hide = part => {
        if (!part.visible) return;
        if (part.name === "Overall scale") return part.children.forEach(hide);
        if (cabinExteriorPart(part.name)) return;
        hidden.push(part);
        part.visible=false;
    };
    root.children.forEach(hide);
    // Seen from behind, the cooling intakes are occluded by the cowling.
    const blades=[];
    root.traverse(part => {
        if (part.name === "Cooling inlet") hide(part);
        if (cabin?.blur.length && part.visible && part.name === "Propeller blade") blades.push(part);
    });
    if (cabin) cabin.setSpinning = spinning=>{
        for (const blade of blades) blade.visible=!spinning;
        for (const disc of cabin.blur) disc.visible=spinning;
    };
    return () => {
        for (const part of hidden) part.visible=true;
        cabin?.setSpinning(false);
    };
}

// A repeatable, window-local layer, independent of the photograph or sky
// outside. Transparent at full cleanliness. Dust and wipe marks move with
// the pane when the camera pans. No DOM or external texture dependency.
function windowFilm() {
    const n=256, pixels=new Uint8Array(n*n*4);
    let seed=12345;
    const random = () => ((seed=Math.imul(1664525,seed)+1013904223>>>0) / 4294967296);
    for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
        const i=(y*n+x)*4, r=Math.hypot(x+n*.46,y+n*.23);
        const streak = Math.max(0,Math.cos(r*.13)*Math.cos(r*.024));
        const edge = Math.pow(Math.max(Math.abs(x/n-.5),Math.abs(y/n-.5))*2,7);
        pixels.set([222,219,204,14+random()*12+streak*34+edge*75],i);
    }
    for (let i=0;i<2100;i++) {
        const x=Math.floor(random()*n), y=Math.floor(random()*n), radius=.5+Math.pow(random(),8)*2.7;
        const c=random()<.52?78:242;
        for (let u=-3;u<=3;u++) for (let v=-3;v<=3;v++) {
            if (x+u<0 || x+u>=n || y+v<0 || y+v>=n) continue;
            const d=Math.hypot(u,v)/radius;
            if (d<1) pixels.set([c,c,c*.91,45+118*(1-d)],((y+v)*n+x+u)*4);
        }
    }
    const texture = new DataTexture(pixels,n,n,RGBAFormat);
    texture.colorSpace=SRGBColorSpace;
    texture.magFilter=LinearFilter; texture.minFilter=LinearMipMapLinearFilter;
    texture.generateMipmaps=true; texture.needsUpdate=true;
    return texture;
}

// Flat panels use one vertex-colored batch. Each window is a true opening
// surrounded by two concentric rings, with a separate layer just for the film.
export function createAircraftCabin(layout,mode,cleanliness=95) {
    return withSRGBInputs(()=>buildCabin(layout,mode,cleanliness));
}

function buildCabin(layout,mode,cleanliness) {
    const root = new Group();
    root.name = "Aircraft interior";
    root.scale.setScalar(layout.scale);
    const pos=[], colors=[], glass=[], uv=[];
    const tone = new Color();
    function quad(color,a,b,c,d) {
        tone.set(color);
        for (const point of [a,b,c,a,c,d]) {
            pos.push(...point);
            colors.push(tone.r,tone.g,tone.b);
        }
    }
    function box(color,x,y,z,w,h,d) {
        const q=(a,b,c)=>[x+a*w/2,y+b*h/2,z+c*d/2];
        for (const s of [-1,1]) {
            quad(color,q(s,-1,-1),q(s,1,-1),q(s,1,1),q(s,-1,1));
            quad(color,q(-1,s,-1),q(1,s,-1),q(1,s,1),q(-1,s,1));
            quad(color,q(-1,-1,s),q(-1,1,s),q(1,1,s),q(1,-1,s));
        }
    }
    function windowPanel(at, w, h, paneW, paneH, exponent, cockpit=false) {
        const count=40, trim=cockpit ? "#39434b" : "#e3e3dc";
        const frameX=Math.min(1.16,w/paneW*.997), frameY=Math.min(1.12,h/paneH*.997);
        const ring=i=>{
            // Closing both rings with the exact same vertices prevents a
            // fine slit where the fractional corner exponent magnifies sin(2π).
            const t=(i%count)*2*Math.PI/count;
            const u=i%count===count/4 || i%count===count*3/4 ? 0 : Math.cos(t);
            const v=i%(count/2)===0 ? 0 : Math.sin(t), edge=Math.max(Math.abs(u),Math.abs(v));
            const curve=a=>Math.sign(a)*Math.abs(a)**exponent;
            const a=curve(u), b=curve(v), x=paneW*a/2, y=paneH*b/2;
            return [at(w*u/(2*edge),h*v/(2*edge)),at(x*frameX,y*frameY),at(x*1.036,y*1.028),at(x,y),[a*.5+.5,b*.5+.5]];
        };
        let last=ring(0);
        for (let i=1;i<=count;i++) {
            const next=ring(i);
            quad(trim,last[0],last[1],next[1],next[0]);
            quad(cockpit?"#26323b":"#a4aab0",last[1],last[2],next[2],next[1]);
            quad("#303b46",last[2],last[3],next[3],next[2]);
            glass.push(...at(0,0),...last[3],...next[3]);
            uv.push(.5,.5,...last[4],...next[4]);
            last=next;
        }
    }
    const {side,eyeY,h,windows,spacing,width,height,light,pilots} = layout;
    if (mode==="passenger") {
        const front=windows[0]+spacing/2, aft=windows.at(-1)-spacing/2, z=(front+aft)/2;
        const floor=eyeY-Math.min(layout.classic ? 1.05 : 1.18,h*1.04);
        const ceiling=eyeY+Math.min(layout.classic ? 1.15 : 1.02,h*.72);
        const band=Math.min(height*1.34,(ceiling-eyeY)*1.96,(eyeY-floor)*1.96);
        const high=eyeY+band/2, low=eyeY-band/2;
        const exponent=layout.windowShape==="square"?.16:layout.windowShape==="round"?1:.55;
        for (const sign of [-1,1]) {
            const wall=side*sign;
            for (const center of windows)
                windowPanel((u,v)=>[wall,eyeY+v,center+u],spacing,band,width,Math.min(height,band*.86),exponent);
            const stripe=(a,b,c,d,color)=>quad(color,[a,b,front],[a,b,aft],[c,d,aft],[c,d,front]);
            stripe(wall,low,wall,floor,"#b9bfc2");
            stripe(wall,high,wall*.76,ceiling,"#cfd1d0");
            if (!light) {
                box("#afb5b8",wall*.72,ceiling-.14,z,side*.42,.24,front-aft);
                box("#efebdd",wall*.66,ceiling-.273,z,side*.26,.025,front-aft);
                box("#8c9599",wall*.51,ceiling-.104,z,.022,.065,front-aft);
            }
        }
        box("#4b5054",0,floor-.014,z,side*2,.028,front-aft);
        box("#deded8",0,ceiling+.012,z,side*2,.024,front-aft);
        for (const end of [front,aft]) box("#caced0",0,(floor+ceiling)/2,end,2*side,ceiling-floor,.012);
        // Backs and headrests give aisle seats a useful sense of parallax.
        const seatWidth=Math.min(.43,side*.81), seatBack=Math.min(.29,layout.pitch*.37);
        const base=floor+(eyeY-floor)*.32;
        for (const seat of layout.seats) {
            const {x,y}=seat, back=seat.z-seatBack;
            box("#344657",x,(base+y)*.5,back,seatWidth,y-base,.075);
            box("#455c70",x,y-.015,back,seatWidth*.82,.212,.10);
            box("#b6bfc2",x,y-.28,back-.042,seatWidth*.78,.19,.012);
            box("#44566a",x,base,seat.z,seatWidth,.085,seatBack*2);
        }
    } else {
        const {y,z} = pilots[0], room = Math.min(1.45,side), span=Math.max(room,Math.abs(pilots[0].x)*1.6);
        const reach=Math.min(1.25,Math.max(.46,side*.92));
        const high=y+Math.min(.52,h*.46), low=y-Math.min(.37,h*.32);
        const panelHeight=high-low, mid=(high+low)/2;
        const front=z+reach, rear=z-reach*.85;
        const taper = (v)=>front-.34*(v+panelHeight/2);
        const single = light || pilots.length===1;
        for (const sign of [-1,1]) {
            // Windshield and side panes meet along a sloping post.
            const half=span*sign;
            if (!single || sign===1) {
                const frontWidth=single ? span*2 : span;
                const centerX=single ? 0 : span*.5*sign;
                windowPanel((u,v)=>[centerX+u,mid+v,taper(v)],frontWidth,panelHeight,
                    frontWidth*(light ? .91 : .86),panelHeight*.84,light ? .27 : .14,true);
            }
            windowPanel((u,v)=>[half,mid+v,rear+(taper(v)-rear)*(.5+u/2)],2,panelHeight,1.64,panelHeight*.78,.22,true);
            // The side panels close against the windscreen. Keep their common edge free of coplanar overlays.
            box("#37434c",half,low-.5,z,.06,1,reach*2);
        }
        box("#323c44",0,high+.05,z,span*2,.10,reach*2);
        box("#333942",0,low-.6,rear,span*2,2.5,.05);
        box("#252e38",0,low-1,z,span*2,.05,reach*2);
        const panel=front-reach*(light ? .14 : .29);
        box("#252e34",0,low-.32,(panel+front)/2,span*2,.65,front-panel);
        box("#141e27",0,low+.005,panel,span*1.88,.026,reach*.10);
        // Instrument faces are scenery. Keep the horizon and tapes unlabelled
        // to distinguish them from live measurements in the view overlays.
        const dash=(x,y,w,height,color,layer=0) => {
            const z=panel-.006-.002*layer;
            quad(color,[x-w/2,y-height/2,z],[x+w/2,y-height/2,z],
                [x+w/2,y+height/2,z],[x-w/2,y+height/2,z]);
        };
        const dial=(x,y,r,color,layer) => {
            const z=panel-.006-.002*layer;
            const point=a=>[x+Math.cos(a)*r,y+Math.sin(a)*r,z];
            for(let i=0;i<16;i+=2) {
                const theta=Math.PI/8;
                quad(color,[x,y,z],point(i*theta),point((i+1)*theta),point((i+2)*theta));
            }
        };
        const pitch = light ? span*.61 : span*.35;
        const rows = light ? 1 : 2;
        const unit = Math.min(.105,pitch*.37);
        for (let i=-rows;i<=rows;i++) {
            const x=i*pitch, y=low-unit*1.24-.023;
            dash(x,y,pitch*.945,unit*2.23,"#131c24");
            if (!i) {
                for (const j of [-1,1]) {
                    dial(x+j*unit*.6,y+unit*.44,unit*.46,"#555d63",1);
                    dial(x+j*unit*.6,y+unit*.44,unit*.39,"#0b1319",2);
                    for (let n=0;n<12;n++) {
                        const t=n*Math.PI/6;
                        dash(x+unit*(j*.6+.31*Math.cos(t)),y+unit*(.44+.31*Math.sin(t)),.007,.007,"#ddd9c7",3);
                    }
                    dash(x+j*unit*.6,y+unit*.54,.006,.052,"#eeeeea",4);
                }
                for(let j=-2;j<=2;j++) dash(x+j*unit*.39,y-unit*.36,unit*.25,unit*.36,j ? "#50636a" : "#ad7449",1);
                continue;
            }
            dash(x,y,pitch*.782,unit*1.81,"#070e17",1);
            const horizon = light || Math.abs(i)===1;
            if (horizon) {
                for (const dir of [-1,1]) {
                    dash(x,y+unit*.366*dir,unit*1.43,unit*.734,dir>0?"#396c94":"#845536",2);
                    dash(x+unit*.867*dir,y,unit*.22,unit*1.435,"#586a73",2);
                }
                for(let k=-2;k<=2;k++) {
                    dash(x,y+k*unit*.18,unit*(k===0 ? 1.41 : Math.abs(k)*.22),.004,"#d2e1df",3);
                    for (const dir of [-1,1]) dash(x+unit*.833*dir,y+k*unit*.246,.011,.004,"#bbd9db",3);
                }
                for (const dir of [-1,1]) dash(x+dir*unit*.34,y+.002,unit*.34,.008,"#f6bc6d",4);
            } else {
                for (let k=0;k<23;k++) {
                    const t=k*Math.PI/22;
                    dash(x+unit*.85*Math.cos(t),y+unit*(.96*Math.sin(t)-.4),.009,.009,"#accdd7",2);
                }
                dash(x,y,unit*.031,unit*1.31,"#78b5aa",3);
                dash(x,y+unit*.38,unit*.17,.007,"#cc7eab",4);
            }
            for (const d of [-1,1]) {
                for (let k=-3;k<=3;k++) dash(x+d*pitch*.43,y+k*unit*.24,pitch*.041,.012,"#5e6c75",2);
                dial(x+d*pitch*.426,y-unit*.947,.011,"#91a1a9",3);
            }
        }
        if (layout.noseProp) {
            // A gently crowned cowling in front of the windshield. The end
            // station is just aft of the spinning hub.
            const end=layout.noseProp.z-.025, endY=Math.min(y-.07,h*.24);
            const station=(u,v)=>[v*span*(1-u*.33),low+(endY-low)*u-.07*v*v,front+(end-front)*u];
            for (let i=0;i<12;i++) {
                const a=i/6-1,b=(i+1)/6-1;
                const color=tone.set(layout.bodyColor).multiplyScalar(.94-.21*Math.abs((a+b)/2));
                quad(color,station(0,a),station(0,b),station(1,b),station(1,a));
            }
        } else {
            const nose = Math.max(.1,layout.length/2-front);
            quad(layout.bodyColor,[-span,low,front],[span,low,front],[span*.32,low-nose*.18,front+nose],[-span*.32,low-nose*.18,front+nose]);
        }
    }
    const frameGeometry=new BufferGeometry();
    frameGeometry.setAttribute("position",new Float32BufferAttribute(pos,3));
    frameGeometry.setAttribute("color",new Float32BufferAttribute(colors,3));
    const frame=new Mesh(frameGeometry,new MeshBasicMaterial({side:DoubleSide,vertexColors:true}));
    frame.name="Cabin panels";
    const panes=new BufferGeometry();
    panes.setAttribute("position",new Float32BufferAttribute(glass,3));
    panes.setAttribute("uv",new Float32BufferAttribute(uv,2));
    const film=new Mesh(panes,new MeshBasicMaterial({side:DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true}));
    film.name="Window film";
    root.add(frame,film);
    const blur=[];
    if (layout.noseProp && mode==="cockpit") {
        const {radius,z,y}=layout.noseProp;
        for (const [a,b,opacity] of [[.14,.32,.11],[.32,.63,.075],[.63,.97,.045],[.97,1,.064]]) {
            const disc=new Mesh(new RingGeometry(radius*a,radius*b,96),new MeshBasicMaterial({
                color:"#38404a",opacity,transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true,
            }));
            disc.name="Propeller sweep";
            disc.position.set(0,y,z);
            disc.visible=false;
            root.add(disc); blur.push(disc);
        }
    }
    function setCleanliness(value) {
        film.visible = value<100;
        if (film.visible && !film.material.map) {
            film.material.map=windowFilm();
            film.material.needsUpdate=true;
        }
        film.material.opacity=1-Math.max(0,Math.min(100,value))/100;
    }
    setCleanliness(cleanliness);
    return {root,setCleanliness,blur,dispose() {
        root.removeFromParent();
        film.material.map?.dispose();
        for (const mesh of [frame,film,...blur]) {mesh.geometry.dispose();mesh.material.dispose();}
    }};
}
