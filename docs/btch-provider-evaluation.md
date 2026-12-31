# BTCH evaluation

The browser demo returns a JSON contract with status, title, author, thumbnail and media URLs. Browser success does not establish Altare reachability, SDK runtime compatibility, or permission to download/redistribute a given recording.

`scripts/altare-btch-probe.cjs` checks the pinned 6.4.0 npm registry metadata and SHA-512 integrity of the package in memory, without unpacking, installing or executing any dependency. It also checks the documentation host's HTTPS response. It makes no media API request, reads no bot credentials and changes no files. Package integrity is not a security audit. No changes to play, Gitplog, package manifests or production release are included.

Only evaluate media acquisition using material for which the source permits both download and intended redistribution. Do not reuse temporary media URLs from the browser demo as fixed provider endpoints. Runtime testing is a separate step after dependency review, ideally in an isolated environment without the bot session.

## Isolated SDK check
A separate CI job installs the pinned SDK with lifecycle scripts disabled in a temporary directory and runs npm audit, then imports it with networking disabled in a read-only non-root container. It checks the export only, not media requests. It uses no credentials from the bot and does not change the production lockfile. A registry integrity check does not guarantee supply-chain safety; a successful import does not establish provider access or media rights.

## Audit outcome
The initial CI run 52876288074 installed 143 packages but reported 9 vulnerabilities (1 low, 4 moderate, 4 high). The import was skipped because the audit failed first. No production installation is approved. The offline export probe now runs before the mandatory audit, in the same no-network, read-only container; the audit runs even if import fails, and still fails the workflow for high-severity findings. This separates diagnostic evidence from the security gate without waiving the gate. No external media request is performed. Avoid force-downgrades and unreviewed package overrides.

## Migration contract
The candidate includes a response normalizer and an opt-in approved-asset interface for the existing play flow. It ignores external media URLs, requires a catalog of approved assets and an independently supplied audio reader, and never imports or calls the BTCH SDK. Contract tests exercise the same audio/document menu and correct Opus MIME. Default provider selection remains unchanged. The latest isolated import succeeded, but the security gate still failed (9 vulnerabilities). Live BTCH acquisition is not implemented or released; no unapproved dependency is added.

## Dynamic source catalog
The contract also accepts a dynamic catalog service (search, lookup, and approved file reader), rather than requiring static track registration in the bot. New available assets can appear immediately in search; delivery rechecks the current source authorization. It is a tested interface candidate, not a live BTCH integration. The SDK security gate and current production provider remain unchanged.

## Provider-independent play flow
`createProviderFlow(provider)` is the single composition boundary for the current play flow. It accepts searchTracks and downloadTrack and does not change command names, quick replies, message IDs, or Gitplog. The existing production export remains bound to localMedia until an actual replacement provider is ready. Group/private regression tests cover provider injection, duplicate clicks, and refusal without fallback. This is not a live BTCH migration: no actual BTCH media call or production release is included. The dependency audit remains a blocker.

## Minimal runtime feasibility check
Upstream tag v6.4.0 imports btch-http; its lockfile records btch-http 2.0.3 and the pinned SHA-512. The new CI job tests whether the unmodified published SDK dist can load with only that dependency tree. It verifies the registry archive integrity, preserves the upstream LICENSE and package files, checks the minimal dependency tree with npm audit, and imports the published dist in an offline read-only container. It does not install the full SDK into the bot, does not make media requests, and does not claim that successful import alone proves the minimal runtime safe or complete. The original full-package audit remains mandatory and unchanged. A minimal dependency audit covers the separately installed runtime dependency tree, not the manually extracted SDK itself; review SDK advisories and runtime behavior before any proposed release.

## SDK-backed provider candidate
Minimal runtime CI run 52878976420 confirmed 2 installed runtime packages, zero reported vulnerabilities in that dependency tree, and successful offline import. The full package audit still reports 9 vulnerabilities. The new createBtchMedia composition adapter invokes an injected SDK youtube method only for assets eligible in the dynamic rights-aware catalog, validates the response, and hands the audio URL to an independently vetted reader. The reader must enforce host/DNS/redirect restrictions, limits, permissions and real codec validation; it is deliberately not a generic downloader in the WhatsApp process. Tests use an SDK fixture and synthetic payload only. There is no live reader, SDK loading in production, provider switch, or deployment in this commit.

## Real media validation boundary
The verified reader consumes an independently authorized stream, caps bytes, probes input duration, converts to OGG/Opus, verifies output codec and duration with FFprobe, and removes temporary files. It does not fetch arbitrary URLs. New tests combine the injected BTCH SDK response, actual synthetic audio conversion and the existing audio/document flow, including invalid and oversize rejection. The source transport, actual authorized asset availability, and live BTCH invocation on Altare are not supplied by this commit. No production switch or deployment is included.
