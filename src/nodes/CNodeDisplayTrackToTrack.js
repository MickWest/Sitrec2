import {CDisplayLine} from "../threeExt";
import {CNode3DGroup} from "./CNode3DGroup";
import * as LAYER from "../LayerMasks";
import {assert} from "../assert";

// displays a SINGLE LINE from comeraTrack to targetTrack, optionally extending to ground level

export class CNodeDisplayTrackToTrack extends CNode3DGroup {
    constructor(v) {

        v.layers      ??= LAYER.MASK_HELPERS;
        v.cameraTrack ??= "cameraTrack";
        v.targetTrack ??= "targetTrack";
        v.color       ??= [1, 0, 1];
        v.width       ??= 1;
        super(v);
        this.group.userData.ignoreContextMenu = true;

        // newer method - allow input nodes to be declared outside the inputs object
        // and automatically convert constant inputs to CConstantNodes
        this.input("cameraTrack") // track contains position, and optionally color
        this.input("targetTrack") // track contains position, and optionally color
        this.input("color") // or color can be supplied in a separate node
        this.input("width") // Width currently only working as a constant (v0 is used)

        assert(this.in.cameraTrack.p(0) !== undefined, "CNodeDisplayTrackPosition needs input with position")

        this.frames = v.frames ?? this.in.cameraTrack.frames;

        this.trackGeometry = null
        this.trackLine = null


        var width = 1
        if (this.in.width !== undefined)
            width = this.in.width.v0

    }





    update(f) {
        const color = this.in.color.v(f);
        const width = this.in.width.v(f);
        const A = this.in.cameraTrack.p(f);
        const B = this.in.targetTrack.p(f);
        // Move the line when only its ends change. A new line has a new material,
        // which terrestrial refraction reaches only at its next sweep.
        const style = JSON.stringify([color?.isColor ? color.getHex() : color, width]);
        if (this.line && this.lineStyle === style) {
            this.line.setEnds(A, B);
            return;
        }
        this.line?.dispose();
        this.line = new CDisplayLine({color, width, A, B, group: this.group, layers: this.layers});
        this.lineStyle = style;
    }


    recalculate() {
    }

    dispose() {
        if (this.line) {
            this.line.dispose();
        }
    }
}

