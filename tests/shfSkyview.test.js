/** @jest-environment jsdom */

import {horizonView} from "../tools/shf/skyview.js";

function sky(options = {}) {
    const svg = horizonView({azCenter: 0, halfWidthDeg: 30, elMaxDeg: 30, ...options});
    return new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
}

const report = {azDeg: 345, timeLabel: "21:42", bearingDeg: 0};
const verticals = root => [...root.querySelectorAll('.report-markers line[y1="0"]')];

describe("SHF horizon report markers", () => {
    test.each(["dots", "streaks", "replay"])("projects both lines across north in %s mode", mode => {
        const root = sky({mode, report});
        const [sun, bearing] = verticals(root);
        expect(sun.getAttribute("x1")).toBe("194");
        expect(bearing.getAttribute("x1")).toBe("380");
        for (const line of [sun, bearing]) {
            expect(line.getAttribute("x2")).toBe(line.getAttribute("x1"));
            expect(line.getAttribute("y2")).toBe("250");
        }
        expect(sun.hasAttribute("stroke-dasharray")).toBe(false);
        expect(bearing.hasAttribute("stroke-dasharray")).toBe(true);
        expect(root.getAttribute("aria-label")).toContain("Sun 21:42 · 345° true");
        expect(root.getAttribute("aria-label")).toContain("Report 0° true");
    });

    test("keeps the hour, time and bearing readable when all coincide at the edge", () => {
        const root = sky({
            report: {azDeg: 30, timeLabel: "22:00", bearingDeg: 30},
            sunMarks: [{azDeg: 30, label: "10pm"}],
        });
        const [sun, bearing] = root.querySelectorAll(".report-markers text");
        expect(+bearing.getAttribute("x") - +sun.getAttribute("x")).toBeGreaterThan(150);
        expect(+bearing.getAttribute("x")).toBeLessThan(700);
        expect(root.textContent).toContain("10pm");
        expect(verticals(root).map(line => line.getAttribute("x1"))).toEqual(["752", "752"]);
    });

    test("points off chart instead of drawing false edge lines when zoomed", () => {
        const root = sky({halfWidthDeg: 7.5, report: {...report, bearingDeg: 7.8}});
        expect(root.textContent).toContain("← Sun 21:42 · 345°");
        expect(root.textContent).toContain("Report 7.8° →");
        expect(verticals(root)).toHaveLength(0);
    });

    test("uses only the requested references and escapes the time label", () => {
        expect(sky().querySelector(".report-markers")).toBeNull();
        const root = sky({report: {...report, bearingDeg: null, timeLabel: "<UTC>"}});
        expect(verticals(root)).toHaveLength(1);
        expect(root.textContent).toContain("Sun <UTC> · 345°");
        expect(root.textContent).not.toContain("Report");
    });
});
