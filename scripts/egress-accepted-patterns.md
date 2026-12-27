# Accepted egress patterns

The user data egress review reads this file. Each entry below is a pattern that an earlier
review reported and that the maintainer accepted after looking at it, as it is or by changing a
contract in `scripts/egress-allowlist.json`. The same pattern in a later push is not a finding.

**How to apply an entry.** A change matches an entry when it is the same kind of code, sending the
same class of data to the same kind of destination, under the same trigger, within the entry's
limits. Then report it in one line, `Accepted pattern: <id>`, and do not raise ATTENTION for it.
A change that goes beyond an entry — more data, a more revealing form of it, another destination,
a broader trigger, or anything the entry's limits exclude — is a finding: say which limit it
passes. An entry never covers anything listed under "Refused" at the end.

**Adding an entry.** When the maintainer accepts a finding, the release that ships it adds an
entry here: an id, what the code does, where the data goes, the release, and its limits.

## Entries

Apply `user-exported-diagnostics` and `same-site-static-assets` first. Within their
limits they supersede narrower examples below. Check other uses of the same data
separately.

### `user-exported-diagnostics` — standing rule after 2.229.0
- **Trigger and destination** — The user chooses to download or copy a diagnostic
  log locally. For example, `src/DebugLog.js` collects console messages in memory
  during normal use. Only **Help → Export Debug Log** writes the file.
- **Data** — Ordinary diagnostics can include file, track and model names, panel
  titles, control values, settings, error messages and approximate locations such
  as place names or map tiles. This replaces the 2.183.12 refusal of control values
  and panel titles in `src/DropdownWatch.js` for this use.
- **Coordinates** — Strip raw latitude or longitude by default, even a single
  value. Include them only if the user opts in for that export. Check the
  actual output in the version under review, including earlier messages, nested
  fields, URLs and error text. A coordinate that bypasses stripping is a finding.
- **Limits** — No credentials, tokens, file dumps or unfiltered parser input
  such as raw metadata bytes in an error. This rule does not cover uploads,
  server logs, telemetry, shared saves or reports with their own privacy controls.

### `same-site-static-assets` — standing rule after 2.229.0
- **Trigger and destination** — Sitrec loads built-in models, textures, JavaScript
  or other fixed assets from its own origin as needed, including at startup, on
  saved sitch loads, for Object Designer previews and during scripted playback.
  A script or a sitch can select an asset from a fixed catalog.
- **Data** — Ordinary access logs can reveal the asset path, even before an
  object appears. The path can identify a family such as Sikorsky
  (`tools/vehicles/shapes.js`) or an exact model such as the MQ-9
  (`data/models/MQ9.glb` in `src/nodes/CNode3DObject.js`).
- **Limits** — Only the normal request for the selected built-in asset. Exclude
  third-party destinations or redirects, arbitrary paths or URLs from users or
  files, and separate tracking requests. The application adds no credentials or
  other user data such as positions, session IDs, sitch or object names, settings,
  script text or user file contents.

### `person-body-assets` — accepted 2.229.0
- **Code** — Loading a person or Bigfoot model from a saved sitch through
  `src/procedural/VehicleLoader.js` or previewing one in the Object Designer
  through `src/procedural/ObjectPreview.js` calls `prepareVehicle()`. When the
  body data is absent, `tools/vehicles/shapes.js` imports `personBodyData.js`.
- **Data** — The application server can log the requested static asset path.
  Both models use the same file. Its path can identify the model family but
  does not distinguish a person from Bigfoot.
- **Limits** — Only this fixed, same-site asset for saved sitch loads and
  Object Designer previews. The request adds no sitch or object name, position,
  recipe parameters, appearance settings or user file contents. This excludes
  third parties, paths from saved files and separate tracking requests.

### `script-person-assets` — accepted 2.229.0
- **Code** — `src/CScriptedVideo.js` prepares `ScriptPeople` for person events.
  When at least one actor has a valid camera, `src/scriptedVideo/ScriptPerson.js`
  imports `src/procedural/PersonGenerator.js` and its model data on demand.
  This can happen before the actor appears, even if the video source is missing.
- **Data** — The application server can log the static asset paths. A request
  can reveal that a script uses a person.
- **Limits** — Only the application's own fixed JavaScript and model data
  assets for this use. The request adds no script text, names, positions,
  appearance settings or user file contents. This excludes third parties,
  paths supplied by a script and separate tracking requests.

### `vehicle-shape-assets` — accepted 2.226.0
- **Code** — `src/procedural/VehicleLoader.js` and `src/procedural/ObjectPreview.js`
  call `prepareVehicle()` when a saved sitch loads a procedural vehicle or a
  user previews one. If its shape is missing locally, `tools/vehicles/shapes.js`
  imports the matching aircraft or road vehicle table from a fixed list.
- **Data** — The application server can see and log the requested JavaScript
  asset path. The path identifies a model family. Some families contain a
  single model, so this can identify that model.
- **Limits** — Only the application's own static assets for these two uses.
  The request adds no sitch name, object name, position, recipe parameters
  or file contents. This excludes third-party destinations, arbitrary paths
  from saved files and separate tracking requests.

### `script-image-library` — accepted 2.224.0
- **Code** — `src/scriptedVideo/ScriptImages.js` and `src/CScriptedVideo.js`
  save the sitch's reusable image library across script tabs.
- **Data** — Saving or sharing the sitch includes each retained original PNG,
  JPEG or WebP with its image name and embedded metadata, even after the
  last script cue that uses it is deleted.
- **Limits** — Insert → Image warns about sharing the entire library and offers
  Remove Image. Confirmed removal excludes the file from subsequent saves.
  This covers only embedded images in the sitch, with no separate upload,
  remote image URL or additional recipient.

### `dev-preview-proxy` — accepted 2.179.0
- **Code:** `webpack.local.js`. A preview server that a developer starts by hand proxies to a
  target set in the environment (`SITREC_BACKEND_TARGET`, `SITREC_ASSET_TARGET`).
- **Data:** the developer's own requests, to the host the developer chose.
- **Limits:** development only. No build script, workflow or release image uses it; a release
  image contains only the built `dist/`. Code that reaches a run-time destination in a build that
  ships is not covered.

### `chat-continuation-temp` — accepted 2.183.5
- **Code:** `sitrecServer/chatbot.php` (`savePendingContinuation`). The AI chat stores the state
  of a reply that continues across requests (prompt, history, tool calls and results) in a file in
  the server's temporary directory.
- **Data:** the same fields that were kept in the PHP session before, on the application's own
  server.
- **Limits:** a server temporary file, deleted when it is used, lasting at most 15 minutes. Longer
  retention, another location, or more fields is a finding.

### `tile-provider-recovery-probe` — accepted 2.183.7 (contract widened)
- **Code:** `src/ServiceAvailability.js` (`watchRecovery`). After a map tile provider fails and the
  map falls back to another, the application requests the last failed tile again about once a
  minute, to find out when the provider is back.
- **Data:** tile coordinates (coarse-area) to the original tile provider.
- **Limits:** the providers whose `trigger` in the allow-list names this probe. Positions finer
  than a tile, or other providers, are findings.

