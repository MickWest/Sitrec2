/**
 * Module: shared utility helpers.
 *
 * Responsibilities:
 * - Provide general-purpose math, string, file, hashing, and UI utility helpers.
 * - Centralize small cross-module helpers used throughout the Sitrec client.
 */
import {infoDiv, Sit, SitchMan} from "./Globals";
import * as LAYER from "./LayerMasks";
import {assert} from "./assert";
import {par} from "./par";
import {abs, acos, asin, atan, atan2, cos, degrees, floor, radians, sin, tan} from "./mathUtils";
import {bytesToBinaryString} from "./SafeArrays";

const MD5 = function(d){var r = M(V(Y(X(d),8*d.length)));return r.toLowerCase()};function M(d){for(var _,m="0123456789ABCDEF",f="",r=0; r<d.length; r++)_=d.charCodeAt(r),f+=m.charAt(_>>>4&15)+m.charAt(15&_);return f}function X(d){for(var _=Array(d.length>>2),m=0; m<_.length; m++)_[m]=0;for(m=0; m<8*d.length; m+=8)_[m>>5]|=(255&d.charCodeAt(m/8))<<m%32;return _}function V(d){for(var _="",m=0; m<32*d.length; m+=8)_+=String.fromCharCode(d[m>>5]>>>m%32&255);return _}function Y(d, _){d[_>>5]|=128<<_%32,d[14+(_+64>>>9<<4)]=_;for(var m=1732584193,f=-271733879,r=-1732584194,i=271733878,n=0; n<d.length; n+=16){var h=m,t=f,g=r,e=i;f=md5_ii(f=md5_ii(f=md5_ii(f=md5_ii(f=md5_hh(f=md5_hh(f=md5_hh(f=md5_hh(f=md5_gg(f=md5_gg(f=md5_gg(f=md5_gg(f=md5_ff(f=md5_ff(f=md5_ff(f=md5_ff(f,r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+0],7,-680876936),f,r,d[n+1],12,-389564586),m,f,d[n+2],17,606105819),i,m,d[n+3],22,-1044525330),r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+4],7,-176418897),f,r,d[n+5],12,1200080426),m,f,d[n+6],17,-1473231341),i,m,d[n+7],22,-45705983),r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+8],7,1770035416),f,r,d[n+9],12,-1958414417),m,f,d[n+10],17,-42063),i,m,d[n+11],22,-1990404162),r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+12],7,1804603682),f,r,d[n+13],12,-40341101),m,f,d[n+14],17,-1502002290),i,m,d[n+15],22,1236535329),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+1],5,-165796510),f,r,d[n+6],9,-1069501632),m,f,d[n+11],14,643717713),i,m,d[n+0],20,-373897302),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+5],5,-701558691),f,r,d[n+10],9,38016083),m,f,d[n+15],14,-660478335),i,m,d[n+4],20,-405537848),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+9],5,568446438),f,r,d[n+14],9,-1019803690),m,f,d[n+3],14,-187363961),i,m,d[n+8],20,1163531501),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+13],5,-1444681467),f,r,d[n+2],9,-51403784),m,f,d[n+7],14,1735328473),i,m,d[n+12],20,-1926607734),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+5],4,-378558),f,r,d[n+8],11,-2022574463),m,f,d[n+11],16,1839030562),i,m,d[n+14],23,-35309556),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+1],4,-1530992060),f,r,d[n+4],11,1272893353),m,f,d[n+7],16,-155497632),i,m,d[n+10],23,-1094730640),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+13],4,681279174),f,r,d[n+0],11,-358537222),m,f,d[n+3],16,-722521979),i,m,d[n+6],23,76029189),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+9],4,-640364487),f,r,d[n+12],11,-421815835),m,f,d[n+15],16,530742520),i,m,d[n+2],23,-995338651),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+0],6,-198630844),f,r,d[n+7],10,1126891415),m,f,d[n+14],15,-1416354905),i,m,d[n+5],21,-57434055),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+12],6,1700485571),f,r,d[n+3],10,-1894986606),m,f,d[n+10],15,-1051523),i,m,d[n+1],21,-2054922799),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+8],6,1873313359),f,r,d[n+15],10,-30611744),m,f,d[n+6],15,-1560198380),i,m,d[n+13],21,1309151649),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+4],6,-145523070),f,r,d[n+11],10,-1120210379),m,f,d[n+2],15,718787259),i,m,d[n+9],21,-343485551),m=safe_add(m,h),f=safe_add(f,t),r=safe_add(r,g),i=safe_add(i,e)}return Array(m,f,r,i)}function md5_cmn(d, _, m, f, r, i){return safe_add(bit_rol(safe_add(safe_add(_,d),safe_add(f,i)),r),m)}function md5_ff(d, _, m, f, r, i, n){return md5_cmn(_&m|~_&f,d,_,r,i,n)}function md5_gg(d, _, m, f, r, i, n){return md5_cmn(_&f|m&~f,d,_,r,i,n)}function md5_hh(d, _, m, f, r, i, n){return md5_cmn(_^m^f,d,_,r,i,n)}function md5_ii(d, _, m, f, r, i, n){return md5_cmn(m^(_|~f),d,_,r,i,n)}function safe_add(d, _){var m=(65535&d)+(65535&_);return(d>>16)+(_>>16)+(m>>16)<<16|65535&m}function bit_rol(d, _){return d<<_|d>>>32-_}

// Math utility functions are now imported from mathUtils.js

function metersFromMiles(m) {return 1609.344*m}
export function metersFromNM(m) {return 1852*m}
export function NMFromMeters(m) {return m/1852}

export const scaleF2M = 0.3048

export function f2m(f) {return f * scaleF2M}
export function m2f(m) {return m / scaleF2M}

export function unitsToMeters(units, value) {
    const lower = units.toLowerCase();

    switch (lower) {
        case "miles": return metersFromMiles(value)
        case "feet": case "ft": case "f": return f2m(value)
        case "meters": case "m": return value
        case "nm": return metersFromNM(value)
        case "km": case "kilometers": return value * 1000

        default: assert(false, "Unknown units: "+units);
    }


    return value

}

