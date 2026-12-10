// The sort order of the global templates, and the build's copy of them (bundled templates)
// for an installation that does not save to S3. The server side of the sort order is in
// sitchTemplateEndpoints.test.js, and the build side of the copy in bundleTemplates.test.js.
jest.mock('../src/configUtils', () => ({
    ...jest.requireActual('../src/configUtils'),
    SITREC_APP: 'https://example.test/sitrec/',
    SITREC_SERVER: 'https://example.test/sitrec/sitrecServer/',
}));

import {
    defaultTemplateSortOrder,
    fetchBundledTemplates,
    fetchGlobalTemplates,
    fetchStartScreenTemplates,
    findTemplateByName,
    hasServerBackedSaves,
    localTemplateOrder,
    nextSortOrder,
    reorderedSortOrders,
    sortedBySortOrder,
    startScreenTemplates,
    usesBundledTemplates,
    validSortOrder,
    withSortOrders,
} from '../src/SitchTemplates';
import {forgetBundledTemplateIndex} from '../src/BundledTemplateFiles';
import {resolveSitrecReference} from '../src/SitrecObjectResolver';

const BUNDLE = 'https://example.test/sitrec/bundled-templates/';
const CATALOG_REF = 'sitrec://99999999/satellites_ALL_2025-09-19-d928cb3f665e.parquet';
const BUNDLED_INDEX = {
    format: 1,
    sitches: [
        {name: 'Video Viewer', userID: 99999999, date: '2026-11-12 07:14:29', sortOrder: 300,
            sitch: 'aaaaaaaaaaaaaaaa.json', screenshot: 'bbbbbbbbbbbbbbbb.jpg'},
        {name: 'Star Tracker', userID: 99999999, date: '2026-11-18 23:35:39', sortOrder: 100,
            sitch: 'cccccccccccccccc.json', screenshot: null,
            files: {[CATALOG_REF]: {file: 'd928cb3f665ed92f.parquet', sha256: 'x'}}},
    ],
};
const SERVER_LIST = {sitches: [
    {name: 'Star Tracker', userID: 1, screenshotUrl: 'https://s3.test/1.jpg', date: '2026-11-12 08:55:50', sortOrder: 500},
    {name: 'Match Skyline', userID: 1, screenshotUrl: null, date: '2026-12-08 10:37:31', sortOrder: 50},
]};

const json = (body, status = 200) => ({ok: status >= 200 && status < 300, status, json: async () => JSON.parse(JSON.stringify(body))});
let requests;

function serve(routes) {
    requests = [];
    global.fetch = jest.fn(async url => {
        requests.push(url);
        for (const [part, answer] of Object.entries(routes)) {
            // An answer is a response from json(), or a body for a 200 response.
            if (url.includes(part)) return typeof answer.json === 'function' ? answer : json(answer);
        }
        throw new Error(`unexpected fetch ${url}`);
    });
}

// The deployment: S3 (the main site), a server that saves to its own disk, or no server saves.
function deployment(kind) {
    delete process.env.SAVE_TO_S3;
    delete process.env.SAVE_TO_SERVER;
    if (kind === 's3') process.env.SAVE_TO_S3 = 'true';
    if (kind === 'disk') process.env.SAVE_TO_SERVER = 'true';
}

beforeEach(() => {
    forgetBundledTemplateIndex();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    deployment('none');
    jest.restoreAllMocks();
});

