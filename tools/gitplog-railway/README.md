# Runner Gitplog Railway homologation — health only

Separate service; not a bot. The Docker build installs the pinned SDK with scripts disabled and checks imports with network disabled. The final runtime image contains only its metadata/license, the build receipt and a small HTTP health server. There is no executable SDK, socket, QR, pairing route, auth storage, production config or database in the runtime image. This intentionally verifies packaging, not actual delivery or runtime SDK safety.

Railway: create an independent project/service from the migration/gitplog branch, root directory /, Dockerfile path tools/gitplog-railway/Dockerfile (RAILWAY_DOCKERFILE_PATH), healthcheck /ready. Do not attach shared variables, existing volumes, Supabase, database, bot credentials or production services. No public domain is required for internal health checks. The service uses PORT or 8080. Do not enable live pairing on this service. A later reviewed live test requires separate explicit approval and a dedicated test account.

The Gitplog package retains its original name and license. Based on @gitplog/GO by Gitplog. The outstanding security findings and rendering limitations remain unchanged.
