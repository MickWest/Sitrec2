// Use the same columns as CNodeTrack's MISB CSV export. The normal import
// path owns interpolation, track selectors, undo and file persistence.
const columns = {
    lat: ["SensorLatitude", -90, 90],
    lon: ["SensorLongitude", -180, 180],
    alt: ["SensorTrueAltitude", -Infinity, Infinity],
    heading: ["PlatformHeadingAngle", 0, 360],
    pitch: ["PlatformPitchAngle", -90, 90],
    roll: ["PlatformRollAngle", -180, 180],
    azimuth: ["SensorRelativeAzimuthAngle", -360, 360],
    elevation: ["SensorRelativeElevationAngle", -180, 180],
    sensorRoll: ["SensorRelativeRollAngle", -360, 360],
    vfov: ["SensorVerticalFieldofView", 0, 180],
    hfov: ["SensorHorizontalFieldofView", 0, 360],
};

export function trackToCSV(name, points) {
    if (typeof name !== "string" || !/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,79}$/u.test(name) || name.trim() !== name) {
        throw new Error("Use a track name with letters, numbers, spaces, underscores or hyphens");
    }
    if (!Array.isArray(points) || points.length < 2) throw new Error("Supply at least two track points");
    const keys = Object.keys(columns).filter(k => ["lat", "lon", "alt"].includes(k) || points[0]?.[k] !== undefined);
    const rows = [["UnixTimeStamp", ...keys.map(key => columns[key][0])].join(",")];
    let previous = -Infinity;
    for (const [index, point] of points.entries()) {
        const time = typeof point?.time === "string" && /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(point.time)
            ? Date.parse(point.time) : point?.time;
        if (!Number.isSafeInteger(time) || !Number.isFinite(new Date(time).getTime()) || time <= previous) {
            throw new Error("Expected increasing ISO times with zone or Unix milliseconds at point " + index);
        }
        previous = time;
        for (const key of Object.keys(point)) {
            if (key !== "time" && !keys.includes(key)) throw new Error("Unexpected field " + key + " at point " + index);
        }
        const values = keys.map(key => {
            const [, min, max] = columns[key], value = point[key];
            if (!Number.isFinite(value) || value < min || value > max || (key.endsWith("fov") && !value)) {
                throw new Error("Invalid or missing " + key + " at point " + index);
            }
            return value;
        });
        rows.push([time, ...values].join(","));
    }
    return rows.join("\n");
}
