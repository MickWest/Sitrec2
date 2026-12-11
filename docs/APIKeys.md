# Your API Keys: where they are stored and how they are protected

Sitrec lets you supply your own API keys — for the AI assistant, for Google's 3D tiles, for
Cesium Ion, and for live data feeds. An AI, Google or Cesium Ion key replaces Sitrec's shared
quota. A live-feed key turns on a feed that Sitrec does not provide by itself. You manage them
in **Sitrec → Settings → API Keys…**.

This page tells what Sitrec does with your keys, what protects them, what does not, and how
to limit the damage if something goes wrong. It describes what the code does today. The last
section covers model choice, local servers and voice.

---

## The short version

- Your keys are stored **only in your own browser**, in IndexedDB (the browser's built-in
  database), on the machine you typed them into. They are **never sent to the Sitrec server**.
- Each key is sent **only to the provider it belongs to** — your Anthropic key to
  Anthropic, your OpenRouter key to OpenRouter, your Google key to Google, and so on.
- Sitrec **never displays a stored key back to you**, not even the last few characters. The
  dialog shows only "Set", "Off" or "Not set".
- Keys are **obscured at rest**, so they are not sitting in the database as readable text.
  This is a guard against accidental exposure, **not** real encryption — see below.
- Anything that can run JavaScript on the Sitrec site can still obtain them.
- Use **narrowly scoped keys with spending limits set at the provider**. Sitrec cannot do
  this for you.

---

## Adding a key

Every key is optional. The table under "Where each key *is* sent" lists what each one is for.

1. Open **Sitrec → Settings → API Keys…**.
2. Find the row for the provider. To get a key, click the row and follow **Where to get one**.
3. Press **Set…**, paste the key in the box, and press **Save**.
4. Check that the row now reads "Set". For an AI key, the **AI Model** list gains
   "(your … key)" entries.

Reload Sitrec after you add a Google or Cesium Ion key. The Terrain menu builds its 3D building
controls when it loads. The key alone does not load buildings: your login also needs access to
3D buildings. If you are not logged in, or you use the desktop app or a serverless build, the
**3D Buildings** box appears and takes a tick, but no buildings load.

A custom endpoint is set up differently: see "Your own server" below.

---

## Where the keys are stored

Keys live in your browser's **IndexedDB**, in a database named `SitrecDB`, in the
`settings` object store, under names prefixed `byok_` — for example `byok_anthropic`,
`byok_openrouter`, or `byok_google-maps`.

The address of a custom endpoint (see "Your own server" below) is in the same store, under
the name `sitrecByokEndpoints`. It is stored as plain text. It is not obscured like a key.

IndexedDB is **origin-scoped**. An origin is the scheme and site name of a web address, such as
`https://www.metabunk.org`. Data saved by that origin can only be read by pages served from it.
An origin is the whole site, not one path, so every page on the site shares this storage,
including pages that are not part of Sitrec. Another website cannot read Sitrec's storage, and
Sitrec cannot read another site's.

Practical consequences of storing them there:

- They stay on **one browser on one machine**. They do not sync to other devices, and they
  are not part of your Sitrec account.
- They **survive a reload** and a browser restart, which is the point — you enter a key
  once, not every session.
- Clearing "cookies and site data", or using the browser's "forget this site", will delete
  them, along with your other Sitrec settings.
- A **private/incognito window** gets its own storage that is discarded when the window
  closes.

### They are obscured, not encrypted

Stored values are wrapped with AES-GCM before being written, so what sits in the database is
an opaque blob beginning `sitrec-obf-v1:` rather than a recognisable `sk-ant-...` string.

The passphrase used to wrap them is a fixed value compiled into Sitrec's public JavaScript,
so anyone with the code can unwrap the value. This is *obfuscation*, not encryption.

It keeps the key from appearing as recognizable plain text in, for example:

- a screenshot or screen-share showing the browser's storage inspector
- a browser-profile backup, sync blob, or disk image read casually
- a support request where someone pastes their stored settings

It gives no protection against software running on the page, which can ask Sitrec for the key
and be handed it.

Genuine encryption at rest would require a passphrase **you** type each session, so the
unwrapping secret is never stored alongside the data. Sitrec does not currently offer that.

---

## Where the keys are *not* stored

This matters as much as where they are, so it is enforced in several independent places:

**Never in your Sitrec settings.** Sitrec's settings are sanitised and can be saved to the
Sitrec server and to a cookie. Keys are deliberately kept in a *separate* storage namespace
so they never pass through that path. As a second layer, both the browser-side and
server-side settings sanitisers are **allowlists** — they copy only the specific known
settings fields and silently drop everything else — so even a bug that put a key into the
settings object would not get it as far as the server.

