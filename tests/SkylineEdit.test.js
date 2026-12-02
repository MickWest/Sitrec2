// The skyline as corrected by hand: the push, the inactive mark, and what the solver then sees.

import {
    applyEdit, copyEdit, createEdit, decodeEdit, editCounts, editedCurve, editFits, encodeEdit,
    centreEdit, deactivateEdit, flattenEdit, pushEdit, setEditActive, setEditRows, strokeEdit,
} from "../src/skyline/SkylineEdit";
import {pickSamples} from "../src/skyline/SkylineSolve";

const N = 100, WIDTH = 1000, HEIGHT = 500, ROW = 250;

/** A level skyline at row 250, as extractSkyline gives one: 100 columns, 10 pixels apart. */
function levelSkyline() {
    const workHeight = 50;
    return {
        width: WIDTH, height: HEIGHT,
        x: Float32Array.from({length: N}, (_, i) => (i + 0.5) * WIDTH / N),
        y: new Float32Array(N).fill(ROW),
        weight: new Float32Array(N).fill(0.5),
        precision: 1, validColumns: N, coverage: 1,
        work: {
            width: N, height: workHeight, scale: WIDTH / N,
            boundary: new Float32Array(N).fill(ROW * workHeight / HEIGHT),
            edge: new Float32Array(N * (workHeight + 1)),
        },
    };
}

const columnAt = (x) => Math.floor(x * N / WIDTH);

describe("the push", () => {
    test("a push lifts the points inside the disc onto its upper edge", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        const cx = 500, cy = 270, radius = 40;
        expect(pushEdit(skyline, edit, cx, cy, radius)).toBe(true);
        let moved = 0;
        for (let i = 0; i < N; i++) {
            const dx = skyline.x[i] - cx;
            const inside = dx * dx + (ROW - cy) * (ROW - cy) < radius * radius;
            expect(edit.moved[i]).toBe(inside ? 1 : 0);
            if (!inside) continue;
            moved++;
            // On the circle, and above its centre.
            expect(Math.hypot(dx, edit.rows[i] - cy)).toBeCloseTo(radius, 3);
            expect(edit.rows[i]).toBeLessThan(cy);
        }
        expect(moved).toBeGreaterThan(4);
        // The line that was found is not changed: the edit is an overlay on it.
        expect(Array.from(skyline.y).every((row) => row === ROW)).toBe(true);
    });

    test("the direction is the user's choice, not the side of the disc the line is on", () => {
        const i = columnAt(500);
        // The disc is OVER the line (its centre is above the line). A push still lifts...
        let skyline = levelSkyline(), edit = createEdit(skyline);
        pushEdit(skyline, edit, 500, 230, 40);
        expect(edit.rows[i]).toBeLessThan(230 - 39);
        // ...and a push down lowers, also when the centre of the disc is under the line.
        skyline = levelSkyline(); edit = createEdit(skyline);
        pushEdit(skyline, edit, 500, 270, 40, true);
        expect(edit.rows[i]).toBeGreaterThan(270 + 39);
    });

    test("up takes everything in OR BELOW the disc to its top edge; down, in or above to the bottom", () => {
        const i = columnAt(500), dx = levelSkyline().x[i] - 500;
        const top = (cy, r) => cy - Math.sqrt(r * r - dx * dx), bottom = (cy, r) => cy + Math.sqrt(r * r - dx * dx);
        // The disc is well ABOVE the line: a push up pulls the line up to it.
        let skyline = levelSkyline(), edit = createEdit(skyline);
        expect(pushEdit(skyline, edit, 500, 120, 40)).toBe(true);
        expect(edit.rows[i]).toBeCloseTo(top(120, 40), 3);
        // ...and a push down from there leaves the line, which is below the disc, alone.
        skyline = levelSkyline(); edit = createEdit(skyline);
        expect(pushEdit(skyline, edit, 500, 120, 40, true)).toBe(false);
        // The disc is well BELOW the line: a push down pulls the line down to it; up does nothing.
        skyline = levelSkyline(); edit = createEdit(skyline);
        expect(pushEdit(skyline, edit, 500, 400, 40)).toBe(false);
        expect(pushEdit(skyline, edit, 500, 400, 40, true)).toBe(true);
        expect(edit.rows[i]).toBeCloseTo(bottom(400, 40), 3);
        // Only the columns under the disc.
        expect(edit.moved[columnAt(400)]).toBe(0);
        expect(editCounts(edit).moved).toBe(8);
    });

    test("a column with no skyline stays without one, and a point is not pushed off the picture", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        const gap = columnAt(500);
        skyline.y[gap] = NaN;
        // Up, and on out of the top of the picture: the point stops at the edge.
        strokeEdit(skyline, edit, 500, 300, 500, -400, 40, "up");
        expect(edit.moved[gap]).toBe(0);
        expect(edit.rows[gap + 1]).toBe(0);
        // Down, and out of the bottom.
        strokeEdit(skyline, edit, 500, -400, 500, 900, 40, "down");
        expect(edit.rows[gap + 1]).toBe(HEIGHT);
    });

    test("a drag along the line leaves it on the highest top edge that passed over it", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        const radius = 20;
        // Level, 30 pixels over the line: every column the disc crossed ends 50 pixels up
        // (where the centre of the disc passed straight over it), however fast the drag was.
        expect(strokeEdit(skyline, edit, 300, 230, 700, 230, radius, "up")).toBe(true);
        for (let i = columnAt(330); i <= columnAt(670); i++) expect(edit.rows[i]).toBeCloseTo(210, 0);
        expect(edit.moved[columnAt(200)]).toBe(0);
    });
});

