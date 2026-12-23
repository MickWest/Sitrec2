const {spawn, spawnSync} = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

// chatbot.php against a local mock of each provider it can call. chatbot.php runs under
// php-cgi with the real model table (ai_models.php) and stub login and logging. The copy
// under test has each hosted provider's address replaced by the mock's, so the mock sees
// the exact request: address, headers and body.
//
// Two groups of tests:
// - Groq and Grok send the same request as before they shared one function.
// - The site's own model server, set by the LLM_ settings in shared.env.
//
// These tests need a loopback port, so they fail inside a sandbox that blocks one.
const SERVER_DIR = path.resolve(__dirname, '..', 'sitrecServer');
const phpCgi = spawnSync('php-cgi', ['-v'], {encoding: 'utf8'}).status === 0 ? 'php-cgi' : null;

// Not key-shaped on purpose: tests/ is published, and the bundle secret audit blocks a
// deploy on anything that looks like a real provider key.
const GROQ_KEY = 'fixture-groq-server-key-0123';
const GROK_KEY = 'fixture-grok-server-key-4567';
const ANTHROPIC_KEY = 'fixture-anthropic-server-key-89';
const OPENAI_KEY = 'fixture-openai-server-key-1011';

const HOSTED_URLS = {
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    grok: 'https://api.x.ai/v1/chat/completions',
    anthropic: 'https://api.anthropic.com/v1/messages',
    openai: 'https://api.openai.com/v1/chat/completions',
};

// The real model table and everything it loads, so the model list is tested as it runs.
const REAL_FILES = ['ai_models.php', 'ai_endpoint.php', 'curlGetRequest.php', 'audit.php',
    'agentToolTypes.json', 'chatbotSystemPrompt.txt'];

const STUBS = {
    'config.php': '<?php\n',
    'config_paths.php': "<?php $APP_PATH = '';\n",
    'user.php': `<?php
function getUserInfo() {
    return ['user_id' => (int)getenv('TEST_USER_ID'),
            'user_groups' => json_decode(getenv('TEST_USER_GROUPS') ?: '[]', true)];
}
`,
    'ai_log.php': `<?php
function logAIRequest(...$args) { return null; }
function recordAISpend(...$args) {}
function recordDailyStats(...$args) {}
function normalizeAIUsage(...$args) { return null; }
function emptyAIUsage() { return []; }
function addAIUsage($into, $add) { return $into; }
`,
};

function toolCallReply(fn, args) {
    return {choices: [{finish_reason: 'tool_calls', message: {content: null, tool_calls: [
        {id: 'call_1', type: 'function', function: {name: fn, arguments: JSON.stringify(args)}},
    ]}}]};
}
const TEXT_REPLY = {choices: [{finish_reason: 'stop', message: {content: 'All set.'}}]};
const ANTHROPIC_TEXT_REPLY = {content: [{type: 'text', text: 'All set.'}], stop_reason: 'end_turn',
    usage: {input_tokens: 10, output_tokens: 3}};

const TURN = {
    prompt: 'make the terrain taller',
    history: [{role: 'user', text: 'make the terrain taller'}],
    sitrecDoc: {pointCameraAt: 'Point the camera at a target. Parameters: target (string)'},
    menuSummary: {terrain: ['Elevation Scale (number)']},
    dateTime: '2026-12-10T12:00:00-08:00',
    simDateTime: '2026-12-10T20:00:00Z',
};

