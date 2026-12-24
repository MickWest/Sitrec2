import {
    BoxGeometry,
    DoubleSide,
    MeshBasicMaterial,
    Mesh,
    BackSide,
    Data3DTexture,
    DataTexture,
    RedFormat,
    RGFormat,
    FloatType,
    LinearFilter,
    Group,
    Vector3,
    Matrix4,
    ShaderMaterial,
    BufferGeometry,
    Float32BufferAttribute,
    Line,
    LineBasicMaterial,
    Points,
    PointsMaterial,
} from "three";
import { excludeFromTerrestrialRefraction } from "../atmosphere/terrestrialRefraction";
import { MAIN } from "../LayerMasks";
import { cloudTone, cloudToneGL } from "./CloudTone";
import { limits } from "./Flight";

// The main camera uses normal controls outside the optional flyout. All objects in this group are
// in Earth coordinates. Draw the same moving voxel field used by the Look pass
// inside a box, rejecting pixels outside the cloud or behind the globe.
export function createWorld({ scene, view, origin, vector, bankVector, D, M, Globals, p, paletteGL, sampleTagGL }) {
    const root = new Group();
    root.name = "Gimbal Lab";
    // The lab computes both the cloud curvature and the bending of the
    // guides. Applying the scene's extra vertex lift would separate them.
    excludeFromTerrestrialRefraction(root);
    scene.add(root);
    const angle = (184.2 * Math.PI) / 180,
        cos = Math.cos(angle),
        sin = Math.sin(angle);
    const fromBank = ([x, y, z]) => [cos * x + sin * y, -sin * x + cos * y, z];
    const start = origin.clone().add(vector([0, 0, -7620]));
    const basis = new Matrix4().makeBasis(
        ...[
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ].map((v) => vector(fromBank(v))),
    );
    // Use the principal radii of the selected globe at the track origin.
    const a = Globals.equatorRadius,
        b = Globals.polarRadius,
        e2 = 1 - (b * b) / (a * a);
    const h = 1 - e2 * Math.sin(D.lat * M.rad) ** 2;
    const east = a / Math.sqrt(h),
        north = (east * (1 - e2)) / h;
    const sag = (x, y) => {
        const u = (x * x) / east + (y * y) / north;
        return u * (0.5 + u / (8 * north));
    };
    function at(v) {
        const [x, y, alt] = fromBank(v);
        return start.clone().add(vector([x, y, alt - sag(x, y)]));
    }
    function add(obj, name) {
        obj.name = name;
        obj.layers.set(MAIN);
        root.add(obj);
        return obj;
    }
    const data = new Data3DTexture(D.density, 1024, 80, 760);
    data.format = RedFormat;
    data.type = FloatType;
    data.minFilter = data.magFilter = LinearFilter;
    data.needsUpdate = true;
    let labels = new Data3DTexture(new Uint8Array(2), 1, 1, 1);
    labels.format = RGFormat;
    labels.needsUpdate = true;
    const flags = new DataTexture(new Uint8Array(512), 512, 1, RedFormat);
    flags.needsUpdate = true;
    const uniform = {
        mass: data,
        tagMap: labels,
        regionMode: -1,
        visibleIDs: flags,
        drift: [0, 0],
        cuts: [192, 290.15],
        curve: [east * 0.001, north * 0.001],
        bearing: [cos, sin],
        boost: 90,
        tone: [0, 0],
        leave: 1,
        thickness: 1,
        offset: 0,
        showDepth: false,
    };
    const uniforms = Object.fromEntries(Object.entries(uniform).map(([k, value]) => [k, { value }]));
    const material = new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: BackSide,
        uniforms,
        vertexShader: `
            varying vec3 front;
            varying vec3 eye;
            void main(){
                front=position*.001;
                eye=inverse(modelViewMatrix)[3].xyz*.001;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
        fragmentShader: `
            #include <logdepthbuf_pars_fragment>
            uniform mat4 modelViewMatrix;
            uniform highp sampler3D mass;
            uniform highp sampler2D visibleIDs;
            uniform vec2 curve,bearing,drift,cuts,tone;
            uniform float leave;
            ${cloudToneGL}
            uniform float offset,thickness,boost;
            uniform bool showDepth;
            varying vec3 front;
            varying vec3 eye;
            ${paletteGL}
            ${sampleTagGL}
            void main(){
                vec3 ray=normalize(front-eye);
                vec3 o=eye+vec3(0.,241.,-3.);
                vec3 a=(vec3(-10.23,cuts.x,-14.)-o)/(ray+1.e-10);
                vec3 b=(vec3(10.23,cuts.y,8.)-o)/(ray+1.e-10);
                vec3 lo=min(a,b),hi=max(a,b);
                float t0=max(0.,max(lo.x,max(lo.y,lo.z))),t1=min(hi.x,min(hi.y,hi.z));
                if(t0>=t1)discard;
                bool thermal=regionMode<0&&!showDepth;
                float dt=max((t1-t0)/760.,min(.13/max(.0001,abs(ray.y)),.014/max(.0001,abs(ray.z+ray.y*.032))));
                float first=t0+.5*dt;
                // At the Look camera use the same slice centers as the Look pass.
                if(leave<.001 && ray.y>.99){
                    dt=.13/ray.y;
                    float start=(191.740-o.y)/ray.y;
                    first=start+ceil((t0-start)/dt-.001)*dt;
                }
                float trans=1.,alpha=0.,depth=0.,tau=0.;
                // At the eye choose the same dominant contiguous cloud as the
                // Look shader. As the rays separate, resolve their distinct depths.
                float tagView=regionMode>=0?1.-smoothstep(.001,.075,leave):0.;
                float section=0.,best=0.;
                int dominant=0, previous=0;
                vec3 light=vec3(0.);
                for(int i=0;i<761;i++){
                    float t=first+float(i)*dt;
                    if(t>t1+.0001||(!thermal&&tagView==0.&&alpha>.995))break;
                    vec3 p=o+t*ray;
                    vec2 r=p.xy+drift;
                    vec2 en=vec2(dot(r,bearing),dot(r,vec2(-bearing.y,bearing.x)));
                    float u=dot(en,en/curve);
                    float z=.945+(p.z+u*(.5+u/(8.*curve.y))-.945-offset)/thickness;
                    vec3 st=vec3((p.x+10.23)/.020,(z-.420)/.014,(p.y-191.740)/.130);
                    if(st.y<0.||st.y>=79.||st.x<0.||st.x>=1023.)continue;
                    float q=textureLod(mass,(st+.5)/vec3(1024.,80.,760.),0.).r;
                    if(tagView>0.){
                        int id=tagAt(st);
                        section=(previous==id?section:0.)+q;
                        previous=id;
                        if(id>0&&section>best){best=section;dominant=id;}
                    }
                    if(q<=0.)continue;
                    if(thermal){
                        float massStep=q*dt/.130;
                        tau+=massStep;
                        depth+=t*massStep;
                        continue;
                    }
                    int tag=regionMode>=0?tagAt(st):0;
                    if(regionMode>0&&regionMode!=tag)continue;
                    tau+=q*dt/.130;
                    float absorb=1.-exp(-q*dt/.130*boost);
                    if(regionMode==0&&texelFetch(visibleIDs,ivec2(tag>>3,0),0).r<.5){
                        float old=trans;
                        trans*=1.-absorb;
                        absorb=.1*old*absorb/(.9+.1*old);
                    }
                    vec3 color=regionMode>=0?tagTint(tag):
                        mix(vec3(1.,.60,.24),vec3(.12,.8,1.),smoothstep(217.,263.,p.y));
                    float weight=(1.-alpha)*absorb;
                    light+=sRGBTransferEOTF(vec4(color,1.)).rgb*(.58+.42*smoothstep(.6,1.2,z))*weight;
                    alpha+=weight;
                    depth+=weight*t;
                }
                if(thermal){
                    // Inspection opacity only controls coverage over the map.
                    // A steep view has a shorter column through the bank.
                    // Scale that column for legibility without whitening it.
                    float slope=abs(ray.z+.032*ray.y);
                    float slant=1.+(tone.y>0.?100.:19.)*smoothstep(.0,.06,leave)*slope;
                    float gray=cloudGray(tone,cloudSignal(tau*slant));
                    alpha=mix(1.,1.-exp(-tau*boost*mix(1.,4.,leave)),smoothstep(0.,.32,leave));
                    // World is composited in linear light, unlike the Look canvas.
                    // Dither the dark end of the 8-bit linear render target.
                    float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
                    light=(sRGBTransferEOTF(vec4(vec3(gray),1.)).rgb+noise/255.)*alpha;
                    depth=(tau>0.?depth/tau:t0)*alpha;
                }else if(tagView>0.){
                    int id=regionMode>0?regionMode:dominant;
                    float strength=1.-exp(-cloudSignal(tau)*1.33);
                    if(regionMode==0&&texelFetch(visibleIDs,ivec2(id>>3,0),0).r<.5)strength*=.1;
                    vec3 rgb=mix(vec3(.022,.047,.082),tagTint(id),strength);
                    float distanceToBank=alpha>0.?depth/alpha:t0;
                    light=mix(light,sRGBTransferEOTF(vec4(rgb,1.)).rgb,tagView);
                    alpha=mix(alpha,1.,tagView);
                    depth=distanceToBank*alpha;
                }
                if(alpha<.002)discard;
                gl_FragColor=vec4(light/alpha,alpha);
                #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
                    float z=-((modelViewMatrix * vec4(1000.*(eye+ray*depth/alpha),1.)).z);
                    gl_FragDepth=log2(1.+max(0.,z))*logDepthBufFC*.5;
                #endif
            }`,
    });
    const field = add(new Mesh(new BoxGeometry(20460, 98400, 22000), material), "Gimbal cloud volume");
    field.quaternion.setFromRotationMatrix(basis);
    const jet = 0x00edff,
        target = 0xff56ad,
        gold = 0xffbb30;
    function stroke(name, color, count, dot = false) {
        const geo = new BufferGeometry();
        geo.setAttribute("position", new Float32BufferAttribute(new Float32Array(3 * count), 3));
        const opts = { color, depthTest: false, depthWrite: false, transparent: true };
        const obj = add(
            dot
                ? new Points(geo, new PointsMaterial({ ...opts, size: 9, sizeAttenuation: false }))
                : new Line(geo, new LineBasicMaterial(opts)),
            name,
        );
        obj.renderOrder = dot ? 403 : 402;
        obj.frustumCulled = false;
        const write = (points) => {
            const pos = geo.getAttribute("position");
            points.forEach((v, k) => pos.setXYZ(k, v.x, v.y, v.z));
            pos.needsUpdate = true;
        };
        write.object = obj;
        return write;
    }
    const platformPath = stroke("Platform path", jet, D.frame.length),
        targetPath = stroke("Target path", target, D.frame.length);
    const platformPoint = stroke("Platform", jet, 1, true),
        targetPoint = stroke("Target", target, 1, true);
    const probePath = stroke("Selected pixel", 0xffffff, 61);
    const probePoint = stroke("Dominant cloud", 0xffffff, 1, true);
    const guideObjects = [platformPath, targetPath, platformPoint, targetPoint];
    let tour = null,
        route = null;
    const labelsUI = ["Platform", "Target", "Cloud bank"].map((title, k) => {
        const div = document.createElement("div");
        div.textContent = title;
        div.style.cssText =
            "position:absolute;display:none;pointer-events:none;z-index:5;background:#051221cb;border-radius:4px;padding:3px 6px;font:600 12px system-ui;color:" +
            ["#63f5ff", "#ff94cb", "#ffdc95"][k];
        view.div.append(div);
        return div;
    });
    function labelPositions() {
        const positions = [jetPath[current], objectPath[current], center];
        view.camera.updateMatrixWorld();
        let last = -1;
        labelsUI.forEach((el, index) => {
            const v = positions[index].clone().project(view.camera);
            const x = (v.x + 1) / 2,
                y = (1 - v.y) / 2;
            const display =
                root.visible &&
                (!tour || route?.reveal > 0.5) &&
                x > 0 &&
                x < 0.88 &&
                y > 0 &&
                y < 0.97 &&
                v.z <= 1 &&
                v.z >= -1 &&
                Math.abs(y - last) > 0.05;
            el.style.display = display ? "block" : "none";
            if (display) {
                last = y;
                el.style.left =
                    "calc(" +
                    x * 100 +
                    "% + " +
                    (index === 2 ? 35 : tour && index === 0 ? Math.max(28, view.div.clientWidth * 0.062) : 11) +
                    "px)";
                el.style.top = "calc(" + y * 100 + "% - 11px)";
            }
        });
    }
    let current = 0;
    const rays = Array.from({ length: 4 }, () => stroke("Look frustum", gold, 61));
    const gates = [192000, 235000, 290150].map(() => stroke("Look section", gold, 5));
    const guides = [...guideObjects, ...rays, ...gates].map((g) => g.object);
    // A translucent surface between two frustum edges preserves the
    // 0.35 degree opening even in the wide shot.
    const strip = new BufferGeometry();
    const edge = new Float32BufferAttribute(new Float32Array(61 * 6), 3);
    strip.setAttribute("position", edge);
    const indices = [];
    for (let k = 0; k < 120; k += 2) indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    strip.setIndex(indices);
    const ribbon = add(
        new Mesh(
            strip,
            new MeshBasicMaterial({
                color: gold,
                depthTest: false,
                depthWrite: false,
                side: DoubleSide,
                transparent: true,
                opacity: 0.16,
            }),
        ),
        "Field width",
    );
    ribbon.frustumCulled = false;
    ribbon.renderOrder = 401;
    ribbon.visible = false;
    function endTour() {
        if (!tour) return;
        ribbon.visible = false;
        tour.dispose();
        tour = null;
        route = null;
        guides.forEach((o) => {
            o.visible = true;
            o.material.opacity = 1;
        });
        uniforms.leave.value = 1;
        uniforms.curve.value = [east * 0.001, north * 0.001];
        uniforms.boost.value = p.inspectOpacity;
    }
    let cachedFlight,
        jetPath,
        objectPath,
        loadedLabels = false,
        center;
    function update({ i, q, flight, regions, visible, pin, pixel, winner }) {
        current = i;
        if (!root.visible) return;
        if (flight !== cachedFlight) {
            jetPath = flight.map((state) => at(bankVector([state.e, state.n, p.alt * 0.3048])));
            objectPath = D.paths[p.path].map((v) => {
                const [x, y, z] = M.rechart(v, 6371000, p.targetUp);
                return at(bankVector([x, y, Math.hypot(x, y, z + 6371000 + 7620) - 6371000]));
            });
            platformPath(jetPath);
            targetPath(objectPath);
            cachedFlight = flight;
        }
        platformPoint([jetPath[i]]);
        targetPoint([objectPath[i]]);
        const distance = -p.cloud * (1852 / 3600) * D.frame[i][0];
        const drift = bankVector([
            distance * Math.sin(p.cloudFrom * M.rad),
            distance * Math.cos(p.cloudFrom * M.rad),
            0,
        ]);
        const cloudAt = ([x, y, z]) => at([x + drift[0], y + drift[1], z]);
        field.position.copy(start).add(vector(fromBank([drift[0], 241000 + drift[1], -3000])));
        uniforms.drift.value = [drift[0] * 0.001, drift[1] * 0.001];
        uniforms.cuts.value = limits(p).map((n) => n * 0.001);
        uniforms.offset.value = (p.layer - 3100) * 0.0003048;
        uniforms.thickness.value = p.thickness;
        uniforms.boost.value = p.inspectOpacity;
        uniforms.tone.value = cloudTone(D.frame[i], p.contrast);
        uniforms.showDepth.value = p.part === "color";
        if (regions && !loadedLabels) {
            labels.dispose();
            labels = new Data3DTexture(regions.bytes, 256, 20, 760);
            labels.format = RGFormat;
            labels.needsUpdate = true;
            uniforms.tagMap.value = labels;
            loadedLabels = true;
        }
        uniforms.regionMode.value = visible ? pin || 0 : -1;
        if (visible) {
            flags.image.data.set(visible);
            flags.needsUpdate = true;
        }
        const [right, down, dir] = q.cloudAxes.map(bankVector);
        const o = bankVector(q.cp),
            radius = M.radius(p, true);
        // Put the optical rays back onto the real globe at their modeled
        // heights. The resulting lines bend when refraction is enabled.
        function onRay(ray, y) {
            const [x, , z] = M.plus(o, ray, (y - o[1]) / ray[1]);
            return cloudAt([x, y, Math.hypot(x, y, z + radius + 7620) - radius]);
        }
        center = onRay(dir, 235000);
        const plot = (ray) =>
            Array.from({ length: 61 }, (_, k) => (k ? onRay(ray, o[1] + ((290150 - o[1]) * k) / 60) : jetPath[i]));
        if (pixel) probePath(plot(pixel));
        probePath.object.visible = !!pixel;
        probePoint.object.visible = !!winner;
        if (winner) probePoint([cloudAt([winner.x * 1000, winner.y * 1000, winner.z * 1000])]);
        if (tour) {
            route = tour.position({
                section: center,
                sectionDistance: (235000 - o[1]) / dir[1],
                i,
                jet: jetPath[i],
                flight,
                bank: cloudAt([-2800, 235000, p.layer * 0.3048]),
                markers: guides,
                jetPath,
                targetPath: objectPath,
            });
            for (const obj of guides) obj.material.opacity = route.reveal;
            platformPoint.object.visible = false;
            probePath.object.visible = false;
            probePoint.object.visible = false;
            // Leave the effective-radius optical view for the physical globe
            // as the inspection camera separates from the observer.
            uniforms.curve.value = [east, north].map((r) => (radius + (r - radius) * route.leave) * 0.001);
            uniforms.leave.value = route.leave;
            uniforms.boost.value = 3 + (p.inspectOpacity - 3) * route.leave;
        }
        labelPositions();
        if (tour && (route.close > 0.45 || route.bankView < 0.9)) labelsUI[2].style.display = "none";
        const corners = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
        ].map(([u, v]) => M.plus(M.plus(dir, right, (u * 214) / q.focal), down, (v * 214) / q.focal));
        // Interpolate the corner rays and the section guides together
        // while the camera leaves the optical view.
        function guide(ray, y) {
            const point = onRay(ray, y);
            if (!tour || route.leave === 1) return point;
            const sight = jetPath[i].clone().addScaledVector(vector(fromBank(ray)), (y - o[1]) / ray[1]);
            return sight.lerp(point, route.leave);
        }
        corners.forEach((ray, j) =>
            rays[j](
                Array.from({ length: 61 }, (_, k) => (k ? guide(ray, o[1] + ((290150 - o[1]) * k) / 60) : jetPath[i])),
            ),
        );
        if (tour) {
            ribbon.visible = route.reveal > 0.1;
            ribbon.material.opacity = route.reveal * (0.035 + 0.1 * route.wide * (1 - route.close));
            gates[1].object.visible = route.section > 0;
            gates[1].object.material.opacity = route.section;
            for (let k = 0; k < 61; k++)
                for (let j = 0; j < 2; j++) edge.copyAt(k * 2 + j, rays[j].object.geometry.attributes.position, k);
            edge.needsUpdate = true;
        }
        [192000, 235000, 290150].forEach((y, j) => gates[j]([...corners, corners[0]].map((ray) => guide(ray, y))));
    }
    function aim(preset, i) {
        const cam = view.camera;
        const regional = preset === "region";
        const focus = regional
            ? at(bankVector([-150000, -103000, 0]))
            : preset === "jet"
              ? jetPath[i]
              : preset === "cloud"
                ? center
                : at([0, 145000, 0]);
        const size = regional ? 870000 : preset === "jet" ? 10000 : preset === "cloud" ? 40000 : 340000;
        const distance = size / (2 * Math.tan((cam.fov * Math.PI) / 360));
        const out = new Vector3(0.1, -0.26, 1).normalize().multiplyScalar(distance);
        cam.position.copy(focus).add(vector(fromBank(out.toArray())));
        cam.up.copy(vector([0, 1, 0]));
        cam.lookAt(focus);
        cam.updateMatrixWorld();
        view.controls?.target?.copy(focus);
    }
    return {
        root,
        startTour(controller) {
            endTour();
            tour = controller;
        },
        endTour,
        get tour() {
            return tour;
        },
        get route() {
            return route;
        },
        get labels() {
            return labelsUI;
        },
        update,
        aim,
        show(on) {
            root.visible = on;
            if (!on) labelsUI.forEach((el) => (el.style.display = "none"));
        },
        dispose() {
            endTour();
            labelsUI.forEach((el) => el.remove());
            root.removeFromParent();
            root.traverse((o) => {
                o.geometry?.dispose();
                o.material?.dispose();
            });
            data.dispose();
            labels.dispose();
            flags.dispose();
        },
    };
}
