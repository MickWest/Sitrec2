# Security Requirements

What this project holds itself to, how each requirement is implemented, and how it is
verified. One row per requirement, and every "verified by" names something that actually
runs — a check, a test, or a documented step someone performs — rather than an intention.

The point of writing them down is that an implementation without a stated requirement cannot
be reviewed: a reader can see *what* a control does, but not whether it does what was
intended, nor what would count as a regression. These are the sentences the controls exist to
make true.

Requirements are numbered so other documents can cite them. The numbering is stable; a
requirement that is withdrawn keeps its number and is marked so, rather than being reused.

## Artifacts

**SR-1 — No credential reaches a published artifact.**
A build that anyone can download must contain only the shipped configuration placeholders.
*Implemented:* configuration is read at run time, never compiled in; the container entrypoint
regenerates it from the environment at every start.
*Verified:* `scripts/auditBundleSecrets.js` on every production build (blocking); the
container review's `IMG-01` and `IMG-02` on every published image (blocking, per
architecture).
*Deliberately excluded:* an image an operator builds with their own configuration compiled
in. That is a **site image**, expected to carry credentials, and the review reports it as a
handling requirement — see [Container Security Review](Container-Security-Review.md).

**SR-2 — A published artifact can be traced to the source and pipeline that produced it.**
*Implemented:* Sigstore-signed build provenance on the multi-arch index a tag resolves to,
and on each per-architecture image inside it, pushed beside the image.
The build's immutable digests are carried through review, smoke testing and final
assembly; publication and age-gated registry cleanup cannot run concurrently.
*Verified:* `gh attestation verify oci://ghcr.io/mickwest/sitrec2:<tag> --repo MickWest/Sitrec2`,
by anyone, without an account.

**SR-3 — What a published artifact contains is knowable without running it.**
*Implemented:* a CycloneDX bill of materials per architecture, and a container review report.
*Verified:* both attached to the GitHub Release for the version.

**SR-4 — A release's security evidence outlives the build that produced it.**
An operator asked to justify the image they are running may be asked long after the pipeline
that built it has forgotten. Build artifacts expire after 90 days; that is adequate for
debugging and inadequate for a release record.
*Implemented:* the publishing job creates a GitHub Release for the tag and attaches the review
and the bill of materials to it. This is the reason the project publishes Releases at all —
it tags for the pipeline, and releases for the evidence.
*Verified:* the step runs last, after the images are pushed, so a Release can never exist for
an image that was not published.

**SR-5 — A published artifact does not republish its own source.**
*Implemented:* production builds are minified with no source maps emitted.
*Verified:* `scripts/auditBundleEgress.js` fails on any `.map` file or `sourceMappingURL`
in the restricted build; the container review's `FS-04` checks the served webroot.

## Data leaving the application

**SR-6 — Every destination the application can contact is written down before it is used.**
*Implemented:* `scripts/egress-allowlist.json` names each host, its purpose, the trigger,
and the most it may receive from a fixed vocabulary.
*Verified:* `scripts/security-scan-egress.mjs` on every push reports any destination or
server endpoint with no entry; the review layer judges what a regex cannot see.

**SR-7 — A position is only sent where the contract says a position may go.**
*Implemented:* the allow-list's `mayReceive` carries two position classes, `coarse-area` and
`precise-position`.
*Verified:* the egress scan fails outright when a position reaches a destination whose
contract declares neither.

**SR-8 — A deployment on an isolated network can contact nothing but itself.**
*Implemented:* the restricted build **removes** outbound features at compile time rather than
disabling them, so no setting, override or saved file can re-enable one.
*Verified:* `scripts/auditBundleEgress.js` fails on any host literal not in the restricted
allow-list; see [The Secure Build](Secure-Build.md).

**SR-17 — A credential the browser sends reaches a source the operator named, and no other host.**
Both halves are the requirement. A source set in `shared.env` can sit behind the same sign-on
as the site, and without the browser's `Authorization` header it answers with a login page. A
public host must never receive that header, because a site protected by a password would hand
its password to a third party. 2.183.6 met the second half by removing all forwarding, which
broke the first, and 2.183.11 restored it.
*Implemented:* `curlGetRequest()` forwards no browser header by itself.
`curlConfiguredSourceHeaders()` returns the `Authorization` header for the fetches from
`CUSTOM_TLE`, `CUSTOM_WIND_URL`, `CURRENT_STARLINK`, `CURRENT_ACTIVE`, `CURRENT_ONEWEB`,
`CURRENT_KUIPER`, `CURRENT_AST` and `CURRENT_IRIDIUM`, and nothing for `celestrak.org`, the
default and sample value of these settings. The proxies that fetch a fixed
public host do not call it. The site's own model server, `LLM_BASE_URL`, gets the header from
the same function (`modelEndpointHeaders()` in `ai_endpoint.php`), unless the operator sets
`LLM_FORWARD_AUTHORIZATION=false` for a third-party service; with `LLM_API_KEY` set in the
openai format the key takes the header's place. The hosted AI providers never receive it.
*Verified:* `tests/serverProxiesCurlAuth.test.js` proves that a configured source receives the
header, that `curlGetRequest()` alone sends none, that `celestrak.org` receives none, and which
proxies call the function. `tests/chatbotModelEndpoint.test.js` proves the same for the model
server, its switch and its key, and that a hosted AI provider receives none. The public site has no such source, so a clean check of production
says nothing about this requirement.
*Deliberately excluded:* a cached response. Current catalogues always, and custom sources when
`CACHE_CUSTOM_TLE` or `CACHE_CUSTOM_WIND` is on, are kept per URL and served to every user of the
site. A site whose users hold different rights to one source must leave those two settings off.
The `CURRENT_` settings should then not name that source.