(phpCgi ? describe : describe.skip)('chatbot.php provider requests', () => {
    let server;
    let port;
    let seen;      // every request the mock received
    let replies;   // what the mock answers next, per path; TEXT_REPLY when empty
    let root;
    let script;
    let logFile;

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
                let parsed = null;
                try { parsed = JSON.parse(body); } catch (e) { parsed = body; }
                seen.push({method: req.method, path: req.url, headers: req.headers, body: parsed});
                const queue = replies[req.url] || [];
                const reply = queue.length ? queue.shift() : {status: 200, json: TEXT_REPLY};
                const send = () => {
                    if (res.destroyed) return;
                    res.writeHead(reply.status, {'Content-Type': 'application/json'});
                    res.end(typeof reply.json === 'string' ? reply.json : JSON.stringify(reply.json));
                };
                if (reply.delayMs) setTimeout(send, reply.delayMs); else send();
            });
        });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        port = server.address().port;
    });

    afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    beforeEach(() => {
        seen = [];
        replies = {};
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'sitrec-chatbot-endpoint-'));
        for (const dir of ['sitrecServer', 'tmp']) {
            fs.mkdirSync(path.join(root, dir));
        }
        script = path.join(root, 'sitrecServer/chatbot.php');
        let source = fs.readFileSync(path.join(SERVER_DIR, 'chatbot.php'), 'utf8');
        for (const [provider, url] of Object.entries(HOSTED_URLS)) {
            expect(source.split(url)).toHaveLength(2);
            source = source.replace(url, `http://127.0.0.1:${port}/hosted/${provider}`);
        }
        fs.writeFileSync(script, source);
        for (const name of REAL_FILES) {
            fs.copyFileSync(path.join(SERVER_DIR, name), path.join(root, 'sitrecServer', name));
        }
        for (const [name, content] of Object.entries(STUBS)) {
            fs.writeFileSync(path.join(root, 'sitrecServer', name), content);
        }
        logFile = path.join(root, 'php.log');
    });

    afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

    // Asynchronous, so this process's mock can answer while PHP waits for it.
    function runChatbot({method = 'POST', query = '', body = null, userId = 42, groups = [3],
        env: extraEnv = {}, browserHeaders = {}, phpIni = []} = {}) {
        const input = body === null ? '' : JSON.stringify(body);
        const env = {
            ...process.env,
            // sys_get_temp_dir() follows TMPDIR, which keeps the rate-limit files in the fixture.
            TMPDIR: path.join(root, 'tmp'),
            REDIRECT_STATUS: '1',
            REQUEST_METHOD: method,
            SCRIPT_FILENAME: script,
            QUERY_STRING: query,
            CONTENT_TYPE: 'application/json',
            CONTENT_LENGTH: String(Buffer.byteLength(input)),
            TEST_USER_ID: String(userId),
            TEST_USER_GROUPS: JSON.stringify(groups),
            GROQ_API: GROQ_KEY,
            GROK_API: GROK_KEY,
            NO_PROXY: '*',
            no_proxy: '*',
            ...extraEnv,
        };
        // A proxy setting would send the loopback requests elsewhere, and under CGI an
        // HTTP_PROXY variable is also read as a request header.
        for (const name of ['http_proxy', 'HTTP_PROXY', 'https_proxy', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY',
            'HTTP_COOKIE', 'HTTP_AUTHORIZATION', 'AUTH_MODE', 'AUDIT_LOG_ENABLED', 'SITREC_TRACK_STATS',
            'OPENAI_API', 'ANTHROPIC_API', 'GEMINI_API']) {
            if (!(name in extraEnv)) delete env[name];
        }
        // What the browser sent, as CGI presents request headers.
        for (const [name, value] of Object.entries(browserHeaders)) {
            env['HTTP_' + name.toUpperCase().replace(/-/g, '_')] = value;
        }
        const args = ['-d', 'display_errors=0', '-d', 'log_errors=1', '-d', 'error_log=' + logFile,
            '-d', 'opcache.enable=0', ...phpIni.flatMap((setting) => ['-d', setting])];
        return new Promise((resolve, reject) => {
            const child = spawn(phpCgi, args, {env});
            let stdout = '';
            child.stdout.on('data', (chunk) => { stdout += chunk; });
            child.on('error', reject);
            child.on('close', () => {
                const split = stdout.search(/\r?\n\r?\n/);
                const head = stdout.slice(0, split);
                const text = stdout.slice(split).trim();
                let json = null;
                try { json = JSON.parse(text); } catch (e) { json = null; }
                const statusMatch = head.match(/^Status:\s*(\d+)/mi);
                const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
                resolve({head, text, json, status: statusMatch ? Number(statusMatch[1]) : 200, log});
            });
            child.stdin.end(input);
        });
    }

    function chat(provider, model, options = {}) {
        return runChatbot({...options, body: {...TURN, provider, model, ...(options.extraBody || {})}});
    }

    describe('Groq and Grok send the same request as before they shared one function', () => {
        const CASES = [
            ['groq', 'llama-3.3-70b-versatile', GROQ_KEY, 'max_completion_tokens', 'Groq'],
            ['grok', 'grok-4-fast', GROK_KEY, 'max_tokens', 'Grok'],
        ];

        test.each(CASES)('%s: address, headers and body', async (provider, model, key, limitField) => {
            const {json, status, log} = await chat(provider, model);
            expect(status).toBe(200);
            expect(json.text).toBe('All set.');
            expect(seen).toHaveLength(1);
            const request = seen[0];
            expect(request.method).toBe('POST');
            expect(request.path).toBe(`/hosted/${provider}`);
            expect(request.headers.authorization).toBe(`Bearer ${key}`);
            expect(request.headers['content-type']).toBe('application/json');
            expect(Object.keys(request.body).sort()).toEqual(
                ['messages', 'model', 'temperature', 'tool_choice', 'tools', limitField].sort());
            expect(request.body.model).toBe(model);
            expect(request.body.tool_choice).toBe('auto');
            expect(request.body.temperature).toBe(0.2);
            expect(request.body[limitField]).toBe(1024);
            expect(request.body.messages[0].role).toBe('system');
            expect(request.body.messages[0].content).toMatch(/Sitrec/);
            expect(request.body.messages.slice(1)).toEqual([{role: 'user', content: 'make the terrain taller'}]);
            expect(request.body.tools.map((t) => t.function.name)).toContain('pointCameraAt');
            expect(log).not.toMatch(/Warning|Fatal|Deprecated/);
        });

        test.each(CASES)('%s: a tool call reaches the browser as an action', async (provider, model) => {
            replies[`/hosted/${provider}`] = [{status: 200, json: toolCallReply('pointCameraAt', {target: 'moon'})}];
            const {json} = await chat(provider, model);
            expect(json.apiCalls).toEqual([{fn: 'pointCameraAt', args: {target: 'moon'}}]);
            expect(json.debug).toMatchObject({provider, model, hasToolCalls: true, toolCallCount: 1, httpCode: 200});
        });

        test.each(CASES)('%s: a provider error is shown with the provider name', async (provider, model, key, limitField, name) => {
            replies[`/hosted/${provider}`] = [{status: 400, json: {error: {message: 'model is busy'}}}];
            const {json} = await chat(provider, model);
            expect(json.text).toBe(`${name} API error: model is busy`);
            expect(json.apiCalls).toEqual([]);
            expect(json.debug).toMatchObject({provider, httpCode: 400, error: {message: 'model is busy'}});
        });
    });

    describe('hosted Anthropic', () => {
        const MODEL = 'claude-haiku-5-5';
        const anthropic = (options = {}) => chat('anthropic', options.model || MODEL,
            {...options, env: {ANTHROPIC_API: ANTHROPIC_KEY, ...(options.env || {})}});

        test('address, headers and body', async () => {
            replies['/hosted/anthropic'] = [{status: 200, json: ANTHROPIC_TEXT_REPLY}];
            const {json, log} = await anthropic();
            expect(json.text).toBe('All set.');
            expect(seen).toHaveLength(1);
            const request = seen[0];
            expect(request.path).toBe('/hosted/anthropic');
            expect(request.headers['x-api-key']).toBe(ANTHROPIC_KEY);
            expect(request.headers['anthropic-version']).toBe('2023-06-01');
            expect(request.headers['content-type']).toBe('application/json');
            expect(request.headers.authorization).toBeUndefined();
            expect(Object.keys(request.body).sort()).toEqual(
                ['max_tokens', 'messages', 'model', 'output_config', 'system', 'tools']);
            expect(request.body.model).toBe(MODEL);
            // Thinking counts toward this limit, so it must leave room for a reply.
            expect(request.body.max_tokens).toBe(4096);
            expect(request.body.output_config).toEqual({effort: 'medium'});
            // Claude 5.5 models reject a sampling setting and a manual thinking budget.
            expect(request.body).not.toHaveProperty('temperature');
            expect(request.body).not.toHaveProperty('thinking');
            expect(request.body.system[0]).toMatchObject({type: 'text', cache_control: {type: 'ephemeral'}});
            expect(request.body.messages).toEqual([{role: 'user', content: [
                {type: 'text', text: 'make the terrain taller', cache_control: {type: 'ephemeral'}}]}]);
            expect(request.body.tools.map((t) => t.name)).toContain('pointCameraAt');
            expect(json.debug).toMatchObject({provider: 'anthropic', model: MODEL, httpCode: 200});
            expect(log).not.toMatch(/Warning|Fatal|Deprecated/);
        });

        test('a reply that starts with a thinking block keeps its text and tool call', async () => {
            replies['/hosted/anthropic'] = [{status: 200, json: {content: [
                {type: 'thinking', thinking: '', signature: 'sig'},
                {type: 'text', text: 'Pointing at the Moon.'},
                {type: 'tool_use', id: 'tu_1', name: 'pointCameraAt', input: {target: 'moon'}},
            ], stop_reason: 'tool_use', usage: {input_tokens: 10, output_tokens: 30}}}];
            const {json} = await anthropic();
            expect(json.text).toBe('Pointing at the Moon.');
            expect(json.apiCalls).toEqual([{fn: 'pointCameraAt', args: {target: 'moon'}}]);
        });

        test('a refusal says so, and runs no action', async () => {
            replies['/hosted/anthropic'] = [{status: 200, json: {content: [
                {type: 'tool_use', id: 'tu_1', name: 'pointCameraAt', input: {target: 'moon'}},
            ], stop_reason: 'refusal', stop_details: {category: 'general_harms'},
            usage: {input_tokens: 10, output_tokens: 5}}}];
            const {json} = await anthropic();
            expect(json.text).toBe('The model declined this request. Try different wording, or choose another AI model.');
            expect(json.apiCalls).toEqual([]);
            expect(json.debug).toMatchObject({error: 'refusal', refusalCategory: 'general_harms', stopReason: 'refusal'});
        });

        test('a tool call cut off by the output limit is not run', async () => {
            replies['/hosted/anthropic'] = [{status: 200, json: {content: [
                {type: 'tool_use', id: 'tu_1', name: 'pointCameraAt', input: {}},
            ], stop_reason: 'max_tokens', usage: {input_tokens: 10, output_tokens: 4096}}}];
            const {json} = await anthropic();
            expect(json.apiCalls).toEqual([]);
            expect(json.text).toMatch(/cut off before I could finish the action/);
            expect(json.debug).toMatchObject({error: 'truncated_tool_call'});
        });

        test('a reply that used the whole limit on thinking says so', async () => {
            replies['/hosted/anthropic'] = [{status: 200, json: {content: [
                {type: 'thinking', thinking: '', signature: 'sig'},
            ], stop_reason: 'max_tokens', usage: {input_tokens: 10, output_tokens: 4096}}}];
            const {json} = await anthropic();
            expect(json.text).toBe('The model used its whole output allowance before it answered. Please try a shorter request.');
            expect(json.debug).toMatchObject({error: 'no_text'});
        });

        test('an action goes to the browser, and its continuation returns to Anthropic', async () => {
            replies['/hosted/anthropic'] = [
                {status: 200, json: {content: [{type: 'tool_use', id: 'tu_1', name: 'pointCameraAt', input: {target: 'moon'}}],
                    stop_reason: 'tool_use', usage: {input_tokens: 10, output_tokens: 20}}},
                {status: 200, json: ANTHROPIC_TEXT_REPLY},
            ];
            const env = {ANTHROPIC_API: ANTHROPIC_KEY};
            const first = await anthropic();
            expect(first.json.apiCalls).toEqual([{fn: 'pointCameraAt', args: {target: 'moon'}}]);
            const second = await runChatbot({env, body: {
                continueSession: true,
                continuationToken: first.json.continuationToken,
                toolResults: [{fn: 'pointCameraAt', args: {target: 'moon'}, result: {success: true}}],
            }});
            expect(second.log).not.toMatch(/Fatal|Warning/);
            expect(second.json.text).toBe('All set.');
            expect(second.json.debug.sessionContinued).toBe(true);
            expect(seen).toHaveLength(2);
            expect(seen[1].body).toMatchObject({model: MODEL, max_tokens: 4096, output_config: {effort: 'medium'}});
        });

        test('a provider error is shown with the provider name', async () => {
            replies['/hosted/anthropic'] = [{status: 529, json: {error: {type: 'overloaded_error', message: 'Overloaded'}}}];
            const {json} = await anthropic();
            expect(json.text).toBe('Anthropic API error: Overloaded');
            expect(json.debug).toMatchObject({provider: 'anthropic', httpCode: 529});
        });

        test('the browser\'s Authorization header never goes to a hosted provider', async () => {
            await anthropic({browserHeaders: {Authorization: 'Basic c2l0ZTpzZWNyZXQ='}});
            await chat('openai', 'gpt-6-luna', {env: {OPENAI_API: OPENAI_KEY},
                browserHeaders: {Authorization: 'Basic c2l0ZTpzZWNyZXQ='}});
            await chat('groq', 'llama-3.3-70b-versatile', {browserHeaders: {Authorization: 'Basic c2l0ZTpzZWNyZXQ='}});
            expect(seen).toHaveLength(3);
            expect(seen[0].headers.authorization).toBeUndefined();
            expect(seen[1].headers.authorization).toBe(`Bearer ${OPENAI_KEY}`);
            expect(seen[2].headers.authorization).toBe(`Bearer ${GROQ_KEY}`);
        });
    });

    describe('hosted OpenAI', () => {
        const openai = (model = 'gpt-6-luna') => chat('openai', model, {env: {OPENAI_API: OPENAI_KEY}});

        test('Luna stays within 128 tools across discovery and a browser continuation', async () => {
            const {buildToolSet, enableSpecialistTools} = require('../src/CDirectLLMClient');
            // More than 128 ordinary functions, even without menus or named specialists.
            const sitrecDoc = Object.fromEntries(Array.from({length: 150}, (_, i) => [`tool${i}`, 'Test.']));
            sitrecDoc.createWalker = 'Create a walker. Parameters: speed (number)';
            const {tools, specialistTools} = buildToolSet(sitrecDoc, {});
            const names = Object.keys(specialistTools);
            const initial = tools.map(t => t.function.name);
            const discover = batch => ({status: 200, json: toolCallReply('discoverSpecialistTools', {names: batch})});
            const first = names.slice(1);
            const second = ['createWalker', 'createWalker', 'unknown'];
            replies['/hosted/openai'] = [
                discover(first), // Even a model that ignores maxItems must not break the next round.
                {status: 200, json: toolCallReply(first[0], {})},
                discover(second),
                {status: 200, json: TEXT_REPLY},
            ];
            const env = {OPENAI_API: OPENAI_KEY};
            const {json} = await chat('openai', 'gpt-6-luna', {env, extraBody: {sitrecDoc}});
            expect(json.apiCalls).toMatchObject([{fn: first[0]}]);
            const resumed = await runChatbot({env, body: {
                continueSession: true, continuationToken: json.continuationToken,
                toolResults: [{fn: first[0], result: {success: true}}],
            }});
            expect(resumed.json.text).toBe('All set.');
            const sent = seen.map(request => request.body.tools.map(t => t.function.name));
            expect(sent[0]).toEqual(initial);
            const batch = enableSpecialistTools({names: first}, specialistTools, tools);
            expect(batch.deferred.length).toBeGreaterThan(0);
            expect(sent[1]).toEqual(tools.map(t => t.function.name));
            expect(sent[2]).toEqual(sent[1]);
            const next = enableSpecialistTools({names: second}, specialistTools, tools);
            expect(next).toMatchObject({enabled: ['createWalker'], unloaded: [first[0]], unknown: ['unknown']});
            expect(sent[3]).toEqual(tools.map(t => t.function.name));
            expect(sent[3]).toContain('createWalker');
            for (const names of sent) {
                expect(names.length).toBeLessThanOrEqual(128);
                expect(new Set(names).size).toBe(names.length);
                expect(names).toEqual(expect.arrayContaining(initial));
            }
        });

        test('a GPT-6 model: effort "none" with tools, no temperature, max_completion_tokens', async () => {
            const {json, log} = await openai();
            expect(json.text).toBe('All set.');
            expect(seen).toHaveLength(1);
            const request = seen[0];
            expect(request.path).toBe('/hosted/openai');
            expect(request.headers.authorization).toBe(`Bearer ${OPENAI_KEY}`);
            expect(Object.keys(request.body).sort()).toEqual(
                ['max_completion_tokens', 'messages', 'model', 'reasoning_effort', 'tool_choice', 'tools']);
            expect(request.body.reasoning_effort).toBe('none');
            expect(request.body.max_completion_tokens).toBe(2048);
            expect(log).not.toMatch(/Warning|Fatal|Deprecated/);
        });

        test('a 400 that names the effort value to use is retried once with it', async () => {
            const message = "Function tools with reasoning_effort are not supported for gpt-6-luna in "
                + "/v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'minimal'.";
            replies['/hosted/openai'] = [{status: 400, json: {error: {message}}}, {status: 200, json: TEXT_REPLY}];
            const {json} = await openai();
            expect(json.text).toBe('All set.');
            expect(seen.map((r) => r.body.reasoning_effort)).toEqual(['none', 'minimal']);
        });

        test('no retry when the 400 asks for the value already sent, or names none', async () => {
            replies['/hosted/openai'] = [{status: 400, json: {error: {message: "set reasoning_effort to 'none'"}}}];
            let {json} = await openai();
            expect(seen).toHaveLength(1);
            expect(json.text).toBe("OpenAI API error: set reasoning_effort to 'none'");

            seen = [];
            replies['/hosted/openai'] = [{status: 400, json: {error: {message: 'model is busy'}}}];
            ({json} = await openai());
            expect(seen).toHaveLength(1);
            expect(json.text).toBe('OpenAI API error: model is busy');
        });
    });

    describe("the site's own model server", () => {
        const BROWSER_AUTH = 'Basic c2l0ZTpzZWNyZXQ=';
        const llm = (extra = {}) => ({
            LLM_BASE_URL: `http://127.0.0.1:${port}/llm/v1`,
            LLM_MODELS: 'qwen4:35b-a3b=Qwen4 35B,gpt-oss:20b',
            ...extra,
        });
        const listModels = (options) => runChatbot({method: 'GET', query: 'fetchModels=1', ...options});
        const endpointModels = (json) => json.models.filter((m) => m.provider === 'endpoint');

        test('with no LLM_BASE_URL the model list is as before', async () => {
            const {json} = await listModels();
            expect(endpointModels(json)).toEqual([]);
            expect(json.models[0]).toMatchObject({provider: 'groq'});
        });

        test('its models come first, with their labels, for every logged-in user', async () => {
            const {json} = await listModels({env: llm()});
            expect(json.models.slice(0, 2)).toEqual([
                {provider: 'endpoint', model: 'qwen4:35b-a3b', label: 'Qwen4 35B'},
                {provider: 'endpoint', model: 'gpt-oss:20b', label: 'gpt-oss:20b'},
            ]);
            // A user signed in by certificate can have no group, and is still logged in.
            const noGroup = await listModels({env: llm(), userId: 77, groups: []});
            expect(endpointModels(noGroup.json)).toHaveLength(2);
        });

        test('a logged-out user does not see them, and is told to log in', async () => {
            const {json} = await listModels({env: llm(), userId: 0, groups: []});
            expect(json.models).toEqual([]);
            const reply = await chat('endpoint', 'gpt-oss:20b', {env: llm(), userId: 0, groups: []});
            expect(reply.json.debug).toEqual({error: 'login_required'});
            expect(seen).toEqual([]);
        });

        test('LLM_GROUPS limits them to those groups', async () => {
            const env = llm({LLM_GROUPS: '14, 19'});
            expect(endpointModels((await listModels({env, groups: [14]})).json)).toHaveLength(2);
            expect(endpointModels((await listModels({env, groups: [2, 9]})).json)).toEqual([]);
            const refused = await chat('endpoint', 'gpt-oss:20b', {env, groups: [2]});
            expect(refused.status).toBe(403);
            expect(refused.json.debug).toEqual({error: 'model_not_allowed'});
            expect(seen).toEqual([]);
        });

        test('a model that LLM_MODELS does not name is refused', async () => {
            const {status, json} = await chat('endpoint', 'llama3.3:70b', {env: llm()});
            expect(status).toBe(403);
            expect(json.debug).toEqual({error: 'model_not_allowed'});
            expect(seen).toEqual([]);
        });

        test('openai format: the request', async () => {
            const {json, log} = await chat('endpoint', 'qwen4:35b-a3b', {env: llm()});
            expect(json.text).toBe('All set.');
            expect(json.debug).toMatchObject({provider: 'endpoint', model: 'qwen4:35b-a3b', httpCode: 200});
            expect(seen).toHaveLength(1);
            const request = seen[0];
            expect(request.path).toBe('/llm/v1/chat/completions');
            expect(request.headers['content-type']).toBe('application/json');
            expect(request.headers.authorization).toBeUndefined();
            expect(Object.keys(request.body).sort()).toEqual(['max_tokens', 'messages', 'model', 'tools']);
            expect(request.body.model).toBe('qwen4:35b-a3b');
            expect(request.body.max_tokens).toBe(4096);
            expect(request.body.messages[0].role).toBe('system');
            expect(request.body.messages.slice(1)).toEqual([{role: 'user', content: 'make the terrain taller'}]);
            expect(request.body.tools.map((t) => t.function.name)).toContain('pointCameraAt');
            expect(log).not.toMatch(/Warning|Fatal|Deprecated|model server/);
        });

        test('a full path to /chat/completions is used as given, and LLM_MAX_TOKENS sets the limit', async () => {
            await chat('endpoint', 'gpt-oss:20b', {env: llm({
                LLM_BASE_URL: `http://127.0.0.1:${port}/gateway/chat/completions/`, LLM_MAX_TOKENS: '2000'})});
            expect(seen[0].path).toBe('/gateway/chat/completions');
            expect(seen[0].body.max_tokens).toBe(2000);
        });

        test('openai format: LLM_API_KEY is sent as a bearer token', async () => {
            await chat('endpoint', 'gpt-oss:20b', {env: llm({LLM_API_KEY: 'fixture-endpoint-key-42'})});
            expect(seen[0].headers.authorization).toBe('Bearer fixture-endpoint-key-42');
            expect(seen[0].headers['x-api-key']).toBeUndefined();
        });

        test('anthropic format: the request and the reply', async () => {
            replies['/llm/v1/messages'] = [{status: 200, json: ANTHROPIC_TEXT_REPLY}];
            const {json} = await chat('endpoint', 'qwen4:35b-a3b', {env: llm({
                LLM_FORMAT: 'anthropic', LLM_API_KEY: 'fixture-endpoint-key-42'})});
            expect(json.text).toBe('All set.');
            expect(json.debug).toMatchObject({provider: 'endpoint', model: 'qwen4:35b-a3b', httpCode: 200});
            const request = seen[0];
            expect(request.path).toBe('/llm/v1/messages');
            expect(request.headers['x-api-key']).toBe('fixture-endpoint-key-42');
            expect(request.headers['anthropic-version']).toBe('2023-06-01');
            expect(request.headers.authorization).toBeUndefined();
            expect(request.body.max_tokens).toBe(4096);
            expect(request.body.model).toBe('qwen4:35b-a3b');
            expect(request.body.tools.map((t) => t.name)).toContain('pointCameraAt');
        });

        test('a query tool is answered on the server, then the model replies', async () => {
            replies['/llm/v1/chat/completions'] = [
                {status: 200, json: toolCallReply('listMenus', {})},
                {status: 200, json: TEXT_REPLY},
            ];
            const {json} = await chat('endpoint', 'gpt-oss:20b', {env: llm()});
            expect(json.text).toBe('All set.');
            expect(json.apiCalls).toEqual([]);
            expect(seen).toHaveLength(2);
            expect(seen[1].body.messages.at(-1).content).toMatch(/\[Tool Results\]\nTool listMenus returned: \["terrain"\]/);
        });

        test('an action goes to the browser, and its continuation returns to the model server', async () => {
            replies['/llm/v1/chat/completions'] = [{status: 200, json: toolCallReply('pointCameraAt', {target: 'moon'})}];
            const first = await chat('endpoint', 'gpt-oss:20b', {env: llm()});
            expect(first.json.apiCalls).toEqual([{fn: 'pointCameraAt', args: {target: 'moon'}}]);
            expect(first.json.continuationToken).toMatch(/^[0-9a-f]{64}$/);

            const second = await runChatbot({env: llm(), body: {
                continueSession: true,
                continuationToken: first.json.continuationToken,
                toolResults: [{fn: 'pointCameraAt', args: {target: 'moon'}, result: {success: true}}],
            }});
            expect(second.json.text).toBe('All set.');
            expect(second.json.debug.sessionContinued).toBe(true);
            expect(seen).toHaveLength(2);
            expect(seen[1].path).toBe('/llm/v1/chat/completions');
            expect(seen[1].body.model).toBe('gpt-oss:20b');
        });

        describe('a failure says what happened, without the address or the error text', () => {
            const expectNoDetail = (json) => {
                expect(json.text).not.toMatch(/127\.0\.0\.1|localhost|:\d{2,5}\b|model is loading/);
                expect(JSON.stringify(json.debug)).not.toMatch(/127\.0\.0\.1|model is loading/);
                expect(json.apiCalls).toEqual([]);
            };

            test('an error reply', async () => {
                replies['/llm/v1/chat/completions'] = [{status: 500, json: {error: {message: 'model is loading'}}}];
                const {json, log} = await chat('endpoint', 'gpt-oss:20b', {env: llm()});
                expect(json.text).toBe("The site's model server could not answer this request (HTTP 500). The server log has the details.");
                expect(json.debug).toMatchObject({provider: 'endpoint', model: 'gpt-oss:20b', httpCode: 500, error: 'server_error'});
                expectNoDetail(json);
                expect(log).toMatch(/model server failed: server_error model=gpt-oss:20b http=500: the reply has an error message \(not logged\)/);
                // The server's own text can repeat the user's text, so the log never holds it.
                expect(log).not.toMatch(/model is loading/);
            });

            test('an error given as a plain string', async () => {
                replies['/llm/v1/chat/completions'] = [{status: 404, json: {error: 'model "gpt-oss:20b" not found'}}];
                const {json, log} = await chat('endpoint', 'gpt-oss:20b', {env: llm()});
                expect(json.debug.error).toBe('server_error');
                expect(log).toMatch(/http=404: the reply has an error message \(not logged\)/);
                expect(log).not.toMatch(/not found/);
            });

            test('a reply that is not JSON', async () => {
                replies['/llm/v1/chat/completions'] = [{status: 200, json: '<html>Sign in</html>'}];
                const {json} = await chat('endpoint', 'gpt-oss:20b', {env: llm()});
                expect(json.debug.error).toBe('server_error');
            });

            test('a JSON reply with no choices', async () => {
                replies['/llm/v1/chat/completions'] = [{status: 200, json: {status: 'ok'}}];
                const {json} = await chat('endpoint', 'gpt-oss:20b', {env: llm()});
                expect(json.debug.error).toBe('unreadable_reply');
                expect(json.text).toMatch(/cannot read/);
            });

            test('no server at the address', async () => {
                const {json, log} = await chat('endpoint', 'gpt-oss:20b', {env: llm({LLM_BASE_URL: 'http://127.0.0.1:1/v1'})});
                expect(json.text).toMatch(/^The site's model server did not answer\. /);
                expect(json.debug.error).toBe('transport_error');
                expectNoDetail(json);
                expect(log).toMatch(/model server failed: transport_error/);
            });

            test('LLM_TIMEOUT_SECONDS', async () => {
                replies['/llm/v1/chat/completions'] = [{status: 200, json: TEXT_REPLY, delayMs: 3000}];
                const started = Date.now();
                const {json} = await chat('endpoint', 'gpt-oss:20b', {env: llm({LLM_TIMEOUT_SECONDS: '1'})});
                expect(Date.now() - started).toBeLessThan(2800);
                expect(json.text).toMatch(/did not answer in time/);
                expect(json.debug.error).toBe('timeout');
                expectNoDetail(json);
            });

            // PHP's max_execution_time counts wall-clock time on Windows and on an Apple
            // Silicon Mac. Without allowTimeForProviderCall() this reply, slower than the
            // limit, ends the process with exit code 124 and no output. On Linux the limit
            // counts CPU time, so there this test passes either way.
            test("a reply slower than PHP's own time limit", async () => {
                replies['/llm/v1/chat/completions'] = [{status: 200, json: TEXT_REPLY, delayMs: 3500}];
                const {json, status} = await chat('endpoint', 'gpt-oss:20b',
                    {env: llm(), phpIni: ['max_execution_time=2']});
                expect(status).toBe(200);
                expect(json.text).toBe('All set.');
            });
        });

        describe("the browser's Authorization header (SR-17)", () => {
            const send = (env) => chat('endpoint', 'gpt-oss:20b', {env, browserHeaders: {Authorization: BROWSER_AUTH}});

            test('goes to the model server by default', async () => {
                await send(llm());
                expect(seen[0].headers.authorization).toBe(BROWSER_AUTH);
            });

            test('every call of the turn carries it, the continuation included', async () => {
                replies['/llm/v1/chat/completions'] = [
                    {status: 200, json: toolCallReply('listMenus', {})},
                    {status: 200, json: toolCallReply('pointCameraAt', {target: 'moon'})},
                ];
                const first = await send(llm());
                await runChatbot({env: llm(), browserHeaders: {Authorization: BROWSER_AUTH}, body: {
                    continueSession: true,
                    continuationToken: first.json.continuationToken,
                    toolResults: [{fn: 'pointCameraAt', args: {target: 'moon'}, result: {success: true}}],
                }});
                expect(seen).toHaveLength(3);
                for (const request of seen) expect(request.headers.authorization).toBe(BROWSER_AUTH);
            });

            test('LLM_FORWARD_AUTHORIZATION=false turns it off', async () => {
                await send(llm({LLM_FORWARD_AUTHORIZATION: 'false'}));
                expect(seen[0].headers.authorization).toBeUndefined();
            });

            test('openai format: LLM_API_KEY wins, and the log says so once', async () => {
                replies['/llm/v1/chat/completions'] = [
                    {status: 200, json: toolCallReply('listMenus', {})},
                    {status: 200, json: TEXT_REPLY},
                ];
                const {log} = await send(llm({LLM_API_KEY: 'fixture-endpoint-key-42'}));
                expect(seen).toHaveLength(2);
                for (const request of seen) expect(request.headers.authorization).toBe('Bearer fixture-endpoint-key-42');
                expect(log.match(/was not forwarded to the model server/g)).toHaveLength(1);
                expect(log).not.toContain(BROWSER_AUTH);
            });

            test('anthropic format: the key and the header both go', async () => {
                replies['/llm/v1/messages'] = [{status: 200, json: ANTHROPIC_TEXT_REPLY}];
                await send(llm({LLM_FORMAT: 'anthropic', LLM_API_KEY: 'fixture-endpoint-key-42'}));
                expect(seen[0].headers['x-api-key']).toBe('fixture-endpoint-key-42');
                expect(seen[0].headers.authorization).toBe(BROWSER_AUTH);
            });

            test('a hosted provider still never receives it while the model server is set', async () => {
                await chat('groq', 'llama-3.3-70b-versatile', {env: llm(), browserHeaders: {Authorization: BROWSER_AUTH}});
                expect(seen[0].path).toBe('/hosted/groq');
                expect(seen[0].headers.authorization).toBe(`Bearer ${GROQ_KEY}`);
            });
        });
    });
});