**Never in a saved or exported sitch.** A sitch records the scene, not your credentials.
Sharing a sitch file, or a share link, does not share your keys. Someone who opens it uses
their own keys and what Sitrec offers them. If they have no access to 3D buildings, the sitch
opens without them.

**Never in the built-in AI assistant's context.** The assistant built into Sitrec is never told
your key, and it has no tool that can read it. This matters because a sitch loaded from a link
can contain text written by someone else, and that text can try to manipulate the assistant.
It cannot make the assistant reveal a key it was never given. An outside AI client is a
different matter: see "What is *not* protected" below, and [SitrecBridge](MCPBridge.md).

**Never in Sitrec's usage logs.** When you use your own AI key, the request goes straight from
your browser to the provider. Sitrec's server is not involved and does not count it. Usage
figures shown in the API Keys dialog are counted locally, in your browser, for your benefit.

**Never in the interface.** Sitrec puts no part of a key in any label, tooltip, menu or chat
message. This is deliberate and was tightened after review: menu labels in Sitrec are collected
and sent to the AI provider as part of describing the app, so a key fragment in a label
would have travelled further than expected. The dialog shows only "Set", "Off" or "Not set".

---

## Where each key *is* sent

Each key goes to exactly one destination — the provider that issued it:

| Key | Sent to | Purpose |
|---|---|---|
| Anthropic | `api.anthropic.com` | Runs the AI assistant on your account |
| OpenAI | `api.openai.com` | Runs the typed and spoken assistant on your account |
| OpenRouter | `openrouter.ai` | Runs the assistant on models from many vendors, through OpenRouter, on your account |
| Custom endpoint | the address you enter | Runs the assistant on your own server |
| Google | `tile.googleapis.com` | Photorealistic 3D tiles |
| Cesium Ion | Cesium Ion servers | OpenStreetMap (OSM) 3D buildings |
| Windy | `api.windy.com` | Worldwide live webcams |
| AISStream | `stream.aisstream.io` | Worldwide live ship positions |
| TomTom | `api.tomtom.com` | Live road traffic incidents |

These requests go **directly from your browser to the provider**. They do not pass through
the Sitrec server, which means Sitrec cannot see them — and also means the provider sees
your browser's IP address rather than Sitrec's.

One request is made without any key, and whether or not you have stored one: Sitrec fetches
OpenRouter's public price list so it can estimate what a model costs (see "Which models you
get" below). With no AI key stored, this happens each time Sitrec loads. It carries no
credential. OpenRouter sees your browser's IP address, as any provider does.

For OpenRouter, the key itself goes only to OpenRouter, but the request is routed onward to
the selected upstream model provider. That means the Sitrec system instructions, your chat
history and current message, tool definitions, and tool results are visible to OpenRouter
and to that upstream provider. Do not use this route for material you are unwilling to send
to both services.

Two consequences worth knowing:

- **The provider's own dashboard is the authority** on your usage and spend. Sitrec's
  figures are a local estimate to help you notice a problem early.
- Some providers do not permit direct browser access at all, which is why not every service
  can be used this way.

---

## What protects the keys

**Origin isolation.** Browsers prevent one site reading another's IndexedDB. This is the
main structural protection and it is enforced by the browser, not by Sitrec.

**No display, anywhere.** A key that is never rendered cannot be read over your shoulder,
captured in a screenshot, or copied into a bug report or screen recording. When you replace
a key, the field starts empty rather than pre-filled with the old one, so the stored value
is never put back on screen. Entry fields are password-type.

**Separate storage namespace plus allowlist sanitisers**, as described above — two
independent mechanisms that must both fail before a key could reach the server through your
settings.

**Escaping untrusted text in the interface.** Sitrec displays names that come from files you
open — track names from a KML, titles from a shared sitch. Those are inserted as plain text,
never as markup, so a maliciously named file cannot inject code into the page and read your
storage. This was hardened specifically because storing credentials raises the stakes: the
underlying weakness existed before, but there was less worth stealing.

**Restricting what the AI assistant can do.** The assistant cannot fetch a web address of
its own choosing, so text hidden in a shared sitch cannot instruct it to send your data
somewhere. New functions that could do so must be explicitly reviewed before they can be
added — this is checked automatically when Sitrec's code changes.

---

## What is *not* protected

**Anything running on a page of the same site can read the keys.** IndexedDB is readable by
JavaScript on the same origin. That includes:

- **Browser extensions** you have installed that are permitted to run on the page.
  Extensions are outside Sitrec's control entirely.
- **A cross-site scripting flaw in Sitrec.** Sitrec escapes untrusted text at the points
  known to matter, and this is tested automatically, but no application can promise it has
  found every such flaw. Code running on the page can read the stored values *and* unwrap
  them, because it has the same fixed passphrase the app does.
- **An AI client connected through [SitrecBridge](MCPBridge.md).** The Bridge has a tool that
  runs JavaScript in the Sitrec page, so a connected client can read stored keys. Connect only a
  client that you trust. The [ChatGPT site tools](WebMCP.md) have no such tool.

**Sitrec's Content-Security-Policy is partial.** It blocks a few specific injection routes
(`object-src`, `base-uri`, `form-action`), but it does **not** restrict which `https://` addresses
the page may send data to. That restriction — the one that would contain an exfiltration attempt
— is not currently possible, because Sitrec can be asked to load a situation file from *any*
web address, and that feature and a restrictive policy are mutually exclusive.

**Anyone with access to your computer or browser profile** may be able to recover the keys.
The obfuscation described above makes casual discovery harder, but it is not a barrier to
anyone who is actually looking. A shared or unlocked machine means shared keys.

**Sitrec cannot limit your spending at the provider.** AI keys have no limit in Sitrec, so the
provider's cap is the only limit on AI spend. The API Keys dialog has **Max Google 3D sessions
per day** and **Max Cesium data per day** boxes, but do not use them as caps. After you reach the
Google limit, each new page load can still start a session. Sitrec counts Cesium data but does
not stop at the Cesium limit. Both counts are kept in your browser only: clearing site data
resets them.

---

## Recommended practice

1. **Create a key for Sitrec alone**, not one reused across projects. Then revoking it
   affects nothing else.
2. **Restrict the key at the provider.** Most allow limiting a key to specific APIs, and
   Google keys can be restricted to specific websites (HTTP referrers). A key restricted to
   the Maps Tiles API and to the Sitrec site is of little use to anyone who steals it. Enter
   the whole site, for example `https://www.metabunk.org/*`, not the `/sitrec/` path. The
   browser sends Google only the site address.
3. **Set a spending cap or budget alert with the provider.** This is the only limit that
   cannot be bypassed by clearing browser data.
4. **For Google 3D tiles, check the session count in the API Keys dialog.** Click the row to see
   it. Do not use Max Google 3D sessions per day as a cap: see "What is *not* protected".
5. **Do not use your own keys on a shared or public computer.**
6. **Check the provider's dashboard occasionally.** It is the authoritative record.
7. **Remove keys you have stopped using** — "Clear" in the dialog deletes the stored value.

---

## Removing a key

Open **Sitrec → Settings → API Keys…** and press **Clear** on that provider. The stored value is
deleted from IndexedDB immediately. On the **Custom endpoint** row, **Clear** deletes the address
and the key together.

Clearing the browser's site data for Sitrec removes all of them at once, along with your
other Sitrec settings.

If you believe a key may have been exposed, **revoke it at the provider**. Deleting it from
Sitrec removes your copy, but only the provider can invalidate a key that has already been
copied elsewhere.

**Keeping a key without using it.** Each row in the dialog has a tick box. Untick it to keep
the key stored but stop Sitrec reading it. The row then reads "Off". Terrain and typed AI then
use what Sitrec itself offers you — useful for running a session on Sitrec's account without
having to paste the key again afterwards. The spoken assistant, the live feeds and a custom
endpoint have no Sitrec fallback, so they stop until you tick the box again. Untick every AI key
and the "(your … key)" and "(your endpoint)" entries disappear from the AI Model list, exactly
as if no key were stored.

---

## Using your own AI models

The AI Settings folder in Settings exists only when the installation has the assistant switched on. The
desktop app and serverless builds have it off. A self-hosted server needs
`CHATBOT_ENABLED=true` in `shared.env`. With the assistant off, an AI key has nothing to run.

**Sitrec Focused** (Settings → AI Settings or the Assistant header menu) defaults to on. Switch it off to
allow general conversation with your own-key models or custom endpoint, including voice.
This changes the topic instructions, not billing: requests still include Sitrec context and
recent chat history. Longer conversations and replies can increase your API costs. Turning
it off shows a cost notice; provider spending caps or budget alerts remain the billing
protection. Sitrec-provided models keep their existing topic restriction.

### Which models you get

