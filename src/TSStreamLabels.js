// TSParser can use the four bytes of a private registration descriptor as
// the codec name for type 0x06. Only expose labels fixed by the stream type.
// Check older sidecars as well as streams parsed in the current session.
const labels = new Map([
    [0x01, "mpeg1video"], [0x02, "mpeg2video"], [0x03, "mp3"], [0x04, "mp3"],
    [0x0f, "aac"], [0x11, "aac"], [0x15, "timed_id3"], [0x1b, "h264"], [0x24, "hevc"],
    [0x81, "ac3"], [0x87, "eac3"], [0xf0, "private_data"], [0xf1, "private_data"],
]);

export function publicStreamCodec(streamType, codec) {
    const label = labels.get(Number(streamType));
    return label && codec === label ? label : "unknown";
}
