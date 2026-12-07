# Advanced Polls — manual live acceptance readiness

Verified baseline: workflow #318 at 336da122f5a159a5c4e4101ab879cc455b5d2774 succeeded. The main suite had 345 tests (324 passed, 21 skipped, zero failures). All six dedicated Plogme-schema tests passed, including the explicit stored-message retry to a synthetic recipient device. That is offline interoperability, not WhatsApp client acceptance.

A standalone CLI is now provided for an explicitly authorized manual acceptance run. After the new CI passes, use a private interactive terminal in a separate development checkout with the exact locked dependencies installed and Node 20+ (a current supported Node release is preferable):

```sh
node scripts/ai-poll-live-acceptance.js --isolated-test
```

Do not run it in Railway, CI, or the production bot process. It rejects known Railway/CI environments and noninteractive terminals. It requires two distinct, authorized test accounts, neither of which is the production account. That last condition requires the operator's truthful confirmation; the script does not know the production number. The operator enters the expected test account and recipient, confirms isolated use, and scans the newly generated QR locally from the test account. Never share the QR, session files or account credentials. Authentication is held in a newly created private temporary directory, never src/sessions. After pairing, the linked account must match the expected account exactly. The runner offers two fixed synthetic polls, requires separate explicit confirmation for each, prepares and verifies the candidate bytes, retains the confirmed message in the bounded in-memory store and submits it only to the configured private test chat. It does not retry an uncertain submission. The source-code guards and interactive checks are not a network sandbox.

## Manual acceptance criteria

| Case | Expected behavior to observe, not assumed |
| --- | --- |
| A | Two options; single selection; end time five minutes from preview; voter identity visible; option addition available |
| B | Three options; two selections requested; same five-minute expiry behavior; voter identity hidden; option addition unavailable |
| Both | Correct rendering on receiver and sender phone; no unsupported-message error; synthetic voting works; behavior at expiry matches expectation |

Only use fictitious voting data; privacy is unverified and must not be relied upon. Record pass/fail/not observed for each property, WhatsApp client platform/version, and the test message ID. Do not share private account data. A relay submission is not proof of delivery, rendering, or privacy. Observe the actual clients, including after the expiration, before approving a feature. The runner attempts to log out and close the isolated socket and remove the temporary directory; the operator must verify linked-device removal on the test phone, particularly after timeout or interruption. No actual account pairing, live delivery or client observation was performed by the agent.

The new automated tests simulate account linking, consent, send confirmation, mismatched account, cancellation, uncertain submissions, timeout and cleanup using the actual installed codec. The new CI result remains to be verified. The standalone script does not install the codec in application startup; no production configuration, dependency versions, Railway deployment or existing sessions were changed. The inbound retry receipt handler and full production persistence are still not validated. Advanced Polls must not be declared live-ready until the manual criteria pass.
