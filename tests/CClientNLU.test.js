jest.mock('../src/GoTo', () => ({
    executeGoToRequest: jest.fn(async () => ({success: true, message: 'Moved'})),
}));

jest.mock('../src/Globals', () => ({
    guiMenus: {},
    NodeMan: {get: jest.fn()},
}));

jest.mock('../src/CSitrecAPI', () => ({
    sitrecAPI: {
        call: jest.fn(() => ({success: true, result: {}})),
    },
}));

jest.mock('../src/nodes/CNode3DObject', () => ({
    ModelFiles: {
        'Bell 206': {},
        'F-15': {},
        'F-18': {},
        'MQ-9 Reaper': {},
        'Boeing 737': {},
        'Cessna 172': {},
    },
}));

import {clientNLU} from '../src/CClientNLU';
import {sitrecAPI} from '../src/CSitrecAPI';
import {executeGoToRequest} from '../src/GoTo';
import {parseDateTimeString} from '../src/DateTimeParser';
import {NodeMan} from '../src/Globals';

describe('chat satellite pointing', () => {
    afterEach(() => NodeMan.get.mockReset());
    test.each([
        ['point at ISS', 'pointCameraAtNamedObject', 'ISS'],
        ['point the camera at ISS', 'pointCameraAtNamedObject', 'ISS'],
        ['look at the International Space Station', 'pointCameraAtNamedObject', 'International Space Station'],
        ['point at 25544', 'pointCameraAtNamedObject', '25544'],
        ['lock on ISS', 'lockCameraOnObject', 'ISS'],
        ['follow NORAD 25544', 'lockCameraOnObject', 'NORAD 25544'],
        ['point at STARLINK-38128', 'pointCameraAtNamedObject', 'STARLINK-38128'],
        ['track STARLINK-38128', 'lockCameraOnObject', 'STARLINK-38128'],
    ])('%s uses orbital pointing without an AI coordinate lookup', async (command, fn, target) => {
        NodeMan.get.mockReturnValue({TLEData: {
            getRecordFromName: name => name === 'STARLINK-38128' ? {number: 100001} : null,
        }});
        sitrecAPI.call.mockClear();
        await clientNLU.execute(clientNLU.parse(command));
        expect(sitrecAPI.call).toHaveBeenCalledWith(fn, {object: target});
    });
    test('unloaded ISS still reaches the API, which can explain the missing data', async () => {
        NodeMan.get.mockReturnValue(undefined);
        sitrecAPI.call.mockReturnValueOnce({success: false, error: 'Load valid orbital data'});
        const result = await clientNLU.execute(clientNLU.parse('point at ISS'));
        expect(result).toEqual({success: false, error: 'Load valid orbital data'});
    });
});

