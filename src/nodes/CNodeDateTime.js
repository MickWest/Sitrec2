import {beginControllerEdit, bindControllerUndo, finishControllerEdit} from "../ControllerUndo";
import {undoManager} from "../UndoManager";
import {Globals, guiMenus, markSitchDirty, NodeMan, setRenderOne, setSitchEstablished, Sit, TrackManager} from "../Globals";
import {CNode} from "./CNode";
import {par} from "../par";
import {altShortcutHeld, isKeyCodeHeld, isKeyHeld} from "../KeyBoardHandler";
import {isAltRequired} from "../AltShortcuts";
import {forceUpdateUIText} from "./CNodeViewUI";
import {addOptionToGUIMenu, removeOptionFromGUIMenu} from "../lil-gui-extras";
import {assert} from "../assert";
import {calculateGST} from "../CelestialMath";
import {updateGUIFrames} from "../JetGUI";
import {updateFrameSlider} from "./CNodeFrameSlider";
import {frameTimeOffsetMS, getOffsetFromDateTimeString} from "../DateTimeUtils";
import {formatUtcOffset, lookupTimeZone, utcOffsetHoursInZone, zoneAbbreviations} from "../TimeZoneLookup";
import {ECEFToLLAVD_radii} from "../LLA-ECEF-ENU";
import {EventManager} from "../CEventManager";
import {t} from "../i18n";
import {ViewMan} from "../CViewManager";
import {showViewMessage} from "../ViewMessage";
import {addShowTimeZonesControl} from "../TimeZoneBorders";
import {showTimingAnalysis} from "../showTimingAnalysis";
import {TimeEditor} from "../TimeEditor";
import {
    chooseAnalyzedStream, klvStreamLabels, renderSourceFiles, renderStreams, renderTracks, streamOfDataNode, streamsOnSitchClock,
    streamTiming,
} from "../analysis/MisbTimingStats";

// The Year slider normally starts at 1947 - Kenneth Arnold, and earlier than the
// date of any sitch we ship - which keeps dragging fine-grained for ordinary use.
// Historic sitches (19th-century airship reports, say) need to reach much further
// back, and a slider spanning three centuries is coarse for everyone else. So the
// floor MOVES: adjustYearRange() drops it only while the date actually needs it,
// and puts it back afterwards.
const DEFAULT_MIN_YEAR = 1947;

// astronomy-engine's VSOP87/ELP models are fitted over 1700-2200; outside that the
// Sun/Moon/planet positions degrade without warning. 1700 is also safely above 100,
// below which Date.UTC() remaps two-digit years into the 1900s - updateDateTime()
// builds its date with Date.UTC(), so a floor under 100 would silently mean 19xx.
export const EPHEMERIS_MIN_YEAR = 1700;
export const EPHEMERIS_MAX_YEAR = 2200;

// Sputnik 1, 1957-10-04. Before this there is nothing for the satellite layer to
// draw, and an empty sky reads as a bug unless we say so.
const FIRST_SATELLITE_YEAR = 1957;

// Fixed offsets, mostly listed by offset (the zones after AEST were added later). A
// zone that shares an offset with zones already here goes AFTER them:
// setTimeZoneNameFromOffset() takes the first key with that offset, so putting it
// first would rename what a browser zone, or the offset of an ISO date-time given to
// setStartDateTime() (the AI assistant's setDateTime), resolves to. And
// Sit.timeZone is a prefix match where the last matching key wins (see
// timeZoneKeyFromSitTimeZone), so a new key must not start with an existing
// abbreviation - which is why China is "BJT" and not "CST" (US Central).
export const timeZoneOffsets = {
    "IDLW UTC-12": -12,     // International Date Line West
    "NT UTC-11": -11,       // Nome Time
    "HST UTC-10": -10,      // Hawaii Standard Time
    "HDT UTC-9": -9,        // Hawaii Daylight Time
    "AKST UTC-9": -9,       // Alaska Standard Time
    "PST UTC-8": -8,        // Pacific Standard Time
    "AKDT UTC-8": -8,       // Alaska Daylight Time
    "PDT UTC-7": -7,        // Pacific Daylight Time
    "MST UTC-7": -7,        // Mountain Standard Time
    "MDT UTC-6": -6,        // Mountain Daylight Time
    "CST UTC-6": -6,        // Central Standard Time
    "CDT UTC-5": -5,        // Central Daylight Time
    "EST UTC-5": -5,        // Eastern Standard Time
    "EDT UTC-4": -4,        // Eastern Daylight Time
    "AST UTC-4": -4,        // Atlantic Standard Time
    "CLT UTC-4": -4,        // Chile Standard Time
    "ADT UTC-3": -3,        // Atlantic Daylight Time
    "FKST UTC-3": -3,       // Falkland Islands Summer Time
    "CLST UTC-3": -3,       // Chile Summer Time
    "ART UTC-3": -3,        // Argentina Time
    "BRT UTC-3": -3,        // Brasilia Time
    "GST UTC-2": -2,        // South Georgia and the South Sandwich Islands
    "AZOT UTC-1": -1,       // Azores Standard Time
    "GMT UTC+0": 0,         // Greenwich Mean Time
    "AZOST UTC+0": 0,       // Azores Summer Time
    "BST UTC+1": 1,         // British Summer Time
    "CET UTC+1": 1,         // Central European Time
    "CEST UTC+2": 2,        // Central European Summer Time
    "EET UTC+2": 2,         // Eastern European Time
    "EEST UTC+3": 3,        // Eastern European Summer Time
    "MSK UTC+3": 3,         // Moscow Standard Time
    "IRST UTC+3.5": 3.5,    // Iran Standard Time
    "SAMT UTC+4": 4,        // Samara Time
    "AFT UTC+4.5": 4.5,     // Afghanistan Time
    "YEKT UTC+5": 5,        // Yekaterinburg Time
    "IST UTC+5.5": 5.5,     // Indian Standard Time
    "NPT UTC+5.75": 5.75,   // Nepal Time
    "OMST UTC+6": 6,        // Omsk Standard Time
    "MMT UTC+6.5": 6.5,      // Myanmar Time
    "KRAT UTC+7": 7,        // Krasnoyarsk Time
    "IRKT UTC+8": 8,        // Irkutsk Time
    "BJT UTC+8": 8,         // China Standard Time (Beijing Time)
    "YAKT UTC+9": 9,        // Yakutsk Time
    "JST UTC+9": 9,         // Japan Standard Time
    "KST UTC+9": 9,         // Korea Standard Time
    "VLAT UTC+10": 10,      // Vladivostok Time
    "AEST UTC+10": 10,      // Australian Eastern Standard Time
    "ACST UTC+9.5": 9.5,    // Australian Central Standard Time
    "ACDT UTC+10.5": 10.5,  // Australian Central Daylight Time
    "AWST UTC+8": 8,        // Australian Western Standard Time
    "NZST UTC+12": 12,      // New Zealand Standard Time
    "NZDT UTC+13": 13,      // New Zealand Daylight Time
    "MAGT UTC+11": 11,      // Magadan Time
    "PETT UTC+12": 12,      // Kamchatka Time
    "LHST UTC+10.5": 10.5,  // Lord Howe Standard Time
    "LHDT UTC+11": 11,      // Lord Howe Daylight Time
    "AEDT UTC+11": 11,      // Australian Eastern Daylight Time
};

// Create a new object where both keys and values are the keys from timeZoneOffsets
const timeZoneKeys = [];



for (const key in timeZoneOffsets) {
    if (timeZoneOffsets.hasOwnProperty(key)) {
        timeZoneKeys.push(key)
    }
}

// The key a sitch's Sit.timeZone names: an abbreviation ("EET") or a whole key.
// Every key that starts with it matches and the LAST one wins.
// Returns undefined if nothing matches.
export function timeZoneKeyFromSitTimeZone(sitTimeZone) {
    let match;
    for (const tz of timeZoneKeys) {
        if (tz.startsWith(sitTimeZone)) {
            match = tz;
        }
    }
    return match;
}

// The name for an offset that has no entry in the list: "UTC+8.00", "UTC-3.50".
export function genericTimeZoneName(offset) {
    return "UTC" + (offset >= 0 ? "+" : "-") + Math.abs(offset).toFixed(2);
}

// The offset in hours that a Time Zone name stands for: a list entry, or a name made
// by genericTimeZoneName(). undefined for any other name.
export function offsetFromTimeZoneName(name) {
    if (Object.hasOwn(timeZoneOffsets, name ?? "")) return timeZoneOffsets[name];
    const match = /^UTC([+-])(\d+(?:\.\d+)?)$/.exec(name ?? "");
    if (!match) return undefined;
    return (match[1] === "-" ? -1 : 1) * Number(match[2]);
}

// The list entry for an IANA zone at an instant: the one with that zone's offset AND
// one of its abbreviations. undefined when there is none. Matching the offset alone
// would show Tokyo as "YAKT UTC+9" and Lagos as "BST UTC+1".
export function timeZoneKeyForZone(zone, date, offset) {
    const abbreviations = zoneAbbreviations(zone, date);
    return timeZoneKeys.find(key => timeZoneOffsets[key] === offset && abbreviations.has(key.split(" ")[0]));
}

