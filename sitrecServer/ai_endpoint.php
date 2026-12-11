<?php

// The site's own model server: one that the site's operator sets in shared.env, and that
// chatbot.php calls for the users the operator chooses. For example a self-hosted runner
// (Ollama, vLLM, LM Studio, llama.cpp) or a gateway in front of other models.
//
// It is the server-side sibling of the "Custom endpoint" in the API Keys dialog. That one is
// set by each user and called from the browser; this one is set once, called from the
// server, and its key never reaches a browser. The browsers need no route to the model
// server, and the model server needs no CORS setting.
//
// Settings, all server-only (docker/entrypoint.sh SERVER_VARS):
//   LLM_BASE_URL               Base address, e.g. http://ollama:11434/v1. Unset = off.
//   LLM_FORMAT                 openai (default) or anthropic.
//   LLM_API_KEY                Optional key for the model server.
//   LLM_MODELS                 Required. Comma list of model ids, each with an optional
//                              label: qwen4:35b-a3b=Qwen4 35B,gpt-oss:20b
//   LLM_GROUPS                 Comma list of user groups that may use the models.
//                              Unset = every logged-in user.
//   LLM_TIMEOUT_SECONDS        Time limit for one call to the model server. Default 120.
//   LLM_MAX_TOKENS             Output limit for one call. Default 4096.
//   LLM_FORWARD_AUTHORIZATION  Forward the browser's Authorization header. Default on.
//
// A setting that cannot be read turns the feature off, and the reason goes to the server
// log. Nothing is guessed: a misspelled LLM_FORWARD_AUTHORIZATION, for example, must not
// leave forwarding on when the operator meant to turn it off.

require_once __DIR__ . '/curlGetRequest.php';

// The provider id the model list and the chat request carry. Distinct from every hosted
// provider and from the browser's "byok-custom".
const MODEL_ENDPOINT_PROVIDER = 'endpoint';

// One call can wait this long at most, whatever LLM_TIMEOUT_SECONDS says: the same ceiling
// as the browser's custom endpoint (CUSTOM_ENDPOINT_TIMEOUT_MS in src/CDirectLLMClient.js).
const MODEL_ENDPOINT_MAX_TIMEOUT_SECONDS = 600;
const MODEL_ENDPOINT_DEFAULT_TIMEOUT_SECONDS = 120;
const MODEL_ENDPOINT_DEFAULT_MAX_TOKENS = 4096;
// A server that does not accept the connection in this time is down. Fail fast, so that a
// stopped model server does not hold a PHP worker for the whole call limit.
const MODEL_ENDPOINT_CONNECT_TIMEOUT_SECONDS = 10;

// The names parseModelEndpointSettings() reads, for configuredModelEndpoint() and tests.
const MODEL_ENDPOINT_SETTINGS = [
    'LLM_BASE_URL', 'LLM_FORMAT', 'LLM_API_KEY', 'LLM_MODELS', 'LLM_GROUPS',
    'LLM_TIMEOUT_SECONDS', 'LLM_MAX_TOKENS', 'LLM_FORWARD_AUTHORIZATION',
];

/**
 * Read the LLM_ settings from $settings (name => string).
 *
 * Returns [null, null] when LLM_BASE_URL is empty (the feature is off), [null, reason] when
 * a setting cannot be read, or [endpoint, null] with these keys:
 *   chatURL, format, apiKey, models (list of ['model' => id, 'label' => text]),
 *   groups (list of int, or null for every logged-in user), timeoutSeconds, maxTokens,
 *   forwardAuthorization.
 * The reason names the setting, never its value: the value can be a key.
 */