describe('CClientNLU parsing', () => {
    describe('map source commands', () => {
        const mapControl = {
            menu: 'terrain', path: 'Map Type', controller: {
                _names: ['ESRI World Imagery', 'Open Streetmap', 'MapBox', 'MapTiler', 'EOX', 'ESRI World Hillshade'],
                _values: ['ESRI', 'osm', 'mapbox', 'maptiler', 'eox', 'ESRI_Hillshade'],
            },
        };

        test.each([
            ['ESRI', 'ESRI'], ['esri', 'ESRI'], ['OSM', 'osm'], ['Open Streetmap', 'osm'],
            ['MapBox', 'mapbox'], ['MapTiler', 'maptiler'], ['EOX', 'eox'],
            ['ESRI World Imagery', 'ESRI'], ['esri hillshade', 'ESRI_Hillshade'],
        ])('bare %s selects a map instead of looking up a place', async (text, value) => {
            const resolved = jest.spyOn(clientNLU, '_resolveMenuPath').mockReturnValue(mapControl);
            executeGoToRequest.mockClear();
            try {
                const parsed = clientNLU.parse(text);
                expect(parsed.intent).toBe('SET_MAP_SOURCE');
                await clientNLU.execute(parsed);
                expect(sitrecAPI.call).toHaveBeenLastCalledWith('setMenuValue', {menu: 'terrain', path: 'Map Type', value});
                expect(executeGoToRequest).not.toHaveBeenCalled();
            } finally { resolved.mockRestore(); }
        });

        test('explicit navigation and ordinary place names retain their meaning', () => {
            const resolved = jest.spyOn(clientNLU, '_resolveMenuPath').mockReturnValue(mapControl);
            try {
                for (const text of ['go to ESRI', 'Bingley', 'Bingley June 10 6PM']) {
                    expect(clientNLU.parse(text).intent).toBe('GO_TO');
                }
                expect(clientNLU.parse('show me ESRI').intent).not.toBe('SET_MAP_SOURCE');
            } finally { resolved.mockRestore(); }
        });

        test.each(['use esri', 'switch to ESRI', 'set map type to esri', 'use esri imagery', 'use ESRI World Imagery'])(
            '%s selects an available map locally', async text => {
                const resolved = jest.spyOn(clientNLU, '_resolveMenuPath').mockReturnValue({
                    menu: 'terrain', path: 'Map Type', controller: {_names: ['ESRI World Imagery', 'OpenStreetMap'], _values: ['ESRI', 'osm']},
                });
                try {
                    const parsed = clientNLU.parse(text);
                    expect(parsed.intent).toBe('SET_MAP_SOURCE');
                    await clientNLU.execute(parsed);
                    expect(sitrecAPI.call).toHaveBeenLastCalledWith('setMenuValue', {menu: 'terrain', path: 'Map Type', value: 'ESRI'});
                } finally { resolved.mockRestore(); }
            });

        test('an unavailable or unknown map source falls back to AI without changing settings', async () => {
            const resolved = jest.spyOn(clientNLU, '_resolveMenuPath').mockReturnValue(null);
            sitrecAPI.call.mockClear();
            try {
                const result = await clientNLU.execute(clientNLU.parse('use esri'));
                expect(result).toMatchObject({success: false, needsLLM: true});
                expect(sitrecAPI.call).not.toHaveBeenCalled();
            } finally { resolved.mockRestore(); }
        });
    });

    describe('SET_VALUE patterns', () => {
        test('parses "set vFOV to 4"', () => {
            const result = clientNLU.parse('set vFOV to 4');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.path).toBe('vFOV');
            expect(result.slots.value).toBe(4);
            expect(result.confidence).toBeGreaterThan(0.9);
        });

        test('parses "fov 5"', () => {
            const result = clientNLU.parse('fov 5');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.value).toBe(5);
        });

        test('parses "vfov 10.5"', () => {
            const result = clientNLU.parse('vfov 10.5');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.path).toBe('vFOV');
            expect(result.slots.value).toBe(10.5);
        });

        test('parses "set fov 4"', () => {
            const result = clientNLU.parse('set fov 4');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.path).toBe('vFOV');
            expect(result.slots.value).toBe(4);
        });

        test('parses "field of view 20"', () => {
            const result = clientNLU.parse('field of view 20');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.path).toBe('vFOV');
            expect(result.slots.value).toBe(20);
        });

        test('parses "set fov=1"', () => {
            const result = clientNLU.parse('set fov=1');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.path).toBe('fov');
            expect(result.slots.value).toBe(1);
        });

        test('parses "fov=5"', () => {
            const result = clientNLU.parse('fov=5');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.path).toBe('fov');
            expect(result.slots.value).toBe(5);
        });

        test('parses "vFOV=10.5"', () => {
            const result = clientNLU.parse('vFOV=10.5');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.slots.path).toBe('vFOV');
            expect(result.slots.value).toBe(10.5);
        });
    });

    describe('typo correction', () => {
        test('corrects "est fov 5" to "set fov 5"', () => {
            const result = clientNLU.parse('est fov 5');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.correctedText).toBe('set fov 5');
            expect(result.confidence).toBeLessThan(0.95);
        });

        test('corrects "ste fov 5" to "set fov 5"', () => {
            const result = clientNLU.parse('ste fov 5');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.correctedText).toBe('set fov 5');
        });

        test('corrects "shwo labels" to "show labels"', () => {
            const result = clientNLU.parse('shwo labels');
            expect(result.intent).toBe('TOGGLE_ON');
            expect(result.correctedText).toBe('show labels');
        });

        test('corrects "hdie grid" to "hide grid"', () => {
            const result = clientNLU.parse('hdie grid');
            expect(result.intent).toBe('TOGGLE_OFF');
            expect(result.correctedText).toBe('hide grid');
        });

        test('corrects "paly" to "play"', () => {
            const result = clientNLU.parse('paly');
            expect(result.intent).toBe('PLAY');
            expect(result.correctedText).toBe('play');
        });

        test('corrects "zooom in" to "zoom in"', () => {
            const result = clientNLU.parse('zooom in');
            expect(result.intent).toBe('ZOOM_IN');
            expect(result.correctedText).toBe('zoom in');
        });

        test('no correction for exact match', () => {
            const result = clientNLU.parse('set fov 5');
            expect(result.intent).toBe('SET_VALUE');
            expect(result.correctedText).toBeUndefined();
        });
    });

    describe('TOGGLE patterns', () => {
        test('parses "turn off stars"', () => {
            const result = clientNLU.parse('turn off stars');
            expect(result.intent).toBe('TOGGLE_OFF');
            expect(result.slots.target).toBe('stars');
        });

        test('parses "show labels"', () => {
            const result = clientNLU.parse('show labels');
            expect(result.intent).toBe('TOGGLE_ON');
            expect(result.slots.target).toBe('labels');
        });

        test('parses "hide grid"', () => {
            const result = clientNLU.parse('hide grid');
            expect(result.intent).toBe('TOGGLE_OFF');
            expect(result.slots.target).toBe('grid');
        });

        test('parses "stars off"', () => {
            const result = clientNLU.parse('stars off');
            expect(result.intent).toBe('TOGGLE_OFF');
            expect(result.slots.target).toBe('stars');
        });

        test('parses "terrain on"', () => {
            const result = clientNLU.parse('terrain on');
            expect(result.intent).toBe('TOGGLE_ON');
            expect(result.slots.target).toBe('terrain');
        });

        test('parses "enable labels"', () => {
            const result = clientNLU.parse('enable labels');
            expect(result.intent).toBe('TOGGLE_ON');
            expect(result.slots.target).toBe('labels');
        });
    });

    describe('LOAD_SATELLITES patterns', () => {
        test('parses "load satellites"', () => {
            const result = clientNLU.parse('load satellites');
            expect(result.intent).toBe('LOAD_SATELLITES');
            expect(result.slots.type).toBe('leo');
        });

        test('parses "load sats"', () => {
            const result = clientNLU.parse('load sats');
            expect(result.intent).toBe('LOAD_SATELLITES');
            expect(result.slots.type).toBe('leo');
        });

        test('parses "load starlink"', () => {
            const result = clientNLU.parse('load starlink');
            expect(result.intent).toBe('LOAD_SATELLITES');
            expect(result.slots.type).toBe('starlink');
        });

        test('parses "get leo satellites"', () => {
            const result = clientNLU.parse('get leo satellites');
            expect(result.intent).toBe('LOAD_SATELLITES');
            expect(result.slots.type).toBe('leo');
        });
    });

    describe('AMBIENT_ONLY pattern', () => {
        test('parses "ambient only"', () => {
            const result = clientNLU.parse('ambient only');
            expect(result.intent).toBe('AMBIENT_ONLY');
        });

        test('parses "ambient"', () => {
            const result = clientNLU.parse('ambient');
            expect(result.intent).toBe('AMBIENT_ONLY');
        });
    });

    describe('ZOOM patterns', () => {
        test('parses "zoom in"', () => {
            const result = clientNLU.parse('zoom in');
            expect(result.intent).toBe('ZOOM_IN');
            expect(result.slots.camera).toBe('lookCamera');
        });

        test('parses "zoom out"', () => {
            const result = clientNLU.parse('zoom out');
            expect(result.intent).toBe('ZOOM_OUT');
            expect(result.slots.camera).toBe('lookCamera');
        });

        test('parses "zoom in the look camera"', () => {
            const result = clientNLU.parse('zoom in the look camera');
            expect(result.intent).toBe('ZOOM_IN');
            expect(result.slots.camera).toBe('lookCamera');
        });

        test('parses "zoom out main"', () => {
            const result = clientNLU.parse('zoom out main');
            expect(result.intent).toBe('ZOOM_OUT');
            expect(result.slots.camera).toBe('mainCamera');
        });
    });

    describe('MATH patterns', () => {
        test('parses "2+2"', () => {
            const result = clientNLU.parse('2+2');
            expect(result.intent).toBe('MATH');
            expect(result.slots.expression).toBe('2+2');
            expect(result.slots.result).toBe(4);
        });

        test('parses "what is 10 * 5"', () => {
            const result = clientNLU.parse('what is 10 * 5');
            expect(result.intent).toBe('MATH');
            expect(result.slots.expression).toBe('10 * 5');
            expect(result.slots.result).toBe(50);
        });

        test('parses "100 / 4?"', () => {
            const result = clientNLU.parse('100 / 4?');
            expect(result.intent).toBe('MATH');
            expect(result.slots.expression).toBe('100 / 4');
            expect(result.slots.result).toBe(25);
        });

        test('parses "2^8"', () => {
            const result = clientNLU.parse('2^8');
            expect(result.intent).toBe('MATH');
            expect(result.slots.expression).toBe('2^8');
            expect(result.slots.result).toBe(256);
        });

        test('parses decimal math "3.14 * 2"', () => {
            const result = clientNLU.parse('3.14 * 2');
            expect(result.intent).toBe('MATH');
            expect(result.slots.result).toBe(6.28);
        });

        test('parses "sqrt(3)*7"', () => {
            const result = clientNLU.parse('sqrt(3)*7');
            expect(result.intent).toBe('MATH');
            expect(result.slots.expression).toBe('sqrt(3)*7');
            expect(result.slots.result).toBeCloseTo(12.124, 3);
        });

        test('parses "sin(90)" in degrees (calculator-style)', () => {
            const result = clientNLU.parse('sin(90)');
            expect(result.intent).toBe('MATH');
            expect(result.slots.result).toBeCloseTo(1, 10);
        });

        test('parses "log(100, 10)"', () => {
            const result = clientNLU.parse('log(100, 10)');
            expect(result.intent).toBe('MATH');
            expect(result.slots.result).toBeCloseTo(2, 10);
        });
    });

    describe('PLAY/PAUSE patterns', () => {
        test('parses "play"', () => {
            const result = clientNLU.parse('play');
            expect(result.intent).toBe('PLAY');
        });

        test('parses "pause"', () => {
            const result = clientNLU.parse('pause');
            expect(result.intent).toBe('PAUSE');
        });

        test('parses "stop"', () => {
            const result = clientNLU.parse('stop');
            expect(result.intent).toBe('PAUSE');
        });

        test('parses "resume"', () => {
            const result = clientNLU.parse('resume');
            expect(result.intent).toBe('PLAY');
        });
    });

    describe('SET_FRAME patterns', () => {
        test('parses "frame 100"', () => {
            const result = clientNLU.parse('frame 100');
            expect(result.intent).toBe('GO_TO');
            expect(result.slots.frame).toBe(100);
        });

        test('parses "go to frame 50"', () => {
            const result = clientNLU.parse('go to frame 50');
            expect(result.intent).toBe('GO_TO');
            expect(result.slots.frame).toBe(50);
        });
    });

    describe('SET_TIME patterns', () => {
        test('parses "12:30"', () => {
            const result = clientNLU.parse('12:30');
            expect(result.intent).toBe('GO_TO');
            expect(parseDateTimeString(result.slots.time).time.hour).toBe(12);
            expect(parseDateTimeString(result.slots.time).time.minute).toBe(30);
        });

        test('parses "3pm"', () => {
            const result = clientNLU.parse('3pm');
            expect(result.intent).toBe('GO_TO');
            expect(parseDateTimeString(result.slots.time).time.hour).toBe(15);
        });

        test('parses "12am"', () => {
            const result = clientNLU.parse('12am');
            expect(result.intent).toBe('GO_TO');
            expect(parseDateTimeString(result.slots.time).time.hour).toBe(0);
        });

        test('parses ISO datetime', () => {
            const result = clientNLU.parse('set time to 2023-12-25T18:00:00Z');
            expect(result.intent).toBe('GO_TO');
            expect(result.slots.time).toBe('2023-12-25T18:00:00Z');
        });
    });

    describe('GOTO patterns', () => {
        test('place plus time is local; unrelated extra commands reach AI', () => {
            for (const text of ['Bingley, 10AM', 'go to London at noon tomorrow', 'go to Paris at 12pm']) {
                const result = clientNLU.parse(text);
                expect(result.intent).toBe('GO_TO');
                expect(result.slots.time).toBeTruthy();
            }
            expect(clientNLU.parse('go to London and set fov to 60').intent).not.toBe('GO_TO');
        });

        test.each(['go to 40.7128, -74.0060', 'move to London', 'Bingley, 10AM', 'tomorrow', 'frame 25'])(
            'executes %s through the shared Go To handler', async text => {
                const parsed = clientNLU.parse(text);
                await clientNLU.execute(parsed);
                expect(executeGoToRequest).toHaveBeenLastCalledWith(parsed.slots);
            });

        test('parses "go to 40.7128, -74.0060"', () => {
            const result = clientNLU.parse('go to 40.7128, -74.0060');
            expect(result.intent).toBe('GO_TO');
            expect(result.slots.coordinates.lat).toBeCloseTo(40.7128);
            expect(result.slots.coordinates.lon).toBeCloseTo(-74.006);
        });

        test('parses "go to London"', () => {
            const result = clientNLU.parse('go to London');
            expect(result.intent).toBe('GO_TO');
            expect(result.slots.location).toBe('London');
        });

        test('parses "move to New York City"', () => {
            const result = clientNLU.parse('move to New York City');
            expect(result.intent).toBe('GO_TO');
            expect(result.slots.location).toBe('New York City');
        });

        // The chat view sends a bare place name to the model right after a model reply,
        // so the bare fallback needs its own pattern name. "go to" keeps "go_to".
        test('a bare place name has its own pattern name', () => {
            for (const text of ['rome', 'Still not']) {
                const result = clientNLU.parse(text);
                expect(result.intent).toBe('GO_TO');
                expect(result.patternName).toBe('go_to_bare_place');
            }
            expect(clientNLU.parse('go to rome').patternName).toBe('go_to');
        });
    });

    describe('POINT_AT patterns', () => {
        test('parses "point at Mars"', () => {
            const result = clientNLU.parse('point at Mars');
            expect(result.intent).toBe('POINT_AT');
            expect(result.slots.target).toBe('Mars');
        });

        test('parses "look at the Moon"', () => {
            const result = clientNLU.parse('look at the Moon');
            expect(result.intent).toBe('POINT_AT');
            expect(result.slots.target).toBe('Moon');
        });
    });

    describe('SET_GEOMETRY patterns', () => {
        test('parses "make them spheres"', () => {
            const result = clientNLU.parse('make them spheres');
            expect(result.intent).toBe('SET_ALL_GEOMETRY');
            expect(result.slots.geometry).toBe('sphere');
        });

        test('parses "change all to boxes"', () => {
            const result = clientNLU.parse('change all to boxes');
            expect(result.intent).toBe('SET_ALL_GEOMETRY');
            expect(result.slots.geometry).toBe('box');
        });

        test('parses "make it a superegg"', () => {
            const result = clientNLU.parse('make it a superegg');
            expect(result.intent).toBe('SET_ALL_GEOMETRY');
            expect(result.slots.geometry).toBe('superegg');
        });
    });

    describe('no match', () => {
        test('returns null intent for unrecognized input', () => {
            const result = clientNLU.parse('what is the meaning of life');
            expect(result.intent).toBeNull();
            expect(result.confidence).toBe(0);
        });

        test('returns null intent for complex queries', () => {
            const result = clientNLU.parse('can you display the satellites visible from london at midnight yesterday');
            expect(result.intent).toBeNull();
            expect(result.confidence).toBe(0);
        });
    });
});

