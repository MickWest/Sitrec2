// A clock on the witness's wall can correspond to zero, one or two instants.
// Probe both sides of any transition, then require an exact round trip.
const HOUR = 3600000;
const formatters = new Map();

export function tzOffsetMs(date, zone) {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }));
  }
  const p = {};
  for (const part of formatters.get(zone).formatToParts(date)) p[part.type] = part.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
    - Math.floor(date.getTime() / 1000) * 1000;
}

export function wallInstants(wallMs, zone) {
  if (!Number.isFinite(wallMs) || !zone) return [];
  const offsets = new Set([-24, 0, 24].map(h => tzOffsetMs(new Date(wallMs + h * HOUR), zone)));
  return [...offsets].map(offset => wallMs - offset)
    .filter(ms => ms + tzOffsetMs(new Date(ms), zone) === wallMs)
    .sort((a, b) => a - b);
}

export function clock(ms, zone) {
  const offset = tzOffsetMs(new Date(ms), zone);
  const minutes = Math.round(Math.abs(offset) / 60000);
  const pad = n => String(n).padStart(2, "0");
  const stamp = new Date(ms + offset).toISOString();
  const date = stamp.slice(0, 10), time = stamp.slice(11, 16);
  const utcOffset = "UTC" + (offset < 0 ? "−" : "+") + pad(Math.floor(minutes / 60)) + ":" + pad(minutes % 60);
  const label = zone === "UTC" ? "UTC" : zone.replace(/_/g, " ") + " (" + utcOffset + ")";
  return {date, time, utcOffset, text: date + " " + time + " " + label};
}

// A missing bearing leaves all directions open. A malformed one must be
// corrected before submission, so keep it distinct from an empty field.
export function parseBearing(text) {
  const value = String(text ?? "").trim().toUpperCase();
  if (!value) return null;
  const degrees = /^(\d+(?:\.\d+)?|\.\d+)\s*°?$/.exec(value);
  if (degrees) {
    const n = Number(degrees[1]);
    return n <= 360 ? n % 360 : NaN;
  }

  const points = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ");
  const words = {N: "NORTH", E: "EAST", S: "SOUTH", W: "WEST"};
  const name = value.replace(/[\s‐‑-]+/g, "");
  const i = points.findIndex(point => point === value || point.replace(/[NESW]/g, c => words[c]) === name);
  return i < 0 ? NaN : i * 22.5;
}

// These tolerances describe a screening comparison, not a measure of confidence.
// Count only the model's visible peaks, independently of the wider display window.
export const NEAR_MINUTES = 5;
export const reportRadiusMinutes = airborne => airborne ? NEAR_MINUTES : 30;
const DEGREES = 10;
export function flareLabel(count) {
  return count === 1 ? "flare" : "flares";
}

// Descriptive SHF bands for the average predicted rate. Include quiet
// minutes in the denominator. A burst and its timing remain visible in bins.
// Zero is separate so that any activity, however sparse, can be reported.
export const ACTIVITY_LEVELS = [
  {label: "Very light", min: 0},
  {label: "Light", min: 0.2},
  {label: "Moderate", min: 1},
  {label: "Heavy", min: 2},
  {label: "Major", min: 3},
];

export function activityStats(bins) {
  const totalPeaks = bins.reduce((sum, n) => sum + n, 0);
  const activeMinutes = bins.filter(Boolean).length;
  const rate = totalPeaks / bins.length;
  const label = totalPeaks ? ACTIVITY_LEVELS.findLast(level => rate >= level.min).label : "None";
  return {totalPeaks, activeMinutes, rate, label};
}

export function compareSighting(flares, ms, bearing, minutes = NEAR_MINUTES) {
  const timed = flares.filter(f => f.visible && Math.abs(f.peakMs - ms) <= minutes * 60000);
  // An occupied minute counts once however many peaks it contains. Include an
  // exact right boundary in the last minute, consistently with the count above.
  const bins = Array(minutes * 2).fill(0);
  for (const f of timed) {
    const i = Math.floor((f.peakMs - ms) / 60000) + minutes;
    bins[Math.min(i, bins.length - 1)]++;
  }
  const activity = activityStats(bins);
  const hasBearing = Number.isFinite(bearing);
  const distance = f => Math.abs((f.azDeg - bearing + 540) % 360 - 180);
  const matches = hasBearing ? timed.filter(f => distance(f) <= DEGREES) : timed;
  const count = matches.length;
  const nearest = (count ? matches : timed).reduce((best, f) =>
    !best || Math.abs(f.peakMs - ms) < Math.abs(best.peakMs - ms) ? f : best, null);
  const title = !timed.length ? "No bright flares predicted near this time"
    : !count ? "Flares predicted in another direction"
    : activity.label === "Very light" ? "Low predicted flare activity"
    : hasBearing ? "Flares predicted near the reported bearing" : "Bright flares predicted near this time";
  const detail = timed.length + " predicted bright " + flareLabel(timed.length) + " across all directions within ±" + minutes + " min";
  const direction = hasBearing ? count + " " + flareLabel(count) + " within ±" + DEGREES + "° of " + bearing + "° true" : "";
  return {title, detail, direction, count, nearest, bins, ...activity};
}