// pad a string with leading zeros if it is shorter than the required size
// longer numbers are returned unchanged
function pad(num, size) {
    const numString = num.toString()
    if (numString.length > size) return numString;
    const s = "0000000000000000000" + numString;
    return s.slice(-size);
}


export {metersFromMiles,MD5,abs,floor,sin,cos,tan,asin,acos,atan,atan2,radians,degrees,pad}


// in the input array, column 1 is the index, column 2 is the value
// expand it to a single array of one entry per frame
// if no keyfraomes for first (0) and last frame, then it's a flat
// extension of the first/last values.
// optionally specify which columns the index and the data come from
// NOTE: This is doing a simple linear interpolation, leading to discontinuities
// in the first derivative
// CHECK FIRST that it's accurate
// MAYBE JUST SMOOTH?
export function ExpandKeyframes(input, outLen, indexCol = 0, dataCol = 1, stepped = false, string = false, degrees = false, frameOffset = 0) {

    // if the first cell is "frame" then copy the array and remove the first cell
    if (typeof input[0][indexCol] === 'string' && input[0][indexCol].toLowerCase() === "frame") {
        console.warn("ExpandKeyframes: input[0][indexCol] is 'frame', removing it from the input array")
        input = input.slice(1);
    }


    if (string) stepped = true; // can't interpolate strings
    var out = new Array()
    var aFrame = parseInt(input[0][indexCol]) + frameOffset
    var aValue
    if (string)
        aValue = input[0][dataCol]
    else {
        aValue = parseFloat(input[0][dataCol])
        assert(!isNaN(aValue), "ExpandKeyframes: aValue is NaN for input[0]["+dataCol+"]="+input[0][dataCol])
        // if the frist frame number is not 0, then we need to fill in the gap
        if (aFrame > 0) {
            // interpolate a new frame 0
            // from the next two frames
            // assume it's not a string
            var bFrame = parseInt(input[1][indexCol]) + frameOffset;
            var bValue = parseFloat(input[1][dataCol])
            // find the value at frame 0
            // assume linear interpolation
            const zeroValue = aValue + (0 - aFrame) * (bValue - aValue) / (bFrame - aFrame)
            // at this single row at the start of the output array
            const newRow = [];
            newRow[indexCol] = 0;
            newRow[dataCol] = zeroValue;
            // and push it to the output array ins the first position, not push
            input.unshift(newRow);
            // and set aFrame to 0
            aFrame = 0;
            aValue = zeroValue;

        }


    }
    var f = 0;
    //input.forEach(function (frame, index) {
    for (var index = 1; index < input.length; index++) {
        var frame = input[index]
        var bFrame = parseInt(frame[indexCol]) + frameOffset
        if (string)
            bValue = frame[dataCol]
        else
            var bValue = parseFloat(frame[dataCol])

        // we are going to interpolate from aValue to bValue over the range aFrame to bFrame
        // if degrees, then we need to handle wrap-around
        // by adjusting aValue (not bValue, as that will need to be unchanged later)
        // example1: a=350, b=10, then we need to interpolate from -10 to 10
        // so we add 360 to a, and interpolate from 350 to 370
        // example2: a=10, b=350, then we need to interpolate from 370 to 350
        if (degrees) {
            if (Math.abs(bValue - aValue) > 180) {
                if (bValue > aValue)
                    aValue += 360
                else
                    aValue -= 360
            }
        }

        out.push(aValue)
        // console.log(f+": "+out[f]);
        f++;
        for (var i = aFrame + 1; i < bFrame; i++) {
            if (stepped)
                out.push(aValue);
            else
                out.push(aValue + (i - aFrame) * (bValue - aValue) / (bFrame - aFrame))
            f++;
        }

        aFrame = bFrame
        aValue = bValue
    }
    // fill up any remaining with the last frame
    // will be at least one, as the last fencepost possible is outLen-1
    // and the above always stops short of the last fencepost
    // for (var i = aFrame; i < outLen-1; i++) {
    //     out.push(aValue)
    // }

    // Emit the last keyframe on its own frame, then carry the last segment's
    // per-frame slope to the end. At this point `out` holds frames 0..aFrame-1:
    // every segment above pushes its START value and the frames up to, but not
    // including, its end, so the final keyframe (aFrame, aValue) is still
    // unemitted. The previous version started the extrapolation from
    // out[out.length-1] — the value at aFrame-1 — which put the last keyframe,
    // and every frame after it, one frame late (a 30 fps MISB angle column
    // resampled from 10 Hz rows showed a full-frame lag over its last three
    // frames). Stepped columns repeat the last value, as before.
    if (out.length < outLen) {
        const perFrame = (stepped || out.length < 2) ? 0 : out[out.length - 1] - out[out.length - 2];
        for (var i = aFrame; i < outLen; i++) {
            out.push(stepped ? aValue : aValue + (i - aFrame) * perFrame);
        }
    }


    return out;
}

// same as above, but with stepped keyframes
// (i.e. no interpolation
export function SteppedKeyframes(input, outLen, indexCol = 0, dataCol = 1) {
    return ExpandKeyframes(input, outLen, indexCol, dataCol, true)
}

// A priority list lets a full-range MISB field fall back to its legacy field
// per row without overwriting either recorded column. A single index retains
// the existing behavior, including an explicitly selected source column.
function misbColumnValue(row, columnIndex) {
    if (!Array.isArray(columnIndex)) return row[columnIndex];
    for (const column of columnIndex) {
        if (Number.isFinite(row[column])) return row[column];
    }
    return row[columnIndex[columnIndex.length - 1]];
}

