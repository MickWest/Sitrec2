<?php

// Which LLM a given user is allowed to run, and which key pays for it.
//
// Shared by every server endpoint that spends money on an AI provider - chatbot.php and
// aimask.php today. It lives in its own file for one reason: the permission table IS the
// paywall, and a second copy of it would drift, quietly handing a premium model to a tier
// that is not supposed to reach one. Endpoints ask this file; they never carry their own list.

// Load API keys from environment
$OPENAI_API_KEY = getenv("OPENAI_API");
$ANTHROPIC_API_KEY = getenv("ANTHROPIC_API");
$GROQ_API_KEY = getenv("GROQ_API");
$GROK_API_KEY = getenv("GROK_API");
$GEMINI_API_KEY = getenv("GEMINI_API"); // Google Gemini; models hidden until this is set

// The site's own model server (LLM_BASE_URL and the other LLM_ settings). It is not in the
// permission table below: the operator names its models and its groups in shared.env.
require_once __DIR__ . '/ai_endpoint.php';

// SECURITY: Derive API key from provider name so we never store keys in session
function getApiKeyForProvider($provider) {
    global $OPENAI_API_KEY, $ANTHROPIC_API_KEY, $GROQ_API_KEY, $GROK_API_KEY, $GEMINI_API_KEY;
    return match($provider) {
        'anthropic' => $ANTHROPIC_API_KEY,
        'groq' => $GROQ_API_KEY,
        'grok' => $GROK_API_KEY,
        'gemini' => $GEMINI_API_KEY,
        MODEL_ENDPOINT_PROVIDER => configuredModelEndpoint()['apiKey'] ?? '',
        default => $OPENAI_API_KEY
    };
}

// The time limit of one call to a hosted provider: the CURLOPT_TIMEOUT of those calls in
// chatbot.php. Keep them in step.
const HOSTED_PROVIDER_CALL_SECONDS = 60;
// Time for the work after a call (the server-side tools and the reply), in seconds.
const PROVIDER_CALL_MARGIN_SECONDS = 30;

/**
 * Give PHP's own time limit room for one provider call, and for the work after it.
 *
 * On Linux, max_execution_time counts CPU time, so a wait for the reply does not use it.
 * On Windows, and on an Apple Silicon Mac, it counts wall-clock time. There a reply slower
 * than the limit (30 seconds in the usual php.ini) makes PHP end the worker with exit code
 * 124, and the browser gets HTTP 502 with nothing in the PHP log. This happened on a Mac
 * with a local model on 2026-12-10. set_time_limit() starts the count again. This never
 * makes a longer limit shorter, and it keeps "no limit" (0) as it is.
 */
function allowTimeForProviderCall($provider) {
    if (!function_exists('set_time_limit')) return; // removed by disable_functions
    $current = (int)ini_get('max_execution_time');
    if ($current <= 0) return;
    $callSeconds = $provider === MODEL_ENDPOINT_PROVIDER
        ? (configuredModelEndpoint()['timeoutSeconds'] ?? HOSTED_PROVIDER_CALL_SECONDS)
        : HOSTED_PROVIDER_CALL_SECONDS;
    set_time_limit(max($current, $callSeconds + PROVIDER_CALL_MARGIN_SECONDS));
}

