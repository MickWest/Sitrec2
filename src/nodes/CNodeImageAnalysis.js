import {registerSurfaceInteraction} from "../SurfaceInteraction";
import {CNodeViewUI} from "./CNodeViewUI";
import {CRegionSelector} from "../CRegionSelector";
import {CNodeCurveEditor} from "./CNodeCurveEdit";
import {FileManager, gui, NodeMan, setRenderOne, Sit} from "../Globals";
import {RollingAverage} from "../smoothing";
import {CNodeArray} from "./CNodeArray";
import {CNodeGraphSeries} from "./CNodeGraphSeries";
import {assert} from "../assert";
import {t} from "../i18n";


function getPixelData(image) {
    // extract the ImageData by drawing it onto a canvas
    // and then getImageData
    var canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0, image.width, image.height);
    return canvas.getContext('2d').getImageData(0, 0, image.width, image.height).data
}

export class CNodeImageView extends CNodeViewUI {
    constructor(v) {
        super(v);

        this.stretchToFit = v.stretchToFit ?? false
        this.recalculateOnCanvasChange = true;

        if (v.mirror) {
            this.image = NodeMan.get(v.mirror).image
        } else {
            this.image = FileManager.get(v.filename)
            this.test = 0
        }
    }

    renderCanvas() {
        super.renderCanvas(0)
        
        if (this.stretchToFit) {
            this.ctx.drawImage(this.image, 0, 0, this.widthPx, this.heightPx)
        } else {
            // center it vertically or horizontally
            // by comparing the image aspect ratio to the canvas aspect ratio
            var imageWidth = this.image.width
            var imageHeight = this.image.height
            var canvasWidth = this.widthPx
            var canvasHeight = this.heightPx
            var imageAspectRatio = imageWidth / imageHeight
            var canvasAspectRatio = canvasWidth / canvasHeight
            var renderableHeight, renderableWidth, xStart, yStart
            if (imageAspectRatio < canvasAspectRatio) {
                renderableHeight = canvasHeight
                renderableWidth = imageWidth * (renderableHeight / imageHeight)
                xStart = (canvasWidth - renderableWidth) / 2
                yStart = 0
            } else if (imageAspectRatio > canvasAspectRatio) {
                renderableWidth = canvasWidth
                renderableHeight = imageHeight * (renderableWidth / imageWidth)
                xStart = 0
                yStart = (canvasHeight - renderableHeight) / 2
            } else {
                renderableHeight = canvasHeight
                renderableWidth = canvasWidth
                xStart = 0
                yStart = 0
            }
            this.ctx.drawImage(this.image, xStart, yStart, renderableWidth, renderableHeight)

        }

    }

}

// Render an ImageData object to an HTMLImageElement via an offscreen canvas.
function imagedata_to_image(imagedata) {
    const canvas = document.createElement("canvas");
    canvas.width = imagedata.width;
    canvas.height = imagedata.height;
    canvas.getContext("2d").putImageData(imagedata, 0, 0);
    const img = new Image();
    img.src = canvas.toDataURL();
    return img;
}


