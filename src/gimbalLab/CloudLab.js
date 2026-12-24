import { cloudTone, cloudToneGL } from "./CloudTone";
import { trajectoryModel, limits, targetSpeed } from "./Flight";

// The camera and the two displays share the same frame, geometry and density.
// Keep all view overrides scoped to a single lab session.
export async function startLab({
    S,
    nodes,
    views,
    par,
    Globals,
    GlobalScene,
    DragDropHandler,
    sitrecAPI,
    BufferGeometry,
    Float32BufferAttribute,
    Points,
    ShaderMaterial,
    AdditiveBlending,
    loadIDs,
    progress,
    generation,
    clip,
    scene: D,
}) {
    let disposed = false;
    const savedFrame = clip ? 600 : Math.round(par.frame);
    function checkScene() {
        if (generation !== Globals.loadGeneration) throw Error("Sitch changed while loading Gimbal Lab");
    }
    const wait = async (ms) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        checkScene();
    };
    async function until(test, id) {
        for (let i = 0; i < 250; i++) {
            checkScene();
            if (test()) return;
            await wait(100);
        }
        throw Error("Missing " + id);
    }
    const node = (id) => nodes.get(id, false),
        get = (id) => views.get(id, false);
    const api = (id, args) => sitrecAPI.api[id].fn(args);
    const bankAngle = (184.2 * Math.PI) / 180,
        bankCos = Math.cos(bankAngle),
        bankSin = Math.sin(bankAngle);
    // Optional cloud inspection. Keep the data, decoding and WebGL label textures
    // outside the startup path, including when the lab starts in thermal mode.
    let regions = null,
        regionTask = null,
        regionPin = null,
        priorOrbit = null;
    function isTagged() {
        return !!regions && p.field === "bank" && p.part === "ids";
    }
    function bindTags(gl, program) {
        if (isTagged()) regions.bind(gl, program, regionPin?.id);
        else {
            gl.uniform1i(gl.getUniformLocation(program, "tagMap"), 2);
            gl.uniform1i(gl.getUniformLocation(program, "regionMode"), -1);
        }
    }
    function unbindTags(gl) {
        if (isTagged()) {
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_3D, null);
            gl.activeTexture(gl.TEXTURE2);
        }
    }
    const sampleTagGL = `
    uniform highp sampler3D tagMap;
    uniform int regionMode;
    int tagAt(vec3 voxel){
        vec2 bytes=textureLod(tagMap,(voxel+.5)/vec3(1024.,80.,760.),0.).rg;
        return int(round(bytes.x*255.))+int(round(bytes.y*255.))*256;
    }
`;
    const paletteGL = `
    vec3 tagTint(int index){
        const vec3 swatches[8]=vec3[8](vec3(255,218,38),vec3(83,237,120),vec3(82,199,255),vec3(255,118,48),
                                      vec3(184,151,255),vec3(251,108,169),vec3(50,230,208),vec3(102,138,255));
        return swatches[index&7]/255.;
    }
`;
    function volumeTexture(gl, light = false) {
        const tex = gl.createTexture();
        const oldFlip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL),
            oldPre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);

        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_3D, tex);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_BASE_LEVEL, 0);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAX_LEVEL, 0);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
        for (const k of [gl.TEXTURE_WRAP_R, gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
            gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
        let data = D.density;
        if (light) {
            // An oblique inspection light, integrated in physical height order.
            // Inspection contrast is deliberately stronger than the distant IR view.
            data = new Float32Array(1024 * 80 * 2);
            gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RG16F, 1024, 80, 760);
            // Cast toward the upper left by one cross-range step per height step.
            for (let j = 0; j < 760; j++) {
                for (let k = 79; k >= 0; k--)
                    for (let u = 0; u < 1024; u++) {
                        const i = k * 1024 + u,
                            q = D.density[j * 81920 + i];
                        const prev = k === 79 || u === 0 ? 1 : data[2 * (i + 1023) + 1];
                        data[2 * i] = q;
                        data[2 * i + 1] = prev * Math.exp(((-q * 24.41) / 130) * 155);
                    }
                gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, j, 1024, 80, 1, gl.RG, gl.FLOAT, data);
            }
        } else gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, 1024, 80, 760, 0, gl.RED, gl.FLOAT, data);
        gl.bindTexture(gl.TEXTURE_3D, null);
        gl.activeTexture(gl.TEXTURE0);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, oldFlip);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, oldPre);
        return tex;
    }
    function bankVector(v) {
        return [v[0] * bankCos - v[1] * bankSin, v[0] * bankSin + v[1] * bankCos, v[2]];
    }
    const native = ["Observer", "Level50", "Gentle31", "Speed32", "Straight30", "Near8"];
    function timing() {
        S.fps = 30000 / 1001;
        S.fpsOverride = S.fps;
        S.framesFromVideo = false;
        S.frames = D.frame.length;
        S.aFrame = 0;
        S.bFrame = S.frames - 1;
        node("dateTimeStart").changedFrames();
        api("setDateTime", { dateTime: D.start });
        node("dateTimeStart").setTimeZoneNameFromOffset(-5);
        node("dateTimeStart").timeZoneName = "EST UTC-5";
    }
    checkScene();
    if (!node("Track_Observer") && (get("video")?.videoData?.frames || node("Track_Level50") || S.name !== "custom"))
        throw Error("Start with an empty custom sitch.");
    if (node("Track_Observer") && (!node("Track_Level50") || S.frames !== 1031))
        throw Error("A different Observer track is already loaded.");
    par.paused = true;
    S.lat = D.lat;
    S.lon = D.lon;
    timing();
    for (const name of native) {
        const id = "Track_" + name;
        if (!node(id)) {
            progress("Loading " + name + "…");
            const file = name + ".kml";
            await DragDropHandler.uploadDroppedFile(new File([D.tracks[name]], file));
            await until(() => node(id) && node("cameraTrackSwitch") && node(id).p, id);
            checkScene();
        }
        node(id).smoothingMethodController?.setValue("none");
    }
    if (!get("video")?.videoData?.frames) {
        progress("Opening video…");
        const file = "Gimbal428.mp4";
        await DragDropHandler.uploadDroppedFile(
            new File([clip], file, { type: "video/mp4" }),
            {},
            { replaceVideo: true },
        );
        await until(() => get("video")?.videoData?.frames === D.frame.length, "Gimbal recording");
        checkScene();
        par.paused = true;
    }
    timing();
    const menu = (menu, path, value) => sitrecAPI._setMenuValue(menu, path, value);
    const settings = [
        ["target", "Target Track", "Level50"],
        ["cameraHeading", "Camera Heading", "To Target"],
        ["traverse", "Target Smooth Window", 0],
        ["cameraLocation", "Camera Smooth Window", 0],
        ["cameraFOV", "vFOV", 0.35],
        ...native.map((name) => ["objects", name + "/Visible", name === "Level50"]),
        ["objects", "Level50/radius", 8],
        ["objects", "Level50/Force Above Surface", false],
    ];
    checkScene();
    if (node("cameraTrackSwitch").choice !== "Observer") node("cameraTrackSwitch").selectOption("Observer");
    for (const v of settings) menu(...v);
    function mapView() {
        const start = node("Track_Observer").p(0),
            end = node("Track_Level50").p(0);
        const center = start.clone().lerp(end, 0.5);
        const camera = node("mainCamera").camera;
        const north = start.clone().set(0, 0, 1),
            up = center.clone().normalize();
        north.addScaledVector(up, -north.dot(up)).normalize();
        camera.position.copy(center).addScaledVector(up, 204000);
        camera.up.copy(north);
        camera.lookAt(center);
        camera.updateMatrixWorld();
        const ctrl = get("mainView").controls;
        ctrl?.target?.copy(center);
    }
    mapView();
    par.paused = true;
    api("setFrame", { frame: savedFrame });
    // Sitrec calls this pass from the Look View's render loop, including frame exports.
    // The first pass adds smooth densities in linear half-float. The second applies
    // the thermal display scale and a purely illustrative marker at the predicted point.
    function cloudRenderer(renderer, D, M) {
        const gl = renderer.getContext(),
            G = gl;
        if (!gl.getExtension("EXT_color_buffer_float")) throw Error("Float framebuffer unavailable");
        function program(vs, fs) {
            const p = gl.createProgram();
            for (const [kind, source] of [
                [gl.VERTEX_SHADER, vs],
                [gl.FRAGMENT_SHADER, fs],
            ]) {
                const s = gl.createShader(kind);
                gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + source);
                gl.compileShader(s);
                if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
                gl.attachShader(p, s);
                gl.deleteShader(s);
            }
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
            return p;
        }
        const clouds = program(
            `
        layout(location=0) in vec4 sphere;
        layout(location=1) in float weight;
        uniform vec3 origin,ex,ey,ez;
        uniform float focus;
        out vec2 local;flat out vec3 centerOverR;
        out float strength;
        void main(){
            vec3 d=sphere.xyz-origin;
            float depth=dot(d,ez);
            vec2 pos=vec2(dot(d,ex),-dot(d,ey));
            local=vec2((gl_VertexID&1)==0?-1.:1.,gl_VertexID<2?-1.:1.);
            centerOverR=vec3(pos,depth)/sphere.w;
            gl_Position=vec4((pos+local*sphere.w*1.01)*focus,0.,depth);
            strength=weight;
        }`,
            `
        in vec2 local;flat in vec3 centerOverR;in float strength;out vec4 color;
        void main(){// Integrate a compact radial density on the actual ray through the sphere.
            vec3 dp=vec3(local*1.01,0.);
            vec3 sight=normalize(centerOverR+dp);
            vec3 impact=dp-sight*dot(dp,sight);
            float f=max(0.,1.-dot(impact,impact));color=vec4(strength*f*f,0.,0.,1.);}`,
        );
        // Integrated optical depth of a stationary 3D bank, advected via camera coordinates.
        const cloudTex = volumeTexture(gl);
        const volumePass = program(
            `
        out vec2 uv;
        void main(){
            uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
            gl_Position=vec4(uv*2.-1.,0.,1.);
        }`,
            `
        in vec2 uv;out vec4 color;
        uniform highp sampler3D mass;
        ${sampleTagGL}
        uniform vec3 cam,xx,yy,zz;
        uniform float R,focus,dh,depthScale;
        ${cloudToneGL}
        uniform vec2 cuts;
        void main(){
            vec2 px=(uv-.5)*vec2(428.,-428.);
            vec3 ray=normalize(zz+(xx*px.x+yy*px.y)/focus);
            vec2 slope=ray.xz/ray.y;
            vec2 intercept=cam.xz-cam.y*slope;
            float tau=0., moment=0.,section=0.,best=0.;int region=0,lastID=0;
            for(int j=0;j<760;j++){
                float y=191740.+130.*float(j);
                if(y<cuts.x || y>cuts.y)continue;
                vec2 p=intercept+y*slope;
                float rr=p.x*p.x+y*y;
                float radius=R+p.y;
                float h=p.y+rr/(radius+sqrt(radius*radius+rr));
                h=945.+(h-945.-dh)/depthScale;
                vec2 idx=vec2((p.x+10230.)/20.,(h-420.)/14.);
                if(idx.x<0. || idx.x>=1023. || idx.y<0. || idx.y>=79.)continue;
                float q=textureLod(mass,(vec3(idx,float(j))+.5)/vec3(1024.,80.,760.),0.).r;
                if(regionMode>=0){
                    int tag=tagAt(vec3(idx,float(j)));
                    section=(tag==lastID?section:0.)+q;lastID=tag;
                    if(tag>0&&section>best){best=section;region=tag;}
                    if(regionMode>0&&tag!=regionMode)continue;
                }
                tau+=q;
                moment+=q*(y*.001-240.);
            }
            float mean=moment/max(tau,1.e-7);
            color=vec4(cloudSignal(tau/ray.y),mean,float((regionMode>0?regionMode:region)>>3),float((regionMode>0?regionMode:region)&7));
        }`,
        );
        function marchVolume(pr, p) {
            gl.useProgram(volumePass);
            bindTags(gl, volumePass);
            gl.bindVertexArray(quad);
            gl.activeTexture(G.TEXTURE2);
            gl.bindTexture(G.TEXTURE_3D, cloudTex);
            gl.uniform1i(U(volumePass, "mass"), 2);
            const cp = bankVector(pr.cp);
            cp[2] += 7620;
            gl.uniform3fv(U(volumePass, "cam"), cp);
            ["xx", "yy", "zz"].forEach((k, j) => gl.uniform3fv(U(volumePass, k), bankVector(pr.cloudAxes[j])));
            gl.uniform1f(U(volumePass, "R"), M.radius(p, true));
            gl.uniform1f(U(volumePass, "focus"), pr.focal);
            gl.uniform1f(U(volumePass, "dh"), (p.layer - 3100) * 0.3048);
            gl.uniform1f(U(volumePass, "depthScale"), p.thickness);
            gl.uniform2fv(U(volumePass, "cuts"), limits(p));
            gl.drawArrays(G.TRIANGLES, 0, 3);
            unbindTags(gl);
            gl.bindTexture(G.TEXTURE_3D, null);
            gl.activeTexture(G.TEXTURE0);
        }
        const thermal = program(
            `
        out vec2 uv;
        void main(){
            uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
            gl_Position=vec4(uv*2.-1.,0.,1.);
        }`,
            `
        in vec2 uv;
        uniform sampler2D field;
        uniform vec2 tone,center;
        ${cloudToneGL}
        ${paletteGL}
        uniform int marker,showDepth;
        uniform vec3 profile;
        uniform vec2 noise;
        float hash(vec2 p){vec3 t=fract(vec3(p.xyx)*.1031);t+=dot(t,t.yzx+33.33);return fract((t.x+t.y)*t.z)-.5;}
        float grain(vec2 v){
            vec2 q=floor(v),a=smoothstep(vec2(0.),vec2(1.),fract(v));
            return mix(mix(hash(q),hash(q+vec2(1.,0.)),a.x),mix(hash(q+vec2(0.,1.)),hash(q+1.),a.x),a.y);
        }
        out vec4 color;
        void main(){
            float density=texture(field,uv).r;
            vec2 px=(uv-.5)*vec2(428.,-428.);
            float value=cloudGray(tone,density);
            vec3 rgb=vec3(value);
            if(showDepth==2){
                vec4 v=texelFetch(field,clamp(ivec2(uv*428.),ivec2(0),ivec2(427)),0);
                vec3 tint=tagTint(int(round(v.a)));
                rgb=mix(vec3(.022,.047,.082),tint,1.-exp(-density*1.33));
            }else if(showDepth==1){
                float y=texture(field,uv).g+240.;
                vec3 tint=mix(vec3(1.,.56,.19),vec3(.13,.8,1.),smoothstep(217.,263.,y));
                rgb=mix(vec3(.024,.056,.086),tint,1.-exp(-density*1.8));
            }
            vec2 d=px-center;
            if(marker==3){
                vec2 unit=vec2(cos(profile.x),sin(profile.x));
                vec2 z=vec2(dot(d,unit),dot(d,vec2(-unit.y,unit.x)));
                float radius=length(z/profile.yz);
                float intensity=1.-smoothstep(.55,1.38,radius);
                float fringe=exp(-dot(d,d)/175.)*(1.-intensity);
                float signHot=sign(tone.y);
                rgb=mix(rgb,signHot>0.?vec3(.72):vec3(.006),intensity);
                rgb-=signHot*fringe*(signHot>0.?.07:.25);
            } else if(marker==1){
                float r=length(d);
                float fill=1.-smoothstep(6.,9.,r);
                rgb=mix(rgb,tone.y>0.?vec3(.89):vec3(.007),fill);
            } else if(marker==2){
                float r=length(d);
                rgb=mix(rgb,vec3(1.,.75,.35),max(1.-smoothstep(.55,1.2,abs(r-13.)),1.-smoothstep(1.,2.,r)));
            }
            vec2 tick=vec2(5.,13.)*noise.x;
            float noiseLevel=.023*grain(px/5.+tick*.23)+.049*grain(px/1.42+tick)+.026*grain(px/1.5);
            rgb+=noiseLevel*noise.y;
            color=vec4(rgb,1.);
        }`,
        );
        const vao = gl.createVertexArray(),
            quad = gl.createVertexArray(),
            buf = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(G.ARRAY_BUFFER, buf);
        for (let i = 0; i < 2; i++) {
            gl.enableVertexAttribArray(i);
            gl.vertexAttribPointer(i, i ? 1 : 4, G.FLOAT, false, 20, i * 16);
            gl.vertexAttribDivisor(i, 1);
        }
        gl.bindVertexArray(null);
        const fb = gl.createFramebuffer(),
            tex = gl.createTexture();
        gl.activeTexture(G.TEXTURE0);
        gl.bindTexture(G.TEXTURE_2D, tex);
        gl.texStorage2D(G.TEXTURE_2D, 1, gl.RGBA16F, 428, 428);
        for (const a of [G.TEXTURE_MIN_FILTER, G.TEXTURE_MAG_FILTER]) gl.texParameteri(G.TEXTURE_2D, a, G.LINEAR);
        for (const a of [G.TEXTURE_WRAP_S, G.TEXTURE_WRAP_T]) gl.texParameteri(G.TEXTURE_2D, a, G.CLAMP_TO_EDGE);
        gl.bindFramebuffer(G.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(G.FRAMEBUFFER, G.COLOR_ATTACHMENT0, G.TEXTURE_2D, tex, 0);
        if (gl.checkFramebufferStatus(G.FRAMEBUFFER) !== G.FRAMEBUFFER_COMPLETE)
            throw Error("Incomplete cloud framebuffer");
        gl.bindFramebuffer(G.FRAMEBUFFER, null);
        renderer.resetState();
        const unpack = (b) => new Float32Array(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer);
        const fields = { study: unpack(D.spheres), wide: unpack(D.wide || D.spheres) };
        let lastKey = "",
            count = 0;
        const U = (p, id) => gl.getUniformLocation(p, id);
        // Read the very same ID buffer used to paint the Look View. This extra
        // pass runs once per new ID pose and is shared by all inspection views.
        let taggedKey = null,
            taggedPixels = null;
        const visibility = new Uint8Array(512);
        function keyForIDs(i, p) {
            return [
                i,
                p.path,
                p.aim,
                p.heading,
                p.jet,
                p.jetFrom,
                p.speed,
                p.alt,
                p.pitch,
                p.bank,
                p.force,
                p.optics,
                p.targetUp,
                p.layer,
                p.thickness,
                p.cloud,
                p.cloudFrom,
                regionPin?.id,
            ].join("/");
        }
        function drawField(i, pr, p) {
            if (isTagged()) {
                const key = keyForIDs(i, p);
                if (key === taggedKey) return;
                taggedKey = key;
            } else taggedKey = null;
            gl.clearColor(0, 0, 0, 0);
            gl.clear(G.COLOR_BUFFER_BIT);
            marchVolume(pr, p);
            if (isTagged()) {
                taggedPixels ??= new Float32Array(428 * 428 * 4);
                gl.readPixels(0, 0, 428, 428, G.RGBA, G.FLOAT, taggedPixels);
                visibility.fill(0);
                for (let j = 0; j < taggedPixels.length; j += 4) {
                    if (taggedPixels[j] > 0.01) visibility[taggedPixels[j + 2]] = 255;
                }
                visibility[0] = 0;
            }
        }
        function visibleRegions(i, pr, p) {
            if (!isTagged()) return null;
            if (keyForIDs(i, p) !== taggedKey) {
                renderer.setRenderTarget(null);
                renderer.resetState();
                gl.disable(G.SCISSOR_TEST);
                gl.disable(G.DEPTH_TEST);
                gl.disable(G.CULL_FACE);
                gl.disable(G.BLEND);
                gl.colorMask(true, true, true, true);
                gl.bindFramebuffer(G.FRAMEBUFFER, fb);
                gl.viewport(0, 0, 428, 428);
                drawField(i, pr, p);
                gl.bindVertexArray(null);
                gl.bindFramebuffer(G.FRAMEBUFFER, null);
                renderer.resetState();
            }
            return visibility;
        }
        function render(i, pr, p) {
            renderer.setRenderTarget(null);
            renderer.resetState();
            const key = p.field + ":" + p.optics + ":" + p.layer + ":" + p.relief + ":" + p.spread;
            if (p.field !== "bank" && lastKey !== key) {
                const points = fields[p.field].slice();
                const R = M.radius(p, true);
                if (R !== D.R || p.layer !== 3100 || p.relief || p.spread) {
                    for (let j = 0; j < points.length; j += 5) {
                        points.set(M.fieldPoint(points, j, p, R), j);
                    }
                }
                gl.bindBuffer(G.ARRAY_BUFFER, buf);
                gl.bufferData(G.ARRAY_BUFFER, points, G.STATIC_DRAW);
                count = points.length / 5;
                lastKey = key;
            }
            gl.disable(G.SCISSOR_TEST);
            gl.disable(G.DEPTH_TEST);
            gl.disable(G.CULL_FACE);
            gl.colorMask(true, true, true, true);
            gl.bindFramebuffer(G.FRAMEBUFFER, fb);
            gl.viewport(0, 0, 428, 428);
            if (p.field === "bank") drawField(i, pr, p);
            else {
                taggedKey = null;
                gl.clearColor(0, 0, 0, 0);
                gl.clear(G.COLOR_BUFFER_BIT);
                gl.useProgram(clouds);
                gl.bindVertexArray(vao);
                gl.uniform3fv(U(clouds, "origin"), pr.cp);
                ["ex", "ey", "ez"].forEach((k, j) => gl.uniform3fv(U(clouds, k), pr.cloudAxes[j]));
                gl.uniform1f(U(clouds, "focus"), pr.focal / 214);
                gl.enable(G.BLEND);
                gl.blendEquation(G.FUNC_ADD);
                gl.blendFunc(G.ONE, G.ONE);
                gl.drawArraysInstanced(G.TRIANGLE_STRIP, 0, 4, count);
                gl.disable(G.BLEND);
            }
            gl.bindFramebuffer(G.FRAMEBUFFER, null);
            const w = gl.drawingBufferWidth,
                h = gl.drawingBufferHeight,
                m = Math.min(w, h);
            gl.clearColor(0.023, 0.033, 0.046, 1);
            gl.clear(G.COLOR_BUFFER_BIT);
            gl.viewport((w - m) >> 1, (h - m) >> 1, m, m);
            gl.useProgram(thermal);
            gl.bindVertexArray(quad);
            gl.activeTexture(G.TEXTURE0);
            gl.bindTexture(G.TEXTURE_2D, tex);
            gl.uniform1i(U(thermal, "field"), 0);
            gl.uniform1i(U(thermal, "showDepth"), isTagged() ? 2 : p.field === "bank" && p.part === "color" ? 1 : 0);
            gl.uniform2fv(U(thermal, "tone"), cloudTone(D.frame[i], p.contrast));
            gl.uniform2fv(U(thermal, "center"), pr.xy);
            const row = D.frame[i],
                r = Math.sqrt(row[13] / Math.PI),
                stretch = Math.sqrt(row[14]);
            gl.uniform3f(U(thermal, "profile"), row[12] * M.rad, r * stretch, r / stretch);
            gl.uniform2f(U(thermal, "noise"), i % 257, p.grain);
            gl.uniform1i(
                U(thermal, "marker"),
                p.marker === "shape" ? 3 : p.marker === "spot" ? 1 : p.marker === "ring" ? 2 : 0,
            );
            gl.drawArrays(G.TRIANGLES, 0, 3);
            gl.bindVertexArray(null);
            gl.bindTexture(G.TEXTURE_2D, null);
            renderer.resetState();
        }
        function dispose() {
            gl.deleteBuffer(buf);
            gl.deleteVertexArray(vao);
            gl.deleteVertexArray(quad);
            gl.deleteProgram(volumePass);
            gl.deleteTexture(cloudTex);
            gl.deleteProgram(clouds);
            gl.deleteProgram(thermal);
            gl.deleteTexture(tex);
            gl.deleteFramebuffer(fb);
            renderer.resetState();
        }
        return {
            render,
            dispose,
            fields,
            visibleRegions,
            sample(withIDs = false) {
                const v = new Float32Array(428 * 428 * 4);
                gl.bindFramebuffer(G.FRAMEBUFFER, fb);
                gl.readPixels(0, 0, 428, 428, G.RGBA, G.FLOAT, v);
                gl.bindFramebuffer(G.FRAMEBUFFER, null);
                renderer.resetState();
                let a = [];
                for (let y = 12; y < 428; y += 27)
                    for (let x = 12; x < 428; x += 27) {
                        const j = 4 * ((427 - y) * 428 + x);
                        a.push(withIDs ? [x, y, v[j], v[j + 1], v[j + 2], v[j + 3]] : [x, y, v[j], v[j + 1]]);
                    }
                return a;
            },
        };
    }

    const M = trajectoryModel(D),
        p = { ...M.defaults };
    let f = M.base;
    const look = get("lookView"),
        video = get("video"),
        camNode = node("lookCamera"),
        camera = look.camera;
    const gpu = cloudRenderer(look.renderer, D, M);
    const orig = { render: look.renderTargetAndEffects, update: camNode.update };
    const lat = D.lat * M.rad,
        lon = D.lon * M.rad;
    const { sin, cos } = Math;
    const enu = [
        [-sin(lon), cos(lon), 0],
        [-sin(lat) * cos(lon), -sin(lat) * sin(lon), cos(lat)],
        [cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)],
    ];
    const vector = (v, k = 1) =>
        camera.position
            .clone()
            .set(...enu[0].map((_, j) => k * (enu[0][j] * v[0] + enu[1][j] * v[1] + enu[2][j] * v[2])));
    const readAxis = (col, k = 1) =>
        enu.map((row) => M.dot(row, camera.matrixWorld.elements.slice(4 * col, 4 * col + 3)) * k);
    const position = node("Track_Observer");
    function apply(i) {
        const s = M.pose(i, p, f);
        camera.position.copy(position.p(i)).add(vector(M.plus(s.pos, M.base[i].pos, -1)));
        const [right, down, ray] = s.axes;
        camera.up.copy(vector(down, -1));
        camera.quaternion.setFromRotationMatrix(
            camera.matrix.clone().makeBasis(vector(right), camera.up, vector(ray, -1)),
        );
        camera.fov = 0.35;
        camera.aspect = 1;
        camera.zoom = 1;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        return s;
    }
    const frame = () => Math.max(0, Math.min(1030, Math.round(par.frame)));
    const request = () => api("setFrame", { frame: frame() });
    // Keep the stock Sitrec ATFLIR overlay and its drawing routines. The ordinary
    // KML fallback uses course over ground and has no bank metadata. Supply our
    // simulated airframe and ray instead, without altering the source track.
    const hud = node("ATFLIRUI"),
        originalHUD = hud.updateTrackReadouts;
    const hudState = { visible: hud.visible, offset: hud.timeOffsetSeconds, clock: Globals.showTimeDisplay };
    function hudReadout(i) {
        const s = M.pose(i, p, f),
            pr = M.project(s, p);
        const mach = ((D.frame[i][1] + p.speed) * (1852 / 3600)) / Math.sqrt(1.4 * 287.05 * 246.19153485);
        const press = 375.845 * Math.pow(1 - (6.5e-3 * (p.alt - 25000) * 0.3048) / 246.19, 5.256);
        const qc = press * ((1 + 0.2 * mach * mach) ** 3.5 - 1);
        const casKnots = (340.294 * Math.sqrt(5 * ((1 + qc / 1013.25) ** (2 / 7) - 1)) * 3600) / 1852;
        Object.assign(this.airData, { casKnots, mach, speedSource: "Gimbal model TAS" });
        Object.assign(this.readouts, {
            frame: i,
            az: s.az,
            el: -s.down,
            time: i / S.fps,
            rng: null,
            Vc: null,
            altitudeMeters: (p.alt + 10) * 0.3048,
            altitudeSource: "nominal pressure altitude",
        });
        this.setAltitude(this.readouts.altitudeMeters, 10);
        this.bank = s.bank;
        this.targetMarker = null;
        this.textElements.rng.text = "";
        this.textElements.Vc.text = "";
        this.textElements.zoom.text = "Z 2.0";
        this.textElements.fov.text = "NAR";
        this.textElements.blk.text = D.frame[i][11] > 0 ? "WHT" : "BLK";
        this.timeOffsetSeconds = 52 * 60 + 45 + 0.35;
    }
    const nativeOverlay = hud.renderCanvas;
    function overlay(i) {
        nativeOverlay.call(this, i);
        if (!this.visible || !this.hudRect || p.marker === "none") return;
        // Tracking gates are a display reference at boresight, not a position measurement.
        const c = this.ctx;
        c.save();
        c.globalAlpha = 0.72;
        c.beginPath();
        for (const x of [45.8, 54.2]) {
            c.moveTo(this.px(x), this.py(46.1));
            c.lineTo(this.px(x), this.py(54.5));
        }
        c.stroke();
        c.restore();
    }
    function useHUD(on) {
        hud.updateTrackReadouts = on ? hudReadout : originalHUD;
        hud.renderCanvas = on ? overlay : nativeOverlay;
        Globals.showTimeDisplay = on ? false : hudState.clock;
        if (!on) {
            hud.timeOffsetSeconds = hudState.offset;
            hud.textElements.blk.text = "BLK";
        }
        hud.setVisible(on ? p.hud === "on" : hudState.visible);
    }
    useHUD(true);
    // The two alternative cloud layers use a point cloud in the main scene.
    function inspection() {
        const geometry = new BufferGeometry(),
            material = new ShaderMaterial({
                transparent: true,
                depthWrite: false,
                depthTest: false,
                blending: AdditiveBlending,
                uniforms: { scale: { value: 1000 } },
                vertexShader: `
            attribute vec2 data;varying float amount;uniform float scale;
            void main(){
                vec4 eye=modelViewMatrix*vec4(position,1.);
                gl_Position=projectionMatrix*eye;
                gl_PointSize=clamp(scale*data.x*projectionMatrix[1][1]/(-eye.z),1.,256.);
                amount=data.y;
            }`,
                fragmentShader: `
            varying float amount;
            void main(){
                vec2 r=gl_PointCoord*2.-1.;
                float k=max(0.,1.-dot(r,r));
                gl_FragColor=vec4(.55,.83,1.,min(1.,amount*.7)*k*k);
            }`,
            });
        const obj = new Points(geometry, material);
        obj.name = "Gimbal · moving density field";
        obj.layers.set(3);
        obj.visible = false;
        obj.frustumCulled = false;
        const main = get("mainView"),
            cam = node("mainCamera").camera;
        const start = position.p(0).clone(),
            R = 6371000;
        const center = [-16100, -231000, -10900];
        const at = start.clone().add(vector(center));
        let key;
        function rebuild() {
            const tag = [p.field, p.layer, p.relief, p.spread].join("/");
            if (key === tag) return;
            const src = gpu.fields[p.field];
            const xyz = new Float32Array((src.length * 3) / 5),
                attr = new Float32Array((src.length * 2) / 5);
            for (let j = 0; j < src.length; j += 5) {
                const k = j / 5,
                    v = M.fieldPoint(src, j, p, R);
                xyz.set(M.plus(v, center, -1), k * 3);
                attr.set([src[j + 3], src[j + 4]], k * 2);
            }
            geometry.dispose();
            geometry.setAttribute("position", new Float32BufferAttribute(xyz, 3));
            geometry.setAttribute("data", new Float32BufferAttribute(attr, 2));
            key = tag;
        }
        obj.quaternion.setFromRotationMatrix(
            camera.matrix.clone().makeBasis(
                ...[
                    [1, 0, 0],
                    [0, 1, 0],
                    [0, 0, 1],
                ].map((v) => vector(v)),
            ),
        );
        obj.onBeforeRender = (renderer) => {
            material.uniforms.scale.value = renderer.getContext().drawingBufferHeight;
        };
        GlobalScene.add(obj);
        const before = main.preRenderFunction;
        main.preRenderFunction = function (...args) {
            before.apply(this, args);
            if (!obj.visible) return;
            rebuild();
            const t = D.frame[frame()][0],
                a = M.rad * p.cloudFrom,
                v = -p.cloud * (1852 / 3600) * t;
            const shift = [v * sin(a), v * cos(a), 0];
            shift[2] = -(shift[0] * center[0] + shift[1] * center[1]) / R;
            obj.position.copy(at).add(vector(shift));
            obj.updateMatrixWorld();
        };
        function aim() {
            cam.position.copy(at).add(vector([17300, -8600, 4450]));
            cam.up.copy(at).normalize();
            cam.lookAt(at);
            cam.updateMatrixWorld();
            main.controls?.target?.copy(at);
        }
        return {
            obj,
            aim,
            dispose() {
                main.preRenderFunction = before;
                obj.removeFromParent();
                geometry.dispose();
                material.dispose();
            },
        };
    }
    // Native main pane, with an orbit camera in local downrange, cross-range
    // and geometric height coordinates. No artwork or screen captures as input.
    // Sample the identical grid on one user-selected ray. Positions are in
    // unwrapped km for the orbit pane, with the cloud advection added back.
    const probe = { on: false, u: 214, v: 308 };
    function probeRay(q) {
        const r = q.cloudAxes;
        const vec = M.plus(M.plus(r[2], r[0], (probe.u - 213.5) / q.focal), r[1], (probe.v - 213.5) / q.focal);
        return bankVector(vec);
    }
    function probeChart(q) {
        const mask = el("probeGraph"),
            caption = el("probeInfo");
        const rect = look.canvas.getBoundingClientRect(),
            len = Math.min(rect.width, rect.height);
        Object.assign(pick.style, {
            left: rect.left + (rect.width - len) / 2 + "px",
            top: rect.top + (rect.height - len) / 2 + "px",
            width: len + "px",
            height: len + "px",
        });
        const dot = pick.firstChild;
        Object.assign(dot.style, {
            left: ((probe.u + 0.5) * 100) / 428 + "%",
            top: ((probe.v + 0.5) * 100) / 428 + "%",
        });
        const pos = bankVector(q.cp),
            ray = probeRay(q),
            R = M.radius(p, true),
            limit = limits(p);
        let tau = 0,
            sum = 0,
            kept = 0,
            front = 0;
        const bins = new Float32Array(99),
            pts = [],
            binID = new Uint16Array(99),
            strongest = new Float32Array(99);
        for (let j = 0; j < 760; j++) {
            const Y = 191740 + 130 * j;
            if (Y < 192000 || Y > 290150) continue;
            const d = (Y - pos[1]) / ray[1],
                x = pos[0] + ray[0] * d,
                z = pos[2] + 7620 + ray[2] * d;
            const height = Math.hypot(x, Y, R + z) - R;
            const ix = (x + 10230) / 20,
                iz = (945 + (height - 945 - (p.layer - 3100) * 0.3048) / p.thickness - 420) / 14;
            let m = 0;
            if (ix >= 0 && ix < 1023 && iz >= 0 && iz < 79) {
                const n = (j * 80 + Math.floor(iz)) * 1024 + Math.floor(ix);
                const a = ix % 1,
                    b = iz % 1,
                    g = D.density;
                m = ((1 - a) * g[n] + a * g[n + 1]) * (1 - b) + ((1 - a) * g[n + 1024] + a * g[n + 1025]) * b;
            }
            tau += m;
            sum += Y * m;
            if (Y <= p.cut * 1000) front += m;
            if (Y >= limit[0] && Y <= limit[1]) kept += m;
            bins[Math.floor(Y * 0.001) - 192] += m;
            const tag = isTagged() ? regions.tag(ix, iz, j) : 0;
            const index = Math.floor(Y * 0.001) - 192;
            if (m > strongest[index]) {
                binID[index] = tag;
                strongest[index] = m;
            }
            pts.push([x * 0.001, Y * 0.001, height * 0.001, m, tag]);
        }
        const peak = Math.max(0.00001, ...bins);
        const c = mask.getContext("2d");
        c.fillStyle = "#08121f";
        c.fillRect(0, 0, 594, 84);
        for (let j = 0; j < 99; j++) {
            const y = (j + 192.5) * 1000;
            c.fillStyle = y < limit[0] || y > limit[1] ? "#304252" : y <= p.cut * 1000 ? "#fcbd79" : "#65d4f6";
            if (isTagged())
                c.fillStyle = regionPin && regionPin.id !== binID[j] ? "#455261" : regions.palette[binID[j] & 7];
            c.fillRect(j * 6, 82, 5, (-78 * bins[j]) / peak);
        }
        c.fillStyle = "#fff";
        c.fillRect((p.cut - 192) * 6, 0, 2, 84);
        caption.textContent =
            tau > 0.0001
                ? "Mean " +
                  ((sum / tau) * 0.001).toFixed(1) +
                  " km  ·  " +
                  Math.round((100 * front) / tau) +
                  "% before cut"
                : "No modeled cloud on ray";
        let winner = null;
        if (isTagged()) {
            winner = regions.trace(pts, tau);
            if (winner && tau < 0.001) winner = null;
            const target = regionPin || winner;
            el("isolate").disabled = !target;
            el("isolate").textContent = regionPin ? "Show all" : winner ? "Isolate #" + winner.number : "Isolate";
            el("dominant").style.color = target?.hex || "#bbcad9";
            el("dominant").textContent = regionPin
                ? "Isolated #" + target.number + " · " + target.y.toFixed(1) + " km"
                : winner
                  ? "#" +
                    winner.number +
                    " · " +
                    winner.y.toFixed(1) +
                    " km · " +
                    Math.round(winner.share * 100) +
                    "% of ray"
                  : "No cloud at this pixel";
            dot.style.borderColor = target?.hex || "#ffbd56";
            if (regionPin) caption.textContent = "Full ray shown below. Scores use all clouds.";
        } else dot.style.borderColor = "#ffbd56";
        probe.last = {
            pts,
            peak,
            winner,
            tau: tau / ray[1],
            kept: kept / ray[1],
            mean: tau ? (sum / tau) * 0.001 : null,
        };
        return probe.last;
    }
    function paintProbe(canvas, q, eye, right, up, forward, wind, W, H) {
        const ctx = canvas.getContext("2d");
        if (canvas.width !== W || canvas.height !== H) {
            canvas.width = W;
            canvas.height = H;
        }
        ctx.clearRect(0, 0, W, H);
        if (!probe.on) return;
        const { pts, peak } = probeChart(q),
            cuts = limits(p);
        let last;
        for (const [x, y, z, m, id] of pts) {
            const a = [x + wind[0] - eye[0], y + wind[1] - eye[1], z - eye[2]];
            const d = M.dot(a, forward);
            if (d < 0.08) {
                last = null;
                continue;
            }
            const u = W / 2 + (H * M.dot(a, right)) / (0.82 * d),
                v = H / 2 - (H * M.dot(a, up)) / (0.82 * d);
            if (last) {
                const strength = Math.sqrt(Math.min(1, (4 * m) / peak));
                ctx.beginPath();
                ctx.moveTo(...last);
                ctx.lineTo(u, v);
                ctx.strokeStyle = "#0d152ab0";
                ctx.lineWidth = 3 + strength * 5;
                ctx.stroke();
                ctx.lineWidth = 1.4 + strength * 5;
                ctx.strokeStyle = isTagged()
                    ? m > 0.0001 && (!regionPin || regionPin.id === id)
                        ? regions.palette[id & 7]
                        : "#b5ccd777"
                    : y * 1000 < cuts[0] || y * 1000 > cuts[1]
                      ? "#acbdc977"
                      : y < p.cut
                        ? "#ffba52"
                        : "#40e3ff";
                ctx.stroke();
            }
            last = [u, v];
        }
    }
    function cloudOrbit() {
        const view = get("mainView"),
            renderer = view.renderer,
            gl = renderer.getContext(),
            old = view.renderTargetAndEffects;
        let tex = null,
            visibilityTexture = null;
        const vao = gl.createVertexArray(),
            prog = gl.createProgram();
        for (const [kind, src] of [
            [
                gl.VERTEX_SHADER,
                `
        out vec2 uv;
        void main(){
            uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
            gl_Position=vec4(uv*2.-1.,0.,1.);
        }`,
            ],
            [
                gl.FRAGMENT_SHADER,
                `
        uniform highp sampler3D mass;
        ${sampleTagGL}
        ${paletteGL}
        uniform highp sampler2D visibleIDs;
        uniform vec3 eye,right,up,forward;
        uniform vec2 cuts,wind;
        uniform float aspect,dh,thick,boost,hue;
        in vec2 uv;out vec4 color;
        vec3 tint(float y){
            return mix(vec3(1.,.60,.24),vec3(.12,.8,1.),smoothstep(217.,263.,y));
        }
        void main(){
            vec2 d=(uv-.5)*vec2(aspect,1.);
            vec3 dir=normalize(forward+.82*(right*d.x+up*d.y));
            // Local surface coordinates in km. The small observer frame is
            // unwrapped for inspection so the vertical coordinate is altitude.
            vec3 o=eye; o.xy-=wind;
            vec3 lo=vec3(-10.23,max(192.,cuts.x),.945+dh-.525*thick);
            vec3 hi=vec3(10.23,min(290.15,cuts.y),.945+dh+.581*thick);
            vec3 a=(lo-o)/dir,b=(hi-o)/dir;
            vec3 l=min(a,b),h=max(a,b);
            float t0=max(0.,max(l.x,max(l.y,l.z)));
            float t1=min(h.x,min(h.y,h.z));
            vec3 sky=mix(vec3(.32,.49,.66),vec3(.031,.104,.16),smoothstep(-.025,.38,-dir.z));
            sky=mix(sky,vec3(.075,.18,.30),smoothstep(.0,.4,dir.z));
            if(dir.z<-.002){
                vec2 sea=o.xy-dir.xy*o.z/dir.z;
                vec2 grid=abs(fract(sea*.5+.5)-.5);
                float lines=1.-smoothstep(0.,.018,min(grid.x,grid.y));
                sky+=lines*.043*smoothstep(.05,.3,-dir.z);
            }
            float alpha=0.,backgroundTransmission=1.;vec3 light=vec3(0.);
            if(t1>t0){
                float stepKm=max(.018,(t1-t0)/246.);
                float offset=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453);
                for(int j=0;j<248;j++){
                    float t=t0+(float(j)+offset)*stepKm;
                    if(t>t1||alpha>.995)break;
                    vec3 q=o+t*dir;
                    float z=.945+(q.z-.945-dh)/thick;
                    vec3 st=vec3((q.x+10.23)/.020,(z-.420)/.014,(q.y-191.740)/.130);
                    vec2 sampleValue=textureLod(mass,(st+.5)/vec3(1024.,80.,760.),0.).rg;
                    int tag=regionMode>=0?tagAt(st):0;
                    if(regionMode>0&&tag!=regionMode)continue;
                    float absorb=1.-exp(-sampleValue.x*stepKm/.130*boost);
                    // Integrate the other clouds at ten percent of their
                    // total coverage, even where the original field was opaque.
                    if(regionMode==0 && texelFetch(visibleIDs,ivec2(tag>>3,0),0).r<.5){
                        float transmission=backgroundTransmission;
                        backgroundTransmission*=1.-absorb;
                        absorb=.1*transmission*absorb/(.9+.1*transmission);
                    }
                    float sun=sampleValue.y;
                    vec3 shade=mix(vec3(.22,.32,.48),vec3(1.,.995,.93),pow(sun,.63));
                    shade=mix(shade,shade*tint(q.y)*1.22,hue);
                    if(regionMode>=0)shade=tagTint(tag)*(.26+.8*pow(sun,.48));
                    shade=mix(shade,sky,1.-exp(-t*(regionMode>=0?.005:.013)));
                    light+=shade*(1.-alpha)*absorb;
                    alpha+=(1.-alpha)*absorb;
                }
            }
            color=vec4(light+(1.-alpha)*sky,1.);
        }`,
            ],
        ]) {
            const s = gl.createShader(kind);
            gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
            gl.attachShader(prog, s);
            gl.deleteShader(s);
        }
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
        const U = (k) => gl.getUniformLocation(prog, k);
        const orbit = { yaw: 0.4, pitch: 0.235, range: 4.8, pan: 0, along: 0 };
        let down = null,
            active = false;
        function reset() {
            Object.assign(orbit, { yaw: 0.4, pitch: 0.235, range: 4.8, pan: 0, along: 0 });
        }
        function draw() {
            if (!active || p.field !== "bank") return old.call(view);
            const i = frame();
            const { yaw: a, pitch: b, range: r } = orbit;
            const q = M.project(M.pose(i, p, f), p);
            const ray = probe.on ? probeRay(q) : bankVector(q.cloudAxes[2]),
                pos = bankVector(q.cp);
            const x = (pos[0] + (ray[0] * (1000 * p.cut - pos[1])) / ray[1]) * 0.001;
            const right = [cos(a), -sin(a), 0],
                forward = [sin(a) * cos(b), cos(a) * cos(b), -sin(b)];
            const up = [sin(a) * sin(b), cos(a) * sin(b), cos(b)];
            const dh = (p.layer - 3100) * 0.0003048;
            const t = D.frame[i][0],
                w = (-p.cloud * t * 1852) / 3600000;
            const wind = bankVector([w * sin(p.cloudFrom * M.rad), w * cos(p.cloudFrom * M.rad), 0]);
            const aim = regionPin
                ? [regionPin.x + wind[0] + orbit.pan, regionPin.y + wind[1] + orbit.along, regionPin.z]
                : [x + orbit.pan, p.cut + orbit.along, 0.945 + dh];
            const eye = M.plus(aim, forward, -r);
            renderer.setRenderTarget(null);
            renderer.resetState();
            const W = Math.max(4, Math.round(view.widthDiv * 0.78)),
                H = Math.max(4, Math.round(view.heightDiv * 0.78));
            if (W !== view._lastSyncedRendererWidth || H !== view._lastSyncedRendererHeight) {
                renderer.setSize(W, H, false);
                view._lastSyncedRendererWidth = W;
                view._lastSyncedRendererHeight = H;
            }
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
            gl.disable(gl.SCISSOR_TEST);
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);
            gl.disable(gl.CULL_FACE);
            gl.bindVertexArray(vao);
            gl.useProgram(prog);
            tex ??= volumeTexture(gl, true);
            if (isTagged()) {
                const visible = gpu.visibleRegions(i, q, p);
                gl.activeTexture(gl.TEXTURE4);
                if (!visibilityTexture) {
                    visibilityTexture = gl.createTexture();
                    gl.bindTexture(gl.TEXTURE_2D, visibilityTexture);
                    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, 512, 1);
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
                } else gl.bindTexture(gl.TEXTURE_2D, visibilityTexture);
                gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 1, gl.RED, gl.UNSIGNED_BYTE, visible);
                el("visibleIDs").textContent = regionPin
                    ? "Only the selected cloud is shown."
                    : visible.reduce((a, b) => a + (b ? 1 : 0), 0) + " IDs in view · others at 10% opacity";
            }
            gl.uniform1i(U("visibleIDs"), 4);
            bindTags(gl, prog);
            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_3D, tex);
            gl.uniform1i(U("mass"), 2);
            for (const [k, v] of Object.entries({ eye, right, up, forward })) gl.uniform3fv(U(k), v);
            gl.uniform1f(U("aspect"), W / H);
            gl.uniform1f(U("dh"), dh);
            gl.uniform1f(U("thick"), p.thickness);
            gl.uniform1f(U("boost"), p.inspectOpacity);
            gl.uniform1f(U("hue"), p.part === "color" ? 1 : 0);
            gl.uniform2f(U("wind"), wind[0], wind[1]);
            gl.uniform2fv(
                U("cuts"),
                limits(p).map((x) => x * 0.001),
            );
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            if (isTagged()) {
                gl.activeTexture(gl.TEXTURE4);
                gl.bindTexture(gl.TEXTURE_2D, null);
                gl.activeTexture(gl.TEXTURE2);
            }
            unbindTags(gl);
            gl.bindVertexArray(null);
            gl.bindTexture(gl.TEXTURE_3D, null);
            gl.activeTexture(gl.TEXTURE0);
            renderer.resetState();
            paintProbe(lines, q, eye, right, up, forward, wind, W, H);
        }
        const surface = document.createElement("div");
        surface.style.cssText = "position:absolute;inset:0;z-index:21;cursor:grab;touch-action:none;display:none";
        const lines = document.createElement("canvas");
        lines.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
        surface.append(lines);
        const badge = document.createElement("div");
        badge.style.cssText =
            "position:absolute;left:15px;bottom:15px;background:#071a29d9;color:#deedf7;border:1px solid #ffffff36;padding:8px 12px;border-radius:6px;font:12px system-ui;line-height:1.55;pointer-events:none";
        surface.append(badge);
        view.div.append(surface);
        surface.onpointerdown = (e) => {
            e.stopPropagation();
            surface.setPointerCapture(e.pointerId);
            down = [e.clientX, e.clientY];
            surface.style.cursor = "grabbing";
        };
        surface.onpointermove = (e) => {
            if (!down) return;
            const x = e.clientX - down[0],
                y = e.clientY - down[1];
            if (e.shiftKey) {
                orbit.pan -= x * orbit.range * 0.0015;
                orbit.along += y * orbit.range * 0.0015;
            } else {
                orbit.yaw -= x * 0.008;
                orbit.pitch = Math.min(1.55, Math.max(0.035, orbit.pitch + y * 0.007));
            }
            down = [e.clientX, e.clientY];
            e.stopPropagation();
            request();
        };
        surface.onlostpointercapture = surface.onpointerup = (e) => {
            down = null;
            surface.style.cursor = "grab";
            e.stopPropagation();
        };
        surface.addEventListener(
            "wheel",
            (e) => {
                e.preventDefault();
                e.stopPropagation();
                orbit.range = Math.max(0.65, Math.min(115, orbit.range * Math.exp(Math.sign(e.deltaY) * 0.1)));
                request();
            },
            { passive: false },
        );
        surface.ondblclick = () => {
            reset();
            request();
        };
        function enable(on) {
            active = on;
            surface.style.display = on ? "block" : "none";
            if (on)
                badge.innerHTML =
                    "Drag to orbit · Scroll to zoom · Shift-drag to pan · Double-click to reset<br>Illustrative lighting · " +
                    p.inspectOpacity +
                    "× opacity · 2 km grid";
            view.renderTargetAndEffects = on ? draw : old;
        }
        return {
            enable,
            orbit,
            reset,
            draw,
            lines,
            canvas: view.canvas,
            dispose() {
                enable(false);
                surface.remove();
                gl.deleteVertexArray(vao);
                if (tex) gl.deleteTexture(tex);
                if (visibilityTexture) gl.deleteTexture(visibilityTexture);
                gl.deleteProgram(prog);
            },
        };
    }
    let closeFlyout;
    async function flyout() {
        if (closeFlyout || disposed) return;
        const original = { field: p.field, part: p.part };
        const restore = () => {
            if (!disposed && (original.field !== p.field || original.part !== p.part)) set(original);
        };
        par.paused = true;
        el("fly").disabled = true;
        try {
            if (p.field !== "bank" || !["ids", "all"].includes(p.part)) set({ field: "bank", part: "all" });
            prepareRegions();
            const [{ openFlyout }] = await Promise.all([
                import(/* webpackChunkName: "gimbal-flyout" */ "./Flyout"),
                regionTask,
            ]);
            if (!regions || disposed) return;
            const i = frame(),
                q = M.project(M.pose(i, p, f), p);
            // Freeze a real render of the unmodified Look camera for comparison.
            look.renderTargetAndEffects();
            const reference = document.createElement("canvas");
            reference.width = reference.height = 640;
            const ctx = reference.getContext("2d");
            for (const src of [look.canvas, ...(hud.visible ? [hud.canvas] : [])]) {
                if (src === hud.canvas) hud.renderCanvas(i);
                const d = Math.min(src.width, src.height);
                ctx.drawImage(src, (src.width - d) / 2, (src.height - d) / 2, d, d, 0, 0, 640, 640);
            }
            const part = p.part;
            let visible;
            try {
                p.part = "ids";
                visible = gpu.visibleRegions(i, q, p).slice();
            } finally {
                p.part = part;
            }
            const origin = bankVector(q.cp).map((x) => x * 0.001);
            origin[2] += 7.62;
            closeFlyout = openFlyout({
                frame: i,
                reference,
                ids: isTagged(),
                regions,
                visible,
                volumeTexture,
                sampleTagGL,
                paletteGL,
                origin,
                axes: q.cloudAxes.map(bankVector),
                focal: q.focal,
                R: M.radius(p, true) * 0.001,
                dh: (p.layer - 3100) * 0.0003048,
                thick: p.thickness,
                pin: regionPin?.id,
                tone: cloudTone(D.frame[i], p.contrast),
                onClose() {
                    closeFlyout = null;
                    restore();
                    request();
                },
            });
        } catch (error) {
            el("report").textContent = error.message;
        } finally {
            if (!closeFlyout) restore();
            el("fly").disabled = false;
        }
    }
    const bankView = cloudOrbit();
    const volume = inspection();
    let three = false,
        world = null,
        worldOn = false;
    const lighting = node("lighting");
    let mapLight = true,
        beforeLight;
    const main = get("mainView");
    const previousRender = main.preRenderFunction;
    const references = native
        .flatMap((n) => ["TrackDisplay_" + n, "TrackDisplayData_" + n, n + "_ob"])
        .map(node)
        .filter((n) => typeof n?.show === "function")
        .map((n) => [n, n.visible]);
    function updateWorld() {
        if (!worldOn) return;
        if (world.tour) apply(frame());
        const i = frame(),
            q = M.project(M.pose(i, p, f), p);
        const visible = gpu.visibleRegions(i, q, p);
        const hit = probe.on ? probeChart(q) : null;
        world.update({
            i,
            q,
            flight: f,
            regions,
            visible,
            pin: regionPin?.id,
            pixel: probe.on ? probeRay(q) : null,
            winner: probe.on ? regionPin || hit?.winner : null,
        });
        if (visible)
            el("visibleIDs").textContent = regionPin
                ? "Only the selected cloud is shown."
                : visible.reduce((a, b) => a + (b ? 1 : 0), 0) + " IDs in view · others at 10% opacity";
    }
    main.preRenderFunction = function (...args) {
        previousRender.apply(this, args);
        updateWorld();
    };
    function worldCamera() {
        const { camera, controls } = main;
        return {
            position: camera.position.toArray(),
            up: camera.up.toArray(),
            quaternion: camera.quaternion.toArray(),
            target: controls.target.toArray(),
            fov: camera.fov,
            mapLight,
        };
    }
    function restoreWorldCamera(saved) {
        const { camera, controls } = main;
        camera.position.fromArray(saved.position);
        camera.up.fromArray(saved.up).normalize();
        camera.quaternion.fromArray(saved.quaternion).normalize();
        controls.target.fromArray(saved.target);
        camera.fov = saved.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        if (lighting && mapLight !== saved.mapLight) el("mapLight").click();
        request();
    }
    function endTour() {
        if (!world?.tour) return;
        world.endTour();
        el("tour").textContent = "Play flyout";
        el("manual").hidden = true;
        el("navHint").textContent = "Normal Main View navigation";
        if (worldOn) titles[0].lastChild.textContent = "World  ·  modeled cloud bank";
        request();
    }
    async function startTour(play) {
        if (!worldOn || disposed) return;
        if (!world.tour) {
            const { createTour } = await import(/* webpackChunkName: "gimbal-world-flight" */ "./WorldFlight");
            if (disposed || !worldOn || world.tour) return;
            const helpers = ["cameraDisplayTrack", "cameraObject"]
                .map(node)
                .filter((n) => typeof n?.show === "function");
            world.startTour(createTour({ main, root: world.root, video, vector, lookCamera: camera, helpers }));
            el("tour").textContent = "Replay flyout";
            el("manual").hidden = false;
            el("navHint").textContent = "Scrub or pause on the timeline. Jet symbol enlarged.";
            titles[0].lastChild.textContent = "World flyout  ·  synchronized";
        }
        if (play) {
            api("setFrame", { frame: 0 });
            api("play");
        }
        request();
    }
    async function worldView(preset = "scene") {
        endTour();
        el("world").disabled = true;
        try {
            if (!world) {
                const { createWorld } = await import(/* webpackChunkName: "gimbal-world" */ "./World");
                if (disposed || panel.hidden) return;
                world = createWorld({
                    scene: GlobalScene,
                    view: main,
                    origin: position.p(0),
                    vector,
                    bankVector,
                    D,
                    M,
                    Globals,
                    p,
                    paletteGL,
                    sampleTagGL,
                });
            }
            if (p.field !== "bank") set({ field: "bank" });
            perspective(true, true);
            updateWorld();
            world.aim(preset, frame());
            request();
        } catch (error) {
            el("report").textContent = error.message;
        } finally {
            el("world").disabled = false;
        }
    }
    const helpers = [
        "displayLOS",
        "traverseDisplayTrack",
        "traverseObject",
        "lookCamera_Frustum",
        "altitudeLabel",
        "altitudeLabel2",
        "distanceLabel",
        "Level50_ob_label",
        "Near8_ob_label",
        "Gentle31_ob_label",
        "Straight30_ob_label",
        "Speed32_ob_label",
    ]
        .map(node)
        .filter(Boolean)
        .map((n) => [n, n.visible]);
    function perspective(on, inWorld = false) {
        endTour();
        if (worldOn !== inWorld) {
            if (lighting) {
                if (inWorld) beforeLight = lighting.noMainLighting;
                lighting.noMainLighting = inWorld ? mapLight : beforeLight;
            }
            for (const [n, v] of references) n.show(inWorld ? false : v);
        }
        worldOn = inWorld;
        if (world) world.show(worldOn);
        el("worldControls").hidden = !worldOn;
        el("world").setAttribute("aria-pressed", String(worldOn));

        if (!on && probe.on) showProbe(false);
        three = on;
        el("visibleIDs").hidden = !on || !isTagged();
        volume.obj.visible = on && p.field !== "bank";
        bankView.enable(on && !worldOn && p.field === "bank");
        for (const [n, v] of helpers) n.show(on ? false : v);
        if (three) {
            if (p.field !== "bank") volume.aim();
        } else mapView();
        el("perspective").setAttribute("aria-pressed", String(!on));
        el("fieldView").setAttribute("aria-pressed", String(on && !worldOn));
        titles[0].firstChild.textContent = worldOn ? "MAIN VIEW" : on ? "CLOUD FIELD" : "NAVY RECORDING";
        titles[0].lastChild.textContent = on
            ? p.field === "bank"
                ? "Volume  ·  orbit at " + p.cut + " km"
                : "Spheres  ·  approximate map"
            : "428 × 428   ·   29.97 fps";
        layout();
        sync();
    }
    const active = [
        "video",
        "lookView",
        "mainView",
        "compassMain",
        "compassLook",
        "mainTimeDisplay",
        "labelMainViewPVS",
        "labelMainViewTerrain",
        "videoInfo",
    ];
    const saved = active
        .map((id) => get(id))
        .filter(Boolean)
        .map((v) => ({ view: v.id, visible: v.visible, left: v.left, top: v.top, width: v.width, height: v.height }));
    function layout() {
        const width = window.innerWidth,
            h = window.innerHeight;
        const gutter = Math.round(Math.min(342, Math.max(254, width * 0.182)));
        const side = Math.floor((width - gutter) / 2);
        const top = Math.round(Math.min(38, h * 0.05));
        const avail = Math.max(240, h - 60);
        const y = top / avail,
            dy = 1 - y;
        const frac = side / width;
        get(three ? "video" : "mainView").setVisible(false);
        for (const id of [
            "compassMain",
            "compassLook",
            "mainTimeDisplay",
            "labelMainViewPVS",
            "labelMainViewTerrain",
            "videoInfo",
        ])
            get(id)?.setVisible(false);
        for (const [view, left] of [
            [three ? "mainView" : "video", 0],
            ["lookView", 1 - frac],
        ]) {
            api("setViewPosition", { view, left, top: y, width: frac, height: dy, visible: true });
        }
        panel.style.left = side + "px";
        panel.style.width = width - 2 * side + "px";
        titles.forEach((v, i) => {
            v.style.width = side + "px";
            v.style.left = (i ? width - side : 0) + "px";
            v.style.height = top + "px";
        });
        request();
    }
    const panel = document.createElement("aside");
    panel.id = "gimbalLab";
    panel.setAttribute("aria-label", "Gimbal cloud and flight controls");
    const titles = ["NAVY RECORDING", "SITREC LOOK VIEW"].map((label, i) => {
        const v = document.createElement("div");
        v.style.cssText =
            "position:fixed;z-index:22;display:flex;align-items:center;justify-content:space-between;top:26px;background:#0c1822;font:600 12px system-ui;letter-spacing:.09em;color:" +
            (i ? "#ffcc89" : "#89ded4") +
            ";padding:0 18px;box-sizing:border-box;pointer-events:none";
        v.innerHTML =
            "<span>" +
            label +
            '</span><span style="font:12px system-ui;color:#ccd6df;letter-spacing:0">' +
            (i ? "Simulated clouds  ·  target proxy" : "428 × 428   ·   29.97 fps") +
            "</span>";
        document.body.append(v);
        return v;
    });
    panel.innerHTML = `<style>
#gimbalLab{position:fixed;top:26px;bottom:34px;z-index:23;box-sizing:border-box;border-inline:1px solid #374655;
background:#101d29;color:#e6eef6;font:13px/1.36 -apple-system,system-ui,sans-serif;overflow:auto;padding:10px 14px;scrollbar-color:#526578 #101d29;scrollbar-width:thin;font-variant-numeric:tabular-nums}
#gimbalLab [hidden]{display:none!important}#gimbalLab *{box-sizing:border-box}#gimbalLab h2{color:#f6fbff;font:650 18px system-ui;margin:0}
#gimbalLab small{color:#afbfce;font:12px/1.4 system-ui;display:block}
#gimbalLab summary,#gimbalLab h3{color:#82ded1;cursor:pointer;letter-spacing:.08em;font:600 11px system-ui;text-transform:uppercase;margin:8px 0 4px}
#gimbalLab label,#gimbalLab .row{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:3px 0;min-height:21px}
#gimbalLab select,#gimbalLab button,#gimbalLab input{font:12px system-ui;color:#f2f6fc;background:#1a2c3e;border:1px solid #435568;border-radius:5px;min-height:25px;padding:2px 5px;min-width:0;cursor:pointer}
#gimbalLab input{width:83px;text-align:right;cursor:text}#gimbalLab select{max-width:67%}#gimbalLab button:hover,#gimbalLab select:hover{background:#28455e}
#gimbalLab strong{color:#ffd294;font-weight:600}#gimbalLab .score{background:#09141e;padding:7px 10px;margin:9px -5px;border-radius:5px}
#gimbalLab .score .row{margin:0}#gimbalLab details{padding:0 0 4px;border-bottom:1px solid #314153}
#gimbalLab output{display:block;color:#e7f0f7;margin:6px 0;line-height:1.5}#gimbalLab .sep{color:#b3c6d6;font-size:12px}
@media(max-width:1450px){#gimbalLab{padding:8px 10px;font-size:12px}#gimbalLab select{max-width:62%}}
#gimbalLab button[aria-pressed=true]{color:#101d29;background:#87dfce}
#gimbalLab button:focus-visible,#gimbalLab select:focus-visible{outline:2px solid #87dfce}
#gimbalLab button:disabled{opacity:.58}
</style>
<div class="row"><h2>Gimbal Lab</h2><button id="reset" title="Restore model defaults">Reset</button><button id="closeLab" aria-label="Close Gimbal Lab" title="Close lab and keep reference tracks">✕</button></div>
<div class="row"><button id="perspective" aria-pressed="true">Video</button><button id="fieldView" aria-pressed="false">Cloud field</button><button id="world" aria-pressed="false" title="Use normal Sitrec navigation with the paths, frustum and clouds on the globe">World</button></div>
<div class="row"><button id="color" aria-pressed="false">Cloud IDs</button><button id="overview" title="Close-up orbit of the entire bank">Orbit</button><button id="fly" title="Move from the Look camera to an overhead view of the same 3D cloud field" style="flex:1">Fly overhead</button></div>
<div id="worldControls" hidden>
<div class="row"><button id="tour" style="flex:1" title="Follow the Look rays into the cloud bank and pull back to both flight paths">Play flyout</button><button id="manual" hidden>Free camera</button><button id="worldMovie">Save MP4</button></div>
<small id="tourStatus" role="status"></small>
<div class="row"><button id="region">Coast</button><button id="allWorld">Paths</button><button id="jetWorld">Jet</button><button id="cloudWorld">Clouds</button></div>
<div class="row"><button id="mapLight" aria-pressed="true">Map light</button><small>192–290 km downrange</small></div>
<small><span style="color:#00edff">Platform</span> · <span style="color:#ff79bf">Target</span> · <span style="color:#ffce78">Look frustum</span><br><span id="navHint">Normal Main View navigation</span></small>
</div>
<small>24 Jan 2015 · 19:00 EST · assumed<br>31.75° N, 77° W · 0.35° field</small>
<div id="routes"></div>
<div class="score"><output id="live"></output><div id="scores"></div></div>
<details open><summary>Cloud structure</summary><div id="cloud"></div>
<div id="cross"><div class="row"><span>Section</span><b id="km"></b></div>
<input type="range" min="192" max="290" step="1" id="cut" style="width:100%;margin:0;accent-color:#88daca">
<small id="depthKey"></small><small id="visibleIDs" hidden></small><div class="row"><button id="trace">Trace pixel</button><span class="sep">Modeled depth</span></div>
<div id="regionInfo" class="row" hidden><strong id="dominant"></strong><button id="isolate">Isolate</button></div>
<div id="probeBox" hidden><small>Click in the Look View. Line width shows local density.</small>
<canvas id="probeGraph" width="594" height="84" style="display:block;width:100%;margin-top:5px"></canvas>
<div class="row"><small>192 km</small><small>Optical depth</small><small>290 km</small></div>
<small id="probeInfo"></small><button id="centerRay">Move cut to mean</button></div></div></details>
<details><summary>Wind · from true north</summary><div id="winds"></div></details>
<details><summary>Observer flight</summary><div id="jet"></div></details>
<details><summary>Heights and refraction</summary><div id="layer"></div><div class="row"><button id="heights" title="Try approximate height offsets at the assumed range">Try height offsets</button><button id="original">Base heights</button></div></details>
<details><summary>Appearance</summary><div id="display"></div></details>
<div class="row"><button id="jump">Frame 600</button><button id="late">Frame 1000</button><button id="exit" title="Show original reference tracks on the map">Map</button></div>
<div class="row"><button id="save">Save trial</button><button id="load">Load</button><button id="movie">Save MP4</button></div><small id="report" role="status"></small>
<small id="hint">Use the Sitrec timeline. Motion comes from a cloud-derived sweep. Cloud brightness was estimated from 53 images.</small>`;
    document.body.append(panel);
    const el = (id) => panel.querySelector("#" + id);
    const pick = document.createElement("div");
    pick.style.cssText = "position:fixed;z-index:25;cursor:crosshair;display:none;touch-action:none";
    pick.innerHTML =
        '<div style="position:absolute;height:16px;width:16px;transform:translate(-50%,-50%);border:2px solid #ffbd56;box-shadow:0 0 0 1px #08121f;border-radius:50%;pointer-events:none"></div>';
    document.body.append(pick);
    pick.onpointerdown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const r = pick.getBoundingClientRect(),
            clamp = (n) => Math.min(427, Math.max(0, Math.floor(n)));
        if (regionPin) {
            unpin();
            sync();
        }
        probe.u = clamp(((e.clientX - r.left) * 428) / r.width);
        probe.v = clamp(((e.clientY - r.top) * 428) / r.height);
        request();
    };
    function showProbe(on) {
        if (!on) unpin();
        probe.on = on;
        el("regionInfo").hidden = !on || !isTagged();
        pick.style.display = on ? "block" : "none";
        el("probeBox").hidden = !on;
        el("trace").textContent = on ? "Hide ray" : "Trace pixel";
        if (on && !three) perspective(true);
        request();
    }
    el("trace").onclick = () => showProbe(!probe.on);
    el("centerRay").onclick = () => {
        if (probe.last?.mean) {
            bankView.reset();
            set({ cut: Math.round(probe.last.mean) });
        }
    };
    function unpin() {
        if (priorOrbit) Object.assign(bankView.orbit, priorOrbit);
        regionPin = priorOrbit = null;
    }
    el("isolate").onclick = () => {
        if (regionPin) {
            unpin();
            sync();
        } else {
            const top = probe.last?.winner;
            if (!top) return;
            regionPin = { ...top };
            titles[0].lastChild.textContent = "Cloud #" + top.number + " · " + top.y.toFixed(1) + " km";
            priorOrbit = { ...bankView.orbit };
            Object.assign(bankView.orbit, { pan: 0, along: 0, range: 4.6, yaw: 0.93, pitch: 0.33 });
        }
        request();
    };
    function prepareRegions() {
        if (regions || regionTask) return;
        el("depthKey").textContent = "Loading cloud IDs…";
        regionTask = loadIDs()
            .then((r) => {
                if (disposed) {
                    r.dispose();
                    return;
                }
                regions = r;
                sync();
                request();
            })
            .catch((e) => {
                regionTask = null;
                if (disposed) return;
                p.part = "all";
                sync();
                request();
                el("depthKey").textContent = "Cloud IDs unavailable. Select again to retry. " + e.message;
            });
    }
    const controls = {};
    function control(host, key, label, spec) {
        const row = document.createElement("label");
        row.textContent = label;
        const number = Array.isArray(spec);
        const input = document.createElement(number ? "input" : "select");
        if (number) {
            input.type = "number";
            [input.min, input.max, input.step] = spec;
        } else for (const [id, name] of Object.entries(spec)) input.add(new Option(name, id));
        controls[key] = input;
        input.onchange = () => {
            if (number && !Number.isFinite(input.valueAsNumber)) {
                sync();
                return;
            }
            set({ [key]: number ? Math.min(spec[1], Math.max(spec[0], input.valueAsNumber)) : input.value });
        };
        row.append(input);
        el(host).append(row);
    }
    control("routes", "path", "Target", {
        Level50: "50 NM · variable turn",
        Turn50: "50 NM · steady turn",
        Gentle31: "31 NM · gentle turn",
        Speed32: "32 NM · 340 kt",
        Level32: "32 NM · 340 kt level",
        Straight30: "30 NM · straight",
        Near8: "8 NM · near turn",
        Turn32: "32 NM · steady turn",
        Straight29: "29 NM · altitude arc",
        Flexible50: "50 NM · flexible",
    });
    control("routes", "aim", "Aim", { sweep: "Cloud sweep", follow: "Track target center", bumps: "Track + bumps" });
    controls.aim.title =
        "Track + bumps replays the target’s measured displacement from its usual position. It moves the whole view.";
    control("routes", "marker", "Target mark", {
        shape: "Recorded ellipse",
        spot: "Thermal dot",
        ring: "Ring",
        none: "Clouds only",
    });
    control("routes", "hud", "ATFLIR", { on: "On", off: "Off" });
    control("winds", "jet", "Jet wind · kt", [0, 200, 1]);
    control("winds", "jetFrom", "Jet from · °", [0, 360, 0.1]);
    control("winds", "cloud", "Cloud wind · kt", [0, 200, 1]);
    control("winds", "cloudFrom", "Cloud from · °", [0, 360, 0.1]);
    control("jet", "force", "Side force", {
        linear: "Linear · fitted",
        spline: "16 knots · fitted",
        original: "Fixed · 1.07%",
        none: "None",
    });
    control("jet", "pitch", "Pitch change · °", [-5, 6, 0.1]);
    control("jet", "heading", "Start heading Δ · °", [-20, 20, 0.1]);
    control("jet", "bank", "Bank change · °", [-5, 5, 0.1]);
    control("jet", "speed", "TAS change · kt", [-80, 80, 1]);
    control("jet", "alt", "Aircraft altitude · ft", [20000, 30000, 10]);
    control("layer", "optics", "Refraction", {
        standard: "7/6 Earth",
        straight: "Straight rays",
        jax: "Jacksonville proxy",
        offshore: "Offshore proxy",
    });
    control("layer", "layer", "Cloud height · ft", [500, 21000, 10]);
    control("layer", "targetUp", "Target height Δ · m", [-400, 500, 0.5]);
    control("layer", "relief", "Undulation · m", [0, 750, 5]);
    control("layer", "spread", "Depth above base · m", [0, 1200, 5]);
    control("cloud", "field", "Model", { bank: "3D volume", wide: "Single height", study: "Earlier field" });
    control("cloud", "part", "Look View", {
        all: "Thermal",
        ids: "Cloud IDs",
        color: "Depth color",
        near: "In front of cut",
        far: "Behind cut",
        slice: "10 km slice",
    });
    control("cloud", "thickness", "Thickness ×", [0.25, 3, 0.05]);
    control("display", "inspectOpacity", "Orbit opacity ×", [1, 400, 5]);
    controls.cut = el("cut");
    el("cut").oninput = () => {
        p.cut = +el("cut").value;
        sync();
        request();
    };
    el("cut").onchange = () => set({ cut: +el("cut").value });
    control("display", "grain", "Sensor grain", [0, 2, 0.1]);
    control("display", "contrast", "Cloud contrast", [0.1, 4, 0.1]);
    function sync() {
        for (const [k, input] of Object.entries(controls))
            input.value = typeof p[k] === "number" ? +p[k].toFixed(2) : p[k];
        const useVol = p.field === "bank";
        el("color").setAttribute("aria-pressed", String(useVol && p.part === "ids"));
        el("movie").disabled = !!(useVol && p.part === "ids" && !regions) || (!useVol && three);
        el("movie").title =
            !useVol && three ? "Choose Video or the 3D volume first." : "Export both panes, frames 0–1030";
        if (!useVol && probe.on) showProbe(false);
        for (const k of ["thickness", "part", "inspectOpacity"]) controls[k].parentElement.hidden = !useVol;
        for (const k of ["relief", "spread"]) controls[k].parentElement.hidden = useVol;
        el("cross").hidden = !useVol;
        el("km").textContent = p.cut + " km";
        el("depthKey").innerHTML =
            p.part === "color"
                ? '<span style="color:#ffbd77">Near · 217 km</span> &nbsp; → &nbsp; <span style="color:#61daff">Far · 263 km</span>'
                : p.part === "all"
                  ? "Orbit center for 3D clouds. Use a cut to isolate depth."
                  : p.part === "slice"
                    ? "Only density within 5 km of this cut."
                    : "Both panes keep the selected side of this cut.";
        if (!useVol || p.part !== "ids") unpin();
        if (useVol && p.part === "ids") {
            if (!regions) {
                el("depthKey").textContent = "Loading cloud IDs…";
                prepareRegions();
            } else
                el("depthKey").textContent =
                    "Color shows the strongest cloud along each ray. Trace a pixel to isolate a cloud.";
        }
        el("visibleIDs").hidden = !three || !isTagged();
        el("regionInfo").hidden = !probe.on || !isTagged();
        el("movie").hidden = worldOn;
        if (worldOn && !useVol) {
            perspective(true);
            return;
        }
        if (worldOn) {
            titles[0].lastChild.textContent = world?.tour
                ? "World flyout  ·  synchronized"
                : "World  ·  modeled cloud bank";
            el("worldMovie").disabled = el("movie").disabled;
        } else if (three) {
            bankView.enable(useVol);
            volume.obj.visible = !useVol;
            titles[0].lastChild.textContent = useVol
                ? "Volume  ·  orbit at " + p.cut + " km"
                : "Spheres  ·  approximate map";
        }
        titles[1].lastChild.textContent =
            p.marker === "shape"
                ? p.aim === "bumps"
                    ? "Replayed offsets  ·  measured shape"
                    : "Modeled center  ·  measured shape"
                : p.marker === "none"
                  ? "Clouds only"
                  : "Simulated clouds  ·  target proxy";
        el("heights").disabled = p.optics === "standard";
    }
    function stats() {
        const out = M.score(p, f);
        lab.score = out;
        const v = p.field === "bank" ? M.volumeScore(p, f) : null;
        if (v) out.volume = v;
        const line = (label, value) =>
            '<div class="row"><span>' + label + "</span><strong>" + value + "</strong></div>";
        el("scores").innerHTML =
            (p.aim === "bumps"
                ? line("Target motion", "Replayed")
                : line("Target RMS", out.target.toFixed(2) + " px")) +
            line(
                v ? "Volume flow RMS" : "Layer motion RMS",
                v
                    ? v.n
                        ? v.rms.toFixed(2) + " px"
                        : "No crossings"
                    : out.n
                      ? out.cloud.toFixed(2) + " px"
                      : "No crossings",
            ) +
            line("Patches scored", (v ? v.n : out.n) + " / " + D.matches.length) +
            line("Az ±0.5° / ±0.6°", out.counts.join(" / ") + " of 172");
        const pointing = {
            sweep: "Bearing from cloud motion, fixed 2.45° down. ",
            follow: "Target centered by construction. Both angles follow the modeled path. ",
            bumps: "Both angles follow the modeled path with the recorded target excursions added. These can include changes in shape and measurement noise. ",
        };
        el("hint").textContent =
            pointing[p.aim] +
            (v
                ? "Flow is weighted by cloud optical depth. Brightness uses the recording."
                : (p.relief || p.spread ? "Layer RMS uses the reference surface only. " : "") +
                  (p.optics === "standard"
                      ? "Brightness uses 53 images. Layer RMS scores motion on the nominal surface."
                      : p.optics === "straight"
                        ? "No atmospheric bending."
                        : "Approximate effective radii at the reference distances."));
    }
    function set(changes) {
        Object.assign(p, changes);
        if (three && changes.field && p.field !== "bank" && !worldOn) volume.aim();
        f = M.flight(p);
        hud.setVisible(p.hud === "on");
        sync();
        stats();
        request();
    }
    function stop() {
        if (disposed) return;
        disposed = true;
        closeFlyout?.();
        look.renderTargetAndEffects = orig.render;
        camNode.update = orig.update;
        window.removeEventListener("resize", layout);
        pick.remove();
        back.remove();
        panel.remove();
        titles.forEach((v) => v.remove());
        for (const [n, v] of helpers) n.show(v);
        if (worldOn) {
            if (lighting) lighting.noMainLighting = beforeLight;
            for (const [n, v] of references) n.show(v);
        }
        main.preRenderFunction = previousRender;
        world?.dispose();
        regions?.dispose();
        bankView.dispose();
        volume?.dispose();
        useHUD(false);
        gpu.dispose();
        for (const spec of saved) api("setViewPosition", spec);
        if (Globals.gimbalLab === lab) delete Globals.gimbalLab;
        request();
    }
    const lab = {
        stop,
        show() {
            if (panel.hidden) mapMode(false);
            panel.scrollTop = 0;
        },
        score: null,
    };

    el("perspective").onclick = () => perspective(false);
    el("reset").onclick = () => {
        showProbe(false);
        bankView.reset();
        set(M.defaults);
    };
    el("original").onclick = () => set({ layer: 3100, targetUp: 0 });
    el("heights").onclick = () => {
        const height = (R, s) => s * s * 0.5 * (1 / R - 1 / D.R);
        const targetUp = height(M.radius(p, false), Math.hypot(...D.paths[p.path][0]));
        set({ layer: Math.round(3100 + height(M.radius(p, true), 231000) / 0.3048), targetUp: +targetUp.toFixed(2) });
    };
    for (const [key, i] of [
        ["jump", 600],
        ["late", 1000],
    ]) {
        el(key).onclick = () => {
            par.paused = true;
            api("setFrame", { frame: i });
        };
    }
    el("fly").onclick = flyout;
    el("tour").onclick = () => startTour(true).catch((error) => (el("tourStatus").textContent = error.message));
    el("manual").onclick = endTour;
    el("worldMovie").onclick = () => el("movie").onclick();
    el("world").onclick = () => worldView();
    el("region").onclick = () => worldView("region");
    el("mapLight").onclick = () => {
        mapLight = !mapLight;
        lighting.noMainLighting = mapLight;
        el("mapLight").setAttribute("aria-pressed", String(mapLight));
        request();
    };
    el("mapLight").disabled = !lighting;
    el("fieldView").onclick = () => {
        perspective(true);
    };
    el("jetWorld").onclick = () => worldView("jet");
    el("cloudWorld").onclick = () => worldView("cloud");
    el("allWorld").onclick = () => worldView("scene");
    el("closeLab").onclick = stop;
    function overview() {
        unpin();
        Object.assign(bankView.orbit, { yaw: 0.12, pitch: 0.24, range: 43, pan: 0, along: 0 });
        panel.querySelector("details").open = true;
        if (!three || worldOn) perspective(true);
        sync();
        request();
    }
    el("overview").onclick = () => {
        if (p.field !== "bank") set({ field: "bank" });
        overview();
    };
    el("color").onclick = () => {
        if (isTagged()) {
            showProbe(false);
            set({ part: "all" });
            return;
        }
        if (!three) overview();
        set({ field: "bank", part: "ids" });
        showProbe(true);
    };
    let cancelExport = null;
    el("movie").onclick = async () => {
        if (cancelExport) {
            cancelExport();
            return;
        }
        let cancelled = false;
        cancelExport = () => {
            cancelled = true;
        };
        const inWorld = worldOn;
        const report = el(inWorld ? "tourStatus" : "report");
        const button = el(inWorld ? "worldMovie" : "movie");
        const initialFrame = frame();
        par.paused = true;
        const state = JSON.stringify({
            p,
            orbit: bankView.orbit,
            pin: regionPin?.id,
            three,
            ray: [probe.on, probe.u, probe.v],
        });
        const cancelledOrChanged = () =>
            cancelled ||
            disposed ||
            panel.hidden ||
            worldOn !== inWorld ||
            (inWorld && !world?.tour) ||
            !par.paused ||
            state !==
                JSON.stringify({
                    p,
                    orbit: bankView.orbit,
                    pin: regionPin?.id,
                    three,
                    ray: [probe.on, probe.u, probe.v],
                });
        button.textContent = "Cancel";
        report.textContent = "Preparing MP4…";
        const resumeFree = inWorld && !world.tour;
        try {
            if (inWorld) await startTour(false);
            if (cancelledOrChanged()) throw new DOMException("Cancelled", "AbortError");
            const { saveMovie } = await import(/* webpackChunkName: "gimbal-movie" */ "./Movie");
            if (cancelledOrChanged() || frame() !== initialFrame) throw new DOMException("Cancelled", "AbortError");
            const result = await saveMovie({
                look,
                hud,
                video,
                bank: three && !inWorld ? bankView : null,
                globe: inWorld ? { world, main, flight: f, scene: D } : null,
                p,
                cancelled: cancelledOrChanged,
                progress: (i) => (report.textContent = "Rendering frame " + i + " of 1031…"),
            });
            report.textContent = result
                ? "Saved " + result.totalFrames + " frames as " + result.filename.split(".").pop().toUpperCase() + "."
                : "Export stopped.";
        } catch (error) {
            report.textContent = error.name === "AbortError" ? "Export stopped." : error.message;
        } finally {
            cancelExport = null;
            button.textContent = "Save MP4";
            if (resumeFree && !disposed) endTour();
            if (!disposed) request();
        }
    };
    el("load").onclick = () => {
        const file = document.createElement("input");
        file.type = "file";
        file.accept = ".json";
        file.onchange = async () => {
            try {
                const trial = JSON.parse(await file.files[0].text());
                const values = trial.settings;
                if (trial.start !== D.start || !Number.isInteger(trial.frame) || trial.frame < 0 || trial.frame > 1030)
                    throw Error();
                const next = {};
                for (const [k, input] of Object.entries(controls)) {
                    const v = values[k] ?? M.defaults[k];
                    if (
                        ["range", "number"].includes(input.type)
                            ? !Number.isFinite(v) || v < +input.min || v > +input.max
                            : ![...input.options].some((o) => o.value === v)
                    )
                        throw Error();
                    next[k] = v;
                }
                const v = trial.view;
                if (v) {
                    if (v.world && v.camera) {
                        for (const key of ["position", "up", "quaternion", "target"]) {
                            const values = v.camera[key];
                            if (
                                !Array.isArray(values) ||
                                values.length !== (key === "quaternion" ? 4 : 3) ||
                                !values.every((n) => Number.isFinite(n) && Math.abs(n) < 1e10) ||
                                Math.hypot(...values) < 1e-8
                            )
                                throw Error();
                        }
                        if (
                            !Number.isFinite(v.camera.fov) ||
                            v.camera.fov <= 0 ||
                            v.camera.fov >= 180 ||
                            typeof v.camera.mapLight !== "boolean"
                        )
                            throw Error();
                    }
                    if (![v.u, v.v].every((n) => Number.isInteger(n) && n >= 0 && n < 428)) throw Error();
                    for (const k of Object.keys(bankView.orbit))
                        if (!Number.isFinite(v.orbit[k]) || Math.abs(v.orbit[k]) > 1e5) throw Error();
                    if (v.orbit.range < 0.65 || v.orbit.range > 115 || v.orbit.pitch < 0.035 || v.orbit.pitch > 1.55)
                        throw Error();
                }
                unpin();
                par.paused = true;
                set(next);
                api("setFrame", { frame: trial.frame });
                if (v) {
                    for (const k of Object.keys(bankView.orbit)) bankView.orbit[k] = v.orbit[k];
                    probe.u = v.u;
                    probe.v = v.v;
                    if (v.world) {
                        await worldView();
                        if (worldOn && v.camera) restoreWorldCamera(v.camera);
                    } else perspective(!!v.three);
                    showProbe(!!v.trace && !!v.three && next.field === "bank");
                }
                el("report").textContent = "Trial loaded.";
            } catch {
                el("hint").textContent = "Please select a JSON trial saved by this version of the Gimbal lab.";
            }
        };
        file.click();
    };
    el("save").onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
            new Blob(
                [
                    JSON.stringify(
                        {
                            settings: p,
                            score: lab.score,
                            frame: frame(),
                            start: D.start,
                            view: {
                                three,
                                world: worldOn,
                                camera: worldOn ? worldCamera() : undefined,
                                orbit: priorOrbit || bankView.orbit,
                                u: probe.u,
                                v: probe.v,
                                trace: probe.on,
                            },
                        },
                        null,
                        2,
                    ),
                ],
                { type: "application/json" },
            ),
        );
        a.download = "Gimbal-" + p.path + "-" + frame() + ".json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    const back = document.createElement("button");
    back.textContent = "Back to Gimbal";
    back.style.cssText =
        "display:none;position:fixed;top:42px;left:16px;padding:8px 12px;border:1px solid #9dddd7;border-radius:5px;background:#13293a;color:white;z-index:25;font:13px system-ui";
    document.body.append(back);
    let restoreThree = false,
        restoreProbe = false,
        restoreWorld = false;
    function mapMode(on) {
        if (on) {
            restoreThree = three;
            restoreProbe = probe.on;
            restoreWorld = worldOn;
        }
        if (on && three) perspective(false);
        useHUD(!on);
        panel.hidden = on;
        back.style.display = on ? "block" : "none";
        titles.forEach((v) => (v.style.display = on ? "none" : "flex"));
        if (on) {
            look.renderTargetAndEffects = orig.render;
            camNode.update = orig.update;
            window.removeEventListener("resize", layout);
            for (const spec of saved) api("setViewPosition", spec);
            if (native.includes(p.path)) {
                menu("target", "Target Track", p.path);
                for (const name of native) menu("objects", name + "/Visible", name === p.path);
            }
            request();
        } else {
            look.renderTargetAndEffects = pass;
            camNode.update = update;
            window.addEventListener("resize", layout);
            layout();
            if (restoreWorld) worldView();
            else if (restoreThree) perspective(true);
            if (restoreProbe) showProbe(true);
        }
    }
    el("exit").onclick = () => mapMode(true);
    back.onclick = () => mapMode(false);
    panel.addEventListener("keydown", (e) => e.stopPropagation());
    panel.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
    camNode.update = function (i, ...args) {
        orig.update.call(this, i, ...args);
        if (Number.isInteger(i) && i >= 0 && i < 1031) apply(i);
    };
    look.renderTargetAndEffects = function () {
        if (this._lastSyncedRendererWidth !== this.widthDiv || this._lastSyncedRendererHeight !== this.heightDiv) {
            this.renderer.setSize(this.widthDiv, this.heightDiv, false);
            this._lastSyncedRendererWidth = this.widthDiv;
            this._lastSyncedRendererHeight = this.heightDiv;
        }
        const i = frame(),
            s = apply(i);
        if (hud.visible !== (p.hud === "on")) {
            p.hud = hud.visible ? "on" : "off";
            controls.hud.value = p.hud;
        }
        const pr = M.project(s, p, [readAxis(0), readAxis(1, -1), readAxis(2, -1)]);
        gpu.render(i, pr, p);
        const fix = (x) => x.toFixed(2);
        const { tas, gs } = targetSpeed(D, p.path, i);
        el("live").innerHTML =
            "<b>Frame " +
            i +
            "</b> · " +
            fix(i / S.fps) +
            " s · " +
            fix(s.range / 1852) +
            " NM<br>Az " +
            fix(s.az) +
            "° · " +
            s.down.toFixed(4) +
            "° down · " +
            (p.aim === "bumps" ? "replay" : fix(pr.error) + " px") +
            '<br><span class="sep">Nose ' +
            fix(s.heading) +
            "° · pitch " +
            fix(s.pitch) +
            "°</span><br>Target " +
            Math.round(tas) +
            " KTAS · " +
            Math.round(gs) +
            " kt GS";
    };
    const pass = look.renderTargetAndEffects,
        update = camNode.update;
    window.addEventListener("resize", layout);
    layout();
    sync();
    stats();
    request();
    return lab;
}
