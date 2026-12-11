// The report of hosted models newer than the ones the server's tiers offer
// (sitrecServer/ai_model_check.php). The provider is never called here: the report takes a
// stand-in for the model-list request.
const {spawnSync} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SERVER_DIR = path.resolve(__dirname, '..', 'sitrecServer');
const phpCli = spawnSync('php', ['-v'], {encoding: 'utf8'}).status === 0 ? 'php' : null;

(phpCli ? describe : describe.skip)('ai_model_check.php', () => {
    let tmp;
    beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sitrec-model-check-')); });
    afterEach(() => { fs.rmSync(tmp, {recursive: true, force: true}); });

    // Run PHP with ai_model_check.php loaded and its own temp folder, and return the JSON of
    // the last expression. `env` sets the provider keys.
    function php(code, env = {}) {
        const result = spawnSync(phpCli, ['-d', 'display_errors=stderr', '-d', `sys_temp_dir=${tmp}`, '-r',
            `require '${SERVER_DIR}/ai_model_check.php'; ${code}`],
            {encoding: 'utf8', env: {PATH: process.env.PATH, ...env}});
        expect(result.stderr).toBe('');
        return JSON.parse(result.stdout);
    }

    test('the family and version of a model id, as the browser reads them', () => {
        const ids = ['claude-haiku-5-5', 'claude-opus-5', 'claude-haiku-4-5-20251001', 'gpt-6-luna',
            'gpt-6.1-terra', 'gpt-5.4-2026-03-05', 'openai/gpt-5-mini', 'o3', 'chat-latest'];
        expect(php(`echo json_encode(array_map('modelVersionOf', json_decode('${JSON.stringify(ids)}', true)));`))
            .toEqual([
                {family: 'claude-haiku', version: 5.5},
                {family: 'claude-opus', version: 5},
                {family: 'claude-haiku', version: 4.5},
                {family: 'gpt|-luna', version: 6},
                {family: 'gpt|-terra', version: 6.1},
                {family: 'gpt|', version: 5.4},
                {family: 'gpt|-mini', version: 5},
                null,
                null,
            ]);
    });

    test('a newer version of an offered model is named; a new family and an older version are not', () => {
        const offered = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'gpt-6-luna', 'gpt-6.1-terra'];
        const listed = ['claude-haiku-6', 'claude-haiku-5-5', 'claude-haiku-4-5-20251001', 'claude-haiku-4-5',
            'claude-fable-5-2', 'claude-sonnet-5-6', 'claude-sonnet-5-6-20270101', 'claude-sonnet-6',
            'gpt-6.2-luna', 'gpt-6.2-sol', 'gpt-6-terra'];
        expect(php(`echo json_encode(newerModelsThan(json_decode('${JSON.stringify(offered)}', true), `
            + `json_decode('${JSON.stringify(listed)}', true)));`)).toEqual({
            'claude-haiku-5-5': ['claude-haiku-6'],
            // Newest first, and a dated snapshot is named by its shorter alias.
            'claude-sonnet-5-5': ['claude-sonnet-6', 'claude-sonnet-5-6'],
            'gpt-6-luna': ['gpt-6.2-luna'],
        });
    });

    // A stand-in for the model-list request that counts its calls in a file, because each
    // php() call is a new process.
    const FAKE_FETCH = (lists) => `$fetch = function ($provider, $key) {
        $count = sys_get_temp_dir() . '/calls';
        file_put_contents($count, ((int)@file_get_contents($count)) + 1);
        $lists = json_decode('${JSON.stringify(lists)}', true);
        return $lists[$provider];
    };`;
    const calls = () => Number(fs.readFileSync(path.join(tmp, 'calls'), 'utf8'));
    const KEYS = {ANTHROPIC_API: 'fixture-anthropic-key', OPENAI_API: 'fixture-openai-key'};

    test('the report: newer models by provider, and a provider whose key cannot list models', () => {
        const report = php(FAKE_FETCH({
            anthropic: {ids: ['claude-haiku-6', 'claude-opus-5-5']},
            openai: {error: 'the key cannot list models (HTTP 403)'},
        }) + 'echo json_encode(newerHostedModelsReport($fetch, 1000000));', KEYS);
        expect(report.checkedAt).toBe(1000000);
        expect(report.providers).toEqual({
            anthropic: {newer: {'claude-haiku-5-5': ['claude-haiku-6']}},
            openai: {error: 'the key cannot list models (HTTP 403)'},
        });
        expect(calls()).toBe(2);
    });

    test('a provider with no key is not asked', () => {
        const report = php(FAKE_FETCH({anthropic: {ids: []}, openai: {ids: []}})
            + 'echo json_encode(newerHostedModelsReport($fetch, 1000000));', {ANTHROPIC_API: 'fixture-anthropic-key'});
        expect(Object.keys(report.providers)).toEqual(['anthropic']);
        expect(calls()).toBe(1);
    });

    test('asked at most once a day, and again at once when the keys change', () => {
        const run = (now, env) => php(FAKE_FETCH({anthropic: {ids: []}, openai: {ids: []}})
            + `echo json_encode(newerHostedModelsReport($fetch, ${now}));`, env);
        run(1000000, KEYS);
        expect(calls()).toBe(2);
        run(1000000 + 86399, KEYS);
        expect(calls()).toBe(2);                 // from the cache
        run(1000000 + 86400, KEYS);
        expect(calls()).toBe(4);                 // a day later
        run(1000000 + 86401, {ANTHROPIC_API: 'fixture-anthropic-key'});
        expect(calls()).toBe(5);                 // a key removed: a new check, of one provider
    });

    test('the cache holds no key', () => {
        php(FAKE_FETCH({anthropic: {ids: []}, openai: {ids: []}})
            + 'echo json_encode(newerHostedModelsReport($fetch, 1000000));', KEYS);
        const cache = fs.readFileSync(path.join(tmp, 'sitrec_model_check.json'), 'utf8');
        expect(cache).not.toMatch(/fixture-/);
    });
});