describe("the place", () => {
    test("puts every column under the disc on its centre line, active, at any height", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        const gap = columnAt(505);
        skyline.y[gap] = NaN;
        deactivateEdit(skyline, edit, 520, 300, 15);         // a red part in the way
        expect(edit.inactive[columnAt(525)]).toBe(1);
        // The disc is at row 120, far above the line at row 250.
        expect(centreEdit(skyline, edit, 500, 120, 35)).toBe(true);
        for (let i = 0; i < N; i++) {
            const over = Math.abs(skyline.x[i] - 500) <= 35;
            if (!over) continue;
            expect([edit.rows[i], edit.inactive[i]]).toEqual([120, 0]);
        }
        // A column where no line was found gets one, and the red part is active again.
        expect(applyEdit(skyline, edit).y[gap]).toBe(120);
        expect(edit.inactive[columnAt(525)]).toBe(0);
        expect(edit.moved[columnAt(400)]).toBe(0);
        // The same again: nothing changes. A stroke of the place tool follows the cursor.
        expect(centreEdit(skyline, edit, 500, 120, 35)).toBe(false);
        expect(strokeEdit(skyline, edit, 200, 300, 300, 320, 20, "centre")).toBe(true);
        expect(edit.rows[columnAt(305)]).toBeCloseTo(320, 3);
    });
});

