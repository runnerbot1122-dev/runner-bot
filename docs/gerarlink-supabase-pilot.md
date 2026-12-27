# Gerarlink — private Storage pilot

Status: offline validation passed (run 52020547270, 19 tests, zero failures). Catbox real synthetic probe 52018973752 returned HTTP 412; the actual Altare response remains unknown. No provider switch on production and no live upload approved yet.

## Hosted project setup

On 2026-12-26, the private bucket `runner-media-private` was created and verified through the connected Supabase project: public=false, file size limit 2097152 bytes, MIME allowlist image/jpeg and image/png. Row level security is enabled on storage.objects. At verification there were zero storage object policies. No existing application/session tables or policies were changed.

1. In the project's Authentication > Users dashboard, create a dedicated email/password user for this bot's Storage pilot. Use a dedicated email you control, a unique randomly generated password (16 or more characters recommended; existing nonempty passwords are validated by Supabase Auth), and confirm the email through the admin dashboard. Do not reuse an existing application user, database password, or admin account. Record the new user's UUID; do not paste the password or tokens into chats, logs, or Git.
2. Before enabling the provider, add only INSERT and SELECT policies on storage.objects for this exact dedicated UUID, bucket runner-media-private, and folder equal to auth.uid(). For SELECT, also require owner_id = auth.uid()::text. No UPDATE, anonymous access, public bucket, or broad authenticated permissions. Validate positive and negative policy behavior, including other users and other buckets. A cleanup policy should be restricted to the same user and bucket if needed; use the Storage API to remove files, never delete object metadata with SQL.
3. Configure only in the VPS's private runtime environment:

```dotenv
RUNNER_MEDIA_LINK_PROVIDER=supabase
RUNNER_MEDIA_STORAGE_URL=https://YOUR_PROJECT_REF.supabase.co
RUNNER_MEDIA_STORAGE_KEY=YOUR_PUBLISHABLE_KEY
RUNNER_MEDIA_STORAGE_EMAIL=YOUR_DEDICATED_EMAIL
RUNNER_MEDIA_STORAGE_PASSWORD=YOUR_UNIQUE_PASSWORD
RUNNER_MEDIA_STORAGE_USER_ID=YOUR_DEDICATED_USER_UUID
```

Never commit real values. Do not use a secret/service-role key. A successful login must return the exact expected user UUID. The pilot accepts only the bot owner's own ordinary JPEG/PNG images up to 2 MiB, at most 10 attempts per hour per running process. Signed links last one hour; anyone holding a link may access it until expiration. The one-hour expiration does not delete the object. Before expanding the pilot, validate retention/deletion through Storage API and durable quotas. No automatic fallback to another provider.

## Acceptance

Before production rollout, test a small generated image, verify a signed GET without credentials returns the same bytes, verify unsigned and unauthorized access are denied, remove the synthetic object via the Storage API, and confirm it is no longer available. Then run complete official SDK regression, review the exact main diff and the immutable launcher separately. Real Altare connectivity remains unverified; do not approve Gitplog migration or infer WhatsApp rendering from Storage tests.

## Live acceptance — 2026-12-26

The owner ran the Python synthetic probe in iSH and reported AUTH_OK, UPLOAD_OK, UNSIGNED_ACCESS_DENIED, SIGNED_URL_OK, SIGNED_DOWNLOAD_BYTES_OK, CLEANUP_OK, and RUNNER_STORAGE_PROBE_OK. A subsequent project query independently confirmed zero remaining objects in runner-media-private. The scoped INSERT, SELECT and DELETE policies are active for the dedicated authenticated user; no UPDATE or anonymous policy. Altare connectivity and the Node command itself remain unverified live. Keep the account's password out of chat and Git. Do not activate the provider until the full regression and the host launcher configuration have been verified.