### `timing-report-export` — accepted 2.183.11; its 2.184.0 extension accepted 2026-11-08; Export Reports accepted 2026-12-09 (2.214.1)
- **Code:** `src/nodes/CNodeDateTime.js`, `src/analysis/MisbTimingStats.js`,
  `src/analysis/MisbTimingReport.js`, `src/showTimingAnalysis.js`. The Timing Analysis report.
  With its "Show Filename and Names" checkbox on (the default), it shows the loaded file names
  and track names, and for each KLV stream: up to five different values of each identity tag
  (mission ID, platform tail number, call sign or track ID, platform designation, image source
  sensor) and of each local set; up to five raw values of each tag that Sitrec does not decode;
  the stream and descriptor names in the TS file; the first time stamp of the stream; and the
  sun height at that time. With the checkbox off, each value that can hold a name or an
  identifier shows as "hidden". In that form a value stays only when it can be nothing but a
  small number: a whole number up to 65535, or a raw value of one or two bytes that is not two
  characters of text.
- **Code, Export Reports:** `src/analysis/AnalyzeVideoFile.js` (`allReportsText`),
  `src/analysis/VideoFolderAnalysisUI.js`. **Export Reports** in the Analyze Video FMV Data
  window saves one text file with the report of each scanned file, under the path of that file
  in the folder that the user chose. Each report is always in the form with the checkbox off.
- **Data:** text that the user copies or downloads from the report dialog, or saves with Export
  Reports. No network request.
- **Limits:** that report, and only when the user selects Copy, Download or Export Reports.
  Export Reports with the names shown is a finding, and so is a longer value in the form with
  the checkbox off. These values in another log, export, save or shared link are findings (see
  "Refused": descriptor names in a shared copy of a save).
- **Position exception accepted in 2.222.0.** Only when the user selects Copy Analysis or
  Download Analysis with "Show Filename and Names" on, the local text may include precise
  coordinates already present in the decoded local sets (including RVT grid coordinates)
  and positions encoded in the raw values of undecoded KLV tags (including georegistration
  sets). The five-value limits above still apply. This does not permit adding separate
  position fields. A position anywhere else, including a names-hidden report, Export Reports,
  a log, a save, a shared link or a network request, is a finding. The median distance
  between streams and the sun height are not coordinates.

### `debug-log-file-names` — accepted 2.183.12
- **Code:** `src/CFileManagerParse.js` and other loaders write console lines that name the file
  being loaded. The console goes into Help > Export Debug Log.
- **Data** — File names in the console and local download.
- **Limits** — Apply `user-exported-diagnostics` to the downloaded log.

### `configured-source-authorization` — accepted 2.184.0 (security requirement SR-17)
- **Code:** `sitrecServer/proxy.php`, `curlGetRequest.php` (`curlConfiguredSourceHeaders`),
  `proxyStarlink.php`, `customWindProxy.php`. The server fetches catalogue and wind data from a
  source that the operator sets in configuration (`CURRENT_*`, `CUSTOM_TLE`, `CUSTOM_WIND_URL`)
  and forwards the browser's `Authorization` header to that source. A hardened deployment depends
  on it (`docs/dev/SecurityRequirements.md`, SR-17; `docs/UserDataEgressCheck.md`).
- **Data:** the request and the `Authorization` header, to the host the operator configured.
- **Limits:** operator-configured sources only. Forwarding to a fixed public host (for example the
  default `celestrak.org`) or to every upstream is a finding. Removing the forwarding is not a
  fix: it breaks SR-17.

### `open-meteo-playback-columns` — accepted 2.185.0
- **Code:** `src/nodes/CNodeWind.js`, `src/nodes/CNodeDisplayWindField.js`. With Open-Meteo chosen
  as the wind source, playback fetches a new wind column whenever the point is more than 0.25°
  from the columns already loaded.
- **Data:** a position rounded to 0.01° and a date, to the Open-Meteo hosts, whose contract
  allows a precise position and a time.
- **Limits:** only when the user has chosen Open-Meteo (Manual is the default). A finer position,
  or fetching without that choice, is a finding.

### `wind-grid-reload-on-sitch-load` — accepted 2.189.0 (contract widened)
- **Code:** `src/nodes/CNodeDisplayWindField.js` (`modDeserialize`), `src/CustomManagerSerialize.js`
  (`finishDeserialization`). When a saved sitch opens with its grid wind field visible, the
  application requests the wind grids for the sitch time again. It does this when the sitch holds
  no wind files, and also after it restores saved wind files, to blend the two grid times.
- **Data:** a date, an hour and a pressure level (time), to the application's own `windProxy.php`
  or `customWindProxy.php`. No position.
- **Limits:** only a grid wind field that the saved sitch shows as visible. A request when that
  wind field is hidden, a position or any other field in the request, or another destination is a
  finding.

### `local-debug-frame-writer` — accepted 2.158.0
- **Code:** `src/analysis/BotBenchImageCapture.js`. A debug hook POSTs rendered frames to a
  `writerUrl` the caller supplies (default loopback).
- **Data:** rendered frames, to a URL the developer gives.
- **Limits:** the hook is installed only on local development hosts. Installing it on a public
  host, or a caller that sends frames without a developer's action, is a finding.

### `kml-traverse-export` — accepted 2.159.0
- **Code:** `src/ExportCameraKML.js`. The KML/KMZ export holds the whole traverse path, with a
  precise position for each frame.
- **Data:** a file the user chooses to export. No network request.
- **Limits:** a local export the user starts. Uploading it, or adding it to a shared link, is a
  finding.

### `public-folder-link` — accepted 2.155.1
- **Code:** `sitrecServer/object.php`. A public folder link opens, for anyone, the newest public
  save in that folder.
- **Data:** a save the user made public, to anyone with the link.
- **Limits:** public saves only. The private-folder exceptions stay; exposing a private save is a
  finding.

### `audit-log-metadata` — accepted 2.152.0 (contract added)
- **Code:** `sitrecServer/audit.php`. Security audit events go to the PHP error log or the local
  syslog.
- **Data:** the `audit-metadata` class (see the review prompt).
- **Limits:** local logging only. A remote collector, or fields outside that class, is a finding.

### `link-only-hosts` — accepted 2.176.0
- **Code:** `src/FireballUI.js`. Source and licence links that the user clicks, opened with
  `noopener noreferrer`.
- **Data:** none sent by the application; the user follows a link.
- **Limits:** hosts listed in the allow-list with `mayReceive: ["none"]`. A link built from file
  data to an unlisted host is a finding (see "Refused").

### `doppler-search-terrain-tiles` — accepted 2.193.0 (contract widened), widened again 2.194.1
- **Code:** `src/doppler/DopplerElevation.js`, used by `src/doppler/DopplerArchiveSearch.js`. A
  Doppler geolocation archive search gets the ground height of each candidate location from the
  public Terrarium elevation tiles, also when no terrain is shown.
- **Data:** tile coordinates at zoom 11 (coarse-area) for the candidate locations, to
  `s3.amazonaws.com` (`elevation-tiles-prod`).
- **Limits:** only during an archive search that an administrator or a logged-in user starts in
  the Doppler geolocation tool. Until 2.194.0 the tool was for administrators only; from 2.194.1
  it is for administrators and logged-in users. A finer zoom, a position finer than a tile,
  another destination, a fetch without that search, or the tool open to a visitor with no login
  is a finding.

