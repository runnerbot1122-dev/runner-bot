# AI Agent — initial release readiness

## Audit changes
- Syntax failure now propagates as a failed command result.
- Registry rejects explicitly mismatched message destinations and absent sticker context.
- Regression suite covers these cases.

## Required before production
- Confirm final CI and review cumulative branch diff against main.
- Test with a separate WhatsApp session and isolated storage, not the production session.
- Verify owner phone/LID resolution, nonowner denial, group modes, persistence and reconnect.
- Validate real Gemini tool calls and ordinary conversation fallback.
- Validate native table rendering on actual clients with BOT_RICH_TABLES=true; leave disabled by default.
- Configure a repository-scoped read-only BOT_GITHUB_READ_TOKEN through hosting secrets, never chat or source.
- Verify actual GitHub responses and deployed commit metadata.
- Check hosting volume persistence, backup and rollback procedure before any deployment.
- Review legacy send helpers for swallowed errors; command completion does not prove recipient delivery.
- Review dependencies and existing bot behavior; automated tests are not a comprehensive security audit.

## Scope limitations
The terminal only checks syntax; no arbitrary code execution. Developer inspection is limited to reviewed files. GitHub and hosting are read-only. Update checker does not deploy or roll back. Orchestrator handles explicit bounded diagnostic sequences, not adaptive autonomous planning. Rich tables are experimental; native client rendering is unverified. No production rollout is authorized by this branch.