export class CNodeImageAnalysis extends CNodeImageView {
    constructor(v) {
        v.shiftDrag = true;
        super(v);

        this.input("smooth")


        this.useFilter = true;
        gui.add(this,"useFilter").onChange(v => {this.recalculate()}).listen()
            .tooltip("Subtract a rolling average from each profile, to remove slow changes in brightness across the region.\nThe Filter value sets the width of the average, in columns.")
        this.square=true;
        gui.add(this,"square").onChange(v => {this.recalculate()}).listen()
            .tooltip("Square each normalized value, to make the peaks stand out more.\nUsed only when normalize is on.")
        this.red = false;
        gui.add(this,"red").onChange(v => {this.recalculate()}).listen()
            .tooltip("Plot the red-channel profile across the region (dark red line).")
        this.green = false;
        gui.add(this,"green").onChange(v => {this.recalculate()}).listen()
            .tooltip("Plot the green-channel profile across the region (green line).")
        this.blue = false;
        gui.add(this,"blue").onChange(v => {this.recalculate()}).listen()
            .tooltip("Plot the blue-channel profile across the region (dark blue line).")
        this.grey = true;
        gui.add(this,"grey").onChange(v => {this.recalculate()}).listen()
            .tooltip("Plot the gray profile across the region: the mean of red, green and blue (black line).")

        this.normalize = true;
        gui.add(this,"normalize").onChange(v => {this.recalculate()}).listen()
            .tooltip("Scale each profile from 0 to 100. A constant channel has zero contrast.")

        this.relative = false;
        gui.add(this,"relative").onChange(v => {this.recalculate()}).listen()
            .tooltip("Divide each profile by its first value. A channel with a zero first value has no relative profile.")

        this.centerLine = false;
        gui.add(this,"centerLine").onChange(v => {this.recalculate()}).listen()
            .tooltip("Use only the pixel at the middle of each column, not the average of the whole column.\nThe region shows its center line.")


        gui.add(this,'findBestAngleSuccessive').name(t("imageAnalysis.bestAngleFull.label"))
            .tooltip(t("imageAnalysis.bestAngleFull.tooltip"))
        gui.add(this,'findBestAngle5').name(t("imageAnalysis.bestAngle5.label"))
            .tooltip(t("imageAnalysis.bestAngle5.tooltip"))


        this.pixelData = getPixelData(this.image)
     //   console.log(this.pixelData)

        // setting height to the negative ration of height to width
        // will keep the apsect ratio,
        this.height = -this.image.height/this.image.width


        this.columns = Array(1000).fill(0)

        this.region = new CRegionSelector();
        // CNodeViewUI makes the canvas ignore pointer events; the containing div receives them.
        this.unregisterRegionInteraction = registerSurfaceInteraction(this.div, {
            profile: "adjustments",
            view: this, model: this,
            begin: e => this.onMouseDown(e, e.clientX, e.clientY),
            move: e => this.onMouseDrag(e, e.clientX, e.clientY),
            hover: e => { if (e) this.onMouseMove(e, e.clientX, e.clientY); },
            end: e => this.onMouseUp(e, e.clientX, e.clientY),
            snapshot: () => this.region.captureState(),
            restore: state => { this.region.restoreState(state); this.recalculate(); },
            undo: "Edit analysis region",
        });
        this.region.useSkew = false;
        this.region.centerLine = true;
        gui.add(this.region,"useSkew")
            .tooltip("Let each corner of the region move on its own, so the region can be any four-sided shape.\nOff: the region stays a rectangle, and a drag outside it rotates it.")


        this.resolution = 100

        this.graph = new CNodeCurveEditor({id:"regionGraph",
            left: 0.60, top: 0.5, width: .40, height: .50,
            noFrameLine:true, // don't need the left-right scanning line for a frame
            visible: true, draggable: true, resizable: true, shiftDrag: false, freeAspect: true,
            editorConfig: {
                //       dynamicY: true,

                fillCanvas: true,
                minX: 0, maxX: this.image.width, minY: 0, maxY: 100,

                xLabel: "",
                xStep: 1000,
                yLabel: "",
                yStep: 10,
                points: [],
            },
            inputs: {

                compare: new CNodeGraphSeries({
                    id: "rgbGraph",
                    source: new CNodeArray({id: "rgbGraphArray", array:this.columns,}),
                    color: "#800000",
                }),
                compare1: new CNodeGraphSeries({
                    id: "gGraph",
                    source: new CNodeArray({id: "gGraphArray", array:[],}),
                    color: "#008000",
                }),
                compare2: new CNodeGraphSeries({
                    id: "bGraph",
                    source: new CNodeArray({id: "bGraphArray", array:[],}),
                    color: "#000080",
                }),
                compare3: new CNodeGraphSeries({
                    id: "rGraph",
                    source: new CNodeArray({id: "rGraphArray", array:[],}),
                    color: "#000000",
                }),
            },
            frames: Sit.frames,

        })
        this.graph.editor.disable = true;


        this.regionView = new CNodeImageView({
            id: "theImage",
            stretchToFit: true,
            filename:v.filename,
            left: 0.60, top: 0.0, width: .40, height: .50,
            visible: true, draggable: true, resizable: true, shiftDrag: false, freeAspect: true,

            //   background: new THREE.Color().setRGB(0.0, 0.3, 0.0),
        })


        this.test = 1;

        //////////////////////////////////////////////////////
        ///  DRAG AND DROP FILES?

        let dropArea = this.div

        dropArea.addEventListener('dragenter', this.handlerFunction, false)
        dropArea.addEventListener('dragleave', this.handlerFunction, false)
        dropArea.addEventListener('dragover', this.handlerFunction, false)
        dropArea.addEventListener('drop', e => this.onDrop(e), false)


//////////////////////////////////////////////////////////////

        /*
        this.test = 0
        const guiLook = new GUI({container:this.div});
        guiLook.title("Metabunk Sitrec [U]I")
        guiLook.add (this, 'test',-54,8,0.2).onChange( ).listen().name("test")
*/
        this.updateWH()
        //this.recalculate()
    }

    handlerFunction(event) {
        event.preventDefault()
    }

    onDrop(e) {
        e.preventDefault()
        console.log(e)
        let dt = e.dataTransfer
        let files = dt.files
        console.log("LOADING DROPPED FILE:" + files[0].name)
     //   ([...files]).forEach(this.uploadFile)
        this.uploadFile(files[0])
    }

