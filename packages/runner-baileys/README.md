# Runner Baileys — experimental foundation

This is an independent private package in the Runner repository, not yet a fork of upstream Baileys and not a replacement SDK. The API defines bounded native table data and an opt-in interface for a reviewed public native table transport. It does not implement the WhatsApp table wire transport or guarantee rendering. No image fallback, official AI impersonation, verification changes, replay, automatic retries or production session access.

## Reference decisions (2026-12-25)

- SUKUNA_MD uses @pasqua-dev/baileys 2.1.0; its GenAI helper also has canvas/image paths, so its existence is not proof of native iOS rendering. A third-party advisory reports unwanted account actions for that exact package: https://threatintel.leitwacht.eu/d/LWA-2026-14626 . Do not install or execute it.
- Gitplog direct substitution introduced 50 additional failures in the Runner comparison.
- X4R1S3 documents a sendInteractiveTable interface with title, headers and rows, dependent on protocol and client. This package independently defines a small compatible-shaped application interface, without importing that fork or copying its implementation.
- Official Baileys upstream is MIT and recommends >=7.2.2 because of GHSA-gr39-hf76-ppfv. Review the pinned official patched release (7.3.0 candidate) before building any actual fork: https://github.com/WhiskeySockets/Baileys/security/advisories/GHSA-gr39-hf76-ppfv .

## Next technical gate

Determine whether a patched official SDK has a supported table transport; if not, a separate fork needs a documented legitimate transport path and license-preserving upstream source. The adapter deliberately rejects missing/unreviewed methods. Tests use mocks and do not establish actual WhatsApp rendering. Do not change production dependencies, session files, existing channel, or launchers until security/regression review and controlled client validation are complete.