// parseModelEndpointSettings() on its own: every refusal, and what each setting becomes.
const phpCli = spawnSync('php', ['-v'], {encoding: 'utf8'}).status === 0 ? 'php' : null;

(phpCli ? describe : describe.skip)('the LLM_ settings', () => {
    function parse(settings) {
        const code = `require '${SERVER_DIR}/ai_endpoint.php';`
            + 'echo json_encode(parseModelEndpointSettings(json_decode(stream_get_contents(STDIN), true)));';
        const result = spawnSync(phpCli, ['-d', 'display_errors=stderr', '-r', code],
            {encoding: 'utf8', input: JSON.stringify(settings), env: {PATH: process.env.PATH}});
        expect(result.stderr).toBe('');
        return JSON.parse(result.stdout);
    }
    const BASE = {LLM_BASE_URL: 'http://ollama:11434/v1', LLM_MODELS: 'gpt-oss:20b'};

    test('no LLM_BASE_URL: off, and nothing to report', () => {
        expect(parse({})).toEqual([null, null]);
        expect(parse({LLM_BASE_URL: '  ', LLM_MODELS: 'x'})).toEqual([null, null]);
    });

    test('the defaults', () => {
        expect(parse(BASE)).toEqual([{
            chatURL: 'http://ollama:11434/v1/chat/completions',
            format: 'openai',
            apiKey: '',
            models: [{model: 'gpt-oss:20b', label: 'gpt-oss:20b'}],
            groups: null,
            timeoutSeconds: 120,
            maxTokens: 4096,
            forwardAuthorization: true,
        }, null]);
    });

    test('every setting', () => {
        const [endpoint, reason] = parse({
            LLM_BASE_URL: 'https://gateway.example.test/v1/',
            LLM_FORMAT: 'Anthropic',
            LLM_API_KEY: ' fixture-endpoint-key-42 ',
            LLM_MODELS: ' qwen4:35b-a3b = Qwen4 35B , gpt-oss:20b, qwen4:35b-a3b=again, a=b=c ',
            LLM_GROUPS: '14, 19',
            LLM_TIMEOUT_SECONDS: '900',
            LLM_MAX_TOKENS: '8000',
            LLM_FORWARD_AUTHORIZATION: 'OFF',
        });
        expect(reason).toBeNull();
        expect(endpoint).toEqual({
            chatURL: 'https://gateway.example.test/v1/messages',
            format: 'anthropic',
            apiKey: 'fixture-endpoint-key-42',
            models: [
                {model: 'qwen4:35b-a3b', label: 'Qwen4 35B'},
                {model: 'gpt-oss:20b', label: 'gpt-oss:20b'},
                {model: 'a', label: 'b=c'},
            ],
            groups: [14, 19],
            timeoutSeconds: 600,
            maxTokens: 8000,
            forwardAuthorization: false,
        });
    });

    test('a full path to the completion endpoint is used as given', () => {
        expect(parse({...BASE, LLM_BASE_URL: 'http://h/x/chat/completions'})[0].chatURL).toBe('http://h/x/chat/completions');
        expect(parse({...BASE, LLM_BASE_URL: 'http://h/x/messages', LLM_FORMAT: 'anthropic'})[0].chatURL).toBe('http://h/x/messages');
    });

    test.each([
        [{LLM_BASE_URL: 'ftp://h/v1'}, /LLM_BASE_URL must be an http or https address/],
        [{LLM_BASE_URL: 'ollama:11434/v1'}, /LLM_BASE_URL must be an http or https address/],
        [{LLM_BASE_URL: 'http:///v1'}, /LLM_BASE_URL must be an http or https address/],
        [{LLM_BASE_URL: 'https://user:fixture-pass@h/v1'}, /must not hold a user name or password/],
        [{LLM_FORMAT: 'gemini'}, /LLM_FORMAT must be openai or anthropic/],
        [{LLM_MODELS: ''}, /LLM_MODELS must name at least one model/],
        [{LLM_MODELS: ' , ,'}, /LLM_MODELS must name at least one model/],
        [{LLM_MODELS: '=Label only'}, /LLM_MODELS has an empty model id/],
        [{LLM_MODELS: 'two words'}, /LLM_MODELS has an empty model id, or one with a space/],
        [{LLM_GROUPS: '14,admin'}, /LLM_GROUPS must be a comma list of group numbers/],
        [{LLM_TIMEOUT_SECONDS: '0'}, /LLM_TIMEOUT_SECONDS must be a whole number/],
        [{LLM_TIMEOUT_SECONDS: '1.5'}, /LLM_TIMEOUT_SECONDS must be a whole number/],
        [{LLM_MAX_TOKENS: 'lots'}, /LLM_MAX_TOKENS must be a whole number/],
        // A misspelled "false" must not leave forwarding on.
        [{LLM_FORWARD_AUTHORIZATION: 'flase'}, /LLM_FORWARD_AUTHORIZATION must be true or false/],
    ])('refused: %j', (change, message) => {
        const [endpoint, reason] = parse({...BASE, ...change});
        expect(endpoint).toBeNull();
        expect(reason).toMatch(message);
        // The reason names the setting, never its value: the value can be a key.
        expect(reason).not.toMatch(/fixture-pass|flase|admin|lots/);
    });
});