**Every model your key can reach**, not a shortlist Sitrec chose. When you save a key,
Sitrec asks that provider what your account has access to — `/v1/models` at Anthropic,
OpenAI and OpenRouter — and puts the answer in the **AI Model** list, newest first, marked
"(your … key)". A model released after your copy of Sitrec was built appears anyway, with
no update needed.

From an OpenAI key, some models are left out, because they cannot run the assistant rather than
as a judgement about them: models for a different job entirely (embeddings, speech, images,
moderation, video), older completion-only models, and the web-search and deep-research variants,
which bring their own fixed tool set and refuse Sitrec's. The spoken assistant's realtime models
are absent from the typed list too — they serve a different API and get their own **Voice
Model** dropdown, below Sitrec Focused in Settings → AI Settings. From OpenRouter, only models that accept
tools are listed.

Any other model your key lists is offered. If one of them turns out not to work, the
provider's own message says so and names the model. The list is refreshed when you change
a key, and at most once a day otherwise.

**By default you see only each provider's newest generation.** Tick **Enable old AI
models**, below Voice Model in Settings → AI Settings, to see the rest. Sitrec works out what "newest"
means from the version numbers the provider reports, so a family released tomorrow is current the day it appears. A model
you have already selected stays in the list either way, so turning the option off never
moves you to a different model. A custom endpoint is not filtered: its list shows every model
the server reports, so this option has no effect on it.