    uploadFile(file) {
        let reader = new FileReader()
        reader.readAsDataURL(file)
        reader.onloadend = () => {
            this.image.onload = () => {
                this.pixelData = getPixelData(this.image)
                this.height = -this.image.height/this.image.width
            }
            this.image.src = reader.result
        }
    }



    c2ix(x) {
        // Region coordinates use display pixels, not the high-DPI canvas backing size.
        return parseInt(x * this.image.width / this.widthPx)
    }

    c2iy(y) {
        return parseInt(y * this.image.height / this.heightPx)
    }


    recalculate () {

        // if we have a region, then step alone the top and and bottom edges
        // in this.resolution steps
        // and sum the pixels in the columns that joins the points

        assert (this.region, "No region defined in CNodeImageAnalysis:recalculate()");

        if (this.region.active) {

            this.region.centerLine = this.centerLine;

            const A = this.region.rect[0]
            const B = this.region.rect[1]
            const C = this.region.rect[2]
            const D = this.region.rect[3]

            var numColumns = this.calculateColumnSums(A,B,C,D,this.normalize, this.relative)

         //   this.graph.frames = column

            // need to set the frames on the graph's compare source.
            // might be better to use "this" as the source?
            this.graph.inputs.compare.inputs.source.array =   this.columns[0]
            this.graph.inputs.compare1.inputs.source.array = this.columns[1]
            this.graph.inputs.compare2.inputs.source.array =  this.columns[2]
            this.graph.inputs.compare3.inputs.source.array =  this.columns[3]
            this.graph.inputs.compare.frames = this.red ? this.columns[0].length : 0
            this.graph.inputs.compare1.frames = this.green ? this.columns[1].length : 0
            this.graph.inputs.compare2.frames = this.blue ? this.columns[2].length : 0
            this.graph.inputs.compare3.frames = this.grey ? this.columns[3].length : 0

            this.graph.editor.max.x = numColumns
            this.graph.editor.dirty = true;
            console.log("+++ Set Editor DIRTY here")
            this.graph.editorView.recalculate()
            this.makeImageFromPixels()
        }
        setRenderOne(true);
    }


    calculateColumnSums(A,B,C,D,normalize=true, relative=false)
    {

        const {width, height} = this.image;
        const point = p => [
            Math.min(width - 1, Math.max(0, this.c2ix(p.x))),
            Math.min(height - 1, Math.max(0, this.c2iy(p.y))),
        ];
        const [a, b, c, d] = [A, B, C, D].map(point);
        const steps = (from, to) => Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
        const lerpPixel = (from, to, t) => [
            Math.round(from[0] + t * (to[0] - from[0])),
            Math.round(from[1] + t * (to[1] - from[1])),
        ];

        // Sample the two edges at the same fraction. The longer edge sets
        // the resolution so a widening region does not skip its far pixels.
        const across = Math.max(steps(a, b), steps(d, c));
        this.columns = [[], [], [], []];
        this.pixels = [];
        for (let column = 0; column <= across; column++) {
            const t = across ? column / across : 0;
            const top = lerpPixel(a, b, t);
            const bottom = lerpPixel(d, c, t);
            const down = steps(top, bottom);
            const pixels = [];
            this.pixels.push(pixels);
            let r = 0, g = 0, blue = 0;
            for (let row = 0; row <= down; row++) {
                const v = this.centerLine ? 0.5 : down ? row / down : 0;
                const x = Math.round(top[0] + v * (bottom[0] - top[0]));
                const y = Math.round(top[1] + v * (bottom[1] - top[1]));
                const i = 4 * (x + y * width);
                r += this.pixelData[i];
                g += this.pixelData[i + 1];
                blue += this.pixelData[i + 2];
                pixels.push(this.pixelData[i], this.pixelData[i+1], this.pixelData[i+2], this.pixelData[i+3]);
            }
            const count = down + 1;
            this.columns[0].push(r / count);
            this.columns[1].push(g / count);
            this.columns[2].push(blue / count);
            this.columns[3].push((r + g + blue) / (3 * count));
        }

        const smoothAmount = this.in.smooth.v0;
        for (const channel of this.columns) {
            if (smoothAmount && this.useFilter) {
                const smooth = RollingAverage(channel, smoothAmount);
                for (let i = 0; i < channel.length; i++) channel[i] -= smooth[i];
            }
            if (relative) {
                const start = channel[0];
                if (start === 0) {
                    // A missing ratio is not a zero brightness measurement.
                    channel.length = 0;
                    continue;
                }
                for (let i = 0; i < channel.length; i++) channel[i] = channel[i] / start * (normalize ? 1 : 50);
            }
            if (normalize) {
                let min = Infinity, max = -Infinity;
                for (const value of channel) {
                    min = Math.min(min, value);
                    max = Math.max(max, value);
                }
                for (let i = 0; i < channel.length; i++) {
                    const scaled = max === min ? 0 : (channel[i] - min) / (max - min);
                    channel[i] = 100 * (this.square ? scaled * scaled : scaled);
                }
            }
        }
        return this.pixels.length;
    }

