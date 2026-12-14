import {CNodeVideoView} from "./CNodeVideoView";
import {activeSkyPhoto} from "../SkyPhotoRegistration";
import {CNodeViewCanvas} from "./CNodeViewCanvas";

export class CNodeMirrorVideoView extends CNodeVideoView {
    // Answered from the prototype so it is already true while the base constructor runs,
    // before this.in.mirror has been wired up. See CNodeVideoView.isMirrorView.
    get isMirrorView() { return true; }

    // The overlay shows the same clip as its source, at the same place on the timeline.
    // Until the base constructor has wired up this.in.mirror, these hold the view's own values.
    get startOffsetSeconds() { return this.in?.mirror ? this.in.mirror.startOffsetSeconds : this._startOffsetSeconds; }
    set startOffsetSeconds(v) { this._startOffsetSeconds = v; }
    get timelineClip() { return this.in?.mirror ? this.in.mirror.timelineClip : this._timelineClip; }
    set timelineClip(v) { this._timelineClip = v; }
    get lockToInFrame() { return this.in?.mirror ? this.in.mirror.lockToInFrame : this._lockToInFrame; }
    set lockToInFrame(v) { this._lockToInFrame = v; }
    get ownsTimeline() { return this.in?.mirror ? this.in.mirror.ownsTimeline : this._ownsTimeline; }
    set ownsTimeline(v) { this._ownsTimeline = v; }

    constructor(v) {
        super(v);
        this.input("mirror")

        // a mirror video just shows the same frames as another video view
        // so we are just reusing the data, and should not have to recalculate anything.

        this.videoData = this.in.mirror.videoData;
        
        // Mirror videos are overlays and should not intercept pointer events
        // This allows touch/mouse events to pass through to the underlying 3D view
        this.ignoreMouseEvents();
    }

    // update just checks to see if the video has changed
    renderCanvas(frame) {
        // Outside the clip the overlay is empty; the source view shows the notice.
        if (activeSkyPhoto(this.in.mirror) || (this.videoData && this.outsideClip(frame))) {
            CNodeViewCanvas.prototype.renderCanvas.call(this, frame);
            this.ctx.clearRect(0, 0, this.widthPx, this.heightPx);
            return;
        }
        super.renderCanvas(frame);
    }

    // use the new video if it has, and sync pan offset
    update() {
        if (this.in.mirror.videoData !== this.videoData) {
            this.videoData = this.in.mirror.videoData;
        }
        // Sync pan offset from mirrored view so overlay matches
        this.panOffsetX = this.in.mirror.panOffsetX ?? 0;
        this.panOffsetY = this.in.mirror.panOffsetY ?? 0;

        // Full A-B Echo / Blend / Exposure accumulate the WHOLE A-B range into one composite, and
        // that composite is per-view state, living on whichever video node actually ran the
        // accumulation — always the main video view, because the Video Processing GUI binds its
        // buttons to the first video node that built it (addFiltersToVideoNode) while the flag
        // NODES themselves are shared singletons every video view reads.
        //
        // So without this the mirror saw the flag as on but its own result as null, took the
        // rolling-echo branch in getAdjustedVideoFrameSource instead, and overlaid the look view
        // with an "Echo Frames"-deep smear while the video view showed the full range. The two are
        // meant to be the same picture — that is the entire point of an overlay.
        this._fullABEchoResult = this.in.mirror._fullABEchoResult ?? null;
        // Mirrored too, because it selects between the two ways the composite is shown: while the
        // accumulation is still running it IS the frame, and once finished it is composited over
        // the live frame at the A-B Echo Opacity. Copying only the result would show a finished
        // pass as if it were still accumulating.
        this._fullABEchoRunning = this.in.mirror._fullABEchoRunning ?? false;
    }
}
