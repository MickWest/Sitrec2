<?php
// Newer hosted models than the ones this site offers.
//
// The browser's own-key route lists every model the user's key reaches, so it never falls
// behind. The tiers in ai_models.php are chosen by hand, on purpose: the site pays for those
// calls, every user of a tier gets what it lists, and a new model can need a request change
// (see "REQUEST RULES BY MODEL" in ai_models.php). So this only REPORTS. At most once a day
// it asks each provider that has a key for its model list, and it names every listed model
// that is a newer version of a model the site offers. admin_dashboard.php shows the result.
//
// "Newer version" uses the browser's rule (versionOf in src/BYOKModelCatalog.js): the id
// with its version taken out is the family, so claude-haiku-5-5 and claude-haiku-6 are one
// family, and gpt-6-luna and gpt-6.2-luna are another. A new family is not reported: it is
// a different kind of model, not a replacement, and choosing it is a product decision.
//
// Each request sends only the site's own key. No user data goes with it.

require_once __DIR__ . '/ai_models.php';

const MODEL_CHECK_TTL_SECONDS = 86400;
const MODEL_CHECK_PAGES = 5;

// The providers whose model list can be read, and how. Others (Gemini, Groq, xAI) are not
// checked yet.
const MODEL_LIST_SOURCES = [
    'anthropic' => 'https://api.anthropic.com/v1/models',
    'openai'    => 'https://api.openai.com/v1/models',
];

function modelCheckCacheFile() {
    return rtrim(sys_get_temp_dir(), '/') . '/sitrec_model_check.json';
}

// ['family' => ..., 'version' => float] for a model id, or null when it declares no version.
// The PHP form of versionOf() and normalizeModelId() in src/BYOKModelCatalog.js.
function modelVersionOf($id) {
    $bare = strtolower(preg_replace('#^.*/#', '', (string)$id));
    $bare = preg_replace('/-\d{8}$/', '', $bare);              // claude-haiku-4-5-20251001
    $bare = preg_replace('/-\d{4}-\d{2}-\d{2}$/', '', $bare);  // gpt-5.4-2026-03-05
    $bare = preg_replace('/-(\d+)-(\d+)$/', '-$1.$2', $bare);  // claude-opus-4-8 -> 4.8
    if (preg_match('/^([a-z]+)-(\d+(?:\.\d+)?)(.*)$/', $bare, $m)) {
        return ['family' => $m[1] . '|' . $m[3], 'version' => (float)$m[2]];
    }
    if (preg_match('/^(.*)-(\d+(?:\.\d+)?)$/', $bare, $m)) {
        return ['family' => $m[1], 'version' => (float)$m[2]];
    }
    return null;
}

// For each offered id, the listed ids of the same family with a higher version, newest
// first. A version listed under two ids (a dated snapshot and its alias) is named once, by
// its shorter id. Offered ids with nothing newer are left out.
function newerModelsThan(array $offered, array $listed) {
    $report = [];
    foreach (array_unique($offered) as $id) {
        $mine = modelVersionOf($id);
        if (!$mine) continue;
        $byVersion = [];
        foreach ($listed as $other) {
            $v = modelVersionOf($other);
            if (!$v || $v['family'] !== $mine['family'] || $v['version'] <= $mine['version']) continue;
            $key = (string)$v['version'];
            if (!isset($byVersion[$key]) || strlen($other) < strlen($byVersion[$key])) {
                $byVersion[$key] = $other;
            }
        }
        if ($byVersion) {
            uksort($byVersion, fn($a, $b) => (float)$b <=> (float)$a);
            $report[$id] = array_values($byVersion);
        }
    }
    return $report;
}

// Every model id a provider lists for this key, or ['error' => short reason].
function fetchProviderModelIds($provider, $apiKey) {
    $url = MODEL_LIST_SOURCES[$provider];
    $headers = $provider === 'anthropic'
        ? ["x-api-key: $apiKey", "anthropic-version: 2023-06-01"]
        : ["Authorization: Bearer $apiKey"];
    $ids = [];
    $after = null;
    for ($page = 0; $page < MODEL_CHECK_PAGES; $page++) {
        $pageUrl = $provider === 'anthropic'
            ? $url . '?limit=100' . ($after !== null ? '&after_id=' . rawurlencode($after) : '')
            : $url;
        $ch = curl_init($pageUrl);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_HTTPHEADER => $headers,
        ]);
        $body = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);
        if ($curlError) return ['error' => 'could not connect'];
        $parsed = json_decode((string)$body, true);
        if ($httpCode !== 200 || !is_array($parsed['data'] ?? null)) {
            // A restricted key can be allowed to chat but not to list models.
            return ['error' => $httpCode === 401 || $httpCode === 403
                ? "the key cannot list models (HTTP $httpCode)"
                : "HTTP $httpCode"];
        }
        foreach ($parsed['data'] as $model) {
            if (isset($model['id']) && is_string($model['id'])) $ids[] = $model['id'];
        }
        if (empty($parsed['has_more']) || empty($parsed['last_id'])) break;
        $after = $parsed['last_id'];
    }
    return ['ids' => $ids];
}

// The report, from the cache when it is less than a day old and was made for the same
// offered models and the same providers with a key. A change to the tiers, or a key added or
// removed, makes a new check at once, so the dashboard never reports on an old table.
//   ['checkedAt' => unix time, 'providers' => [provider => ['newer' => [...]] or ['error' => ...]]]
// $fetch is for tests: a function ($provider, $apiKey) with fetchProviderModelIds' result.
function newerHostedModelsReport($fetch = null, $now = null) {
    global $MODEL_PERMISSIONS;
    $now = $now ?? time();

    $offered = [];
    foreach ($MODEL_PERMISSIONS as $models) {
        foreach ($models as $m) $offered[$m['provider']][] = $m['model'];
    }
    $checkable = [];
    foreach (array_keys(MODEL_LIST_SOURCES) as $provider) {
        if (getApiKeyForProvider($provider) && !empty($offered[$provider])) {
            $checkable[$provider] = array_values(array_unique($offered[$provider]));
        }
    }
    // Which keys are present, never the keys themselves.
    $fingerprint = hash('sha256', json_encode($checkable));

    $cacheFile = modelCheckCacheFile();
    $cached = is_file($cacheFile) ? json_decode((string)@file_get_contents($cacheFile), true) : null;
    if (is_array($cached) && ($cached['fingerprint'] ?? null) === $fingerprint
        && ($now - (int)($cached['checkedAt'] ?? 0)) < MODEL_CHECK_TTL_SECONDS) {
        return $cached;
    }

    $fetch = $fetch ?? 'fetchProviderModelIds';
    $report = ['checkedAt' => $now, 'fingerprint' => $fingerprint, 'providers' => []];
    foreach ($checkable as $provider => $ids) {
        $listed = $fetch($provider, getApiKeyForProvider($provider));
        $report['providers'][$provider] = isset($listed['ids'])
            ? ['newer' => newerModelsThan($ids, $listed['ids'])]
            : ['error' => (string)($listed['error'] ?? 'unknown error')];
    }
    @file_put_contents($cacheFile, json_encode($report), LOCK_EX);
    return $report;
}
