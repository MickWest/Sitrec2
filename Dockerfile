# Description: Dockerfile for building Sitrec

# This is a multi-stage build
# The first stage is to build the app, using Node.js 24.22: the version in .nvmrc, which
# CI and the other workflows use. Keep the two in step.
FROM node:24.22 AS build

# Set the working directory to /build
# copy the needed files and run npm install
# in build/dist
WORKDIR /build

COPY assets ./assets
COPY data ./data
COPY src ./src
COPY docs ./docs
COPY tools ./tools
COPY scripts ./scripts
COPY sitrecServer ./sitrecServer
COPY package.json .
COPY package-lock.json .
COPY webpack.*.js .
COPY webpackCopyPatterns.js .
COPY config ./config
COPY docker/docker-config-install.js ./config/config-install.js
# For fresh clones: copy .example templates to live names if missing
RUN cp -n config/shared.env.example config/shared.env; \
    cp -n config/config.js.example config/config.js; \
    cp -n config/config.php.example config/config.php; \
    true
COPY .git .git
COPY apple-touch-icon.png .
COPY favicon-512.png .
COPY favicon-32x32.png .
COPY favicon-16x16.png .
COPY site.webmanifest .


# We don't want Puppeteer to try to download anything, as it can give errors on some systems
# and we don't run the regression tests in Docker yet
ENV PUPPETEER_SKIP_DOWNLOAD=true

# Keep npm on major version 11, the version that made the lock file. node:24.22
# already includes npm 11, so this step only takes the newest 11.x. On some node:22
# images a direct self-upgrade (npm i -g npm@11) corrupted modules, so this step
# bootstraps through npx, which downloads a clean copy first.
RUN npx -y npm@11 install -g npm@11

# We use npm ci (Clean Install) to install the dependencies
RUN npm ci

# We build the app using either:
# npm run build (for development)
# or
# npm run deploy (for production)
# Both commands are defined in the package.json file
# and will build the app using Webpack into the dist folder
# (See docker-config-install.js, which sets those paths)

# Set environment variable to indicate this is a Docker build
ENV DOCKER_BUILD=true

RUN npm run deploy


# --- PHP dependencies (AWS SDK for S3, Guzzle) -------------------------------
# composer.json/composer.lock ship in sitrecServer, but vendor/ is gitignored and
# never committed — so it must be built into the image. Without it, every PHP
# endpoint that does `require 'vendor/autoload.php'` (S3 uploads, settings, rehost,
# object, metadata, getsitches, admin) fatals. Built from the committed lock.
# --ignore-platform-reqs: install exactly what the lock pins; the runtime
# php:8.4-apache below provides the extensions S3 actually uses (curl, json,
# simplexml, mbstring, openssl) and the only lock exts it lacks are optional
# (awscrt/pcntl/sockets/intl), unused here.
FROM composer:2 AS phpdeps
WORKDIR /sitrecServer
COPY sitrecServer/composer.json sitrecServer/composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-progress --ignore-platform-reqs

# The second stage is to build the image
# We're using the official PHP 8.4 image with Apache
# This is the image that will be used to run the app
# We're copying the built app from the first stage to this image
FROM php:8.4-apache AS runtime

# Request the inherited headers and curl explicitly so apt upgrades them from the
# security repository even when the other build dependencies are already satisfied.
# curl depends on exactly its own version of libcurl, which PHP's curl extension links,
# so naming curl upgrades both without a release-specific library package name.
# libbrotli1 (which libcurl links) is named for the same reason; it has had that
# name in every Debian release since 2018. apache2 is named so the web server takes
# its security updates too: it depends on exactly its own version of apache2-bin,
# apache2-data and apache2-utils, so naming it upgrades all four.
# passwd and libzstd1 are named for the same reason as libbrotli1: nothing else in
# this list makes apt upgrade them. apt upgrades login.defs together with passwd,
# because both come from the same source package (shadow).
# libc6 and openssl are named for the same reason. apt upgrades the other installed
# packages from the same source package with each of them: libc-bin, libc-dev-bin and
# libc6-dev with libc6 (glibc), and libssl3t64 and openssl-provider-legacy with openssl.
RUN apt-get update && apt-get install -y linux-libc-dev curl libbrotli1 apache2 passwd libzstd1 libc6 openssl libzip-dev libonig-dev libpng-dev libjpeg62-turbo-dev \
    python3 python3-pip \
    && docker-php-ext-configure gd --with-jpeg \
    && docker-php-ext-install zip mbstring iconv gd \
    && pip3 install --no-cache-dir --break-system-packages eccodes certifi pyarrow==20.0.0 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build /build/dist /var/www/html