### `published-sitch-lists` — accepted 2.193.0 (contract widened), widened 2.216.0
- **Code:** `sitrecServer/metadata.php` (`updateFeatured`, `updateTemplates`, `?featured=1`,
  `?templates=1`) and `sitrecServer/getsitches.php` (`isPublishedSitch`). An administrator puts a
  saved sitch on one of two shared lists: the featured sitches (`metadata/featured.json`) or the
  global templates (`metadata/templates.json`). Anyone can read the two lists without login, and
  also the list of saved versions of a sitch that is on one of them. Since 2.216.0 an
  administrator can drag a global template to a new place in the sitch browser
  (`src/CSitchBrowser.js`, `_setGlobalTemplateOrder`); the browser then sends the new order of
  the list (name, owner id and sort order of each entry) to `updateTemplates`.
- **Data:** for each sitch on a list: its name, the id of its owner, its date, its screenshot
  reference and the addresses of all of its saved versions, to any visitor. Each entry of the
  templates list also has its sort order: a whole number (100, 200, 300...) that sets the order
  in which the start screen shows the templates. Only an administrator sets it. It is a setting
  of the list, not data of a user.
- **Limits:** these two lists only, and only an administrator can write them. A write by another
  user, a third list, more fields in an entry (other than the sort order, on the templates list
  only), or the version list of a sitch that is on no list given to a caller who is not its owner
  or an administrator, is a finding.

### `point-track-csv-filename` — accepted 2.195.0
- **Code:** `src/pointFrequency/CNodePointTrackFrequencyGraphView.js`, the Export CSV button of
  Frequency Analysis. The name of the downloaded file holds the name of the point track. Each
  character that is not a letter, a digit, `_` or `-` becomes `_`, for example
  `PointTrackFrequency-Track_2.csv`. The track name is a label that the user types, or the
  default `Track N`.
- **Data:** the track label, in the name of a local file that the user chooses to export. No
  network request.
- **Limits:** the name of that local file only, and only when the user selects Export CSV. The
  track name in a URL, an upload, a shared link, a log or a server request is a finding.

### `navigation-pins-in-sitch` — accepted 2.199.0
- **Code:** `src/CFeatureManager.js` (`addNavigationPin`, which calls `addLocationPin`), called
  from `src/GoTo.js` (`applyGoToString`, the G prompt and pasted text), `src/CSitrecAPI.js`
  (`gotoLLA`) and `src/CClientNLU.js`. When the user goes to a place name or a coordinate, Sitrec
  drops a feature pin there, or uses a pin with the same label that is already within 5 km. Its
  label is the place text that the user gave (or the coordinates), and it is the same visible,
  editable and deletable pin that Drop Pin makes. The AI model's read of the pins is the separate
  entry `assistant-pin-list`.
- **Data:** the pin's label and position, as part of the sitch. They leave only through the
  actions that already send a sitch: the user's own save, export or share. No new destination and
  no new request.
- **Limits:** a pin that is visible in the scene and is saved only with the sitch. The pin's
  label or position in a URL parameter, a log, a request of its own, telemetry, or any send
  that the user did not start is a finding.

### `gfs-archive-grids-from-ncei` — accepted 2.201.2 (contract widened)
- **Code:** `sitrecServer/windProxy.php` and `tools/fetch_wind.py` (`build_ncei_url`,
  `download_from_ncei`, `download_indexed_grib`). For a GFS cycle before 2021-03-22 12Z, which
  the NOMADS and AWS sources do not hold, the server reads the GFS analysis grid from the NOAA
  NCEI archive: first its `.grb2.inv` inventory, then byte ranges of the requested level.
- **Data:** the date and hour of the cycle (time), in the path of a whole-globe grid file, sent
  by the application's server to `www.ncei.noaa.gov`. The browser does not contact NCEI. No
  position, and nothing about the user.
- **Limits:** server-side requests for whole-globe GFS grids, only for cycles before
  2021-03-22 12Z, under the same trigger as the other GFS sources (the user enables GFS wind,
  or a saved sitch reloads its visible grid wind field). A position or an area in the request,
  a request from the browser, another destination, or NCEI use for later cycles is a finding.

### `selected-account-input-recording` — accepted 2.203.0
- **Code:** `src/InputRecording.js`, `src/UILogging.js`, `sitrecServer/inputlog.php` and
  `sitrecServer/input_recording.php`. For two authorized accounts only (user IDs 1 and
  99999999, from the login that the server checks), the browser sends batches of UI input
  events to the application's own `inputlog.php`. The server appends them to JSONL files in the
  directory that `INPUT_RECORDING_DIR` names.
- **Data:** control paths and values, pointer gestures, shortcuts, sitch and track
  names, and scene and timing context, which can include a precise position and a time, with
  the user ID and a session identifier. Checkbox, number, range, color, date and time controls
  record their value, and a list records its selected option. A control path is a fixed path
  or element id that the code sets, or else the label of the element under the pointer (or of
  its control) as the page shows it: its accessible name, its title or placeholder, or the
  text of a button, link, menu item or option. The element need not be a control: the title
  of a table cell or of any other element is recorded the same way. That label can be text
  that the user made or imported, for example the name of a sitch label in the sitch browser
  (an element title), the text of a link in the sitch Notes, or a description in an imported
  data table (widened 2.203.0, and again after its release check). A URL in a label keeps only its origin and path: the recorder
  removes its query, its fragment and any user name and password, and it redacts text in the
  form of an API key or a bearer token. The text typed into a text field is never recorded,
  only its length. A password field, or a control whose name or label names a password, a
  secret, a credential, an API key, an access token, authorization or a user name, has its
  value redacted. The files stay on the application's
  own server, outside the web root, until an operator archives or deletes them. No other host
  receives them.
- **Limits:** those two accounts only, and only while an absolute `INPUT_RECORDING_DIR` is
  configured. With the directory set, the recorder is on when `INPUT_RECORDING_ENABLED` is
  unset or true, and any other value turns it off. Recording for another account or a visitor,
  the text typed into a text field, a password, a URL query or fragment, text taken from
  anything other than the path, label or value of the element under the pointer or of its
  control as described above, a directory inside the web root or a public mount, or a send to
  another host is a finding.

### `ground-locked-track-tiles` — accepted 2.203.0 (contract widened)
- **Code:** `src/TrackGroundCache.js` (`TrackLoadRegion`, `TrackGroundCache`), used by
  `src/nodes/CNodeBuildings3DTiles.js`. While Google photorealistic 3D tiles are the ground,
  each track that is locked to the ground (*Lock Altitude* with *Height From* = *Ground*) gets
  a load region of 45 m spheres every 20 m along its path. The 3D tiles renderer loads the
  finest tiles in that region, offscreen parts included, so that the locked heights follow the
  drawn ground. This also happens when a saved sitch with such a track opens.
- **Data:** the requests for the tiles along the track, to `tile.googleapis.com`. Together they
  show the route of the track at about 45 m. No other field.
