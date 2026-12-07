# Functional test runner V2

This development-only runner executes a CommonJS draft and its test source in a disposable Docker container. The bot must not be given access to the Docker daemon, and this script must not be enabled on the WhatsApp host. The CI runner explicitly enables it.

## Boundary
- No host directory mounts, production sessions, or credential injection.
- No network, read-only root filesystem, non-root user, no added capabilities, bounded writable tmpfs, process/CPU/memory/output limits.
- The pre-provisioned Node image is resolved to its local image ID. Its tag is not pinned across builds; image provenance and security review remain release requirements.
- Docker cleanup is attempted on every launched run; unconfirmed cleanup is an error. The Docker host must be dedicated and disposable for untrusted workloads. Containers are not an absolute security boundary.
- The result is a process status and bounded output, not an attestation that generated tests are complete or trustworthy. Do not treat draft output as instructions.

## Current scope
Standalone CommonJS draft plus tests using Node built-ins. No external package installation, production deployment, direct WhatsApp invocation or remote worker API. The agent integration requires an authenticated isolated worker in a later phase.
