# Gitplog migration candidate

Separate branch, based on main at 09273a1007972fc29938722e1d02572f113e34f5. Maintainer/contact advice supplied by owner: use latest Gitplog and pair again. The existing production SDK, dependencies and session remain unchanged. Latest is resolved once from the exact npm registry package and archived by version and SHA-512; candidate metadata and dependency lock are retained with regression results. No lifecycle scripts for Gitplog, no real authentication, no live connections or sends. The existing test harness runs both SDKs in separate network-disabled disposable copies. This is a migration rehearsal, not a production installation or license approval.

Migration acceptance:
1. Review actual candidate license, package provenance, lifecycle and dependency changes; use exact approved version and lockfile, no floating latest in production.
2. Separate genuine SDK behavior regressions from version-specific tests. Preserve version/identity guards; add explicit candidate-specific contracts only when independently verified.
3. Keep normal commands, group handling, owner checks, media, voice, edits and channel behavior. Existing polls and tables must not be silently downgraded.
4. For future authorized live validation use fresh pairing of the bot account in an isolated environment. Do not migrate or share old authentication files, use the personal account, or change the production server until approval and rollback procedure exist.
5. Validate native tables via documented public SDK methods under normal WhatsApp security behavior. No impersonation, replay or security-warning manipulation. The test fixture must contain nonprivate data.

The Runner Rich observer was already merged to main; its CI run 51759955996 and vault run 51759956061 succeeded. This branch does not deploy it.

## Exact candidate and explicit-import rehearsal

Run 51841154736 resolved latest to gitplog 1.1.1 and verified archive/lock SHA-512. 698 tests each; baseline 673 pass, 3 fail, 22 skipped; candidate 623 pass, 53 fail, 22 skipped. Baseline failure names include development checkout and project terminal; root causes remain unverified. Artifact 17869243743 was inspected: Gitplog Source License v1.0 permits personal/noncommercial use with notices preserved; copies/forks/modified versions/derivatives carry visible attribution requirements. Renaming/rebranding/republication or circumventing attribution/integrity protections is prohibited without applicable permission. Keep package name and credit Gitplog; clarify rights for commercial use before proceeding.

Next rehearsal installs exact Gitplog 1.1.1 by its real package name alongside the original SDK, verifies the integrated lockfile, and rewrites only literal application/test require imports in a disposable archive. Official codec identity guard is untouched. No production imports or dependency lock changed. Per-test diagnostic flags distinguish explicitly observed guard errors from assertions and unknown causes; they are not automatically waived. Retain migration inventory and lockfile diff for review. No live pairing, delivery, or rendering tested. Do not run migration script against a real installation.

## Public table API adapter

Explicit-import rehearsal 51841778629 verified 77 replacements in 68 disposable files, two existing lock entries changed, and 698 tests each (673 baseline pass, 623 candidate pass). Fifty candidate-only failures remain. A number are explicit version guard failures; others are assertions or unclassified. These are not waived. The official SDK identity guard remains unchanged.

A separate independent application adapter at packages/runner-baileys/gitplog-table.js calls the documented Gitplog public sendRichAIResponse method with a table data object, preserves the original SDK's attribution, does not accept raw message/protocol/security options, and is disabled by default. Contract references: CODY src/Utils/rich-table-response.js and the prior Gitplog 1.1.1 offline method inventory. It is not installed, wired into a live command, or a replacement SDK. Six mock tests cover disabled behavior, input validation, exact public call, credit, method replacement, and no speculative retry. No claim of verified native rendering; public method presence and mock tests alone cannot establish legitimate client support. No new pairing or production deployment. Gitplog source is not copied or modified; preserve the package's original license and attribution if later installed.

## Owner-only pilot command

Adapter CI 51845135068 passed 12/12. Experimental branch adds richteste gitplog, using only a fixed nonprivate fixture. Requires the actual Gitplog 1.1.1 socket factory, explicit process opt-in, exact configured isolated local session, open socket, and trusted owner command in its originating chat. Managed vault sessions are excluded. One submission per socket, no retry on uncertainty. The existing official SDK and old Rich paths remain unchanged. No runtime dependency migration or fresh pairing has yet been applied; the command is unavailable with the current SDK. Five new mock pilot tests and syntax checks are included. Client rendering remains unverified; no production change.

