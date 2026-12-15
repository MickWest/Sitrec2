// Size the *recorded* panes independently of the browser, its DPI, live
// quality presets and the user's current split. Use 1080p layout units at
// every resolution so lines and light halos cover the same fraction of
// the image when exporting at 4K or using supersampling.
export class ScriptOutputSize {
    constructor(height, superSample = 1) {
        this.scale = height / 1080;
        this.ratio = this.scale * superSample;
        this.saved = new Map();
    }

    set(view, width, height) {
        if (!this.saved.has(view)) {
            this.saved.set(view, {
                width:view.widthPx, height:view.heightPx, visible:view.visible,
                ratio:view.renderer?.getPixelRatio(), preRender:view.preRenderFunction,
            });
            view.scriptPixelRatio = this.ratio;
            if (view.renderer) view.renderer.setPixelRatio(this.ratio);
            if (view.camera) view.preRenderFunction = () => {};
        }
        view.widthPx = width / this.scale;
        view.heightPx = height / this.scale;
        view.setVisibleRaw(true);
    }

    restore() {
        for (const [view, saved] of this.saved) {
            delete view.scriptPixelRatio;
            view.widthPx = saved.width;
            view.heightPx = saved.height;
            if (view.renderer) view.renderer.setPixelRatio(saved.ratio);
            if (view.camera) view.preRenderFunction = saved.preRender;
            view.setVisibleRaw(saved.visible);
        }
        this.saved.clear();
    }
}
