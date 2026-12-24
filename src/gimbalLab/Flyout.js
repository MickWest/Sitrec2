import { cloudToneGL } from "./CloudTone";

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const plus = (a, b, s = 1) => a.map((x, k) => x + b[k] * s);
const scale = (a, s) => a.map((x) => x * s);
const cross = (a, b) => a.map((_, k) => a[(k + 1) % 3] * b[(k + 2) % 3] - b[(k + 1) % 3] * a[(k + 2) % 3]);
const mix = (a, b, t) => a + (b - a) * t;
const ramp = (t, a, b) => {
    const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
};
const length = 18;

// Cloud-rest coordinates in km. The wireframe stays attached to the recorded
// camera pose. Only the inspection camera changes during the flyout.
export function flyCamera({ origin, axes, focal }, time) {
    const [right, down, dir] = axes;
    const crossSection = (y) => {
        const points = [];
        for (const [u, v] of [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
        ]) {
            const r = plus(plus(dir, right, (u * 214) / focal), down, (v * 214) / focal);
            points.push(plus(origin, r, (y - origin[1]) / r[1]));
        }
        return points;
    };
    const anchor = (235 - origin[1]) / dir[1];
    const aim = plus(origin, dir, anchor);
    const travel = ramp(time, 2.3, 8.1),
        turn = ramp(time, 4.1, 10.1),
        rise = ramp(time, 11, 16);
    const az = Math.atan2(dir[0], dir[1]) * (1 - turn);
    const tilt = mix(-Math.asin(dir[2]), Math.PI / 2, turn);
    const forward = [Math.sin(az) * Math.cos(tilt), Math.cos(az) * Math.cos(tilt), -Math.sin(tilt)];
    const level = [Math.cos(az), -Math.sin(az), 0],
        vertical = cross(level, forward);
    const roll = Math.atan2(dot(right, vertical), dot(right, level)) * (1 - ramp(time, 2.3, 6));
    const x = plus(scale(level, Math.cos(roll)), vertical, Math.sin(roll)),
        up = cross(x, forward);
    const range = anchor * (14 / anchor) ** travel * (414 / 14) ** rise;
    const width = (428 / focal) * anchor * (11 / ((428 / focal) * anchor)) ** travel * (330 / 11) ** rise;
    const center = aim.map((v, i) => mix(v, [origin[0] / 2, 145, -2][i], rise));
    const eye = plus(center, forward, -range);
    const span = width / range;
    function project(point) {
        const v = plus(point, eye, -1);
        const d = dot(v, forward);
        return d <= 0 ? null : [0.5 + dot(v, x) / (d * span), 0.5 - dot(v, up) / (d * span)];
    }
    return { eye, forward, right: x, up, span, width, project, crossSection, travel, turn, rise };
}

