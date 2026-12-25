# Gitplog Railway health-only homologation

The initial Railway deployment rejected the multi-stage Dockerfile; the detailed validator logs were unavailable. The Railway-compatible image uses a minimal single-stage Dockerfile, with no RUN, dependency installation, SDK executable, or authentication code. It verifies the pinned lock metadata and exposes GET /ready with mode health-only, sdkInstalled false, pairing disabled. It does not demonstrate SDK installation on Railway.

The original isolated SDK build remains in Dockerfile.offline and is tested in GitHub Actions, including the network-disabled import. No SDK execution with credentials is approved. The Railway image is intentionally not a WhatsApp bot. Keep the previous volume detached, do not connect production sessions, and do not enable pairing. Original SDK license and credits are retained in the offline build. Based on @gitplog/GO by Gitplog.
