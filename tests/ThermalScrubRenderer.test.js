/** @jest-environment jsdom */
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3} from "three";
import {ThermalScrubRenderer} from "../src/rendering/ThermalScrubRenderer";

test("the scrub image keeps the visible frame and sky contrast while panning and zooming", () => {
    const colors = [];
    const ctx = {
        beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
        fillRect() { colors.push(this.fillStyle); },
        fill() { colors.push(this.fillStyle); },
        rect:jest.fn(),
    };
    const get = jest.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue(ctx);
    const base = document.createElement("canvas");
    base.width=base.height=200;
    const camera = new PerspectiveCamera(90,1,.1,10000);
    const settings = {pixelPitchM:.00002, focalLengthM:.01, detectorWindow:{width:500,height:250},
        digitalZoom:1, polarity:"blackHot", skySource:"atmosphere", surfaceTemperatureK:290, groundTemperatureK:289};
    const preview = new ThermalScrubRenderer();
    const draw = () => preview.render(base,camera,
        {position:new Vector3(6371010,0,0),skyUp:new Vector3(0,1,0),sensorAltitudeM:10},
        settings,{enabled:false,equatorRadius:6371000,polarRadius:6371000},[],[]);
    const brightness = i => Number(colors[i].match(/\d+/)[0]);
    try {
        draw();
        expect(ctx.rect).toHaveBeenLastCalledWith(50,75,100,50);
        expect(brightness(0)).toBeGreaterThan(brightness(1));
        settings.digitalZoom=2;
        settings.polarity="whiteHot";
        camera.projectionMatrix.elements[8]=.2;
        camera.projectionMatrix.elements[9]=.1;
        colors.length=0;
        draw();
        expect(ctx.rect).toHaveBeenLastCalledWith(-20,60,200,100);
        expect(brightness(0)).toBeLessThan(brightness(1));
    } finally {
        preview.dispose();
        get.mockRestore();
    }
});

test("the scrub surface draws each new pose without using the sensor's WebGL context", () => {
    const ctx={fillRect:jest.fn(),beginPath:jest.fn(),lineTo:jest.fn(),moveTo:jest.fn(),closePath:jest.fn(),fill:jest.fn(),arc:jest.fn()};
    const get=jest.spyOn(HTMLCanvasElement.prototype,"getContext").mockImplementation(type=>{
        if(type!=="2d") throw new Error(type);
        return ctx;
    });
    try {
        const preview=new ThermalScrubRenderer(), base=document.createElement("canvas");
        document.body.appendChild(base);
        base.width=1920; base.height=1080;
        const camera=new PerspectiveCamera(45,16/9,.1,10000);
        camera.updateMatrixWorld();
        const mesh=new Mesh(new BoxGeometry(.1,.1,.1),new MeshBasicMaterial());
        mesh.userData.tile={mesh}; mesh.position.set(0,0,-100);
        const objects=[{object:mesh,thermal:{mode:"uniform",temperatureK:350}}];
        const draw=()=>preview.render(base,camera,{position:new Vector3(6371010,0,0),skyUp:new Vector3(0,1,0),sensorAltitudeM:10},
            {digitalZoom:1,polarity:"blackHot",surfaceTemperatureK:290,groundTemperatureK:289},
            {enabled:false,equatorRadius:6371000,polarRadius:6371000},objects,[]);
        draw();
        expect(preview.canvas.width).toBe(448);
        expect(preview.canvas.height).toBe(252);
        expect(base.nextSibling).toBe(preview.canvas);
        const firstX=ctx.arc.mock.calls[0][0];
        mesh.position.x=5;
        draw();
        expect(ctx.arc.mock.calls[1][0]).toBeGreaterThan(firstX);
        expect(get).toHaveBeenCalledTimes(1);
        mesh.visible=false;
        draw();
        expect(ctx.arc).toHaveBeenCalledTimes(2);
        preview.hide();
        expect(preview.canvas.hidden).toBe(true);
        draw();
        expect(preview.canvas.hidden).toBe(false);
        preview.dispose();
        expect(base.nextSibling).toBe(null);
        base.remove();
    } finally {get.mockRestore();}
});
