<?php

require_once __DIR__ . '/injectEnv.php';

// REQUEST_SCHEME: absent under the PHP built-in server, and "http" behind a proxy that
// terminates TLS. requestScheme.php settles it before any URL is built from it.
require_once __DIR__ . '/requestScheme.php';
// Set fallback values for missing $_SERVER variables when using PHP built-in server
if (!isset($_SERVER['SERVER_ADDR'])) {
    $_SERVER['SERVER_ADDR'] = '127.0.0.1'; // Default to localhost IP
}

// $APP_URL is the base URL for the site, e.g. "https://www.metabunk.org/sitrec" or "https://www.metabunk.org/somepath/another/sitrec/"
$APP_URL =  $_SERVER['REQUEST_SCHEME'] . "://" . $_SERVER['HTTP_HOST'] . $_SERVER['REQUEST_URI'];
// remove everything after the last slash (including the slash), that will give use the URL of the server directory
$APP_URL = substr($APP_URL, 0, strrpos($APP_URL, '/'));
// remove everything after the last slash (leaving the slash)
$APP_URL = substr($APP_URL, 0, strrpos($APP_URL, '/') + 1);
// and ROOT_URL is the base URL for the site"

// $APP_PATH is the base directory for the sitrec application
// used by getsitches.php to find the data directory
// it's just one level up from the current directory (phpServer
$APP_PATH = "../";


// $ROOT_IS_APP is true if the data directory is inside the app directory
// otherwise it's one directory above.
$ROOT_IS_APP = true;

// count the number of slashes in the APP_URL
// if there are more than 3, then the data directory is not inside the app directory
// so we set $ROOT_IS_APP to false
$slashCount = substr_count($APP_URL, '/');
if ($slashCount > 3)
{
    $ROOT_IS_APP = false;
}

// $ROOT_URL is the base URL for the site, e.g. "https://www.metabunk.org" or "https://www.metabunk.org/somepath/another/"
// ROOT_PATH is the base directory for the site on the server,
// It can be an absolute path, like "/var/www/html"
// or a relative path from the current directory (i.e. from sitrecServer/config.php)
// e.g. "../../" or "../"


if ($ROOT_IS_APP) {
    $ROOT_URL = $APP_URL;
    $ROOT_PATH = $APP_PATH;
} else {
// by default we have shorting, caching, and uploads as subdirectories of this
// start with the APP_URL, less the last slash
    $ROOT_URL = substr($APP_URL, 0, -1);
    $ROOT_URL = substr($APP_URL, 0, strrpos($ROOT_URL, '/') + 1);
    $ROOT_PATH = "../../";
}


// ROOT_PATH is the base directory for the site
// the default configuration is:
// $ROOT_PATH /
//     $ROOT_PATH /   (usually "sitrec/")
//         sitrecServer / (where all the PHP files are)
//             config.php   (this file)
//     sitrec-upload /  (for user uploads, sitches, videos, tracks, etc)
//     sitrec-cache / (cache for map tiles)
//     u / (shortened URLs)


// FILE_PATH is the base directory for sitrec-upload, sitrec-cache, and u
// the default installation has these as subdirectories of $ROOT_PATH
// but you could change this to be an absolute path
// or to use $ROOT_PATH as the base, or use $APP_PATH as the base if you want it inside the sitrec directory
$FILE_PATH = $ROOT_PATH;
$FILE_URL  = $ROOT_URL;

// The following are the DEFAULT values for the various directories
// you can change them, so long as you change both the directory and the URL
$UPLOAD_PATH = $FILE_PATH . "sitrec-upload/";
$UPLOAD_URL  = $FILE_URL  . "sitrec-upload/";

$CACHE_PATH  = $FILE_PATH . "sitrec-cache/";
$CACHE_URL   = $FILE_URL  . "sitrec-cache/";

$TERRAIN_PATH = $FILE_PATH . "sitrec-terrain/";
$TERRAIN_URL  = $FILE_URL  . "sitrec-terrain/";

// From shortener.php, for the short URLs
// to make as short as possible, we use a single letter for the directory
// you might want to consider using the server root instead of $FILE_PATH
$SHORTENER_PATH = $FILE_PATH . 'u/';
$SHORTENER_URL = $FILE_URL  . "u/";

