// Data shared by the browser, local CLI and the bundled stdio server. Keep routes
// explicit. A manual or menu recipe is never an executable function name.
const tasks = [
    ["Start analysis", "startAnalysis run job", "AIAssistant", "startAnalysis", "Choose the analysis and check the current frame and interval before starting."],
    ["Analysis progress", "analysisJobStatus progress running job", "AIAssistant", "analysisJobStatus", "Read the latest job from this interface."],
    ["Stop analysis", "cancelAnalysis stop cancel job", "AIAssistant", "cancelAnalysis", "Supply the running job ID."],
    ["Fit Camera to Points", "landmark fit residual error solve camera position photo geolocation control points", "FitPointsAPI", "fitPointsStatus", "Read camera and per-point errors. Add known landmarks before solving."],
    ["Match Skyline", "match horizon ridgeline mountain skyline terrain locate photograph geolocation", "MatchSkylineAPI", "matchSkylineStatus", "Inspect candidates and progress. Detection needs an image and terrain."],
    ["Match Terrain", "photo geolocation camera local search mountain inner ridges valley slope meadow shoreline lake", "MatchSkylineAPI", "matchTerrainStatus", "Use matchTerrainRun via sitrec_api_call with options {lat,lon,radiusM}. Local terrain worker required. Poll status, inspect alternatives and review before applying."],
    ["Terrain", "where roof corner pixel ground building coordinates ray projection surface world", "GIS", "pickWorldPoint", "Pick a rendered 3D view fraction. Sky can miss."],
    ["Tracks", "sample track positions trajectory speed distance bearing closest approach separation nearby aircraft ADSB UTC", "Tracks", "sampleTrack", "Use listTracks for exact IDs. Supply otherId to measure separation."],
    ["Line of Sight", "sample sight lines los direction azimuth elevation rays export", "TraverseAnalysis", "sampleSightLines", "Read the traverse sight line over a frame interval."],
    ["Satellites", "which satellite matches path identify orbit starlink pass tle sgp4 satellite motion", "Satellites", "compareSatellite", "Compare sight lines with a dated LEO catalog. Fetches data from the server."],
    ["Traverse Analysis", "traverse fit stationary fixed point parallax constant direction hypotheses residual", "TraverseAnalysis", "compareSightLines", "Compare fixed position and distant direction against observed lines of sight."],
    ["Video", "video timestamps presentation time pts metadata timing fps duplicate dropped frames gaps", "TimeAndSync", "inspectVideoTiming", "Inspect display-order timestamps for the selected camera's video."],
    ["Camera", "video pixel projection ray azimuth elevation source coordinates", "PointTrack", "projectVideoPixel", "Use the original primary video dimensions."],
    ["Wind", "estimate wind from heading speed constant airspeed", "Wind", "estimateTrackWind", "Use a loaded aircraft track with heading variation."],
    ["Star Tracker", "star solve lens calibration plate solve stars star field orientation", "StarTracker", "starFitStatus", "Inspect first. To solve the current frame use startAnalysis with kind stars."],
    ["Motion Analysis", "shake camera motion optical flow background stabilization mask stabilize", "MotionAnalysis", "sampleMotion", "Read cached estimates. With Motion Analysis active use startAnalysis with kind motion."],
    ["Point Track", "point track centroid template object tracking pixel trail", "PointTrack", "samplePointTrack", "List point tracks first, then sample a current ID."],
    ["LOS Error Analysis", "uncertainty monte carlo angular noise sightline errors", "LOSErrorAnalysis"],
    ["Wind", "drift weather sonde wind balloon sounding", "Wind", "getNearbyWeatherBalloons", "Find nearby soundings using the server."],
    ["Video Noise Pattern", "noise pattern offset sensor forensic crop", "VideoNoisePattern", "sampleVideoStatistics", "Open the corresponding video graph first."],
    ["Video QP", "compression quantization codec qp", "VideoQPGraph", "sampleVideoStatistics", "Open the corresponding video graph first."],
    ["Tonal Range", "brightness intensity histogram tonal range", "VideoTonalRange", "sampleVideoStatistics", "Open the corresponding video graph first."],
    ["Frequency Analysis", "frequency spectrum periodic oscillation", "FrequencyAnalysis"],
    ["Doppler", "doppler audio spectrogram geolocation", "DopplerGeolocation"],
    ["Refraction", "refraction ray trace atmosphere mirage", "Refraction"],
    ["Diffraction", "glare diffraction optics psf aperture", "DiffractionGlare"],
    ["Thermal", "thermal infrared sensor simulation blackbody radiance wavelength", "VideoReconstruction", "thermalRadiance", "For ideal blackbody bands. Use the renderer for full thermal images."],
    ["Celestial", "sky sun moon planet stars astronomy", "Celestial", "listCelestialObjects", "List objects for camera pointing."],
    ["Objects", "synthetic scene moving object walker model buildings", "SceneObjects", "listAvailableModels", "Inspect available model names."],
    ["Export", "export render video image save share", "SavingAndLoading"],
    ["Sitch", "sitrep sitrec scene state files readiness", "CustomSitchTool", "getSitchState", "Inspect the open scene."],
];

const siteTools = {
    sampleTrack: "sitrec_sample_track", fitPointsStatus: "sitrec_fit_points_status",
    sampleSightLines: "sitrec_sample_sight_lines", getSitchState: "sitrec_get_state",
    pickWorldPoint: "sitrec_pick_world_point",
};

const words = text => text.toLowerCase().match(/[a-z0-9]+/g)?.map(w => w.replace(/s$/, "")) ?? [];

function searchTasks(query, site = false) {
    if (typeof query !== "string" || !query.trim() || query.length > 160) {
        throw new Error("Give a task or function name in 1 to 160 characters.");
    }
    const terms = new Set(words(query));
    return tasks.map(([menu, aliases, manual, fn, hint]) => {
        const tokens = new Set(words(menu + " " + aliases));
        const bridge = fn && "sitrec_" + fn.replace(/[A-Z]/g, c => "_" + c.toLowerCase());
        const exact = [menu, fn, bridge, siteTools[fn]].some(s => s?.toLowerCase() === query.trim().toLowerCase());
        const score = exact ? 1000 : [...terms].filter(term => tokens.has(term)).length;
        const operation = site ? siteTools[fn] : fn;
        return {score, menu, manual, ...(operation ? {operation, hint:site && fn === "sampleTrack" ? "Use sitrec_list_tracks for exact IDs." : hint} : {hint: "Use Help menu search and the manual."})};
    }).filter(row => row.score).sort((a,b) => b.score - a.score).slice(0,5)
        .map(({score, ...row}) => row);
}

module.exports = {searchTasks, tasks};
