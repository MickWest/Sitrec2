// Helpers for the webpack dev server configs (webpack.dev.js, webpack.dev.docker.js).
//
// The dev server sends the build folder as plain files, from disk and from memory. A .php file
// there is source, not a page: shared.env.php holds the server settings, and only a server that
// runs PHP may answer for it (webpackCopyPatterns.js wraps it in a PHP comment for that reason).
// refusePhpSource() answers 404 for every .php path except under the prefixes that a PHP backend
// handles. Put it in front of the static middleware.
const path = require('node:path');

function refusePhpSource({except = []} = {}) {
    return function refusePhpSourceMiddleware(req, res, next) {
        let pathname;
        try {
            pathname = path.posix.normalize(decodeURIComponent(req.url.split('?')[0]));
        } catch {
            res.statusCode = 400;
            return res.end();
        }
        if (except.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
            return next();
        }
        if (/\.php(?:\/|$)/i.test(pathname)) {
            res.statusCode = 404;
            return res.end();
        }
        return next();
    };
}

// Same test as standalone-server.js.
const isLoopbackHost = (host) => host === 'localhost' || host === '::1' || /^127\./.test(host);

module.exports = {refusePhpSource, isLoopbackHost};