// given a start time in ms, calculate the current "now" time based on the frame and the simSpeed and fps
function startToNowMS(startMS) {
    const nowMS = Math.round(startMS) + frameTimeOffsetMS(par.frame, Sit.fps, Sit.simSpeed ?? 1);
    return nowMS;
}

// reverse of the above, given a "now" time, calculate the start time
function nowToStartMS(nowMS) {
    const startMS = Math.round(nowMS) - frameTimeOffsetMS(par.frame, Sit.fps, Sit.simSpeed ?? 1);
    return startMS;
}

function startToNowDateTime(startDateTime) {
    // given a dateTime Object, convert to ms, then convert to now time
    // and then back to a dateTime object
    const start = startDateTime.valueOf();
    const now = startToNowMS(start);
    return new Date(now);
}

function nowToStartDateTime(nowDateTime) {
    // given a dateTime Object, convert to ms, then convert to start time
    // and then back to a dateTime object
    const now = nowDateTime.valueOf();
    const start = nowToStartMS(now);
    return new Date(start);
}

// A UI node for the Date and Time at the start of the video/sitch
// also updates the current time (nowDate) based on Sit settings.
// and calculates common intermediate values, like Greenwitch SideReal Time, and Julian Date
export class CNodeDateTime extends CNode {
    constructor(v) {

        console.log("CNodeDateTime - par.frame = "+par.frame+" Sit.fps = "+Sit.fps+" Sit.simSpeed = "+Sit.simSpeed+" Sit.startTime = "+Sit.startTime)

        super (v)

        
        this.refreshingUI = false;

        this.dateTimeFolder = guiMenus.time;

        this.useTimeZone = true;

        this.dateTime = {
            // year: 2022,
            // month: 1,
            // day: 15,
            // hour: 12,
            // minute: 30,
            // second: 0,
            // millisecond: 0,
        }

        let startTime = Sit.startTime;
        // A start time that no one chose is a placeholder (see isDefaultTime): none at all,
        // "current", or the one the sitch names as its placeholder (the custom sitch's fixed
        // default, Sit.placeholderStartTime).
        const placeholderTime = startTime === undefined || startTime === "current"
            || (Sit.placeholderStartTime !== undefined
                && new Date(startTime).getTime() === new Date(Sit.placeholderStartTime).getTime());
        //use the current time if the start time is not set
        // of if the start time is "current" (e.g. SitStarlink.js)
        if (startTime === undefined || startTime === "current") {
            // if the start time is not set, then we use the current time
            this.dateStart = new Date();
            this.originalPopulatedStartTime = new Date();
            startTime = this.dateStart.toISOString();
        }

        this.populateStartTimeFromUTCString(startTime);
        this.dateNow = startToNowDateTime(this.dateStart);
        // Every later time set bumps timeSetSerial, so the placeholder is still the time
        // while the serial has this value.
        this.placeholderTimeSerial = placeholderTime ? this.timeSetSerial : null;


        this.liveMode = (Sit.startLive === true);
        Sit.startLive = false; // only start in live mode once, we can't serialize live mode,  as it only applies to the local user, Saving a sitch with live mode will save at that time.

        this.dateTimeFolder.add( this, "liveMode").name(t("dateTime.liveMode.label")).listen().onChange(v=>{
            if (this.liveMode === true) {
                par.paused = true;
            }
            setRenderOne(true);
        })
            .tooltip(t("dateTime.liveMode.tooltip"))


        // var for the menu to sync the time to the start time or the now time or a track
        // not currently used, but the UI needs the variable.
        this.syncMethod = null;
        this.addSyncSwitch();

        // test the start2now and now2start functions, ensure they go back and forth with no changes
        for (var i = 0; i < 100000; i++) {
            const start = this.dateNow.valueOf() + i;
            const now = startToNowMS(start);
            const start2 = nowToStartMS(now);
            assert(start === start2, "start2now now2start error at i = "+i+" start = "+start+" now = "+now+" start2 = "+start2);
        }


        this.dateTimeFolder.add(Sit, "startTime").listen().disable()
            .tooltip(t("dateTime.startTime.tooltip"))
        this.dateTimeFolder.add(Sit, "nowTime").listen().disable()
            .tooltip(t("dateTime.currentTime.tooltip"))

        let fiveYearsFromNow = new Date();
        fiveYearsFromNow.setFullYear(fiveYearsFromNow.getFullYear() + 5);

      // The UI will update the dateNow member, and then we will update the dateStart member
        // DEFAULT_MIN_YEAR, not a literal: adjustYearRange() lowers this floor to
        // EPHEMERIS_MIN_YEAR whenever the date needs it. allowInputExpandMin lets a
        // year TYPED into the box push the floor down too - without it lil-gui's
        // _clamp() silently snaps "1897" to the current minimum, which is what made
        // historic dates unreachable from this menu.
        const guiYear = this.dateTimeFolder.add(this.dateTime, "year", DEFAULT_MIN_YEAR, fiveYearsFromNow.getFullYear(), 1).allowInputExpandMin(true, EPHEMERIS_MIN_YEAR).listen().onChange(v => this.updateDateTime(v)).name(t("dateTime.year.label")).tooltip(t("dateTime.year.tooltip"))
        const guiMonth = this.dateTimeFolder.add(this.dateTime, "month", 1, 12, 1).listen().onChange(v => this.updateDateTime(v)).wrap(guiYear).name(t("dateTime.month.label")).tooltip(t("dateTime.month.tooltip"))
        this.guiDay = this.dateTimeFolder.add(this.dateTime, "day", 1, 31, 1).listen().onChange(v => this.updateDateTime(v)).wrap(guiMonth).name(t("dateTime.day.label")).tooltip(t("dateTime.day.tooltip"))
        const guiHour =  this.dateTimeFolder.add(this.dateTime, "hour", 0, 23, 1).listen().onChange(v => this.updateDateTime(v)).wrap(this.guiDay).name(t("dateTime.hour.label")).tooltip(t("dateTime.hour.tooltip"))
        const guiMinute = this.dateTimeFolder.add(this.dateTime, "minute", 0, 59, 1).listen().onChange(v => this.updateDateTime(v)).wrap(guiHour).name(t("dateTime.minute.label")).tooltip(t("dateTime.minute.tooltip"))
        const guiSecond = this.dateTimeFolder.add(this.dateTime, "second", 0, 59, 1).listen().onChange(v => this.updateDateTime(v)).wrap(guiMinute).name(t("dateTime.second.label")).tooltip(t("dateTime.second.tooltip"))
        const guiMillisecond = this.dateTimeFolder.add(this.dateTime, "millisecond", 0, 999, 1).listen().onChange(v => this.updateDateTime(v)).wrap(guiSecond).name(t("dateTime.millisecond.label")).tooltip(t("dateTime.millisecond.tooltip"))

        for (const control of [guiYear, guiMonth, this.guiDay, guiHour, guiMinute, guiSecond, guiMillisecond]) {
            bindControllerUndo(control, () => this.dateStart.getTime(),
                ms => this.editTime(new Date(ms), "start", false));
        }

        // A one-line advisory under the sliders, for dates where something in the
        // simulation is no longer trustworthy. Read-only text, same pattern as the
        // startTime/nowTime rows above; hidden entirely whenever the date is
        // somewhere everything works, so ordinary use never sees it.
        this.dateRangeNote = "";
        this.guiDateRangeNote = this.dateTimeFolder.add(this, "dateRangeNote")
            .name(t("dateTime.rangeNote.label")).listen().disable()
            .tooltip(t("dateTime.rangeNote.tooltip"))
        this.guiDateRangeNote.hide();

        // Double-clicking a slider's label resets it to that controller's
        // _defaultValue (see lil-gui-slider-settings.js). These controllers are
        // built BEFORE the dateTime fields are populated, so the reset value was
        // captured as `undefined` → double-click set the field to NaN. Give each
        // a sensible canonical baseline: <current year>-01-01 00:00:00.000. This
        // baseline is superseded by establishDateTimeDefaults() whenever the date
        // is authoritatively established (sitch load/save, EXIF, chatbot).
        this.guiYear = guiYear;
        this.guiMonth = guiMonth;
        this.guiHour = guiHour;
        this.guiMinute = guiMinute;
        this.guiSecond = guiSecond;
        this.guiMillisecond = guiMillisecond;
        guiYear._defaultValue = new Date().getUTCFullYear();
        guiMonth._defaultValue = 1;
        this.guiDay._defaultValue = 1;
        guiHour._defaultValue = 0;
        guiMinute._defaultValue = 0;
        guiSecond._defaultValue = 0;
        guiMillisecond._defaultValue = 0;

        this.adjustGUIForTimezone();

        this.adjustDaysInMonth();
        // The constructor populated dateTime before the sliders existed (line ~144),
        // so a sitch whose startTime is already historic needs this now.
        this.adjustYearRange();

        // A sitch that names its own zone means it: the sighting happened where it
        // happened, whatever zone the person looking at it is sitting in. This used
        // to be looked up and then thrown away again by an unconditional
        // setTimeZoneNameFromOffset() below - which overwrites the NAME and the
        // OFFSET both - so Sit.timeZone had no effect at all. SitAriel asks for EET
        // (UTC+2) and rendered its clock in the viewer's zone: nine hours out from a
        // California browser. A saved sitch was never affected, because
        // modDeserialize restores its serialized timeZoneName afterwards.
        this.timeZoneName = "PDT UTC-7";
        let sitTimeZoneApplied = false;
        if (Sit.timeZone !== undefined) {
            const tz = timeZoneKeyFromSitTimeZone(Sit.timeZone);
            if (tz !== undefined) {
                this.timeZoneName = tz;
                this.timeZoneOffset = timeZoneOffsets[tz];
                sitTimeZoneApplied = true;
            }
            if (!sitTimeZoneApplied) {
                console.warn("CNodeDateTime - Sit.timeZone '" + Sit.timeZone
                    + "' matches no entry in timeZoneOffsets; falling back to the browser zone");
            }
        }

        // Nothing asked for a particular zone, so use the viewer's own - but read
        // the offset off the SIMULATION date, not today's. getTimezoneOffset() is
        // date-aware and carries the whole IANA history, so a Chicago browser gets
        // UTC-6 for April 1897 and UTC-5 for April 1918: US daylight saving only
        // began on 31 March 1918. Reading it from new Date() picked today's rule and
        // put a historic sitch an hour out. dateNow is already set (see above).
        // This is only the right zone when the viewer happens to be where the sighting
        // was. The zone of the place (setTimeZoneFromLocation) is NOT applied here: a new
        // custom sitch sits at a default origin until a real location is set, so a
        // lookup now would give every user that origin's zone. It is applied on a real
        // location event instead: a dropped photo or video with a GPS position, a track that
        // sets the time of a new sitch (TrackManager setTimeZoneFromTrackStart), or the
        // "Set Time Zone from Camera Location" menu item. Historic sitches should name their
        // zone with Sit.timeZone.
        if (!sitTimeZoneApplied) {
            const offset = this.dateNow.getTimezoneOffset() / -60; // minutes -> hours, sign flipped
            this.setTimeZoneNameFromOffset(offset);
        }


        // add the time zon flag
        const useZoneControl = this.dateTimeFolder.add( this, "useTimeZone").name(t("dateTime.useTimeZone.label")).listen().onChange(v=>{
            this.adjustGUIForTimezone();
            this.populate(true);
            forceUpdateUIText();
            setRenderOne(true);
        })
        .tooltip(t("dateTime.useTimeZone.tooltip"));


        const zoneControl = this.dateTimeFolder.add(this, "timeZoneName", timeZoneKeys).name(t("dateTime.timeZone.label")).listen().onChange(
            v => {
                console.log("Timezone "+v)
                this._bumpTimeZoneSerial(); // a zone picked by hand wins over a lookup still loading
                this.populate(true);
                forceUpdateUIText();
                setRenderOne(true);
            }
        )
            .tooltip(t("dateTime.timeZone.tooltip"));
        for (const control of [zoneControl, useZoneControl]) {
            bindControllerUndo(control, () => this.zoneState(), value => this.restoreZone(value));
        }

        this.dateTimeFolder.add(this, "setTimeZoneFromCameraLocation")
            .name(t("dateTime.setTimeZoneFromCameraLocation.label"))
            .tooltip(t("dateTime.setTimeZoneFromCameraLocation.tooltip"));
        addShowTimeZonesControl(this.dateTimeFolder);   // Show Time Zones (TimeZoneBorders.js)

        this.oldSimSpeed = Sit.simSpeed;

        const speedControl = this.dateTimeFolder.add(Sit, 'simSpeed', 0.01, 1200, 0.01).name(t("dateTime.simSpeed.label")).listen().onChange(
            v => {
                // if the simSpeed changes, we need to update the start time
                // but we want the nowTime to remain the same, so we need to calculate
                // the new start time relative to that with the new simSpeed
                this.setNowDateTime(this.dateNow); // this will update the dateStart member
                this.recalculateCascade();
                // simSpeed is a hidden GLOBAL input: baked nodes (sequential
                // traverses, the jet track, per-frame wind displacement, fit
                // datasets) read Sit.simSpeed directly with no graph edge to
                // this node, so the cascade above misses them. Rebake the
                // graph and refresh the windowed live fits explicitly, or the
                // scene renders a mix of old- and new-timescale tracks.
                NodeMan.recalculateAllRootFirst();
                EventManager.dispatchEvent("abFrameChanged");
                setRenderOne(true);
            }
        )
            .tooltip(t("dateTime.simSpeed.tooltip"));
        bindControllerUndo(speedControl, () => [Sit.simSpeed, this.dateStart.getTime(), par.playbackSpeed], ([speed, start, rate]) => {
            Sit.simSpeed = speed;
            par.playbackSpeed = rate;
            this.setStartDateTime(new Date(start));
            NodeMan.recalculateAllRootFirst();
            EventManager.dispatchEvent("abFrameChanged");
        });


        /// these are duplicate of the "Sync Time to" menu
        // this.dateTimeFolder.add(this, "resetStartTime").name("Reset Start Time");
        // this.dateTimeFolder.add(this, "resetNowTimeToCurrent").name("Sync to Current Time");

        this.addedSyncToTrack = false;

        if (Sit.showDateTime) {
            this.dateTimeFolder.open();
        } else {
            this.dateTimeFolder.close();
        }

        this.guiSitchFrames = this.dateTimeFolder.add(Sit, "frames",1,2000,1).name(t("dateTime.sitchFrames.label")).listen().elastic()
            .onChange((v) => {
                const newFrames = Math.floor(Sit.frames);
                // Live-follow (matches changedFrames on release): if the Out frame was at
                // the last frame, keep it at the last frame as the sitch grows, so dragging
                // Sitch Frames up carries the Out marker with it. Update lastFrames here so
                // successive onChange ticks keep it glued through the whole drag.
                if (Sit.bFrame === this.lastFrames - 1) {
                    Sit.bFrame = newFrames - 1;
                }
                this.lastFrames = newFrames;
                this.guiAFrame?.max(newFrames - 1);
                this.guiBFrame?.max(newFrames - 1);
                updateFrameSlider();
                this.sitchDuration = this.framesToDuration(Sit.frames);
            })
            .onFinishChange((v) => {
                this.changedFrames();
            })
            .tooltip(t("dateTime.sitchFrames.tooltip"))

        this.sitchDuration = this.framesToDuration(Sit.frames);
        this.guiSitchDuration = this.dateTimeFolder.add(this, "sitchDuration").name(t("dateTime.sitchDuration.label")).listen().onFinishChange((v) => {
            const frames = this.durationToFrames(v);
            if (frames !== null && frames !== Sit.frames) {
                Sit.frames = frames;
                if (Sit.frames > this.guiSitchFrames._max) {
                    this.guiSitchFrames._elasticMax = Math.max(this.guiSitchFrames._elasticMax, Sit.frames);
                    while (Sit.frames > this.guiSitchFrames._max && this.guiSitchFrames._max < this.guiSitchFrames._elasticMax) {
                        this.guiSitchFrames._max = Math.min(this.guiSitchFrames._max * 2, this.guiSitchFrames._elasticMax);
                    }
                    this.guiSitchFrames.updateElasticStep();
                }
                this.changedFrames();
            }
        })
            .tooltip(t("dateTime.sitchDuration.tooltip"))

        this.guiAFrame = this.dateTimeFolder.add(Sit, "aFrame",1,Sit.frames,1).name(t("dateTime.aFrame.label")).listen().onChange((v) => {

            if (Sit.aFrame > Sit.bFrame) Sit.bFrame = Sit.aFrame
            updateFrameSlider();
            NodeMan.recalculateAllRootFirst(); // really just need to redraw things..

        }).onFinishChange(() => {
            EventManager.dispatchEvent("abFrameChanged");
        })
            .tooltip(t("dateTime.aFrame.tooltip"))

        if (Sit.bFrame === undefined) {
            Sit.bFrame = Sit.frames-1
        }

        this.guiBFrame = this.dateTimeFolder.add(Sit, "bFrame",1,Sit.frames,1).name(t("dateTime.bFrame.label")).listen().onChange((v) => {
            if (Sit.bFrame < Sit.aFrame) Sit.aFrame = Sit.bFrame
            updateFrameSlider();
            NodeMan.recalculateAllRootFirst();


        }).onFinishChange(() => {
            EventManager.dispatchEvent("abFrameChanged");
        })
            .tooltip(t("dateTime.bFrame.tooltip"))

        for (const control of [this.guiAFrame, this.guiBFrame]) {
            bindControllerUndo(control, () => [Sit.aFrame, Sit.bFrame], ([a, b]) => {
                Sit.aFrame = a;
                Sit.bFrame = b;
                updateFrameSlider();
                NodeMan.recalculateAllRootFirst();
                EventManager.dispatchEvent("abFrameChanged");
            });
        }

        this.dateTimeFolder.add(par, "pingPong").name(t("dateTime.pingPong.label")).listen().onChange(() => {
            setRenderOne(true);
        })
            .tooltip(t("dateTime.pingPong.tooltip"))


        const fpsControl = this.dateTimeFolder.add(Sit, "fps",1,120,0.01).name(t("dateTime.videoFps.label")).listen().onChange((v) => {
            // A hand-set rate survives save/reload and later video loads (see setSitFpsFromVideo).
            // onChange, not onFinishChange: setValue() from the API or setMenuValue fires only this.
            Sit.fpsOverride = v;
        }).onFinishChange((v) => {
            this.changedFrames()
        })
            .tooltip(t("dateTime.videoFps.tooltip"))

        // Timing Analysis button — generates a detailed report of video PTS,
        // KLV intervals, gaps, drift, and GPS-velocity consistency. Only
        // useful when there's a MISB data node in the sitch; the handler
        // looks one up at click time so the button appears regardless and
        // shows a helpful message if no MISB is present.
        this._runTimingAnalysis = () => this._timingAnalysisAction();
        this.dateTimeFolder.add(this, "_runTimingAnalysis").name("Timing Analysis...")
            .tooltip(t("dateTime.timingAnalysis.tooltip"));

        this.update(0);

        for (const control of [fpsControl, this.guiSitchDuration, this.guiSitchFrames]) {
            bindControllerUndo(control, () => ({
                frames: Sit.frames, fps: Sit.fps, fpsOverride: Sit.fpsOverride, aFrame: Sit.aFrame, bFrame: Sit.bFrame,
            }), state => {
                Object.assign(Sit, state);
                this.lastFrames = state.frames;
                this.changedFrames();
                EventManager.dispatchEvent("abFrameChanged");
            });
        }

        this.lastFrames = Sit.frames;

        this.buildTimeEditor();
    }