// array is an array of objects, one per frame
// each object has a "misbRow" array of values
// misbRow is the MISB data for that frame, a row from the full MISB data 2D array
// and we've get the columnIndex into that
// however a misbRow might be reused over several frames
// so first creat an array of [frame, misbRow] pairs for the first usage of each misbRow
// `degrees` makes the interpolation between keyframes take the SHORT way around the
// 0/360 seam. It matters whenever keyframes are sparse: an azimuth going 0.03 -> 359.3
// in one keyframe step is a 0.7 degree change, but interpolated as plain numbers it
// sweeps 359 degrees the other way, and every frame in between points somewhere wrong.
// Per-frame MISB (30 fps video) hides this because consecutive keyframes are adjacent
// frames with nothing to interpolate; a 1 Hz source resampled to 30 fps puts ~30
// frames inside each step and the sweep is glaring.
export function ExpandMISBKeyframes(array, columnIndex, degrees = false) {
    // EXACT-TIME PATH. A CNodeTrackFromMISB array carries, per frame, the two
    // rows that bracket the frame's time and the fraction between them — the
    // same slot and fraction its position was interpolated with. Interpolating
    // the column on that rule puts every value at the frame's TRUE time. The
    // keyframe path below cannot: it places a row's value at the first whole
    // frame that reached the row, so a row falling between two frames lands up
    // to a frame late while the position does not, and a sightline built from
    // a lagging angle column and an exact position points a frame behind where
    // the sensor really was. Falls through to the keyframe path when a frame
    // lacks its bracketing rows or the column is not numeric in one of them.
    const exact = expandMISBColumnByTime(array, columnIndex, degrees);
    if (exact) return exact;

    const keyframes = []
    let lastMISBRow = null;
    for (let i=0;i<array.length;i++) {
        const misbRow = array[i].misbRow
        if (misbRow !== lastMISBRow) {
            const value = misbColumnValue(misbRow, columnIndex);
            keyframes.push([i,value])
            lastMISBRow = misbRow
        }
    }

    if (keyframes.length < 1  ) {
        throw new Error("No keyframes found");
    }

    // If we only have one keyframe, this can happen during initial load when Sit.frames
    // is still at its default value (e.g., 900) but the actual video/KLV data is shorter.
    // In this case, return a constant array filled with that single value.
    // When the video finishes loading and Sit.frames is updated to the correct value,
    // this function will be called again with the proper frame count.
    if (keyframes.length === 1 ) {
        console.warn("ExpandMISBKeyframes: only one keyframe found - returning constant array. This may be temporary during initial load. Sit.frames=" + Sit.frames + ", array.length=" + array.length);
        const constantValue = keyframes[0][1];
        return new Array(array.length).fill(constantValue);
    }

    // then just expand it.
    return ExpandKeyframes(keyframes, array.length, 0, 1, false, false, degrees)


}

// One column of a MISB track, interpolated per frame between the rows that
// bracket each frame's time (see ExpandMISBKeyframes). Returns null when the
// array does not carry that information for every frame, or the column is not
// a finite number in every bracketing row, so the caller can fall back.
function expandMISBColumnByTime(array, columnIndex, degrees) {
    const n = array.length;
    if (n === 0) return null;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
        const entry = array[i];
        const rowA = entry.misbRow, rowB = entry.misbNextRow, t = entry.misbFraction;
        if (!rowA || !rowB || !Number.isFinite(t)) return null;
        const a = misbColumnValue(rowA, columnIndex), b = misbColumnValue(rowB, columnIndex);
        if (typeof a !== "number" || typeof b !== "number"
            || !Number.isFinite(a) || !Number.isFinite(b)) return null;
        let delta = b - a;
        // Angles take the short way round the 0/360 seam, as the keyframe path does.
        if (degrees && Math.abs(delta) > 180) delta -= Math.sign(delta) * 360;
        out[i] = a + delta * t;
    }
    return out;
}

/**
 * (ChatGPT)
 * Returns a value from a specific column (`dataColumn`) based on the frame number provided.
 * It searches for the first row where the value in the `frameColumn` is less than or equal to the `frameNumber`
 * but the next row's `frameColumn` value is greater than the `frameNumber`.
 *
 * If the `frameNumber` is greater than or equal to the last value in `frameColumn`, the function will
 * return the value from `dataColumn` of the last row.
 *
 * @param {Array} data - The 2D array containing the data to search.
 * @param {number} frameColumn - The column index which contains frame numbers.
 * @param {number} dataColumn - The column index from which the result value should be returned.
 * @param {number} frameNumber - The frame number to search for.
 *
 * @returns {any|null} The value from `dataColumn` based on the search criteria or null if no match is found.
 */
export function getArrayValueFromFrame(data, frameColumn, dataColumn, frameNumber) {
    for (let i = 0; i < data.length - 1; i++) {
        if (data[i][frameColumn] <= frameNumber && data[i + 1][frameColumn] > frameNumber) {
            return data[i][dataColumn];
        }
    }

    // Handle the case where frameNumber is greater than or equal to the last value in frameColumn
    if (data[data.length - 1][frameColumn] <= frameNumber) {
        return data[data.length - 1][dataColumn];
    }

    return null; // Return null or another appropriate value if no match is found.
}


export function metersPerSecondFromKnots(k) {
//    return 1.68781 * k  // old was ft per second
    return 0.514444 * k
}

export function knotsFromMetersPerSecond(ms) {
    return ms / 0.514444
}

// given a time in ms, an interval in ms, and function f
// then call f for that time, every interval
export async function doOver(time, interval, f) {
    for (var t=0;t<=time;t+=interval) {
        f(t);
        await sleep(interval)
    }
}

// Compute a bounding box for rendered text using the TextMetrics API.
// Returns { left, top, right, bottom, width, height } relative to the baseline origin.
export function getTextBBox(ctx, text) {
    const m = ctx.measureText(text);
    const left = -m.actualBoundingBoxLeft;
    const top = -m.actualBoundingBoxAscent;
    const right = m.actualBoundingBoxRight;
    const bottom = m.actualBoundingBoxDescent;
    // actualBoundingBox measurements exclude leading/trailing whitespace,
    // so fall back to metrics.width when the text has outer spaces.
    const width = text.trim() === text ? right - left : m.width;
    const height = bottom - top;
    return { left, top, right, bottom, width, height };
}

export const loadImage = async (src) => {
    return new Promise((resolve, reject) => {
        let img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image loading failed'));
        img.src = src;
    });
};

