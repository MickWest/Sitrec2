// The skyline as corrected by hand.
//
// The extraction gives one row for each working column of the picture. It can be wrong in two
// ways, and the Skyline Editor has a tool for each:
//
//   PUSH      The line is in the wrong place. A disc pushes it, in each column that the disc
//             is over. A push UP takes every point IN OR BELOW the disc to the disc's top edge;
//             a push DOWN takes every point IN OR ABOVE it to the bottom edge. So the disc does
//             not have to reach the line: it pulls the line to it from that side. A point that
//             was inactive becomes active.
//   PLACE     Every point in the columns that the disc is over, above it or below it, goes to
//             the disc's centre line, and is active. (Where no line was found, one is made.)
//   INACTIVE  The line follows something that is not terrain (a roof, a tree, a bank of cloud),
//             and the terrain behind it cannot be seen. As PLACE, and the points are marked,
//             and the solver does not use them. (A script, which has no disc, puts them at the
//             middle of the picture.)
//
// An edit is kept apart from the extraction, as an overlay on it: the row of each column that
// was moved, and a flag on each column that is inactive. So the skyline can be found again (a
// new mask, another frame of a fixed camera) with the edit put back on it, and an edit can be
// saved with the sitch without the picture.
//
// Pure module: typed arrays in, typed arrays out. No DOM, no imports from the app.

/** An edit that changes nothing, for a skyline from extractSkyline. */
export function createEdit(skyline) {
    const n = skyline.x.length;
    return {
        n, width: skyline.width, height: skyline.height,
        /** The row of each column that was moved, in the pixels of the picture. */
        rows: new Float32Array(n),
        /** 1 where the column was moved by hand: `rows` then replaces the extracted row. */
        moved: new Uint8Array(n),
        /** 1 where the solver is not to use the column. */
        inactive: new Uint8Array(n),
    };
}

export function copyEdit(edit) {
    return {...edit, rows: edit.rows.slice(), moved: edit.moved.slice(), inactive: edit.inactive.slice()};
}

/** True when the edit was made on a skyline of this shape, so it can be put on this one. */
export function editFits(edit, skyline) {
    return !!edit && edit.n === skyline.x.length && edit.width === skyline.width && edit.height === skyline.height;
}

/**
 * How many columns the edit put in place by hand (and that are in use), and how many it made
 * inactive. An inactive column is parked at the middle of the picture; it counts as inactive
 * only.
 */
export function editCounts(edit) {
    let moved = 0, inactive = 0;
    for (let i = 0; i < edit.n; i++) {
        if (edit.inactive[i]) inactive++;
        else if (edit.moved[i]) moved++;
    }
    return {moved, inactive};
}

/** The row of column i with the edit on it. NaN where there is no skyline. */
function rowAt(skyline, edit, i) {
    return edit.moved[i] ? edit.rows[i] : skyline.y[i];
}

/**
 * Push the line with a disc, in each column that the disc is over (|dx| < radius). Up: every
 * point in the disc or below it goes to the disc's top edge in that column. Down: every point
 * in the disc or above it goes to the bottom edge. A point beyond the far edge (above the top,
 * for a push up) is not touched. A point that was inactive becomes active: a push says where
 * the terrain is.
 *
 * @param {number} cx,cy   the centre of the disc, in the pixels of the picture
 * @param {number} radius  in the same pixels
 * @param {boolean} down   push down, not up
 * @returns {boolean} true if a point changed
 */
export function pushEdit(skyline, edit, cx, cy, radius, down = false) {
    let changed = false;
    for (let i = 0; i < edit.n; i++) {
        const dx = skyline.x[i] - cx;
        if (dx <= -radius || dx >= radius) continue;
        const row = rowAt(skyline, edit, i);
        if (!(row === row)) continue;
        const half = Math.sqrt(radius * radius - dx * dx);
        const edge = down ? cy + half : cy - half;
        if (down ? row > edge : row < edge) continue;
        const to = Math.max(0, Math.min(skyline.height, edge));
        if (edit.moved[i] && edit.rows[i] === to && !edit.inactive[i]) continue;
        edit.rows[i] = to;
        edit.moved[i] = 1;
        edit.inactive[i] = 0;
        changed = true;
    }
    return changed;
}

