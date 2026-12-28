import {videoForCamera} from "../CameraContext";
// UI class for various 2D overlays
// uses a 2d canvas that optionally sits on top of a CView
import {cos, getTextBBox, radians, sin} from "../utils";
import {CUIText} from "./CNodeView";
import {NodeMan, setRenderOne} from "../Globals";
import {CNodeViewCanvas2D} from "./CNodeViewCanvas";
import {resolveHUDColor} from "../HUDColor";

// The outline color for text filled with fillStyle: black for light text, white for
// dark text, whichever gives the fill more contrast. null for a translucent fill.
// A canvas reads its fillStyle back as "#rrggbb", or "rgba(r, g, b, a)" when it is
// translucent; "#rrggbbaa" is also accepted. Anything else gets black.
function textOutlineColor(fillStyle) {
    let rgba;
    const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(fillStyle);
    const rgb = /^rgba?\(([^)]*)\)$/i.exec(fillStyle);
    if (hex) {
        rgba = [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
        rgba.push(hex[2] ? parseInt(hex[2], 16) / 255 : 1);
    } else if (rgb) {
        rgba = rgb[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    } else {
        return "#000000";
    }
    const [r, g, b, a = 1] = rgba;
    if (a < 1) return null;
    // sRGB relative luminance. At 0.179 black and white give the same contrast.
    const linear = c => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    return luminance > 0.179 ? "#000000" : "#ffffff";
}

export class CNodeViewUI extends CNodeViewCanvas2D {
    // constructor is passed a CView object or id, if null then this is stand-alone
    constructor(v) {
        // HUD instruments (compass, OSD, info overlays) are not windows — no per-view UIBar.
        if (v && typeof v === 'object') v.noUIBar = true;
        super(v)
        
        // UI overlays should not intercept mouse events by default
        // This allows mouse events to pass through to the underlying 3D view
        this.ignoreMouseEvents();
        
        if (this.overlayView) {
            this.visible = this.overlayView.visible;
        }
        this.defaultFontSize = v.defaultFontSize ?? 5// font height as % of window height
        this.defaultFontColor = v.defaultFontColor ?? '#FFFFFF'
        this.defaultFont = v.defaultFont ?? 'sans-serif'
        this.defaultAlign = v.defaultAlign ?? 'center'
        this.textElements = {} // text elements are named
        this.autoClear = true; // always need to autoclear
        // we don't need a div as we deriver from CNodeViewCanvas2D

        // center of rotation, default to 50%, but CNodeATFLIRUI will set to y= 36.4
        this.cx = 50
        this.cy = 50

        this.inheritSize();

        this.wpx = this.widthPx;
        this.hpx = this.heightPx

        this.zoom = 1;
        this.syncVideoZoom = v.syncVideoZoom;
        this.syncPixelZoomWithVideo = v.syncPixelZoomWithVideo;

    }

    // Move the existing overlay canvas, keeping its text, updates and export path.
    setOverlayView(view) {
        if (this.overlayView === view) return;
        this.overlayView = view;
        this.div = view.div;
        this.div.append(this.canvas);
        if (!this.separateVisibility) this.visible = view.visible;
        this.updateWH();
        setRenderOne(true);
    }

    // (cx,cy) = x and y of the center point (percentages)

    // sx, sy = scale a pixel length
    sx(x) {
        return (this.wpx * x / 100 ) * this.zoom;
    }

    sy(y) {
        return (this.hpx * y / 100) * this.zoom;
    }


    // px, py = pixel position of a percentage, so 50,50 = center
    // panX/panY shift the zoom center to match video pan offset
    px(x) {
        return this.wpx * (((x-50)  / 100) * this.zoom + 0.5 - this.panX * this.zoom);
    }

    // use hpy for square scaling
    // should use the
    px_square(x) {
        return this.wpx/2 + this.hpx * (((x-50)  / 100) * this.zoom - this.panX * this.zoom);
    }

    py(y) {
        return this.hpx *(((y-50)  / 100) * this.zoom + 0.5 - this.panY * this.zoom);

    }

    // return x component of x, y rotated about cx,cy, by a
    rx(x, y, a) {
        return this.px(this.cx + (x - this.cx) * cos(a) + (y - this.cy) * sin(a))
    }

    // use the y scaling, so it's square
    rx_square(x, y, a) {
        return this.px_square(this.cx + (x - this.cx) * cos(a) + (y - this.cy) * sin(a))
    }


    ry(x, y, a) {
        return this.py(this.cy - (x - this.cx) * sin(a) + (y - this.cy) * cos(a))
    }

    rLine( x1, y1, x2, y2, a) {
        this.ctx.moveTo(this.rx(x1, y1, a), this.ry(x1, y1, a))
        this.ctx.lineTo(this.rx(x2, y2, a), this.ry(x2, y2, a))
    }

    rLineTo(c, x2, y2, a) {
        this.ctx.lineTo(this.rx(x2, y2, a), this.ry(x2, y2, a))
    }

    arc(x, y, radius, startAngle = 0, endAngle = 360) {
        this.ctx.arc(this.px(x), this.px(y), this.sy(radius), radians(startAngle), radians(endAngle))
    }

    moveTo(x, y) {
        this.ctx.moveTo(this.px(x), this.py(y))
    }

    lineTo(x, y) {
        this.ctx.lineTo(this.px(x), this.py(y))
    }

    lineAB(x0,y0,x1,y1,width=1, color="#00FF00") {
        var c = this.ctx
        c.beginPath();
        c.lineWidth = width
        c.strokeStyle = color;
        this.moveTo(x0,y0);
        this.lineTo(x1,y1);
        c.stroke();
    }

    arrowAB(x0,y0,x1,y1,width=1, color="#00FF00") {
        let ly = (x1 - x0)*0.02;
        let lx = -(y1 - y0)*0.02;
        let mx = x0+(x1 - x0)*0.8
        let my = y0+(y1 - y0)*0.8
        this.lineAB(x0,y0,x1,y1,width,color)
        this.lineAB(x1,y1,mx-lx,my-ly,width,color)
        this.lineAB(x1,y1,mx+lx,my+ly,width,color)
        this.lineAB(mx-lx,my-ly,mx+lx,my+ly,width,color)

    }


    // adds a line one line below the last one
    // uses the Y value to create a unique ID (not intended to be referenced)
    addLine(text) {
        return this.addText(
            this.lastKey+this.lastY,
            text, this.lastX, this.lastY + this.lastSize, this.lastSize,
            this.lastColor, this.lastAlign, this.lastFont
        )
    }

    addText(key, text, x, y, size, color, align, font) {
        size ??= this.defaultFontSize
        color ??= this.defaultFontColor
        font ??= this.defaultFont
        align ??= this.defaultAlign

        this.lastKey = key;
        this.lastSize = size;
        this.lastColor = color;
        this.lastFont = font;
        this.lastAlign = align;
        this.lastY = y;
        this.lastX = x;


        // make sure we have the size right for centering text
        this.inheritSize()
        //this.canvas.style.zIndex = 10;

        this.textElements[key] = new CUIText(text, x, y, size, color, align, font)
        return this.textElements[key]
    }

    removeText(key) {
       delete this.textElements[key]
       setRenderOne(true);
    }

    removeAllText() {
        this.textElements = {}
        setRenderOne(true);
    }

    // render for CNodeViewUI - extends CNodeViewCanvas2D
    renderCanvas(frame) {

        // Auto-hide empty overlay canvases to save GPU compositing.
        // Only for pure CNodeViewUI (not subclasses that draw custom content).
        if (this.overlayView && this.constructor === CNodeViewUI
            && Object.keys(this.textElements).length === 0) {
            if (this.canvas) this.canvas.style.display = 'none';
            return;
        }
        if (this.canvas && this.canvas.style.display === 'none') {
            this.canvas.style.display = '';
        }

        super.renderCanvas(frame) // will be CNodeViewCanvas2D

        if (!this.visible) return;

        this.zoom = 1;
        this.panX = 0;
        this.panY = 0;
        if (this.syncVideoZoom && NodeMan.exists("videoZoom")) {
            const videoView = videoForCamera(this.overlayView?.cameraNode?.cameraIndex ?? this.in.camera?.cameraIndex);
            const videoZoom = videoView?.in?.zoom ?? NodeMan.get("videoZoom");
            if (videoZoom !== undefined) {
                this.zoom = videoZoom.v0 / 100;
            }
            // Sync pan offset from video view for correct HUD positioning
            if (videoView) {
                this.panX = videoView.panOffsetX ?? 0;
                this.panY = videoView.panOffsetY ?? 0;
            }
        }

        if (this.overlayView && !this.overlayView.visible) return;
        this.setVisible(true)

        this.wpx = this.widthPx;
        this.hpx = this.heightPx

        /*
        if (1) {

            // changing the size resets the style and clears the canvas
            // so restore style here???
            this.ctx.font = '12px sans-serif'
            this.ctx.fillStyle = '#FFFFFF'
            this.ctx.strokeStyle = '#FFFFFF'
        } else {
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        }
*/

 //       this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);


        Object.keys(this.textElements).forEach(key => {
            const t = this.textElements[key]

            // Always run the listener/update callback, even for a hidden element:
            // that callback is what decides whether the element should be visible
            // this frame (see AddTimeDisplayToUI), so skipping it would latch the
            // element off forever.
            t.checkListener()

            if (t.visible === false) return;

            // const x = t.x * this.widthPx
            // const y = t.y * this.heightPx
            // this.ctx.font = Math.floor(this.heightPx * t.size) + 'px' + " " + t.font

            const x = this.px((t.x)*100)
            const y = this.py((t.y)*100)


            if (t.size < 0 ) {
                const fontStyle = `${Math.floor(-t.size*100)}px ${t.font}`
                this.ctx.font = fontStyle;
            }
            else {
                this.ctx.font = Math.floor(this.sx(t.size * 100)) + 'px' + " " + t.font
            }

            this.ctx.fillStyle = resolveHUDColor(t.color);
            this.ctx.strokeStyle = resolveHUDColor(t.boxColor ?? "black");
            this.ctx.textAlign = t.align;
            this.drawText(t.text, x, y);
            t.bbox = getTextBBox(this.ctx, t.text)
            const w = t.bbox.width
            const h = t.bbox.height
            if (t.boxed) {
                this.ctx.strokeRect(x + t.bbox.left - t.boxGap, y + t.bbox.top - t.boxGap, w + t.boxGap * 2, h + t.boxGap * 2)
            }
        })

    }

    // Outline the glyphs so the text reads on a background of its own color (yellow
    // text on a yellow haze). The stroke goes UNDER the fill, so only its outer half
    // shows, about one pixel at 16px. It is in canvas units, so it scales with the
    // font and the devicePixelRatio. Translucent text is filled plain: an opaque
    // outline would swamp a faint fill and read as dark text.
    drawText(text, x, y) {
        const outline = textOutlineColor(this.ctx.fillStyle);
        if (outline) {
            this.ctx.save();
            this.ctx.strokeStyle = outline;
            this.ctx.lineWidth = parseFloat(this.ctx.font) / 8;
            this.ctx.lineJoin = "round";
            this.ctx.strokeText(text, x, y);
            this.ctx.restore();
        }
        this.ctx.fillText(text, x, y);
    }

    // recalculate() will be called if an input node to this CNodeViewUI is changed
    // we want to force an update of any textElement that has a callback
    // so we simply make all the values undefined and then call checkListener()
    // which will force a recalculation of the text, which will then be displayed later by render()
    recalculate() {
        if (this.textElements === undefined) return;
        Object.keys(this.textElements).forEach(key => {
            const t = this.textElements[key]
            if (t.object !== undefined) {
                t.initialValue = undefined;
                t.checkListener();
            }
        })
        setRenderOne(true);
      //  this.render(par.frame);
    }
}

export function forceUpdateUIText() {
        NodeMan.iterate((k,n) => {
        if (n instanceof CNodeViewUI) {
            // clear the t.initialValue of all text elements
            Object.keys(n.textElements).forEach(key => {
                const t = n.textElements[key]
                if (t.object !== undefined) {
                    t.initialValue = undefined;
                }
            })

            // can't do this yet, as it seem to use the old canvas
            // n.recalculate()
            // n.renderCanvas(par.frame)
        }
    })
}
