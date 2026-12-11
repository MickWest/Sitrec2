/** @jest-environment jsdom */
import {CNodeVideoView} from "../../src/nodes/CNodeVideoView";
import {par} from "../../src/par";

test("checking a downloaded or partially buffered scrub preview does not enqueue a full GOP", () => {
    const previous=par.frame;
    const view=Object.create(CNodeVideoView.prototype);
    const exact=jest.fn(()=>false);
    view.visible=true;
    view.usesTimelineVideoPreview=()=>true;
    view.videoData={isStreamFrameReady:exact,videoSpeed:1,bufferedFrames:60,downloadFinished:false};
    try {
        par.frame=40;
        expect(view.getStreamBufferingTarget()).toBeNull();
        par.frame=80;
        expect(view.getStreamBufferingTarget()).toBe(80);
        view.videoData.downloadFinished=true;
        expect(view.getStreamBufferingTarget()).toBeNull();
        expect(exact).not.toHaveBeenCalled();
        view.usesTimelineVideoPreview=()=>false;
        expect(view.getStreamBufferingTarget()).toBe(80);
        expect(exact).toHaveBeenCalledWith(80);
    } finally {par.frame=previous;}
});