// Model permissions by user group
// Groups: admin=3, registered=2, verified=9, sitrec=14, sitrec-plus=19
$MODEL_PERMISSIONS = [
    // NOTE on cost/value (per 1M tokens, in/out, list prices checked 2026-12-10):
    // gpt-6-luna $0.10/$0.50 and claude-haiku-5-5 $0.10/$0.50 are the cheapest capable
    // models, with gemini-2.5-flash-lite $0.10/$0.40. gpt-6.1-terra ($1/$5), sonnet 5.5
    // ($2/$10) and opus 5.5 ($4/$20) are admin-only premium. The FIRST entry in a user's
    // highest tier is their default model. grok-4-fast may alias to pricier Grok-4.3 -
    // kept admin-only. Gemini entries are hidden until GEMINI_API is set (see shared.env).
    //
    // A model removed from this table is safe for users who saved it: the browser replaces
    // a saved choice that is no longer offered with the first model of the new list
    // (CustomSupport.js, refreshing the AI Model menu). Only a tab that was open across the
    // change sends the old id once and gets "not available for this account".
    3 => [ // admin - all models
        ['provider' => 'openai', 'model' => 'gpt-6-luna', 'label' => 'GPT-6 Luna'],
        ['provider' => 'openai', 'model' => 'gpt-6.1-terra', 'label' => 'GPT-6.1 Terra'],
        ['provider' => 'gemini', 'model' => 'gemini-2.5-flash-lite', 'label' => 'Gemini 2.5 Flash-Lite'],
        ['provider' => 'anthropic', 'model' => 'claude-haiku-5-5', 'label' => 'Claude Haiku 5.5'],
        ['provider' => 'anthropic', 'model' => 'claude-sonnet-5-5', 'label' => 'Claude Sonnet 5.5'],
        ['provider' => 'anthropic', 'model' => 'claude-opus-5-5', 'label' => 'Claude Opus 5.5'],
        ['provider' => 'groq', 'model' => 'llama-3.3-70b-versatile', 'label' => 'Llama 3.3 70B (Groq)'],
        ['provider' => 'grok', 'model' => 'grok-4-fast', 'label' => 'Grok 4 Fast'],
    ],
    19 => [ // sitrec-plus - same models as sitrec, 10x rate limits
        ['provider' => 'openai', 'model' => 'gpt-6-luna', 'label' => 'GPT-6 Luna'],
        ['provider' => 'gemini', 'model' => 'gemini-2.5-flash-lite', 'label' => 'Gemini 2.5 Flash-Lite'],
        ['provider' => 'anthropic', 'model' => 'claude-haiku-5-5', 'label' => 'Claude Haiku 5.5'],
        ['provider' => 'groq', 'model' => 'llama-3.3-70b-versatile', 'label' => 'Llama 3.3 70B (Groq)'],
    ],
    14 => [ // sitrec - premium models
        ['provider' => 'openai', 'model' => 'gpt-6-luna', 'label' => 'GPT-6 Luna'],
        ['provider' => 'gemini', 'model' => 'gemini-2.5-flash-lite', 'label' => 'Gemini 2.5 Flash-Lite'],
        ['provider' => 'anthropic', 'model' => 'claude-haiku-5-5', 'label' => 'Claude Haiku 5.5'],
        ['provider' => 'groq', 'model' => 'llama-3.3-70b-versatile', 'label' => 'Llama 3.3 70B (Groq)'],
    ],
    9 => [ // verified - cheapest capable models (default = cheapest available)
        ['provider' => 'gemini', 'model' => 'gemini-2.5-flash-lite', 'label' => 'Gemini 2.5 Flash-Lite'],
        ['provider' => 'openai', 'model' => 'gpt-6-luna', 'label' => 'GPT-6 Luna'],
        ['provider' => 'groq', 'model' => 'llama-3.3-70b-versatile', 'label' => 'Llama 3.3 70B (Groq)'],
    ],
    2 => [ // registered - same as verified
        ['provider' => 'gemini', 'model' => 'gemini-2.5-flash-lite', 'label' => 'Gemini 2.5 Flash-Lite'],
        ['provider' => 'openai', 'model' => 'gpt-6-luna', 'label' => 'GPT-6 Luna'],
        ['provider' => 'groq', 'model' => 'llama-3.3-70b-versatile', 'label' => 'Llama 3.3 70B (Groq)'],
    ],
];

// Get available models for a user based on their groups.
//
// The site's own model server comes first, so that a site which set one up gets it as the
// default (a request that names no model uses the first entry). $userId matters only to it:
// with LLM_GROUPS unset it serves every logged-in user, and a user signed in by certificate
// can have no group at all.
function getAvailableModels($userGroups, $userId = 0) {
    global $MODEL_PERMISSIONS, $OPENAI_API_KEY, $ANTHROPIC_API_KEY, $GROQ_API_KEY, $GROK_API_KEY, $GEMINI_API_KEY;

    $models = modelEndpointModelsFor($userGroups, $userId);
    $seen = [];

    // Collect models from all user groups (higher privilege groups first)
    $groupOrder = [3, 19, 14, 9, 2]; // admin, sitrec-plus, sitrec, verified, registered
    foreach ($groupOrder as $group) {
        if (in_array($group, $userGroups) && isset($MODEL_PERMISSIONS[$group])) {
            foreach ($MODEL_PERMISSIONS[$group] as $model) {
                $key = $model['provider'] . ':' . $model['model'];
                if (!isset($seen[$key])) {
                    // Only include if we have the API key for this provider
                    $hasKey = match($model['provider']) {
                        'openai' => !empty($OPENAI_API_KEY),
                        'anthropic' => !empty($ANTHROPIC_API_KEY),
                        'groq' => !empty($GROQ_API_KEY),
                        'grok' => !empty($GROK_API_KEY),
                        'gemini' => !empty($GEMINI_API_KEY),
                        default => false
                    };
                    if ($hasKey) {
                        $models[] = $model;
                        $seen[$key] = true;
                    }
                }
            }
        }
    }

    return $models;
}