describe('CClientNLU execution', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('MATH execution', () => {
        test('executes addition correctly', async () => {
            const parseResult = clientNLU.parse('2+2');
            const result = await clientNLU.execute(parseResult);
            expect(result.success).toBe(true);
            expect(result.result.answer).toBe(4);
        });

        test('executes multiplication correctly', async () => {
            const parseResult = clientNLU.parse('5 * 3');
            const result = await clientNLU.execute(parseResult);
            expect(result.success).toBe(true);
            expect(result.result.answer).toBe(15);
        });

        test('executes power correctly', async () => {
            const parseResult = clientNLU.parse('2^10');
            const result = await clientNLU.execute(parseResult);
            expect(result.success).toBe(true);
            expect(result.result.answer).toBe(1024);
        });

        test('executes sqrt(3)*7 correctly', async () => {
            const parseResult = clientNLU.parse('sqrt(3)*7');
            const result = await clientNLU.execute(parseResult);
            expect(result.success).toBe(true);
            expect(result.result.answer).toBeCloseTo(12.124, 3);
        });
    });
});

describe('CClientNLU response generation', () => {
    test('generates math response', () => {
        const parseResult = {intent: 'MATH', slots: {expression: '2 + 2', result: 4}};
        const executeResult = {success: true, result: {answer: 4, expression: '2 + 2'}};
        const response = clientNLU.generateResponse(parseResult, executeResult);
        expect(response).toBe('2 + 2 = 4');
    });

    test('generates toggle on response', () => {
        const parseResult = {intent: 'TOGGLE_ON', slots: {target: 'stars'}};
        const executeResult = {success: true};
        const response = clientNLU.generateResponse(parseResult, executeResult);
        expect(response).toBe('Enabled stars');
    });

    test('generates error response', () => {
        const parseResult = {intent: 'SET_VALUE', slots: {path: 'unknown', value: 5}};
        const executeResult = {success: false, error: 'Control not found'};
        const response = clientNLU.generateResponse(parseResult, executeResult);
        expect(response).toBe('Control not found');
    });
});