// In Docker development mode, use relative URLs to avoid CORS issues
// The webpack dev server on port 8080 will proxy requests to Apache on port 8081
$isDockerBuild = getenv('DOCKER_BUILD') === 'true';
if ($isDockerBuild) {
    $UPLOAD_URL = "/sitrec-upload/";
    $CACHE_URL = "/sitrec-cache/";
    $TERRAIN_URL = "/sitrec-terrain/";
    $SHORTENER_URL = "/u/";
}

$server_config = [
    "UPLOAD"     => $UPLOAD_URL,
    "CACHE"      => $CACHE_URL,
    "TERRAIN"    => $TERRAIN_URL,
    "UPLOAD_PATH" => $UPLOAD_PATH,
    "CACHE_PATH"  => $CACHE_PATH,
    "TERRAIN_PATH" => $TERRAIN_PATH,
    "ROOT"       => $ROOT_URL,
    "ROOT_PATH"  => $ROOT_PATH,
    "APP"        => $APP_URL,
    "APP_PATH"   => $APP_PATH,
    "ROOT_IS_APP" => $ROOT_IS_APP,
    "SHORTENER"  => $SHORTENER_URL,
    "SHORTENER_PATH" => $SHORTENER_PATH,
    "HTTP_HOST" => $_SERVER['HTTP_HOST'],
    "REQUEST_URI" => $_SERVER['REQUEST_URI'],
    "SERVER_NAME" => $_SERVER['SERVER_NAME'],
    "SERVER_ADDR" => $_SERVER['SERVER_ADDR'],
    "SERVER_PORT" => $_SERVER['SERVER_PORT'],
    "SERVER_PROTOCOL" => $_SERVER['SERVER_PROTOCOL'],
];

// if there is a FETCH_CONFIG parameter, then we are fetching the config
// will also return environment variables that start with SITREC_
// which can be used to override settings
// and add new settings
// add them on your web server or PHP-FPM configuration
// for example in /opt/homebrew/etc/php/8.4/php-fpm.d/www.conf
// e.g.
// env[SITREC_TEST] = "some test string"
// (requires php-fpm restart, e.g. brew services restart php )
// or you can set clear_env = no in www.conf to allow passing env vars from the shell

