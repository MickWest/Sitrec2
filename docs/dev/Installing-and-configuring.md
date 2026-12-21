# Installing Sitrec

This page explains how to install Sitrec, from a one-line Docker install to a production server.

**Just want to run Sitrec?** Follow the [Zero-Config Docker Image](#zero-config-docker-image-recommended) instructions below. You need no programming knowledge. Once Docker is installed, most of the wait is the first download of the image.

| Method | Best For | Requirements |
|--------|----------|--------------|
| **Docker Image** | Running Sitrec, no setup needed | Docker Desktop or Podman |
| Docker Build | Testing from source | Docker Desktop + Git |
| Serverless | Offline/portable use | Node.js (a built copy needs only a static web server) |
| Standalone | Development without web server | Node.js + PHP + Composer |
| Local Server | Full development environment | Node.js + Nginx/Apache + PHP + Composer |

**On this page:**

- **Run Sitrec on one machine:** [Docker image](#zero-config-docker-image-recommended), [daily commands](#daily-commands), [configuration](#configuration-optional), [updating](#updating-to-the-latest-version).
- **Deploy Sitrec for other people:** [baking an image](#baking-a-pre-configured-image-advanced), [Kubernetes](#running-on-kubernetes-advanced), [offline install](#offline-install), [production deployment](#production-deployment), [reverse proxy](#behind-a-reverse-proxy-that-terminates-tls), [client certificates](#client-certificate-authentication).
- **Develop Sitrec:** [Docker build](#docker-build-from-source), [serverless](#serverless-build-no-backend-required), [standalone](#standalone-nodejs-server), [local web server](#local-web-server-installation).

---

## Zero-Config Docker Image (Recommended)

The fastest way to run Sitrec. No source code, no build tools, no configuration required. A pre-built image is published on each release and works on Windows, Mac (Intel and Apple Silicon), and Linux.

**Prerequisites:** Install either Docker or Podman (see below), then run the one-liner install. **If you're not sure which to use, choose Docker** — Podman is an alternative for advanced or restricted setups (no admin rights, RHEL/Fedora, etc.).

### Installing Docker (Simplest)

Download and install [Docker Desktop](https://www.docker.com/) for your platform — it includes everything you need (engine, compose, and GUI). Available for Windows, Mac, and Linux.

**After installing, launch Docker Desktop and wait until it reports "Engine running"** (the whale icon stops animating). The install commands below fail with a "cannot connect to the Docker daemon" error if Docker Desktop isn't actually running. On Mac, Linux and WSL this failure leaves a `sitrec/` folder behind, so delete that folder before you run the install command again. On Windows the installer stops first and says that the Docker engine is not running. On Windows, Docker Desktop requires WSL2 — its installer will prompt you to enable it.

### Installing Podman (Optional)

[Podman](https://podman.io/) is a Docker alternative that doesn't require Docker Desktop. See [Using Podman](#using-podman-instead-of-docker) below for more details.

**Mac:**
```bash
brew install podman podman-compose
podman machine init && podman machine start
```

**Linux (RHEL / Fedora / CentOS):**
```bash
sudo dnf install podman podman-compose
```

**Linux (Ubuntu / Debian):**
```bash
sudo apt install podman podman-compose
```
On an older release with no `podman-compose` package, use `pip3 install --user podman-compose`.

**Windows:**
Download the Podman installer from [podman.io](https://podman.io/) or use `winget install RedHat.Podman`, then install podman-compose with `pip install podman-compose`. Then create and start the Podman machine:
```powershell
podman machine init
podman machine start
```

### One-liner Install

Open a terminal and paste the command for your platform. (On **Mac**, open *Terminal* — press Cmd-Space and type "Terminal". On **Windows**, open *PowerShell* — press the Start button and type "PowerShell". "WSL" in the headings below means Windows Subsystem for Linux, an advanced option — if you're on Windows and unsure, use the **Windows PowerShell** command.) This downloads a small install script that sets everything up automatically, auto-detecting whether you have Docker or Podman installed.

**Mac / Linux / WSL:**
```bash
curl -sL https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.sh | bash
```

**Windows PowerShell:**
```powershell
irm https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.ps1 | iex
```

If you have both Docker and Podman installed, the script defaults to Docker. Use `--podman` / `--docker` for the Mac/Linux/WSL script, or `-Podman` / `-Docker` for PowerShell:
```bash
curl -sL https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.sh | bash -s -- --podman
```
```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.ps1))) -Podman
```
Or if you have the installer locally:
```bash
./install.sh --podman
```
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Podman
```

If you have a pre-configured `.env` file, place it in the current directory before running the installer — it will be copied into the `sitrec/` folder automatically instead of generating a new template.

This creates a `sitrec/` folder in your current directory, downloads Sitrec, and starts it. On Windows it also creates `sitrec.cmd`; use that for daily commands (Windows can otherwise block the management script for security reasons). Once the container is running, open **http://localhost:8080** in your browser.

The first launch may take a minute while the image downloads; when it's ready you'll see Sitrec. If the page doesn't load, wait a moment and refresh, or run `./sitrec.sh logs` (`.\sitrec.cmd logs` on Windows) to see what the container is doing. To stop Sitrec later, run `./sitrec.sh stop` (`.\sitrec.cmd stop`). Run these management commands from inside the `sitrec/` folder the installer created.

On Mac, Linux and WSL the installer stays attached to the terminal and shows the container log. Press Ctrl+C to stop Sitrec, then run `./sitrec.sh start` from the `sitrec/` folder to run it in the background. To use other commands while the log runs, open a second terminal. On Windows Sitrec starts in the background and the installer returns to the prompt.

### Daily Commands

The management scripts handle Docker/Podman differences automatically:

| Task | Mac / Linux / WSL | Windows PowerShell |
|------|-------------------|--------------------|
| Start | `./sitrec.sh start` | `.\sitrec.cmd start` |
| Stop | `./sitrec.sh stop` | `.\sitrec.cmd stop` |
| Restart (after .env changes) | `./sitrec.sh restart` | `.\sitrec.cmd restart` |
| Update to latest | `./sitrec.sh pull` | `.\sitrec.cmd pull` |
| Pick / pin a version | `./sitrec.sh versions` | `.\sitrec.cmd versions` |
| Update the management script | `./sitrec.sh update` | `.\sitrec.cmd update` |
| Bake a configured image | `./sitrec.sh bake [--push] <target-image> [--tarball [file]]` | `.\sitrec.cmd bake [-Push] <target-image> [-Tarball [file]]` |
| View logs | `./sitrec.sh logs` | `.\sitrec.cmd logs` |
| Show status | `./sitrec.sh status` | `.\sitrec.cmd status` |

### Manual Install

If you prefer to set things up yourself instead of using the install script:

1. Create a new folder (e.g. `sitrec`), and inside it create a text file named `docker-compose.yml` with this content (on Windows, in Notepad choose **Save as type: All Files** so it isn't saved as `docker-compose.yml.txt`; keep the indentation exactly as shown):

```yaml
services:
  sitrec:
    image: ghcr.io/mickwest/sitrec2:latest
    ports:
      - '8080:8080'
    env_file:
      - .env
    volumes:
      - ./sitrec-videos:/var/www/html/sitrec-videos
      # Optional: keep user uploads across container recreation. Without this (and
      # without S3) uploads live inside the container and are lost on `down`.
      # On Linux, first run: mkdir -p sitrec-upload && chmod 777 sitrec-upload
      #- ./sitrec-upload:/var/www/html/sitrec-upload
```

2. Create an empty `.env` file in the same folder (required by the compose file; you can add settings to it later).

3. Open a terminal in that folder and run:
```bash
docker compose up        # Docker
podman-compose up        # Podman
```

4. Once the container is running, open **http://localhost:8080** in your browser.

A manual install has no `sitrec.sh`, `sitrec.cmd` or `shared.env.example`. Where this page uses them, use the `docker compose` commands instead.

### Configuration (Optional)

Sitrec works out of the box with no configuration. To customize it, edit the `.env` file in the same folder as `docker-compose.yml`. To enable a setting, remove the `#` at the start of the line and fill in your value.

The example below shows some commonly used settings. For most other configuration variables, see [config/shared.env.example](https://github.com/MickWest/Sitrec2/blob/main/config/shared.env.example).

```env
# === Maps (optional — enables higher quality satellite imagery) ===
#MAPBOX_TOKEN=pk.your_token_here
#MAPTILER_KEY=your_key_here

# === 3D Buildings (optional) ===
#CESIUM_ION_TOKEN=your_token_here
#GOOGLE_MAPS_API_KEY=your_key_here

# === AI Chat (optional) ===
#CHATBOT_ENABLED=true
#OPENAI_API=sk-your_key_here
# ...or your own model server (see "Your own model server" below):
#LLM_BASE_URL=http://host.docker.internal:11434/v1
#LLM_MODELS=qwen4:35b-a3b,gpt-oss:20b

# === Cloud Storage (optional — server-side saves in S3; see notes below) ===
#SAVE_TO_S3=true
#S3_ACCESS_KEY_ID=your_key_here
#S3_SECRET_ACCESS_KEY=your_secret_here
#S3_BUCKET=your-bucket
#S3_REGION=us-west-2

# === Single-user identity (see notes below) ===
#SITREC_DEFAULT_USERID=1

# === Satellite data (optional — defaults are correct; see note below) ===
#CURRENT_STARLINK="https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=csv"
#CURRENT_ACTIVE="https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=csv"
```

> **Saves, 3D buildings and server AI models need a signed-in user.** The Docker image
> has no login page, so each visitor is user 0. User 0 can save only to the local disk,
> and the server gives user 0 no 3D-building keys and no AI models. On a closed,
> single-user install, set `SITREC_DEFAULT_USERID=1`. Do not set it on a public site:
> every visitor becomes that user, and by default that user is an administrator. Without
> it, a user can enter their own keys in **Sitrec → Settings → API Keys…**.

> **S3 buckets:** the browser uploads directly to the bucket, so the bucket needs CORS
> rules, and read access that matches your visibility settings. See
> [S3-compatible object storage](FileRehosting.md#s3-compatible-object-storage).

> **Upgrading an existing install:** if you already set `CURRENT_STARLINK` or
> `CURRENT_ACTIVE`, check they end in `FORMAT=csv` and not `FORMAT=tle`. The TLE
> format cannot represent catalog numbers above 99999, a limit the satellite
> catalog passed on 2026-07-11, so CelesTrak now leaves those objects out of TLE
> feeds entirely — a `FORMAT=tle` URL returns a silently incomplete catalog that
> is missing the newest satellites. These settings override the built-in
> defaults, so an old value keeps taking effect until you change it.

> **A source behind a sign-on:** if the browser sends an `Authorization` header to
> Sitrec, the server forwards it to the host in `CUSTOM_TLE`, `CUSTOM_WIND_URL`,
> `CURRENT_STARLINK`, `CURRENT_ACTIVE` and `LLM_BASE_URL`, so a source can use the same
> sign-on as the site. Set these only to hosts that you trust with that credential.
> `celestrak.org` never receives it, and `LLM_FORWARD_AUTHORIZATION=false` stops it for
> `LLM_BASE_URL`. Versions 2.183.6 to 2.183.10 did not forward the header
> ([SR-17](SecurityRequirements.md)).
>
> If a custom satellite source shows a **TLE Loading Error** that says `Space-Track
> returned HTML instead of TLE data` or `Space-Track query failed`, the message
> is about your source, not Space-Track. The source answered with an HTTP error or
> a web page, usually a login page. Read the text after `Response:`, then test the URL with
> `curl` from the server, with and without the header.

After editing `.env`, apply your changes with the management script. It recreates the container, and your `.env` file does not change:
```bash
./sitrec.sh restart
```
```powershell
.\sitrec.cmd restart
```
(Settings are read when the container is created, so `restart` recreates it for you; a plain container restart would not pick up `.env` changes.)

Or manually:
```bash
docker compose down && docker compose up          # Docker
podman-compose down && podman-compose up           # Podman
```

**Files saved inside the container.** If you save to the server without S3, the files are inside the container. `start`, `stop`, `restart`, `pull` and `versions` all remove the container, and the files go with it. To keep them, add the `sitrec-upload` volume from the [Manual Install](#manual-install) example to `docker-compose.yml`.

Map sources that require an API token (e.g. MapBox, MapTiler) only appear in the terrain menu when the corresponding token is provided. Without any tokens, the app uses ESRI World Imagery and AWS Terrarium elevation, which require no keys.

#### The hosted AI models

The models that Sitrec offers with the site's own provider keys (`OPENAI_API`, `ANTHROPIC_API`
and the others) are listed by user group in `sitrecServer/ai_models.php`, with their prices.
Each provider is shown only when its key is set. The list does not change by itself, because
the site pays for these calls and a new model can need a change to the request.

At most once a day, when an administrator opens the admin dashboard, the server asks Anthropic
and OpenAI for their model lists, with the site's key and no user data. The AI Spend card then
names any model that is a newer version of one in the list, for example "Newer than
claude-haiku-5-5: claude-haiku-6". It also says when a key is not allowed to list models.
Users' own keys are not affected: the **API Keys** route always lists the newest models that
the key reaches.

#### Your own model server

The AI assistant can use a model server that you run, for example Ollama, vLLM, LM Studio or
llama.cpp, or a gateway such as LiteLLM. Sitrec's server calls it, so the users' browsers do
not need a route to it, it needs no CORS setting, and its key stays on the server. Each user
can also set a model server for themselves in the browser; that is a different feature, in
[API Keys](../APIKeys.md#your-own-server-local-models-and-internal-endpoints).

| Setting | Default | What it does |
|---|---|---|
| `LLM_BASE_URL` | not set (off) | Base address, for example `http://ollama:11434/v1`. A full path that ends in `/chat/completions` (or `/messages`) is used as given. |
| `LLM_FORMAT` | `openai` | `openai` or `anthropic`: the request format of the server. |
| `LLM_API_KEY` | not set | The server's key, if it needs one. |
| `LLM_MODELS` | (required) | The models to offer, comma separated. Add a label after `=`: `qwen4:35b-a3b=Qwen4 35B,gpt-oss:20b`. |
| `LLM_GROUPS` | every logged-in user | The user groups that may use the models, comma separated. |
| `LLM_TIMEOUT_SECONDS` | `120` | The time limit for one call to the model server. The most is 600. |
| `LLM_MAX_TOKENS` | `4096` | The output limit for one call. |
| `LLM_FORWARD_AUTHORIZATION` | `true` | Forward the browser's `Authorization` header to the model server. Set `false` if `LLM_BASE_URL` is a third-party service. |

The assistant also needs `CHATBOT_ENABLED=true`, and a signed-in user (see the note on
`SITREC_DEFAULT_USERID` above). The models come first in **Settings → AI Settings → AI
Model**. If a setting cannot be read, the feature is off, and the PHP error log says which
setting. When a call fails, the user sees a short message, and the error log has the kind of
failure and the HTTP status. The server's address and its error text are not shown in the
browser. The model server's error text is not logged either, because it can repeat what the
user typed: read it in the model server's own log.

- **The model.** It must support tool calls, and it needs a context window of at least
  32,768 tokens, because Sitrec's prompt is about 18,000 tokens. Ollama's default is 4,096:
  set `OLLAMA_CONTEXT_LENGTH=32768` where Ollama runs.
- **The address from inside the container.** In a container, `localhost` is the container
  itself. To reach a server on the host, use `host.docker.internal` with Docker Desktop, or
  `host.containers.internal` with Podman. On Linux with Docker, add
  `extra_hosts: ["host.docker.internal:host-gateway"]` to the service in
  `docker-compose.yml`. Ollama accepts connections only from its own machine unless you set
  `OLLAMA_HOST=0.0.0.0` (in the Mac app: **Expose Ollama to the network**).
- **Time limits.** A model on modest hardware can take minutes to read the prompt: a
  27-billion-parameter model on an Apple M-series computer took about 2.5 minutes. One chat
  message can make up to five calls, and each call holds a PHP worker while it waits. Any
  proxy or load balancer in front of Sitrec must allow a request to run that long. For
  example, nginx's `proxy_read_timeout` and `fastcgi_read_timeout` are 60 seconds by
  default, and many cloud load balancers also stop a request after 60 seconds. Allow at
  least `LLM_TIMEOUT_SECONDS` multiplied by five. You do not need to change PHP's own
  `max_execution_time`: before each call, Sitrec raises it to `LLM_TIMEOUT_SECONDS` plus
  30 seconds, if it is lower. This matters on Windows and on an Apple Silicon Mac, where
  that limit counts the time spent waiting for the reply.
- **Cost.** Sitrec does not know what your server costs, so the admin dashboard counts its
  calls as calls on a model with no price.

#### Object storage in another partition or with role credentials

The cloud-storage settings above assume a bucket in a standard region, reached with a
static access key. Five optional settings cover the other layouts. Each is safe to leave
out: an install that sets none of them behaves exactly as before, and the object URLs it
hands out do not change.

| Setting | Default | Meaning |
|---|---|---|
| `S3_CREDENTIAL_SOURCE` | `static` when both keys are set, otherwise `anonymous` | `static`: sign requests with `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`. `role`: no keys in the configuration; the server signs with whatever the AWS SDK finds on its own (an instance or container role, `AWS_*` variables, a shared profile). `anonymous`: never sign; only public objects are reachable and nothing can be saved. |
| `S3_USE_FIPS` | `false` in the standard regions; on by default in the partition where FIPS endpoints are the norm | Send requests to the region's `s3-fips.` endpoint. Set it explicitly to override the default either way. |
| `S3_ENDPOINT` | unset | Full URL of a custom endpoint, e.g. `https://objects.example.internal:9000` — another partition's S3, an S3-compatible store, or a gateway inside an isolated network. Object URLs are then built on that host, and links on that host are accepted back by `object.php`. |
| `S3_USE_PATH_STYLE` | `true` when `S3_ENDPOINT` is set | Path-style addressing (`https://host/bucket/key`) for the custom endpoint. Set to `false` for virtual-hosted style (`https://bucket.host/key`). Ignored without `S3_ENDPOINT`. |
| `S3_READS_VIA_SERVER` | `false` | When `true`, every object read the server hands to the browser is a same-origin `sitrecServer/s3-proxy.php` URL, streamed with the server's credentials, instead of a public or presigned storage URL. For deployments whose browsers cannot reach the storage endpoint. Pair it with `USE_S3_PRESIGNED_URLS=false` so uploads go through the server too. |

With `S3_CREDENTIAL_SOURCE=role` there is no storage secret to configure at all: leave
`S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` unset and give the machine, container or
pod an identity that can read and write the bucket. Role credentials are an explicit
opt-in — an install with no keys and no `S3_CREDENTIAL_SOURCE` stays anonymous rather
than probing for a role, so a plain local checkout never waits on a credential lookup.

### Videos for Legacy Sitches (Optional)

Sitrec works fully without any video files — you can create and view custom sitches, load tracks, and explore 3D terrain. Video files are only needed to view legacy analysis sitches (Gimbal, GoFast, Aguadilla, etc.). These sitches can also be viewed online at [metabunk.org/sitrec](https://www.metabunk.org/sitrec).

If you want to run legacy sitches locally, download the public video files into a `sitrec-videos` folder next to your `docker-compose.yml`. The download is about 1.3 GB, and the Mac / Linux / WSL script needs `unzip`. The installer and manual compose example mount this folder by default. Run the downloader from either your `sitrec/` install folder or the folder that contains it; the script detects the install folder before downloading.

**Mac / Linux / WSL:**
```bash
curl -sL https://raw.githubusercontent.com/MickWest/Sitrec2/main/download-videos.sh | bash
```

**Windows PowerShell:**
```powershell
irm https://raw.githubusercontent.com/MickWest/Sitrec2/main/download-videos.ps1 | iex
```

Or download manually from [this Dropbox folder](https://www.dropbox.com/scl/fo/biko4zk689lgh5m5ojgzw/h?rlkey=stuaqfig0f369jzujgizsicyn&dl=0) and place the files in `sitrec-videos/public/`. Then restart the container with `./sitrec.sh restart` or `.\sitrec.cmd restart`.

### Updating to the Latest Version

To get the newest release:
```bash
./sitrec.sh pull
```
```powershell
.\sitrec.cmd pull
```

`pull` updates the **Sitrec image**. To update the management script itself (and your local `shared.env.example`), run `./sitrec.sh update` (`.\sitrec.cmd update`).

**Checking for new settings after an update.** Your settings live in `.env`, which
updating never touches, so a new release can add options you never hear about. `pull`
does not change your local `shared.env.example`. Run `./sitrec.sh update`
(`.\sitrec.cmd update`) first, then read that file. It carries a `SHARED_ENV_VERSION`
stamp near the top:

```bash
grep '^SHARED_ENV_VERSION' shared.env.example
```
```powershell
Select-String '^SHARED_ENV_VERSION' shared.env.example
```

The date changes when an active setting changes. It does not change when a new optional
setting is added as a comment, so an unchanged date does not mean that nothing is new.
(Docker installs are not blocked by this — the build-time check applies only to source
installs that keep their own `config/shared.env`.)

Or manually:
```bash
docker compose pull && docker compose down && docker compose up      # Docker
podman-compose pull && podman-compose down && podman-compose up      # Podman
```

### Pinning a Specific Version

By default Sitrec uses the latest release. To lock to a specific version, edit the `image:` line in `docker-compose.yml`, then run `./sitrec.sh restart` (`.\sitrec.cmd restart`):
```yaml
image: ghcr.io/mickwest/sitrec2:<version>
```
Replace `<version>` with a tag that `./sitrec.sh versions` lists. The registry keeps about the newest 20 releases, so an older tag can no longer be pulled.

Or run `./sitrec.sh versions` (`.\sitrec.cmd versions`) to pick a version interactively.

`./sitrec.sh pull` (`.\sitrec.cmd pull`) always moves the install back to `latest`. To stay on a pinned version, do not run `pull`.

### Baking a Pre-Configured Image (Advanced)

> **Most people don't need this.** If you just want to run Sitrec and keep a few
> settings, edit the `.env` file (see [Configuration](#configuration-optional) above)
> and skip this section. *Baking* is for I.T. staff deploying a ready-to-run Sitrec to
> **other** machines — a private registry, a fleet of servers, or an offline/air-gapped
> system — without copying a `.env` file around.

Normally the published image is **unconfigured**: you supply settings in a `.env` file
and Sitrec reads them each time it starts. *Baking* instead builds a new **image** (a
packaged, ready-to-run copy of Sitrec) with your settings already inside it, so it runs
configured anywhere with no `.env` needed.

**Quickest path** — from inside your `sitrec/` install folder (where `sitrec.sh` or
`sitrec.cmd` lives),
bake the `.env` you already configured into a **tarball** (a single `.tar` file you can
copy on a USB stick or `scp`):

```bash
./sitrec.sh bake sitrec-configured:latest --tarball sitrec-configured.tar
```
```powershell
.\sitrec.cmd bake sitrec-configured:latest -Tarball sitrec-configured.tar
```

That writes `sitrec-configured.tar` to the current folder. To install it on the target
machine, see [Offline Install](#offline-install) below.

**Or push to a registry** (an online store for images) instead of making a tarball:

```bash
docker login registry.example.com          # one time (or: podman login registry.example.com)
./sitrec.sh bake --push registry.example.com/sitrec:configured
```
```powershell
docker login registry.example.com          # one time (or: podman login registry.example.com)
.\sitrec.cmd bake -Push registry.example.com/sitrec:configured
```

**Or bake straight from the one-line installer** — without installing Sitrec first. The
env file must already exist in the current directory:

```bash
curl -sL https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.sh | bash -s -- --bake registry.example.com/sitrec:configured --env-file prod.env --push
```
```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.ps1))) -Bake registry.example.com/sitrec:configured -EnvFile prod.env -Push
```

**Options** (`./sitrec.sh bake`, `install.sh --bake`, `.\sitrec.cmd bake`, and
`install.ps1 -Bake` accept the same options; PowerShell examples use single-dash
parameter names):

| Option | Meaning |
|--------|---------|
| `<target-image>` | Name:tag for the image you're creating (required) — e.g. `sitrec-configured:latest`, or `registry.example.com/sitrec:configured` to push |
| `--env-file <file>` | Settings file to bake in (default: the `.env` in the current folder) |
| `--base <tag>` | Which published version to build on top of (default: `latest`) |
| `--push` | Push to the target's registry after building (run `docker login`/`podman login` first) |
| `--tarball [file]` | Save the image to a `.tar` file (written to the current folder; the default name is the target image with `/` and `:` replaced by `_` — e.g. `registry.example.com/sitrec:configured` → `registry.example.com_sitrec_configured.tar`) |

> **Podman + local registries:** Docker auto-trusts `localhost` registries, but Podman
> does not. To `--push` to a plain-HTTP or LAN registry under Podman, first mark it
> insecure in `registries.conf` (`/etc/containers/registries.conf` or a drop-in):
> ```toml
> [[registry]]
> location = "registry.example.com:5000"
> insecure = true
> ```
> Private registries also need `podman login` first (credentials go to
> `$XDG_RUNTIME_DIR/containers/auth.json`). On macOS, `podman` runs inside the
> `podman machine` VM, so keep tarball paths under your home directory (the shared
> mount), and remember "localhost" means localhost *inside the VM*.

**Deploying a baked image** — point an install at it with `--image` (works for a
registry image or one loaded from a tarball):

```bash
./install.sh --image registry.example.com/sitrec:configured   # pulls from your registry
./install.sh --offline --image sitrec-configured:latest       # uses an already-loaded image
```
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Image registry.example.com/sitrec:configured   # pulls from your registry
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Offline -Image sitrec-configured:latest        # uses an already-loaded image
```

**Keep secrets out of the image (recommended).** Because baked values are readable by
anyone who can pull the image (see warning), bake only non-secret settings and supply
secrets at runtime:

```bash
# bake-public.env: banners, MAPBOX_TOKEN, MAPTILER_KEY — no secrets
./sitrec.sh bake --env-file bake-public.env --push registry.example.com/sitrec:configured
# On deploy, secrets (OpenAI / S3 keys, CESIUM_ION_TOKEN, GOOGLE_MAPS_API_KEY) stay in the runtime .env the container reads.
```
```powershell
# bake-public.env: banners, MAPBOX_TOKEN, MAPTILER_KEY - no secrets
.\sitrec.cmd bake -EnvFile bake-public.env -Push registry.example.com/sitrec:configured
# On deploy, secrets (OpenAI / S3 keys, CESIUM_ION_TOKEN, GOOGLE_MAPS_API_KEY) stay in the runtime .env the container reads.
```

**How it works:** `bake` writes a tiny `Dockerfile` (`FROM ghcr.io/mickwest/sitrec2:<tag>`
plus one `ENV` line per setting) and builds it — no app rebuild. The entrypoint reads the
same environment variables as always; they're just supplied by the image's `ENV` layers now
instead of by `.env` (values are escaped, so a secret containing `$` is baked literally). It
works identically under Podman (`podman build`/`history`/`inspect`). Baked values are the
**lowest-priority** source, so a deployment can still override any of them with
`-e`/`env_file` (or Kubernetes `env:`) at run time — pre-configured, but not frozen.

> **Single architecture:** a baked image is built for the CPU architecture you bake on
> (it adds layers on your machine rather than copying the base's multi-arch manifest).
> To deploy to a different CPU type — e.g. baking on Apple Silicon for x86 servers —
> bake on a host that matches the target architecture, or bake once per architecture.

> ⚠️ **Security:** every baked value is embedded in the image and is recoverable by
> anyone who can pull it or run `docker history` / `docker inspect` (`podman history` /
> `podman inspect` too). Since settings can include secrets (API keys, S3 credentials),
> only push baked images to a **private** registry you trust — or use the
> secrets-out-of-the-image pattern above.

### Running on Kubernetes (Advanced)

> **Most people don't need this.** This section is for I.T. staff deploying Sitrec on a
> Kubernetes (K8s) cluster. If you're running Sitrec on a single machine with Docker or
> Podman, use the `.env` file (see [Configuration](#configuration-optional)) and skip this.

**Is this you?** Kubernetes is one way to run the Sitrec container — an alternative to
`docker compose` on a single machine, not a replacement for the image itself (Kubernetes
runs that same image). This section applies to you **only if** you deploy with `kubectl`
(not `docker run` or `docker compose`) on a Kubernetes cluster, managed or local.

If you do not deploy with `kubectl`, use the [Configuration](#configuration-optional) `.env`
file instead and skip this section. The Sitrec image and how it reads settings are identical
either way; only *how the environment variables are supplied* differs.

Sitrec reads its settings from **environment variables** at container startup — the same
ones you'd normally put in a `.env` file. Kubernetes doesn't use `.env` files; instead you
supply those environment variables from the Deployment, and supply **secrets** (like S3
credentials) from a Kubernetes **Secret**. The container's entrypoint reads them all the
same way, so nothing inside Sitrec changes.

The recommended split is the same two-layer pattern as everywhere else:

- **Non-secret settings** (`SAVE_TO_S3`, `S3_BUCKET`, `S3_REGION`, banners, `MAPBOX_TOKEN`, `MAPTILER_KEY`):
  bake them into a pre-configured image (see [Baking](#baking-a-pre-configured-image-advanced)
  above) **or** list them as plain `env:` entries in the Deployment.
- **Secrets** (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `CESIUM_ION_TOKEN`, `GOOGLE_MAPS_API_KEY`, other API keys): keep them in a
  Kubernetes Secret and inject them at run time. They never go in the image.

> **Ready-to-use manifests:** the steps below are explained from scratch, but a complete,
> copy-paste version of everything here — Deployment, Service, optional Ingress, plus the
> non-root, probe, and resource settings from *Production hardening* — lives in
> [`docs/dev/k8s-example/`](k8s-example/README.md), validated end-to-end against a local `kind`
> cluster.

#### Step 1 — Create the Secret with your S3 credentials

A Secret is an object stored **in the cluster**, not a file on a server. Create it
directly so the credential values never sit in a YAML file you might commit to git:

```bash
kubectl create secret generic sitrec-s3 \
  --from-literal=S3_ACCESS_KEY_ID=AKIA... \
  --from-literal=S3_SECRET_ACCESS_KEY=...
```

> The Secret must live in the **same namespace** as the Deployment that uses it. Add
> `-n your-namespace` to the command (and to the Deployment) if you're not using `default`.

> **No keys at all:** if the pod's service account is bound to a role that can access the
> bucket, skip this Secret and set `S3_CREDENTIAL_SOURCE=role` with the other non-secret
> settings instead (see [Object storage in another partition or with role credentials](#object-storage-in-another-partition-or-with-role-credentials)).

> ⚠️ **Kubernetes Secrets are base64-encoded, not encrypted.** Anyone with `get secret`
> permission on the namespace — or direct etcd access — can read them in clear text. For
> production, enable [etcd encryption at rest](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/),
> restrict `get`/`list` on secrets via RBAC, and consider an external secrets manager
> (External Secrets Operator, HashiCorp Vault) rather than hand-created secrets.

#### Step 2 — Reference the Secret from your Deployment

There are two ways to wire the Secret into the container, depending on whether the keys in
your Secret are **named exactly as Sitrec expects** or not.

**Method A — keys named exactly as Sitrec expects (simplest).** If the Secret's keys are
already `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` (as in Step 1 above), use `envFrom`
to inject *every* key in the Secret as an environment variable in one line:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: sitrec
spec:
  replicas: 1
  selector:
    matchLabels: { app: sitrec }
  template:
    metadata:
      labels: { app: sitrec }
    spec:
      containers:
        - name: sitrec
          image: registry.example.com/sitrec:configured   # your baked image, or ghcr.io/mickwest/sitrec2:latest
          ports:
            - containerPort: 8080
          env:                          # non-secret settings (omit any you baked into the image)
            - { name: SAVE_TO_S3, value: "true" }
            - { name: S3_BUCKET,  value: "your-bucket" }
            - { name: S3_REGION,  value: "us-west-2" }
          envFrom:
            - secretRef:
                name: sitrec-s3         # injects S3_ACCESS_KEY_ID + S3_SECRET_ACCESS_KEY
```

**Method B — Secret keys have different names.** If you already have an S3 Secret with its
own naming (e.g. an existing `aws-creds` Secret with keys `aws_access_key_id` /
`aws_secret_access_key`), map each one to the variable name Sitrec expects with
`secretKeyRef`:

```yaml
          env:                          # non-secret settings as above, plus:
            - { name: SAVE_TO_S3, value: "true" }
            - { name: S3_BUCKET,  value: "your-bucket" }
            - { name: S3_REGION,  value: "us-west-2" }
            - name: S3_ACCESS_KEY_ID
              valueFrom:
                secretKeyRef:
                  name: aws-creds            # the existing Secret
                  key: aws_access_key_id     # its key name
            - name: S3_SECRET_ACCESS_KEY
              valueFrom:
                secretKeyRef:
                  name: aws-creds
                  key: aws_secret_access_key
```

The top-level `name:` is the Sitrec variable. Under `secretKeyRef`, `name:` is your Secret
and `key:` is the key inside it. Use Method B whenever you can't (or don't want to) rename
the keys in an existing Secret.

Apply the Deployment:

```bash
kubectl apply -f sitrec-deployment.yaml
```

Either way, by the time Sitrec's entrypoint runs, `S3_ACCESS_KEY_ID` and the rest are
ordinary environment variables in the container — Sitrec assembles them into its S3
configuration automatically. No `config.php` editing, no secrets in the image.

> The Deployment YAML contains **no secret values** — only the image name and the Secret's
> *name*. That makes it safe to keep in git. The credentials live only in the cluster
> (in the `sitrec-s3` / `aws-creds` Secret).

Two things to know about the manifest above:

- `envFrom: secretRef` injects **every** key in the Secret as an environment variable —
  keep `sitrec-s3` limited to Sitrec's variables, don't park unrelated keys in it.
- `replicas: 1` is deliberate. Don't scale beyond one replica unless `SAVE_TO_S3=true` and
  you use no local-filesystem storage — user uploads and server caches are written inside
  each pod and aren't shared between replicas (see [Production hardening](#production-hardening-recommended) below).

**Private registry?** If you used the baked-image pattern above, your image lives in a
private registry and the cluster needs pull credentials — without them the pod fails with
`ImagePullBackOff`. Create a pull secret and reference it from the pod spec (`spec.template.spec`):

```bash
kubectl create secret docker-registry regcred \
  --docker-server=registry.example.com \
  --docker-username=YOUR_USER --docker-password=YOUR_TOKEN
```
```yaml
    spec:
      imagePullSecrets:
        - name: regcred       # must be in the same namespace as the Deployment
      containers:
        - name: sitrec
          # ...as above
```

#### Step 3 — Expose Sitrec so you can reach it

A Deployment only *runs* the container — nothing can reach it yet except
`kubectl port-forward` (used in testing below). To serve it to users, add a **Service** (a
stable in-cluster address) and usually an **Ingress** (an external URL, typically with TLS).
Sitrec serves at the container's web root on port 8080, so there's no `/sitrec` path prefix:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: sitrec
spec:
  selector: { app: sitrec }      # matches the Deployment's pod labels
  ports:
    - name: http
      port: 80                   # the Service's port
      targetPort: 8080           # the container's port
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: sitrec
spec:
  rules:
    - host: sitrec.example.com   # your DNS name
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: sitrec
                port: { number: 80 }
```

Apply them like any other manifest (`kubectl apply -f sitrec-service.yaml`, or put
everything in one file separated by `---`). The Ingress needs an ingress controller
(nginx-ingress, Traefik, or your cloud provider's) already installed in the cluster.
This sample has no `tls:` section, so it serves plain HTTP. For HTTPS, add a `tls:` section
that names a certificate Secret in the same namespace. If the cluster has no default
IngressClass, also set `ingressClassName`.

#### Step 4 — Test that it worked

```bash
# 1. Is the pod running?
kubectl get pods -l app=sitrec

# 2. Did the storage settings reach the container? Print names only, never values.
#    With the example above this prints the five configured S3_* / SAVE_TO_S3 names.
kubectl exec deploy/sitrec -- sed -n -E \
  's/^((SAVE_TO_S3|S3_[A-Z0-9_]+))=.*/\1=<set>/p' /var/www/html/shared.env.php

# 3. Is Sitrec actually serving? (no browser needed)
kubectl exec deploy/sitrec -- curl -sf http://localhost:8080/ >/dev/null && echo OK

# 4. Full functional check via a temporary tunnel:
kubectl port-forward deploy/sitrec 8080:8080
#    then open http://localhost:8080 in a browser and try saving a sitch:
#    File → Server → Save. The file goes to your S3 bucket.
```

The browser uploads directly to S3, so the bucket needs a CORS rule for each Sitrec origin:
`http://localhost:8080` for the tunnel, and your Ingress host. See
[CORS for direct browser uploads](FileRehosting.md#cors-for-direct-browser-uploads).

**The tunnel test does not prove that saves work through the Ingress.** The tunnel connects
from loopback, so Sitrec treats you as the local administrator. Through the Ingress, each
visitor is anonymous, and the **File** menu shows **Saving Disabled (click to log in)**. The
image has no login page, so to allow saves use
[client certificate authentication](#client-certificate-authentication). On a closed cluster
where each person may be an administrator, you can instead add
`- { name: SITREC_DEFAULT_USERID, value: "1" }` to `env:`.

If the Secret name, the namespace or a Method B `key:` is wrong, the pod does not start.
`kubectl get pods` shows `CreateContainerConfigError`, and `kubectl describe pod -l app=sitrec`
names the Secret or key it could not find. If the pod runs but `S3_ACCESS_KEY_ID` is **missing**
from `shared.env.php`, the Secret keys do not have the exact names Sitrec expects, or the value
is empty. Use Method B.

#### Production hardening (recommended)

The minimal Deployment runs, but a real deployment should add four things. They all slot
into the same Deployment `spec`/container:

**1. Persistent storage — or accept that uploads/cache are scratch.** Sitrec writes user
uploads to `/var/www/html/sitrec-upload` and server-side caches to `/var/www/html/sitrec-cache`,
both *inside the pod* — so both are **wiped on every pod restart or reschedule**. Either set
`SAVE_TO_S3=true` (saves go to S3; local uploads/cache stay disposable) or attach
PersistentVolumeClaims:

```yaml
          volumeMounts:
            - { name: uploads, mountPath: /var/www/html/sitrec-upload }
            - { name: cache,   mountPath: /var/www/html/sitrec-cache }
      volumes:
        - name: uploads
          persistentVolumeClaim: { claimName: sitrec-uploads }
        - name: cache
          persistentVolumeClaim: { claimName: sitrec-cache }
```

Create the two PersistentVolumeClaims first.

A `ReadWriteOnce` PVC ties the pod to one node, so it can't be shared across scaled-out
replicas — another reason to keep `replicas: 1` unless you go S3-only.

**2. Run as non-root.** The image can run as an unprivileged user on port 8080. It has no
`USER` setting, so it starts as root unless you ask otherwise:

```yaml
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        fsGroup: 1000                  # lets UID 1000 write to the volumes in item 1
        seccompProfile: { type: RuntimeDefault }
      containers:
        - name: sitrec
          securityContext:
            allowPrivilegeEscalation: false
            capabilities: { drop: ["ALL"] }
```

(Running non-root, the container listens *only* on 8080 — exactly what the Service's
`targetPort: 8080` already targets.)

**3. Health probes** so Kubernetes routes traffic only to ready pods and restarts wedged
ones. Probe the web root `/` — it returns the app's index page to anyone. (Don't probe
`/sitrecServer/info.php`: it's admin-only and returns **403** to the kubelet, which would
leave the pod permanently *NotReady* and crash-loop on the liveness check.)

```yaml
          readinessProbe:
            httpGet: { path: /, port: 8080 }
            initialDelaySeconds: 5
          livenessProbe:
            httpGet: { path: /, port: 8080 }
            initialDelaySeconds: 15
```

**4. Resource requests/limits** so the pod schedules predictably and isn't first evicted
under node pressure (Sitrec's heavy 3D runs in the browser, so the container — Apache + PHP
— stays modest):

```yaml
          resources:
            requests: { cpu: "100m", memory: "256Mi" }
            limits:   { memory: "512Mi" }
```

> **Tip:** for the many *non-secret* variables (banners, `S3_BUCKET`/`S3_REGION`,
> `MAPBOX_TOKEN`, `MAPTILER_KEY`), a ConfigMap + `envFrom: [{ configMapRef: { name: sitrec-cfg } }]`
> is cleaner than a long inline `env:` list. `MAPBOX_TOKEN` and `MAPTILER_KEY` reach every
> visitor's browser wherever you store them, so a Secret does not hide them. Keep
> `CESIUM_ION_TOKEN` and `GOOGLE_MAPS_API_KEY` in the Secret: the server gives them only to
> permitted users. Every referenced object (Secret, imagePullSecret, ConfigMap, PVCs) must
> live in the Deployment's namespace.

#### Rotating credentials

Environment variables are read **once, at container startup**, so updating the Secret does
not affect already-running pods. After changing the Secret, restart the Deployment to pick
up the new values (the image and Deployment YAML stay untouched):

```bash
kubectl rollout restart deployment/sitrec
```

### Using Podman Instead of Docker

[Podman](https://podman.io/) is a drop-in Docker alternative commonly used on systems where Docker is unavailable (for example, restricted environments, RHEL, or Fedora). Sitrec's install script and compose file are compatible with both. See [Installing Podman](#installing-podman-optional) above for setup instructions.

**Key differences from Docker:**

- **SELinux (RHEL/Fedora):** The install script automatically adds `:Z` labels to volume mounts when SELinux is detected. If you're writing a manual `docker-compose.yml`, add `:Z` to your volume paths:
  ```yaml
  volumes:
    - ./sitrec-videos:/var/www/html/sitrec-videos:Z
  ```
- **GHCR access:** If you get "403 Forbidden" pulling the image, clear stale credentials with `podman logout ghcr.io` and retry.
- **Rootless by default:** Podman runs without root privileges. This is normally transparent, but if you see permission errors on mounted volumes, ensure the directories exist before starting the container.
- **`processing tar file(lsetxattr /etc: operation not supported)` during a pull, install or bake:** Podman's image store is on a network file system, usually because your home directory is an NFS or SMB mount. On such a store, rootless Podman records the owner and mode of every unpacked file in a `user.containers.override_stat` extended attribute, and the share does not support user extended attributes. The image is not the cause; every image fails the same way. To confirm, run `podman info --format '{{.Store.GraphRoot}}'`, then `stat -f -c %T` on the path it prints: `nfs`, `cifs` or `smb2` is a network share. To fix it, move the image store to a local disk. Put this in `~/.config/containers/storage.conf`, with a local directory you own in place of the example path, and run the command again:
  ```toml
  [storage]
  driver = "overlay"
  graphroot = "/path/on/a/local/disk/containers/storage"
  ```
  Do not use `/tmp` or `/var/tmp`: many systems delete old files there, which damages the store. On an SELinux host, an administrator gives the new directory the labels of the default store: `sudo semanage fcontext -a -e /var/lib/containers/storage /path/on/a/local/disk/containers/storage`, then `sudo restorecon -R -v /path/on/a/local/disk/containers/storage`. Alternatively, an administrator sets `rootless_storage_path` in `/etc/containers/storage.conf` to a local path for all users.
- **`potentially insufficient UIDs or GIDs available in user namespace` during a pull:** your account has no subordinate ID range in `/etc/subuid` and `/etc/subgid`. Local accounts made by `useradd` get a range automatically; accounts from a network directory (LDAP, Active Directory) often do not. Rootless Podman can then map only your own user ID, and other users own some files in the image. An administrator adds a free range, for example `sudo usermod --add-subuids 100000-165535 --add-subgids 100000-165535 <user>`, and then you run `podman system migrate`.

On Linux, `install.sh` and `./sitrec.sh` (`pull`, `versions`, `bake`) check for both conditions and print a warning before they pull.

For daily use, the same [management commands](#daily-commands) work under Podman.

### Offline Install

For isolated systems with no internet access, you can transfer the image and install files manually.

**On a machine with internet access:**

1. Pull and save the image to a tar file:
```bash
podman pull ghcr.io/mickwest/sitrec2:latest
podman save ghcr.io/mickwest/sitrec2:latest -o sitrec-image.tar
```
(Substitute `docker` for `podman` if using Docker.) A pull gets the image for the architecture of this machine. If the target system differs, add the platform, for example `podman pull --platform linux/amd64 ghcr.io/mickwest/sitrec2:latest`.

To transfer a pre-configured image instead, put `prod.env` in the current directory
and bake the tarball in one step:
```bash
curl -sL https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.sh | bash -s -- --podman --bake sitrec-configured:latest --env-file prod.env --tarball sitrec-image.tar
```
```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.ps1))) -Podman -Bake sitrec-configured:latest -EnvFile prod.env -Tarball sitrec-image.tar
```

2. Download the installer:
```bash
curl -sLO https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.sh
```
```powershell
irm https://raw.githubusercontent.com/MickWest/Sitrec2/main/install.ps1 -OutFile install.ps1
```

3. Transfer `sitrec-image.tar` and the installer (`install.sh` or `install.ps1`) to the target system. Optionally include a pre-configured `.env` file, in the same directory as the installer.

**On the air-gapped system:**

1. Load the image, then check the exact name it loaded under:
```bash
podman load -i sitrec-image.tar
podman images          # note the name:tag — Podman may show it as localhost/sitrec-configured:latest
```
```powershell
podman load -i sitrec-image.tar
podman images          # note the name:tag - Podman may show it as localhost/sitrec-configured:latest
```
Use that exact name with `--image` / `-Image` below.

2. Place the installer in the same directory, then run:
```bash
chmod +x install.sh
./install.sh --offline --podman
```
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Offline -Podman
```

If you transferred a pre-configured image with a custom tag, tell the installer which
loaded image to run:
```bash
./install.sh --offline --podman --image sitrec-configured:latest
```
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Offline -Podman -Image sitrec-configured:latest
```

The `--offline` flag skips image pull and expects the selected image to already be
loaded locally. The installer extracts `sitrec.sh` and `shared.env.example` from
that image on Mac/Linux/WSL, and extracts `sitrec.ps1`, `sitrec.cmd`, and
`shared.env.example` on Windows PowerShell.

---

*The sections below cover building from source and running a production server. If you just want to run Sitrec, the Docker Image method above is all you need.*

---

## Docker Build from Source

Build the Docker image locally from the source code. Useful for testing changes before they're released, or for customizing `config.js` with additional map sources.

**Prerequisites:** Docker Desktop, Git

```bash
git clone https://github.com/MickWest/Sitrec2 sitrec-test-dev
cd sitrec-test-dev
touch .env                 # PowerShell: New-Item .env
docker compose up --build
```

The app will be at **http://localhost:8080**. The Dockerfile copies the `.example` config files if the live versions don't exist. Docker Compose needs a `.env` file, which can be empty. Put runtime settings there.

For active development with hot reload, use the [Local Web Server Installation](#local-web-server-installation) with `npm run start`.

---

## Serverless Build (No Backend Required)

Creates a version of Sitrec that runs without PHP. Loaded files stay in browser memory;
settings are stored locally, and Chrome/Edge can save files through a user-selected working
folder. The browser stores that folder's permission handle in IndexedDB so it can request
access again on later visits.

**Prerequisites:** Node.js 24 with npm to build or run the included static server. A built
copy needs a modern browser and any static HTTP server.

**Terrain:** every serverless build removes the built-in internet map and elevation sources.
The default is then the **Local Tiles** source, which reads tiles from `../sitrec-terrain/`. If no
tiles are there, each tile request returns 404. Before you build, define keyless map and
elevation sources: see
[SERVERLESS.md](https://github.com/MickWest/Sitrec2/blob/main/SERVERLESS.md#terrain).
The **Flat Shading** map source still works, because its texture is in the build.
**Blue Marble (No Clouds)** stays in the menu, but the build does not include its tiles, so its
tile requests also return 404.

### Node.js Server Mode

```bash
git clone https://github.com/MickWest/Sitrec2 sitrec-test-dev
cd sitrec-test-dev
for f in config/*.example; do cp "$f" "${f%.example}"; done
npm install
npm run dev-serverless
```

**Windows:** Replace the `for` line as in [Standalone Node.js Server](#standalone-nodejs-server).

Open **http://localhost:3000/sitrec**

### Static Files Mode

After building with `npm run build-serverless`, the files in `dist-serverless/` can be
hosted on any static server (GitHub Pages, object storage, and so on). A browser cannot open
the build from a `file://` URL. Serve the directory over HTTP or HTTPS, with any static server
or with `npm run start-serverless`.

The current build is about 140 MB and works from any path, so it can be published in a subdirectory.
`.github/workflows/pages.yml` defines keyless terrain sources and publishes the app to GitHub
Pages. It writes nothing to the repository — the build goes up as a workflow artifact, never as
a commit.

**Limitations:** No server-side saves, no cloud sync, no AI chat, and no PHP proxies, so a
feature needs a direct source or local data.
**Advantages:** No backend, and no upload of local files to a Sitrec server. It works with no
internet when its application files, terrain and sitch assets are available locally.

---

## Standalone Node.js Server

Self-contained build using Node.js + your system's PHP. No separate web server needed.

**Prerequisites:** Node.js 24 with npm, PHP 8.4.1+ in `PATH`, and Composer

```bash
git clone https://github.com/MickWest/Sitrec2 sitrec-test-dev
cd sitrec-test-dev
for f in config/*.example; do cp "$f" "${f%.example}"; done
npm install
composer --working-dir=sitrecServer install --no-dev --prefer-dist --optimize-autoloader
npm run dev-standalone-debug
```

**Windows:** Replace the `for` line with: `for %f in (config\*.example) do copy /Y "%f" "%~dpnf"`

Open **http://localhost:3000/sitrec**

This starts a Node.js Express server on port 3000 and PHP's built-in server on port 8000, with proxying between them. Only `sitrecServer` requests go to PHP. `/sitrec-videos`, `/sitrec-cache` and `/sitrec-terrain` go to a web server on port 80 of this machine, so without one they fail.

The Express server listens on `127.0.0.1` only, so other machines cannot reach it. To open it to your network, set `SITREC_HOST=0.0.0.0` (or one interface's address), and only on a network you trust: every request reaches PHP through the proxy, so PHP sees it coming from this machine, and the default configuration treats such a caller as the local admin and gives it the server's Google and Cesium keys.

---

## Local Web Server Installation

Full development environment with Nginx/Apache + PHP. This is the setup used for production deployments and active Sitrec development.

### Prerequisites

- Web server (Nginx or Apache) with PHP 8.4.1+ and HTTPS support
- Node.js 24 with npm
- Composer

### Setup

```bash
git clone https://github.com/MickWest/Sitrec2 sitrec-test-dev
cd sitrec-test-dev
for f in config/*.example; do cp "$f" "${f%.example}"; done
npm install
composer --working-dir=sitrecServer install --no-dev --prefer-dist --optimize-autoloader
```

**Windows:** Replace the `for` line with: `for %f in (config\*.example) do copy /Y "%f" "%~dpnf"`

### Configure Paths

`config/config-install.js` controls where the build is written. By default it derives the output folder from your current git branch — `main` builds to `dist/sitrec`, any other branch to `dist/<branch>` — inside the repo:

```javascript
const buildFolder = (branch === 'main' || branch === 'HEAD') ? 'sitrec' : branch;
module.exports = {
    dev_path:  path.resolve(__dirname, '..', 'dist', buildFolder),   // npm run build
    prod_path: path.resolve(__dirname, '..', 'dist', buildFolder),   // npm run deploy
    buildFolder: buildFolder,
}
```

`dev_path` applies to `npm run build`, `npm run copy` and `npm run start`; `prod_path` applies to `npm run deploy`. Those builds produce **static files that your own web server serves** (Apache/Nginx + PHP), so point `dev_path` / `prod_path` at a directory under your web server root, like `/var/www/html/sitrec`, or make `dist/` your web server root, so the app is at `/sitrec/` (on `main`) or `/<branch>/` (on another branch) and the directories below sit beside it in `dist/`. The two can differ if you want development and production builds in separate locations.

`npm run deploy` deletes everything in `prod_path` before it writes, so use a directory that holds only the build. The same applies to `SITREC_PROD_PATH`.

> The **Standalone** and **Serverless** builds ignore `config-install.js` and always write
> to fixed `dist-standalone/` and `dist-serverless/`. The repository includes Node launchers
> for both outputs, so neither requires Apache or Nginx; the serverless directory can also
> be served by any ordinary static-file host.

### Create Server Directory Structure

Your web server root needs these directories:

- `sitrec/` — the built application (created by webpack)
- `sitrec-cache/` — server scratch space for satellite element sets, ADS-B traces, soundings and live-feed responses (must be writable; every file regenerates on demand)
- `sitrec-upload/` — user file uploads (must be writable)
- `sitrec-videos/` — video files (see [Download Videos](#download-videos) below)
- `sitrec-terrain/` — local terrain tile cache (optional)
- `u/` — short share links (must be writable)

### Build

```bash
npm run build    # development build
npm run deploy   # production build (minified)
```

### Configure

Edit the files in `config/`. The build reads these files, so build again after you change them.

- **`shared.env`** — API keys, feature flags, storage settings. See `shared.env.example` for most options; [Client certificate authentication](#client-certificate-authentication) lists the `AUTH_*` settings.
- **`config.js`** — Custom map sources, help links, local sitch selection. See `config.js.example`.
- **`config.php`** — Server-side auth integration (XenForo, etc.). See `config.php.example`. For mutual TLS, see [Client certificate authentication](#client-certificate-authentication).
- **`config-install.js`** — Build output paths.

### Comments and quotes in shared.env

A `#` starts a comment when it begins a line, or when it follows a space or tab
outside quotes. Everything after it on that line is ignored:

```bash
LOCAL_DOCS=true                # a comment; the value is true
BANNER_COLOR="#FFFFFF"         # the value is #FFFFFF — a # inside quotes is kept
CUSTOM_URL=https://host/page#top   # the value keeps #top, which has no space before it
```

Quotes count only when they start the value, so in `TEXT=It's ready # note` the
apostrophe is plain text and the value is `It's ready`. Put a value in quotes if it
contains a space followed by `#`. The build, the PHP
server, Docker Compose and the bake commands (`./sitrec.sh bake`,
`install.sh --bake`) all read the file by this rule.

### Keeping shared.env up to date

Your `config/shared.env` is yours — it holds your API keys and your settings, and
updating Sitrec never touches it. That creates a problem: when a new Sitrec version
adds a setting to `config/shared.env.example`, nothing in your copy tells you. You
would only find out when a feature quietly failed to work.

So `shared.env.example` carries a version stamp near the top:

```bash
SHARED_ENV_VERSION=YYYY-MM-DD
```

It is a date (with a `.1`, `.2` suffix if it changes more than once in a day), and it
is updated automatically whenever the example file's settings change. Changes to
comments and blank lines do not update it — including a new optional setting that is
added commented out — because they cannot change how your file works. Your
`shared.env` carries the same line, recording which version of the example you are
in sync with. **The build compares the two and refuses to build if yours is older.**

#### What you will see

Every build command that reads your config — `npm run build`, `npm run deploy`,
`npm run copy`, `npm run build-standalone`, `npm run build-serverless` — stops
immediately with a report like this:

```
============================================================================
 BUILD STOPPED: your config/shared.env is out of date
============================================================================

 config/shared.env.example has changed since your config/shared.env was last brought
 up to date. New or changed settings may affect this install.

     your    config/shared.env          SHARED_ENV_VERSION=2026-09-03
     current config/shared.env.example  SHARED_ENV_VERSION=2026-10-09

 Commits touching config/shared.env.example since your version:
   cb3b3e44 2026-10-09  Show menu titles as text, and allow user setting overrides...
   bd8dd93a 2026-10-02  Read XML wind profiles and add a user override for SITREC_...
   ...

 diff --git a/config/shared.env.example b/config/shared.env.example
 ...the actual changes, so you can see exactly which settings are new...

 What to do:
   ...
```

The commit list and diff come from your git history, so you see precisely which
settings appeared and why. If you installed from a zip (no git history available),
the report links to the file's history on GitHub instead.

#### What you need to do

1. **Read the diff in the report.** It shows the changes to the example since your
   version, up to 120 lines, and gives a `git diff` command for the rest. Most additions are new optional settings with safe defaults that you can
   ignore; what matters is anything affecting how *your* install works — storage,
   authentication, map or elevation sources, or a setting whose default changed.

2. **Copy anything relevant into your `config/shared.env`.** Add the new lines and
   adjust the values for your deployment. Settings you have no opinion about can
   usually be left out — most are optional, and the example file's comments say what
   each one does and what happens when it is unset.

3. **Update the version line in your `config/shared.env`** to match the example's,
   exactly as the report gives it:

   ```bash
   SHARED_ENV_VERSION=YYYY-MM-DD
   ```

   If your `shared.env` has no such line (it predates version stamping), add one
   anywhere in the file. This edit is the only thing that clears the block, so make it
   after you have merged what you need — the version line is your statement that you
   have looked.

4. **Build again.**

To see the full picture at any time, compare the two files directly:

```bash
diff config/shared.env config/shared.env.example
```

Expect plenty of differences even when you are current: your file has your real keys
and your own choices. Only the version line decides whether the build proceeds.

#### Notes

- **Fresh installs are never blocked.** Copying `shared.env.example` to `shared.env`
  (as the setup step above does) brings the current stamp with it. CI builds from the
  example. A local Docker build uses `config/shared.env` when it exists, so the check
  applies there too.
- **Older branches still build.** If your `shared.env` stamp is *newer* than the
  example's — for instance after checking out an older release — the build proceeds.
- **You can check without building:**
  ```bash
  node scripts/sharedEnvVersion.js --check
  ```

### Download Videos

Publicly released videos are available in this
[Dropbox folder](https://www.dropbox.com/scl/fo/biko4zk689lgh5m5ojgzw/h?rlkey=stuaqfig0f369jzujgizsicyn&dl=0).

Place them in `sitrec-videos/public/`.

### Testing

After building, verify with these URL tests (adjust the path if not at `/sitrec/`):

- PHP: `http://localhost/sitrec/sitrecServer/info.php` — shows the PHP info page to an admin, which includes a caller on the server machine itself. Otherwise it returns 403 `Admin access required`, which still shows that PHP runs.
- Server-side fetch and cache: `http://localhost/sitrec/sitrecServer/proxy.php?request=CURRENT_STARLINK` — should return satellite element sets as CSV text (the server fetches them from CelesTrak and caches the copy)
- No sitch named: `http://localhost/sitrec/` — opens the sitch browser when server saves are on
- Smoke test: `http://localhost/sitrec/?testAll=1` — loads all sitches sequentially

---

## Build Commands Reference

### Development

| Command | Description |
|---------|-------------|
| `npm run build` | Dev build to `dev_path` — static files served by your web server (default `dist/<branch>`) |
| `npm run start` | Webpack dev server with hot reload (port 3000). It listens on `127.0.0.1` only; set `SITREC_HOST=0.0.0.0` to open it to your network, and only on a network you trust: PHP sees every proxied request coming from this machine. It answers 404 for every `.php` path outside `/sitrecServer`, so it never sends PHP source or `shared.env.php`. PHP requests need a backend on `SITREC_BACKEND_PORT` (default 8081), which this command does not start. |
| `npm run copy` | Copy data/PHP files only (no JS rebuild) |

### Standalone

| Command | Description |
|---------|-------------|
| `npm run dev-standalone-debug` | Build + run with debugging |
| `npm run build-standalone` | Build only |
| `npm run start-standalone` | Run only |

### Serverless

| Command | Description |
|---------|-------------|
| `npm run dev-serverless` | Build + run |
| `npm run build-serverless` | Build only |
| `npm run start-serverless` | Run only |

### Production

| Command | Description |
|---------|-------------|
| `npm run deploy` | Minified production build to `prod_path` |
| `npm run build-secure` | Minified production build to `dist-secure/` with outbound features removed or closed at compile time, then the secrets and egress audits — see [The Secure Build](Secure-Build.md) |

### Port Configuration

| Mode | Default | Environment Variable |
|------|---------|---------------------|
| Dev server | 3000 | `SITREC_PORT` |
| Standalone / Serverless HTTP | 3000 | `SITREC_PORT` |
| Dev backend proxy | 8081 | `SITREC_BACKEND_PORT` |
| Standalone PHP | 8000 | `SITREC_PHP_PORT` |
| Standalone and dev server listen address | 127.0.0.1 | `SITREC_HOST` |
| Docker / Docker Image | 8080 host → **8080 container** | `SITREC_DOCKER_INTERNAL_PORT` (container port) |

The Docker image's Apache listens on **container port 8080**, not 80. Port 80 is
privileged (only root can bind it), so listening on 8080 lets the container run as a
non-root user — rootless Podman with `--user`, OpenShift's arbitrary assigned UIDs, etc.
The container port almost never needs to change — adjust the **host** port (the left side
of the `ports:` mapping) instead. In the rare case you must change the *container* port
(e.g. another in-container service already uses 8080), set `SITREC_DOCKER_INTERNAL_PORT`
(must be ≥ 1024 when running non-root) and update the right side of the mapping to match.
Note this is **not** `SITREC_PORT`, which is the host port of the dev, standalone and serverless servers (default 3000).

> **Upgrading an existing install?** Releases before 2.87.9 mapped `'8080:80'` in
> `docker-compose.yml`. **If you run the container as root** (the default for plain
> `docker compose` / `docker run`), nothing changes: the container also listens on 80, so
> an old `'8080:80'` mapping keeps working unchanged — no edit needed. **Only non-root
> runs** (rootless Podman with `--user`, OpenShift's arbitrary UIDs, etc.) need the new
> mapping: there the container listens *only* on 8080, so an old `'8080:80'` file forwards
> to container port 80 where nothing listens and the page won't load. **Fix:** change the
> mapping to `'8080:8080'`. The installer does not change an existing install: it stops
> if the install directory already exists.

---

## Production Deployment

```bash
npm run deploy
```

Builds a minified production version to `prod_path`. Transfer to your production server via rsync, scp, or your preferred method:

```bash
rsync -avz --delete --exclude 'data/wind/' -e ssh "$LOCAL_DIR/" "$REMOTE_USER@$REMOTE_HOST:$REMOTE_DIR"
```

`LOCAL_DIR` is `prod_path`. `REMOTE_DIR` is the remote application directory (`sitrec/`), never the web root: `--delete` removes everything there that the build does not contain.

Ensure the six server directories exist on the production server with appropriate write permissions for `sitrec-cache`, `sitrec-upload` and `u`.

`config/shared.env.example` sets `SITREC_DEFAULT_USERID=1`. In a `npm run deploy` build, that line makes every visitor an administrator, so remove it from the `shared.env` of a public site.

For a public site on its own domain, the simpler route is the released container image on a small VPS with automatic HTTPS and self-applying updates: see [Deploying Sitrec on a VPS with Podman and Caddy](Deploying-on-a-VPS.md).

For an isolated deployment with client certificate authentication, a private storage bucket and no route to the internet, see [Installing Hardened Sitrec on AWS](Installing-Hardened-Sitrec-on-AWS.md), which uses the [secure build](Secure-Build.md).

### Building for another deployment

One checkout can build for more than one site. A second site usually needs its own `shared.env` (its own keys, map defaults and storage settings) and its own output directory, and neither should disturb the main build. Two environment variables override the defaults for a single build:

```bash
SITREC_SHARED_ENV=config/shared.env.othersite \
SITREC_PROD_PATH=/path/to/othersite-build \
npm run deploy
```

- `SITREC_SHARED_ENV` names the settings file to build with, relative to the repository root. It is read into the JS bundle, copied to `shared.env.php`, and checked by the freshness gate exactly as `config/shared.env` would be. A path that does not exist stops the build rather than falling back to the default, so a deployment can never be built with another site's keys by accident. Files named `config/shared.env.<anything>` are gitignored.
- `SITREC_PROD_PATH` is the directory the production build is written to. The third-party notices and the secret audit that run after the build use the same directory.

Both are resolved in `scripts/buildTarget.js`. Everything else in the checkout, including `config/config-install.js` and the main `config/shared.env`, is left untouched.

### Templates in the build

Each build includes a copy of the global templates of the main site, in `bundled-templates/` in the output. An installation that does not save sitches to S3 shows these templates on its start screen. See [Templates on an installation without S3](../SavingAndLoading.md#templates-on-an-installation-without-s3). An installation that saves to S3 does not use the copy.

- The build reads the template list from the main site, then downloads each template, its screenshot, and the stored files that it loads, such as satellite catalogs. The copy is about 6 MB.
- The build keeps the copy in `build-cache/bundled-templates/` (gitignored). The next build sends one request and downloads only the templates that changed. A file in the cache is checked against its SHA-256 hash before it is used.
- If the main site does not answer, or stops in the middle of a file, the build uses the cached copy. With no cached copy, the build has no templates. In both cases the build continues and shows a warning. The build uses the cache only when it is from the same `SITREC_TEMPLATE_SOURCE`.
- `SITREC_TEMPLATE_SOURCE`, in the environment or in `shared.env`, sets the site to copy from: the address of its `sitrecServer/` folder, for example `https://example.com/sitrec/sitrecServer/`. Set it to an empty value to build with no templates.
- [The Secure Build](Secure-Build.md) has no templates.
- Node.js does not send its own requests through a proxy set in `HTTPS_PROXY` unless `NODE_USE_ENV_PROXY=1` is set. Behind a proxy, build with `NODE_USE_ENV_PROXY=1 npm run build`.

### Production Server Requirements

The production Docker images (`Dockerfile`, `Dockerfile.release`) include the dependencies below. Bare-metal / non-Docker deploys must install it manually on the server.

| Feature | Requirement |
|---------|-------------|
| PHP backend | PHP 8.4.1+ with CLI, XML, mbstring, cURL and ZIP extensions |
| Street View panoramas | PHP GD with JPEG support, included in the container images. The metadata lookup can succeed even when GD is missing; verify an actual panorama image. |
| PHP dependencies (build checkout) | Composer; run `composer install` before `npm run deploy` so `sitrecServer/vendor/` is included in the output |
| Wind visualization | `python3`, `pip3`, and the pip packages `eccodes` and `certifi`. `sitrecServer/windProxy.php` launches `tools/fetch_wind.py` directly using `proc_open`, which must remain available in PHP. Shell-command functions such as `shell_exec` can stay disabled. |
| Wind cache dir | `data/wind/` in the deployed application directory, beside `sitrecServer/`, writable by the web-server user (auto-created on first request if the parent is writable). |

For a local macOS installation using pyenv, PHP must receive the service user's
`HOME` so the wind launcher can find that user's shims and installed packages.
PHP-FPM normally clears inherited environment variables; set `env[HOME]` in the
local pool configuration when needed, validate the configuration, and reload the
service. Verify an uncached wind request through PHP, since the Python selected by
an interactive terminal may differ from the web server's interpreter. Container
images install the decoder for their own Python and need no pyenv configuration.

One-time setup on a current Ubuntu / Debian server whose package repositories provide PHP
8.4.1 or newer (run as root or with `sudo`):

```bash
apt-get update
apt-get install -y php-cli php-xml php-mbstring php-curl php-zip php-gd python3 python3-pip
pip3 install --no-cache-dir --break-system-packages eccodes certifi
```

Confirm the installed PHP version with `php -v`. The current Composer lock file needs PHP
8.4.1 or newer on both the build machine and the server. `--break-system-packages` is needed on distributions that
mark the system Python environment as externally managed (PEP 668).

For a reverse proxy with a Content Security Policy, see
[Security Headers](SecurityHeaders.md) for the full policy. Also permit `blob:` in Sitrec's
`connect-src` for locally loaded 3D models, and `wss://stream.aisstream.io` for the
optional AIS ship feed. Mapbox tiles, OpenStreetMap tiles and Cesium authentication
use an origin-only referrer for provider identification and URL-restricted browser
tokens; they do not send the page path or query. OpenStreetMap uses the canonical
`https://tile.openstreetmap.org/{z}/{x}/{y}.png` endpoint with normal browser HTTP
caching. Its required attribution stays visible when **Show Attribution** is off. Follow the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/):
do not bulk download, prefetch regions, or bypass the browser cache.
Container map URLs read the runtime Mapbox/MapTiler keys, so changing deployment
configuration does not require baking those keys into a new image.

On the build machine, install the locked PHP dependencies in the source checkout before
building and transferring `dist/`:

```bash
composer --working-dir=sitrecServer install --no-dev --prefer-dist --optimize-autoloader
npm run deploy
```

### Diagnose System Issues

**Help → Diagnose System Issues…** checks an install from the browser of the person who has
the problem. It needs no developer tools, no script and no file export, so it works on a
computer that is locked down. It shows a report in a text box: the user copies the text, or
writes down the codes.

The report has three levels. Each problem or warning has one line with a code and a title,
for example `E1 CHUNK-404  Code file 7024 not found (HTTP 404)`. Under it, two or three lines
say what fails and what to do (`Fix:`). A **DETAIL** section at the end gives the address, the
server's answer, the state of the file on the server's disk, and the features that use it.

| Area | What it checks |
|---|---|
| Build files | `build-info.json` agrees with the page's build. Every code and style file in `app-chunks.json` is served: status, type, a web page in place of the file, a redirect. Code files that failed earlier in the session. |
| Library and data files | The files that Sitrec loads on first use: the WebAssembly decoders, OpenCV, the plot library, the geoid, the star catalog, the fonts. |
| Server | PHP runs and gives the configuration. The difference between the clocks, the upload, cache and short-link folders, the PHP extensions that the enabled features need, sign-in, the sitch list, and the AI assistant when it is enabled. |
| Map and elevation | The tiles that failed since the page loaded, with the likely cause. The check requests no tiles, so a source that has tiles for some places only gives no false alarm. |
| Security policy | It starts a worker and a `blob:` worker, compiles WebAssembly, compiles code in the page and in a worker, shows `blob:` and `data:` images, and reads a `blob:` address. It lists the blocks that the Content-Security-Policy made since the page loaded. |
| Browser | WebGL 2, a software renderer, video decoding, browser storage, HTTPS. When the browser hides the GPU name, the report gives a note (`GPU-HIDDEN`), because the check cannot tell a GPU from a software renderer. |

When a code file fails, the browser cannot see why. So the check asks the server
(`sitrecServer/config_paths.php?DIAGNOSE`) if the file is on its disk and if it can read it:

| Code | Means |
|---|---|
| `CHUNK-404`, not on disk | The deployment is incomplete, or a cleanup removed files of the running build. Copy the whole build folder again. |
| `CHUNK-404`, on disk | A web server, proxy or firewall rule does not serve the file. |
| `CHUNK-403` | The file permissions, or an access rule that matches the file. |
| `CHUNK-HTML` | A web page came back in place of the file: a fallback rule or a sign-in page. |
| `CHUNK-REDIRECT` | The request went to another site, usually a sign-in layer. |
| `CHUNK-NET` | No answer: a network filter, or a dropped connection. |
| `CHUNK-TYPE` | The server sends the file with the wrong content type. |

When the problem is a page that is older than the build on the server, the check says so
(`BUILD-STALE`, `BUILD-GONE`) and the fix is a reload. An error *Loading chunk N failed* ends
with the line *Help > Diagnose System Issues… says why.*

The `DIAGNOSE` answer is open to all who can open the site, so it gives only what the report
uses: the server's time, whether the upload, cache and short-link folders exist and are
writable, whether the curl, zlib and SimpleXML extensions are loaded, and the state of the files
that the check asks about. It answers for a file only when the build lists that file in its
`app-chunks.json`, or when the file is in a fixed list of library and data files. So it cannot
tell whether any other file exists, for example a cached wind grid under `data/`. It reads no
file content and returns no path, no version and no setting value.

The check sends requests only to the site itself. The report holds the page address without
its query, the browser name and the build. A tile address loses its query and all its numbers,
and an address that the security policy blocked keeps only its origin, so the report holds no
key, no position and no file name.

### Behind a reverse proxy that terminates TLS

When HTTPS ends at a proxy in front of Sitrec (Caddy, nginx, a load balancer, a Kubernetes ingress) and the proxy speaks plain HTTP to Apache or PHP, the backend must be told the real scheme or every absolute URL it builds — upload, cache and terrain paths, plus the CORS origin — comes out as `http://` on an `https://` page, and the browser refuses to fetch it. Sitrec reads the standard `X-Forwarded-Proto` header for this (`sitrecServer/requestScheme.php`). Caddy's `reverse_proxy` sends it by default; for nginx add `proxy_set_header X-Forwarded-Proto $scheme;`. Only the scheme is taken from the proxy; the client address is not, because the localhost rule in `config.php` grants administrator rights and must never trust a client-supplied header. So all visitors share the per-caller rate limits, for example 30 requests per minute on `proxy.php`: see [Deploying Sitrec on a VPS with Podman and Caddy](Deploying-on-a-VPS.md).

A related point, for the same reason: Apache must not see the proxy's connections as coming from `127.0.0.1` or `::1`. If it does, each visitor becomes the local administrator and receives the server's Google and Cesium keys. This happens when the proxy reaches Apache over loopback on one host, in one container or in one pod. Run the proxy and Sitrec in separate network namespaces. On rootless Podman keep the default pasta networking rather than a bridge network, which also hides each visitor's address: see [Deploying Sitrec on a VPS with Podman and Caddy, section 4.2](Deploying-on-a-VPS.md#42-networking-why-pasta). A site with no logins can instead set `AUTH_MODE=none`, which turns the rule off.

### Client certificate authentication

By default (`AUTH_MODE` unset, or `forum`) identity comes from the forum session when `XENFORO_PATH` is set, otherwise from `SITREC_DEFAULT_USERID`, otherwise from the loopback administrator rule described above. `AUTH_MODE=cert` replaces all three with mutual TLS: the visitor presents a client certificate (typically from a hardware token), the proxy or load balancer in front of Sitrec validates it, and the PHP backend re-verifies the leaf certificate against a local trust store and maps the identifier it carries to a Sitrec user id and group list. `AUTH_MODE=none` makes every request anonymous. In `cert` and `none` modes `SITREC_DEFAULT_USERID` and the loopback rule are ignored, so a deployment that turns certificate authentication on cannot fall back to a default identity by mistake. This needs a `config/config.php` with the `AUTH_MODE` dispatch. A copy made before 2.148.0 ignores `AUTH_MODE`, with no warning, so merge `getUserInfoCustom()` from `config/config.php.example` into your file before you turn this on. The code is `sitrecServer/auth_cert.php`, selected from `getUserInfoCustom()` in `config.php`.

All settings are read from `shared.env` (or the container environment):

| Setting | Meaning | Default |
|---|---|---|
| `AUTH_MODE` | `forum`, `cert` or `none` | `forum` |
| `AUTH_CERT_SOURCE` | Where the certificate arrives: `header` (a proxy header) or `apache` (Apache's own `SSL_CLIENT_CERT` export) | `header` |
| `AUTH_CERT_HEADER` | The header carrying the URL-encoded PEM leaf certificate | `X-Amzn-Mtls-Clientcert-Leaf` |
| `AUTH_TRUSTED_PROXIES` | Comma-separated IPv4/IPv6 addresses or CIDR ranges allowed to assert that header. **Empty refuses every header.** | empty |
| `AUTH_TRUST_STORE` | Path to a PEM bundle (root and intermediates) the leaf must chain to. Empty refuses. | empty |
| `AUTH_POLICY_OIDS` | Comma-separated certificate policy identifiers; when set, the leaf must carry at least one | empty (no policy check) |
| `AUTH_ID_SOURCE` | Where the identifier comes from, first that yields wins: `san_principal` (a principal-name style `user@domain` in the Subject Alternative Name, taking the part before `@`), `cn_suffix` (the part of the Common Name after its last `.`), `cn` (the whole Common Name) | `san_principal,cn_suffix` |
| `AUTH_ID_PATTERN` | A regular expression the identifier must fully match | `^[A-Za-z0-9._-]{3,64}$` |
| `AUTH_USER_MAP` | Path to the identity mapping file (below). Empty refuses every identifier. | empty |
| `AUTH_REQUIRE_CLIENT_EKU` | Require the `clientAuth` extended key usage on the leaf. `false` accepts a leaf with no extended key usage extension; one that names other usages only is still refused. | `true` |

Values may be quoted in `shared.env` (`AUTH_ID_PATTERN="^[0-9]{10}$"`); the quotes are stripped when the value is read.

**The two sources.** With `header`, TLS ends at a load balancer or reverse proxy that verifies the client certificate and forwards the leaf, URL-encoded, in a request header — AWS's Application Load Balancer in verify mode sends `X-Amzn-Mtls-Clientcert-Leaf`. Because any client could send such a header, Sitrec accepts it only when the connection's `REMOTE_ADDR` is in `AUTH_TRUSTED_PROXIES`; with the list empty, every header is refused. List the proxy's addresses or the subnet it lives in, never `0.0.0.0/0`. With `apache`, Apache terminates TLS itself (`SSLVerifyClient require`, `SSLOptions +StdEnvVars +ExportCertData`). `+ExportCertData` supplies `SSL_CLIENT_CERT`, and `+StdEnvVars` supplies `SSL_CLIENT_VERIFY`, which Sitrec requires to be `SUCCESS`. The trusted-proxy list is not consulted.

In both cases the backend re-checks the leaf: it must parse, chain to `AUTH_TRUST_STORE` for the client purpose, be inside its validity window, carry the client authentication extended key usage (unless switched off), and carry one of `AUTH_POLICY_OIDS` when that is set. Then the identifier is extracted, checked against `AUTH_ID_PATTERN`, and looked up in the mapping file. Each authentication writes one `SITREC_AUDIT` record, accepted or refused, to the destination set by `AUDIT_LOG_DESTINATION` (the PHP error log by default). A refusal gives the reason (`untrusted_proxy`, `no_certificate`, `multiple_certificates`, `not_verified_by_server`, `certificate_unparseable`, `no_trust_store`, `chain_untrusted`, `not_yet_valid`, `expired`, `eku_missing`, `policy_missing`, `identifier_missing`, `identifier_invalid`, `pattern_invalid`, `no_user_map`, `user_map_invalid`, `identifier_unmapped`, `mapping_invalid`). The record also holds the remote address and the SHA-256 hash of the identifier; neither the certificate nor the identifier itself is logged. For the record format, see [Server audit logging](AuditLogging.md#record-format).

**The identity mapping file** (`AUTH_USER_MAP`) is JSON keyed by identifier. Each entry gives the Sitrec user id and group list (admin=3, registered=2, verified=9, sitrec=14). Keep it outside the web root and readable by the PHP process only:

```json
{
  "1234567890": { "user_id": 42, "groups": [2, 14] },
  "2222222222": { "user_id": 43, "groups": [3, 2, 14, 9] }
}
```

An identifier that is not in the file is refused: the request continues as anonymous (user 0, no groups). It is not blocked. Adding a line gives that person an identity and groups, and removing it takes them away on the next request. To stop a person reaching the application at all, revoke the certificate at the proxy or load balancer.

**What the proxy still owns.** Sitrec checks the chain, the validity window and the extensions of the leaf it is handed, but it does not check revocation (OCSP or CRL) and it has no session of its own — every request is authenticated afresh from the certificate the proxy forwards. Revocation checking and any session timeout are the job of the load balancer or proxy that terminates TLS, and are not yet handled in Sitrec.

---

## Code Overview

Sitrec runs mostly client-side using JavaScript and Three.js for 3D rendering. Server-side scripts are written in PHP. The code is compiled using webpack.

### Project Structure

- `config/` — configuration files (`.example` templates provided)
- `data/` — per-sitch data (ADS-B, CSV, TLE, models, images)
- `docker/` — Docker build support files
- `docs/` — documentation
- `sitrecServer/` — PHP backend (map proxy, chat, user management)
- `src/` — JavaScript source code (entry point: `index.js`)
- `tests/` — Jest unit tests

### Debugging

Debug builds include source maps, no minification, and Node.js inspector support:

```bash
npm run dev-standalone-debug   # Build + run with full debugging
```

- **Browser:** Open DevTools → Sources → the `webpack://sitrec-<build id>/` entry, then `src/`
- **Node.js:** Connect Chrome DevTools via `chrome://inspect`
- **VS Code:** Use a launch config targeting `standalone-server.js`

Debug endpoints: `/debug/status` and `/debug/files` (standalone); `/api/debug/status`, `/api/debug/files`, and `/api/health` (serverless)