# vendor/ (AWS SDK etc.) is gitignored, so the built dist carries composer.json/lock
# but no vendor — add the PHP dependencies built in the phpdeps stage above.
COPY --from=phpdeps /sitrecServer/vendor /var/www/html/sitrecServer/vendor

WORKDIR /var/www/html

# make sitrec-cache and upload dirs and set permissions
# cache is needed for terrain loading and starlink
# upload is needed for video and data track uploads
# but it will NOT be persisted
# So it's highly recommended you use S3 with docker
# or mount a volume to /var/www/html/sitrec-upload

RUN mkdir -p ./sitrec-cache && chmod 777 ./sitrec-cache \
    && mkdir -p ./sitrec-upload && chmod 777 ./sitrec-upload \
    && mkdir -p ./data/wind && chmod 777 ./data/wind

# The entrypoint regenerates shared.env.php and re-injects index.html at every
# container start. Make the webroot world-writable and non-sticky so a non-root UID
# (rootless Podman with --user, OpenShift's arbitrary assigned UIDs, etc.) can
# delete-and-recreate those root-owned files: a non-owner cannot modify them in
# place under rootless overlay (copy-up is denied even at mode 666), but it CAN
# replace them in a writable, non-sticky directory.
RUN chmod 0777 /var/www/html

# Install the entrypoint script that converts Docker env vars
# into shared.env.php (for PHP) and window.__SITREC_ENV__ (for JS)
# Suppress Apache ServerName warning
RUN echo "ServerName localhost" >> /etc/apache2/apache2.conf

# Listen on an unprivileged port (8080) by default so the container can run as a
# non-root UID (rootless Podman --user, OpenShift's arbitrary assigned UIDs).
# Port 80 is privileged and only root can bind it. The entrypoint exports
# SITREC_LISTEN_PORT (default 8080, overridable via SITREC_DOCKER_INTERNAL_PORT)
# and Apache expands ${SITREC_LISTEN_PORT} below. The envvars line is a fallback
# default so the variable is always defined even if the entrypoint is bypassed.
RUN sed -i 's/^Listen 80$/Listen ${SITREC_LISTEN_PORT}/' /etc/apache2/ports.conf \
    && sed -i 's/<VirtualHost \*:80>/<VirtualHost *:${SITREC_LISTEN_PORT}>/' /etc/apache2/sites-available/000-default.conf \
    && echo 'export SITREC_LISTEN_PORT=${SITREC_LISTEN_PORT:-8080}' >> /etc/apache2/envvars

COPY docker/entrypoint.sh /usr/local/bin/sitrec-entrypoint.sh
RUN chmod +x /usr/local/bin/sitrec-entrypoint.sh

# Bundle installer-support files so install.sh/install.ps1 can extract them from the image
COPY sitrec.sh /usr/local/share/sitrec/sitrec.sh
COPY sitrec.ps1 /usr/local/share/sitrec/sitrec.ps1
COPY sitrec.cmd /usr/local/share/sitrec/sitrec.cmd
COPY config/shared.env.example /usr/local/share/sitrec/shared.env.example

VOLUME /var/www/html/sitrec-videos

# Canonical container port is 8080 (unprivileged, runs as any UID). When started
# as root, the entrypoint also listens on 80 for back-compat with older mappings.
EXPOSE 8080

# Let the orchestrator tell a wedged container from a healthy one. Deliberately
# reads SITREC_DOCKER_INTERNAL_PORT rather than the SITREC_LISTEN_PORT the
# entrypoint exports: a HEALTHCHECK runs as its own process from the image's
# environment and never sees a variable the entrypoint exported into Apache.
# The default matches the entrypoint's own default, so an operator who overrides
# the container port gets a health check that follows it.
#
# start-period covers the entrypoint's rewrite of shared.env.php and index.html
# before Apache binds; without it the first checks fail and the container can be
# reported unhealthy while it is still starting normally.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS "http://localhost:${SITREC_DOCKER_INTERNAL_PORT:-8080}/" > /dev/null || exit 1

ENTRYPOINT ["sitrec-entrypoint.sh"]
CMD ["apache2-foreground"]