// DIAGNOSE: Help > Diagnose System Issues (src/diagnostics/SystemDiagnostics.js) asks what the
// browser cannot see for itself. When a code file of the build gives 404 or 403, this says
// whether the file is on the disk, which separates an incomplete deployment from a web server
// or proxy rule. It also says whether the folders the server writes to are writable, and whether
// the PHP extensions that features need are loaded. POST body: {"folder": "" or "builds/<id>/",
// "files": [names], "data": [paths]}.
// Anyone who can open the site can call this, so it answers only what the report uses. It
// answers for a file only when the build lists that file itself (its app-chunks.json) or the
// file is in the fixed list below, so it cannot tell whether any other file exists. It reads no
// file content and returns no path, no version and no setting value. Other server files include
// this one, so it answers only a request for this file itself.
if (isset($_GET["DIAGNOSE"]) && basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'config_paths.php') {
	require_once __DIR__ . '/audit.php';
	sitrecAuditRequest('diagnostics.read');
	$input = json_decode((string)file_get_contents('php://input', false, null, 0, 65536), true);
	if (!is_array($input)) $input = [];
	$folder = is_string($input['folder'] ?? null) ? $input['folder'] : '';
	$folderValid = preg_match('#^(builds/[a-z0-9][a-z0-9-]{0,95}/)?$#', $folder) === 1;
	$fileState = function ($path) {
		$exists = is_file($path);
		return ['exists' => $exists, 'size' => $exists ? filesize($path) : null, 'readable' => $exists && is_readable($path)];
	};
	// Code and style files: only the names in the build's own list of files.
	$files = [];
	if ($folderValid && is_array($input['files'] ?? null)) {
		$listed = [];
		$listPath = $APP_PATH . $folder . 'app-chunks.json';
		$list = is_file($listPath) ? json_decode((string)file_get_contents($listPath, false, null, 0, 1048576), true) : null;
		foreach (['chunks', 'styles'] as $kind) {
			foreach ((is_array($list[$kind] ?? null) ? $list[$kind] : []) as $name) {
				if (is_string($name)) $listed[$name] = true;
			}
		}
		foreach (array_slice($input['files'], 0, 500) as $name) {
			if (!is_string($name) || !isset($listed[$name]) || !preg_match('/^[A-Za-z0-9_][A-Za-z0-9._~@+-]*\.(?:js|css|json)$/', $name)) continue;
			$files[$name] = $fileState($APP_PATH . $folder . $name);
		}
	}
	// Library and data files that parts of Sitrec load on first use. This list must equal
	// RUNTIME_FILES in src/diagnostics/DiagnosticReport.js; tests/DiagnosticReport.test.js
	// checks it. data/ also holds server caches (wind grids), so no other path is answered.
	$diagnoseDataFiles = [
		'libs/opencv.js',
		'libs/jsfeat.js',
		'libs/draco/draco_wasm_wrapper.js',
		'libs/draco/draco_decoder.wasm',
		'libs/openjpeg/openjpegwasm_decode.js',
		'libs/openjpeg/openjpegwasm_decode.wasm',
		'data/egm96/egm96-15.bin',
		'data/fonts/SitrecOSD.ttf',
		'data/nightsky/sitrec_bsc_lite.bin',
		'data/nightsky/gcat-sizes.csv.gz',
		'data/timezones/timezone-borders.bin.gz',
		'data/images/2_no_clouds_4k.jpg',
	];
	$data = [];
	if ($folderValid && is_array($input['data'] ?? null)) {
		foreach (array_slice($input['data'], 0, 50) as $name) {
			if (!is_string($name)) continue;
			// The plot library's file name carries its version.
			if (!in_array($name, $diagnoseDataFiles, true) && !preg_match('#^libs/plotly-cartesian-[0-9]+\.[0-9]+\.[0-9]+\.min\.js$#', $name)) continue;
			$data[$name] = $fileState($APP_PATH . $folder . $name);
		}
	}
	$dirState = function ($path) {
		return ['exists' => is_dir($path), 'writable' => is_dir($path) && is_writable($path)];
	};
	header('Content-Type: application/json');
	header('Cache-Control: no-store');
	sitrecAuditResult();
	echo json_encode([
		'time' => time(),
		'folderValid' => $folderValid,
		'files' => (object)$files,
		'data' => (object)$data,
		'folders' => ['upload' => $dirState($UPLOAD_PATH), 'cache' => $dirState($CACHE_PATH),
			'shortener' => $dirState($SHORTENER_PATH)],
		'extensions' => ['curl' => extension_loaded('curl'), 'zlib' => extension_loaded('zlib'),
			'simplexml' => extension_loaded('simplexml')],
	]);
	exit (0);
}

if (isset($_GET["FETCH_CONFIG"])) {
	require_once __DIR__ . '/audit.php';
	sitrecAuditRequest('configuration.read');
	// SECURITY: Strip server-side filesystem paths and internal details before sending to client
	$client_config = $server_config;
	unset($client_config['UPLOAD_PATH']);
	unset($client_config['CACHE_PATH']);
	unset($client_config['TERRAIN_PATH']);
	unset($client_config['ROOT_PATH']);
	unset($client_config['APP_PATH']);
	unset($client_config['SHORTENER_PATH']);
	unset($client_config['SERVER_ADDR']);

	// Add all environment variables that start with SITREC_
	foreach ($_ENV as $key => $value) {
		if (strpos($key, 'SITREC_') === 0) {
			$client_config[$key] = $value;
		}
	}
	// Also check getenv() in case $_ENV is not populated
	$env_vars = getenv();
	if (is_array($env_vars)) {
		foreach ($env_vars as $key => $value) {
			if (strpos($key, 'SITREC_') === 0) {
				$client_config[$key] = $value;
			}
		}
	}
	// ALLOW_OVERRIDE: the SITREC_ settings a user may override in their own browser
	// (src/EnvOverride.js). It is not a SITREC_ name, so it is added by name. Without
	// it the browser lets a user override nothing.
	$allowOverride = getenv('ALLOW_OVERRIDE');
	if ($allowOverride !== false) {
		$client_config['ALLOW_OVERRIDE'] = $allowOverride;
	}

	header('Content-Type: application/json');
	sitrecAuditResult();
	echo json_encode($client_config);
	exit (0);
}