## Runtime isolation gate

Pilot integration run 51846490628 passed 17/17. The connection now checks SDK identity and explicit mode before loading the auth store or starting a socket. The exact Gitplog candidate must use a distinct local session named gitplog-candidate; vault auth and old poll pilots are excluded. This stage explicitly blocks all live Gitplog connections. The ordinary Baileys path stays unchanged. The regression workflow verifies the actual installed Gitplog 1.1.1 factory in the network-disabled candidate container and tests the offline guard; four new focused unit tests cover default and rejected modes. No production dependency installation or new pairing. Previous 50 candidate-only failures remain unresolved; runtime gate is not a compatibility fix.

## Public poll compatibility route

Run 51847685347 verified exact Gitplog factory, isolated auth namespace and offline-only guard. 707 tests per SDK: 682 baseline passes, 632 candidate passes, 50 new failures. The retrieved regression artifact 17872429392 confirms 42 failures with explicit version-guard flags (including four also flagged assertion), seven unclassified, one assertion-only. Three baseline failures are development-checkout/project-terminal tests; no root cause asserted. No legacy test is removed or relabeled as passing.

The new Gitplog-only poll adapter binds to the exact candidate socket and uses the existing public SDK generator/serializer verification before preparing an ordinary sendMessage poll. It is invoked through the existing console bridge; it preserves all requested extensions or refuses the operation. Official Baileys and its version-specific legacy codecs remain untouched. Preparation is one-use and tied to original chat/owner/session; expiry rechecked. Five synthetic tests and actual Gitplog offline capability probes added. No live socket can currently start in candidate mode; this route is implemented but unverified for actual client delivery. If the public generator does not retain all extensions, that feature remains unresolved; do not downgrade fields or remove version guards.

## Separate table smoke package

Run 51849377564 passed 26/26 focused tests. Run 51849377607 tested real Gitplog offline: basic/multi polls, quick/list schemas and native table codec encoded; expiry, vote privacy and adding options not verified (including explicit false). 712 tests per SDK, 687 baseline pass vs 637 candidate pass; 50 additional failures remain. Do not claim full compatibility.

Instead of delaying rendering until full migration, a standalone private-terminal smoke package is prepared in tools/gitplog-table-smoke. CI resolves a separate exact npm lock, checks original package integrity, imports without network, and exports only minimal source/lock/license as an artifact. No actual pairing or send in CI. Live execution requires explicit manual consent in a separate environment, a fresh isolated bot pairing and exact account check, one synthetic table to the owner's receiving number, no raw protocol or replay. This does not alter the current production dependency or connection gate. Unofficial SDK live behavior is still unverified; review the artifact and package risks before authorizing any actual test.

## Exact standalone security inventory

Run 51852123830 completed successfully; artifact 17873458426 (SHA-256 3fb7cc6e98a8683a8707ee36930e09237131fe767197ba65d4adffc811b8b3c6) was retrieved and verified. The original Gitplog 1.1.1 tarball matched the pinned SHA-512, contained 179 regular files, and was inspected as data without executing SDK or install scripts. The exact smoke lock was preserved separately. npm audit returned ten affected package entries (nine high, one moderate; zero critical), including transitive findings through link-preview-js 3.2.0, domutils, parse5 and css-what. The proposed automated fix downgrades Gitplog to 0.0.2, so it is not applied. The scanner also identified a literal pair.crysnovax.link reference, among other hosts. Its purpose, reachability and actual data flows are not established; this is not evidence of credential theft. Static network, process and credential indicators require contextual review, and dependency security remains unresolved. Keep live pairing and production migration blocked pending review. No production source, dependency, session or deployment changed.


## Dependency rehearsal decision — 2026-12-25