- **Limits:** only while Google photorealistic 3D tiles are shown, and only for tracks that are
  locked to the ground. A wider region, tiles for a track that is not locked to the ground,
  another tile host, or any other data in the requests is a finding.

### `sea-level-inundation-tiles` — accepted 2.206.0 (contract widened)
- **Code:** `src/water/SeaLevelInundation.js`, `src/water/InundationTerrain.js` and
  `src/WaterMaskGeo.js` (`loadOceanMaskRegion`), used by `src/nodes/CNodeTerrainUI.js`. While
  the Sea Level surface is shown with *Inundation* on (the default when Sea Level is shown),
  the application loads the vector water tiles and the elevation tiles for the whole Coverage
  square around the look camera, offscreen parts included, to find the low ground that
  connects to the ocean. This also happens when a saved sitch with the Sea Level surface shown
  opens, and again when the user selects *Recalculate inundation*.
- **Data:** tile coordinates only (coarse-area). Vector water tiles at zoom 6 to the source's
  maximum zoom (14 by default), to the vector water source: `api.maptiler.com` by default, or
  the host that the operator sets in `SITREC_VECTOR_WATER_URL`. Elevation tiles for the same
  square, to the selected elevation source. No other field.
- **Limits:** loading starts only while the Sea Level surface is shown with Inundation on, and
  only for the Coverage square, which is at most 100 km wide. A request that starts while Sea
  Level is hidden or Inundation is off, a wider region, a position finer than a tile, a
  destination other than the configured vector water source and the selected elevation source,
  or any other data in the requests is a finding.

### `inundation-3d-detail-tiles` — accepted 2.207.0 (contract widened)
- **Code:** `src/nodes/CNodeBuildings3DTiles.js` (`setInundationRegion`) and
  `src/water/InundationLoadSchedule.js`, used by `src/nodes/CNodeTerrainUI.js`. While the Sea
  Level surface is shown with *Inundation* and *Use 3D geometry* on, and Google photorealistic
  3D tiles are the shown buildings layer, one view's 3D tiles renderer gets a load region: a
  sphere around the sea surface center with the *3D detail radius*. The renderer loads the
  finest tiles in that region, offscreen parts included, so that walls and buildings can block
  the water. This also happens when a saved sitch with these settings opens.
- **Data:** the requests for the 3D tiles in that region, to `tile.googleapis.com`. Together they
  show the area around the sea surface center, which follows the look camera. No other field.
- **Limits:** only while all four settings above hold. *Use 3D geometry* is off by default. The
  radius is 0.5 to 10 km and at most half of Coverage. A larger region, a request when one of the
  settings is off, another tile host, or any other data in the requests is a finding.

### `sitmap-loopback-camera-relay` — accepted 2.208.0, widened after the 2.208.0 check
- **Code:** `src/SitMap.js` and `src/SitMapBridge.js` (page side), and
  `tools/SitrecBridge/extension/sitmap.js`, `content-script.js` and `background.js` (the
  SitrecBridge browser extension). The page samples the look camera and posts it to its own
  window with `window.postMessage`, to its own origin. Only the SitrecBridge extension, which the
  user installs by hand, receives it. The extension sends it to the native SitMap app on the same
  computer: one view by HTTP to `http://127.0.0.1:9876` (`/v1/status`, `/v1/view`,
  `/v1/snapshot`), or a live stream of changed poses by WebSocket to `ws://127.0.0.1:9877`
  (protocol `sitmap-v1`). The page itself opens no connection.
- **Local MCP server:** the `sitmap_status`, `sitmap_set_view` and `sitmap_snapshot` tools in
  `tools/SitrecBridge/mcp-server.js` (`requestSitMap`, `sitmap-tools.js`) send the request that
  the user's MCP client gives straight to the same `http://127.0.0.1:9876` endpoints, without the
  extension. The fields are the ones in the `sitmap_set_view` schema: the camera fields below,
  `renderScale`, `style` and `requireExact`, and for a snapshot `width` and `height`.
- **The native app:** `native/SitMap/` is a separate macOS app that the user builds from source.
  It shows the camera it receives with Apple MapKit, which loads map imagery, terrain and
  buildings for the viewed area from Apple's map service, as any MapKit app does. The app sends
  no other data.