function volumePass(gl, params) {
    const { sampleTagGL, paletteGL, regions, volumeTexture, visible } = params;
    const program = gl.createProgram();
    const vertex = `
        out vec2 uv;
        void main(){
            uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
            gl_Position=vec4(uv*2.-1.,0.,1.);
        }`;
    const fragment = `
        uniform highp sampler3D mass;
        uniform highp sampler2D visibleIDs;
        ${sampleTagGL}
        ${paletteGL}
        uniform vec3 eye,forward,right,up;
        uniform float span,R,dh,thick,travel,turn,fade;
        uniform vec2 tone;
        ${cloudToneGL}
        in vec2 uv;
        out vec4 color;
        void main(){
            vec2 d=(uv-.5)*span;
            vec3 ray=normalize(forward+right*d.x+up*d.y);
            // Clip the ray against the whole curved bank. Use the same
            // downrange samples as the Look View until the observer moves.
            vec3 safeRay=ray+vec3(1.e-9);
            vec3 a=(vec3(-10.23,192.,-9.)-eye)/safeRay;
            vec3 b=(vec3(10.23,290.15,8.)-eye)/safeRay;
            vec3 lo=min(a,b),hi=max(a,b);
            float t0=max(0.,max(lo.x,max(lo.y,lo.z))),t1=min(hi.x,min(hi.y,hi.z));
            vec3 sky=mix(vec3(.042,.092,.148),vec3(.095,.18,.25),uv.y);
            float tau=0.,best=0.,run=0.,alpha=0.,trans=1.;
            int last=0,dominant=0;
            vec3 light=vec3(0.);
            if(t1>t0){
                float dt=max((t1-t0)/880.,min(.13/max(.0001,abs(ray.y)),.016/max(.0001,abs(ray.z+ray.y*.032))));
                if(turn<.001){
                    dt=.13/ray.y;
                    t0=(192.-eye.y)/ray.y+ceil(max(0.,t0-(192.-eye.y)/ray.y)/dt-.001)*dt;
                }else t0+=dt*.5;
                for(int j=0;j<882;j++){
                    float t=t0+float(j)*dt;
                    if(t>t1)break;
                    vec3 p=eye+ray*t;
                    float r=R+p.z,rr=dot(p.xy,p.xy);
                    float h=p.z+rr/(r+sqrt(r*r+rr));
                    float z=.945+(h-.945-dh)/thick;
                    vec3 st=vec3((p.x+10.23)/.020,(z-.420)/.014,(p.y-191.740)/.130);
                    if(st.y<0.||st.y>=79.||st.x<0.||st.x>=1023.)continue;
                    float q=textureLod(mass,(st+.5)/vec3(1024.,80.,760.),0.).r*dt/.130;
                    int tag=tagAt(st);
                    if(regionMode>0&&tag!=regionMode)continue;
                    run=(tag==last?run:0.)+q;last=tag;
                    if(tag>0&&run>best){best=run;dominant=tag;}
                    tau+=q;
                    if(q<=0.)continue;
                    float absorb=1.-exp(-q*mix(2.,165.,turn));
                    if(texelFetch(visibleIDs,ivec2(tag>>3,0),0).r<.5){
                        float old=trans;
                        trans*=1.-absorb;
                        absorb=.1*old*absorb/(.9+.1*old);
                    }
                    vec3 shade=tagTint(tag)*(.66+.34*smoothstep(.6,1.12,z));
                    light+=shade*(1.-alpha)*absorb;
                    alpha+=(1.-alpha)*absorb;
                }
            }
            float density=cloudSignal(tau);
            vec3 tagged=mix(vec3(.022,.047,.082),tagTint(dominant),1.-exp(-density*1.33));
            vec3 ir=vec3(cloudGray(tone,density));
            vec3 volume=light+sky*(1.-alpha);
            color=vec4(mix(mix(ir,tagged,fade),volume,smoothstep(.0,.35,travel)),1.);
        }`;
    for (const [kind, src] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
    ]) {
        const shader = gl.createShader(kind);
        gl.shaderSource(shader, "#version 300 es\nprecision highp float;\n" + src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const U = (n) => gl.getUniformLocation(program, n);
    const tex = volumeTexture(gl);
    gl.useProgram(program);
    regions.bind(gl, program, params.pin);
    const flags = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, flags);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, 512, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 1, gl.RED, gl.UNSIGNED_BYTE, visible);
    gl.uniform1i(U("visibleIDs"), 4);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.uniform1i(U("mass"), 2);
    for (const k of ["R", "dh", "thick"]) gl.uniform1f(U(k), params[k]);
    gl.uniform2fv(U("tone"), params.tone);
    return {
        draw(pose, fade) {
            for (const k of ["eye", "right", "up", "forward"]) gl.uniform3fv(U(k), pose[k]);
            for (const k of ["span", "travel", "turn"]) gl.uniform1f(U(k), pose[k]);
            gl.uniform1f(U("fade"), fade);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
        dispose() {
            regions.release(gl);
            gl.deleteTexture(tex);
            gl.deleteTexture(flags);
            gl.deleteProgram(program);
        },
    };
}