/** Put the point of column i at `row`, active or inactive. */
function place(skyline, edit, i, row, inactive) {
    const to = Math.max(0, Math.min(skyline.height, row));
    const flag = inactive ? 1 : 0;
    if (edit.moved[i] && edit.rows[i] === to && edit.inactive[i] === flag) return false;
    edit.rows[i] = to;
    edit.moved[i] = 1;
    edit.inactive[i] = flag;
    return true;
}

/**
 * Put the points of every column that a disc is over on its centre line, cy: the columns within
 * `radius` of cx, whatever the height of the line in them, and the columns where no line was
 * found too. They are active, or inactive when `inactive` is set.
 * @returns {boolean} true if a column changed
 */
export function centreEdit(skyline, edit, cx, cy, radius, inactive = false) {
    let changed = false;
    for (let i = 0; i < edit.n; i++) {
        if (Math.abs(skyline.x[i] - cx) > radius) continue;
        if (place(skyline, edit, i, cy, inactive)) changed = true;
    }
    return changed;
}

/** As centreEdit, and the points are inactive. */
export function deactivateEdit(skyline, edit, cx, cy, radius) {
    return centreEdit(skyline, edit, cx, cy, radius, true);
}

/**
 * One tool along the straight path of the cursor from (x0, y0) to (x1, y1). The disc is put
 * down every quarter of a radius, so a fast drag does not jump over the line. The start is
 * left out: the stroke before this one ended there. For a press, pass the same point twice.
 *
 * @param {string} tool  "up" or "down" (the push), "centre", or "deactivate"
 * @returns {boolean} true if the edit changed
 */
export function strokeEdit(skyline, edit, x0, y0, x1, y1, radius, tool) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (radius / 4)));
    let changed = false;
    for (let s = 1; s <= steps; s++) {
        const t = s / steps, cx = x0 + (x1 - x0) * t, cy = y0 + (y1 - y0) * t;
        const did = tool === "centre" || tool === "deactivate"
            ? centreEdit(skyline, edit, cx, cy, radius, tool === "deactivate")
            : pushEdit(skyline, edit, cx, cy, radius, tool === "down");
        changed = changed || did;
    }
    return changed;
}

/**
 * The line to draw, as fractions of the picture: the rows with the edit on them, and `off`,
 * which is 1 on the inactive columns.
 */
export function editedCurve(skyline, edit) {
    const n = skyline.x.length;
    const x = new Float32Array(n), y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        x[i] = skyline.x[i] / skyline.width;
        y[i] = (edit ? rowAt(skyline, edit, i) : skyline.y[i]) / skyline.height;
    }
    return {x, y, off: edit ? edit.inactive.slice() : null};
}

/**
 * The skyline as the solver is to see it: the rows as edited, and no skyline in the inactive
 * columns. The solver then makes separate runs of the stretches each side of an inactive one.
 * The input is not changed.
 */
export function applyEdit(skyline, edit) {
    const n = skyline.x.length;
    const y = new Float32Array(n).fill(NaN), weight = new Float32Array(n);
    const work = skyline.work;
    const boundary = work ? Float32Array.from(work.boundary) : null;
    let valid = 0;
    for (let i = 0; i < n; i++) {
        const row = rowAt(skyline, edit, i);
        if (!(row === row)) continue;
        // (An inactive point is parked at the middle of the picture: that is not where the
        // skyline is, so the working boundary there stays where it was found.)
        if (edit.inactive[i]) continue;
        if (edit.moved[i] && boundary) {
            // The solver looks for ridges BELOW the skyline in the working picture, so the
            // working boundary moves with the line.
            boundary[i] = row * work.height / skyline.height;
        }
        // A column put in place by hand has the user's word for it.
        weight[i] = edit.moved[i] ? 1 : skyline.weight[i];
        if (!(weight[i] > 0)) continue;
        y[i] = row;
        valid++;
    }
    return {
        ...skyline, y, weight,
        validColumns: valid, coverage: valid / n,
        work: work ? {...work, boundary} : work,
    };
}