describe("the inactive mark", () => {
    test("takes every column that the disc is over, whatever the height of the line there", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        const gap = columnAt(305);
        skyline.y[gap] = NaN;
        // The disc is at row 100, far from the line at row 250.
        expect(deactivateEdit(skyline, edit, 300, 100, 35)).toBe(true);
        for (let i = 0; i < N; i++) {
            const over = Math.abs(skyline.x[i] - 300) <= 35;
            expect(edit.inactive[i]).toBe(over ? 1 : 0);
            // An inactive point goes to the centre line of the disc, also where no line was found.
            if (over) expect(edit.rows[i]).toBe(100);
        }
        expect(edit.inactive[gap]).toBe(1);
        // The same columns again: nothing changes.
        expect(deactivateEdit(skyline, edit, 300, 100, 35)).toBe(false);
        expect(strokeEdit(skyline, edit, 300, 100, 500, 400, 35, "deactivate")).toBe(true);
        expect([edit.inactive[columnAt(500)], edit.rows[columnAt(500)]]).toEqual([1, 400]);
    });

    test("a push on an inactive part makes it active again, and moves it", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        for (let i = 0; i < N; i++) skyline.y[i] = 120;        // the line is high in the picture
        deactivateEdit(skyline, edit, 500, 300, 50);
        const i = columnAt(500), edge = columnAt(545);
        expect([edit.inactive[i], edit.rows[i]]).toEqual([1, 300]);
        // A push up from BELOW the red part leaves it alone: it is above the disc.
        expect(pushEdit(skyline, edit, 500, 360, 20)).toBe(false);
        expect(pushEdit(skyline, edit, 500, 310, 20)).toBe(true);
        expect(edit.inactive[i]).toBe(0);
        const dx = skyline.x[i] - 500;
        expect(edit.rows[i]).toBeCloseTo(310 - Math.sqrt(400 - dx * dx), 3);
        // The part of the red stretch that the disc did not cross stays inactive.
        expect(edit.inactive[edge]).toBe(1);
    });
});

describe("what the solver sees", () => {
    test("no skyline in the inactive columns, and the moved columns where they were put", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        pushEdit(skyline, edit, 200, 270, 40);
        setEditActive(skyline, edit, [[600, 700]], true);
        const seen = applyEdit(skyline, edit);
        const moved = columnAt(200), off = columnAt(650), plain = columnAt(900);
        expect(seen.y[moved]).toBe(edit.rows[moved]);
        expect(seen.weight[moved]).toBe(1);
        expect(seen.work.boundary[moved]).toBeCloseTo(edit.rows[moved] / 10, 4);
        expect(seen.y[off]).toBeNaN();
        expect(seen.weight[off]).toBe(0);
        // An inactive point is parked at the middle of the picture, but the boundary that the
        // solver looks under stays where the skyline was found.
        expect(edit.rows[off]).toBe(HEIGHT / 2);
        expect(seen.work.boundary[off]).toBe(25);
        expect(seen.y[plain]).toBe(ROW);
        expect(seen.weight[plain]).toBe(0.5);
        expect(seen.validColumns).toBe(N - editCounts(edit).inactive);
        expect(seen.coverage).toBeCloseTo(seen.validColumns / N, 6);
        // The skyline that was found is as it was.
        expect(skyline.y[moved]).toBe(ROW);
        expect(skyline.work.boundary[moved]).toBe(25);
        expect(skyline.validColumns).toBe(N);
    });

    test("an inactive stretch divides the line into two runs for the solver", () => {
        const skyline = levelSkyline();
        // Some shape, so that a run has relief.
        for (let i = 0; i < N; i++) skyline.y[i] = ROW + 30 * Math.sin(i / 6);
        expect(pickSamples(skyline, 60).runs.length).toBe(1);

        const edit = createEdit(skyline);
        setEditActive(skyline, edit, [[400, 600]], true);
        const samples = pickSamples(applyEdit(skyline, edit), 60);
        expect(samples.runs.length).toBe(2);
        // No sample is in the inactive stretch.
        for (let k = 0; k < samples.n; k++) {
            const x = samples.xc[k] + WIDTH / 2;
            expect(x < 400 || x > 600).toBe(true);
        }
    });
});

