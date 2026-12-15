// Resolve an inactive movie without switching the witness pane. Ambiguous
// filenames must not silently select the wrong clip.
import {NodeMan} from "../Globals";

export function findVideo(name) {
    const vid = NodeMan.get(name, false)?.videoData;
    if (vid) return vid;
    const entries = NodeMan.get("video", false)?.videos?.filter(v => v.fileName === name);
    return entries?.length === 1 ? entries[0].videoData : null;
}

// getImage can return a loading placard or a nearby cached image while it
// starts a decode. The cache reports an empty slot as undefined, null or
// false. In particular a placard must never become a held first/last frame.
export function decodedImage(source,frame) {
    source.update?.();
    const image = source.getImage(frame);
    if (!image?.width || !image.height) return;
    if (source.isFrameCached ? !source.isFrameCached(frame) :
        source.isFrameLoaded && !source.isFrameLoaded(frame)) return;
    return image;
}