// allowTimeForProviderCall() on its own: the max_execution_time it leaves for one call.
(phpCli ? describe : describe.skip)("PHP's own time limit for one provider call", () => {
    function limitAfter(provider, maxExecutionTime, env = {}) {
        const code = `require '${SERVER_DIR}/ai_models.php';`
            + `allowTimeForProviderCall('${provider}'); echo ini_get('max_execution_time');`;
        const result = spawnSync(phpCli, ['-d', 'display_errors=stderr', '-d', `max_execution_time=${maxExecutionTime}`,
            '-r', code], {encoding: 'utf8', env: {PATH: process.env.PATH, ...env}});
        expect(result.stderr).toBe('');
        return Number(result.stdout);
    }
    const ENDPOINT = {LLM_BASE_URL: 'http://ollama:11434/v1', LLM_MODELS: 'gpt-oss:20b'};

    test('a hosted provider: its 60-second call, and 30 seconds for the work after it', () => {
        expect(limitAfter('groq', 30)).toBe(90);
    });

    test("the site's model server: LLM_TIMEOUT_SECONDS, and 30 seconds", () => {
        expect(limitAfter('endpoint', 30, ENDPOINT)).toBe(150);
        expect(limitAfter('endpoint', 30, {...ENDPOINT, LLM_TIMEOUT_SECONDS: '400'})).toBe(430);
    });

    test('never shorter than a longer limit, and "no limit" stays', () => {
        expect(limitAfter('endpoint', 600, ENDPOINT)).toBe(600);
        expect(limitAfter('groq', 0)).toBe(0);
    });
});