    buildTimeEditor() {
        this.dateTimeFolder.domElement.classList.add("sitrec-time-menu");
        const host = document.createElement("div");
        host.className = "time-menu-editor";
        this.dateTimeFolder.$children.prepend(host);
        this.timeEditorHost = host;
        this.timeEditor = this.createTimeEditor(host);
        // Only move the DOM. Preserve controller parents and API/menu paths,
        // listener updates, reset defaults and existing saved menu bindings.
        this.timeEditorDetails = [t("timeEditor.sections.sliders"), t("timeEditor.sections.timeline")].map(title => {
            const details = document.createElement("details");
            details.className = "time-menu-details";
            const summary = document.createElement("summary");
            summary.textContent = title;
            details.append(summary);
            this.dateTimeFolder.$children.append(details);
            return details;
        });
        this.groupTimeEditorControls();
        // Keep historic-date advisories immediately below the editor.
        host.after(this.guiDateRangeNote.domElement);
    }

    groupTimeEditorControls() {
        if (!this.timeEditorDetails) return;
        const classic = new Set(["startTime", "nowTime", "year", "month", "day", "hour", "minute", "second", "millisecond", "useTimeZone", "timeZoneName"]);
        for (const controller of this.dateTimeFolder.controllers) {
            if (controller === this.guiDateRangeNote) continue;
            this.timeEditorDetails[classic.has(controller.property) ? 0 : 1].append(controller.domElement);
        }
    }

