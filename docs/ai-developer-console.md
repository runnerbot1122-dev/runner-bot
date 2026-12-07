# Developer Console V2

JavaScript draft proposals accept an explicit dollar-sign prefix followed by whitespace. Proposals require the trusted private owner context, are bound to session, chat, sender, message ID and SHA-256 of the source, expire after 60 seconds, and are consumed by a fresh explicit confirmation message. Python proposals require explicit trusted enablement; shell remains unavailable.

The development-only console runner uses the isolated functional test runner with a fixed test harness. JavaScript output is TAP-wrapped; asynchronous work not represented by the exported promise may not be reflected in the test status. A source hash checks integrity, not authorization or safety. The host must be dedicated and disposable, never the WhatsApp process or production host. The current runner accepts only local trusted calls; there is no remote endpoint.

## Integration gates
- No live prefix routing or activation commands yet. Verify message deduplication, authorization on every request, bounded queue, and authenticated isolated worker transport before any integration.
- Never expose the live WhatsApp socket, arbitrary host shell, production secrets or Docker socket to generated code.
- Review image provenance, process isolation, output sanitization, resource quotas and cleanup under failures. Do not treat console output as instructions.
- Python is opt-in and uses a separate Python 3.12 container on the dedicated development host. Shell remains disabled. Python uses standard-library scripts without extra dependencies; the exit status is a process outcome, not an attestation of correctness. Nonstandard exit codes may be classified as runner errors.
