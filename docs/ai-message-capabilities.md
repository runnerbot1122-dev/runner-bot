# Rich Messages V2 — Capability Engine

Reference investigation: the public CODY repository declares `plogme: ^2.2.21` in package.json, unlike this project's pinned @whiskeysockets/baileys 6.7.24. CODY's src/Commands/Group/Poll.js forwards optional endDate, hideVoter, canAddOption, selection count and image options to its socket sendMessage method. Its tests/poll-options.test.js checks the parser and mocked sendMessage arguments. src/Plugin/richRelay.js describes a fork-specific sendA2UICommandMenu relay and rich edit with sendRichButtonGrid compatibility. These references establish differences in interfaces, not compatibility or successful live rendering in this project. No CODY source was copied and no dependency was installed or changed.

References:
- https://github.com/crysnovax/CODY/blob/main/package.json
- https://github.com/crysnovax/CODY/blob/main/src/Commands/Group/Poll.js
- https://github.com/crysnovax/CODY/blob/main/tests/poll-options.test.js
- https://github.com/crysnovax/CODY/blob/main/src/Plugin/richRelay.js

In the enabled private owner developer console, open shell mode and use `\ wa capabilities`. The new engine probes the actual installed high-level message generator and protobuf codec using synthetic text-only polls. It checks the exact decoded question, options and selection count, then tests expiration, voter privacy and option addition separately. Advanced fields are only reported as encoded when the requested values survive the generator and codec in the checked representation. Other representations may require a new audited adapter. Tables, interactive quick replies and lists are separately tested for schema round trips only, not transport. `not_verified` is not a categorical claim of non-support. No live messages, sockets, media downloads or network operations are used by the probe. The CI regression suite uses the installed library and records the report; it also tests silent field stripping, missing interfaces, private authorization and the console entry point. The final WhatsApp acceptance test remains necessary before enabling any advanced sending path. No change to production, dependency lockfile, or existing message dispatch.