    pauseTimeEditing() {
        this.liveMode = false;
        par.paused = true;
        setRenderOne(true);
    }

    editTime(date, target = "now", begin = true) {
        if (!Number.isFinite(date?.getTime()) || !["now", "start"].includes(target)) return false;
        const current = target === "start" ? this.dateStart : this.frameToDate(par.frame);
        if (current.getTime() === date.getTime()) return true;
        if (begin) {
            if (this.timeEditExpected !== this.dateStart.getTime()) this.timeEditHistory = [];
            (this.timeEditHistory ??= []).push(this.dateStart.getTime());
            if (this.timeEditHistory.length > 30) this.timeEditHistory.shift();
        }
        this.pauseTimeEditing();
        if (target === "start") this.setStartDateTime(date);
        else this.setNowDateTime(date);
        this.timeEditExpected = this.dateStart.getTime();
        this.recalculateCascade();
        setSitchEstablished(true);
        markSitchDirty();
        setRenderOne(true);
        return true;
    }

    canUndoTimeEdit() {
        return !!this.timeEditHistory?.length && this.timeEditExpected === this.dateStart.getTime();
    }

    undoTimeEdit() {
        if (!this.canUndoTimeEdit()) return;
        this.editTime(new Date(this.timeEditHistory.pop()), "start", false);
    }

    captureTimeEdit() {
        return {start: this.dateStart.getTime(), history: this.canUndoTimeEdit() ? [...this.timeEditHistory] : []};
    }

    recordTimeEdit(before) {
        if (!before) return;
        const after = this.captureTimeEdit();
        if (after.start === before.start) {
            this.timeEditHistory = before.history;
            return;
        }
        const restore = state => {
            this.editTime(new Date(state.start), "start", false);
            this.timeEditHistory = [...state.history];
            this.timeEditExpected = state.start;
        };
        undoManager.add({description: "Edit sitch time", timeEditor: this, start: after.start,
            undo: () => restore(before), redo: () => restore(after)});
    }

    createTimeEditor(container) {
        const control = (object, property) => this.dateTimeFolder.controllers.find(c => c.object === object && c.property === property);
        let gestureStart;
        return new TimeEditor(container, {
            zones: timeZoneKeys,
            read: () => ({
                now: this.frameToDate(par.frame), start: this.dateStart, frame: par.frame,
                useZone: this.useTimeZone, zone: this.timeZoneName,
                offset: this.useTimeZone ? this.getTimeZoneOffset() : 0,
                live: this.liveMode, paused: par.paused, speed: Sit.simSpeed ?? 1,
                playbackSpeed: par.playbackSpeed ?? 1, canUndo: this.canUndoTimeEdit(),
            }),
            pause: () => this.pauseTimeEditing(),
            location: () => this.getTimeLocation(),
            previewTime: (source, preview) => NodeMan.get("FrameSlider", false)?.setTimeEditPreview(source, preview),
            beginGesture: () => { gestureStart ??= this.captureTimeEdit(); },
            endGesture: () => {
                this.recordTimeEdit(gestureStart);
                gestureStart = undefined;
            },
            edit: (date, target, begin) => {
                const before = gestureStart ? null : this.captureTimeEdit();
                this.editTime(date, target, begin);
                this.recordTimeEdit(before);
            },
            undo: () => {
                const last = undoManager.undoStack.at(-1);
                if (last?.timeEditor === this && last.start === this.dateStart.getTime()) undoManager.undo();
                else {
                    const before = this.captureTimeEdit();
                    this.undoTimeEdit();
                    this.recordTimeEdit(before);
                }
            },
            zone: value => {
                const before = this.zoneState();
                if (value !== "__utc__") control(this, "timeZoneName").setValue(value);
                control(this, "useTimeZone").setValue(value !== "__utc__");
                undoManager.recordState("Set time zone", before, this.zoneState(), state => this.restoreZone(state));
            },
            cameraZone: () => {
                this.setTimeZoneFromCameraLocation(true);
            },
            speed: value => {
                const speed = control(Sit, "simSpeed");
                beginControllerEdit(speed);
                speed.setValue(value);
                par.playbackSpeed = 1;
                finishControllerEdit(speed);
            },
            play: () => {
                if (this.liveMode) this.pauseTimeEditing();
                else { par.paused = !par.paused; par.direction = 1; setRenderOne(true); }
            },
            live: () => {
                if (this.liveMode) this.pauseTimeEditing();
                else {
                    control(this, "liveMode").setValue(true);
                    this.setNowDateTime(new Date(), true);
                    this.recalculateCascade();
                    setRenderOne(true);
                }
            },
        });
    }

    dispose() {
        this.timeEditor?.dispose();
        this.timeEditorHost?.remove();
        this.dateTimeFolder?.domElement.classList.remove("sitrec-time-menu");
        for (const details of this.timeEditorDetails ?? []) details.remove();
        super.dispose();
    }

    adjustGUIForTimezone() {
        // change the color year, month, day, hour, minute, second and millisecond
        // labels to pink if the time zone is being used

        let color = "white";
        if (this.useTimeZone) {
            color = "pink";
        }
        this.dateTimeFolder.controllers.forEach(controller => {
            if (['useTimeZone', 'year', 'month', 'day', 'hour', 'minute', 'second', 'millisecond'].includes(controller.property)) {
                controller.setLabelColor(color);
            }
        });

    }


    adjustDaysInMonth() {
        if (this.guiDay === undefined) return;
        let days = 31;
        if (this.dateTime.month === 2) {
            days = 28;
            // The full Gregorian rule, not just year % 4. Century years are common
            // years unless divisible by 400, so 1900 has 28 days and 2000 has 29.
            // A bare % 4 offered 29 February 1900 - inside the range historic
            // sitches use - and Date.UTC() then rolled it silently to 1 March.
            const year = this.dateTime.year;
            if (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) {
                days = 29;
            }
        } else if ([4, 6, 9, 11].includes(this.dateTime.month)) {
            days = 30;
        }
        this.guiDay.max(days);
    }