    // given a set of column sums, find the one that deviates most from the mean standard deviation
    findPeakColumn(c) {
        const n = c.length;
        var total = 0;
        c.forEach(v => total+=v)
        const mean = total/n

        var s2 = 0
        c.forEach(v => s2 += (v-mean)*(v-mean))
        s2 /= n
        const standardDeviation = Math.sqrt(s2)


        var bestColumn = 0;
        var bestDeviation = 0;
        for (var i=0;i<n;i++) {
            const deviation = Math.abs(c[i]-mean) - standardDeviation

            if (deviation > bestDeviation) {
                bestDeviation = deviation;
                bestColumn = i
            }
        }
        return [bestColumn, bestDeviation]
    }

    findBestAngleSuccessive() {
        this.findBestAngle(Math.PI)
        this.findBestAngle(Math.PI/45)
        this.recalculate()
    }

    findBestAngle5() {
        this.findBestAngle(Math.PI/180*10)
        this.recalculate()
    }

    makeImageFromPixels() {
        const width = this.pixels.length
        var height = 0
        this.pixels.forEach(c => {
            if (c.length/4 > height)
                height = c.length/4
        })
        // we now have a width and height so make an array to hold the image data
        var imageArray = new Uint8ClampedArray(width*height*4)
        var i = 0;
        for (var y=0;y<height;y++) {
            for (var x = 0; x < width; x++) {
                if (y<this.pixels[x].length/4) {
                    imageArray[i++] = this.pixels[x][y*4]
                    imageArray[i++] = this.pixels[x][y*4+1]
                    imageArray[i++] = this.pixels[x][y*4+2]
                    imageArray[i++] = this.pixels[x][y*4+3]
                } else {
                    // black in the end of any columns that are short
                    imageArray[i++] = 0;
                    imageArray[i++] = 0;
                    imageArray[i++] = 0;
                    imageArray[i++] = 0;
                }

            }
        }
        const imageData = new ImageData(imageArray,width)
        const image = imagedata_to_image(imageData)

        image.onload = (() => {   this.regionView.image = image })

    }


    findBestAngle(range=Math.PI/2) {
        const A = this.region.rect[0]
        const B = this.region.rect[1]
        const C = this.region.rect[2]
        const D = this.region.rect[3]

        const center = A.clone().add(B).add(C).add(D).multiplyScalar(0.25)

        var angle = 0;
        var bestAngle = angle;


        var bestDeviation = 0;
        var bestColumn = 0;
        for (angle = -range/2;angle<range/2;angle+=range/180) {
            const A1 = A.clone().rotateAround(center,angle)
            const B1 = B.clone().rotateAround(center,angle)
            const C1 = C.clone().rotateAround(center,angle)
            const D1 = D.clone().rotateAround(center,angle)
            this.calculateColumnSums(A1,B1,C1,D1,false)
            var col,dev;
            [col, dev] = this.findPeakColumn(this.columns[3])
       //     console.log("Angle = "+angle+" col = "+col + "dev = "+dev)
            if (dev > bestDeviation) {
                bestAngle = angle
                bestDeviation = dev
                bestColumn = col;
            }
        }



        // got it, so just rotate the actual corners to this angle
        this.region.rect[0].copy(A.clone().rotateAround(center,bestAngle))
        this.region.rect[1].copy(B.clone().rotateAround(center,bestAngle))
        this.region.rect[2].copy(C.clone().rotateAround(center,bestAngle))
        this.region.rect[3].copy(D.clone().rotateAround(center,bestAngle))


    }


    renderCanvas () {
      //  this.recalculate()

        super.renderCanvas(0)



        this.region.render(this.ctx)
        this.graph.editor.dirty = true;

    }

    onMouseDown(e,mouseX, mouseY) {
//        console.log ("CImageView onMouseDown "+mouseX+","+mouseY)
        return this.region.onMouseDown(this, e,mouseX,mouseY)
    }


    onMouseMove(e,mouseX,mouseY) {
//        console.log ("CImageView onMouseMove "+mouseX+","+mouseY)
        this.region.onMouseMove(this, e,mouseX,mouseY)
    }

    onMouseDrag(e,mouseX,mouseY) {
//        console.log ("CImageView onMouseDrag "+mouseX+","+mouseY)
        this.region.onMouseDrag(this, e,mouseX,mouseY)
        this.recalculate();
    }

    onMouseUp(e,mouseX,mouseY) {
        this.region.onMouseUp(this, e,mouseX,mouseY)
    }


}