describe('CClientNLU edge cases', () => {
    test('handles UPPERCASE input "SET FOV TO 5"', () => {
        const result = clientNLU.parse('SET FOV TO 5');
        expect(result.intent).toBe('SET_VALUE');
        expect(result.slots.value).toBe(5);
    });

    test('handles mixed case "Play"', () => {
        const result = clientNLU.parse('Play');
        expect(result.intent).toBe('PLAY');
    });

    test('handles extra whitespace "  set  fov  5  "', () => {
        const result = clientNLU.parse('  set  fov  5  ');
        expect(result.intent).toBe('SET_VALUE');
    });

    test('handles negative numbers "set fov -5"', () => {
        const result = clientNLU.parse('set fov -5');
        expect(result.intent).toBe('SET_VALUE');
        expect(result.slots.value).toBe(-5);
    });

    test('handles negative math "-3 + 5"', () => {
        const result = clientNLU.parse('-3 + 5');
        expect(result.intent).toBe('MATH');
        expect(result.slots.result).toBe(2);
    });

    test('handles contraction "what\'s 2+2"', () => {
        const result = clientNLU.parse("what's 2+2");
        expect(result.intent).toBe('MATH');
        expect(result.slots.result).toBe(4);
    });

    test('handles trailing punctuation "play!"', () => {
        const result = clientNLU.parse('play!');
        expect(result.intent).toBe('PLAY');
    });

    test('handles decimal without leading zero ".5 * 2"', () => {
        const result = clientNLU.parse('.5 * 2');
        expect(result.intent).toBe('MATH');
        expect(result.slots.result).toBe(1);
    });

    test('handles scientific notation "1e3 + 1"', () => {
        const result = clientNLU.parse('1e3 + 1');
        expect(result.intent).toBe('MATH');
        expect(result.slots.result).toBe(1001);
    });

    test('rejects division by zero (returns Infinity)', () => {
        const result = clientNLU.parse('1/0');
        expect(result.intent).toBe(null);
    });

    test('rejects sqrt of negative (returns NaN)', () => {
        const result = clientNLU.parse('sqrt(-1)');
        expect(result.intent).toBe(null);
    });

    test('handles empty input', () => {
        const result = clientNLU.parse('');
        expect(result.intent).toBe(null);
        expect(result.confidence).toBe(0);
    });

    test('handles whitespace-only input', () => {
        const result = clientNLU.parse('   ');
        expect(result.intent).toBe(null);
    });

    test('handles very large numbers "2^50"', () => {
        const result = clientNLU.parse('2^50');
        expect(result.intent).toBe('MATH');
        expect(result.slots.result).toBe(1125899906842624);
    });

    test('handles parentheses "(2+3)*4"', () => {
        const result = clientNLU.parse('(2+3)*4');
        expect(result.intent).toBe('MATH');
        expect(result.slots.result).toBe(20);
    });
});