// True if the user's groups permit exactly this provider+model. The endpoints call this
// rather than trusting the provider/model the browser sent - the browser picked them from
// a menu the server built, but nothing stops a hand-made request naming a pricier one.
function isModelAllowed($userGroups, $provider, $model) {
    if (!$provider || !$model) return false;
    foreach (getAvailableModels($userGroups) as $m) {
        if ($m['provider'] === $provider && $m['model'] === $model) return true;
    }
    return false;
}

// ─── REQUEST RULES BY MODEL ──────────────────────────────────────────────────────────
//
// What a model accepts in a request, decided from its id. chatbot.php and aimask.php both
// build OpenAI and Anthropic requests, so the rules live here, beside the model table,
// and not in two copies that can drift.

// Every GPT model from GPT-5 on, and the o-series, is a reasoning model: it takes only the
// default temperature and needs max_completion_tokens in place of max_tokens.
function isOpenAIReasoningModel($model) {
    return (bool)preg_match('/^(gpt-([5-9]|\d{2,})|o\d)/i', $model);
}

// The reasoning_effort to send with function tools, or null to send none.
//
// The first GPT-5 models need "low": "minimal" skips the reasoning pass that drives tool
// calling - gpt-5-mini at minimal effort narrates actions ("moving camera now...") WITHOUT
// emitting the tool calls - and the default "medium" (~10-15 s a call) makes the tool loop
// slow enough to hit PHP and proxy timeouts. Later models reject any effort but "none"
// together with function tools on /v1/chat/completions (gpt-5.6-sol, measured 2026-08-31;
// gpt-6-luna and gpt-6.1-terra, measured 2026-12-10), and at "none" they still made the
// tool call. The o-series has never been sent one.
function openAIToolEffort($model) {
    if (preg_match('/^gpt-5(-|$)/i', $model)) return 'low';
    if (preg_match('/^o\d/i', $model)) return null;
    return isOpenAIReasoningModel($model) ? 'none' : null;
}

// The effort value an OpenAI 400 asks for, or null. A model this file does not know yet
// names the value it needs: "Function tools with reasoning_effort are not supported for
// gpt-6-luna in /v1/chat/completions. To use function tools, use /v1/responses or set
// reasoning_effort to 'none'." Following it lets a new model work without a code change.
// src/CDirectLLMClient.js (remedyFor) does the same for the browser's own-key route.
function openAIEffortFromError($parsed) {
    $message = (string)($parsed['error']['message'] ?? '');
    return preg_match("/reasoning_effort[^.]*?to '([a-z]+)'/i", $message, $m) ? $m[1] : null;
}

// These two are constants of ai_models.php, not chatbot.php, on purpose: a top-level
// const in PHP exists only once execution reaches it, and chatbot.php continues a session
// (and calls the provider) from code above where they would be defined.
// The output limit for one Anthropic call. Claude 5.5 models think before they answer, and
// the thinking counts toward this limit, so the old 1024 could be used up by thinking alone
// and leave no reply. Output is billed as used, so a higher limit costs nothing by itself.
const ANTHROPIC_MAX_TOKENS = 4096;

// How hard a Claude model thinks. "medium" is the default of Haiku 5.5 and Opus 5.5, and the
// level Anthropic suggests for multistep tool use; Sonnet 5.5 would otherwise use "high",
// which is slower. Lower levels skip checks more often in a long prompt like this one.
const ANTHROPIC_EFFORT = 'medium';

// Whether a Claude model takes output_config.effort. Claude 4.6 and later do; Haiku 4.5 and
// older models reject it with a 400. The version is the number that ends the id, before any
// date: claude-opus-5 is 5.0, claude-haiku-4-5-20251001 is 4.5, claude-sonnet-5-5 is 5.5.
function anthropicModelTakesEffort($model) {
    if (!preg_match('/^claude-[a-z]+-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/i', $model, $m)) return false;
    $major = (int)$m[1];
    $minor = isset($m[2]) && $m[2] !== '' ? (int)$m[2] : 0;
    return $major > 4 || ($major === 4 && $minor >= 6);
}