    // Move the Year slider's floor to suit the date being shown, and refresh the
    // advisory row. Called from populate(), so every authoritative date change -
    // sitch load, EXIF, the API, the Go To box, a slider edit - goes through it.
    //
    // Only _min moves. lil-gui captures _originalMin on the FIRST min() call (the
    // controller's constructor), so the right-click slider-settings "Reset" still
    // restores DEFAULT_MIN_YEAR, and _onUpdateMinMax() is a no-op once the slider
    // exists, so changing the floor never clamps the value that is already set.
    adjustYearRange() {
        if (this.guiYear === undefined) return;
        const year = this.dateTime.year;
        const wanted = year < DEFAULT_MIN_YEAR ? EPHEMERIS_MIN_YEAR : DEFAULT_MIN_YEAR;
        if (this.guiYear._min !== wanted) {
            this.guiYear.min(wanted);
        }
        this.updateDateRangeNote();
    }

    // What, if anything, to warn about at the current date. Ordered worst-first:
    // a bad ephemeris matters more than an empty satellite layer.
    updateDateRangeNote() {
        if (this.guiDateRangeNote === undefined) return;
        const year = this.dateTime.year;
        let note = "";
        if (year < EPHEMERIS_MIN_YEAR || year > EPHEMERIS_MAX_YEAR) {
            note = t("dateTime.rangeNote.outsideEphemeris");
        } else if (year < FIRST_SATELLITE_YEAR) {
            note = t("dateTime.rangeNote.preSatellite");
        }
        this.dateRangeNote = note;
        this.guiDateRangeNote.show(note !== "");
    }

