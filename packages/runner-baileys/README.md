# Runner Baileys — experimental foundation

This is an independent private package in the Runner repository, not yet a fork of upstream Baileys and not a replacement SDK. The API defines bounded native table data and an opt-in interface for a reviewed public native table transport. It does not implement the WhatsApp table wire transport or guarantee rendering. No image fallback, official AI impersonation, verification changes, replay, automatic retries or production session access.

## Reference decisions (2026-12-25)

- SUKUNA_MD uses @pasqua-dev/baileys 2.1.0; its GenAI helper also has canvas/image paths, so its existence is not proof of native iOS rendering. A third-party advisory reports unwanted account actions for that exact package: https://threatintel.leitwacht.eu/d/LWA-2026-14626 . Do not install or execute it.
- Gitplog direct substitution introduced 50 additional failures in the Runner comparison.
- X4R1S3 documents a sendInteractiveTable interface with title, headers and rows, dependent on protocol and client. This package independently defines a small compatible-shaped application interface, without importing that fork or copying its implementation.
- Official Baileys upstream is MIT and recommends >=7.2.2 because of GHSA-gr39-hf76-ppfv. Review the pinned official patched release (7.3.0 candidate) before building any actual fork: https://github.com/WhiskeySockets/Baileys/security/advisories/GHSA-gr39-hf76-ppfv .

## Next technical gate

Determine whether a patched official SDK has a supported table transport; if not, a separate fork needs a documented legitimate transport path and license-preserving upstream source. The adapter deliberately rejects missing/unreviewed methods. Tests use mocks and do not establish actual WhatsApp rendering. Do not change production dependencies, session files, existing channel, or launchers until security/regression review and controlled client validation are complete.

## Official upstream inspection — v7.3.0

Foundation run 51758167200: six mock tests passed, zero failures. Reviewed the tagged upstream MIT license, packages/baileys/package.json, packages/baileys/src/Socket/messages-send.ts, packages/baileys/src/Types/Message.ts and docs/messaging/interactive-messages.mdx. The public interactive guide documents buttons, lists, carousels and native flows; no public native table sender was located in these reviewed files. The tag was released December 22, 2026, and includes the 7.2.2 security correction. Source: https://github.com/WhiskeySockets/Baileys/tree/v7.3.0 . Do not mistake protobuf fields for a supported client transport. A separate offline regression workflow compares the exact official 7.3.0 package against the current Runner SDK, preserving all version/identity assertions and using registry integrity verification (not an independent signature). No fork, production migration, native table implementation, or client rendering has been established. No launcher update required.

## Native versus formatted table — correction

Official 7.3.0 regression run 51758656681: 616 passed, 53 failed, 22 skipped (691 total); baseline 666 passed, 3 failed, 22 skipped. Fifty additional failure names, with 53 SDK-identity marker occurrences; this is not evidence of 50 independent functional defects. Archive and registry lock integrity both passed. No production upgrade was performed.

Direct inspection of X4R1S3 lib/Socket/messages-send.js at sendInteractiveTable (around line 4013) shows it formats cells as pipe-delimited text/caption and calls sendMessage with buttons. It is NOT a native table transport. The other named table methods use rich response paths, but names alone do not establish legitimate sender authorization or iOS rendering. SUKUNA's canvas is also not native. The adapter no longer auto-detects any method name and now takes an explicitly reviewed transport contract only; no actual provider is supplied. The mock tests verify application behavior, not WhatsApp delivery. Next actionable dependency: a maintainer-supported native table API with confirmation of ordinary account support, licensing, and client behavior. Do not claim the fork is implemented or native rendering supported until independently verified. No Altare update.

## Native inline table investigation — decision gate

Foundation alpha.1 run 51759194193 and session vault run 51759194242 succeeded. X4R1S3 repository LICENSE states MIT; reviewed CODY src/Utils/rich-table-response.js again and confirmed its table helper delegates to sock.sendRichAIResponse, rather than implementing the transport itself. No verified independently attachable native sender for the production socket was identified. Meta documents RichText tables in WhatsApp Flows JSON since version 5.1 (2024-09-16): https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog . Those render inside a Flow, not the inline conversation bubble requested by the owner. Do not present them as equivalent. No additional native transport has been implemented; do not repeat mock-only or codec-only iterations as evidence of delivery. Obtain maintainer confirmation of a supported ordinary-account sender and its public contract before further live tests; no need for secrets, sender identity emulation, security-control changes, or production session access. Keep alpha.1 isolated. No production or launcher update.