// ─── PRICING ─────────────────────────────────────────────────────────────────────────
//
// USD per MILLION tokens, from the providers' published list prices. This lives beside the
// permission table for the same reason that table lives here: both describe a model, and a
// second copy would drift - a model added to a tier but not to this table silently logs as
// free, which is worse than not logging at all because it looks like a real number.
//
// Every model named anywhere in $MODEL_PERMISSIONS must appear here. modelsMissingPrices()
// below is the check; admin_dashboard.php surfaces any it finds on the AI Spend card.
//
// `promo` is a temporary rate with an end date. Hardcoding either rate alone is wrong half
// the time, so the rate in effect is chosen by date and the resulting cost is banked at the
// time of use (see logAIRequest) rather than re-derived later at whatever rate is current
// then. This mirrors src/BYOKUsage.js, which does the same for the browser BYOK path.
$MODEL_PRICES = [
    // List prices checked 2026-12-10 against each provider's pricing page.
    //
    // `cacheRead` is set where a cached input token is NOT billed at the provider's usual
    // multiple in AI_CACHE_MULTIPLIERS: Claude Sonnet 5.5 and Opus 5.5 read at 0.05x, and
    // gpt-6.1-terra at $0.05 (0.05x). The default would overstate those turns.
    //
    // `longPrompt` is a second rate for a request whose whole prompt (uncached + cache
    // reads + cache writes) is longer than `over` tokens. Claude Haiku 5.5 costs 5x above
    // 100,000 tokens. Each request is priced on its own, as the provider bills it.
    //
    // OpenAI
    'openai:gpt-6-luna'                 => ['input' => 0.10, 'output' => 0.50],
    'openai:gpt-6.1-terra'              => ['input' => 1.00, 'output' => 5.00, 'cacheRead' => 0.05],
    // Google
    'gemini:gemini-2.5-flash-lite'      => ['input' => 0.10, 'output' => 0.40],
    // Anthropic
    'anthropic:claude-haiku-5-5'        => ['input' => 0.10, 'output' => 0.50,
                                            'longPrompt' => ['over' => 100000, 'input' => 0.50, 'output' => 2.50]],
    'anthropic:claude-sonnet-5-5'       => ['input' => 2.00, 'output' => 10.00, 'cacheRead' => 0.05],
    'anthropic:claude-opus-5-5'         => ['input' => 4.00, 'output' => 20.00, 'cacheRead' => 0.05],
    // Groq. Priced per-token like the rest; kept here so a Groq turn is not logged as free.
    'groq:llama-3.3-70b-versatile'      => ['input' => 0.59, 'output' => 0.79],
    // xAI. grok-4-fast may alias to a pricier Grok-4.3, so this is a FLOOR, not a promise -
    // another reason the model stays admin-only.
    'grok:grok-4-fast'                  => ['input' => 0.20, 'output' => 0.50],
    // Models no longer offered in the table above. Kept so that a site which adds one back
    // to its own tier list still has its spend priced, not logged as unknown.
    'openai:gpt-5-mini'                 => ['input' => 0.25, 'output' => 2.00],
    'openai:gpt-5-nano'                 => ['input' => 0.05, 'output' => 0.40],
    'anthropic:claude-haiku-4-5-20251001' => ['input' => 1.00, 'output' => 5.00],
    'anthropic:claude-sonnet-4-6'       => ['input' => 3.00, 'output' => 15.00],
    'anthropic:claude-opus-4-8'         => ['input' => 5.00, 'output' => 25.00],
];

// How a cached input token is billed relative to a full-price one.
//
// Anthropic's are exact and load-bearing: chatbot.php sets three cache breakpoints, so most
// input on that path is a cache READ, and folding those tokens in at the full rate would
// overstate an Anthropic turn several-fold.
//
// The others are best-effort list-price estimates for providers whose caching is automatic
// and not separately itemised on the invoice. They are applied only to tokens the provider
// itself reported as cached, so an error here moves the cost estimate, never the token
// counts - which is why the raw counts are stored alongside the money.
const AI_CACHE_MULTIPLIERS = [
    'anthropic' => ['read' => 0.1,  'write' => 1.25],  // documented, 5-minute TTL
    'openai'    => ['read' => 0.1,  'write' => 1.0],   // automatic caching, no write premium
    'gemini'    => ['read' => 0.25, 'write' => 1.0],   // implicit caching
    'groq'      => ['read' => 1.0,  'write' => 1.0],   // no prompt caching
    'grok'      => ['read' => 1.0,  'write' => 1.0],   // no prompt caching
];

