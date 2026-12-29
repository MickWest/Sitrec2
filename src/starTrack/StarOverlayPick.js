import {pointerHitRadius} from "../HandleStyle";

// Direct hits toggle the whole overlapping group. Touch padding on its own
// selects only the nearest circle so a finger won't disable nearby stars.
export function starHitsAt(circles, x, y, event) {
    const direct = [];
    let nearest = null, nearestDistance = pointerHitRadius(event, 0);
    for (const circle of circles) {
        const distance = Math.hypot(x - circle.x, y - circle.y);
        if (distance <= circle.r + 3) direct.push(circle);
        else if (distance < nearestDistance) {
            nearestDistance = distance;
            nearest = circle;
        }
    }
    return direct.length || !nearest ? direct : [nearest];
}