export function makeFlyout(params) {
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 920;
    const c = canvas.getContext("2d", { alpha: false });
    const field = document.createElement("canvas");
    field.width = field.height = 750;
    const gl = field.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl) throw Error("WebGL 2 is required");
    const pass = volumePass(gl, params);
    const rim = "#ffce78",
        light = "#eaf5fc",
        mint = "#7ce1d4",
        grey = "#a4bbcc";
    const size = 788,
        x = 34,
        y = 94,
        pad = 862;
    function text(str, X, Y, font = 22, color = light, bold = 500) {
        c.fillStyle = color;
        c.font = bold + " " + font + "px system-ui";
        c.fillText(str, X, Y);
    }
    function draw(t) {
        const cam = flyCamera(params, t);
        const fade = params.ids ? 1 : ramp(t, 0.85, 1.75);
        c.fillStyle = "#071623";
        c.fillRect(0, 0, 1440, 920);
        text("GIMBAL   /   3D CLOUDS", x, 34, 17, mint, 700);
        text(
            t < 2.3
                ? "Through the Look camera"
                : t < 8
                  ? "Leaving the camera"
                  : t < 12
                    ? "Above the cloud field"
                    : "The full viewing cone",
            x,
            73,
            32,
            light,
            680,
        );
        text("FRAME  " + params.frame + "    /    TIME HELD", pad, 35, 17, mint, 700);
        text("Original Look View", pad, 73, 28, light, 660);
        pass.draw(cam, fade);
        c.drawImage(field, x, y, size, size);
        c.save();
        c.beginPath();
        c.rect(x, y, size, size);
        c.clip();
        const pt = (v) => {
            const p = cam.project(v);
            return p ? [x + size * p[0], y + size * p[1]] : null;
        };
        function line(a, b, w, color) {
            if (!a || !b) return;
            c.strokeStyle = color;
            c.lineWidth = w;
            c.beginPath();
            c.moveTo(...a);
            c.lineTo(...b);
            c.stroke();
        }
        function point(p, r, col) {
            c.fillStyle = col;
            c.beginPath();
            c.arc(...p, r, 0, Math.PI * 2);
            c.fill();
        }
        c.globalAlpha = ramp(t, 3, 4.6);
        const corners = cam.crossSection(290.15);
        const tip = pt(params.origin);
        for (let i = 0; i < 4; i++) {
            const end = pt(corners[i]);
            if (tip && end) line(tip, end, 1.65, rim);
            else {
                // A corner may be behind the traveling camera. Clip the line
                // in camera space before perspective division.
                const a = dot(plus(params.origin, cam.eye, -1), cam.forward);
                const b = dot(plus(corners[i], cam.eye, -1), cam.forward);
                if (a > 0 || b > 0) {
                    const clipped = pt(plus(params.origin, plus(corners[i], params.origin, -1), (0.01 - a) / (b - a)));
                    line(tip || clipped, end || clipped, 1.65, rim);
                }
            }
        }
        for (const depth of [192, 235, 290.15]) {
            const points = cam.crossSection(depth).map(pt);
            for (let i = 0; i < 4; i++) line(points[i], points[(i + 1) % 4], 2, rim);
        }
        if (cam.rise > 0.85 && tip) {
            c.globalAlpha = ramp(cam.rise, 0.85, 1);
            point(tip, 8, rim);
            point(tip, 3, "#071623");
            text("Look camera", tip[0] + 18, tip[1] + 7, 20, rim, 650);
            for (const [depth, label] of [
                [290.15, "290 km"],
                [192, "192 km"],
            ]) {
                const p = pt(cam.crossSection(depth)[1]);
                line([p[0] - 22, p[1]], [p[0] - 90, p[1]], 1.5, grey);
                text(label, p[0] - 179, p[1] + 6, 17, light);
            }
            const mid = pt(cam.crossSection(235)[1]);
            line([mid[0] + 26, mid[1]], [mid[0] + 87, mid[1]], 1.5, grey);
            text("Cloud volume", mid[0] + 99, mid[1] + 6, 19, mint, 600);
        }
        c.restore();
        c.strokeStyle = "#334656";
        c.lineWidth = 1;
        c.strokeRect(x, y, size, size);
        c.drawImage(params.reference, pad, y, 536, 536);
        c.strokeRect(pad, y, 536, 536);
        const scaleBar = cam.width >= 180 ? 50 : cam.width >= 45 ? 10 : cam.width >= 9 ? 2 : cam.width >= 3 ? 1 : 0.25;
        c.fillStyle = "#051320dc";
        c.fillRect(x + 10, y + size - 54, 123 + (scaleBar * size) / cam.width, 42);
        line([x + 24, y + size - 33], [x + 24 + (scaleBar * size) / cam.width, y + size - 33], 3, light);
        text(scaleBar + " km", x + 35 + (scaleBar * size) / cam.width, y + size - 26, 18);
        text("0.35° camera frustum", pad + 53, 680, 23, rim, 650);
        line([pad, 673], [pad + 39, 673], 3, rim);
        text("At 235 km, the field is about 1.44 km wide.", pad, 716, 21, light);
        text(
            t < 2.3
                ? "One frame, two views of the same model."
                : t < 11
                  ? "The inspection camera moves up and around."
                  : "The gold lines stay fixed to the original camera.",
            pad,
            770,
            20,
            light,
            580,
        );
        text("Colors identify regions of the fitted 3D clouds.", pad, 809, 20, grey);
        text("Other regions fade to 10% opacity.", pad, 841, 20, grey);
        text("Modeled depths   /   Illustrative shading", pad, 879, 18, mint, 600);
        c.fillStyle = "#233749";
        c.fillRect(x, 901, 1364, 3);
        c.fillStyle = mint;
        c.fillRect(x, 901, (1364 * t) / length, 3);
    }
    return {
        draw,
        canvas,
        dispose() {
            pass.dispose();
            gl.getExtension("WEBGL_lose_context")?.loseContext();
        },
    };
}

