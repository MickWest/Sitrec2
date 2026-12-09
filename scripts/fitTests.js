// The slow test group: the suites that `npm run test-nofits` leaves out, and the source that
// they cover. The name "fit" is from the first area, the traverse fits. The group now has five
// areas (SLOW_GROUPS below), and each area has its own suites and its own source paths.
//
// WHY THIS EXISTS. These suites run real numerical work — differential evolution populations,
// Nelder-Mead polishing, RK4 integration over whole trajectories, star-pattern searches,
// terrain horizon solves, full thermal renders — against synthetic scenes, and that compute IS
// the assertion: they prove a fit converges to the right answer, that a corkscrew is priced
// out, that a manoeuvre stays recoverable. They cannot be made cheap without weakening what
// they prove, and they cover code that most changes do not touch. Two of the suites are not
// fits: they make whole BOT Bench data sets and read them back, which is slow for the same
// reason.
//
// Measured 2026-08-15, with only the traverse fits in the group: those nine files were 348.5s
// of the suite's 1048 suite-seconds — a third of all the work — and one of them
// (DroneControlFit) was the single slowest file and set the whole suite's wall clock.
//
// Measured 2026-12-09: the suite had grown to 3703 suite-seconds and 417s of wall clock. One
// new file (SkylineSolve) took 417s by itself, so it set the wall clock. The Skyline, Star and
// thermal suites that took more than 10s each were 2180 suite-seconds, which is 59% of all the
// work, in 30 files. They joined the group on that date. The fast run then took 162s, and one
// file (botbench/motionV1) ran for 161s of it. So the three slowest files that were left joined
// too: the two BOT Bench motion sets and WindTracerRecovery, 377 suite-seconds of the full run.
// The group is now 42 files and 79% of the work, and the fast run takes 77s.
//
// The fast suites of the same areas are deliberately NOT in this list. The ~18 fit-adjacent
// tests (TraverseRanking, LOSFittingObservability, ExecutiveVerdict, and so on) take about 3
// seconds together. The 3 fast Skyline suites, the 24 fast Star suites and the 30 fast thermal
// suites take about 80 seconds together, which is 2% of the work. To remove them would buy
// little and lose the cheap protection they give. They always run.
//
// KEEPING THIS HONEST. tests/fitTestGroup.test.js asserts every path here exists and that the
// jest pattern matches exactly this list, so a rename cannot silently drop a suite from both
// the fast run AND the slow run — which would be the dangerous failure: a test that never runs
// anywhere, while both commands still report success.
//
// TO ADD A SUITE. Put it in the `tests` of its area, and put the source files that it imports
// in the `sources` of that area. A suite with no source path is a suite that a change to its
// code does not run.

// CommonJS on purpose, and NOT named .mjs. The Jest config maps every ".mjs" import to the
// Three.js addons stub (moduleNameMapper: ".+\\.mjs$"), so a .mjs version of this file reaches
// the guard test as a stub with undefined exports — and the guard's loops then iterate over
// nothing and pass while asserting nothing. A .js CommonJS module is read correctly by both
// babel-jest and Node's ESM loader (which default-imports it).

