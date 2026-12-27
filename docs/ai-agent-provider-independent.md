# Agent architecture increment — provider-independent reasoning and native execution

Reference audit (2026-12-27, independently implemented; no copied source):
- CODY 5dc886b8adadd1aae97e45205059b565dbe7415c: plogme-agent-runtime.js (plan/validation/verification), plogme-context.js (reply chains), plogme-agent-tools.js (execution receipts).
- SUKUNA_MD 7a296d218e7ea9a03f5325ec4b95f25c6b937d24: utils/pasquaAssistant.js (registry knowledge and natural routing), utils/pasquaMemory.js (planning context), utils/genaiRich.js (rendering).
- Emma d4db4f2e66f37aa67b1e156cd61c66e3b9c6010cbaeb4394cf9a84539f2cbdcb: EMMA_AGENT_ARCHITECTURE_V2.md, apps/agent/intent-parser.mjs, execution-orchestrator.mjs and context-intelligence.mjs (reasoning separated from native execution and task state).

Implemented: provider-independent text planning using existing configured text provider chain; actual available registry schema; direct verified owner only; up to six distinct registered operations in order; validate all before dispatch, recheck each step, stop on uncertainty, no automatic side-effect retry. Ordinary replies use the same personality; quoted bot text is handled as data, not tool instructions. Rich response planning and contextual text followups no longer require Gemini. Existing media providers, owner access, session, deployment and SDK unchanged. No arbitrary shell or generated code execution added. Existing developer registry permission checks still apply. This is not feature parity: broader command catalog, native voice synthesis, vision/PDF/video provider availability, and full iterative mission/rollback state remain separate work. Live testing is not performed by CI.

Additional native catalog: coin flip without stakes, short joke, motivational phrase, local HEX palette, local bar chart and styled text. Graphics inputs are prevalidated by existing parsers. Explicit verified sticker requests retain native attached/quoted media dispatch. No new external endpoints.