    framesToDuration(frames) {
        const totalSeconds = frames / Sit.fps;
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        const wholeSeconds = Math.floor(seconds);
        const milliseconds = Math.round((seconds - wholeSeconds) * 1000);
        return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${wholeSeconds.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}`;
    }

    durationToFrames(durationStr) {
        let hours = 0, minutes = 0, seconds = 0, milliseconds = 0;
        
        const fullMatch = durationStr.match(/^(\d+):(\d+):(\d+)(?:\.(\d+))?$/);
        if (fullMatch) {
            hours = parseInt(fullMatch[1], 10);
            minutes = parseInt(fullMatch[2], 10);
            seconds = parseInt(fullMatch[3], 10);
            milliseconds = fullMatch[4] ? parseInt(fullMatch[4].padEnd(3, '0').substring(0, 3), 10) : 0;
        } else {
            const mmssMatch = durationStr.match(/^(\d+):(\d+)(?:\.(\d+))?$/);
            if (mmssMatch) {
                minutes = parseInt(mmssMatch[1], 10);
                seconds = parseInt(mmssMatch[2], 10);
                milliseconds = mmssMatch[3] ? parseInt(mmssMatch[3].padEnd(3, '0').substring(0, 3), 10) : 0;
            } else {
                const ssMatch = durationStr.match(/^(\d+)(?:\.(\d+))?$/);
                if (ssMatch) {
                    seconds = parseInt(ssMatch[1], 10);
                    milliseconds = ssMatch[2] ? parseInt(ssMatch[2].padEnd(3, '0').substring(0, 3), 10) : 0;
                } else {
                    return null;
                }
            }
        }
        
        const totalSeconds = hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
        return Math.round(totalSeconds * Sit.fps);
    }

    // The MISB stream that the platform track (the camera track) uses, or null when
    // the camera is on something else.
    _platformStreamNode(misbNodes) {
        const choice = NodeMan.get("cameraTrackSwitch", false)?.choice;
        let dataNode = null;
        TrackManager.iterate((id, trackOb) => {
            if (trackOb.menuText === choice) dataNode = trackOb.trackDataNode;
        });
        return streamOfDataNode(dataNode, misbNodes);
    }

    // Click handler for the "Timing Analysis..." button. Walks NodeMan to
    // find a CNodeMISBDataTrack, asks it to generate the report, and shows
    // it in a modal with Copy/Download buttons.
    _timingAnalysisAction() {
        // Collect every MISB data node so multi-stream KLV (e.g. async + sync
        // PES variants on different PIDs) shows up in the report.
        const misbNodes = [];
        NodeMan.iterate((k, n) => {
            if (n.constructor && n.constructor.name === "CNodeMISBDataTrack") {
                misbNodes.push(n);
            }
        });
        if (misbNodes.length === 0) {
            showTimingAnalysis(
                "No MISB data node loaded in this sitch.\n\n" +
                "The Timing Analysis report requires a MISB/KLV data source.\n" +
                "Load a .ts, .klv or MISB CSV file first."
            );
            return;
        }

        // Three parts: STREAMS (what each KLV stream is), TRACKS (which stream
        // each track uses) and the ANALYSIS of the stream that matters most: the
        // one the platform track uses. Failing that, the first stream with PES
        // PTS. A derived track is never the analyzed stream, because it is a part
        // of a real stream, unless a sitch has only derived tracks.
        const realNodes = misbNodes.filter(n => n.misb && !n.misb.derivedTrack);
        const listedNodes = realNodes.length > 0 ? realNodes : misbNodes;
        const {node: misbNode, reason: analyzedReason} = chooseAnalyzedStream(listedNodes, this._platformStreamNode(misbNodes));

        // We replace node ids (which often carry tail numbers like CG2314 /
        // N97826) with names from the container's ids: "KLV #0:3 [0x1002],
        // sync" (see klvStreamLabels). The report is NOT anonymous: the table
        // prints tag values such as the tail number and mission id. The name
        // and size of the loaded file are at the start.
        // The dialog's "Show Filename and Names" checkbox adds or removes the
        // file line and the names in the table, in the text, the copy and the
        // download.
        const fileLines = renderSourceFiles(misbNodes.map(n => n.misb));
        const streamLabels = klvStreamLabels(misbNodes.map(n => n.misb));

        // ── Streams ──────────────────────────────────────────────────
        // Derived tracks (Center, Target, Truth) are left out: their rows hold
        // only time and position. Both versions of the table use one timing
        // result, so that the checkbox cannot change a number.
        const videoData = NodeMan.get("video", false)?.videoData;
        const videoPTSus = videoData?.source?.framePTSus || videoData?.framePTSus;
        const realStreams = misbNodes
            .map((n, si) => ({node: n, misb: n.misb, label: streamLabels[si]}))
            .filter(stream => stream.misb && listedNodes.includes(stream.node));
        const measuredStreams = realStreams.map(stream => streamTiming(stream.node, videoPTSus));
        const onSitchClock = streamsOnSitchClock(measuredStreams.map(measured => measured.firstTimeMs), this.getStartTimeValue());
        const timing = measuredStreams.map((measured, si) => ({
            ...measured,
            analyzed: realStreams[si].node === misbNode ? analyzedReason : null,
            onSitchClock: onSitchClock[si],
        }));
        const derivedCount = misbNodes.length - realStreams.length;
        const streamsText = (hideNames) => {
            const lines = renderStreams(realStreams.map(s => s.misb), realStreams.map(s => s.label),
                {hideNames, timing, derivedCount});
            return lines.length > 0 ? lines.join("\n") + "\n\n" : "";
        };
        const fileText = fileLines.length > 0 ? fileLines.join("\n") + "\n\n" : "";

        // ── Tracks ───────────────────────────────────────────────────
        // For each derived MISB track (CNodeTrackFromMISB and subclasses), the
        // stream it uses and how it pairs to the video. This answers "is the
        // displayed track on this KLV stream or that one?" for multi-PID files.
        // Detected by the .pairingInfo stamp that CNodeTrackFromMISB.recalculate()
        // leaves behind (so subclasses like CNodeLazyMISBFlightTrack are included
        // without an instanceof import). Then the name of each track and how
        // Sitrec made it. A name can hold a tail number or the user's own text,
        // so this section is in the header and obeys the checkbox.
        const misbTracks = [];
        NodeMan.iterate((k, n) => {
            if (n.pairingInfo && n.pairingInfo.misbNode) misbTracks.push(n);
        });
        let tracksText = () => "";
        if (misbTracks.length > 0) {
            const groups = new Map();
            for (const n of misbTracks) {
                const info = n.pairingInfo;
                const si = misbNodes.indexOf(info.misbNode); // -1 if unlisted
                const key = si + "|" + info.mode;
                if (!groups.has(key)) {
                    groups.set(key, {si, label: si >= 0 ? streamLabels[si] : "an unlisted stream",
                        mode: info.mode, hasRecordPTS: info.klvHasRecordPTS, count: 0});
                }
                groups.get(key).count++;
            }
            const ordered = [...groups.values()].sort((a, b) => (a.si - b.si) || a.mode.localeCompare(b.mode));
            const {hasRealVideoPTS, wrapped} = misbTracks[0].pairingInfo;
            // One entry per MISB data node that a track uses, in stream order.
            const names = [];
            misbNodes.forEach((n, si) => {
                let trackOb = null;
                TrackManager.iterate((id, ob) => { if (!trackOb && ob.trackDataNode === n) trackOb = ob; });
                if (trackOb) {
                    names.push({label: streamLabels[si], name: trackOb.displayName ?? trackOb.menuText,
                        parts: trackOb.streamNameParts ?? null});
                }
            });
            tracksText = (hideNames) => renderTracks(ordered, {realPTS: hasRealVideoPTS, wrapped},
                {names, hideNames}).join("\n") + "\n\n";
        }
        const fileHeader = fileText + streamsText(false) + tracksText(false);
        const plainHeader = streamsText(true) + tracksText(true);

        // ── Analysis ─────────────────────────────────────────────────
        const prelude = `ANALYSIS OF ${streamLabels[misbNodes.indexOf(misbNode)]} (${analyzedReason})\n\n`;

        const report = prelude + misbNode.generateTimingAnalysis();
        // Generic download filename — never include sitch name (may
        // contain platform / mission text the user wrote).
        showTimingAnalysis(report, "sitrec-timing-analysis.txt", undefined, {fileHeader, plainHeader});
    }

    changedFrames() {
        Sit.frames = Math.round(Sit.frames);
        par.frames = Sit.frames;
        updateGUIFrames();
        updateFrameSlider();

        this.sitchDuration = this.framesToDuration(Sit.frames);

        // new maximum values for the aFrame and bFrame sliders
        this.guiAFrame.max(Sit.frames-1);
        this.guiBFrame.max(Sit.frames-1);

        // clamp the bFrame to the new Sit.frames if it was there before
        // so draggin up the Sit.frames will also drag up the bFrame
        if (Sit.bFrame === this.lastFrames - 1) {
            Sit.bFrame = Sit.frames - 1;
        } else {
            // we've adjusted bFrame, so use the smaller of the two
            Sit.bFrame = Math.min(Sit.bFrame, Sit.frames - 1);
        }

        // if aFrame is greater than bFrame, then set it to zero
        if (Sit.aFrame > Sit.bFrame) Sit.aFrame = 0;

        this.lastFrames = Sit.frames;

        NodeMan.updateSitFramesChanged();


    }

    modSerialize() {
        // Saving a sitch establishes the saved date as the slider reset target,
        // so after a save a double-click reverts to what was saved (not a date the
        // user may have dragged to before saving). Capturing the current displayed
        // values here is harmless for any non-save serialization too.
        this.establishDateTimeDefaults();
        return {
            ...super.modSerialize(),
            startDateTime: this.getStartTimeString(),
            timeZoneName: this.timeZoneName,
            simSpeed: Sit.simSpeed,
            useTimeZone: this.useTimeZone,
        }
    }

    modDeserialize(v) {
        // for historical, useTimeZone is false by default
        this.useTimeZone =(v.useTimeZone !== undefined) ? v.useTimeZone : false;

        super.modDeserialize(v);
        this.populateStartTimeFromUTCString(v.startDateTime);
        this._bumpTimeZoneSerial(); // the saved zone wins over a lookup still loading
        this.timeZoneName = v.timeZoneName;
        // A name that is not in the list ("UTC+8.00") holds its offset only in
        // timeZoneOffset, which is not saved, so read it back from the name. A local
        // mean time offset was rounded to 0.01 h (36 s) when the name was made.
        const savedOffset = offsetFromTimeZoneName(v.timeZoneName);
        if (savedOffset !== undefined) {
            this.timeZoneOffset = savedOffset;
        }


        Sit.simSpeed = v.simSpeed;
        this.populate();
        this.update(0);
    }


    get date() {
        assert(0, "CNodeDateTime - date is deprecated")
    }

    getTimeZoneName() {
        return this.timeZoneName;
    }

    getTimeZoneOffset() {
        if (this.timeZoneName !== undefined && timeZoneOffsets.hasOwnProperty(this.timeZoneName)) {
            return timeZoneOffsets[this.timeZoneName];
        }
        // A name made from an offset ("UTC+8.00", see genericTimeZoneName) is not in the
        // list; its exact offset is in timeZoneOffset. Anything else is unexpected.
        if (offsetFromTimeZoneName(this.timeZoneName) === undefined) {
            console.warn("CNodeDateTime - getTimeZoneOffset called with unknown time zone name: " + this.timeZoneName);
        }
        return this.timeZoneOffset;
    }

    // Every change of zone takes a new number. An async lookup takes one when it starts
    // (startTimeZoneLookup) and applies its zone only if no other number was taken since
    // (isTimeZoneLookupCurrent). So a newer lookup, or a zone set any other way - by hand,
    // by a saved sitch, by a date with an offset - wins over a lookup that ends later.
    _bumpTimeZoneSerial() {
        this.timeZoneSerial = (this.timeZoneSerial ?? 0) + 1;
        return this.timeZoneSerial;
    }

    startTimeZoneLookup() {
        return this._bumpTimeZoneSerial();
    }

    isTimeZoneLookupCurrent(ticket) {
        return ticket === this.timeZoneSerial;
    }

    // Show times in an IANA zone ("Europe/Berlin"), using the specified date's
    // daylight saving rule. Go To can supply its destination date before applying
    // the new clock time; other callers default to the sitch start date.
    setTimeZoneFromZone(zone, date = this.dateStart) {
        const offset = utcOffsetHoursInZone(zone, date);
        if (offset === null) {
            console.warn(`CNodeDateTime - this browser has no rules for the time zone ${zone}`);
            return null;
        }
        this._bumpTimeZoneSerial();
        this.timeZoneOffset = offset;
        this.timeZoneName = timeZoneKeyForZone(zone, date, offset) ?? genericTimeZoneName(offset);
        this.populate(true);
        forceUpdateUIText();
        setRenderOne(true);
        return this.timeZoneName;
    }

    // Label text for an IANA zone at an instant, named as the Time Zone menu names it, on two
    // lines: "PDT\nUTC-7". A zone with no menu entry gets its offset alone ("UTC+8"). null when
    // the browser does not know the zone. Used by the Show Time Zones labels (TimeZoneBorders.js,
    // which reaches it through GlobalDateTimeNode to avoid an import cycle).
    timeZoneLabelText(zone, date) {
        const offset = utcOffsetHoursInZone(zone, date);
        if (offset === null) return null;
        const key = timeZoneKeyForZone(zone, date, offset);
        return key ? key.replace(" ", "\n") : formatUtcOffset(offset);
    }

    // Look up the zone at a position (degrees) and show times in it. The lookup table
    // loads on first use, so this is async. Returns the IANA zone, or null if nothing
    // was changed: no zone found, a different sitch loaded, or the zone was set some
    // other way while the lookup ran (see startTimeZoneLookup).
    async setTimeZoneFromLocation(latDeg, lonDeg, date) {
        const ticket = this.startTimeZoneLookup();
        const generation = Globals.loadGeneration;
        const zone = await lookupTimeZone(latDeg, lonDeg);
        if (!zone || generation !== Globals.loadGeneration || !this.isTimeZoneLookupCurrent(ticket)) return null;
        return this.setTimeZoneFromZone(zone, date) ? zone : null;
    }

    // Named times use the current map location, including the last Go To destination.
    getTimeLocation() {
        const terrain = NodeMan.get("terrainUI", false);
        if (Number.isFinite(terrain?.lat) && Number.isFinite(terrain?.lon)) return {lat: terrain.lat, lon: terrain.lon};
        const position = NodeMan.get("lookCamera", false)?.camera?.position;
        if (position && position.lengthSq() > 0) {
            const lla = ECEFToLLAVD_radii(position);
            return {lat: lla.x, lon: lla.y};
        }
        return {lat: Sit.lat, lon: Sit.lon};
    }

    // Menu item: the zone at the look camera, which is where the sighting was seen from.
    zoneState() {
        return [this.timeZoneName, this.timeZoneOffset, this.useTimeZone];
    }

    restoreZone(state) {
        this._bumpTimeZoneSerial();
        [this.timeZoneName, this.timeZoneOffset, this.useTimeZone] = state;
        this.adjustGUIForTimezone();
        this.populate(true);
        forceUpdateUIText();
    }

    setTimeZoneFromCameraLocation(enableZone = false) {
        const before = this.zoneState();
        const position = NodeMan.get("lookCamera", false)?.camera?.position;
        let lat = Sit.lat, lon = Sit.lon;
        if (position && position.lengthSq() > 0) {
            const lla = ECEFToLLAVD_radii(position);
            lat = lla.x;
            lon = lla.y;
        }
        return this.setTimeZoneFromLocation(lat, lon)
            .then(zone => {
                console.log(`Time zone at ${lat}, ${lon}: ${zone ?? "not found"} -> ${this.timeZoneName}`);
                if (!zone) return;
                if (enableZone === true) {
                    this.useTimeZone = true;
                    this.adjustGUIForTimezone();
                    this.populate(true);
                }
                undoManager.recordState("Set time zone from camera", before, this.zoneState(), state => this.restoreZone(state));
                // The zone is saved with the sitch, so this is a change to warn about on unload.
                markSitchDirty();
                // The menu shows only the new name, so also say it where the user can see it.
                showViewMessage(ViewMan.get("mainView", false) ?? ViewMan.get("lookView", false),
                    t("dateTime.setTimeZoneFromCameraLocation.message", {zone: `${this.timeZoneName} (${zone})`}));
            })
            .catch(error => console.warn("Set Time Zone from Camera Location failed:", error));
    }

    // add a select node that has the start time
    addSyncSwitch() {

        this.syncSwitch = this.dateTimeFolder.add(this, "syncMethod", ["-","Start Time", "Now Time"]).name(t("dateTime.syncTimeTo.label"))
            .onChange( v => {
                if (v === "-") {
                    // do nothing
                } else if (v === "Start Time") {
                    this.resetStartTime(); }
                else if (v === "Now Time") {
                    this.resetNowTimeToCurrent();
                } else {
                    // it the name of a track
                    console.log(v)
                    this.syncToTrack(v)
                }
                this.populate();
                setRenderOne(true)

                // reset it back to the default
                // so we can select the same thing again
                this.syncMethod = "-";
                this.syncSwitch.updateDisplay();


            }
        )
            .tooltip(t("dateTime.syncTimeTo.tooltip"));

        // "Sync Duration to" — tracks only (no Start/Now Time entries).
        // Selecting a track sets Sit.frames so the sitch duration matches
        // that track's data duration. Track options are populated by
        // addSyncToTrack (both new imports and deserialization route
        // through there) and pruned by removeSyncToTrack.
        this.syncDurationMethod = "-";
        this.syncDurationSwitch = this.dateTimeFolder.add(this, "syncDurationMethod", ["-"]).name(t("dateTime.syncDurationTo.label"))
            .onChange( v => {
                if (v !== "-") {
                    this.syncDurationToTrack(v);
                    setRenderOne(true);
                }

                // reset it back to the default
                // so we can select the same thing again
                this.syncDurationMethod = "-";
                this.syncDurationSwitch.updateDisplay();
            }
        )
            .tooltip(t("dateTime.syncDurationTo.tooltip"));
    }

    addSyncToTrack(timedTrack) {
        if (!this.addedSyncToTrack) {
          //  this.dateTimeFolder.add(this, "syncStartTimeTrack").name("Sync to "+timedTrack);

            removeOptionFromGUIMenu(this.syncSwitch, timedTrack);
            addOptionToGUIMenu(     this.syncSwitch, timedTrack, timedTrack)

            // same track list in the "Sync Duration to" menu
            removeOptionFromGUIMenu(this.syncDurationSwitch, timedTrack);
            addOptionToGUIMenu(     this.syncDurationSwitch, timedTrack, timedTrack)

        }
        this.syncTrack = timedTrack;
    }

    // Remove a track from the "Sync Time to" dropdown when its underlying data node
    // is disposed. If the user currently has that option selected, reset the switch
    // back to "-" so the GUI does not retain a dead reference.
    removeSyncToTrack(timedTrack) {
        if (!this.syncSwitch || !timedTrack) {
            return;
        }

        removeOptionFromGUIMenu(this.syncSwitch, timedTrack);
        removeOptionFromGUIMenu(this.syncDurationSwitch, timedTrack);

        if (this.syncTrack === timedTrack) {
            this.syncTrack = null;
        }

        if (this.syncMethod === timedTrack) {
            this.syncMethod = "-";
            this.syncSwitch.updateDisplay();
        }

        if (this.syncDurationMethod === timedTrack) {
            this.syncDurationMethod = "-";
            this.syncDurationSwitch.updateDisplay();
        }
    }

    // meu callback funtion for the sync button (deprecated)
    syncStartTimeTrack(recalculating = true) {
        this.syncToTrack(this.syncTrack, recalculating)
    }

    // Set Sit.frames so the sitch duration matches the data duration of the
    // track given by trackID. Each sitch frame spans Sit.simSpeed/Sit.fps
    // real seconds (see CNodeTrackFromMISB.recalculate), so divide by simSpeed.
    syncDurationToTrack(trackID) {
        const timedTrackNode = NodeMan.get(trackID, false);
        if (!timedTrackNode || typeof timedTrackNode.getTrackEndTime !== "function") {
            console.warn("syncDurationToTrack: no data track with duration info: " + trackID);
            return;
        }
        const durationMs = timedTrackNode.getTrackEndTime() - timedTrackNode.getTrackStartTime();
        if (!(durationMs > 0)) {
            console.warn("syncDurationToTrack: track has no usable duration: " + trackID);
            return;
        }
        const frames = Math.max(2, Math.round(durationMs / 1000 * Sit.fps / Sit.simSpeed));
        if (frames === Sit.frames) {
            return;
        }
        Sit.frames = frames;
        // Mirror the "Sitch Duration" edit path: grow the elastic Sitch Frames
        // slider if the new count exceeds its current max, then run the
        // standard frames-changed rebuild.
        if (Sit.frames > this.guiSitchFrames._max) {
            this.guiSitchFrames._elasticMax = Math.max(this.guiSitchFrames._elasticMax, Sit.frames);
            while (Sit.frames > this.guiSitchFrames._max && this.guiSitchFrames._max < this.guiSitchFrames._elasticMax) {
                this.guiSitchFrames._max = Math.min(this.guiSitchFrames._max * 2, this.guiSitchFrames._elasticMax);
            }
            this.guiSitchFrames.updateElasticStep();
        }
        this.changedFrames();
    }

    // sync the start time to the start time of a track given by trackID
    syncToTrack(trackID, recalculating = true) {
        par.frame = 0;
        const timedTrackNode = NodeMan.get(trackID);
        const startTime = timedTrackNode.getTrackStartTime();
//        console.log(">>>"+startTime)

        this.setStartDateTime(new Date(startTime));

        // rebuild all nodes that depend on the start time (all tracks, not just the synced one)
        if (recalculating) {
            this.recalculateCascade(0);
        }
    }

    setTimeZoneNameFromOffset(offset) {

        // we only use this if we can't find the time zone name in the timeZoneOffsets object
        this._bumpTimeZoneSerial(); // a zone from an offset wins over a lookup still loading
        this.timeZoneOffset = offset;

        if (offset === undefined || offset === null) {
            console.warn("CNodeDateTime - setTimeZoneNameFromOffset called with undefined or null offset");
            this.timeZoneName = "???"
            assert(0, "CNodeDateTime - setTimeZoneNameFromOffset called with undefined or null offset");
            return;
        }

        // set the time zone name based on the offset
        // e.g. -7 becomes "PDT UTC-7"
        for (const [key, value] of Object.entries(timeZoneOffsets)) {
            if (value === offset) {
                this.timeZoneName = key;
                return;
            }
        }

        // if we didn't find a match, then set it to plus (or minus) the offset
        this.timeZoneName = genericTimeZoneName(offset);
    }

    // get the start time from a string in ISO 8601 format
    // or from a Date object
    // Serial bumped on every discrete time set — UI sliders (via updateDateTime →
    // setNowDateTime), the setDateTime/API paths, track sync, EXIF, scenario setup.
    // Consumers that stagger expensive per-frame work across frames (e.g. satellite
    // Earth-shadow brightness) watch this to force a full refresh on the frame the
    // time was set. Live Mode's per-frame clock sync is exempt (_liveTick) — that
    // is continuous playback, not a seek.
    _bumpTimeSetSerial() {
        if (!this._liveTick) {
            this.timeSetSerial = (this.timeSetSerial ?? 0) + 1;
        }
    }

    setStartDateTime(dateTime, skipLiveModeReset = false) {
        this._bumpTimeSetSerial();
        this.dateStart = new Date(dateTime);

        if (typeof dateTime === 'string') {
            this.setTimeZoneNameFromOffset(getOffsetFromDateTimeString(dateTime));
        }

        this.dateNow = startToNowDateTime(this.dateStart);
        this.populate(skipLiveModeReset);
        setRenderOne(true);
    }

    setNowDateTime(dateTime, skipLiveModeReset = false) {
        this._bumpTimeSetSerial();
        this.dateNow = new Date(dateTime);
        this.dateStart = nowToStartDateTime(this.dateNow);
        this.populate(skipLiveModeReset);
    }

    resetStartTime() {
        this.setStartDateTime( this.originalPopulatedStartTime);
        this.updateDateTime()
    }

    resetNowTimeToCurrent() {
        this.setNowDateTime(new Date());
        this.updateDateTime()
    }

    // The look camera's latitude and longitude in degrees; the sitch's own before it has a position.
    lookCameraLatLon() {
        const position = NodeMan.get("lookCamera", false)?.camera?.position;
        if (position && position.lengthSq() > 0) {
            const lla = ECEFToLLAVD_radii(position);
            return {lat: lla.x, lon: lla.y};
        }
        return {lat: Sit.lat, lon: Sit.lon};
    }

    // True while the start time is still the placeholder of a sitch that named none: since
    // the sitch started, no time control, API call, file with a creation time, track, saved
    // sitch or URL has set a time, and Live Mode is off.
    isDefaultTime() {
        return this.placeholderTimeSerial != null && this.timeSetSerial === this.placeholderTimeSerial
            && !this.liveMode;
    }

    // Match Skyline calls this when a search starts, so that the look view shows the matched
    // terrain in daylight. If the time is still the placeholder (isDefaultTime), set the Now
    // Time to 12:00 in the time zone at the look camera, on the date the sitch shows there,
    // and show the time in that zone. With no zone, use the mean solar noon of the camera's
    // longitude. Returns {time, zone}, or null when a time was set, which it leaves alone.
    async setDefaultTimeToLocalNoon() {
        if (!this.isDefaultTime()) return null;
        const {lat, lon} = this.lookCameraLatLon();
        const zone = await this.setTimeZoneFromLocation(lat, lon, this.dateNow);
        // A time set while the zone loaded wins.
        if (!this.isDefaultTime()) return null;
        let offsetHours = lon / 15;
        if (zone) {
            this.useTimeZone = true;
            this.adjustGUIForTimezone();
            offsetHours = this.getTimeZoneOffset();
        }
        const local = new Date(this.dateNow.getTime() + offsetHours * 3600000);
        // To the second: a solar offset is a fraction of an hour.
        const noon = new Date(Math.round((Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 12)
            - offsetHours * 3600000) / 1000) * 1000);
        this.setNowDateTime(noon);
        this.establishDateTimeDefaults();
        this.recalculateCascade();
        markSitchDirty();
        forceUpdateUIText();
        setRenderOne(true);
        const zoneText = zone ? this.timeZoneName : `mean solar time at ${lon.toFixed(2)} deg`;
        // The log names no place or time: an exported debug log must not carry the location.
        console.log("No time was set, so the time is now local noon");
        return {time: noon.toISOString(), zone: zoneText};
    }

    populate(skipLiveModeReset = false) {

        // if we are populating the time, then clear the live mode, as they are manually setting the time,
        // so we don't want to override it later in the update function

        if (!skipLiveModeReset && this.liveMode) {
            console.log("CNodeDateTime - populate - resetting live mode to false")
            this.liveMode = false;
        }


        let dateNow = this.dateNow;

        if (this.useTimeZone) {
            // dateNow is in UTC, so we need to convert it to the local time zone
            dateNow = new Date(dateNow.getTime() + (this.getTimeZoneOffset() * 60*60000));

        }

        this.dateTime.year   = dateNow.getUTCFullYear();
        this.dateTime.month  = dateNow.getUTCMonth() + 1; // Months are 0-indexed in JavaScript
        this.dateTime.day    = dateNow.getUTCDate();
        this.dateTime.hour   = dateNow.getUTCHours();
        this.dateTime.minute = dateNow.getUTCMinutes();
        this.dateTime.second = dateNow.getUTCSeconds();
        this.dateTime.millisecond = this.dateNow.getUTCMilliseconds();

        Sit.startTime = this.dateStart.toISOString();
        Sit.nowTime   = this.dateNow.toISOString();

        this.adjustDaysInMonth();
        this.adjustYearRange();

    }

    // Capture the current (displayed) date/time as the double-click RESET target
    // for the seven date/time sliders. Double-clicking a slider label resets it to
    // that controller's _defaultValue (see lil-gui-slider-settings.js); we refresh
    // those here whenever the date is AUTHORITATIVELY established — sitch load/save,
    // EXIF from a dropped video/image, or a chatbot set — so a double-click restores
    // the last established date instead of a stale/canonical one. Deliberately NOT
    // called on plain slider edits or live-mode ticks (those go through
    // setNowDateTime), so double-click stays a meaningful "revert to established".
    // No-op if the sliders don't exist yet (e.g. the constructor's early seed).
    establishDateTimeDefaults() {
        if (!this.dateTimeFolder || !this.dateTimeFolder.controllers) return;
        const fields = ["year", "month", "day", "hour", "minute", "second", "millisecond"];
        for (const c of this.dateTimeFolder.controllers) {
            if (fields.includes(c.property) && Number.isFinite(this.dateTime[c.property])) {
                c._defaultValue = this.dateTime[c.property];
            }
        }
    }

    // Returns false, changing nothing, if utcString is not a valid date (e.g. a
    // mistyped ?datetime=), as populate() cannot serialize an Invalid Date.
    populateStartTimeFromUTCString(utcString, skipLiveModeReset = false) {
        if (isNaN(new Date(utcString).getTime())) {
            console.warn("CNodeDateTime - ignoring invalid start time: " + utcString);
            return false;
        }
        // Startup (index.js) applies Sit.startTime again, and for a sitch with no start time
        // that is the placeholder itself: the time is still not one that anyone set.
        const samePlaceholder = this.placeholderTimeSerial != null
            && this.timeSetSerial === this.placeholderTimeSerial
            && new Date(utcString).getTime() === this.dateStart?.getTime();
        // make a copy of the the original start time, so we can reset to it later with a UI button
        this.originalPopulatedStartTime = new Date(utcString);
        this.setStartDateTime(new Date(utcString), skipLiveModeReset);
        if (samePlaceholder) this.placeholderTimeSerial = this.timeSetSerial;
        // Loading a sitch (fresh, serialized, or URL override all reach here)
        // establishes the loaded date as the slider reset target.
        this.establishDateTimeDefaults();
        return true;
    }


    // toUTCString() {
    //      // Return the UTC string representation
    //      return this.dateNow.toISOString();
    //  }
    //
    // toLocalString() {
    //     return this.dateNow.toLocalString();
    // }

    // update the start and now date members from the dateTime member
    // i.e. takes all the UI entires, and sets the now time, which will set the start time
    updateDateTime(v) {
        if (!this.refreshingUI) {
            this.liveMode = false;

            // if they set the time, don't auto set it later
            setSitchEstablished(true);

            this.adjustDaysInMonth();

            let newDate = new Date(Date.UTC(
                this.dateTime.year,
                this.dateTime.month - 1, // Months are 0-indexed in JavaScript
                this.dateTime.day,
                this.dateTime.hour,
                this.dateTime.minute,
                this.dateTime.second,
                this.dateTime.millisecond,
            ));

            // if the time zone is set, then we adjust FROM the local time to UTC
            if (this.useTimeZone) {
                // adjust the newDate to UTC by subtracting the time zone offset
                newDate = new Date(newDate.getTime() - (this.getTimeZoneOffset() * 60*60000));
            }


            this.setNowDateTime(newDate)
            Globals.debugCascade = true;
            Globals.debugCounter = 0;
            this.recalculateCascade()
//            console.log("Did a time change recalc debugCounter = "+Globals.debugCounter)
            Globals.debugCascade = false;
            setRenderOne(true);
            setSitchEstablished(true);
        }
    }

    // ms since the start of the epoch
    getStartTimeValue() {
        return this.dateStart.valueOf()
    }

    getStartTimeString() {
        return this.dateStart.toISOString()
    }


    timeWithTimeZone(date) {
        // ISO string with the time zone offset applied and included, like
        // 2025-07-19T15:30:00-07:00
        const adjustedDate = new Date(date.getTime() + (this.getTimeZoneOffset() * 60*60000));
        return adjustedDate.toISOString().replace('Z', this.getTimeZoneOffset() >= 0 ? '+' : '-') + String(Math.abs(this.getTimeZoneOffset())).padStart(2, '0') + ':00';
    }

    getStartTimeWithTimeZone() {
        let date = new Date(this.getStartTimeValue());
        return this.timeWithTimeZone(date);
    }

    // adjust start time by t seconds, for example when the user presses a key, like [ or ]
    AdjustStartTime(t) {
        var time = this.getStartTimeValue()
        time += t
        this.setStartDateTime(new Date(time))
        this.populate()
        // some done twice here, look into tidying up
        this.updateDateTime()
    }


// given a frame number then return the time in ms since the start of the epoch
    frameToMS(frame) {
        const startMS = this.dateStart.valueOf();
        const MS = startMS + frameTimeOffsetMS(frame, Sit.fps, Sit.simSpeed ?? 1);
        return MS;
    }

// as above, but return a date object
    frameToDate(frame) {
        const MS = this.frameToMS(frame);
        return new Date(MS);
    }

    // The inverse of frameToMS: the frame, fractional, at a time in ms since the epoch.
    // Round it to get the nearest frame.
    msToFrame(ms) {
        return (ms - this.dateStart.valueOf()) * Sit.fps / (1000 * (Sit.simSpeed ?? 1));
    }

    update(frame) {

        // first check for live mode
        if (this.liveMode) {
            // we lock the frame to the center of the slider
            par.frame = Math.floor(Sit.frames / 2);
            const currentTime = new Date();
            this._liveTick = true;
            this.setNowDateTime(currentTime, true);
            this._liveTick = false;
        }

        this.frame = frame
        this.dateNow = startToNowDateTime(this.dateStart);

        if (!this.liveMode) {
            this.refreshingUI = true;
            this.populate();
            this.refreshingUI = false;
        }

        // ; and ' nudge the Start Time. While "Require Alt for Shortcuts" is on (AltShortcuts.js)
        // they need Alt, so Alt cannot also be the x1000 multiplier; only Shift (x10) is left.
        // (Ctrl and Cmd never reach KeyMan, so those two multipliers have never had an effect.)
        const altRequired = isAltRequired();
        if (altShortcutHeld()) {
            var speedscale = 1;
            if (isKeyHeld('shift'))
                speedscale *= 10
            if (isKeyHeld('control'))
                speedscale *= 100
            if (!altRequired && isKeyHeld('alt'))
                speedscale *= 1000
            if (isKeyHeld('meta'))
                speedscale *= 10000

            if (isKeyCodeHeld('Semicolon')) {
                this.AdjustStartTime(-1000*speedscale)
            }
            if (isKeyCodeHeld('Quote')) {
                this.AdjustStartTime(1000*speedscale)
            }
        }

        // if (isKeyCodeHeld('BracketLeft')) {
        //     this.AdjustStartTime(-3000*speedscale)
        // }
        // if (isKeyCodeHeld('BracketRight')) {
        //     this.AdjustStartTime(3000*speedscale)
        // }


        this.nowGST = calculateGST(this.dateNow)
    }

    // getDateNow(frame) {
    //     return this.dateNow;
    //     }

}
