// Markings and small outlines that more than one aircraft family uses.
const green = "#2f7d4a", white = "#e9e9e4", red = "#b5322e";
export const iranRoundel = [[green, "circle", 1], [white, "circle", .72], [red, "circle", .42]];
export const iranFlag = [[green, "rect", -1, .17, 1, .5], [white, "rect", -1, -.17, 1, .17], [red, "rect", -1, -.5, 1, -.17]];
export const redStar = [["#d8dcd8", "star", .5], ["#b0282c", "star", .43]];
export const chinaStar = [["#b0282c", "rect", -1, -.17, 1, .17], ["#c9a94a", "rect", -1, -.05, 1, .05], ["#b0282c", "star", .5], ["#c9a94a", "star", .4]];
// A star and bars in two shades of the paint, as on low-visibility schemes.
export const usStar = (tone, pale) => [[tone, "rect", -1, -.24, -.47, .24], [tone, "rect", .47, -.24, 1, .24], [tone, "circle", .5], [pale, "star", .47]];
export const roundel = (...rings) => rings.map(([color, radius]) => [color, "circle", radius]);

export const text = (value, hex, weight = .16, squeeze = .72) => [[hex, "text", value, weight, squeeze]];
export const box = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
// A window pane with rounded corners.
export function pane(x0, x1, h0, h1, r = .07) {
    const corner = (x, h, from) => [0, 1, 2, 3].map(i => {
        const a = (from + i * 30) * Math.PI / 180;
        return [x + r * Math.cos(a), h + r * Math.sin(a)];
    });
    return [...corner(x1 - r, h1 - r, 0), ...corner(x0 + r, h1 - r, 90), ...corner(x0 + r, h0 + r, 180), ...corner(x1 - r, h0 + r, 270)];
}
// Rings of a body of revolution: [x, radius] rows around the axis at w, h.
export const round = (rows, w = 0, h = 0, corner = 1) => rows.map(([x, r]) => [x, w - r, w + r, h - r, h + r, corner]);
