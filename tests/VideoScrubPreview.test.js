import {VideoScrubPreview} from "../src/VideoScrubPreview";

test("one pending keyframe serves a rapid sweep, an exact cached frame wins, and disposal closes the image", async () => {
    const videoFrame={displayWidth:320,displayHeight:240,close:jest.fn()};
    const bitmap={width:320,height:240,close:jest.fn()};
    const savedDecoder=global.VideoDecoder, savedBitmap=global.createImageBitmap;
    let finish;
    const decode=jest.fn();
    global.VideoDecoder=class {
        constructor(callbacks){this.callback=callbacks;this.state="configured";}
        configure() {}
        decode(chunk){decode(chunk);this.callback.output(videoFrame);}
        flush(){return new Promise(resolve=>{finish=resolve;});}
        close(){this.state="closed";}
    };
    global.createImageBitmap=jest.fn().mockResolvedValue(bitmap);
    try {
        const ready=jest.fn(), preview=new VideoScrubPreview(ready), exact={width:320};
        const groups=[{frame:0},{frame:60}];
        const source={getCachedStabilizedImage:jest.fn(),getStabilizedImage:(_,img)=>img,
            getDecodeGroup:f=>groups[Math.floor(f/60)],chunks:[],config:{},videoSpeed:1,
            createBlankFrame:()=>null,requestGroup:jest.fn()};
        source.chunks[0]={type:"key"};source.chunks[60]={type:"key"};
        expect(preview.get(source,10)).toBe(null);
        preview.get(source,61);
        expect(decode).toHaveBeenCalledTimes(1);
        expect(source.requestGroup).not.toHaveBeenCalled();
        finish();
        await new Promise(resolve=>setTimeout(resolve,0));
        expect(ready).toHaveBeenCalledTimes(1);
        expect(preview.get(source,10)).toBe(bitmap);
        source.getCachedStabilizedImage.mockReturnValue(exact);
        expect(preview.get(source,11)).toBe(exact);
        expect(preview.lastShownFrame).toBe(11);
        preview.dispose();
        expect(bitmap.close).toHaveBeenCalledTimes(1);
        expect(videoFrame.close).toHaveBeenCalledTimes(1);
    } finally {
        global.VideoDecoder=savedDecoder;global.createImageBitmap=savedBitmap;
    }
});
