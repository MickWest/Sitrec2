// Keep the camera menu independent of the lazy-loaded vehicle generator.
export function hasCockpit(p) {
    return p?.vehicleType === "aircraft" && p.cockpit && p.bodyStyle !== "pusher" && p.rotorLayout === "none";
}

export function hasPassengerSeats(p) {
    return hasCockpit(p) && p.cabinStyle !== "twoSeat" && p.windows && p.windowCount > 0 && p.windowEnd > p.windowStart;
}