export function vdump(v,decimals,a='(', b=')') {
    if (v.position !== undefined) {
        v = v.position;
        a='P'+a
    }
    if (decimals === undefined)
        return (a+v.x+","+v.y+","+v.z+b)
    else
        return (a+v.x.toFixed(decimals)+","+v.y.toFixed(decimals)+","+v.z.toFixed(decimals)+b)
}

let scrollTop, scrollLeft
export function disableScroll() {
    // Get the current page scroll position
    scrollTop =
        window.pageYOffset || document.documentElement.scrollTop;
    scrollLeft =
        window.pageXOffset || document.documentElement.scrollLeft;

        // if any scroll is attempted,
        // set this to the previous value
        window.onscroll = function() {
            window.scrollTo(scrollLeft, scrollTop);
        };
}

export function enableScroll() {
    window.onscroll = function() {};
}

// check if three 2D XY points are clockwise
// We calculate, essentially, the z component 3D cross product of the vectors p0->p1 and p0->p2
// which is the same as the 2D cross product
export function clockwiseXY(p0,p1,p2) {
    const ax = p1.x-p0.x
    const ay = p1.y-p0.y
    const bx = p2.x-p0.x
    const by = p2.y-p0.y
    const zCross = ax * by - ay * bx
    return zCross > 0
}

export function clockwiseZX(p0,p1,p2) {
    const ax = p1.z-p0.z
    const ay = p1.x-p0.x
    const bx = p2.z-p0.z
    const by = p2.x-p0.x
    const zCross = ax * by - ay * bx
    return zCross > 0
}




// given three points A,B,C forming a triangle
// adjust point B, so that ABC is a right angle
export function makeBRight(A,B,C) {
    const ABN = B.clone().sub(A).normalize()
    const CB = B.clone().sub(C)
    const CB_dot_ABN = CB.dot(ABN)
    const CB_on_ABN = ABN.clone().multiplyScalar(-CB_dot_ABN)
    B.add(CB_on_ABN)
}

export function interpolate(a,b,fraction) {
    return a+fraction*(b-a)
}


export function utcDate(d) {
    return d.toISOString().replace('T',' ').replace('Z',' UTC')
}

export function timezoneAbbreviation() {
    let [, tzName] = /.*\s(.+)/.exec((new Date()).toLocaleDateString(navigator.language, { timeZoneName: 'short' }));
    return tzName;
}

export function localDate(d) {
   // let timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return d.toLocaleString() +" "+timezoneAbbreviation()
}



// Extract the nth element from every row of a 2D array.
export const arrayColumn = (arr, n) => arr.map(row => row[n]);

/* View in fullscreen */
// Returns the requestFullscreen promise (where the browser provides one) so
// callers can detect a DENIED request — denial fires no fullscreenchange
// event, only a rejection.
export function openFullscreen() {
    var elem = document.documentElement;
    if (elem.requestFullscreen) {
        return elem.requestFullscreen();
    } else if (elem.webkitRequestFullscreen) { /* Safari */
        return elem.webkitRequestFullscreen();
    } else if (elem.msRequestFullscreen) { /* IE11 */
        return elem.msRequestFullscreen();
    }
} /* Close fullscreen */
export function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement);
}

// Modern browsers reject a denied request without firing fullscreenchange.
// Older WebKit can return no promise, so listen before requesting and bound the wait.
export function requestExportFullscreen() {
    if (isFullscreen()) return Promise.resolve(true);
    return new Promise(resolve => {
        const changed = () => finish(isFullscreen());
        const denied = () => finish(false);
        const timer = setTimeout(changed, 3000);
        function finish(entered) {
            clearTimeout(timer);
            document.removeEventListener("fullscreenchange", changed);
            document.removeEventListener("webkitfullscreenchange", changed);
            document.removeEventListener("fullscreenerror", denied);
            document.removeEventListener("webkitfullscreenerror", denied);
            resolve(entered);
        }
        document.addEventListener("fullscreenchange", changed);
        document.addEventListener("webkitfullscreenchange", changed);
        document.addEventListener("fullscreenerror", denied);
        document.addEventListener("webkitfullscreenerror", denied);
        try {
            openFullscreen()?.then(changed, denied);
        } catch {
            denied();
        }
    });
}

export function closeFullscreen() {
    if (!isFullscreen()) return;
    if (document.exitFullscreen) {
        document.exitFullscreen();
    } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
    } else if (document.msExitFullscreen) {
        document.msExitFullscreen();
    }
}

export function drawVideoWatermark(ctx, width) {
    const watermark = process.env.BUILD_VERSION_STRING;
    if (watermark) {
        ctx.save();
        ctx.font = '12px Arial';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(watermark, width - 10, 2);
        ctx.restore();
    }
}

function getVersionString() {
    if(typeof document !== 'undefined')
        return MD5(document.lastModified)
    else
        return "n/a";
}
export const versionString = getVersionString() // if we want to make version-unique names

// difference between two angles, accounting for wrap around and angles <0 and >=360
export function angleDifferenceDeg(a,b) {
    while (a<0) a+=360;
    while (a>=360) a-=360;
    while (b<0) b+=360;
    while (b>=360) b-=360;
    var d = Math.abs(b-a);
    if (d > 180) d = 360-d
    return d
}

export function isSubdomain(domainToCheck, baseDomain) {
    domainToCheck = domainToCheck.toLowerCase();
    baseDomain = baseDomain.toLowerCase();

    // Exact match or subdomain match (e.g. "www.example.org" matches "example.org")
    return domainToCheck === baseDomain || domainToCheck.endsWith('.' + baseDomain);
}

// // Example usage:
// console.log(isSubdomain("www.example.org", "example.org")); // Should return true
// console.log(isSubdomain("example.org", "example.org"));     // Should return true
// console.log(isSubdomain("forum.example.org", "example.org"));// Should return true
// console.log(isSubdomain("example.com", "example.org"));     // Should return false
// console.log(isSubdomain("test.com", "example.org"));         // Should return false