// Greetings, thanks and filler carry no request, so answering them locally saves a model
// call — on a hosted provider a turn's tokens, on a local model up to three minutes of
// prompt prefill. The tests that matter most are the negative ones: what must NOT be
// intercepted.
describe('small talk', () => {
    const reply = (text) => {
        const parsed = clientNLU.parse(text);
        return parsed.intent === 'SMALL_TALK' ? parsed.slots.reply : null;
    };

    test.each(['Sunset', 'Sunrise', 'Moonset', 'moonrise', 'morning', 'evening', 'night', 'dusk', 'dawn',
        'an hour after sunset', 'half an hour before sunrise', '15 minutes before noon'])(
        '%s is a time request, not a greeting or a place lookup', text => {
            expect(clientNLU.parse(text)).toEqual(expect.objectContaining({
                intent: 'GO_TO', slots: {kind: 'time', time: text},
            }));
        });

    test('answers greetings', () => {
        for (const t of ['hello', 'Hi', 'HEY', 'hiya', 'yo', 'howdy', 'good morning',
            'hola', 'bonjour', 'ciao', 'namaste', "what's up"]) {
            expect(reply(t)).toMatch(/^Hello\./);
        }
    });

    test('answers thanks, including the abbreviations people actually type', () => {
        for (const t of ['thanks', 'Thank you', 'thx', 'thanx', 'ty', 'ta', 'cheers',
            'much appreciated', 'nice one', 'thanks a lot', 'gracias', 'merci', 'danke',
            'grazie', 'obrigado', 'spasibo', 'xie xie']) {
            expect(reply(t)).toBe("You're welcome.");
        }
    });

    test('answers farewells and acknowledgements', () => {
        for (const t of ['bye', 'goodbye', 'see ya', 'cya', 'good night', 'adios']) {
            expect(reply(t)).toBe('Goodbye.');
        }
        for (const t of ['ok', 'okay', 'kk', 'alright', 'got it', 'roger that', 'cool',
            'nice', 'perfect', 'well done', 'good bot']) {
            expect(reply(t)).toBe('Okay.');
        }
    });

    test('answers impatience with why a reply may be slow', () => {
        for (const t of ['hurry up', 'come on', 'are you there', 'is this thing on',
            'why so slow', 'wake up']) {
            expect(reply(t)).toMatch(/Still here/);
        }
    });

    test('ignores case, surrounding space, punctuation and emoji', () => {
        for (const t of ['  Hello!  ', 'HELLO', 'hello?', 'hello...', 'Thanks!!!',
            'thanks :)', 'ok.', 'Bye!']) {
            expect(reply(t)).not.toBeNull();
        }
    });

    // ── The negative half — far more important than the positive half ────────────────

    test('never swallows a request that merely BEGINS with small talk', () => {
        // The whole reason matching is on the full utterance and not a prefix.
        for (const t of ['thanks, now show the tracks', 'hi, pause the video',
            'ok set fov to 30', 'hello can you load starlink',
            'cheers now go to frame 100']) {
            expect(reply(t)).toBeNull();
        }
    });

    test('does not answer yes/no replies as small talk', () => {
        // The chat view routes every reply to an assistant question to the model
        // before parsing. These words must not get a canned small-talk reply either.
        for (const t of ['yes', 'no', 'yeah', 'yep', 'nope', 'nah', 'sure', 'correct',
            'right one', 'the first one']) {
            expect(reply(t)).toBeNull();
        }
    });

    test('leaves real commands and real questions alone', () => {
        for (const t of ['pause', 'play', 'frame 300', 'set fov to 45',
            'how do I add a track', 'why is the sky dark', 'what is 2+2',
            'show the terrain', 'hide the tracks']) {
            expect(reply(t)).toBeNull();
        }
    });

    test('does not mistake a longer sentence containing a keyword', () => {
        for (const t of ['test the camera against the track',
            'check the altitude of the object', 'good morning is a phrase I want as a label',
            'later frames are wrong']) {
            expect(reply(t)).toBeNull();
        }
    });

    // An acknowledgement can be consent ("Say the word and I'll move the camera." / "ok"),
    // so the chat view has to check the conversation before answering it locally. The NLU
    // cannot see the conversation, so it flags which categories need that check.
    test('flags the categories that could be consent, and only those', () => {
        for (const t of ['ok', 'okay', 'alright', 'got it', 'will do', 'please', 'pls']) {
            expect(clientNLU.parse(t).slots.couldBeConsent).toBe(true);
        }
        // These can never answer an offer, so they stay free of the guard — otherwise
        // most small talk would reach the model, since assistants offer things constantly.
        for (const t of ['hello', 'thanks', 'bye', 'hurry up', 'are you there', 'ping']) {
            expect(clientNLU.parse(t).slots.couldBeConsent).toBe(false);
        }
    });

    test('does not treat an instruction as impatience', () => {
        // "do it" / "just do it" / "go on" were small talk and are not: after "Say the
        // word and I'll move the camera" they ARE the instruction, and impatience is not
        // consent-gated, so answering them locally would drop the request outright.
        for (const t of ['do it', 'just do it', 'go on']) {
            expect(reply(t)).toBeNull();
        }
    });

    test('executes as a no-op that reports the reply', async () => {
        const parsed = clientNLU.parse('thanks');
        const result = await clientNLU.execute(parsed);
        expect(result).toEqual({success: true});
        expect(clientNLU.generateResponse(parsed, result)).toBe("You're welcome.");
    });
});