**Cost for those models** is estimated from a public price list published by OpenRouter,
which covers the same upstream models. It is fetched without any key. Where a model is not on
that list, Sitrec has no price for it, and the dollar total leaves it out. **AI Effort** and
**Refusal Fallback** change what the provider charges; see
[Choosing a model](AIAssistant.md#choosing-a-model). As always, the provider's own dashboard is
the authority.

### Your own server: local models and internal endpoints

**Custom endpoint** points the assistant at a server you run — a model on this machine, or
an endpoint inside your network — instead of a hosted provider. Your browser sends the
requests to it, so only your browser uses it.

A site can also have its own model server, which its operator sets up for all of its users.
Its models show in the **AI Model** list without "(your endpoint)", and Sitrec's server sends
the requests to it, so you need no setting and no key. Operators: see
[Your own model server](dev/Installing-and-configuring.md#your-own-model-server).

In the API Keys dialog, click the **Custom endpoint** row to open it, then enter three things:

- **Address.** Where the API lives, for example `http://localhost:11434/v1` for Ollama,
  `http://localhost:1234/v1` for LM Studio, or `https://llm.internal.example/v1` for a
  gateway. The `http://` examples fail on `www.metabunk.org`: see below. A base address is
  enough. The chat address and the model-list address that Sitrec will use are shown
  underneath. If your server mounts the API somewhere unusual, paste the
  full path to the completions endpoint and that is used as given. The address is saved when
  you leave the box or press Enter.
- **Format.** The wire protocol the server speaks, not the vendor. Most self-hosted
  servers use the **OpenAI-compatible** format — Ollama (at its `/v1` path), LM
  Studio, llama.cpp's server, vLLM, LocalAI, Jan, text-generation-webui, and LiteLLM, which
  can put that shape in front of almost anything else. **Anthropic-compatible** is there for
  gateways that serve `/v1/messages`.
- **Key** — optional, and usually not needed for a model running on your own machine. Use the
  **Key…** button on the row. Leave it empty and no credential header is sent at all.

Press **Test** to check the address before starting a conversation. If it cannot reach the
server, its message names two causes: nothing is listening, or the origin is not permitted. It
cannot tell which, and a request that the browser blocks for another reason gives the same
message. See the `http://` rules below. It also reports a rejected key. On success it gives the
number of models and the first four names.

**The first thing to configure is CORS (cross-origin resource sharing).** A browser will only talk to
another origin if that origin says it may, and most local servers permit only requests from
`localhost` by default. Sitrec is not served from localhost, so you have to add its origin.
For Ollama that means setting `OLLAMA_ORIGINS` to include the address shown in the dialog
before starting it; other servers have an equivalent setting. This is a property of every
browser, not something Sitrec can work around.

The server must also allow the request headers that Sitrec sends. These are the requests:

| Request | Method and address | Headers |
|---|---|---|
| Chat, OpenAI-compatible | `POST <address>/chat/completions` | `Content-Type`; `Authorization: Bearer <key>` if a key is set |
| Chat, Anthropic-compatible | `POST <address>/messages` | `Content-Type`, `anthropic-version`; `x-api-key` if a key is set |
| Model list, and **Test** | `GET <address>/models` | the same key header as the chat request for that format, if a key is set; no headers without a key |
| Is the model loaded? (before each message) | `GET <host>/api/ps` | no headers |

If you entered the full path to the completions endpoint, the chat request goes to that path,
and the model list goes to the same path with `/chat/completions` (or `/messages`) replaced by
`/models`. For the last request, `<host>` is the address without its final `/v1` or `/api`:
`http://localhost:11434/v1` gives `http://localhost:11434/api/ps`.

If a server permits the origin but not one of these headers, the browser blocks the request
before it is sent, and Sitrec reports that it could not reach the server. On a gateway, add the
headers to its `Access-Control-Allow-Headers` setting.

**On `www.metabunk.org`, the address must start with `https://`.** That site's security policy
blocks every plain `http://` address, including `localhost`, whatever your server allows. To use
a local model there, give it an `https://` address that your browser trusts.

The `http://` examples work only on an installation with no such policy. There, Chrome allows
plain `http://` from a secure page to this machine (`localhost` or `127.0.0.1`), and to an
address on your network written as an IP number or a `.local` name. Any other address needs
`https://`. Chrome asks for your permission before a public page can reach your machine or your
network. Allow it, or the request fails.

**The model must support tool calls, and it needs a large context window.** The assistant
works by calling Sitrec's tools, and each request defines more than a hundred of them. The
first request of a conversation is about 18,000 tokens: the system instructions and the tool
definitions. Each message, reply and tool result adds to that. The context window must hold
all of it, so set it to 32,768 tokens or more. Ollama's default is 4,096 tokens, which is too
small. Set `OLLAMA_CONTEXT_LENGTH=32768` before you start Ollama, or make a copy of the model
from a Modelfile with `PARAMETER num_ctx 32768`. The OpenAI-compatible address that Sitrec
uses cannot change the context size for each request.

**The first reply can take minutes.** Before a local server can answer, it must load the model
and then process the whole prompt. On an M-series Mac with a 27-billion-parameter model, a
first short question took about three minutes, and later replies took about three seconds.
Greetings such as "hello" are answered by Sitrec itself and never reach the model, so test
with a real question. Before
each message, Sitrec asks the server whether the model is loaded (the `/api/ps` request in the
table above). If it is not loaded, the **Thinking…** line says that the first reply may take a
few minutes. Only Ollama answers this request. Another server answers with an error, or the
browser blocks the request. Sitrec then shows no warning, but the browser console can show the
error.

Sitrec waits up to 10 minutes for each reply from a custom endpoint, at every **AI Effort**
level. After that it stops the request and shows an error.

Two consequences of running your own model are worth stating plainly: **the conversation
still leaves the browser**, to your server, with the same system instructions, tool
definitions and tool results any other route sends — the difference is that you control
where it lands. And **cost cannot be estimated**, because Sitrec has no price for a model it
has never heard of, so the dollar total leaves those requests out.

### The OpenAI key

The **OpenAI** key runs both halves of the assistant on your account: the typed chat, via
the "(your OpenAI key)" entries in the AI Model list, and the microphone button in the
Assistant window.

OpenRouter also reaches models OpenAI does not serve.

Three things about the spoken assistant are worth knowing before you supply a key:

- **Your microphone audio leaves your browser.** While a voice session is running, what
  your microphone hears is streamed live to OpenAI, along with the same Sitrec system
  instructions, tool definitions and tool results a typed session sends. The connection is
  browser-to-OpenAI; the Sitrec server is not in the path and sees none of it. The session
  starts only when you press the microphone button, and it ends when you press it again,
  press New Chat, close the Assistant, or load a different sitch.
- **Your browser will ask for microphone permission.** If you refuse, nothing is sent and
  no request is spent.
- **Spoken tokens are billed at realtime-audio rates**, which are higher than text rates.
  Check OpenAI's current pricing. Sitrec's estimate prices audio and text tokens at their own
  rates, and the spending limit you set at OpenAI is the limit that binds.

**Choosing a voice model.** **Sitrec → Settings → AI Settings → Voice Model** lists every realtime model your
OpenAI key can reach. Leaving it on *Default* uses `gpt-realtime-2`, which is the one with
a published price on file, so the API Keys dialog can estimate what a conversation cost.
Another model may work, but if it has no price on file, the dollar total leaves it out. The
Assistant window's header shows which model is answering, and switches to the voice one while the microphone is open.

While the session is live, **both** microphone buttons — the one in the Assistant header and
the one in the menu bar, left of the version number — turn into a pulsing red badge, and the
menu-bar one reads **REC**. Either one stops the session. The menu-bar button is the
dependable indicator: the Assistant window can be scrolled, closed or hidden behind
another, and the menu bar cannot.
