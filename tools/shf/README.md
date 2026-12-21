# Starlink Horizon Flares (SHF)

[Open SHF](https://www.metabunk.org/sitrec/tools/shf/) or choose **Sitrec → Extra Tools → Starlink Flare Predictor**.
For a report checklist and examples, see [Ground observers](../../docs/StarlinkGroundReports.md)
or [Flight crews](../../docs/StarlinkFlightReports.md).

A Starlink satellite can briefly reflect sunlight toward an observer long after sunset or before
dawn. Several satellites in succession can look like lights moving and fading in the same patch of
sky, low in the direction of the Sun below the horizon. SHF checks whether the predicted activity
fits a report. It can also forecast when and where to look.

## Check a sighting

1. Select **On ground** (the first-time default) or **In flight**. For an aircraft, leave
   **Forecast a flight route** unchecked and use the position and altitude at the sighting.
   Altitude is in feet above mean sea level and defaults to 37,000 ft if blank. Both checks hold
   the observer at one position. Use an actual flight track in Sitrec to account for motion.
2. Enter a place, an airport code or decimal latitude and longitude, such as `34.05, -118.24`.
   Choose an airport suggestion for that airport. Use uppercase for codes that can also be place
   names. On the ground a blank location requests your device's position. In flight, tap
   the location button to use the device's position or enter the aircraft position. For a remote
   report, enter the witness's location and check the resolved place.
3. Choose **Local at location** (**Local at departure** for a route), **UTC+0 (Zulu)** or
   a named zone. The picker lists common **U.S. time zones** first, then **Other time zones**
   available in your browser. Enter the date and time from the original record. The initial
   fields show the current instant in the selected zone until you edit them. Each offset follows the entered date and time. Once SHF
   knows the instant, switching zones converts the date and time together.
   The Local option updates when SHF recognizes the location, even if you selected another
   zone. For a U.S. zone it also shows the abbreviation, such as EST in winter or EDT in summer.
4. Check the displayed zone, offset and UTC date. Daylight saving follows the rules for that
   date. SHF flags skipped times and asks which occurrence of a repeated time you mean. Check
   any estimated zone. If the lookup fails, select UTC or a known zone.
5. **Direction** accepts the 16 compass points as abbreviations or names, or degrees clockwise
   from true north. For example, `NW`, `northwest` and `315°` give the same bearing.
   Leave it blank if you only have an aircraft heading or magnetic
   reading. **Witness statement** accepts up to 2,000 characters. Omit personal details.
6. Tap **Check sighting**. Use **Edit** to correct inputs or test a time estimate.
   Use **New report** between cases to clear inputs, including statements and uploaded orbits.

## Read and share a result

The headline shows the **average number of bright flares predicted per minute across all
directions**. SHF counts each flare once, at its peak, if it meets the model’s visibility
threshold. It divides the total by the full number of minutes, including quiet minutes.
Viewing conditions can hide a predicted flare.

| Observer | Time around the sighting | Example |
| --- | --- | --- |
| On ground | 30 minutes before and after | 30 flares ÷ 60 minutes = 0.5 per minute (light) |
| In flight | 5 minutes before and after | 20 flares ÷ 10 minutes = 2 per minute (heavy) |

For an in-flight sighting SHF holds the aircraft at the reported position and altitude.
Flares can come in bursts. SHF uses these labels to describe how often it predicts flares.
They do not measure brightness or the likelihood of an identification.

| Activity | Predicted bright flares per minute |
| --- | --- |
| None | 0 |
| Very light | Above 0 and below 0.2 |
| Light | 0.2 to below 1 |
| Moderate | 1 to below 2 |
| Heavy | 2 to below 3 |
| Major | 3 or more |

- **Direction** gives a separate count within 10° of the reported bearing over the same
  period as the headline. A busy sky can still have zero flares in the reported direction.
- **On the ground**, also check the five minutes before and after the report. All the
  flares in the hour could fall outside those ten minutes.
- **Horizon view** covers a full hour on either side for context. A solid cyan line marks the
  Sun's compass direction at the entered time. A dashed pink line marks the reported bearing.
  Arrows beside the labels point to directions outside the view. These references stay fixed
  during replay, even as the yellow Sun moves. The Sun's direction alone cannot establish
  that any flares occurred.
- **Copy summary** includes the place and coordinates, time, optional bearing and statement,
  data source, comparison and limitations. The record includes the run time, orbit count and
  any available orbit reference dates. These dates describe the input elements only. Review the statement before sharing. If the browser
  blocks clipboard access, copy the selected text manually.
- **Open in Sitrec** opens a report paused at the sighting time and aimed low toward the
  supplied bearing or, if missing, the Sun's direction. This works even with no predicted flares.
  Sitrec loads its own orbit data. [Compare the evidence in Sitrec](../../docs/Starlink.md), including the whole sequence of
  motion, brightening and fading.

## Forecast flares

- **On ground → Find next flares** searches forward up to 24 hours from the entered time for
  the next flare window. The forecast ignores the report bearing and statement.
- **In flight → Forecast a flight route** asks for departure, destination, departure date and
  time, duration and cruise altitude. Choose each airport from the suggestions or enter its
  code or coordinates. The local time option uses the departure zone. Select
  **Check flight route** to scan the great-circle route at constant altitude. Enter duration
  in hours (up to 48) or leave it blank for distance ÷ 875 km/h plus 30 minutes. Blank altitude
  defaults to 37,000 ft.

Forecasts show the predicted window, busiest minute and direction. A forecast can refer to a
different part of the night from a reported sighting.

## Compass and replay

When flares are predicted, yellow compass arrows show the direction at the start and, if it
changes substantially, at the end. The arc shows where flares concentrate. On supported phones
the compass can turn with the device. Tap its button to toggle it or grant access.

The ★ button cycles between dots with motion arrows, streaks and replay. Zoom cycles through
1×, 2× and 4×. Drag the yellow Sun to scrub time. **LIVE** follows the clock when now is in
the window. Report replay starts at the sighting time. Forecast replay starts at the busiest
minute and skips long gaps.

![Forecast at JFK with a compass arc from northwest to northeast and two groups of flare streaks low over the horizon.](screenshots/readme-results.jpg)

*Earlier forecast view with simulated satellites. The white dots are flares at the replay time,
and the faint streaks show paths over the whole window.*

## Data sources and limitations

SHF models reflections from panels facing straight down. Real satellite orientation, clouds,
haze and local obstructions can change what an observer sees. A prediction alone cannot
identify or rule out a light. Check the source shown with the result.

- **Current orbits** are used within seven days of now, past or future, if available. SHF
  downloads the Starlink set on startup unless a copy is less than a day old. It tries the
  Sitrec proxy (`sitrecServer/proxy.php?request=CURRENT_STARLINK`) then
  [CelesTrak](https://celestrak.org/). The downloads use OMM CSV to include catalogue numbers
  above 99999. Use **Advanced → Fetch current TLE** to retry.
- **Synthetic orbits** stand in for an unavailable download or a date more than seven days
  from now. They illustrate likely patterns. They cannot establish the time of a
  particular satellite's flare. The model uses one measured population for every date and
  can overstate activity for earlier years.
- **Your own orbit file** takes priority for any date while selected. **Advanced** accepts
  OMM CSV or legacy two-line elements (TLE) in `.csv`, `.tle` or `.txt` files. Check that
  the file covers the satellites and date in question. The file is read locally and never
  replaces the cached current download.
- **Place names** use [OpenStreetMap Nominatim](https://nominatim.openstreetmap.org/).
  The locate button and blank-location lookup also request a place name for the device's
  coordinates. Manually entered decimal coordinates bypass geocoding. Airport suggestions
  and codes use the bundled [OpenFlights](https://openflights.org/data.html) list.
- **Time zones** come from Sitrec's boundary map and the browser's date-specific time zone
  rules. Overlapping zones, airport records and nearest-airport fallbacks are flagged as
  estimates. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## What SHF stores

When local storage is available, SHF remembers **On ground** or **In flight** and caches
downloaded orbits. Dismissing the install prompt applies to the current tab session. SHF
keeps the report in memory. It includes the witness statement only in the page and copied
summary. **Open in Sitrec** puts the location, time and viewing parameters in the URL.
Review these details before sharing that link.

## The flare rate page

The flare rate page (`rate/index.html`, linked from the footer of the predictor) shows which nights
are good at a latitude: the expected flares per night through the year and per hour through one
night, for a latitude and night chosen with sliders. Press and drag on the year chart to choose the
night.

![Two line charts. The upper chart, "Flares per night through the year" at 34°N, has blue and orange curves with two high peaks, in May and August, and a low dip around June, and a black vertical line marked 30 May. The lower chart, "Flares per hour through the night", has the same two colors, with one hump from about 22:00 to 02:00 and zero at all other hours.](screenshots/readme-rate.jpg)

*The two charts at 34°N. In the upper chart, each point on a curve is one night, and the black line
marks the chosen night, 30 May. The lower chart shows that night hour by hour. Blue counts the
visible flares (step 8 of "The physics"), and orange also counts the faint ones.*

It uses the flux-integral model (`rate/rateModel.js`; see "The flare-rate model" in
`stats/README.md`), not this engine: the year curve from the precomputed `rate/rateTable.json`
(fetched when the page opens, cached by the service worker), the chosen night computed live in a
worker (`rate/rateWorker.js`). `rate/formula.html` explains the model, where each part comes from,
its measured accuracy, and why the curve has peaks and gaps, with live charts.

The nights are real dates, so the page covers two calendar years (`rateModel.SPAN`), the year the
shell table was measured in and the next, one year at a time. The address holds the settings
(`?lat=35&date=2027-06-21`), so it is a link to the graph. Without a latitude in the link it uses the
user's position when the browser already has permission to give it (no prompt), else 45°N.

## Install as an app (PWA)

This is an installable Progressive Web App. Over https, your browser offers **Install**
(or *Add to Home Screen* on iOS); it then launches standalone, with its own icon and no
browser chrome.

The service worker caches assets on use. An initial visit may leave some files unavailable
offline. Place-name searches need a connection. Try decimal coordinates with UTC or a known
time zone. With the app available offline, the scan can use a fresh cached download, a local
orbit file or the synthetic constellation.

- `manifest.webmanifest` — app metadata: name, icons (`icons/`, including maskable +
  an SVG), theme/background color, `display: standalone`, screenshots (`screenshots/`).
- `sw.js` — service worker: network-first for navigations (fresh when online, cached
  shell when offline), cache-first for the version-stamped assets, cross-origin
  (geocoding / TLE) never cached. Its cache name carries the build stamp, so each
  deploy cleans the previous build's cache. Regenerate icons/screenshots with
  `node tools/shf/tools/generate-icons.mjs` / `node tools/shf/tools/generate-screenshots.mjs`.

## Running from source

The app uses browser ES modules, a module Web Worker and `fetch`. Serve it over HTTP or HTTPS.

- **With Sitrec**, `npm run build` copies the app into the site. The local development URL is
  **https://local.metabunk.org/sitrec/tools/shf/**.
- **From inside `tools/shf/`**, run `python3 -m http.server --bind 127.0.0.1` and open
  **http://127.0.0.1:8000/** to serve just the predictor. This omits the shared compass
  helper and zone map. The Sitrec proxy, rendered guides and **Open in Sitrec** require
  a working Sitrec site.

*Cache-busting:* the deploy server caches these stable-named `.js`/`.css` files for years, so the
build stamps a timestamp into `index.html` (`app.js?v=<timestamp>`, replacing the `__BUILD_V__`
placeholder; see `webpackCopyPatterns.js`). Each module reads that `?v=` off its own
`import.meta.url` and appends it to everything it imports/fetches, so one build timestamp versions
the whole graph. `index.html` itself is revalidated (ETag), so a normal reload always picks up the
newest build. Served directly without the build, the placeholder stays the literal string
`__BUILD_V__`. The **service worker** (`sw.js`) uses the same constant as its Cache Storage name
*and* as the `?v=` on cached assets, so an un-stamped install pins one cache name forever and can
keep serving stale JS/CSS until the cache is cleared (DevTools → Application → Clear storage). The
SW caches assets under the tool and shared `tools/src/` folders plus the versioned
`data/timezones/timezone-borders.bin.gz` file. The Sitrec orbit proxy bypasses this cache.

## The physics

The engine shares the flare ramp and shadow fade with Sitrec. It also computes an estimated
peak magnitude for diagnostics. The display and counts use the cone model's visibility test.
For each satellite, observer and instant, the engine performs these checks.

1. **Panel normal (nadir).** The flat panel faces down. Its normal is the local nadir, computed as
   either the **geocentric** up (straight from Earth's centre — the default) or the **geodetic** up
   (the ellipsoid's surface normal). The two differ by **< 0.2°**.
2. **Line of sight.** `camToSat = satEcef − observerEcef`.
3. **Above the horizon.** The satellite must not be blocked by the Earth:
   the line of sight must *not* intersect the WGS84 ellipsoid (`rayHitsEllipsoid`).
4. **Mirror reflection.** Reflect the line of sight about the panel normal
   (`vreflect`, matching Three.js `Vector3.reflect`) and normalise it.
5. **Glint angle.** Measure the angle between the reflected ray and the unit vector toward the Sun.
   A flare occurs when this angle is inside the cone (`glintDeg < flareAngleDeg`, default **5°**).
   Intensity is **1** inside the inner core and falls off quadratically over the outer ramp
   (the outermost quarter of the cone) to 0 at the cone edge.
6. **Sunlit.** The satellite itself must be in sunlight, not in Earth's shadow:
   the ray from the satellite toward the Sun must *not* hit the Earth.
7. **Sun direction.** The unit ECEF direction to the Sun, from `astro.sunEciDirection` rotated into
   ECEF via `satellite.gstime` / `satellite.eciToEcf`. The Sun is ~1 AU away, so the geocentric Sun
   direction matches the observer's to better than 0.01°.
8. **Visible.** The results use only the flares that at least double the satellite's normal
   brightness (`flarePhysics.isFlareVisible`). In full sunlight this needs a peak glint angle below
   about 4.44°. If none pass this test, the results show no visible flares.

## How the scan works (performance)

Propagating ~11 000 Starlinks across a multi-hour window naively is millions of SGP4 calls — too slow
for a phone. The engine uses a **two-pass scan** instead:

1. **PASS A — coarse filter** (`filterStepSec`, default 30 s). At each step it only asks *which
   satellites are above the observer's horizon*, recording their pass intervals. It also **skips any
   step outside the productive band** — Sun elevation below ≈ −56° (satellites in shadow) or
   above ≈ +6° (daytime; this limit only saves work, because flares occur with the Sun far lower) —
   so a mostly-daytime window costs almost nothing.
2. **PASS B — fine refine** (`fineStepSec`, default 2 s) runs the full flare physics over *only* those
   candidate intervals, tracking each contiguous flaring run and emitting one event at its peak (min
   glint angle).

This runs comfortably in a Web Worker on a phone. One trade-off: a very short grazing horizon pass
(shorter than `filterStepSec`) can be missed by the coarse filter — reduce `filterStepSec` for maximum
completeness near the horizon at the cost of more PASS A work.

The worker splits each scan into overlapping chunks of about four minutes, up to 60 chunks.
Report scans start near the entered instant and work outward over two hours. Forecasts start
near the point in the window when the Sun is closest to 40° below the horizon. The worker
streams results, merges overlapping detections of the same pass and sorts the final set by
peak time. For **Find next flares** it probes Sun elevation every five minutes to locate
candidate windows within the next day.

## File map

| File | Role |
| --- | --- |
| `geo.js` | ECEF/LLA math, vector ops, reflection, ellipsoid ray test, ENU/az-el, great-circle helpers. |
| `astro.js` | Sun direction (ECI), GMST, subsolar point, solar elevation, planet and Moon positions, equatorial→alt/az (for stars). |
| `stars.js` | Catalogue of the ~30 brightest stars (J2000 RA/Dec + magnitude) for the horizon view. |
| `flareEngine.js` | The two-pass scan, the geometry of the flare test, and the `scanForward` next-session search. |
| `flarePhysics.js` | The shared flare brightness model: cone ramp, penumbra fade, visible test. Sitrec imports parts of it from here. |
| `solarIllumination.js`, `satellitePhotometry.js` | Sitrec's sunlight and brightness models. SHF uses the latter for estimated peak magnitude. |
| `location.js` | Airport, decimal coordinate and place lookup, geocoding and observer time zone selection. |
| `timeZoneMap.js` | Loads and reads the shared time zone boundary map. Also used by Sitrec through `src/TimeZoneMapData.js`. |
| `sighting.js` | Resolves clock times and offsets, calculates flare rates and compares reported bearings. |
| `skyview.js` | Compass and horizon SVG, report markers and replay projection. |
| `app.js` | Form, results and info screens, orbit data, worker coordination, summary and Sitrec link. |
| `flareWorker.js` | Scans a sighting window, a route or the next flare window and streams results. |
| `lib/satellite.es.js` | Vendored satellite.js v6 (SGP4 propagation, ECI→ECEF, GMST). |
| `dummyTLE.js`, `syntheticOrbits.js` | The synthetic Starlink constellation (the fallback data source): every measured shell in its measured orbital planes, moved to the date at the planes' precession rate, the polar planes at their fixed local mean solar times, even phases with the measured irregularity. Within 2% of the real set's visible flare count from 50°S to 60°N over the five nights tested (see `stats/README.md`, "Constellation"). |
| `starlinkShells.js` | The measured shell table that drives `dummyTLE.js` and the rate model: inclination, altitude, count and planes of every shell, from a CelesTrak element set (the file names its source and date). Generated; refresh it with `node tools/shf/tools/measure-shells.mjs <omm.csv>`. |
| `airports.json` | Bundled OpenFlights airport list (regenerate via `tools/shf/tools/build-airports.mjs`). |
| `manifest.webmanifest` | PWA manifest (installable app metadata). |
| `sw.js` | Service worker (offline + installability); cache name carries the build stamp. |
| `icons/`, `screenshots/` | App icons (incl. maskable + SVG), manifest screenshots, and the images on this page. |
| `tools/test-*.mjs` | Node tests: foundation (geo/astro), engine, location, skyview, the synthetic constellation (`test-dummytle.mjs`), OMM parsing (`test-omm.mjs`), statistics (`test-stats.mjs`), the rate model and its year table (`test-rate.mjs`, against the frozen engine-truth snapshots in `tools/fixtures/rate-truth.json` and `rate-year.json`); `verify-browser.mjs` is a headless end-to-end check (incl. PWA). Run them with `npm test` and `npm run test:browser` in `tools/shf`. |
| `tools/measure-shells.mjs` | Measures the constellation from a CelesTrak OMM CSV (standard group or supplemental) and writes `starlinkShells.js`. Usage in its header. Then rebuild the year table (next row). |
| `tools/build-rate-table.mjs` | Precomputes the rate page's year curve from the model into `rate/rateTable.json`: every night of the model's span (two calendar years, the year of the shell table's reference epoch and the next: 730 nights) at every half degree of latitude, both kinds; about 39 minutes on 12 worker threads (`--workers 12`). Run it after the shell table or the model changes; the page refuses a table built for another shell table or span. |
| `stats/` | Command-line tool: flares per night through a year and per hour, by latitude, as CSV and an Excel workbook with charts. It uses this engine. A page in the folder (`stats/index.html`) shows the charts in a browser. See `stats/README.md`. |
| `rate/` | The flare rate page and its model. See *The flare rate page*. |
| `lineChart.js`, `lineChart.css` | The SVG line chart with a crosshair tooltip, used by `stats/` and `rate/`. |

## Conventions

- ES modules; relative imports include the `.js` extension (browser-native, no bundler).
- Distances in **kilometres**; angles in **degrees** in public APIs.
- Vectors are `{x, y, z}` plain objects in **ECEF (km)**.