// export function getFileExtension(url) {
//     // Find the last dot in the URL
//     const lastDotIndex = url.lastIndexOf('.');
//
//     // Extract the extension from the last dot to the end of the string
//     // If there is no dot, or it's the first character (unlikely for URLs but could be for file paths), return an empty string
//     if (lastDotIndex === -1 || lastDotIndex === 0) return '';
//
//     // Return the substring from the character after the dot to the end of the string
//     return url.substring(lastDotIndex);
// }

// Example usage
// var url = "http://example.com/file.html";
// var ext = getFileExtension(url); // ext would be '.html'


export function isHttpOrHttps(url) {
    const pattern = /^(http|https):\/\//;
    return pattern.test(url);
}

export function stripURLSuffixPreservingHashParameters(filename) {
    let stripped = String(filename).split("?")[0];

    // Trim trailing URL fragment (e.g. "model.glb#cache").
    // Tilde-delimited metadata sections (e.g. ~L24.5~) are not affected.
    const lastDotIndex = stripped.lastIndexOf(".");
    const hashAfterExtensionIndex = lastDotIndex >= 0 ? stripped.indexOf("#", lastDotIndex) : -1;
    if (hashAfterExtensionIndex !== -1) {
        stripped = stripped.slice(0, hashAfterExtensionIndex);
    }

    return stripped;
}

export function getFileExtension(filename) {
    // Strip URL query/hash so presigned/cached URLs still map to the underlying file extension.
    filename = stripURLSuffixPreservingHashParameters(filename);
    let splitDot = filename.toLowerCase().split('.')
    let fileExt = splitDot.pop();
    // if the extension ends in a / then we are probably trying to load an attachment
    // like https://www.metabunk.org/attachments/n615ux-track-egm96-kml.54528/
    // from Metabunk, so the extension is actually the end of the string before the last .
    // and the dots have been replaced with dashes
    if (fileExt.slice(-1) === "/") {
        var beforeExt = splitDot.pop();
        fileExt = beforeExt.split('-').pop()
    }

    // handle specific extensions like .sitch.js
    // get the part of the filename before the last dot
    // and if it's a recognized type them prepend it to the extension
    // returning, for example, sitch.js
    if (fileExt === "js") {
        let prev = splitDot.pop();
        // it pre starts with "sit" then either:
        // 1 - it's a sitch.js file or
        // 2 - it' a code sitch, like SITAFR179.js
        // the first is the most likely, coing forward, but we want to support
        // the second for backwards compatibility
        if (prev.startsWith("sit")) {
            // so we just pretend it's got a sitch.js extension
            prev = "sitch"
        }

        fileExt = prev +"."+ fileExt;
    }

    return fileExt;
}

// Finds the current browser URL, strips off the parameters, and adds new ones
// then pushes it, if changed
export function setURLParameters(params) {

    const oldURL = window.location.href;

    // get the base of the URL (e.g. https://www.metabunk.org/sitrec/
    var url = oldURL.split('?')[0];

    // and add that to the base URL
    url += "?sitch=" + Sit.name + params;

    if (oldURL.localeCompare(url) !== 0) {
        // then push the current state, so we can go back
        window.history.pushState({}, null, url);
    }

}

export function stripParentheses(callStack) {
    return callStack.replace(/\(.*?\)/g, '');
}

export function cleanCSVText(buffer) {
    // buffer is an ArrayBuffer
    // replace any occurrence of the byte sequence E2 80 90 with two spaces and a single -
    // this is because parseFloat can't handle the unicode character
    const uint8Array = new Uint8Array(buffer);
    const length = uint8Array.length;
    for (let i = 0; i < length - 2; i++) {
        if (uint8Array[i] === 226 && uint8Array[i + 1] === 128 && uint8Array[i + 2] === 144) {
            uint8Array[i] = 32;       // ascii code for space
            uint8Array[i + 1] = 32;
            uint8Array[i + 2] = 45;  //
        }
    }
    // convert back to ArrayBuffer and return
    return uint8Array.buffer;


}

export const sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay))

export function areArrayBuffersEqual(buffer1, buffer2) {
    if (buffer1.byteLength !== buffer2.byteLength) {
        return false;
    }

    const view1 = new Uint8Array(buffer1);
    const view2 = new Uint8Array(buffer2);

    for (let i = 0; i < view1.length; i++) {
        if (view1[i] !== view2[i]) {
            return false;
        }
    }

    return true;
}

// Helper function to convert ArrayBuffer to String
export function arrayBufferToString(buffer) {
    return bytesToBinaryString(new Uint8Array(buffer));
}

// Helper function to convert String to ArrayBuffer
export function stringToArrayBuffer(str) {
    var buf = new ArrayBuffer(str.length); // 1 byte for each char
    var bufView = new Uint8Array(buf);
    for (var i=0, strLen=str.length; i<strLen; i++) {
        bufView[i] = str.charCodeAt(i);
    }
    return buf;
}

// if layers is a string then it's a layer make name
// so we prepend it with MASK_ to get the layer mask index
// and then get the value from the LAYER object
// so             layers: "HELPERS",
// becomes         layers: LAYER.MASK_HELPERS,
export function normalizeLayerType(layers) {
    if (typeof layers === "string") {
        var layerName = layers;
        layers = LAYER["MASK_" + layers]
        assert(layers !== undefined, "CNode3DGroup layer name not found: " + layerName)
    }
    return layers;
}

