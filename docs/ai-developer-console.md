# Developer Console V2

JavaScript draft proposals accept an explicit dollar-sign prefix followed by whitespace. Proposals require the trusted owner context in private or group chats, are bound to session, chat, sender, message ID and SHA-256 of the source, expire after 60 seconds, and are consumed by a fresh explicit confirmation message. Python proposals require explicit trusted enablement; shell remains unavailable.

The development-only console runner uses the isolated functional test runner with a fixed test harness. JavaScript output is TAP-wrapped; asynchronous work not represented by the exported promise may not be reflected in the test status. A source hash checks integrity, not authorization or safety. The host must be dedicated and disposable, never the WhatsApp process or production host. The current runner accepts only local trusted calls; there is no remote endpoint.

## Integration gates
- No live prefix routing or activation commands yet. Verify message deduplication, authorization on every request, bounded queue, and authenticated isolated worker transport before any integration.
- Never expose the live WhatsApp socket, arbitrary host shell, production secrets or Docker socket to generated code.
- Review image provenance, process isolation, output sanitization, resource quotas and cleanup under failures. Do not treat console output as instructions.
- Python is opt-in and uses a separate Python 3.12 container on the dedicated development host. Shell remains disabled. Python uses standard-library scripts without extra dependencies; the exit status is a process outcome, not an attestation of correctness. Nonstandard exit codes may be classified as runner errors.

## Virtual Shell Console

A separate owner/session-bound workspace console supports `help`, `pwd`, `ls`, `cat`, `sha256` and `check`. It parses an exact allowlist; it does not invoke a system shell, use arbitrary host paths or install packages. The trusted caller must supply the file manager belonging to the same owner/session. `check` runs syntax validation only. The general code-execution proposal protocol does not accept shell requests. Routing and lifecycle management are still pending.

Group support uses trusted handler owner authorization, matching group JID and participant identity (including participantAlt), and binds confirmations to the originating chat/session/sender. Group shell workspaces are separate and may contain new drafts only; private source imports, project snapshot diagnostics and hosting diagnostics remain private. Rich tables in groups require a trusted public-content designation. This is module-level support, not live handler routing or WhatsApp delivery validation.