describe('sort order', () => {
    test('a sort order is a whole number; anything else is not one', () => {
        expect(validSortOrder(250)).toBe(250);
        expect(validSortOrder('  350 ')).toBe(350);
        expect(validSortOrder(149.6)).toBe(150);
        expect(validSortOrder(-20)).toBe(-20);
        for (const value of [undefined, null, '', 'first', NaN, Infinity, {}, true]) expect(validSortOrder(value)).toBeNull();
        // The limit of metadata.php: a value past it would be ignored there, so it is not one here either.
        expect(validSortOrder(1e9)).toBe(1e9);
        expect(validSortOrder(-1e9)).toBe(-1e9);
        for (const value of [1e9 + 1, -2e9, '5000000000']) expect(validSortOrder(value)).toBeNull();
    });

    test('a list from before sort orders gets 100, 200, 300... from its order', () => {
        const entries = withSortOrders([{name: 'A'}, {name: 'B', sortOrder: 50}, {name: 'C', sortOrder: 'x'}]);
        expect(entries.map(entry => entry.sortOrder)).toEqual([100, 50, 300]);
    });

    test('a new template goes 100 after the highest, rounded up to a multiple of 100', () => {
        expect(nextSortOrder([])).toBe(100);
        expect(nextSortOrder([{sortOrder: 300}])).toBe(400);
        expect(nextSortOrder([{sortOrder: 250}, {sortOrder: 100}])).toBe(400);
        expect(nextSortOrder([{sortOrder: 310}])).toBe(500);
        expect(nextSortOrder([{}, {}, {}])).toBe(400);
        expect(nextSortOrder([{sortOrder: -500}])).toBe(-400);
    });

    test('the sort is lowest first, and equal sort orders keep their order', () => {
        const sorted = sortedBySortOrder([{name: 'A', sortOrder: 200}, {name: 'B', sortOrder: 100}, {name: 'C', sortOrder: 200}]);
        expect(sorted.map(entry => entry.name)).toEqual(['B', 'A', 'C']);
    });

    test('Save as Template keeps the place of a name on the list, and a new name goes last', () => {
        const templates = [{name: 'Flares', userID: 9, sortOrder: 150}, {name: 'Flares', userID: 7, sortOrder: 200},
            {name: 'Video', userID: 1, sortOrder: 300}];
        expect(defaultTemplateSortOrder(templates, {name: 'Flares', userID: 7})).toBe(200);
        // The same name of a different owner: the new template replaces that card on the start screen.
        expect(defaultTemplateSortOrder(templates, {name: 'Video', userID: 8})).toBe(300);
        expect(defaultTemplateSortOrder(templates, {name: 'Flares', userID: 8})).toBe(150);
        // A new name goes last, also for a sitch that opened from a template.
        expect(defaultTemplateSortOrder(templates, {name: 'New', userID: 7, templateSource: null})).toBe(400);
        expect(defaultTemplateSortOrder(templates, {name: 'My Video', userID: 1, templateSource: {name: 'Video'}})).toBe(400);
        // With no name yet (Template Options): the name that Save as Template offers, the source's.
        expect(defaultTemplateSortOrder(templates, {name: null, userID: 8, templateSource: {name: 'Video'}})).toBe(300);
        expect(defaultTemplateSortOrder(templates, {name: undefined, userID: 8})).toBe(400);
    });
});

describe('a new order from a drag in the sitch browser', () => {
    const LIST = ['A', 'B', 'C', 'D'].map((key, index) => ({key, sortOrder: (index + 1) * 100}));
    const keys = entries => entries.map(entry => entry.key);

    test('a template goes before or after another, and every template is numbered again in steps of 100', () => {
        const after = reorderedSortOrders(LIST, ['A'], {key: 'C', after: true});
        expect(keys(after)).toEqual(['B', 'C', 'A', 'D']);
        expect(after.map(entry => entry.sortOrder)).toEqual([100, 200, 300, 400]);
        expect(keys(reorderedSortOrders(LIST, ['D'], {key: 'A', after: false}))).toEqual(['D', 'A', 'B', 'C']);
        expect(keys(reorderedSortOrders(LIST, ['A'], {key: 'D', after: true}))).toEqual(['B', 'C', 'D', 'A']);
        // Numbers with gaps and ties (from Template Options) become 100 apart.
        const uneven = [{key: 'A', sortOrder: 50}, {key: 'B', sortOrder: 300}, {key: 'C', sortOrder: 300}];
        expect(reorderedSortOrders(uneven, ['C'], {key: 'A', after: false}).map(entry => [entry.key, entry.sortOrder]))
            .toEqual([['C', 100], ['A', 200], ['B', 300]]);
    });

    test('several templates move together, in their order', () => {
        expect(keys(reorderedSortOrders(LIST, ['D', 'A'], {key: 'C', after: false}))).toEqual(['B', 'A', 'D', 'C']);
    });

    test('a drop on a moved template, or on one that is not in the list, moves nothing', () => {
        expect(reorderedSortOrders(LIST, ['A', 'B'], {key: 'B', after: true})).toBeNull();
        expect(reorderedSortOrders(LIST, ['A'], {key: 'X', after: true})).toBeNull();
        expect(reorderedSortOrders(LIST, ['X'], {key: 'A', after: true})).toBeNull();
    });

    test('the other fields of an entry stay', () => {
        const [first] = reorderedSortOrders([{key: 'A', name: 'Alpha', sortOrder: 100}, {key: 'B', name: 'Beta', sortOrder: 200}],
            ['B'], {key: 'A', after: false});
        expect(first).toEqual({key: 'B', name: 'Beta', sortOrder: 100});
    });
});

