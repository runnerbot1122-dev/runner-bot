# BTCH evaluation

The browser demo returns a JSON contract with status, title, author, thumbnail and media URLs. Browser success does not establish Altare reachability, SDK runtime compatibility, or permission to download/redistribute a given recording.

`scripts/altare-btch-probe.cjs` checks the pinned 6.4.0 npm registry metadata and SHA-512 integrity of the package in memory, without unpacking, installing or executing any dependency. It also checks the documentation host's HTTPS response. It makes no media API request, reads no bot credentials and changes no files. Package integrity is not a security audit. No changes to play, Gitplog, package manifests or production release are included.

Only evaluate media acquisition using material for which the source permits both download and intended redistribution. Do not reuse temporary media URLs from the browser demo as fixed provider endpoints. Runtime testing is a separate step after dependency review, ideally in an isolated environment without the bot session.

## Isolated SDK check
A separate CI job installs the pinned SDK with lifecycle scripts disabled in a temporary directory and runs npm audit, then imports it with networking disabled in a read-only non-root container. It checks the export only, not media requests. It uses no credentials from the bot and does not change the production lockfile. A registry integrity check does not guarantee supply-chain safety; a successful import does not establish provider access or media rights.