export function stripComments(expression) {
    // and strip out any comments in the form /* ... */
//    expression = expression.replace(/\/\*.*\*\//g, "")
    expression = expression.replace(/\/\*[\s\S]*?\*\//g, "");

    // strip comments from the string
    // anything from a // to a newline
    expression = expression.replace(/\/\/.*\n/g, "\n")

    return expression
}

export function mebug(x) {
    infoDiv.innerHTML += x+"<br>";
}

// This function, roundIfClose, rounds the value to the nearest integer
// only if the difference between the value and that integer is within
// the specified epsilon (defaulted to 1e-9).
// If the difference is greater than epsilon, it returns the original value unmodified.
export function roundIfClose(value, epsilon = 1e-9) {
    const roundedValue = Math.round(value);
    if (Math.abs(value - roundedValue) < epsilon) {
        return roundedValue;
    }
    return value;
}

// Escape a string for use as XML text or an attribute value. Track and sitch
// names reach the KML exporters verbatim, and a name as ordinary as
// "Search & Rescue" makes the whole document unparseable without this.
export function escapeXML(s) {
    return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}


/**
 * findStep function
 * This function calculates the largest step value that can be used to divide a given range into a specified number of steps.
 * It ensures that the step value is a multiple of the specified steps array.
 * The function will return the largest step value that meets the criteria.
 */
export function findStep(range, maxSteps = 10, steps = [1,2,3,4, 5]) {
    let step;
    let pow = 0; // Power of 10 to multiply the step value, increment when we cycle the steps array
    let index = 0; // Index to iterate over the steps array

    assert(range > 0, "range must be greater than 0");
    assert(maxSteps > 0, "maxSteps must be greater than 0");

    while (1) {
        step = steps[index] * Math.pow(10, pow);
        if (range / step < maxSteps) {
            break;
        }
        index = (index + 1) % steps.length
        if (index === 0) {
            pow++;
        }
    }

    return step; // Return the largest step value that meets the criteria
}


// Function to globally disable all input
export function disableAllInput(message) {
    if (!document.getElementById('input-blocker')) {
        const overlay = document.createElement('div');
        overlay.id = 'input-blocker';
        overlay.style.position = 'fixed';
        overlay.style.top = 0;
        overlay.style.left = 0;
        overlay.style.width = '100vw';
        overlay.style.height = '100vh';
        overlay.style.display = 'flex';
        overlay.style.flexDirection = 'column';
        overlay.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
        overlay.style.zIndex = 20000;
        overlay.style.pointerEvents = 'auto';
        overlay.style.justifyContent = 'center';
        overlay.style.alignItems = 'center';
        overlay.style.color = '#fff';
        overlay.style.transition = 'background-color 0.2s, opacity 5s';
        
        const messageDiv = document.createElement('div');
        messageDiv.id = 'input-blocker-message';
        messageDiv.style.fontSize = '48px';
        messageDiv.style.marginBottom = '20px';
        messageDiv.textContent = message;
        
        const filenameDiv = document.createElement('div');
        filenameDiv.id = 'input-blocker-filename';
        filenameDiv.style.fontSize = '24px';
        filenameDiv.style.marginBottom = '20px';
        filenameDiv.style.display = 'none';
        
        const progressContainer = document.createElement('div');
        progressContainer.id = 'input-blocker-progress-container';
        progressContainer.style.display = 'none';
        progressContainer.style.width = '400px';
        progressContainer.style.flexDirection = 'column';
        progressContainer.style.alignItems = 'center';
        
        const progressBarBg = document.createElement('div');
        progressBarBg.style.width = '100%';
        progressBarBg.style.height = '30px';
        progressBarBg.style.backgroundColor = 'rgba(255, 255, 255, 0.3)';
        progressBarBg.style.borderRadius = '15px';
        progressBarBg.style.overflow = 'hidden';
        progressBarBg.style.marginBottom = '10px';
        
        const progressBar = document.createElement('div');
        progressBar.id = 'input-blocker-progress-bar';
        progressBar.style.width = '0%';
        progressBar.style.height = '100%';
        progressBar.style.backgroundColor = '#4CAF50';
        progressBar.style.transition = 'width 0.3s ease';
        
        const progressText = document.createElement('div');
        progressText.id = 'input-blocker-progress-text';
        progressText.style.fontSize = '18px';
        progressText.style.marginTop = '10px';
        
        progressBarBg.appendChild(progressBar);
        progressContainer.appendChild(progressBarBg);
        progressContainer.appendChild(progressText);
        
        overlay.appendChild(messageDiv);
        overlay.appendChild(filenameDiv);
        overlay.appendChild(progressContainer);
        
        document.body.appendChild(overlay);
    }

    document.addEventListener('keydown', preventDefaultHandler, true);
    document.addEventListener('keyup', preventDefaultHandler, true);
    document.addEventListener('mousedown', preventDefaultHandler, true);
    document.addEventListener('mouseup', preventDefaultHandler, true);
    document.addEventListener('click', preventDefaultHandler, true);
}

export function initUploadProgress(filename, totalBytes) {
    const filenameDiv = document.getElementById('input-blocker-filename');
    const progressContainer = document.getElementById('input-blocker-progress-container');
    const progressBar = document.getElementById('input-blocker-progress-bar');
    const progressText = document.getElementById('input-blocker-progress-text');
    
    if (filenameDiv && progressContainer && progressBar && progressText) {
        filenameDiv.textContent = filename;
        filenameDiv.style.display = 'block';
        progressContainer.style.display = 'flex';
        
        progressBar.style.width = '0%';
        
        const totalMB = (totalBytes / 1024 / 1024).toFixed(2);
        progressText.textContent = `0.00 MB / ${totalMB} MB (0.0%)`;
    }
}

export function updateUploadProgress(filename, uploadedBytes, totalBytes, speedMbps) {
    const filenameDiv = document.getElementById('input-blocker-filename');
    const progressContainer = document.getElementById('input-blocker-progress-container');
    const progressBar = document.getElementById('input-blocker-progress-bar');
    const progressText = document.getElementById('input-blocker-progress-text');
    
    if (filenameDiv && progressContainer && progressBar && progressText) {
        filenameDiv.textContent = filename;
        filenameDiv.style.display = 'block';
        progressContainer.style.display = 'flex';
        
        const percentage = (uploadedBytes / totalBytes * 100).toFixed(1);
        progressBar.style.width = percentage + '%';
        
        const uploadedMB = (uploadedBytes / 1024 / 1024).toFixed(2);
        const totalMB = (totalBytes / 1024 / 1024).toFixed(2);
        
        let text = `${uploadedMB} MB / ${totalMB} MB (${percentage}%)`;
        if (speedMbps !== undefined && speedMbps > 0) {
            text += ` - ${speedMbps.toFixed(1)} Mb/s`;
        }
        progressText.textContent = text;
    }
}

// Function to enable input
export function enableAllInput() {
    const overlay = document.getElementById('input-blocker');
    if (overlay) {
        overlay.remove(); // Remove the overlay
    }

    // Remove global event blockers
    document.removeEventListener('keydown', preventDefaultHandler, true);
    document.removeEventListener('keyup', preventDefaultHandler, true);
    document.removeEventListener('mousedown', preventDefaultHandler, true);
    document.removeEventListener('mouseup', preventDefaultHandler, true);
    document.removeEventListener('click', preventDefaultHandler, true);
}

// Event handler to prevent default behavior
// The input blocker's own controls. Everything else on the page is deliberately dead while
// the blocker is up, but these buttons ARE the blocker's UI - swallowing their clicks makes
// the overlay uninterruptible. Kept as a set because the list has grown past one: a button
// added to the overlay but not listed here looks live and does nothing when clicked.
const INPUT_BLOCKER_BUTTON_IDS = new Set([
    'input-blocker-abort-button',
    'input-blocker-enough-button',
]);

function preventDefaultHandler(e) {
    // Allow clicks on the input blocker's own buttons (Abort, Enough)
    if (e.target && INPUT_BLOCKER_BUTTON_IDS.has(e.target.id)) {
        return;
    }
    e.preventDefault();
    e.stopPropagation();
}


// Tooltips are help text, not saved state. A custom-sitch save keeps a full copy of every node
// definition, nested effect inputs included, so a save would otherwise show the tooltip text
// (or no tooltip) of the build that wrote it. Copy only string "tooltip" and "tip" fields from
// the current definition, at any depth, where the save has the same path. Nothing else changes.
export function refreshSavedTooltips(saved, current) {
    for (const [key, value] of Object.entries(current)) {
        if (key === "tooltip" || key === "tip") {
            if (typeof value === "string") saved[key] = value;
        } else if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            const savedValue = saved[key];
            if (savedValue !== null && typeof savedValue === "object" && !Array.isArray(savedValue)) {
                refreshSavedTooltips(savedValue, value);
            }
        }
    }
}

