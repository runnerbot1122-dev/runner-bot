# Altare Agent release candidate

Pinned runtime target: `ef3cdd2b0e21d76ba08ef45a92322ff2aa0a9fcc`. Supported source snapshots (exact direct diffs):
- `83f4f71bd6b1dbc108e093ae4b6d4b5876c7ba0d`: 17 changed paths.
- `7ada1eb441e40b4e8caf45c4ee7026cc54a29a4d`: 20 changed paths.
- `258c7a4869bd94b116c6285b50690b8a17c8863a`: 85 changed paths.
- `71f97c8b3223da25254ddc929f9f0900a0a7bcf3`: 14 changed paths.
- `b31940f6e9e7e45d38bc57696106f359e41e37b0`: 9 changed paths.

The launcher preserves the configured Gemini key and model instead of deleting the key. OpenRouter and NVIDIA remain the default text fallbacks; Groq and Claude are explicitly selectable. The existing private configuration allowlist, session, Supabase, storage, official Baileys SDK, Gitplog experimental boundary, and local Whisper file/hash checks are unchanged. Local Whisper is preferred when ready, with recognized text sent to configured text AI; when it is not ready the existing Gemini media pipeline may be used. Gemini-based image, PDF, video and audio analysis are eligible again when the configured model and provider work. No key, model availability, quota, or live provider health has been verified. TTS and local OCR stay disabled as in the previous release.

The Agent now includes provider-independent planning and registered command execution, scoped task receipts and duplicate suppression, explicit mode provider selection, and quoted context. The exact pinned runtime passed 836 unit/integration tests, zero failed, 23 skipped. The launcher also runs Agent tests before startup; unknown snapshots, dirty changed files, unexpected diffs and failed tests trigger rejection or rollback. Previous immutable launcher remains a rollback option. Historical Plogme archive audit remains an external blocker. CI does not connect to live WhatsApp. No VPS deployment or user acceptance is implied.
