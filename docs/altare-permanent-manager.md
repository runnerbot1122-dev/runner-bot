# Altare permanent launcher

This launcher is a separate, standalone entry point; the original migration
launcher remains available for recovery. It bootstraps only from the approved
legacy revision to the exact reviewed baseline 1005140edec24834b15b6fdbcbd551befcaa6241. It bundles its supervisor
modules rather than loading them from future candidate checkouts.

The first successful WhatsApp readiness check commits the bootstrap. Later
updates use the fixed repository's approved release manifest. Code-only
releases must list exact diffs from supported bases. No session migration,
dependency installation or arbitrary WhatsApp-supplied Git ref is performed
by the permanent update engine.

The old launcher is not an IPC-capable rollback target. Keep a copy until the
initial migration is validated on the actual host. A forced process kill may
leave the existing exclusive launcher lock; do not remove it while any bot
process is running. Investigate an interrupted lock before restarting.
A progress message can remain at 40% during the offline interval; the
reconnected child submits the final edit only after readiness. WhatsApp
acceptance of the edit cannot be guaranteed by offline tests.

No approved release manifest is published by this PR.

The new bootstrap includes owner-authorized maintenance in groups, bilingual aliases,
and native Gitplog runtime tables. The release manifest must target a later
reviewed revision; do not publish a manifest pointing back to the earlier base.

Existing installations with the old registered 2dfee7e401026e3d9a90b4b1daf582bfa83724a7 or 1005140edec24834b15b6fdbcbd551befcaa6241 revision now advance automatically to 5a4e012d1762fb447b1c0045f160daeeeaf99b53 at startup, using a fixed exact scope. The previous private-only revision is not offered as a chat rollback target. Unknown registered revisions are not automatically changed. Never delete the local state file to force migration.