// "go bingley" should reach the geocoder exactly as "go to bingley" does. Sending the
// bare form to the model instead spends a whole turn to arrive at the same call.
describe('bare "go" without "to"', () => {
    const parse = (t) => clientNLU.parse(t);

    test('a bare go/move reaches the same named-location intent as "go to"', () => {
        for (const t of ['go bingley', 'go to bingley', 'goto bingley', 'fly to bingley',
            'move bingley', 'move to bingley', 'Go Bingley']) {
            const r = parse(t);
            expect(r.intent).toBe('GO_TO');
            expect(r.slots.location.toLowerCase()).toBe('bingley');
        }
    });

    test('keeps multi-word place names intact', () => {
        expect(parse('go new york').slots.location).toBe('new york');
        expect(parse('go to san francisco').slots.location).toBe('san francisco');
        expect(parse('go rio de janeiro').slots.location).toBe('rio de janeiro');
    });

    test('coordinates work bare too, and still parse as LLA', () => {
        for (const t of ['go 51.8, -1.8', 'go to 51.8, -1.8', 'go 51.8 -1.8 300']) {
            const r = parse(t);
            expect(r.intent).toBe('GO_TO');
            expect(r.slots.coordinates.lat).toBeCloseTo(51.8, 6);
            expect(r.slots.coordinates.lon).toBeCloseTo(-1.8, 6);
        }
        expect(parse('go 51.8 -1.8 300').slots.coordinates.alt).toBe(300);
        // The "set location" spelling keeps working through the second alternation.
        expect(parse('set location to 10, 20').slots.coordinates.lat).toBeCloseTo(10, 6);
    });

    test('coordinates in any format route to GOTO_LLA, place names do not', () => {
        const dms = parse('go to 40°26\'46"N 79°58\'56"W');
        expect(dms.intent).toBe('GO_TO');
        expect(dms.slots.coordinates.lat).toBeCloseTo(40.446111, 5);
        expect(dms.slots.coordinates.lon).toBeCloseTo(-79.982222, 5);
        expect(dms.slots.coordinates.alt).toBeUndefined();

        const mgrs = parse('fly to 37SCR1192692923');
        expect(mgrs.intent).toBe('GO_TO');
        expect(mgrs.slots.coordinates.lat).toBeCloseTo(32.4576, 3);

        const quito = parse('go -0 13 0, -78 30 0');
        expect(quito.slots.coordinates.lat).toBeCloseTo(-0.216667, 5);

        expect(parse('go to Area 51').intent).toBe('GO_TO');
        expect(parse('go to 1600 Pennsylvania Avenue').intent).toBe('GO_TO');
    });

    // The reason "to" was not optional in the first place.
    test('a bare go followed by a direction or command is not a place', () => {
        for (const t of ['go back', 'go on', 'go north', 'go up', 'go down', 'go left',
            'go right', 'go home', 'go ahead', 'go faster', 'go next',
            'go show the tracks', 'go load starlink', 'go set fov to 30',
            'move up', 'move back']) {
            expect(parse(t).intent).not.toBe('GO_TO');
        }
    });
});
