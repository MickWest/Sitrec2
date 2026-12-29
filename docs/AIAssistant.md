# The AI Assistant

Sitrec has a built-in assistant that both answers questions about the application and
operates it. Ask it to move the camera to a place, set the date and time, load the
satellites that were up that night, point at Jupiter, or change a menu setting, and it does
the thing rather than telling you where the control is.

The assistant can read measurements from the open scene. Ask “When did these two tracks come closest?” or “How well do the landmarks fit?” Give the place, time and direction if they are missing. The assistant can request a star solve or motion estimates without receiving the video itself. Check the result against the image.

**Help → Analysis tools** (Ctrl+K or Command+K) opens the same calculations for direct use. Search by task, select an operation, enter exact values and choose **Run**. **Copy results** includes the summary and tab-separated rows. For screen control, use the visible fields and result table. The Help menu search also recognizes terms such as “ridgeline” and “camera shake”. See [Find an analysis](MCPBridge.md#find-an-analysis) for inputs, units and limits.

To use it, log in, or add your own key or server: see [Choosing a model](#choosing-a-model). You
log in from **File → Server**, as [What the Server menu does](SavingAndLoading.md#what-the-server-menu-does)
explains. An installation can turn the assistant off, and then Help has no AI Assistant entry.

Open it with **Help → AI Assistant**, or press **Tab** when the scene has focus.
You can drag the window, resize it, scroll the log with the wheel, and select and copy text.
Click the scene and press **Tab** again to hide the Assistant, or click the **X**.
**Esc** also hides a floating Assistant. In menus, dialogs and the Assistant itself,
**Tab** and **Shift+Tab** move between controls. The up arrow recalls what you last typed,
and the **+** in the header starts a fresh conversation.

![The Assistant window below the menu bar. Its header has the title Assistant, a plus icon, a microphone, the model id gpt-5-mini and five window icons. The log holds three typed commands and their replies, above a greater-than prompt](docimages/ai-assistant-window.jpg)

Type at the **>** prompt, under the log. In the header, click **Assistant** to open the header menu.
**+** and the 🎤 come next, then the model id, here gpt-5-mini. The other icons are the usual
[view header](UserInterface.md#the-view-header) icons. The 🎤 in the menu bar is the
[second microphone button](#speaking-to-it). The three replies here came from the
[pattern matcher](#some-commands-never-reach-a-model), not from a model.

## What it can do

The assistant is handed the same set of functions Sitrec exposes to any automation — around
a hundred of them in a loaded sitch — plus the ability to list and set every control in every
menu. "Anything you could reach through a menu" is roughly the right mental model, with a
number of extras that have no menu entry at all.

| Area | Things to ask for |
| --- | --- |
| Camera and place | "go to 51.5, -0.12 at 200 m", "put the camera at eye level", "what is the ground altitude here?", "delete the Rome pin" |
| Time and playback | "set the time to 21:40 on 3 June 2024", "go to frame 300", "play", "what time is it now?" |
| The sky | "point at Jupiter", "lock onto the Moon", "point at Orion's Belt", "load LEO satellites for this date", "find the satellite called Starlink-1234" |
| Menus | "use OSM imagery", "ambient lighting only", "turn the frustum off", "put satellite names in the look view" |
| Objects | "make all the objects spheres", "use a 737 model", "make it 3 m across", "add an object at 33.1, -117.3, 1500 m" |
| Views and layout | "hide the video view", "arrange the views in columns", "full screen", "please hide the menu bar and the timeline" |
| Tracks | "what tracks are loaded?", "where is the target at frame 120?" |
| Notes, saving, sharing | "add a note saying …", "save the sitch", "give me a share link" |
| The documentation | "how do I mask out the trees?", "what is a traverse?", "what's new?" |

Some of the more specialist things are there too, but are worth asking for by name: the Fit
Camera to Points tool, synthetic buildings, cloud layers and ground overlays, the nearest
weather-balloon soundings, and an object that walks a list of waypoints. The assistant loads
the tools for buildings, cloud layers, ground overlays and waypoints only when it needs them,
which adds one step.

Two things it deliberately cannot do. It cannot fetch a web address of its own choosing, and
it cannot write or run a [scripted camera move](ScriptedVideo.md), because those scripts are
real code. Both are withheld because a sitch opened from a link can contain text somebody
else wrote. [Your API Keys](APIKeys.md) gives the reason for web addresses.

## Some commands never reach a model

A small pattern matcher inside Sitrec recognises common phrasings and carries them out on the
spot, with no model involved: `play`, `pause`, `frame 300`, `load starlink`,
`ambient only`, `use esri`, `use osm`, `go to Denver`, `point at Saturn`, `what is 2+2`. You will
notice these because they answer instantly.

Map-source names also work alone: `ESRI`, `OSM`, `MapBox`, or a full name from
the Map Type menu selects that map. These names take priority over place lookup
in chat, so `ESRI` does not navigate to a business with that name. Use an explicit
`go to …` request when you do mean a location.

Chat uses the same navigation parser as **Go To** (`G`). Both accept a place and
time together, such as `Bingley Jun 10 6PM` or `go to Paris tomorrow at noon`.
Commas and order are optional: `12PM Bingley`, `Bingley 12PM`, and
`June 10 Bingley 6PM` are understood by recognizing the date/time content around
the place name. Navigation switches to the destination's time zone, even for a place alone.
Any requested date is resolved first so the local time uses that date's daylight
saving rule (for example, 6PM BST in Bingley on June 10). An explicit UTC marker,
offset or zone (`3pm EST`) still takes precedence when interpreting the time. A time
word, a comma and a US state is a town (`Sunrise, Florida`). Every form is in
[Date and time formats](TimeAndSync.md#date-and-time-formats). A direction such as
`look north` or `Bingley 9pm, facing 270` also turns the camera; in chat it needs a word such
as `look` or `facing`. See [Turn to a direction with Go To](CameraAndTarget.md#turn-to-a-direction-with-go-to). A
time without a date keeps the sitch date; `yesterday`, `today`, `tomorrow` and a weekday
(`Wednesday`, `next Friday`) use the real calendar date, and `now` uses the real clock. Navigation drops a pin
named for the place, without the time or command words. Going to the same place again uses that
pin, and does not add another.

Place lookup checks actual names, including alternate names such as `NYC`.
Map metadata flags do not count as names. A single word must match a town,
region, or prominent feature; add the region or a more specific name to find
a small village, shop, or other minor feature. The same check applies when your words are
only a small part of a much longer name: some map names are whole sentences.
Hospitals, shops, stations, and similar facilities require a fuller name or a
location qualifier even when their importance score is high: use `HUG Geneva`,
for example, rather than `hug`. City aliases such as `NYC` still work alone.

`sunrise`, `sunset`, `moonrise`, `moonset`, `dawn`, `dusk`, `morning`, `evening`,
and `night` use the requested date and location. For example, `Bingley June 10 sunset`
and `sunset Bingley June 10` select the same instant. A time alone uses the current
map location and sitch date. These names also work in the Time menu's text field.
Sun and Moon rise/set times use the apparent horizon; dawn and dusk mean civil
twilight (the Sun at −6°). Morning is one hour after sunrise, evening one hour
before sunset, and night one hour after civil dusk. Local terrain and buildings
are not included. If an event does not occur on that date, the request fails
instead of silently choosing a different day's event.

Add a duration with `before` or `after`: `an hour after sunset`,
`30 minutes before sunrise`, `half an hour before moonrise`, or
`Bingley June 10 1 hour 30 minutes after sunset`. Seconds, minutes, hours, and
days accept numbers or common number words; half and quarter hours also work.
Modifiers work with clock times too, such as `15 minutes before noon`. The
duration is applied after resolving the event, and can cross midnight or a
daylight saving change.

If Go To cannot understand or find a destination, it offers **Edit request** or
**Continue in Chat**. Continue in Chat opens the Assistant and submits the
request immediately. This option is available when the sitch has
an Assistant view.
Continue in Chat is the default choice. Arrow keys or Tab select an option,
Enter activates the option with the green outline, and Escape cancels.

Anything it does not recognise goes to the model, and anything beginning "how" or "why" always
goes to the model.
If the assistant asks a question, your next reply goes directly to the model with
the conversation history, even if it looks like a location, time, or local command.
After any reply from the model, a place name alone (`Rome`) also goes to the model, so a short
answer such as `still not` is not looked up as a place. `go to Rome` still goes there at once.

The matcher also tries any typed message that starts with show, hide, enable, disable, turn on
or turn off, or that ends with on, off, visible, hidden, enabled or disabled. It sets the first
control whose name overlaps your words, in any menu. That can be the wrong control. The reply
only repeats your words, as in "Disabled the video window", and does not name the control that
changed. To avoid this, start the request with another word, as in "please hide …", and do not
end it with one of those words.

## It changes your sitch

Most of what the assistant does is a real edit, not a preview. Sitrec marks the sitch as having
unsaved changes, exactly as if you had made the change yourself: closing the tab warns you, and
**File → Server → Save** writes a new version. Most time changes, playback, view layout changes
and "point at" requests are the exception. They do not mark the sitch as changed, so closing the tab
gives no warning for them alone. A save still stores the camera, the start time and the view layout.

Use **Ctrl+Z** (**Cmd+Z** on a Mac) to undo a placed pin, a camera fit point, an object added at a
position, a waypoint object, or an edit to a synthetic building, cloud layer or ground overlay. A batch of buildings or
objects takes one undo step. Click outside the Assistant input first to use scene history.
Some menu commands and media operations still have no undo step.

The assistant can also undo and redo on request, which drives the same stack: "undo that" works.

**Sitches from a link ask for confirmation.** A sitch counts as external if it loads from a web
address, or from a Sitrec share link to another user's sitch while you are logged in. A sitch file
that you open from your computer counts as your own, whoever made it. In an external sitch, each
call that changes saved state or sends data outward raises a dialog naming the function, with
**Allow once**, **Trust this sitch** and **Don't allow**. Most camera, time, playback and view
layout calls raise no dialog. **Allow once** covers that one call.
**Trust this sitch** stops the dialogs for the rest of the session, and the next time you open the
link they return. The guard is on what the assistant can *do*, because a shared sitch's notes and
labels were written by whoever shared it.

## Getting good results

**Say what you want to happen, not which control to use.** The assistant looks up controls by
partial name, so "turn the frustum off" finds "Camera View Frustum" without you knowing that is
what it is called.

**Ask for several things in one message.** A single turn can make several calls, and it is
explicitly instructed to complete every part of a request. "12:21 pm today in New York, looking
at the Moon" is one message, not three.

**It will chain calls to work things out.** It can list a menu's controls, read a value, then
set it, and a single turn runs several rounds of that before it answers. That is also how it
repairs a mistake — a wrong control name comes back to it as an error it can read and try
again with.

**Ask it to check the documentation.** It can read any of the help pages in this documentation
set, and phrasing a question as a question ("how do I stabilize the video?") is what prompts it
to. Its answer will normally include a link to the page it read, so you can check it.

**Be specific about units and reference levels** — metres or feet, local time or UTC, altitude above
ground level (AGL) or above mean sea level (MSL): see [Three Kinds of Height](GIS.md#three-kinds-of-height).
It will otherwise pick a reasonable default, and reasonable is not always right.

**"Point at" and "lock onto" are different requests.** Point moves the camera once and leaves
it there; lock keeps following the object as time advances. Say which you mean.

**Check what it did.** If a call fails and the assistant cannot repair it, Sitrec prints the
error itself, so a silent "Done." with something plainly unchanged is worth a second look.

## Choosing a model

**Sitrec → Settings → AI Settings → AI Model** picks which model answers. The same dropdown is mirrored into the
Assistant window's own header menu, so you can change it without leaving the conversation.

There are five routes, and they differ in who pays and where the conversation goes.

| Route | How it appears in the list | Who pays | Where the conversation goes |
| --- | --- | --- | --- |
| The site's own model server | a name the site chose, first in the list | the site | your browser → Sitrec's server → the site's model server |
| Sitrec's own models | a plain name, e.g. "GPT-6 Luna" | Sitrec | your browser → Sitrec's server → the provider |
| Auto (economy) | "Auto (economy)" | Sitrec | as above, with the model picked for you |
| Your own key | marked "(your Anthropic key)", "(your OpenAI key)" or "(your OpenRouter key)" | you, at the provider | your browser → the provider, directly |
| Your own server | marked "(your endpoint)" | you, or nobody | your browser → the address you set |

**Sitrec's own models** need you to be logged in, and which ones you are offered depends on
your account: a plain account gets the cheapest capable models, and the supporter tiers add
more models and a higher rate limit. Logged out, the list is empty and you will need one of the
other routes.

**The site's own model server** is there only on a site whose operator set one up, for
example a model on the site's own network. It also needs you to be logged in, and the site
chooses which accounts get it. Its first reply can take a minute or more while the server
loads the model. If it fails, the message says so in general terms, and the site's server log
has the details.

**Auto (economy)** is the last entry in that list. It prices every model your account can reach
against the shape this assistant's requests actually have — a large prompt and a fairly short
reply — and picks the cheapest. Use it if you have no reason to prefer a particular model.

**Your own key** and **your own server** are set up in **Sitrec → Settings → API Keys…**. Which models
appear, what a custom endpoint needs, and what happens to your key are all covered in
[Your API Keys](APIKeys.md). By default the list shows only each provider's newest model family
for your own keys; tick **Enable old AI models** in the AI Settings folder to list the older
generations too. A custom endpoint's list is not filtered: it shows every model the server reports.

**AI Effort** applies to your own key or custom endpoint. It sets how much the model thinks
before it answers. Higher effort is slower and uses more tokens. The default is Medium.
**Refusal Fallback** applies to Claude models on your own Anthropic key. When the model declines
a request, Anthropic tries it again on a different Claude model, and that attempt is also charged
to your key. It is off by default. Both are in **Sitrec → Settings → AI Settings**.

If a request keeps going wrong, try a different model from the list.

**Sitrec Focused** is on by default, in **Sitrec → Settings → AI Settings** and the Assistant header menu. For models
using **your own API key or custom endpoint**, turn it off to discuss any topic. It also
applies to the spoken assistant and updates an active voice session immediately. Sitrec's
own models always retain their Sitrec topic restriction. The preference is saved with your
settings, and changing it takes effect on the next typed request.

Turning focus off shows an **API usage costs** notice. General conversations still send the
Sitrec instructions and recent chat history, and longer conversations or replies can use
more tokens. Your provider's charges apply. Review usage in **Sitrec → Settings → API Keys…**.
AI keys have no spending limit in Sitrec (see [Your API Keys](APIKeys.md)); set caps or budget
alerts at the provider.

## The header bar

The Assistant window's header shows the model id from the AI Model setting, such as gpt-6-luna.
It is read from the setting each time rather than remembered, so it is right after you change
models, after a saved session is restored, and after the assistant changes the setting itself.
With **Auto (economy)** selected it shows economy, not the model that Sitrec picked for the request.

While the microphone is live it shows the voice model instead, prefixed with a microphone
glyph, because that is a different model on a different API, billed at the provider's
realtime-audio rates. Check the provider's current pricing.

## Speaking to it

The 🎤 button in the Assistant header starts a spoken conversation. There is a second
microphone button in the main menu bar, to the left of the version number, which does the same
thing and opens the Assistant window if it is closed.

The spoken assistant is the same assistant: same instructions, same tools, same guards. Only
the model and the medium differ. It is told to keep replies to a sentence or two, to do the
thing before describing it, and never to read out markup, URLs or node ids — so it behaves
differently from the typed one even though it can do the same things. You can interrupt it, and
typing while it is listening adds your text to the same spoken conversation rather than starting
a second one.

While a session is running, **both** microphone buttons turn into a pulsing red badge, and the
menu-bar one reads **REC**. Either one stops the session, and so does closing the Assistant,
pressing **+**, or loading a different sitch. The menu-bar button is the better indicator, because
another window can cover the Assistant header. If you ask the assistant to hide the menu bar, the
button hides with it.

**Sitrec → Settings → AI Settings → Voice Model** chooses which realtime model is used; it is mirrored into the
Assistant header menu alongside AI Model. The spoken assistant requires **your own OpenAI key** —
there is no Sitrec-provided route for it — and pressing the button without one gives you a
message saying where to add it. Your microphone audio is streamed to OpenAI while the session
is open, and spoken tokens are billed at the provider's realtime-audio rates. Both points are
covered in [Your API Keys](APIKeys.md).

## What it is not good at

- **It is instructed to stay on the subject of Sitrec.** It will decline unrelated topics,
  including people, events and politics — unless you have turned **Sitrec Focused** off, which
  is possible only on your own key or endpoint.
- **It cannot see.** It has no access to the video frames, the rendered 3D view, or a
  screenshot. It knows the scene only through what it can query — track positions, menu
  values, the camera, the clock. "What is that bright thing in the corner?" is not a question
  it can answer.
- **It has a short memory.** Only about the last ten messages of a conversation are sent, so a
  detail you gave twenty messages ago is gone. Repeat what matters, or start a new chat when
  you change subject.
- **It can misunderstand and act anyway.** The instructions push it to act rather than ask,
  which is what makes it useful and also what makes a misread request change something you
  did not want changed. Check the result.
- **It does not know your sitch's history.** It sees the current state, not why you set it up
  that way.
- **Documentation answers can be truncated.** The What's New page is longer than the 80,000-character
  limit, so the assistant reads only its first part, which holds the newest entries. It is told
  to say so. If it warns you its answer may be incomplete, open the page itself.

## Privacy in short

On Sitrec's own models, your message, the recent conversation, a description of the loaded
sitch's menus and the results of any tool calls go to Sitrec's server, which passes them to the
model provider on its own account. On your own key or your own server, the same material goes
straight from your browser to the provider or address you chose, and Sitrec's server sees
neither the credential nor the conversation.

On every route, a typed command such as `go to Denver` that the pattern matcher handles sends
the place text from your browser to OpenStreetMap's Nominatim service.

Nothing in either path includes your stored API keys: the assistant is never told them and has
no tool that can read one.

**Sitrec's server does not store your prompts and replies, except in temporary files.** The
server passes a conversation to the model provider and does not retain its text. The exception
is a tool call: while your browser carries out an action the assistant asked for, the server
keeps that conversation in a temporary file so the assistant can finish its reply. If the browser
sends results back, the server deletes the file at once. After a batch of actions that all
succeed, the browser often sends nothing back, so the file stays. It goes out of date after 15
minutes, and a later chat request to the server then deletes it. What the server does keep, when
the installation has
usage statistics turned on, is accounting data for the AI feature: for each of the last 500
requests, who made it (your user id), what kind of request it was (a chat or a ground mask),
which model answered, how many tokens it used and what it cost, plus daily totals. None of
that includes what you typed or what came back. There is also a development log of what
people asked the assistant, but it records only the maintainer's own account — the check is
in the server endpoint itself, not just in the browser, so nothing else reaches it. The
bring-your-own-key and your-own-server routes do not go through Sitrec's server, so they
appear in neither log.

What the model *provider* keeps is a separate question, and theirs rather than Sitrec's: each
one has its own retention policy, and on your own key or your own server that relationship is
directly between you and them.

The full account of what is stored where, what protects it, and what does not, is in
[Your API Keys](APIKeys.md).