- **Data:** the camera pose: latitude, longitude, altitude above sea level, ground altitude
  below the camera, heading, elevation, roll, vertical field of view and aspect, and the
  latitude, longitude, altitude and distance of the terrain point that the camera looks at (and
  of a second such point along SitMap's accepted pitch). In the live stream, a sequence number
  and the send time. Snapshot options. No other field.
- **Trigger:** a user action only: *Send Look Camera to SitMap* or *Live Sync to SitMap* in the
  Camera menu, which show only on local hosts (`isLocal`), a call to `window.sitMap` through
  the bridge, or a `sitmap_*` tool call from the user's MCP client. The live stream sends only
  after SitMap answers `ready` with `apiVersion` 1, and stops when the user turns sync off or the
  page closes.
- **Limits:** the two fixed loopback endpoints above, reached through the extension or the local
  MCP server only, and Apple's map service from the native app only. A connection that the page
  opens itself, another host or port, a destination that a page or setting can choose, a send
  without a user action, the menu items on a public host, or any other data is a finding. Two
  points are not accepted and stay findings until they are fixed: extra fields that a bridge
  caller adds to the camera payload (`sendView` and live sync pass caller options through), and
  sending to a loopback port before the listener is shown to be the user's own SitMap.

### `ground-anchor-tiles` — accepted 2.209.0 (contract widened)
- **Code:** `src/TileGround.js` (`GroundAnchorRegion`, `isLiveSource`),
  `src/nodes/CNodePositionLLA.js` (`_syncGroundAnchor`) and
  `src/nodes/CNodeBuildings3DTiles.js` (`setGroundAnchor`, `_syncGroundAnchors`). While the 3D
  buildings layer is shown, a Camera or Target position (a position with a placement key) that
  is above ground level, has no wind input, and is in use gets a load region in each view's 3D
  tiles renderer: one vertical column through the ground point under the position, 40 m above
  and below it. The renderer loads the finest tiles in that column, also when no view shows
  that place, so that the height of the position does not change with the zoom of a view. This
  also happens when a saved sitch with such a position opens.
- **In use:** a test of the node graph only (`isLiveSource`). A position is in use when a chain
  of outputs goes from it to an end node (a node with no outputs: a view, a controller or a
  display), and no switch on that chain has another input selected. A position with no outputs
  is its own end node, so it is in use. The test does not check that the end node is visible,
  so a position whose view is hidden is in use too.
- **Data:** the requests for the 3D tiles in that column, to the host of the shown tile source:
  `tile.googleapis.com` (Google photorealistic), or the Cesium Ion tile host under
  `*.cesium.com` (Cesium OSM buildings). Together they show the position of the camera or the
  target to the size of the finest tile. No other field.
- **Limits:** only while the 3D buildings layer is shown, and only one column for each Camera or
  Target position that is above ground level and in use by the test above. A column for another
  position (a placed object, a track point, a position that the test excludes, such as the
  Manual camera position while the camera follows a loaded track), a wider region, a request
  while the layer is hidden, another tile host, or any other data in the requests is a finding.

### `scene-reflection-tiles` — accepted 2.222.0
- **Trigger** — In `src/nodes/CNode3DObject.js`, an object with a visible group, an active
  environment map and Scene Reflections enabled registers its world position with the 3D
  buildings node. This applies during playback, after loading saved settings and during
  export, even when the object is offscreen. The position can move with a track.
- **Data** — `src/nodes/CNodeBuildings3DTiles.js` gives the active tile renderers a
  `ReflectionRegion` from `src/TileGround.js`. Requests for intersecting tiles can reveal
  the object's location and movement to tile precision to the selected provider
  (`tile.googleapis.com` or the Cesium Ion tile host under `*.cesium.com`). The object ID
  stays in the local anchor map.
- **Limits** — This separate use of the ground anchor plugin selects tiles intersecting
  one sphere of radius 1,200 m per qualifying object. The reflection detail calculation
  caps the cube face resolution at 384 pixels. The column rules in `ground-anchor-tiles`
  still apply to ordinary anchors. A larger region, another trigger or provider, or any
  additional user data in tile requests is a finding.

### `overlay-image-url` — accepted 2.210.0, widened 2.221.0 and 2.222.0
- **Code:** `src/CSitrecAPI.js` (`_updateSynthElement`) and `src/nodes/CNodeGroundOverlay.js`
  (`loadTexture`). A ground overlay shows a picture from the URL in its `imageURL`. When an
  `updateSynthElement` call changes that URL, the overlay now loads the picture at once. Undo
  and redo of that edit put the earlier or the later URL back and load it the same way. The
  Image URL field of the overlay and `createSynthOverlay` already loaded the picture when they
  set the URL.
- **Callers:** a person in the user interface, Sitrec itself, and an agent that drives the page
  through the SitrecBridge extension. A call from the chatbot or from WebMCP cannot set this
  URL to another origin: `refuseExternalURLParams` in `src/PromptSafety.js` refuses the call
  before the function runs. For `createSynthOverlay` and `updateSynthElement`
  (`CHAT_DENIED_URL_PARAMS`), only a URL of the same origin, or a relative one, passes. For
  `setMenuValue` (`CHAT_DENIED_URL_VALUES`), no absolute URL passes.
- **Data:** one image request to the host that the URL names. An external URL is requested as it
  was given; the application adds nothing to it.
- **Saved Image URL animation (2.221.0)** — On opening a local file from disk or the
  user's own saved sitch, and on seeking or playing it, `applyTimeline` in
  `src/timeline/MenuTimeline.js` may set a ground overlay's Image URL automatically.
  The active track holds the exact saved string for the current key (`src/timeline/Tracks.js`).
  A change loads the image from the host in that URL. The host can see identifiers already
  in the address. Sitrec adds no scene data. For external sitches the restored track stays
  locked until the user selects Enable. `src/SitchProvenance.js` classifies the source.
- **Explicit SitrecBridge animation (2.221.0)** — A connected SitrecBridge client may
  explicitly call `setParameterTrack` in `src/CSitrecAPI.js` for a ground overlay's
  Image URL. The client supplies the exact image addresses in the keys. The call can
  load the current image at once and switch to those supplied addresses on a later
  seek or playback, even before the track is saved. Each request goes to the host
  in that address. No scene fields are appended. Chat and browser WebMCP cannot
  invoke this method (`llmCallable: false`). This permission covers only that
  explicit bridge call and the exact image addresses in it.
- **Video preview and export (2.222.0)** — Sampling an enabled Image URL track in
  Render Preview, during video export (including viewport, single view and script
  rendering), or when restoring the original frame can fetch the image for that
  key. See `src/VideoCaptureFrame.js` and `src/scriptedVideo/ScriptRenderer.js`.
  The same source restrictions apply. A restored external track still requires
  Enable. Only the exact image URL on the active track goes to its named host,
  including any identifiers already in that URL. Sitrec adds no scene data.
- **Limits** — Only a ground overlay image supplied in the call or field above or the exact
  saved overlay URL under the preceding conditions. An automatic change from an external
  sitch, a URL assembled from user data, an address read from the page URL or a link,
  an external URL accepted from the chatbot or WebMCP, or a load for a different kind of
  object is a finding.

### `skyline-match-terrain-tiles` — accepted 2.212.0, widened 2.213.0 and 2.214.0
- **Code:** `src/skyline/SkylineAppTerrain.js` (`appTileStore`), used by
  `src/skyline/SkylineMatchTool.js` (`matchSkyline`), `src/skyline/SkylineSolve.js`
  (`solveSkyline`) and `src/skyline/SkylineTerrainPlan.js` (`prepare`, `tilesOver`).
  A Match Skyline search gets elevation tiles for the ground around the look camera, offscreen
  parts included, to make the terrain horizon at each place that it tries. It reads them through
  `QuadTreeTile`, so the source, URL and decoding are those of the elevation source selected in
  the Terrain menu. A tile that the terrain already holds is not fetched again. This also happens
  when Google photorealistic 3D tiles hide the terrain.
- **Trigger:** only a search that the user starts: the *Match Skyline* button in the Match
  Skyline folder of the Camera menu, or the `matchSkylineRun` API function. *Detect Skyline*,
  the Skyline Editor, and the load of a saved sitch fetch no tile.
- **Data:** tile coordinates only, to the selected elevation source (by default the Terrarium
  tiles, `s3.amazonaws.com`). One coarse zoom level covers the full area. A wide search also
  takes one level over the search area and up to 25 km beyond it (about 220 tiles at most). When
  *Terrain Resolution* is set (2.213.0: 0 to 100 of the sitch's small unit in the menu, 0 to
  100 m through the API's `terrainResolution`; 0, the default, takes no such level), one level
  whose posts are that close, up to the source's maximum zoom, covers the search area and up to
  3 km beyond it (about 2,000 tiles at most; a coarser level when more would be needed). Other finer
  levels, up to the source's maximum zoom, are fetched only for ground on or near the skyline seen
  from a place that the search judges, and for the ground round such a place (`nearRadius` in
  `prepare`: at most twice the grid spacing, so never more than 2 km). Since 2.214.0 a search with
  a radius of more than 5 km, or with a grid spacing of more than 350 m, also takes the ground
  round each of the 30 best places of its first grid this way (within the larger of 150 m and
  the grid spacing, at most 300 tiles, at a level that changes the ground by 1 m or more). Those
  places can be anywhere in the search area. Together they show the area around the look camera,
  to the size of the finest tile. No other field.
- **Limits:** each level covers a square of whole tiles centred on the look camera, not a
  circle. The half-side of each square is at most the search radius plus the Max Terrain Range
  (the 25 km and 3 km margins are each cut to the Max Terrain Range), so a corner of the area
  can be up to about 1.42 times that distance from the camera, plus part of one tile; for
  example, about 150 km for a 100 km search radius and a 5 km Max Terrain Range. The search
  radius is at most 100 of the sitch's large unit in the menu and 100 km through the API; it is
  0 when Lock Position is on. The Max Terrain Range is 20 to 300 km in the menu and 5 to 500 km
  through the API. No fetch when the source is Flat. A fetch without a search that the user
  started, an area larger than that square, another destination than the selected elevation
  source, a position finer than a tile, or any other data in the requests is a finding.

### `skyline-lidar-check` — accepted 2.213.0
- **Code:** `src/skyline/SkylineLidar.js` (`createEnglandLidar`, `fetchPiece`), used by
  `src/skyline/SkylineMatchTool.js` (`fineTerrain`) and stage 4 of `src/skyline/SkylineSolve.js`
  (`solveSkyline`, `spec.fineTerrain`). After a Match Skyline search, it fits the answers that
  compete with the best again on the Environment Agency's 1 m lidar terrain model of England.
- **Trigger:** only when Lidar Check is on (off by default). The user ticks it in the Match
  Skyline folder, sets `lidarCheck: true` in the `matchSkylineConfigure` or `matchSkylineRun`
  API call, or loads a saved sitch that had it on. Then only when a match that the user starts
  (the *Match Skyline* button or `matchSkylineRun`) finishes with answers inside a box round
  England (latitude 49.85 to 55.85, longitude -6.5 to 1.8). The load of a saved sitch fetches
  nothing by itself.
- **Data:** to `environment.data.gov.uk` only, one WCS `GetCoverage` request for each piece: the
  British National Grid easting and northing ranges of a square piece of the grid (`subset=E(…)`,
  `subset=N(…)`), the fixed coverage name, the format and a scale factor. The pieces cover the
  elevation tiles round the competing answers and the ridges that make their skylines, so
  together they show those areas, to the size of a piece. No other field.
- **Limits:** a request without Lidar Check on and a match that the user started, another
  destination, a position finer than a piece of the grid, or any other data in the requests is
  a finding.

### `api-call-console-log` — accepted 2.212.0
- **Code:** `src/CSitrecAPI.js` (`handleAPICall`). The API dispatcher writes one console line
  for each API call, `Handling API call:` with the call object: the function name and all its
  parameters. This line is older than the review. In 2.212.0 the new Match Skyline functions
  pass through it, and `matchSkylineEdit` takes pixel coordinates of a line on the video frame.
- **Data:** the parameters of each API call, as the caller gave them. They can hold a position
  (for example the latitude and longitude of `gotoLLA`), a menu value, or skyline pixel
  coordinates. The line goes to the browser console, and the console goes into Help > Export
  Debug Log. That export is a local file download that the user starts; nothing sends the log.
- **Limits** — This dispatcher line in the console. Apply `user-exported-diagnostics`
  to the exported copy, including `gotoLLA` parameters. Sending the log or these
  parameters to any host is outside this entry.

### `software-renderer-settings-log` — accepted 2.215.0
- **Code:** `src/PerformancePresets.js` (`lowerForSoftwareRenderer`). When the page finds a
  software renderer (no GPU), it lowers the render settings for that page and writes one console
  line, `[WebGL] Software renderer: render settings lowered for this page (...)`, with each
  lowered setting, its old value and its new value. Help > Diagnose System Issues shows the same
  list in the `Lowered:` line of its `GPU-SOFTWARE` finding.
- **Data:** the names and values of the performance settings in the Performance Preset and
  Performance Tweaks (render scale, MSAA, frame rate limit, terrain tile settings, atmosphere,
  stars in a new sitch's main view, Max Details, video resolution). They are settings of the
  application, not content of the sitch. The console line goes into Help > Export Debug Log, a
  local file download that the user starts. The Diagnose report leaves the page only when the
  user copies it.
- **Limits** — Only the changed performance settings in this report line. A position,
  file name or file content in the report, automatic transmission or sending the
  settings to any host is a finding. Apply `user-exported-diagnostics` to the debug log.

### `diagnose-system-issues-requests` — accepted 2.215.0, widened 2.215.1 (contracts widened)
- **Code:** `src/diagnostics/SystemDiagnostics.js`. When the user runs Help > Diagnose System
  Issues, the check requests the build's own files, asks `config_paths.php?DIAGNOSE` (POST) whether
  the files that failed are on the server's disk, and asks `chatbot.php?fetchModels=1` whether the
  assistant answers. It also makes the two startup requests again, `rehost.php?getuser=1` (the
  sign-in check) and `getsitches.php` (the sitch list), to see whether they answer now. Like at
  startup, they carry the account cookie and nothing else.
- **Data:** to the same origin only: the build folder of the page, and the names of Sitrec's own
  code and data files that failed to load. No position, time, sitch content, user file or typed
  text is in a body. Like every same-origin request of the page, they carry the page URL in the
  `Referer` header; the server already has that URL from the request for the page itself, and the
  part after `#` is never sent.
- **Limits:** these same-origin requests, started by the user's run of the check. The contracts of
  `config_paths.php`, `chatbot.php`, `rehost.php` and `getsitches.php` in
  `scripts/egress-allowlist.json` say exactly this. The report keeps only the origin of an address
  that the security policy blocked (2.215.1), so it holds no file name. A
  request to another host, a run without the user's action, or a body with a position, a user file
  name, sitch content or typed text is a finding.

### `traverse-unobserved-frames-log` — accepted 2.216.0
- **Code:** `src/AnalyzeTraverse.js` (the traverse analysis run). When the lines of sight come
  from a point track that has frames with no point (a hidden section, a gap between two points,
  or frames past either end of the track), the run writes one console line:
  `Traverse analysis: N of M frames have no point in the point track; the fits and the LOS error
  use the other K.`
- **Data:** three frame counts. No position, time, track name, file name or typed text. The
  console line goes into Help > Export Debug Log, a local file download that the user starts.
- **Limits:** the frame counts in this console line only. A position, a frame time, a track name
  or a file name in the line, a log that is sent without the user's action, or the same values in
  a request to any host is a finding.

### `bundled-global-templates` — accepted 2.216.0, limits corrected after 2.216.0
- **Code:** `scripts/bundleTemplates.js`, run by `BundledTemplatesPlugin` in `webpack.common.js`
  at each build, and read by `src/SitchTemplates.js` (`fetchBundledTemplates`) and
  `src/BundledTemplateFiles.js`. The build reads the global template list from
  `metadata.php?templates=1` of `SITREC_TEMPLATE_SOURCE` (default: the main site), and copies
  each template on it into `bundled-templates/` beside `index.html`: its sitch file, with no
  size limit, and its screenshot and each stored file that the sitch loads (a `sitrec://`
  reference in its loaded files), up to 25 MB each. An installation that does not save to S3
  (serverless, desktop, or a server with its own storage) then shows the copy.
- **Data:** the global templates only: sitches that an administrator published on that list,
  which anyone can already read without login (`published-sitch-lists`). A stored file that a
  template loads is named by its full storage key inside that published sitch, and the storage
  key is the access right to the file, so anyone who reads the template can already fetch the
  file; the copy gives no new access. The build sends one list request with the ETag of the
  last list, and one request for each changed file; it sends no user data. An online build
  copies only the templates on the list at that time, and removes the cached files that no
  template uses. A build that cannot read the list uses its last cached copy. A template taken
  off the list stays in the builds that were made before; later builds leave it out.
- **Limits:** the published global templates, and the stored files that their sitches name, in
  every build except the secure build, and none when `SITREC_TEMPLATE_SOURCE` is empty. A sitch
  that is not on the published list, a stored file that no published template names, a
  screenshot or referenced stored file over 25 MB, user data in a build request, or a copy in the
  secure build is a finding. (The 2.216.0 check found that the first wording of this entry
  excluded files that a template names by key and put a size limit on the sitch file. The code
  does neither; the wording now says what the code does.)

### `site-model-server` — accepted 2.217.0
- **Code:** `sitrecServer/chatbot.php` (`callModelEndpoint`, which uses `postOpenAICompatible`, or
  `callAnthropic` with a transport) and `sitrecServer/ai_endpoint.php` (`modelEndpointConfig`,
  `modelEndpointHeaders`). When the operator sets `LLM_BASE_URL` and `LLM_MODELS` in
  `shared.env`, and a user that the limits below admit uses one of those models, the server sends the AI Assistant request to that address, in the
  format that `LLM_FORMAT` names. These models are first in that user's model list
  (`getAvailableModels` in `ai_models.php`), so they are the default: a user who has not chosen
  another model, and a request that names no model, use the first of them. That is on purpose: a
  site that runs its own model server wants its requests to go there, not to an outside
  provider.
- **Data:** the same request that a hosted model gets: the system prompt with the docs and the
  menu summary, the date and the simulation time, the chat history, the user's message, and the
  results of the assistant's tools. With it go the operator's `LLM_API_KEY` when it is set, and
  the browser's `Authorization` header unless `LLM_FORWARD_AUTHORIZATION=false` (the same
  forwarding as `configured-source-authorization`). In the `openai` format a set `LLM_API_KEY`
  is itself the `Authorization` header, so the browser's header is then not sent; in the
  `anthropic` format the key goes in `x-api-key`, and the browser's header is still sent. Both
  go only to the operator's host. The model server's address and its error text are not sent to
  the browser, and its error text is not logged.
- **Limits:** only the host in `LLM_BASE_URL`, which only the operator sets, and nothing when it
  is empty. Only a user in one of the `LLM_GROUPS`, or, when it is unset, a user with a user id
  or a group (`modelEndpointModelsFor` in `ai_endpoint.php`). A host that a user or a sitch
  chooses, more user data than the hosted request has, or a log line with the request or the
  server's error text is a finding.

### `assistant-loaded-file-names` — accepted 2.217.0
- **Code:** `src/CSitrecAPI.js` (`listLoadedFiles`). When the AI model asks which files are
  loaded, the browser returns, for each file that the file manager holds, a name, an id and the
  data type. The result goes back to the model by the normal tool-result route.
- **Data:** the last part of each file's name or URL path, decoded. Never the host, the rest of
  the path, the query or the fragment: a text with a `/` is read as a URL, relative or absolute,
  and a plain name is cut at a `?` or `#` that follows a file extension (`clip.mp4?token=…`
  gives `clip.mp4`; a dropped `a#b?.kml` stays whole). An encoded separator (`%2F`, `%5C`) is
  read as a separator, and the last part is taken after decoding, so `99%2Fprivate%2Ftrack.kml`
  gives `track.kml` (fixed after 2.217.0, whose 13a check found that it gave
  `99/private/track.kml`). A `data:` URL, or a URL that cannot be read, gives `unnamed`. The
  fixed ids that a sitch uses for its files (for example `cameraFile`) are sent as they are.
- **Destination:** the AI model that the user chose: a hosted provider through the site's
  server, the site's own model server (`site-model-server`), or the provider of the user's own
  key. A local MCP client that calls the same API gets the same result.
- **Limits:** names, ids and types only. A file's contents, its full path or URL, or its whole
  storage key is a finding. (In 2.216.0 this tool failed and sent nothing.)

### `assistant-pin-list` — accepted after 2.217.0
- **Code:** `src/CSitrecAPI.js` (`listPins`). When the AI model asks which pins the sitch has,
  the browser returns, for each pin that the feature manager holds, its id, its label and its
  latitude and longitude, rounded to 5 decimal places (about 1 m). The result goes back to the
  model by the normal tool-result route. `removePin` takes an id from that list and returns the
  id and label of the pin that it deleted.
- **Data:** the pins' labels (place text that the user typed, the coordinates of a Go To, or a
  label that the user wrote on a pin) and their positions. The model can already read the same
  pins in the serialized sitch (`exportSitchState`, its `featureMarkers`). An id holds no
  position: it is `feature_<time of creation>`, or `feature_<n>_<label>` for a pin from an
  imported features file. So the id of an imported pin holds that pin's label.
- **Destination:** the AI model that the user chose: a hosted provider through the site's
  server, the site's own model server (`site-model-server`), or the provider of the user's own
  key. A local MCP client that calls the same API gets the same result.
- **Limits:** only when the model calls `listPins` in a chat turn that the user started, or a
  local MCP client calls it. The pins' labels or positions in a console line, in a URL, in a
  request of its own, or sent with no call from the model is a finding, with two exceptions.
  The id that `removePin` takes can appear in the dispatcher's `api-call-console-log` line,
  which has each call's parameters. It can also appear in the log of the maintainer's own chat
  turns (`logNLU.php`, which gets a turn's API calls only from the accounts that
  `isNLULoggingUser` names). For an imported pin that id holds its label. A pin's position in
  either log is a finding. (The 2.217.1 13a check found this; the maintainer accepted it.)

### `mcp-client-tool-results` — accepted 2.220.0
- **Code:** `tools/SitrecBridge/mcp-server.js` and `tools/SitrecBridge/extension/page-bridge.js`.
  The SitrecBridge MCP server is a local process that the user's MCP client starts. It sends each
  tool call of that client to the Sitrec tab through the browser extension and the local broker
  (on `127.0.0.1` unless `SITREC_BRIDGE_HOST` changes it), and returns the result to the same
  client. In 2.220.0 two tools return more data:
  - `sitrec_get_video_frames` returns 1 to 36 exact decoded frames of the video that the sitch
    has loaded, as JPEG images. The call sets the frames, a crop, the width (at most 4096
    pixels) and the quality, and can ask for one sheet with each frame number on its frame.
    The encoded images are limited to about 12 MB for each call.
  - `sitrec_api_list` returns the API documentation and, unless the call sets
    `includeMenus` to false, the menu tree with the current value of each control, as
    `getFullDocumentation()` gives it. Before 2.220.0 the serializer dropped each key after the
    50th, so part of the tree was missing.
- **Data:** frames of the video that the user loaded, and the current menu values: settings,
  names, and positions that a menu shows (for example a camera or target latitude and
  longitude).
- **Destination:** only the MCP client that the user connected to SitrecBridge and that made the
  call. That client can give a result to its own model provider, as it can with each result of
  the bridge. The same client can already read any page value with `sitrec_eval`, one frame with
  `sitrec_get_video_frame`, and the views with `sitrec_screenshot`.
- **Limits:** only as the result of a tool call from that client. The same frames or values in a
  request of the bridge, the extension or the page to any host, in a console line, in a URL, in
  a file that the bridge writes, or sent with no call from the client is a finding. So is a
  result sent to a client other than the one that made the call.

### `compare-satellite-day` — accepted 2.221.0
- **Code** — `src/AgentAnalysis.js` calls `loadLEOSatrecsForDate` in `src/SatelliteSearch.js`
  for an explicit `compareSatellite` operation in Analysis tools or an agent call. A
  satellite layer need not be visible. Opening a scene does not invoke this comparison.
- **Data** — `src/SatelliteCatalogSource.js` builds a `proxyStarlink.php` request with
  the UTC day of the first valid sample and fixed LEO, schema and format options. The
  proxy can query `www.space-track.org` for the catalog window on a cache miss or refresh.
- **Limits** — Only the day comes from the observation. A precise time, position, sight
  line, track, frame, user-supplied identifier or another destination is outside this entry.
  The comparison runs locally. This entry does not approve returning results to an agent
  outside the existing assistant and bridge rules.

### `angle-worker-opencv` — accepted 2.221.0
- **Code** — During angle smoothing, `src/analysis/EstimateVideoAngles.js` constructs
  the URL of `./libs/opencv.js` with `buildAssetURL`. The selected build's own asset
  path is checked in `src/release/channelModel.js` and installed by `src/release/bootstrap.js`.
  The local worker in `src/workers/AngleMotionWorker.js` loads that fixed library once.
- **Data** — Only the library request goes to the application origin. Encoded video
  chunks and decoder settings pass to a dedicated local worker. Motion measurements
  return to the page.
- **Limits** — A URL supplied by a file or user, a third-party script, transmitting
  frames or measurements over the network, or new persistent storage is not covered.

### `webmcp-analysis-results` — accepted 2.221.0
- **Recipient and trigger** — `src/WebMCP.js` returns the following results only to
  the browser agent that explicitly calls the matching site tool. Tool registration,
  opening a scene and starting playback do not request the data. The calling agent
  may pass its result to its own model provider. This is separate from SitrecBridge.
- **Per-call limits**
  - `sitrec_sample_track` returns up to 100 samples from a chosen track, with frame,
    UTC, precise latitude, longitude, height and interval speed. An optional second
    track adds range, bearing, elevation and the closest sampled approach.
  - `sitrec_sample_sight_lines` returns up to 100 sampled sight lines with frame,
    UTC, precise camera origins, direction vectors, angles, source labels and coverage.
  - `sitrec_pick_world_point` returns the selected view and pixel and one surface
    position with precise latitude, longitude and both altitude references.
  - `sitrec_fit_points_status` returns camera position, attitude and field of view,
    fit frame, enabled state, residual and point count. Up to 100 landmarks include
    IDs, pixel positions and residuals. Landmark world coordinates are excluded.
- **Limits** — Each permission covers only its named result on that explicit call.
  No automatic submission, additional recipient, direct request by the page to a
  provider, saved result, raw image or video frame is covered. A larger response,
  wider trigger or field outside these limits is a finding.

### `saved-video-restore` — accepted 2.221.0
- **Trigger and destination** — Opening a saved sitch can restore additional
  recordings in `src/VideoSlots.js` through `loadVideoFromEntry` or `newVideo`
  in `src/nodes/CNodeVideoView.js`. This includes slots after the first two.
  The browser can request the saved video URL from its specified host, including
  a third-party host, with the path and query needed to fetch the media.
- **Limits** — Only the saved media reference or its resolved fetch URL.
  This does not cover adding scene data, forwarding credentials from the app,
  loading a script, or using an arbitrary URL parameter to choose a host.

### `restored-video-debug-url` — accepted 2.221.0
- **Trigger and destination** — When restoring a recording from saved video
  entries or a videoFile field, `src/nodes/CNodeVideoView.js` can log the
  media reference and resolved URL, including the full path and query.
  `src/DebugLog.js` includes these console lines in the local text file
  when the user chooses Export Debug Log.
- **Limits** — Only the restored media URLs and names in this local log.
  No automatic transmission, other file contents, settings or audio.

### `paired-terrain-worker` — accepted 2.225.0
- **Code** in `src/skyline/TerrainMatchSession.js`, `src/LocalComputeBridge.js` and
  `tools/SitrecBridge/mcp-server.js` sends a JPEG of the current frame for Detect
  skyline or Search terrain. Search also sends precise camera or site coordinates,
  options, and any supplied observations, notes, landmarks, altitudes and water geometry.
- **Destination** is the paired bridge on 127.0.0.1 ports 9780–9799 and its local
  terrain worker over standard input. The worker uses temporary job files.
  The local page stores the public pairing code and preferred port. Discovery
  sends the page origin and a fresh challenge. Each connection requires a signature
  for that challenge, origin and actual port using the key paired from Terminal.
- **Limits** are a local page on localhost, 127.0.0.1 or local.metabunk.org and
  explicit detection or search, including `matchTerrainRun`. No frame or search
  data on discovery, sitch load or an unverified connection. No remote worker.

### `terrain-search-map-requests` — accepted 2.225.0
- **Trigger** is a Match Terrain search started by the user or API with offline
  mode off. The optional local worker caches the public maps and fetches missing
  data only. Detection alone needs no map request.
- **Data** is one-degree Copernicus GLO-30 tile names to
  `copernicus-dem-30m.s3.amazonaws.com` and, for automatic lake mapping without
  supplied polygons, a HydroLAKES envelope rounded out to tenths of a degree
  to `services5.arcgis.com`.
- **Limits** exclude frames, precise coordinates, annotations, identifiers,
  other user data or other destinations from these map requests.

### `shf-open-sighting-in-sitrec` — accepted 2.225.0
- **Trigger** is an explicit click on **Open in Sitrec** in a ground or
  airborne sighting result in `tools/shf/app.js`. Checking a sighting alone
  does not open this URL.
- **Destination** is the Sitrec page on the same origin. The query opens the
  scene in `src/fromApp.js`. Browser history and site logs can retain the URL.
- **Data** includes latitude and longitude to five decimal places, place name
  when available, sighting and window times in milliseconds, camera azimuth
  and elevation, the numeric bearing when supplied (also used for azimuth)
  and the reported or assumed aircraft altitude in whole feet when airborne.
  It also selects a fixed position, sighting mode and the applicable channel.
- **Limits** exclude the witness statement, raw bearing text, uploaded files,
  automatic navigation and other origins.

## Refused — never covered by an entry

- **A URL parameter that can name any host** for the application to load (2.172.0,
  `tools/shf/stats/viewer.js` `?data=`). Fixed to same-origin only.
- **Links built from an imported file's URL to any host** (2.176.1, `src/FireballUI.js`
  `source.url`). Fixed: only the listed hosts are linked; anything else is plain text.
- **Stream descriptor text in a shared timing file or a report with names hidden.**
  Removing `name` and `pmtName` alone is insufficient. In `src/TSParser.js` a private
  stream (type `0x06`) can have four file-supplied registration bytes in `codec_name`.
  Copying that text through `otherStreams[].codec` into a shared timing sidecar or
  a names-hidden report is a finding. In 2.221.0 `src/CFileManagerSave.js` and
  `src/analysis/MisbTimingStats.js` use `publicStreamCodec` to keep only fixed labels
  matching the stream type. The user's own local copy and names-visible report can
  retain the original label.
- **Forwarding the browser's `Authorization` header to every upstream** (removed in 2.183.6).
  Only operator-configured sources may receive it.