/**
 * An edit as plain numbers for a saved sitch: `moved` is [column, row, column, row, ...] and
 * `inactive` is [first, last, first, last, ...]. Null when the edit changes nothing.
 */
export function encodeEdit(edit) {
    const moved = [], inactive = [];
    for (let i = 0; i < edit.n; i++) {
        if (edit.moved[i]) moved.push(i, Math.round(edit.rows[i] * 10) / 10);
    }
    for (let i = 0; i < edit.n; i++) {
        if (!edit.inactive[i]) continue;
        let last = i;
        while (last + 1 < edit.n && edit.inactive[last + 1]) last++;
        inactive.push(i, last);
        i = last;
    }
    if (!moved.length && !inactive.length) return null;
    return {n: edit.n, width: edit.width, height: edit.height, moved, inactive};
}

/** The edit that encodeEdit saved, or null if the saved data is not one. */
export function decodeEdit(saved) {
    if (!saved || !(saved.n > 0) || !Array.isArray(saved.moved) || !Array.isArray(saved.inactive)) return null;
    const edit = createEdit({x: {length: saved.n}, width: saved.width, height: saved.height});
    for (let k = 0; k + 1 < saved.moved.length; k += 2) {
        const i = saved.moved[k];
        if (!(i >= 0 && i < edit.n) || !Number.isFinite(saved.moved[k + 1])) continue;
        edit.rows[i] = saved.moved[k + 1];
        edit.moved[i] = 1;
    }
    for (let k = 0; k + 1 < saved.inactive.length; k += 2) {
        const first = Math.max(0, saved.inactive[k]), last = Math.min(edit.n - 1, saved.inactive[k + 1]);
        for (let i = first; i <= last; i++) edit.inactive[i] = 1;
    }
    return edit;
}

/**
 * Set the rows of the line from a polyline, for a script: every column from the first point
 * to the last gets the row of the polyline there, and becomes active.
 *
 * @param {Array<[number, number]>} points  [x, y] in the pixels of the picture, two or more
 * @returns {number} how many columns were set
 */
export function setEditRows(skyline, edit, points) {
    const sorted = points.slice().sort((a, b) => a[0] - b[0]);
    let count = 0, k = 0;
    for (let i = 0; i < edit.n; i++) {
        const x = skyline.x[i];
        if (x < sorted[0][0] || x > sorted[sorted.length - 1][0]) continue;
        while (k + 2 < sorted.length && sorted[k + 1][0] < x) k++;
        const [xa, ya] = sorted[k], [xb, yb] = sorted[k + 1];
        const t = xb > xa ? Math.min(1, Math.max(0, (x - xa) / (xb - xa))) : 0;
        edit.rows[i] = Math.max(0, Math.min(skyline.height, ya + (yb - ya) * t));
        edit.moved[i] = 1;
        edit.inactive[i] = 0;
        count++;
    }
    return count;
}

/**
 * Make the line level, across the middle of the picture, and all of it active: the start for
 * a line that is shaped by hand, when the picture has no skyline that can be found.
 */
export function flattenEdit(skyline, edit) {
    edit.rows.fill(skyline.height / 2);
    edit.moved.fill(1);
    edit.inactive.fill(0);
}

/**
 * Make the columns in ranges of x inactive (and put their points at the middle of the
 * picture, as the editor does), or active again where they are, for a script.
 * @param {Array<[number, number]>} ranges  [x0, x1] in the pixels of the picture
 * @returns {number} how many columns changed
 */
export function setEditActive(skyline, edit, ranges, inactive) {
    let count = 0;
    for (let i = 0; i < edit.n; i++) {
        const x = skyline.x[i];
        if (!ranges.some(([a, b]) => x >= Math.min(a, b) && x <= Math.max(a, b))) continue;
        if (inactive) {
            if (place(skyline, edit, i, skyline.height / 2, true)) count++;
        } else if (edit.inactive[i]) {
            edit.inactive[i] = 0;
            count++;
        }
    }
    return count;
}