describe('the order of local templates', () => {
    const order = (names, stored) => localTemplateOrder(names, stored).map(entry => [entry.name, entry.sortOrder]);

    test('with none stored: 100, 200, 300... in name order, numbers in names by value', () => {
        expect(order(['Video 10', 'Star', 'Video 9'], undefined))
            .toEqual([['Star', 100], ['Video 9', 200], ['Video 10', 300]]);
    });

    test('a stored order comes first; a template with none goes last, in name order', () => {
        // After 250 comes 400: 100 more than the highest, rounded up, as for a new global template.
        expect(order(['Alpha', 'Zulu', 'Bravo', 'Charlie'], {Zulu: 100, Alpha: 250}))
            .toEqual([['Zulu', 100], ['Alpha', 250], ['Bravo', 400], ['Charlie', 500]]);
    });

    test('a bad stored value counts as none, and stored names that are not templates do not count', () => {
        expect(order(['Alpha', 'Bravo'], {Alpha: 'first', Bravo: 2e9, Gone: 900}))
            .toEqual([['Alpha', 100], ['Bravo', 200]]);
        // A name like that of an object property is a name, not a property.
        expect(order(['constructor', 'toString'], {})).toEqual([['constructor', 100], ['toString', 200]]);
    });
});

describe('the start screen list', () => {
    test("the server's own template comes before a bundled one of the same name; all in sort order", () => {
        const server = withSortOrders(SERVER_LIST.sitches);
        const bundled = [{name: 'Star Tracker', sortOrder: 100, bundled: true}, {name: 'Video Viewer', sortOrder: 300, bundled: true}];
        const list = startScreenTemplates(server, bundled);
        expect(list.map(entry => [entry.name, entry.sortOrder, !!entry.bundled]))
            .toEqual([['Match Skyline', 50, false], ['Video Viewer', 300, true], ['Star Tracker', 500, false]]);
    });

    test('the bundled list has one card for each name too: the most recent save', () => {
        const bundled = [
            {name: 'Star Tracker', userID: 99999999, date: '2026-11-18 23:35:39', sortOrder: 200, bundled: true},
            {name: 'Star Tracker', userID: 1, date: '2026-11-12 08:55:50', sortOrder: 500, bundled: true},
            {name: 'Default', userID: 99999999, date: '2026-11-01 00:00:00', sortOrder: 300, bundled: true},
        ];
        expect(startScreenTemplates([], bundled).map(entry => [entry.name, entry.userID]))
            .toEqual([['Star Tracker', 99999999], ['Default', 99999999]]);
    });

    test('a server older than sort orders gets them from its order', async () => {
        serve({'metadata.php?templates=1': {sitches: [{name: 'A', userID: 1}, {name: 'B', userID: 1}]}});
        expect((await fetchGlobalTemplates()).map(entry => entry.sortOrder)).toEqual([100, 200]);
    });

    test('the bundled list has the addresses of its files, in sort order', async () => {
        serve({'bundled-templates/templates.json': BUNDLED_INDEX});
        const list = await fetchBundledTemplates();
        expect(list.map(entry => entry.name)).toEqual(['Star Tracker', 'Video Viewer']);
        expect(list[1]).toMatchObject({sitchUrl: BUNDLE + 'aaaaaaaaaaaaaaaa.json',
            screenshotUrl: BUNDLE + 'bbbbbbbbbbbbbbbb.jpg', bundled: true});
        expect(list[0].screenshotUrl).toBeNull();
    });

    test('the main site (S3) reads only its own list', async () => {
        deployment('s3');
        expect([hasServerBackedSaves(), usesBundledTemplates()]).toEqual([true, false]);
        serve({'metadata.php?templates=1': SERVER_LIST});
        expect((await fetchStartScreenTemplates()).map(entry => entry.name)).toEqual(['Match Skyline', 'Star Tracker']);
        expect(requests.every(url => !url.includes('bundled-templates'))).toBe(true);
    });

    test('a server that saves to its own disk shows its own templates and the bundled ones', async () => {
        deployment('disk');
        expect([hasServerBackedSaves(), usesBundledTemplates()]).toEqual([true, true]);
        serve({'metadata.php?templates=1': SERVER_LIST, 'bundled-templates/templates.json': BUNDLED_INDEX});
        expect((await fetchStartScreenTemplates()).map(entry => entry.name)).toEqual(['Match Skyline', 'Video Viewer', 'Star Tracker']);
    });

    test('with no server saves, only the bundled templates, and no request to a server', async () => {
        deployment('none');
        expect([hasServerBackedSaves(), usesBundledTemplates()]).toEqual([false, true]);
        serve({'bundled-templates/templates.json': BUNDLED_INDEX});
        expect((await fetchStartScreenTemplates()).map(entry => entry.name)).toEqual(['Star Tracker', 'Video Viewer']);
        expect(requests).toEqual([BUNDLE + 'templates.json']);
        // A build with no copy has no bundled templates, and that is not an error.
        forgetBundledTemplateIndex();
        serve({'bundled-templates/templates.json': json({}, 404)});
        expect(await fetchStartScreenTemplates()).toEqual([]);
    });

    test('"?template=<name>" finds a bundled template, with its entry', async () => {
        deployment('none');
        serve({'bundled-templates/templates.json': BUNDLED_INDEX});
        const found = await findTemplateByName('Video Viewer');
        expect(found).toMatchObject({name: 'Video Viewer', userID: 99999999, bundled: {sitchUrl: BUNDLE + 'aaaaaaaaaaaaaaaa.json'}});
        expect(await findTemplateByName('Not There')).toBeNull();
    });
});

