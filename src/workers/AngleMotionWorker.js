import {trackAndFit} from "../BackgroundMotion";
import {chooseDecoderAcceleration} from "../VideoDecoderAcceleration";

let cv;
const settings = {maxFeatures: 100, qualityLevel: .014, minDistance: 10, lkWin: 19,
    pyrLevels: 2, fbThreshold: 1, maxTrackError: 22, ransacThr: 1.3, minInliers: 16, minInlierFrac: .48};

async function measure({config, frames, count}) {
    const hardwareAcceleration = await chooseDecoderAcceleration(config);
    if (!hardwareAcceleration) throw Error("Unsupported video decoder");
    const indices = new Map(frames.map(({chunk, index}) => [chunk.timestamp, index]));
    const flow = Array(count).fill(null);
    let context, mask, previous, last, failure, aspect;
    const decoder = new VideoDecoder({
        error(error) { failure = error; },
        output(frame) {
            let gray;
            try {
                const index = indices.get(frame.timestamp);
                if (failure || !(index >= 0 && index < count)) return;
                if (!context) {
                    aspect = frame.displayWidth / frame.displayHeight;
                    const width = Math.min(480, frame.displayWidth), height = Math.round(width / aspect);
                    context = new OffscreenCanvas(width, height).getContext("2d", {willReadFrequently: true});
                    // Avoid fixed edge captions and center graphics.
                    mask = cv.Mat.zeros(height, width, cv.CV_8UC1);
                    const box = (x, y, value) => cv.rectangle(mask,
                        new cv.Point(Math.round(width*x), Math.round(height*y)),
                        new cv.Point(Math.round(width*(1-x)), Math.round(height*(1-y))), new cv.Scalar(value), -1);
                    box(.13, .16, 255);
                    box(.42, .425, 0);
                }
                const {width, height} = context.canvas;
                context.drawImage(frame, 0, 0, width, height);
                const rgba = cv.matFromImageData(context.getImageData(0, 0, width, height));
                gray = new cv.Mat();
                try { cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY); }
                finally { rgba.delete(); }
                if (previous && index === last + 1) {
                    const result = trackAndFit(cv, previous, gray, mask, settings);
                    if (result && !result.lowQuality) {
                        const {dx, dy} = result.fit;
                        flow[index] = [dx / height, dy / height];
                    }
                }
                previous?.delete();
                previous = gray;
                gray = null;
                last = index;
            } catch (e) {
                failure = e;
            } finally {
                gray?.delete();
                frame.close();
            }
        },
    });
    try {
        decoder.configure({...config, hardwareAcceleration});
        for (const {chunk} of frames) {
            if (failure) throw failure;
            decoder.decode(chunk);
            while (!failure && decoder.decodeQueueSize > 8) await new Promise(resolve => setTimeout(resolve, 2));
        }
        await decoder.flush();
        if (failure) throw failure;
        return {flow, aspect};
    } finally {
        previous?.delete();
        mask?.delete();
        if (decoder.state !== "closed") decoder.close();
    }
}

self.onmessage = async ({data}) => {
    try {
        if (!cv) {
            importScripts(data.opencv);
            cv = self.cv;
            if (!cv.Mat) await new Promise(resolve => { cv.onRuntimeInitialized = resolve; });
        }
        self.postMessage(await measure(data));
    } catch (e) {
        self.postMessage({error: e.message});
    }
};