function parseModelEndpointSettings(array $settings) {
    $get = fn($name) => trim((string)($settings[$name] ?? ''));

    $base = $get('LLM_BASE_URL');
    if ($base === '') return [null, null];

    // Only http and https, and no credentials in the address: the same rule as the
    // browser's isUsableEndpointURL(). A key goes in LLM_API_KEY, where it is sent as a
    // header and is never written to a log with the address.
    $parts = parse_url($base);
    if (!is_array($parts)) $parts = [];
    $scheme = strtolower((string)($parts['scheme'] ?? ''));
    if (!in_array($scheme, ['http', 'https'], true) || empty($parts['host'])) {
        return [null, 'LLM_BASE_URL must be an http or https address'];
    }
    if (isset($parts['user']) || isset($parts['pass'])) {
        return [null, 'LLM_BASE_URL must not hold a user name or password; use LLM_API_KEY'];
    }

    $format = strtolower($get('LLM_FORMAT'));
    if ($format === '') $format = 'openai';
    if (!in_array($format, ['openai', 'anthropic'], true)) {
        return [null, 'LLM_FORMAT must be openai or anthropic'];
    }

    $models = [];
    $seen = [];
    foreach (explode(',', $get('LLM_MODELS')) as $item) {
        $item = trim($item);
        if ($item === '') continue;
        // id=label. The id is split at the FIRST "=", so a label may hold one.
        $eq = strpos($item, '=');
        $id = trim($eq === false ? $item : substr($item, 0, $eq));
        $label = trim($eq === false ? '' : substr($item, $eq + 1));
        if ($id === '' || preg_match('/[\s\x00-\x1F\x7F]/', $id)) {
            return [null, 'LLM_MODELS has an empty model id, or one with a space in it'];
        }
        if (isset($seen[$id])) continue;
        $seen[$id] = true;
        $models[] = ['model' => $id, 'label' => $label !== '' ? $label : $id];
    }
    if (empty($models)) {
        return [null, 'LLM_MODELS must name at least one model'];
    }

    $groups = null;
    if ($get('LLM_GROUPS') !== '') {
        $groups = [];
        foreach (explode(',', $get('LLM_GROUPS')) as $group) {
            $group = trim($group);
            if (!preg_match('/^\d+$/', $group)) {
                return [null, 'LLM_GROUPS must be a comma list of group numbers'];
            }
            $groups[] = (int)$group;
        }
    }

    $timeout = MODEL_ENDPOINT_DEFAULT_TIMEOUT_SECONDS;
    if ($get('LLM_TIMEOUT_SECONDS') !== '') {
        if (!preg_match('/^\d+$/', $get('LLM_TIMEOUT_SECONDS')) || (int)$get('LLM_TIMEOUT_SECONDS') < 1) {
            return [null, 'LLM_TIMEOUT_SECONDS must be a whole number of seconds'];
        }
        $timeout = min((int)$get('LLM_TIMEOUT_SECONDS'), MODEL_ENDPOINT_MAX_TIMEOUT_SECONDS);
    }

    $maxTokens = MODEL_ENDPOINT_DEFAULT_MAX_TOKENS;
    if ($get('LLM_MAX_TOKENS') !== '') {
        if (!preg_match('/^\d+$/', $get('LLM_MAX_TOKENS')) || (int)$get('LLM_MAX_TOKENS') < 1) {
            return [null, 'LLM_MAX_TOKENS must be a whole number'];
        }
        $maxTokens = (int)$get('LLM_MAX_TOKENS');
    }

    $forwardSetting = strtolower($get('LLM_FORWARD_AUTHORIZATION'));
    if (in_array($forwardSetting, ['', 'true', '1', 'yes', 'on'], true)) {
        $forward = true;
    } elseif (in_array($forwardSetting, ['false', '0', 'no', 'off'], true)) {
        $forward = false;
    } else {
        return [null, 'LLM_FORWARD_AUTHORIZATION must be true or false'];
    }

    // The same rule as the browser's resolveEndpoint(): a full path to the completion
    // endpoint is used as given, anything else is a base that gets the path added.
    $url = rtrim($base, '/');
    $chatPath = $format === 'anthropic' ? '/messages' : '/chat/completions';
    if (substr($url, -strlen($chatPath)) !== $chatPath) {
        $url .= $chatPath;
    }

    return [[
        'chatURL' => $url,
        'format' => $format,
        'apiKey' => $get('LLM_API_KEY'),
        'models' => $models,
        'groups' => $groups,
        'timeoutSeconds' => $timeout,
        'maxTokens' => $maxTokens,
        'forwardAuthorization' => $forward,
    ], null];
}

// The model server this request may use, or null. Read once per request; a setting that
// cannot be read is logged once.
function configuredModelEndpoint() {
    static $read = false;
    static $endpoint = null;
    if ($read) return $endpoint;
    $read = true;

    $settings = [];
    foreach (MODEL_ENDPOINT_SETTINGS as $name) {
        $settings[$name] = getenv($name);
    }
    [$endpoint, $reason] = parseModelEndpointSettings($settings);
    if ($reason !== null) {
        error_log("ai_endpoint.php: the site's model server is off: $reason");
    }
    return $endpoint;
}

// The models a user may run on the model server, in the model-table shape
// (provider, model, label). Every logged-in user when LLM_GROUPS is unset; a user with no
// account never, because every provider call needs one (checkRateLimit in chatbot.php).
function modelEndpointModelsFor($userGroups, $userId) {
    $endpoint = configuredModelEndpoint();
    if ($endpoint === null) return [];
    $userGroups = is_array($userGroups) ? $userGroups : [];
    $allowed = $endpoint['groups'] === null
        ? ((int)$userId > 0 || !empty($userGroups))
        : !empty(array_intersect($endpoint['groups'], $userGroups));
    if (!$allowed) return [];
    return array_map(fn($m) => [
        'provider' => MODEL_ENDPOINT_PROVIDER,
        'model' => $m['model'],
        'label' => $m['label'],
    ], $endpoint['models']);
}

/**
 * The request headers for one call to the model server.
 *
 * The browser's Authorization header goes to it, as it does to the other sources the
 * operator names in shared.env (SR-17 in docs/dev/SecurityRequirements.md): a model server
 * behind the site's own sign-on answers a request with no credential with a login page.
 * curlConfiguredSourceHeaders() is the one reader of that header; do not add another.
 * LLM_FORWARD_AUTHORIZATION=false turns it off, for an operator whose LLM_BASE_URL is a
 * third-party service: there, forwarding would send the site's credentials to that service.
 *
 * In the openai format the key is also an Authorization header, and a request carries only
 * one. The key wins, because the operator set it for this server on purpose.
 */
function modelEndpointHeaders(array $endpoint) {
    $headers = ['Content-Type: application/json'];
    $forwarded = $endpoint['forwardAuthorization']
        ? curlConfiguredSourceHeaders($endpoint['chatURL'])
        : [];
    if ($endpoint['format'] === 'anthropic') {
        $headers[] = 'anthropic-version: 2023-06-01';
        // A self-hosted server usually wants no credential, and some reject an empty one,
        // so the header is left out rather than sent blank.
        if ($endpoint['apiKey'] !== '') $headers[] = 'x-api-key: ' . $endpoint['apiKey'];
        return array_merge($headers, $forwarded);
    }
    if ($endpoint['apiKey'] !== '') {
        static $logged = false;
        if (!empty($forwarded) && !$logged) {
            $logged = true;
            error_log("ai_endpoint.php: the browser's Authorization header was not forwarded to the "
                . 'model server, because LLM_API_KEY is set and uses the same header');
        }
        $headers[] = 'Authorization: Bearer ' . $endpoint['apiKey'];
        return $headers;
    }
    return array_merge($headers, $forwarded);
}