describe('the stored files of a bundled template', () => {
    const OBJECT = 'object.php?ref=';

    test('the server comes first; the copy is used when the server cannot resolve the reference', async () => {
        deployment('disk');
        serve({[OBJECT]: json({}, 404), 'bundled-templates/templates.json': BUNDLED_INDEX});
        const resolved = await resolveSitrecReference(CATALOG_REF, {force: true});
        expect(resolved.url).toBe(BUNDLE + 'd928cb3f665ed92f.parquet');
        expect(requests.map(url => url.includes(OBJECT) ? 'server' : 'copy')).toEqual(['server', 'copy']);
    });

    test('after the page read the index of the copy, the copy comes first, with no request', async () => {
        deployment('none');
        serve({'bundled-templates/templates.json': BUNDLED_INDEX});
        await fetchBundledTemplates();
        requests.length = 0;
        expect((await resolveSitrecReference(CATALOG_REF, {force: true})).url).toBe(BUNDLE + 'd928cb3f665ed92f.parquet');
        expect(requests).toEqual([]);
    });

    test('a reference that the copy does not have fails as before', async () => {
        deployment('disk');
        serve({[OBJECT]: json({}, 404), 'bundled-templates/templates.json': BUNDLED_INDEX});
        await expect(resolveSitrecReference('sitrec://5/other.mp4', {force: true})).rejects.toThrow('HTTP 404');
    });

    test('the main site (S3) never reads the copy', async () => {
        deployment('s3');
        serve({[OBJECT]: json({}, 404)});
        await expect(resolveSitrecReference(CATALOG_REF, {force: true})).rejects.toThrow('HTTP 404');
        expect(requests.every(url => url.includes(OBJECT))).toBe(true);
    });
});