// The per-million rates in effect at $atTs (defaults to now), or null for an unpriced model.
// $promptTokens selects the long-prompt rate where a model has one; null means a request of
// unknown length, which is priced at the normal rate. `cacheRead` is the multiplier for a
// cached input token when this model's differs from its provider's.
function pricesForModel($provider, $model, $atTs = null, $promptTokens = null) {
    global $MODEL_PRICES;
    $entry = $MODEL_PRICES[$provider . ':' . $model] ?? null;
    if (!$entry) return null;
    $at = $atTs === null ? time() : $atTs;
    if (isset($entry['promo']) && $at < $entry['promo']['until']) {
        $rates = ['input' => $entry['promo']['input'], 'output' => $entry['promo']['output']];
    } elseif (isset($entry['longPrompt']) && $promptTokens !== null && $promptTokens > $entry['longPrompt']['over']) {
        $rates = ['input' => $entry['longPrompt']['input'], 'output' => $entry['longPrompt']['output']];
    } else {
        $rates = ['input' => $entry['input'], 'output' => $entry['output']];
    }
    if (isset($entry['cacheRead'])) $rates['cacheRead'] = $entry['cacheRead'];
    return $rates;
}

// USD for one normalised usage record. $usage uses the shape every provider is converted to
// in chatbot.php: inputTokens is the FULL-PRICE portion only, with cached tokens counted
// separately, because that is the only split that can be priced correctly.
//
// Returns null - not 0 - when the model has no price on file. A missing price is unknown
// cost, and silently calling it zero is how an unpriced model hides in a total.
function aiCostUSD($usage, $provider, $model, $atTs = null) {
    $in  = (int)($usage['inputTokens'] ?? 0);
    $out = (int)($usage['outputTokens'] ?? 0);
    $cr  = (int)($usage['cacheReadTokens'] ?? 0);
    $cw  = (int)($usage['cacheWriteTokens'] ?? 0);

    $prices = pricesForModel($provider, $model, $atTs, $in + $cr + $cw);
    if (!$prices) return null;
    $mult = AI_CACHE_MULTIPLIERS[$provider] ?? ['read' => 1.0, 'write' => 1.0];
    $readMult = $prices['cacheRead'] ?? $mult['read'];

    return ($in  * $prices['input']
          + $cr  * $prices['input'] * $readMult
          + $cw  * $prices['input'] * $mult['write']
          + $out * $prices['output']) / 1000000.0;
}

// Models that a tier can reach but that have no price on file, so their spend would be
// logged as unknown. Surfaced in admin_info.php so adding a model to a tier without adding
// its price is visible rather than discovered later in a total that reads too low.
function modelsMissingPrices() {
    global $MODEL_PERMISSIONS, $MODEL_PRICES;
    $missing = [];
    foreach ($MODEL_PERMISSIONS as $models) {
        foreach ($models as $m) {
            $key = $m['provider'] . ':' . $m['model'];
            if (!isset($MODEL_PRICES[$key]) && !in_array($key, $missing, true)) {
                $missing[] = $key;
            }
        }
    }
    return $missing;
}

// Pick the lowest estimated-cost model from an already permission- and key-filtered list.
// The weighting reflects this assistant's measured shape: a large cached/system input and
// a comparatively short reply. Unknown-price models lose to every priced model and are
// used only if the list contains nothing priceable.
function economyModelFor($models, $estimatedInputTokens = 25000, $estimatedOutputTokens = 1000) {
    if (empty($models)) return null;
    $best = null;
    $bestScore = INF;
    foreach ($models as $candidate) {
        $prices = pricesForModel($candidate['provider'], $candidate['model']);
        if (!$prices) continue;
        $score = $estimatedInputTokens * $prices['input']
            + $estimatedOutputTokens * $prices['output'];
        if ($score < $bestScore) {
            $best = $candidate;
            $bestScore = $score;
        }
    }
    return $best ?? $models[0];
}
