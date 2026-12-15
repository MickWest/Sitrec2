import {audioChoices, selectedAudio, exportAudioOptions} from "../src/ExportAudio";

const sit = {fps: 30, frames: 300};
const plan = {fps: 30, totalFrames: 90, playbackSpeed: 1, loops: 1, skippedDuplicateFrames: 0};

function recording(id, visible = true) {
    const audioHandler = {decodingComplete: true, isMuted: true, originalFps: 30,
        getAudioBufferForExport: jest.fn(() => ({id, duration: 10}))};
    return {id, fileName: "https://example.test/media/" + id + ".mp4?private", visible,
        videoData: {frames: 300, audioHandler}};
}

function setup() {
    const video = recording("video"), video2 = recording("video2", false), extra = recording("video3");
    video.extraVideoViews = [extra];
    const nodes = {get: id => ({video, video2})[id]};
    const choices = audioChoices(nodes);
    const audio = (options = {}, source = false) => exportAudioOptions(nodes, sit, {...plan, ...options}, 30,
        selectedAudio(choices, source ? "source" : "viewport"), source);
    return {video, video2, extra, nodes, choices, audio};
}

test("an export starts silent and never falls back to another recording", () => {
    const {video2, nodes, choices, audio} = setup();
    expect(choices[1].label).toBe("V2 · video2.mp4 · hidden · muted");
    expect(audio()).toEqual({});
    expect(exportAudioOptions(nodes, sit, plan, 0)).toEqual({});
    choices[1].selected = true;
    expect(audio()).toMatchObject({audioBuffer: {id: "video2"}, audioDuration: 3, audioStartTime: 1});
    expect(audio({}, true)).toEqual({});
    expect(audioChoices(nodes).every(c => !c.selected)).toBe(true);
    expect(choices[0].handler.getAudioBufferForExport).not.toHaveBeenCalled();
    video2.videoData = recording("replacement").videoData;
    expect(audio()).toEqual({});
});

test("source render only uses its checked recording, with the source frame offset", () => {
    const {video, choices, audio} = setup();
    video.startOffsetSeconds = 2;
    choices.forEach(c => c.selected = true);
    expect(audio({}, true)).toMatchObject({audioBuffer: {id: "video"}, audioStartTime: 1});
    expect(choices[1].handler.getAudioBufferForExport).not.toHaveBeenCalled();
});

test.each([{loops: 2}, {pingPong: true}, {playbackSpeed: 2}, {skippedDuplicateFrames: 1}])(
    "incompatible plan stays silent %o", options => {
        const {choices, audio} = setup();
        choices[0].selected = true;
        expect(audio(options)).toEqual({});
    });

test.each([false, true])("mixes only checked recordings, timed = %s", async timed => {
    const {extra, choices, audio} = setup();
    choices[0].selected = choices[2].selected = true;
    if (timed) extra.startOffsetSeconds = 2;
    const starts = [];
    const prior = global.OfflineAudioContext;
    global.OfflineAudioContext = class {
        createBufferSource() {
            return {connect() {}, start(...args) { starts.push([this.buffer.id, ...args]); }};
        }
        startRendering() { return {}; }
    };
    try {
        await audio().audioChunks.next();
        expect(starts).toEqual([["video", 0, 1, 9], ["video3", timed ? 1 : 0, timed ? 0 : 1, timed ? 10 : 9]]);
        expect(choices[1].handler.getAudioBufferForExport).not.toHaveBeenCalled();
    } finally {
        global.OfflineAudioContext = prior;
    }
});
