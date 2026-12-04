/**
 * @jest-environment node
 */
// The webpack dev server sends the build folder as plain files, so shared.env.php (the server
// settings) and the copied PHP came back as source. It also listened on every interface, and its
// /sitrecServer proxy makes PHP see each caller as this machine, which the default config treats
// as the local admin. It now refuses .php paths and listens on loopback unless SITREC_HOST is set.
const {refusePhpSource, isLoopbackHost} = require('../devServerPhpGuard');

// Only the devServer section is under test, not the whole build or the proxy (an ES module
// that Jest's CommonJS loader cannot load).
jest.mock('../webpack.common.js', () => () => ({}));
jest.mock('http-proxy-middleware', () => ({createProxyMiddleware: () => jest.fn()}));
jest.mock('../config/config-install', () => ({dev_path: '/nonexistent/sitrec', buildFolder: 'sitrec'}),
    {virtual: true});

function run(middleware, url) {
    const res = {statusCode: 200, end: jest.fn()};
    const next = jest.fn();
    middleware({url}, res, next);
    return {status: next.mock.calls.length ? 'next' : res.statusCode};
}

describe('refusePhpSource', () => {
    const guard = refusePhpSource();

    test.each([
        '/sitrec/shared.env.php',
        '/sitrec/sitrecServer/config.php?x=1',
        '/sitrec/shared.env%2Ephp',
        '/sitrec/SHARED.ENV.PHP',
        '/sitrec/sitrecServer/getsitches.php/extra',
    ])('%s gets a 404', (url) => {
        expect(run(guard, url).status).toBe(404);
    });

    test.each([
        '/sitrec/',
        '/sitrec/index.html',
        '/sitrec/bootstrap.0e590729.bundle.js',
        '/sitrec/data/notes.phpx',
    ])('%s goes on', (url) => {
        expect(run(guard, url).status).toBe('next');
    });

    test('a malformed escape gets a 400', () => {
        expect(run(guard, '/sitrec/%E0%A4%A').status).toBe(400);
    });

    test('an excepted prefix goes on, but not by dot segments or a longer name', () => {
        const proxied = refusePhpSource({except: ['/sitrecServer']});
        expect(run(proxied, '/sitrecServer/getsitches.php').status).toBe('next');
        expect(run(proxied, '/sitrecServer/../sitrec/shared.env.php').status).toBe(404);
        expect(run(proxied, '/sitrecServerX/a.php').status).toBe(404);
    });

    test('isLoopbackHost', () => {
        expect(['127.0.0.1', 'localhost', '::1', '127.0.1.1'].every(isLoopbackHost)).toBe(true);
        expect(['0.0.0.0', '192.168.1.5', '::'].some(isLoopbackHost)).toBe(false);
    });
});

function loadConfig(file, sitrecHost) {
    const saved = process.env.SITREC_HOST;
    if (sitrecHost === undefined) delete process.env.SITREC_HOST;
    else process.env.SITREC_HOST = sitrecHost;
    let config;
    try {
        jest.isolateModules(() => { config = require(file); });
    } finally {
        if (saved === undefined) delete process.env.SITREC_HOST;
        else process.env.SITREC_HOST = saved;
    }
    return config;
}

function firstMiddleware(config) {
    const list = config.devServer.setupMiddlewares([{name: 'static', middleware: jest.fn()}], {});
    return list[0];
}

describe('webpack.dev.js', () => {
    let warn;
    beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
    afterEach(() => warn.mockRestore());

    test('listens on loopback by default, with no warning', () => {
        const config = loadConfig('../webpack.dev.js', undefined);
        expect(config.devServer.host).toBe('127.0.0.1');
        firstMiddleware(config);
        expect(warn).not.toHaveBeenCalled();
    });

    test('SITREC_HOST opens it to the network, with a warning when the server starts', () => {
        const config = loadConfig('../webpack.dev.js', '0.0.0.0');
        expect(config.devServer.host).toBe('0.0.0.0');
        expect(warn).not.toHaveBeenCalled(); // not when a build only loads the config
        firstMiddleware(config);
        expect(warn.mock.calls[0][0]).toMatch(/WARNING: the dev server listens on 0\.0\.0\.0/);
    });

    test('the first middleware refuses PHP source before the static files', () => {
        const first = firstMiddleware(loadConfig('../webpack.dev.js', undefined));
        expect(first.name).toBe('php-proxy');
        expect(run(first.middleware, '/sitrec/shared.env.php').status).toBe(404);
        expect(run(first.middleware, '/sitrec/sitrecServer/config.php').status).toBe(404);
        expect(run(first.middleware, '/sitrec/index.html').status).toBe('next');
    });
});

describe('webpack.dev.docker.js', () => {
    test('the first middleware refuses PHP source and leaves /sitrecServer to the proxy', () => {
        const config = loadConfig('../webpack.dev.docker.js', undefined);
        expect(config.devServer.host).toBe('0.0.0.0'); // inside the container
        const first = firstMiddleware(config);
        expect(first.name).toBe('refuse-php-source');
        expect(run(first.middleware, '/sitrec/shared.env.php').status).toBe(404);
        expect(run(first.middleware, '/sitrecServer/getsitches.php').status).toBe('next');
    });
});