## Configuration and defaults

**SR-9 — A security setting can be tightened at run time, never loosened.**
*Implemented:* the restricted build's ratchet in `src/envUtils.js` — a security flag the build
set to `false` accepts `false` and ignores anything else; a blanked credential can never be
supplied at run time.
*Verified:* `tests/envUtilsSecureRatchet.test.js`.

**SR-10 — The credential rule the builds use and the rule the audits use cannot drift apart.**
*Implemented:* both derive from the same name rule; the container review deliberately keeps a
superset rather than importing a build concern.
*Verified:* `tests/auditContainerImage.test.js` proves the superset property against the real
list, so a build narrowing its rule cannot silently narrow a security check.

**SR-11 — A deployment can run the published image without privilege it does not need.**
*Implemented:* the image listens on an unprivileged port and its writable paths work under any
assigned UID.
*Verified:* the container review derives the runtime restrictions the image accepts, and
`--user 33:33` is a documented, tested invocation — section 4.3 of
[Installing Hardened Sitrec on AWS](Installing-Hardened-Sitrec-on-AWS.md).

## The release itself

**SR-12 — A release that fails a gate is not published.**
*Implemented:* the gate matrix in [Vulnerability Handling](VulnerabilityHandling.md).
*Verified:* the publishing job depends on the checking jobs, so a failure means no version tag
and no `latest`.

**SR-13 — A release cannot be published without its security evidence having been produced.**
*Implemented:* the review runs on each built image, in a job that the publishing job waits
for, before anything is tagged.
*Verified:* a review that produces no evidence reports `NOT VERIFIED` and fails, rather than
passing on an empty result.

**SR-14 — Published history cannot be rewritten.**
*Implemented:* a branch ruleset on the default branch enforcing no deletion and no
non-fast-forward, with no bypass actors.
*Verified:* the ruleset is active; a force-push is refused for everyone, including the owner.

**SR-15 — A version name cannot be moved to a different commit.**
Provenance (SR-2) proves an image came from a particular commit. It says nothing about which
commit a *version* names, and that is the link an operator actually relies on when they ask
for `2.151.3`.
*Implemented:* release tags are signed (`git tag -s`), so the binding between the version
name and the commit carries its own signature rather than resting on a mutable ref. Commit
signing alone does not give this: a lightweight tag can be repointed by anyone with push
access, and every commit signature still verifies afterwards, because the commits were never
what changed.
*Verified:* `git tag -v <version>` reports a good signature; the release procedure creates
tags signed and forbids working around the signing prompt by disabling it.
*Deliberately excluded:* tags created before this became the convention. They keep their
numbers and are not retrofitted, because re-tagging published history would be the very thing
SR-14 forbids.

**SR-16 — A workflow runs the code it was reviewed with.**
*Implemented:* every GitHub Actions reference is pinned to a full commit SHA with its version
in a trailing comment, rather than to a tag. A tag is a mutable pointer the action's owner can
move at any time, and these workflows hold `packages: write`, `contents: write` and the
attestation signing identity.
*Verified:* no `uses:` line in `.github/workflows/` names anything but a 40-character SHA;
Dependabot's `github-actions` ecosystem proposes updates, so pinning does not mean going stale.

## What is deliberately not a requirement

Stating these prevents a reader mistaking a decision for an oversight.

- **The published image is not free of known advisories.** Its base distribution carries a
  large, mostly unfixable advisory load. The requirement is that the *fixable* subset is
  known and acted on, not that the total is zero.
- **The image does not run as a non-root user by default.** It supports it, and a hardened
  deployment should set it; the default remains root only because the entrypoint's
  compatibility listener for the old privileged port is root-only, and changing that silently
  breaks deployments still mapping to it.
- **Object storage is public by design.** The object key is the capability; that decision is
  recorded rather than treated as a finding.
- **Independent review of every change is not a requirement.** The project has one
  maintainer. Changes are reviewed before they are pushed, but that review is not
  independent and there is no second approver to record. A required pull-request approval
  would be unsatisfiable, since the author of a pull request cannot approve it, and a
  self-approval would produce an audit trail that misrepresents itself. What the project
  provides instead is authorship and integrity evidence: every commit is signed, and the
  default branch ruleset makes published history append-only with no bypass actors. This
  is a decision about headcount rather than about maturity — with a second regular
  contributor, required review becomes both satisfiable and worth having.
- **The project makes no availability guarantee.** Nothing here is about uptime.

## Reviewing this document

A requirement is worth changing when the code stops matching it — in either direction. If a
control is removed, the requirement it served must be withdrawn deliberately, in writing, or
it becomes a claim the project no longer meets. If a new control is added, it either serves an
existing requirement or reveals one that was never stated.

Related: [Vulnerability Handling](VulnerabilityHandling.md) covers what happens when one of
these is found not to hold.
