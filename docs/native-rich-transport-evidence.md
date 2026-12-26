# Native Rich Transport: evidence and decision gates

The experimental branch has verified the alternative builder and parser of @cielstave/baileys 1.0.0 against the official @whiskeysockets/baileys 7.3.0 codec in isolated CI.

- Run 51882271709: two fixtures, four successful cross-codec comparisons.
- Run 51882689094: normalized adapter fixtures, including 12 data rows, all successful.
- All tests use synthetic data; no account, connection, relay, or deployment.
- A previous disposable npm audit returned zero known findings for the candidate dependency tree. This does not establish safety or client support.
- The existing application remains on its original runtime. The experimental adapter returns evidence only, not a sendable message.

Run 51882943169 confirmed the alternative and existing direct representations were both 111 bytes and byte-identical for the synthetic two-column fixture; the prior wrapped representation was 112 bytes. The two direct representations were also content-equivalent. Changing the builder alone is therefore not evidence of a solution to the earlier client rejection. Do not substitute another builder simply to repeat the same payload.

No live experiment is approved on this evidence. Before considering a separate client compatibility test, review provenance, authentication and network behavior of any proposed runtime dependency and independently verify the supported SDK release. Do not use a personal or production session for an unreviewed fork, copy third-party identity data, replay verification artifacts, or bypass a WhatsApp security warning.

The mission presentation layer now prepares a structured table data model from scoped diagnostic receipts and can present the same results through the existing list/quick-reply transport. Explicit native-table requests receive an honest availability message, not an image or pipe-text imitation.
