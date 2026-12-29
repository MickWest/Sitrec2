import {starHitsAt} from '../src/starTrack/StarOverlayPick';

const touch = {pointerType: 'touch'};
const circles = [{x: 10, y: 30, r: 4}, {x: 22, y: 30, r: 4}, {x: 34, y: 30, r: 4}];

test('touch padding selects only the nearest star when no marker was hit', () => {
    expect(starHitsAt(circles, 21, 45, touch)).toEqual([circles[1]]);
    expect(starHitsAt(circles, 21, 45, {pointerType: 'mouse'})).toEqual([]);
    expect(starHitsAt(circles, 21, 55, touch)).toEqual([]);
});

test('touch respects directly overlapping groups and excludes nearby markers', () => {
    expect(starHitsAt(circles, 16, 30, touch)).toEqual(circles.slice(0, 2));
    expect(starHitsAt(circles, 16, 30)).toEqual(circles.slice(0, 2));
    expect(starHitsAt(circles, 22, 30, touch)).toEqual([circles[1]]);
});