describe("an edit that is saved and loaded", () => {
    test("comes back the same, to a tenth of a pixel", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        strokeEdit(skyline, edit, 150, 300, 260, 262, 30, "up");
        setEditActive(skyline, edit, [[600, 700], [905, 915]], true);
        const saved = JSON.parse(JSON.stringify(encodeEdit(edit)));
        expect(saved.inactive).toEqual([60, 69, 90, 91]);
        const back = decodeEdit(saved);
        expect(editFits(back, skyline)).toBe(true);
        expect(Array.from(back.moved)).toEqual(Array.from(edit.moved));
        expect(Array.from(back.inactive)).toEqual(Array.from(edit.inactive));
        for (let i = 0; i < N; i++) if (edit.moved[i]) expect(back.rows[i]).toBeCloseTo(edit.rows[i], 1);
    });

    test("an edit that changes nothing is not saved, and bad data is not an edit", () => {
        expect(encodeEdit(createEdit(levelSkyline()))).toBeNull();
        expect(decodeEdit(null)).toBeNull();
        expect(decodeEdit({n: 100, moved: "x"})).toBeNull();
    });

    test("fits only a skyline of the same shape", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        expect(editFits(edit, skyline)).toBe(true);
        expect(editFits(edit, {...skyline, height: HEIGHT + 2})).toBe(false);
        expect(editFits(edit, {...skyline, x: skyline.x.slice(0, 50)})).toBe(false);
        expect(editFits(null, skyline)).toBe(false);
    });

    test("a copy does not share its arrays", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline), copy = copyEdit(edit);
        pushEdit(skyline, edit, 500, 270, 40);
        expect(editCounts(copy).moved).toBe(0);
    });
});

describe("a line to shape by hand", () => {
    test("flatten makes the whole line level at half the height, active, where none was found too", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        for (let i = 0; i < N; i++) skyline.y[i] = i < 30 ? NaN : ROW + 40 * Math.sin(i / 5);
        for (let i = 0; i < 30; i++) skyline.weight[i] = 0;
        setEditActive(skyline, edit, [[600, 800]], true);
        flattenEdit(skyline, edit);
        expect(editCounts(edit)).toEqual({moved: N, inactive: 0});
        const seen = applyEdit(skyline, edit);
        expect(seen.validColumns).toBe(N);
        expect(Array.from(seen.y).every((row) => row === HEIGHT / 2)).toBe(true);
        // A level line has no shape: the solver has one run with no relief, and says so.
        const samples = pickSamples(seen, 60);
        expect(samples.runs.length).toBe(1);
        expect(samples.runs[0].relief).toBe(0);
        // The push then shapes it.
        pushEdit(skyline, edit, 500, HEIGHT / 2 + 20, 40);
        expect(pickSamples(applyEdit(skyline, edit), 60).runs[0].relief).toBeGreaterThan(1);
    });
});

describe("edits from a script", () => {
    test("a polyline sets the rows between its ends, and makes those columns active", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        setEditActive(skyline, edit, [[0, WIDTH]], true);
        const count = setEditRows(skyline, edit, [[400, 200], [200, 100], [300, 300]]);
        expect(count).toBe(20);
        const at = (x) => edit.rows[columnAt(x)];
        expect(at(205)).toBeCloseTo(110, 3);       // on the way from (200, 100) to (300, 300)
        expect(at(355)).toBeCloseTo(245, 3);       // on the way from (300, 300) to (400, 200)
        // Outside the polyline, a column stays as it was: inactive, at the middle of the picture.
        expect([edit.inactive[columnAt(195)], edit.rows[columnAt(195)]]).toEqual([1, HEIGHT / 2]);
        expect(edit.inactive[columnAt(305)]).toBe(0);
        expect(edit.inactive[columnAt(405)]).toBe(1);
    });

    test("the curve to draw has the edit on it, as fractions of the picture", () => {
        const skyline = levelSkyline(), edit = createEdit(skyline);
        setEditRows(skyline, edit, [[0, 100], [WIDTH, 100]]);
        setEditActive(skyline, edit, [[0, 100]], true);
        const curve = editedCurve(skyline, edit);
        expect(curve.x[0]).toBeCloseTo(0.005, 6);
        expect(curve.y[50]).toBeCloseTo(0.2, 6);
        expect(curve.off[5]).toBe(1);
        expect(curve.off[50]).toBe(0);
        expect(editedCurve(skyline, null).y[50]).toBeCloseTo(0.5, 6);
    });
});
