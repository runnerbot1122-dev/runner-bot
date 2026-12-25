# Gitplog migration candidate

Separate branch, based on main at 09273a1007972fc29938722e1d02572f113e34f5. Maintainer/contact advice supplied by owner: use latest Gitplog and pair again. The existing production SDK, dependencies and session remain unchanged. Latest is resolved once from the exact npm registry package and archived by version and SHA-512; candidate metadata and dependency lock are retained with regression results. No lifecycle scripts for Gitplog, no real authentication, no live connections or sends. The existing test harness runs both SDKs in separate network-disabled disposable copies. This is a migration rehearsal, not a production installation or license approval.

Migration acceptance:
1. Review actual candidate license, package provenance, lifecycle and dependency changes; use exact approved version and lockfile, no floating latest in production.
2. Separate genuine SDK behavior regressions from version-specific tests. Preserve version/identity guards; add explicit candidate-specific contracts only when independently verified.
3. Keep normal commands, group handling, owner checks, media, voice, edits and channel behavior. Existing polls and tables must not be silently downgraded.
4. For future authorized live validation use fresh pairing of the bot account in an isolated environment. Do not migrate or share old authentication files, use the personal account, or change the production server until approval and rollback procedure exist.
5. Validate native tables via documented public SDK methods under normal WhatsApp security behavior. No impersonation, replay or security-warning manipulation. The test fixture must contain nonprivate data.

The Runner Rich observer was already merged to main; its CI run 51759955996 and vault run 51759956061 succeeded. This branch does not deploy it.
