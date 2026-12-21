export function encodeTerrainFrame({data, W, H}) {
    // Preserve the source pixel grid for phone photographs and only resize
    // beyond the worker limits. No EXIF, names or file handles leave the page.
    const factor = Math.min(1, 4096 / Math.max(W, H), Math.sqrt(12600000 / (W * H)));
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    canvas.getContext("2d").putImageData(new ImageData(data, W, H), 0, 0);
    let target = canvas;
    if (factor < 1) {
        target = document.createElement("canvas");
        target.width = Math.floor(W * factor);
        target.height = Math.floor(H * factor);
        target.getContext("2d").drawImage(canvas, 0, 0, target.width, target.height);
    }
    for (const quality of [0.95, 0.85, 0.7]) {
        const imageUrl = target.toDataURL("image/jpeg", quality);
        if (imageUrl.startsWith("data:image/jpeg;base64,") && imageUrl.length <= 16 * 1024 * 1024) {
            return {imageUrl, width: target.width, height: target.height};
        }
    }
    throw new Error("This frame is too large to encode. Try a smaller source image.");
}

export function terrainCameraMatch(row, {width, height}) {
    const {lat, lon, heading, pitch, roll, hfov, alt_m, aglM} = row;
    if (![lat, lon, heading, pitch, roll, hfov, alt_m, aglM].every(Number.isFinite)
        || Math.abs(lat) >= 90 || Math.abs(lon) > 180 || Math.abs(pitch) > 90
        || Math.abs(roll) > 90 || hfov <= 0 || hfov >= 180 || !(width > 0 && height > 0)) {
        throw new Error("Invalid terrain camera");
    }
    return {
        picture: [width, height], lensKey: "pinhole",
        free: {position: true, roll: true, fov: true},
        // Preserve the fitted elevation even when Sitrec uses different terrain.
        lat, lon, mslMetres: alt_m,
        // A positive worker roll tips the camera right axis down. Sitrec's
        // cameraBasis tips that axis up. FOV on ptzAngles is vertical.
        azDeg: heading, elDeg: pitch, rollDeg: -roll,
        vfovDeg: 360 / Math.PI * Math.atan(Math.tan(hfov * Math.PI / 360) * height / width),
    };
}