The public input type for sendRichAIResponse accepts both the existing table object and flat sections (run 51859289369); a nested table section and invalid scalar were rejected. This is type conformance, not proof of native delivery.

Security and functional evidence:
- 51859819627 partial overrides: seven high affected package entries, SDK and synthetic HTML parser pass. Full overrides: zero reported npm audit findings, SDK import passes, parser fails with adapter.isTag is not a function.
- 51860828513: cheerio 1.2.0 with link-preview-js 6.0.1 or 6.0.2; eleven affected entries (ten high, one moderate), synthetic parser passes.
- 51861239949 clean parent resolution: sixteen changed package entries, eleven affected entries, import and parser pass. Latest HTML stack: thirty-five changed entries, zero reported findings, import passes, parser fails with css_select_1._compileToken is not a function.

None of the candidates is approved. No more blind major-version overrides. Retain the original public table adapter and separate offline tests. An npm audit with zero reported findings is not a security certification. Need a released compatible dependency stack and review of actual SDK network/authentication behavior before considering live use. Do not put the personal WhatsApp account or production session into a candidate. Do not use the earlier downloaded smoke ZIP's live mode while the review remains open.

The Railway service is the health-only image pinned to 2f3c9d0d618412877b2a4af13a58bbe119bb8f3b; SDK not installed in the running image, no pairing route. Verified deployment fb214d04-3a1a-48b5-9cbf-ef7d50c31503. Keep it unchanged. No production code, database, volume contents or session migration.

Next acceptance gate: a released, exact compatible package/lock with audit and functional checks, followed by bounded offline SDK verification and separate explicit review of any live test. If unavailable, reassess SDK choice rather than relaxing checks or claiming native rendering.

## Return to Gitplog after alternative builder comparison

Run 51882943169 demonstrated byte-identical direct table payloads between the existing builder and Cielstave for the synthetic fixture. Do not add the alternative SDK to the application. The migration focus returns to the pinned Gitplog 1.1.1 public sendRichAIResponse contract, following the owner's maintainer discussion. The previously retrieved regression report 17872429392 identifies 42 of 50 additional failures with explicit version guards; seven are unclassified poll tests and one is an assertion in the old table matrix. None is waived.

The diagnostic presentation and Gitplog adapter now share the same table data model via aiMissionTable.js and prepareGitplogTable. The integration test exercises this exact public-method shape using a mock socket only. No runtime approval or client rendering claim.

Additional review item: public OSV advisory MAL-2026-16199 concerns the distinct npm package plogme versions 1.0.0–1.0.3, not a demonstrated finding in the exact gitplog 1.1.1 archive. Review source: https://osv.dev/vulnerability/MAL-2026-16199 . Do not conflate the packages or infer credential compromise from the advisory alone. Existing dependency and auth/network review gates remain unresolved. Keep the production runtime and Railway health-only service unchanged.

## Updated regression and targeted connection review

Runs 51883798357, 51883798396, and 51883798364 passed the adapter, mission receipt and isolated smoke-package workflows respectively. The candidate regression is re-triggered against the current branch using pinned registry metadata and integrity for Gitplog 1.1.1 instead of floating latest. No old test or identity guard is relaxed. The new connection review inventories non-WhatsApp literal hosts, authentication reference locations and socket/network call indicators in the exact verified archive, without executing the package. These are review leads, not proof of safe behavior. The known dependency and live authentication gates remain open; production and the Railway health-only deployment are unchanged.

## Current migration results

Run 51884136176 (747 tests per SDK) returned baseline 722 pass/3 fail/22 skip, candidate 672 pass/53 fail/22 skip. The count of candidate-only failures remains 50. Artifact 17887530430 was inspected: the eight failures not flagged by explicit version guards are seven advanced poll cases (unclassified) and one old table matrix assertion. The public capability probe still verifies basic/multiple polls, quick reply/list schemas and table encoding, but not expiry, voter privacy or adding options, including explicit false values. No live delivery evidence.