describe('request rules and prices by model', () => {
    function php(expression) {
        const code = `require '${SERVER_DIR}/ai_models.php'; echo json_encode(${expression});`;
        const result = spawnSync(phpCli, ['-d', 'display_errors=stderr', '-r', code],
            {encoding: 'utf8', env: {PATH: process.env.PATH}});
        expect(result.stderr).toBe('');
        return JSON.parse(result.stdout);
    }
    // The ids hold no quote, so they can sit inside a PHP single-quoted string.
    const each = (fn, ids) => php(`array_map('${fn}', json_decode('${JSON.stringify(ids)}', true))`);

    (phpCli ? test : test.skip)('which OpenAI models are reasoning models, and the effort sent with tools', () => {
        const ids = ['gpt-5-mini', 'gpt-5-nano', 'gpt-5', 'gpt-5.6-sol', 'gpt-6-luna', 'gpt-6.1-terra', 'gpt-12-x', 'o3', 'gpt-4o', 'gpt-4.1'];
        expect(each('isOpenAIReasoningModel', ids)).toEqual([true, true, true, true, true, true, true, true, false, false]);
        expect(each('openAIToolEffort', ids)).toEqual(['low', 'low', 'low', 'none', 'none', 'none', 'none', null, null, null]);
    });

    (phpCli ? test : test.skip)('which Claude models take an effort setting', () => {
        const ids = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-2',
            'claude-sonnet-4-6', 'claude-opus-4-8', 'claude-haiku-4-5-20251001', 'claude-haiku-4-5', 'claude-3-5-sonnet-20241022', 'llama3'];
        expect(each('anthropicModelTakesEffort', ids))
            .toEqual([true, true, true, true, true, true, true, false, false, false, false]);
    });

    (phpCli ? test : test.skip)('every offered model has a price', () => {
        expect(php('modelsMissingPrices()')).toEqual([]);
    });

    (phpCli ? test : test.skip)('a model whose cached tokens are billed at its own rate', () => {
        // 1M cache-read tokens on Sonnet 5.5: $2 input x 0.05 = $0.10, not the usual 0.1x ($0.20).
        expect(php("aiCostUSD(['cacheReadTokens' => 1000000], 'anthropic', 'claude-sonnet-5-5')")).toBeCloseTo(0.10, 6);
        // Haiku 5.5 keeps the usual 0.1x. 50,000 tokens, below its long-prompt limit:
        // 50,000 x $0.10 x 0.1 per million = $0.0005.
        expect(php("aiCostUSD(['cacheReadTokens' => 50000], 'anthropic', 'claude-haiku-5-5')")).toBeCloseTo(0.0005, 8);
        expect(php("aiCostUSD(['cacheReadTokens' => 1000000], 'openai', 'gpt-6.1-terra')")).toBeCloseTo(0.05, 6);
    });

    (phpCli ? test : test.skip)('Haiku 5.5 costs 5x for a prompt over 100,000 tokens, cached tokens included', () => {
        // 100,000 tokens exactly: the normal rate. $0.10 input, $0.50 output per million.
        expect(php("aiCostUSD(['inputTokens' => 100000, 'outputTokens' => 1000], 'anthropic', 'claude-haiku-5-5')"))
            .toBeCloseTo(0.01 + 0.0005, 8);
        // 100,001 with most of it cached: the long-prompt rate, $0.50 / $2.50.
        expect(php("aiCostUSD(['inputTokens' => 1, 'cacheReadTokens' => 100000, 'outputTokens' => 1000], 'anthropic', 'claude-haiku-5-5')"))
            .toBeCloseTo((1 * 0.5 + 100000 * 0.5 * 0.1 + 1000 * 2.5) / 1e6, 8);
    });

    (phpCli ? test : test.skip)('an unpriced model is unknown cost, not free', () => {
        expect(php("aiCostUSD(['inputTokens' => 1000], 'openai', 'gpt-unknown')")).toBeNull();
    });
});