// Each area: `tests` are the slow suites, and `sources` are the paths whose modification means
// that those suites must run. All paths are repo-relative. A source is a prefix: "src/Traverse"
// covers TraverseAnalysis.js, TraverseBattery.js and so on, and "src/skyline/" covers the folder.
//
// The sources come from what the suites actually import, not from a guess at what sounds
// related. General modules are deliberately EXCLUDED even though the suites reach them:
// src/Globals, src/par, src/i18n, src/utils, src/mathUtils, src/assert and the like. Nearly
// every change touches one of them, so to include them would mean that the slow suites always
// run, and this whole mechanism would do nothing. The fast suites of each area still run on
// every ship, and would catch a change to a general module that broke the area.
const SLOW_GROUPS = [
    {
        name: "traverse fit",
        tests: [
            "tests/DroneControlFit.test.js",
            "tests/QuadcopterModel.test.js",
            "tests/SkyLanternModel.test.js",
            "tests/TraverseAnalysis.test.js",
            "tests/TraverseBalloonRecovery.test.js",
            "tests/WindTracerRecovery.test.js",      // a fit of the wind from a tracer track
            "tests/botbench/capabilityGate.test.js",
            "tests/botbench/fitAircraftBasin.test.js",
            "tests/botbench/headlessHypotheses.test.js",
            "tests/botbench/verdictRunner.test.js",
        ],
        sources: [
            "src/BalloonPhysics",
            "src/BoundedFit",
            "src/DifferentialEvolution",
            "src/DroneControlFit",
            "src/LOSFitting",
            "src/NelderMead",
            "src/PhysicsModel",
            "src/QuadcopterModel",
            "src/SkyLanternModel",
            "src/SuppliedWindModel",
            "src/TrackExportMath",
            "src/Traverse",              // prefix: TraverseAnalysis, TraverseBattery, TraverseHypotheses, TraverseRanking, ...
            "src/VehicleModels",
            "src/WindTracerFit",
            "benchmarks/botbench/",      // the whole bot-bench library and its scenario generators
        ],
    },
    {
        // BOT Bench data sets: the suites make each motion set, write its files, and read them
        // back through the BOT CSV import. The sources are the generators and that import path.
        name: "botbench sets",
        tests: [
            "tests/botbench/motionFullV1.test.js",
            "tests/botbench/motionV1.test.js",
        ],
        sources: [
            "benchmarks/botbench/",
            "src/analysis/BotBenchClock",
            "src/analysis/BotBenchEntryFiles",
            "src/analysis/BotBenchIngest",
            "src/AngularSize",
            "src/LOSFitting",
            "src/MISBFields",
            "src/MISBSightline",
            "src/ParseUtils",
            "src/TrackFiles/CTrackFileBOT",
            "src/Traverse",
            "src/utils/CSVParser",
        ],
    },
    {
        // Match Skyline: the camera position and lens from a photo of a terrain horizon.
        name: "skyline",
        tests: [
            "tests/SkylineFineTerrain.test.js",
            "tests/SkylineProjection.test.js",
            "tests/SkylineSolve.test.js",
            "tests/SkylineTerrain.test.js",
        ],
        sources: [
            "src/skyline/",
            "src/CameraLens",
            "src/CameraPointFit",
            "src/FisheyeProjection",
            "src/GeodesyMath",
            "src/LLA-ECEF-ENU",
            "src/PanoramicCamera",
            "src/gpu/WebGPUCompute",
            "src/rendering/PanoramaMath",
            "tests/skylineFixtures",
        ],
    },
    {
        // Star Tracker: star detection, identification, and the camera solve from the stars.
        name: "star",
        tests: [
            "tests/StarCalibrate.test.js",
            "tests/StarCalibrateCroppedClip.test.js",
            "tests/StarDetect.test.js",
            "tests/StarIdentify.test.js",
            "tests/StarIdentifyBrightFirst.test.js",
            "tests/StarIdentifyClippedStill.test.js",
            "tests/StarIdentifyLongPan.test.js",
            "tests/StarIdentifyRealClip.test.js",
            "tests/StarIdentifySigmaSweep.test.js",
            "tests/StarIdentifyWindowed.test.js",
            "tests/StarMatch.test.js",
            "tests/StarSolve.test.js",
            "tests/StarSolveOffThread.test.js",
            "tests/StarSolveSphere.test.js",
            "tests/StarSolveSphereFixedAxis.test.js",
            "tests/StarSphereSolveParallel.test.js",
            "tests/StarTrails.test.js",
        ],
        sources: [
            "src/starTrack/",
            "src/CameraLens",
            // Files that the suites read and do not import: the star catalogs, and the recorded
            // detections of real clips.
            "data/nightsky/",
            "tests/fixtures/clippedStarsPhoneStill",
            "tests/fixtures/croppedStarlinkClip",
            "tests/fixtures/denseStarsWideUnmasked",
            "tests/fixtures/giddierone",     // prefix: giddieroneLongRunB, giddieroneLongRunC, giddieronePanSegments
            "tests/fixtures/rotatingStarfieldMap",
            "tests/fixtures/sigmaSweepWhyNotThis",
            "tests/fixtures/tweaksOccludedFlares",
        ],
    },
    {
        // The thermal (infrared) view: atmosphere, radiometry, optics and the render pipeline.
        name: "thermal",
        tests: [
            "tests/ThermalPipelineHost.test.js",
            "tests/thermalBesselJ1.test.js",
            "tests/thermalGainSelection.test.js",
            "tests/thermalOpticsKernelCache.test.js",
            "tests/thermalRangeSkyCaches.test.js",
            "tests/thermalRefraction.test.js",
            "tests/thermalScatter.test.js",
            "tests/thermalSea.test.js",
            "tests/thermalSkyBackground.test.js",
        ],
        sources: [
            "tools/thermal/",
            "tools/psf/fft",
            "tools/vehicles/thermal",    // prefix: thermalPreview, thermalTags
            "src/rendering/Thermal",     // prefix: ThermalSceneAdapters, ThermalViewAdapter, ThermalWorkerFactory, ...
            // Refraction, which the thermal view bends its rays with. Only the three files that
            // the suites reach: the other files of these two folders are the visible-light sky
            // and the Refraction tool.
            "src/atmosphere/refraction.js",
            "src/atmosphere/terrestrialRefraction.js",
            "src/refraction/RayGeometryProjection.js",
            "tests/fixtures/thermalPipelineDoubles",
        ],
    },
];

// All the slow suites. `npm run test-fits` runs exactly these, and `npm run test-nofits` runs
// all the others.
const FIT_TESTS = SLOW_GROUPS.flatMap((group) => group.tests);

// Jest testPathIgnorePatterns fragment that excludes exactly the files above.
// Anchored on the basename so it cannot accidentally catch a neighbour: "TraverseAnalysis"
// unanchored would also swallow TraverseAnalysisData and TraverseAnalysisCache, which are
// fast and must keep running.
const FIT_TEST_IGNORE_PATTERN =
    `/(${FIT_TESTS.map((p) => p.split("/").pop().replace(".test.js", "")).join("|")})\\.test\\.js$`;

// All the source paths, of all the areas. A change to one of them means: run the slow suites.
// To edit a slow suite obviously means to run it, so the suites are sources too.
const FIT_SOURCES = [...new Set([...SLOW_GROUPS.flatMap((group) => group.sources), ...FIT_TESTS])];

function touches(paths, file) {
    return paths.some((p) => file === p || file.startsWith(p));
}

/** True if `file` (a repo-relative path) is one the slow suites cover. */
function touchesFitCode(file) {
    return touches(FIT_SOURCES, file);
}

/** The names of the areas that cover `file`. Empty if no slow suite covers it. */
function slowGroupsOf(file) {
    return SLOW_GROUPS
        .filter((group) => touches(group.sources, file) || group.tests.includes(file))
        .map((group) => group.name);
}

module.exports = {SLOW_GROUPS, FIT_TESTS, FIT_TEST_IGNORE_PATTERN, FIT_SOURCES, touchesFitCode, slowGroupsOf};