Run 51884136335 verified the archive and reported 17 non-WhatsApp literal locations, seven socket/auth-adjacent lexical network indicators, and 28 files referencing auth. Artifact 17887137313 was reviewed. The pair.crysnovax.link literal is in messages-send.js; this scan alone establishes neither transmission nor credential safety. No malicious behavior is inferred solely from the reference. Live review remains open, no production or Railway changes authorized.

Fixed a separate application-level recovery receipt bug: hosting success and failure paths now use the original mission index, as the non-hosting success path already did. Added tests for successful hosting retries and failed partial retries. This is an application correction, not a fix for the SDK's unresolved advanced poll fields.

## Extended poll investigation

Owner supplied a CODY iOS poll screenshot showing option thumbnails, hidden names and an expiry indicator. CODY source at 9813a4a6de542522dd5b3de667fd34a8e51174b7, src/Commands/Group/Poll.js and tests/poll-options.test.js, confirms the public sendMessage poll object uses a Date for endDate, booleans hideVoter and canAddOption, selectableCount, and image-option objects. CODY package.json declares gitplog ^1.1.1. Screenshot and source do not prove the currently installed CODY package or our runtime compatibility. New isolated probe traces synthetic non-media extended fields before and after protobuf serialization to distinguish dropped fields from a mismatched verifier. No remote image requests, actual socket, pairing, or change to feature guards. Run 51884917043 passed the application recovery correction.

Run 51885665645 confirms Gitplog encodes endDate as endTime (milliseconds) and canAddOption as allowAddOption (including explicit false). Added a dedicated verifier used only on the exact bound Gitplog path; the official SDK verifier is unchanged. Privacy still fails closed pending identification and verification of the actual field. The updated trace includes direct poll field names/types and new real-SDK assertions; new CI results are pending. No live sending or pairing enabled.

Run 51886205192 confirmed hideVoter maps to hideParticipantName, preserving explicit true and false; expiry and allowAddOption checks also passed. Updated the dedicated Gitplog verifier to require the exact requested privacy field, with negative fixtures for absence and inversion and combined real-SDK assertions for both privacy states and multi-selection. The isolated capability report now uses this verifier instead of the official SDK field assumptions. New CI is pending; no actual poll delivery, anonymity enforcement by the client, or pairing has been verified.

Run 51886787170 passed all nine real Gitplog extended-field verifier cases, including combined hidden/locked, visible/open and multi-choice hidden/locked fixtures. Adapter and public contract workflows also passed. Image options are the next isolated probe, using locally generated PNGs, a mock upload callback, and a network-disabled container. The tested buffer image input is an experimental assumption; the CODY source establishes URL-shaped options, not buffer acceptance. The new probe checks option order, image-field presence, distinct encoded option media and retention of the advanced poll fields. No external media download, live upload, credentials, pairing or client delivery. New results remain pending.

Run 51887085146 retained all nine advanced poll verifier successes, but the synthetic image probe failed with a TypeError (object supplied where a string/Buffer was expected). The prior buffer shape was exploratory; it has not been established as the SDK contract. The updated offline matrix tries both buffer and local-file URL-object representations, mixed and all-image choices, with phase markers and bounded error stack frames. The local-file variant is a test-only stand-in for CODY's URL-object input; no external downloads or live media upload occur. At least one two-image and one mixed-image case must pass before declaring structural support. No production feature or connection gate changed.

Run 51887889425 passed all nine advanced-field checks; all five experimental image cases failed at protobuf encoding. The public content generator put option objects into optionName (a string field), and called no mock uploads. This establishes a gap in that generator path, not in the full socket sendMessage implementation. CODY lockfile at 9813a4a6de542522dd5b3de667fd34a8e51174b7 confirms the identical Gitplog 1.1.1 archive hash. Its postinstall runs patch-plogme.cjs and prepare-runtime.cjs; patch-plogme.cjs has no explicit poll references. The exact package's socket and generator media contract is now inspected separately as data, without executing the SDK or reproducing third-party code. The image feature remains unverified; do not enable a workaround that silently drops images. No live connection changes.