export function openFlyout(params) {
    const fly = makeFlyout(params);
    const modal = document.createElement("dialog");
    modal.style.cssText =
        "background:#071623;color:white;border:1px solid #55718b;padding:10px;border-radius:8px;max-width:96vw;max-height:96vh";
    modal.innerHTML = `<div style="display:flex;align-items:center;gap:10px;padding:6px;font:14px system-ui">
        <button>Pause</button><input type="range" aria-label="Inspection time" min="0" max="18" step="0.01" value="0" style="flex:1;accent-color:#7ce1d4">
        <button>Save flyout MP4</button><button>Close</button></div><div role="status"></div>`;
    const [play, save, close] = modal.querySelectorAll("button"),
        slider = modal.querySelector("input"),
        status = modal.lastChild;
    fly.canvas.style.cssText = "display:block;width:min(90vw,124vh,1440px);height:auto";
    modal.prepend(fly.canvas);
    document.body.append(modal);
    let id,
        playing = false,
        started = 0,
        disposed = false,
        exporting = false;
    function pause() {
        playing = false;
        cancelAnimationFrame(id);
        play.textContent = +slider.value >= length ? "Replay" : "Play";
    }
    function update() {
        if (disposed || !playing) return;
        const t = Math.min(length, (performance.now() - started) / 1000);
        slider.value = t;
        fly.draw(t);
        if (t === length) pause();
        else id = requestAnimationFrame(update);
    }
    play.onclick = () => {
        if (playing) return pause();
        if (+slider.value >= length) slider.value = 0;
        playing = true;
        started = performance.now() - 1000 * slider.value;
        play.textContent = "Pause";
        update();
    };
    slider.oninput = () => {
        pause();
        fly.draw(+slider.value);
    };
    save.onclick = async () => {
        if (exporting) return;
        pause();
        exporting = play.disabled = slider.disabled = save.disabled = true;
        try {
            const { exportLabVideo } = await import(/* webpackChunkName: "gimbal-movie" */ "./Movie");
            if (disposed) return;
            const fps = 30,
                frames = length * fps;
            const result = await exportLabVideo({
                canvas: fly.canvas,
                frames,
                fps,
                name: "Gimbal-Flyout-" + params.frame,
                draw: (i) => fly.draw(i / fps),
                cancelled: () => disposed,
                progress: (i) => {
                    status.textContent = "Rendering " + Math.round((100 * i) / frames) + "%";
                },
            });
            status.textContent = result ? "Saved " + result.totalFrames + " frames." : "Export stopped.";
        } catch (error) {
            status.textContent = error.message;
        } finally {
            exporting = play.disabled = slider.disabled = save.disabled = false;
            if (!disposed) fly.draw(+slider.value);
        }
    };
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        pause();
        modal.remove();
        fly.dispose();
        params.onClose();
    };
    modal.onkeydown = (e) => e.stopPropagation();
    close.onclick = dispose;
    modal.onclose = dispose;
    modal.showModal();
    play.click();
    return dispose;
}