// During development we may add new custom fields to the "custom" sitch
// so we need to update any loaded sitchObject with those new fields
export function updateNewCustomFields(sitchObject) {
    if (sitchObject.name === "custom") {
        const customObj = SitchMan.findFirstData(s => {
            return s.data.name === "custom";
        })
        // iterate over all the k/v in the custom object
        // if they have value.kind === "GUIValue", and merge into the sitchObject
        let lastKey = null;
        for (const [key, value] of Object.entries(customObj)) {
            if (value.kind === "GUIValue") {
                // if the key doesn't exist in the sitchObject, then add it
                // this would be if there's new values in the UI
                if (sitchObject[key] === undefined) {
                    sitchObject[key] = {...value};
                } else {
                    // it exists, so we take everything except the value
                    const oldValue = sitchObject[key].value;
                    // clone the object
                    sitchObject[key] = {...sitchObject[key], ...value}
                    // and restore the value
                    sitchObject[key].value = oldValue;
                }
            }

            // "forced" node defs are only added if they don't already exist
            if (value.force) {
//                console.log("Custom sitch: forcing node def for key: "+key);
                // if the key doesn't exist in the sitchObject, then add it
                if (sitchObject[key] === undefined) {
                    console.log("  adding new forced node def for key: "+key);
                    // we want to insert this new key, value in sitchObject just AFTER lastKey
                    // so we add values one at a time until we reach lastKey, then add the new key, value
                    // sitchObject[key] = {...value};

                    // we want to insert this new key, value in sitchObject just AFTER lastKey
                    // so we add values one at a time until we reach lastKey, then add the new key, value
                    // then continue adding the rest
                    // this maintains the order of the keys
                    // like if we have newSitchObj A, B, C, F, G
                    // and the customObj is A, B, C, D, F, G
                    // and D is flagged "force"
                    // then we want to end up with A, B, C, D, F, G


                    const newSitchObject = {};
                    for (const [k, v] of Object.entries(sitchObject)) {
                        newSitchObject[k] = v;
                        if (k === lastKey) {
                            newSitchObject[key] = {...value};
                        }
                    }
                    sitchObject = newSitchObject;
                    console.log("  forced node def for key: "+key+" added after lastKey: "+lastKey);


                } else {
//                    console.log("  updating existing forced node def for key: "+key);
                    // if the DO exist, we overwrite the whole thing
                    // EXCEPT for any "visible" property
                    // this allows us to update the node def without losing visibility settings
                    // it should only be used where the setting of the node
                    // are stored in other nodes.
                    const oldVisible = sitchObject[key].visible;
                    sitchObject[key] = {...sitchObject[key], ...value}
                    if (oldVisible !== undefined) {
                        sitchObject[key].visible = oldVisible;
                    }
                }
            }

            // invariants are things that the user cannot edit
            // however, we might want to change them, like renaming graph entries
            // so we can add and array of invariant keys, and if they exist in the SitchObject[key
            // then we update them to match the customObj, even if the rest of the node def is not updated
            // Essentially a backwards compatible way of renaming text fields.
            if (value.invariants) {
                for (const invariantKey of value.invariants) {
                    if (sitchObject[key] !== undefined) {
                        sitchObject[key][invariantKey] = customObj[key][invariantKey];
                    }
                }
            }

            // if the key is now a valid entry in the sitchObject, then update lastKey
            // (either it was an existing entry, or we just added it above)
            // we are only updating lastKey to something that we can find later.
            if (sitchObject[key] !== undefined) {
                lastKey = key;
            }

        }
        refreshSavedTooltips(sitchObject, customObj);
    }
    return sitchObject;
}

// So we need to load that sitch, and apply the mods
export function checkForModding(sitchObject) {
    if (sitchObject.modding) {
        const modObject = sitchObject;

        sitchObject = SitchMan.findFirstData(s => {return s.data.name === modObject.modding;})
        assert(sitchObject !== undefined, "Modding sitch not found: "+modObject.modding)


        // merge the two objects into a new one
        sitchObject = {...sitchObject, ...modObject}

        // remove the modding parameter to be tidy. this ensure we don't get here twice
        delete sitchObject.modding

        par.name = sitchObject.menuName;


    }


    return sitchObject;
}

