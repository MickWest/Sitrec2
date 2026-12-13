import {generateDisplayVehicle} from "./generator.js";
import {disposeVehicle} from "./vehicle.js";
import {animateVehicleLights} from "./vehicleLights.js";
import {createVehicleStudio, residentialViewDirection, transmissionViewDirection} from "./studio.js";
import {poseVehicleSpinners} from "./motion.js";
import {visibleVehicleBounds} from "./thermalTags.js";

// One renderer for the selected vehicle; gallery tiles use ordinary JPEGs.
export function createVehiclePreview(mount) {
    const studio = createVehicleStudio(mount,{fov:34,onChange:render});
    const {scene} = studio;
    let model, disposed = false, frameId;
    function render() {if (!disposed) studio.render({mode:"visible"});}
    let direction = [-1.6,.75,1];
    // A bird has `sweepBounds`: all the space that its wings move through.
    function frame() {studio.fit(model.sweepBounds ?? model.bounds,{direction});}
    // A kite's tails move as in a steady 12-knot wind, and a bird's wings beat. Other models are drawn once.
    function animate(now) {
        if (disposed || !(model?.waves?.length || model?.recipe.parameters.ledEnabled || model?.recipe.parameters.ledTailEnabled ||
            (model?.obstructionLamps && model.lamps.length))) return;
        poseVehicleSpinners(model.waves,now/1000,true);
        animateVehicleLights(model,now/1000,true); render();
        frameId = requestAnimationFrame(animate);
    }
    function resize() {
        if (disposed || !studio.resize() || !model) return;
        frame(); render();
    }
    const observer = new ResizeObserver(resize); observer.observe(mount); resize();
    return {
        set(recipe, {keepView=false} = {}) {
            const next = generateDisplayVehicle(recipe);
            if (model) disposeVehicle(model.root);
            model = next;
            const parameters = model.recipe.parameters;
            const led = parameters.ledEnabled || parameters.ledTailEnabled;
            direction = ["pylon", "radioTower"].includes(parameters.groundKind) ? transmissionViewDirection :
                ["house","garage"].includes(parameters.groundKind) ? residentialViewDirection :
                parameters.shipStyle === "independence" ? [-1.30,.55,-1.15] :
                parameters.shipStyle === "nimitz" ? [-1.25,1.50,-.55] :
                led ? [0,-1,0.4] : parameters.wingTip === "membrane" ? [-.8,.7,-.65] : [-1.6,.75,1];
            studio.setNight(!!led || !!(model.obstructionLamps && model.lamps.length));
            studio.setModel(model); animateVehicleLights(model,0,false,false); scene.add(model.root);
            if (keepView) render(); else resize();
            cancelAnimationFrame(frameId); frameId = requestAnimationFrame(animate);
            return model.stats.size;
        },
        // A kite's thumbnail has its tails at one fixed moment of that motion. A bird's thumbnail
        // has its wings at one moment of the wingbeat, and the picture is fitted to that one pose.
        thumbnail() {
            poseVehicleSpinners(model?.waves,3,true,model?.stillPose);
            if (!model?.sweepBounds || !model.waves?.length) return studio.thumbnail();
            studio.fit(visibleVehicleBounds(model.root),{direction,paddingX:1,paddingY:1});
            const image = studio.thumbnail();
            frame(); return image;
        },
        dispose() {
            if (disposed) return;
            disposed = true; cancelAnimationFrame(frameId); observer.disconnect();
            if (model) disposeVehicle(model.root);
            studio.dispose();
        },
    };
}