export function parseBoolean(value) {
    if (typeof value === 'string') {
        switch (value.toLowerCase().trim()) {
            case 'true':
            case '1':
            case 'yes':
                return true;
            case 'false':
            case '0':
            case 'no':
                return false;
            default:
                return Boolean(value);
        }
    }
    return Boolean(value);
}


// return a float based on the md5 hash of the input string
// between 0 and 1
export function md5AsFloat(inputString) {
    const hash = MD5(inputString);
    // take the first 8 characters of the hash
    const hashPart = hash.substring(0, 8);
    // convert to an integer
    const intValue = parseInt(hashPart, 16);
    // divide by the maximum value for 8 hex characters
    const maxIntValue = 0xFFFFFFFF;
    return intValue / maxIntValue;
}

// Clean floating point artifacts from a number
// by trying to round to a number of decimal places
// up to maxDecimals, and seeing if the result
// is within a small tolerance of the original number
export function cleanFloat(x, maxDecimals = 12) {
    if (!Number.isFinite(x)) return x;

    // scale-aware tolerance: a few ulps worth, proportional to magnitude
    const tol = 16 * Number.EPSILON * Math.max(1, Math.abs(x));

    for (let d = 0; d <= maxDecimals; d++) {
        const y = Number(x.toFixed(d));
        if (Math.abs(y - x) <= tol) return y;
    }
    return x; // nothing convincingly "artifacty"
}

// Version token for a saved sitch. It doubles as the SHARING CAPABILITY: a share
// URL is <userid>/<name>/<version>.js, and knowing that complete key is the
// permission to read it.
//
// The name half is not secret — it is human-readable and appears in full in every
// shared link — so the version has to carry the secrecy on its own. A bare
// timestamp does not: an attacker who knows roughly when a sitch was saved has
// only 86,400 possibilities for a known day, which is minutes of work against an
// unauthenticated endpoint. The 128-bit random suffix makes the token itself the
// secret.
//
// The timestamp still leads, so filenames stay human-readable and sortable, and
// the "latest version is the lexicographically greatest" rule the server relies
// on (resolveLatestObjectKey in sitrecServer/object.php) is unaffected. Nothing
// parses this string back into a date.
//
// getRandomValues, not Math.random: this must be unguessable, not merely unique.
// It is present over plain http:// too, unlike randomUUID().
export function getDateTimeFilename() {
    const iso = new Date().toISOString();
    const todayDateStr = iso.split('T')[0];
    const todayTimeStr = iso.split('T')[1].split('.')[0];
    const todayDateTimeStr = todayDateStr + "_" + todayTimeStr;
    // strip out - and : so it's a valid filename (leave the underscore)
    const todayDateTimeFilename = todayDateTimeStr.replaceAll("-", "").replaceAll(":", "");

    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

    return todayDateTimeFilename + "_" + suffix;
}

// Filename for a sitch's preview screenshot.
//
// It used to be the fixed name "screenshot.jpg", which made it reachable from the
// sitch NAME alone: objects are public-read, the name appears in full in every
// shared link, and the path <userid>/<name>/screenshot.jpg needed no version at
// all. Sharing one version therefore exposed the screenshot of whatever the owner
// saved MOST RECENTLY - a later state they may never have shared.
//
// The screenshot does not need to be tied to the sitch version, only to be
// unguessable, so it takes its own token from the same generator. Readers find it
// by listing the folder, which they already do; the legacy fixed name remains as
// a fallback for sitches saved before this change.
export function screenshotFilename() {
    return "screenshot_" + getDateTimeFilename() + ".jpg";
}

export class ExportProgressWidget {
    constructor(label, totalFrames) {
        this.totalFrames = totalFrames;
        this.stopEarly = false;
        this.abortExport = false;
        
        this.div = document.createElement('div');
        this.div.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:rgba(0,0,0,0.9);color:white;padding:20px;border-radius:10px;z-index:2147483647;font-family:Arial;text-align:center;';
        this.div.innerHTML = `<div>${label}</div><div id="exportProgress">0 / ${totalFrames}</div>` +
            '<div style="margin-top:15px;">' +
            '<button id="exportEnough" style="background:#28a745;color:white;border:none;padding:8px 16px;margin-right:10px;border-radius:5px;cursor:pointer;font-size:14px;">Enough</button>' +
            '<button id="exportAbort" style="background:#dc3545;color:white;border:none;padding:8px 16px;border-radius:5px;cursor:pointer;font-size:14px;">Abort</button>' +
            '</div>';
        document.body.appendChild(this.div);
        
        document.getElementById('exportEnough').addEventListener('click', () => { this.stopEarly = true; });
        document.getElementById('exportAbort').addEventListener('click', () => { this.abortExport = true; });
    }
    
    update(current) {
        document.getElementById('exportProgress').textContent = `${current} / ${this.totalFrames}`;
    }
    
    setStatus(text) {
        document.getElementById('exportProgress').textContent = text;
    }
    
    setFinalizeProgress(current, total) {
        document.getElementById('exportProgress').textContent = `Creating file... ${current} / ${total}`;
    }
    
    shouldStop() {
        return this.stopEarly || this.abortExport;
    }
    
    shouldSave() {
        return !this.abortExport;
    }
    
    remove() {
        this.div.remove();
    }
}

export function getDocumentTitle(title) {
    if (title === undefined) {
        const isDefaultSitch = !Sit || Sit.name === "empty" || Sit.name === "custom";
        title = Sit?.sitchName || (isDefaultSitch ? "Sitrec" : Sit.menuName || Sit.name);
    }
    const branch = process.env.BUILD_BRANCH;
    return branch && branch !== "main" ? `${branch}: ${title}` : title;
}

export function updateDocumentTitle() {
    const newTitle = getDocumentTitle();
    if (document.title !== newTitle) {
        document.title = newTitle;
    }
}

export function getExportPrefix() {
    const name = Sit.sitchName || Sit.menuName || "";
    if (!name) return "Sitrec";
    return "Sitrec-" + name.replace(/[\s%20]+/g, "_");
}
